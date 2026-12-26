// 매출 부스트: 오전·오후 타임 매출이 사장님이 정한 기준을 넘으면, 그 타임에 일한 직원이 시급 추가(원/시간)를 받음.
// 개근·근속 추가 % 는 그 사람의 기본 시급에 붙음 (달성한 타임에 일한 시간만).
// 그날 지각·조퇴한 사람은 penaltyPct(기본 50)% 만 받음.
//  boost/config = { split:'15:00', penaltyPct:50, rules:[{ id, name, slot:'am'|'pm'|'day', days:'all'|'weekday'|'sat', threshold, kind:'wage'|'points', amount, on }] }
//  boost/{YYYY-MM} = { days:{ dd:{ am, pm, day } }, paid:{ uid:{ wage, points, at } } }
//   days 는 매출 문서에서 계산한 요약 (직원은 revenue 를 못 읽으므로 이 요약만 봄). 매장계정·사장님이 매출 저장 때 갱신
// 오전 타임 = 얼리+오전(누적) + 미들, 오후 타임 = 마감 − 오전 타임
import { db } from '../firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { toDate, recBreak } from './attendance'
import { syncPayslipsQuiet } from './privateInfo'

export const DEFAULT_BOOST = { split: '15:00', penaltyPct: 50, startDate: '2026-12-11', rules: [] }
// 오래·성실하게 일한 사람 추가: 연속 개근(지난달까지) 1달마다 +streakPct% (최대 streakMax달), 근속 단계별 +pct% (가장 높은 단계 하나).
// 둘을 더한 % 는 그 사람의 기본 시급에 붙음: 부스트를 달성한 타임에 일한 시간에만 (평소 시간은 기존 시급 그대로)
// noPerfect: 지난달 개근을 못 했으면 근속 단계 대신 이것만 (기본: 6개월 이상 +5%). 개근이 우선 조건
export const DEFAULT_EXTRA = { streakPct: 5, streakMax: 3, tenure: [{ months: 6, pct: 10 }, { months: 12, pct: 15 }, { months: 24, pct: 20 }], noPerfect: { months: 6, pct: 5 } }
export const extraOf = cfg => ({ ...DEFAULT_EXTRA, ...(cfg?.extra || {}) })
export function bonusParts(cfg, streak = 0, tenureM = 0) {
  const ex = extraOf(cfg)
  const streakPart = Math.min(streak, +ex.streakMax || 0) * (+ex.streakPct || 0)
  if (!(streak > 0)) {   // 지난달 개근 못 함: 근속은 noPerfect 하나만
    const np = { ...DEFAULT_EXTRA.noPerfect, ...(ex.noPerfect || {}) }
    const tenurePart = tenureM >= +np.months ? +np.pct || 0 : 0
    return { streakPart: 0, tenurePart, total: tenurePart, tier: null, reduced: true }
  }
  const tier = [...(ex.tenure || [])].filter(t => +t.months > 0).sort((a, b) => b.months - a.months).find(t => tenureM >= +t.months)
  const tenurePart = tier ? +tier.pct || 0 : 0
  return { streakPart, tenurePart, total: streakPart + tenurePart, tier, reduced: false }
}
// 입사일 → 그 날 근속 개월
export function tenureAt(joinDate, date) {
  if (!joinDate) return 0
  const j = new Date(joinDate); if (isNaN(j)) return 0
  let m = (date.getFullYear() - j.getFullYear()) * 12 + (date.getMonth() - j.getMonth())
  if (date.getDate() < j.getDate()) m--
  return Math.max(0, m)
}
// 공개일: 이 날부터 직원·매장계정에 보이고, 이 날부터 부스트를 셈
export const boostStart = cfg => cfg?.startDate || DEFAULT_BOOST.startDate
export const SLOT_LABEL = { am: '오전 타임', pm: '오후 타임', day: '하루 전체' }
// 조건마다 요일: 매일 / 평일(월~금) / 토요일 (일요일은 쉬는 날)
//  + 이벤트 기간: 매출분석의 할인·이벤트 중 '부스트 따로'를 체크한 기간 (boost/{ym}.days[dd].ev). 그날은 이벤트용 조건만
export const DAY_TYPES = { all: '매일', weekday: '평일', sat: '토요일', event: '이벤트 기간' }
export function ruleOnDate(rule, date) {
  const t = rule?.days || 'all'
  if (t === 'event') return false   // 이벤트용 조건은 rulesOn 으로만
  if (t === 'all') return true
  const w = new Date(`${date}T00:00:00`).getDay()
  return t === 'sat' ? w === 6 : w >= 1 && w <= 5
}
// 그날 적용할 조건: 이벤트 기간(ev)이고 이벤트용 조건이 있으면 그것만, 아니면 평소 조건 중 그 요일 것
export function rulesOn(rules, date, ev) {
  const evRules = (rules || []).filter(r => r.days === 'event')
  if (ev && evRules.length) return evRules
  return (rules || []).filter(r => ruleOnDate(r, date))
}
export const hasEventRules = rules => (rules || []).some(r => r.days === 'event')
export const dayTag = r => (r?.days && r.days !== 'all' ? `${DAY_TYPES[r.days]} ` : '')
// 단계 부스트: step1(1단계 기준, 원)을 넘으면 개근·근속 % 만, threshold(2단계)까지 넘으면 시급 +amount 도. step1 이 없으면 threshold 하나에 둘 다
export const step1Of = r => (+r?.step1 > 0 && +r.step1 < +r.threshold ? +r.step1 : +r?.threshold || 0)
export const isTwoStep = r => +r?.step1 > 0 && +r.step1 < +r.threshold
export const hasDayRules = rules => (rules || []).some(r => r.days === 'weekday' || r.days === 'sat')
const toMin = s => { if (!s) return null; const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0) }
// 그 달 기본 시급 (wageHistory 에서 그 달 이전 가장 최근 것). 개인 정보라 사장님·본인만 알 수 있음
export function wageForMonth(u, ym) {
  if (!u) return 0
  const h = (u.wageHistory || []).filter(x => x.month <= ym).sort((a, b) => a.month > b.month ? -1 : 1)
  return +(h[0]?.wage ?? u.wage ?? 0) || 0
}
const sum3 = o => (o?.kiosk || 0) + (o?.del || 0) + (o?.pos || 0)

