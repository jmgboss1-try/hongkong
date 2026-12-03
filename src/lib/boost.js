// 매출 부스트: 오전·오후 타임 매출이 사장님이 정한 기준을 넘으면, 그 타임에 일한 직원이 시급 추가(원/시간) 또는 포인트를 받음.
// 그날 지각·조퇴한 사람은 penaltyPct(기본 50)% 만 받음.
//  boost/config = { split:'15:00', penaltyPct:50, rules:[{ id, name, slot:'am'|'pm'|'day', threshold, kind:'wage'|'points', amount, on }] }
//  boost/{YYYY-MM} = { days:{ dd:{ am, pm, day } }, paid:{ uid:{ wage, points, at } } }
//   days 는 매출 문서에서 계산한 요약 (직원은 revenue 를 못 읽으므로 이 요약만 봄). 매장계정·사장님이 매출 저장 때 갱신
// 오전 타임 = 얼리+오전(누적) + 미들, 오후 타임 = 마감 − 오전 타임
import { db } from '../firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { toDate, recBreak } from './attendance'
import { syncPayslipsQuiet } from './privateInfo'

export const DEFAULT_BOOST = { split: '15:00', penaltyPct: 50, startDate: '2026-12-11', rules: [] }
// 오래·성실하게 일한 사람 추가: 연속 개근(지난달까지) 1달마다 +streakPct% (최대 streakMax달), 근속 단계별 +pct% (가장 높은 단계 하나). 둘을 더해 기본 보상에 곱함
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
const toMin = s => { if (!s) return null; const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0) }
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
  const rev = revenueDoc || ((await getDoc(doc(db, 'revenue', ym))).data() || {})
  const days = {}
  for (const [dd, r] of Object.entries(rev)) if (/^\d{2}$/.test(dd)) { const s = salesSplit(r); if (s.am || s.day) days[dd] = s }
  const cur = (await getDoc(doc(db, 'boost', ym))).data()?.days || {}
  if (JSON.stringify(sortKeys(cur)) === JSON.stringify(sortKeys(days))) return days
  await setDoc(doc(db, 'boost', ym), { days }, { merge: true })
  return days
}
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
export function computeBoost({ ym, cfg, days, att, staff, streaks = {}, now = new Date() }) {
  const rules = (cfg?.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0)
  const split = cfg?.split || DEFAULT_BOOST.split
  const pct = cfg?.penaltyPct ?? DEFAULT_BOOST.penaltyPct
  const ids = new Set(staff.map(s => s.uid))
  const byDay = {}, byUid = {}
  const start = boostStart(cfg)
  for (const dd of Object.keys(days || {}).sort()) {
    if (`${ym}-${dd}` < start) continue
    const s = days[dd]
    byDay[dd] = rules.map(rule => {
      const sales = s?.[rule.slot] || 0, hit = sales >= +rule.threshold
      const people = []
      if (hit) for (const [uid, recs] of Object.entries(att || {})) {
        if (!ids.has(uid)) continue
        const rec = recs?.[dd]; if (!rec?.in) continue
        const mins = minsFor(rec, rule.slot, split, now)
        if (mins <= 0) continue
        const { late, left } = lateOrLeft(rec)
        const half = late || left
        const who = staff.find(x => x.uid === uid)
        const bonus = bonusParts(cfg, streaks[uid] || 0, tenureAt(who?.joinDate, new Date(+ym.slice(0,4), +ym.slice(5,7) - 1, +dd))).total
        const k = (half ? pct / 100 : 1) * (1 + bonus / 100)
        const wage = Math.round(+rule.amount * mins / 60 * k)   // 보상은 시급 추가만 (포인트 보상은 없앰)
        const points = 0
        people.push({ uid, mins, half, late, left, bonus, wage, points })
        const u = byUid[uid] || (byUid[uid] = { wage: 0, points: 0, items: [] })
        u.wage += wage; u.points += points
        u.items.push({ dd, rule, sales, mins, half, late, left, bonus, wage, points })
      }
      return { rule, sales, hit, people }
    })
  }
  return { byDay, byUid, ym }
}
const minsFor = (rec, slot, split, now) => minutesInSlot(rec, slot, split, now)

export const ruleText = r => `${SLOT_LABEL[r.slot] || ''} 매출 ${Math.round(+r.threshold || 0).toLocaleString('ko-KR')}원 넘으면 시급 +${(+r.amount || 0).toLocaleString('ko-KR')}원`

// 시급 부스트를 그 달 상여에 넣기 (bonuses/{ym} 에 id 'boost-…' 로, 이미 넣은 만큼은 빼고). rows: [{uid, amount}] 새로 넣을 금액
export const isBoostBonus = b => String(b?.id || '').startsWith('boost-')
export async function addBoostToBonuses(ym, rows, paid = {}) {
  const bs = await getDoc(doc(db, 'bonuses', ym)), b = bs.exists() ? bs.data() : {}
  const [y, m] = ym.split('-').map(Number), last = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
  let n = Date.now()
  for (const r of rows) b[r.uid] = [...(b[r.uid] || []), { id: `boost-${(n++).toString(36)}`, date: last, amount: r.amount, memo: `${m}월 매출 부스트 (시급 추가)` }]
  await setDoc(doc(db, 'bonuses', ym), b)
  syncPayslipsQuiet(ym)   // 직원이 보는 급여 복사본도 다시 씀
  const np = { ...paid }
  for (const r of rows) np[r.uid] = { ...(np[r.uid] || {}), wage: (np[r.uid]?.wage || 0) + r.amount, at: new Date().toISOString() }
  await setDoc(doc(db, 'boost', ym), { paid: np }, { merge: true })
  return np
}