// 하루 매출 → { am, pm, day } (기록이 아직 없으면 0)
export function salesSplit(r) {
  if (!r) return { am: 0, pm: 0, day: 0 }
  const morning = r.open && sum3(r.open) > 0 ? sum3(r.open) : (r.morningKiosk || 0) + (r.morningDel || 0) + (r.morningPos || 0)
  const middle = (r.middleKiosk || 0) + (r.middleDel || 0) + (r.middlePos || 0)
  const day = r.close && sum3(r.close) > 0 ? sum3(r.close) : (r.kiosk || 0) + (r.del || 0) + (r.pos || 0)
  const am = morning + middle
  return { am, pm: day > 0 ? Math.max(0, day - am) : 0, day }
}

// 매출 문서 한 달치 → boost/{ym}.days 다시 쓰기 (사장님·매장계정). 바뀐 게 없으면 안 씀
export async function syncBoostMonth(ym, revenueDoc) {
  const [rev, evDoc] = await Promise.all([
    revenueDoc || getDoc(doc(db, 'revenue', ym)).then(x => x.data() || {}),
    getDoc(doc(db, 'revenue', '_salesEvents')).then(x => x.data() || {}).catch(() => ({})),
  ])
  const days = {}
  for (const [dd, r] of Object.entries(rev)) if (/^\d{2}$/.test(dd)) { const s = salesSplit(r); if (s.am || s.day) days[dd] = s }
  // 부스트를 따로 적용할 할인·이벤트 기간 표시 (직원은 매출 문서를 못 읽어서 여기에 같이 남김)
  const last = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate()
  for (const ev of evDoc.list || []) {
    if (!ev?.boostSep || !ev.from) continue
    for (let d = 1; d <= last; d++) {
      const dd = String(d).padStart(2, '0'), date = `${ym}-${dd}`
      if (date >= ev.from && date <= (ev.to || ev.from)) days[dd] = { ...(days[dd] || { am: 0, pm: 0, day: 0 }), ev: true }
    }
  }
  const cur = (await getDoc(doc(db, 'boost', ym))).data()?.days || {}
  if (JSON.stringify(sortKeys(cur)) === JSON.stringify(sortKeys(days))) return days
  await setDoc(doc(db, 'boost', ym), { days }, { merge: true })
  return days
}
// 매장 화면(포스)용 '누가 얼마 받았나' 요약: 매장계정은 시급을 못 읽어서 직접 계산 못 함 → 사장님 화면이 계산해서 boost/{ym}.board 에 저장
//  board = {uid: {base, n}} (base = 조건 시급만. 총액은 시급을 거꾸로 셀 수 있어 안 씀), boardAt = 계산한 시각. 바뀐 게 있을 때만 씀
export async function saveBoostBoard(ym, byUid, prev) {
  const board = {}
  for (const [uid, u] of Object.entries(byUid || {})) if (u.items?.length) board[uid] = { base: Math.round(u.base || 0), n: u.items.length }
  if (JSON.stringify(sortKeys(board)) === JSON.stringify(sortKeys(prev || {}))) return false
  // merge: true 는 board 안쪽까지 합쳐 예전 값이 남으므로 mergeFields 로 통째로 바꿈
  await setDoc(doc(db, 'boost', ym), { board, boardAt: new Date().toISOString() }, { mergeFields: ['board', 'boardAt'] })
  return true
}
export const saveBoostBoardQuiet = (ym, byUid, prev) => saveBoostBoard(ym, byUid, prev).catch(e => console.warn('부스트 요약(매장용)을 못 썼어요', e))
const sortKeys = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]))
export const syncBoostQuiet = (ym, revenueDoc) => syncBoostMonth(ym, revenueDoc).catch(e => console.warn('부스트 요약을 못 만들었어요', ym, e))

// 그 타임 동안 일한 분 (휴게 뺌). now: 아직 퇴근 안 한 오늘 기록은 지금까지로
export function minutesInSlot(rec, slot, split, now = new Date()) {
  const inD = toDate(rec?.in); if (!inD) return 0
  const outD = toDate(rec?.out) || (now > inD ? now : null); if (!outD) return 0
  const base = new Date(inD.getFullYear(), inD.getMonth(), inD.getDate())
  const m = d => Math.round((d - base) / 60000)
  const sp = toMin(split) ?? 900
  const [s0, s1] = slot === 'am' ? [0, sp] : slot === 'pm' ? [sp, 48 * 60] : [0, 48 * 60]
  const a = Math.max(m(inD), s0), b = Math.min(m(outD), s1)
  let mins = Math.max(0, b - a)
  const br = recBreak(rec)
  if (br && mins > 0) { const bs = Math.max(toMin(br.start), a), be = Math.min(toMin(br.end), b); if (be > bs) mins -= be - bs }
  return Math.max(0, mins)
}

// 그날 지각(예정 출근보다 늦게)·조퇴(사장님 표시)
export function lateOrLeft(rec) {
  const inD = toDate(rec?.in), S = toMin(rec?.schedStart)
  const late = inD && S != null ? (inD.getHours() * 60 + inD.getMinutes()) > S : false
  return { late, left: !!rec?.earlyLeave }
}

// 한 달 계산: 날짜별 달성 규칙과 사람별 보상
//  att: attendance/{ym} 문서, staff: [{uid, name}] (사장·매장·투자자 빼고), days: boost/{ym}.days
//  결과 { byDay:{ dd:[{ rule, sales, hit, people:[{uid, mins, half, wage, points}] }] }, byUid:{ uid:{ wage, points, items:[…] } } }
//  streaks: { uid: 이 달 시작 기준 연속 개근 개월 } (없으면 0), staff 항목에 joinDate 가 있으면 근속 추가
//  staff 항목의 baseWage(기본 시급)가 있으면 추가 % 를 그 시급에 붙임 (모르면 0: 다른 사람 시급을 못 읽는 계정)
//  오전·오후 조건이 둘 다 달성돼도 한 사람은 더 많이 받는 타임 하나만 (같으면 오전). 하루 전체 조건은 그와 따로 더 받음
//  시급 % 는 하루에 한 번: 하루 전체 조건을 받으면 그날 일한 시간 전부, 아니면 고른 타임에 일한 시간
//  wage = (조건 금액 × 시간) + (기본 시급 × 추가% × 아직 % 안 붙은 시간), 지각·조퇴면 둘 다 penaltyPct%
// 조건은 날마다 바뀔 수 있음: 설정을 저장하면 그날부터 쓰는 값이 cfg.history 에 쌓임 ({from:'YYYY-MM-DD', rules, split, penaltyPct, extra})
//  어떤 날의 부스트는 그날 기준 마지막 항목으로 계산 → 다음 날 조건을 바꿔도 이미 지난 날의 부스트는 안 바뀜
export const HIST_FIELDS = ['rules', 'split', 'penaltyPct', 'extra']
export function cfgOnDate(cfg, date) {
  const h = cfg?.history || []
  if (!h.length) return cfg
  let e = null
  for (const x of h) if (x.from <= date && (!e || x.from >= e.from)) e = x
  if (!e) e = h.reduce((a, x) => (!a || x.from < a.from ? x : a), null)
  const out = { ...cfg }
  for (const k of HIST_FIELDS) if (e[k] !== undefined) out[k] = e[k]
  return out
}
// 설정 저장 때 history 갱신: 처음이면 지금까지 값을 '처음부터'로 남기고, 오늘 항목은 덮어씀
export function nextHistory(prevCfg, clean, today) {
  let h = [...(prevCfg?.history || [])]
  if (!h.length) h.push({ from: '2000-01-01', ...Object.fromEntries(HIST_FIELDS.map(k => [k, prevCfg?.[k] ?? (k === 'extra' ? DEFAULT_EXTRA : DEFAULT_BOOST[k] ?? [])])) })
  h = h.filter(x => x.from !== today)
  h.push({ from: today, ...Object.fromEntries(HIST_FIELDS.map(k => [k, clean[k]])) })
  return h.sort((a, b) => a.from < b.from ? -1 : 1)
}

// 사장님이 직접 고친 금액: boost/{ym}.adjust = {uid: [{id, dd, amount(±원), note, at}]}. 계산 결과에 더함
export function applyAdjust(res, adjust) {
  for (const [uid, list] of Object.entries(adjust || {})) {
    if (!Array.isArray(list) || !list.length) continue
    const sum = list.reduce((a, x) => a + (Math.round(+x.amount) || 0), 0)
    const u = res.byUid[uid] || (res.byUid[uid] = { wage: 0, base: 0, extra: 0, points: 0, items: [] })
    u.adj = sum; u.adjItems = list; u.wage += sum
  }
  return res
}

export function computeBoost({ ym, cfg, days, att, staff, streaks = {}, now = new Date(), adjust }) {
  const byDay = {}, byUid = {}
  const start = boostStart(cfg)
  for (const dd of Object.keys(days || {}).sort()) {
    if (`${ym}-${dd}` < start) continue
    const dc = cfgOnDate(cfg, `${ym}-${dd}`)   // 그날 설정
    const rules = rulesOn((dc?.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0), `${ym}-${dd}`, days[dd]?.ev)
    const split = dc?.split || DEFAULT_BOOST.split
    const pct = dc?.penaltyPct ?? DEFAULT_BOOST.penaltyPct
    const s = days[dd]
    const list = rules.map(rule => { const sales = s?.[rule.slot] || 0, full = sales >= +rule.threshold; return { rule, sales, hit: sales >= step1Of(rule), full, step: full ? 2 : 1, people: [] } })
    const hits = list.filter(x => x.hit)
    if (!hits.length) { byDay[dd] = list; continue }
    const excluded = new Set(cfg?.exclude || [])   // 사장님이 부스트에서 뺀 직원
    for (const who of staff) {
      const uid = who.uid
      if (excluded.has(uid) || who?.noWork) continue   // 근무 관리 제외 직원 (인원관리)
      const rec = att?.[uid]?.[dd]; if (!rec?.in) continue
      const { late, left } = lateOrLeft(rec)
      const half = late || left, k = half ? pct / 100 : 1
      const bonus = bonusParts(dc, streaks[uid] || 0, tenureAt(who?.joinDate, new Date(+ym.slice(0,4), +ym.slice(5,7) - 1, +dd))).total
      const baseWage = +who?.baseWage || 0
      const m = { am: minsFor(rec, 'am', split, now), pm: minsFor(rec, 'pm', split, now) }
      m.day = minsFor(rec, 'day', split, now)
      const extraFor = mins => bonus > 0 && baseWage > 0 ? Math.round(baseWage * bonus / 100 * mins / 60 * k) : 0
      const baseFor = (x, mins) => x.full ? Math.round(+x.rule.amount * mins / 60 * k) : 0   // 시급 +는 2단계까지 넘었을 때만
      const ok = x => x.full || bonus > 0   // 1단계만 넘은 조건은 개근·근속 % 가 있는 사람만 받음
      const dayHits = hits.filter(x => x.rule.slot === 'day' && m.day > 0 && ok(x))
      // 오전·오후는 둘 중 하나만: 그 사람이 더 많이 받는 쪽 (같으면 오전). 하루 전체 조건은 따로 더 받음
      const slotPay = sl => hits.filter(x => x.rule.slot === sl && m[sl] > 0 && ok(x)).reduce((a, x) => a + baseFor(x, m[sl]), 0) + (dayHits.length ? 0 : extraFor(m[sl]))
      const amHits = hits.filter(x => x.rule.slot === 'am' && m.am > 0 && ok(x)), pmHits = hits.filter(x => x.rule.slot === 'pm' && m.pm > 0 && ok(x))
      const pick = amHits.length && pmHits.length ? (slotPay('pm') > slotPay('am') ? 'pm' : 'am') : amHits.length ? 'am' : pmHits.length ? 'pm' : null
      const skipped = amHits.length && pmHits.length ? (pick === 'am' ? 'pm' : 'am') : null
      const paidList = [...dayHits, ...(pick === 'am' ? amHits : pick === 'pm' ? pmHits : [])]
      let extraLeft = true   // 시급 % 는 하루에 한 번: 하루 전체 조건이 있으면 그날 일한 시간 전부, 없으면 고른 타임 시간
      for (const x of paidList) {
        const rule = x.rule, mins = m[rule.slot]
        const extraMins = extraLeft ? (dayHits.length ? m.day : m[pick]) : 0
        extraLeft = false
        const base = baseFor(x, mins), extra = extraFor(extraMins)
        const wage = base + extra, points = 0   // 보상은 시급 추가만
        const item = { uid, mins, half, late, left, bonus, base, extra, extraMins, baseWage, wage, points, skipped, step: x.step }
        x.people.push(item)
        const u = byUid[uid] || (byUid[uid] = { wage: 0, base: 0, extra: 0, points: 0, items: [] })
        u.wage += wage; u.base += base; u.extra += extra
        u.items.push({ dd, rule, sales: x.sales, ...item })
      }
    }
    byDay[dd] = list
  }
  return applyAdjust({ byDay, byUid, ym }, adjust)
}
const minsFor = (rec, slot, split, now) => minutesInSlot(rec, slot, split, now)

const wonT = n => `${Math.round(+n || 0).toLocaleString('ko-KR')}원`
export const ruleText = r => isTwoStep(r)
  ? `${dayTag(r)}${SLOT_LABEL[r.slot] || ''} 매출 ${wonT(r.step1)} 넘으면 개근·근속 %, ${wonT(r.threshold)}까지 넘으면 시급 +${wonT(r.amount)} 더`
  : `${dayTag(r)}${SLOT_LABEL[r.slot] || ''} 매출 ${wonT(r.threshold)} 넘으면 시급 +${wonT(r.amount)}`

// 시급 부스트를 그 달 상여에 넣기 (bonuses/{ym} 에 id 'boost-…' 로, 이미 넣은 만큼은 빼고). rows: [{uid, amount}] 새로 넣을 금액
export const isBoostBonus = b => String(b?.id || '').startsWith('boost-')
// 아직 상여에 안 넣은 부스트가 어느 날 것인지: 날짜순으로 이미 넣은 금액을 먼저 채우고 남는 날 (u = computeBoost byUid 항목)
export function unpaidBoostDays(u, paidWage = 0) {
  const per = {}
  for (const it of u?.items || []) per[it.dd] = (per[it.dd] || 0) + (it.wage || 0)
  for (const a of u?.adjItems || []) if (a?.dd) per[a.dd] = (per[a.dd] || 0) + (Math.round(+a.amount) || 0)
  let left = +paidWage || 0
  const out = []
  for (const dd of Object.keys(per).sort()) {
    const amt = per[dd]
    if (amt <= 0) { left -= amt; continue }
    if (left >= amt) { left -= amt; continue }
    left = 0; out.push(dd)
  }
  return out
}
const boostMemo = (m, days) => {
  const d = (days || []).map(dd => `${m}/${+dd}`)
  if (!d.length) return `${m}월 매출 부스트 (시급 추가)`
  return `${d.length > 6 ? `${d[0]}~${d.at(-1)} 중 ${d.length}일` : d.join('·')} 매출 부스트 (시급 추가)`
}
// 시급 부스트를 상여에 넣기. rows: [{uid, amount, days}] (days = 이번에 넣는 부스트의 날짜 'dd', unpaidBoostDays)
// 날짜는 넣은 날 (지난달 것을 나중에 넣으면 그 달 마지막 날), 이름에 어느 날 부스트인지 적음
export async function addBoostToBonuses(ym, rows, paid = {}) {
  const bs = await getDoc(doc(db, 'bonuses', ym)), b = bs.exists() ? bs.data() : {}
  const [y, m] = ym.split('-').map(Number), last = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
  const t = new Date(), today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  const date = today.slice(0, 7) === ym ? today : last
  let n = Date.now()
  for (const r of rows) b[r.uid] = [...(b[r.uid] || []), { id: `boost-${(n++).toString(36)}`, date, amount: r.amount, memo: boostMemo(m, r.days), ...(r.days?.length ? { boostDays: r.days } : {}) }]
  await setDoc(doc(db, 'bonuses', ym), b)
  syncPayslipsQuiet(ym)   // 직원이 보는 급여 복사본도 다시 씀
  const np = { ...paid }
  for (const r of rows) np[r.uid] = { ...(np[r.uid] || {}), wage: (np[r.uid]?.wage || 0) + r.amount, at: new Date().toISOString() }
  await setDoc(doc(db, 'boost', ym), { paid: np }, { merge: true })
  return np
}

// 출퇴근 화면 '아쉬워요' 알림: 어제 목표의 NEAR_PCT% 이상인데 못 넘은 타임 (타임마다 가장 가까웠던 조건 하나)
export const NEAR_PCT = 90
const manWon = n => n >= 10000 ? `${Math.round(n / 10000).toLocaleString('ko-KR')}만 원` : `${Math.round(n).toLocaleString('ko-KR')}원`
export function nearMissNotices(rules, s, hitSlots) {
  const out = [], seen = new Set()
  // 단계 조건: 1단계를 아직 못 넘었으면 1단계, 넘었으면 2단계 목표와 비교
  const goalOf = r => { const sales = s?.[r.slot] || 0, two = isTwoStep(r) && sales >= step1Of(r); return { r, sales, goal: two ? +r.threshold : step1Of(r), stage: isTwoStep(r) ? (two ? 2 : 1) : 0 } }
  const cand = rules.filter(r => !hitSlots.has(r.slot)).map(goalOf).filter(g => g.sales < g.goal && g.sales >= g.goal * NEAR_PCT / 100)
    .sort((a, b) => (b.sales / b.goal) - (a.sales / a.goal))
  for (const { r, sales, goal, stage } of cand) {
    if (seen.has(r.slot)) continue
    seen.add(r.slot)
    const pct = Math.floor(sales / goal * 100), short = goal - sales
    const when = r.slot === 'day' ? '어제 하루 매출이' : `어제 ${SLOT_LABEL[r.slot]} 매출이`
    const who = r.slot === 'day' ? '그날' : '그 타임에'
    const what = stage === 1 ? `넘었으면 ${who} 일한 사람은 개근·근속 % 부스트를 받았어요.` : `넘었으면 ${who} 일한 사람 모두 시급 +${(+r.amount).toLocaleString('ko-KR')}원이었어요.`
    out.push({ id: 'near' + r.slot, status: 'warning',
      title: `아쉬워요! ${when} ${stage === 1 ? '1단계 ' : stage === 2 ? '2단계 ' : ''}목표의 ${pct}%였어요`,
      description: `목표 ${manWon(goal)}까지 ${manWon(short)} 모자랐어요. ${what} 오늘은 꼭 넘겨 봐요!` })
  }
  return out
}
