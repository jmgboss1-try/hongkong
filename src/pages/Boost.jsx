// 부스트 (/boost, 직원·사장님·매장계정): 오전·오후 타임 매출이 기준을 넘으면 그 타임에 일한 직원이 시급 추가를 받음.
// 그날 지각·조퇴하면 절반. 사장님이 설정에서 조건을 정하고, '상여에 넣기'로 지급 (급여관리에서도 가능). 계산은 src/lib/boost.js
import { useEffect, useState } from 'react'
import PillTabs from '../astryx/PillTabs'
import { db } from '../firebase'
import { doc, getDoc, setDoc, getDocs, collection } from 'firebase/firestore'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Selector } from '@astryxdesign/core/Selector'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { Table } from '@astryxdesign/core/Table'
import { List, ListItem } from '@astryxdesign/core/List'
import { Divider } from '@astryxdesign/core/Divider'
import { Grid } from '@astryxdesign/core/Grid'
import { AstryxPage, PageHeader, MonthNav, LedgerCard, Ledger, LedgerRow } from '../astryx/AstryxPage'
import TimeSelect from '../astryx/TimeSelect'
import { useAuth } from '../AuthContext'
import { DEFAULT_BOOST, SLOT_LABEL, DAY_TYPES, rulesOn, dayTag, computeBoost, ruleText, isTwoStep, step1Of, syncBoostMonth, boostStart, bonusParts, extraOf, tenureAt, addBoostToBonuses, wageForMonth, saveBoostBoardQuiet, nextHistory } from '../lib/boost'
import { loadPrivateMap, loadMyPrivate } from '../lib/privateInfo'
import { perfectStreaks } from '../lib/avatarRules'
import BoostCalc from '../components/BoostCalc'
import BoostGuide from '../components/BoostGuide'
import { DateInput } from '@astryxdesign/core/DateInput'

const pad = n => String(n).padStart(2, '0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const isCurMonth = ym => ym === thisMonth()
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}` }
const todayDD = () => pad(new Date().getDate())
const mLabel = ym => `${ym.slice(0,4)}년 ${+ym.slice(5,7)}월`
const dayLabel = (ym, dd) => `${+ym.slice(5,7)}/${+dd} (${DAYS_KR[new Date(+ym.slice(0,4), +ym.slice(5,7) - 1, +dd).getDay()]})`
const hoursLabel = m => m >= 60 ? `${Math.floor(m/60)}시간${m%60 ? ` ${m%60}분` : ''}` : `${m}분`
const manLabel = n => n >= 10000 && n % 10000 === 0 ? `${(n / 10000).toLocaleString('ko-KR')}만 원` : won(n)
const DEFAULT_NOTICE = '매출 흐름에 맞춰 조건은 언제든 바뀔 수 있어요. 매출이 꾸준히 목표를 넘으면 목표도 함께 올라가요.'
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const moneyShow = v => v === '' || v == null ? '' : (+v).toLocaleString('ko-KR')
const moneyIn = v => String(v).replace(/[^0-9]/g, '')

export default function Boost() {
  const { user, isOwner, isStore } = useAuth()
  const [month, setMonth] = useState(thisMonth())
  const [cfg, setCfg] = useState(null)
  const [mdoc, setMdoc] = useState({})          // boost/{ym}: days, paid
  const [att, setAtt] = useState({})
  const [staff, setStaff] = useState([])
  const [allRules, setAllRules] = useState(false)  // '지금 부스트 조건'에 다른 요일 조건도 보기
  const [tabPick, setTab] = useState('')        // 고른 탭. 비어 있으면 설정의 '처음 보이는 탭' (기본 가이드)
  const [edit, setEdit] = useState(null)        // 설정 편집 사본
  const [busy, setBusy] = useState(false)
  const [priv, setPriv] = useState({})         // uid → 개인 정보 (시급). 사장님은 전원, 직원은 본인만
  const [streaks, setStreaks] = useState({})   // uid → 이 달 시작 기준 연속 개근 개월
  const [ready, setReady] = useState({})       // 사장님: 이 달 시급·연속 개근을 다 불러왔는지 {priv, streaks: month}
  const [msg, setMsg] = useState('')
  const monthOpts = (() => { const out = [], d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 11); for (let i = 0; i < 12; i++) { out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth() + 1) } return out })()

  useEffect(() => {
    if (!user) return
    let off = false
    ;(async () => {
      try {
        // 사장님·매장계정은 매출에서 오전·오후 요약을 다시 만들어 둠 (직원은 요약만 읽음)
        if (isOwner || isStore) await syncBoostMonth(month).catch(e => console.warn(e))
        const [c, m, a, us] = await Promise.all([
          getDoc(doc(db, 'boost', 'config')), getDoc(doc(db, 'boost', month)), getDoc(doc(db, 'attendance', month)),
          getDocs(collection(db, 'users')),
        ])
        if (off) return
        setCfg({ ...DEFAULT_BOOST, ...(c.exists() ? c.data() : {}) })
        setMdoc(m.exists() ? m.data() : {})
        setAtt(a.exists() ? a.data() : {})
        const people = []
        us.forEach(d => { const u = d.data(); if (u.status === 'approved' && !u.noWork && !['owner', 'store', 'investor'].includes(u.role)) people.push({ uid: d.id, ...u }) })
        people.sort((x, y) => String(x.name).localeCompare(String(y.name), 'ko'))
        setStaff(people)
        // 시급: 추가 % 를 기본 시급에 붙이므로 필요. 매장계정은 못 읽음 (금액도 안 보여 줌)
        if (isOwner) loadPrivateMap().then(m => { if (!off) { setPriv(m || {}); setReady(r => ({ ...r, priv: true })) } }).catch(e => console.warn('시급을 못 불러왔어요', e))
        else if (!isStore) { const meU = people.find(p => p.uid === user.uid); loadMyPrivate(user.uid, meU).then(m => { if (!off) setPriv({ [user.uid]: m || {} }) }).catch(() => {}) }
        // 연속 개근 (지난달부터 거꾸로): 이 달 1일 기준
        perfectStreaks(people, new Date(+month.slice(0,4), +month.slice(5,7) - 1, 1)).then(st => { if (!off) { setStreaks(st); setReady(r => ({ ...r, streaks: month })) } }).catch(e => console.warn('연속 개근을 못 셌어요', e))
      } catch (e) { console.error(e); setMsg('불러오지 못했어요. 새로고침해 주세요.') }
    })()
    return () => { off = true }
  }, [user?.uid, isOwner, isStore, month]) // eslint-disable-line react-hooks/exhaustive-deps

  // 사장님 화면이 열려 있으면 매장 화면(포스)용 '누가 얼마 받았나' 요약을 최신으로 저장 (매장계정은 시급을 못 읽음)
  const boardReady = isOwner && cfg && ready.priv && ready.streaks === month && mdoc.days !== undefined
  useEffect(() => {
    if (!boardReady) return
    const withW = staff.map(u => ({ ...u, baseWage: priv[u.uid] ? wageForMonth({ ...u, ...priv[u.uid] }, month) : 0 }))
    saveBoostBoardQuiet(month, computeBoost({ ym: month, cfg, days: mdoc.days || {}, att, staff: withW, streaks, adjust: mdoc.adjust }).byUid, mdoc.board)
  }, [boardReady, month]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!cfg) return <AstryxPage><Text color="secondary">{msg || '불러오는 중...'}</Text></AstryxPage>

  // 공개 전: 직원·매장계정은 안내만 (사장님은 미리 보고 설정)
  const start = boostStart(cfg), todayStr = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}` })()
  const startLabel = `${+start.slice(5,7)}월 ${+start.slice(8)}일 (${DAYS_KR[new Date(+start.slice(0,4), +start.slice(5,7) - 1, +start.slice(8,10)).getDay()]})`
  if (!isOwner && todayStr < start) return (
    <AstryxPage>
    <VStack gap={4} maxWidth={720}>
      <PageHeader title="부스트" sub="매출이 기준을 넘은 타임에 일한 사람은 시급이 올라가요"/>
      <Card>
        <VStack gap={3} hAlign="center">
          <Badge variant="info" label="곧 시작해요"/>
          <Text type="display-3" justify="center">{startLabel}부터 열려요</Text>
          <Text color="secondary" justify="center">그날부터 오전·오후 타임 매출이 목표를 넘으면, 그 타임에 일한 사람은 시급이 올라가요.</Text>
          <Text color="secondary" justify="center">지각·조퇴 없이 제시간에 일할수록 더 많이 받아요. 조건은 시작하는 날 여기에 나와요.</Text>
        </VStack>
      </Card>
      <BoostGuide cfg={cfg} rules={(cfg.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0)}/>
    </VStack>
    </AstryxPage>
  )

  const days = mdoc.days || {}
  const withWage = staff.map(u => ({ ...u, baseWage: priv[u.uid] ? wageForMonth({ ...u, ...priv[u.uid] }, month) : 0 }))
  const res = computeBoost({ ym: month, cfg, days, att, staff: withWage, streaks, adjust: mdoc.adjust })
  const ex = extraOf(cfg)
  const refDate = isCurMonth(month) ? new Date() : new Date(+month.slice(0,4), +month.slice(5,7), 0)
  const extraOfUid = uid => { const u = staff.find(x => x.uid === uid); return { streak: streaks[uid] || 0, tenureM: tenureAt(u?.joinDate, refDate), ...bonusParts(cfg, streaks[uid] || 0, tenureAt(u?.joinDate, refDate)) } }
  const myEx = !isOwner && !isStore ? extraOfUid(user.uid) : null
  const myWage = withWage.find(u => u.uid === user.uid)?.baseWage || 0
  const rules = (cfg.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0)
  const nameOf = uid => staff.find(s => s.uid === uid)?.name || '—'
  const isCur = month === thisMonth()
  const today = isCur ? todayDD() : null
  const todayEv = !!(today && days[today]?.ev)   // 오늘이 부스트를 따로 적용하는 할인·이벤트 기간인지
  const todayRules = today ? rulesOn(rules, `${month}-${today}`, todayEv) : []
  // 위 '지금 부스트 조건' 카드: 실제 오늘 요일에 맞는 조건만 (평일/토요일 조건이 있을 때만 나눔)
  const WD = ['일', '월', '화', '수', '목', '금', '토']
  const nowRules = rulesOn(rules, todayStr, isCur && todayEv)
  const splitDays = rules.some(r => r.days && r.days !== 'all')
  const shownRules = splitDays && !allRules ? nowRules : rules
  const todaySales = today ? (days[today] || { am: 0, pm: 0, day: 0 }) : null
  const me = res.byUid[user.uid] || { wage: 0, points: 0, items: [] }
  const paid = mdoc.paid || {}
  const hitDays = Object.entries(res.byDay).filter(([, list]) => list.some(x => x.hit)).sort((a, b) => a[0] < b[0] ? 1 : -1)

  // ── 지급 (사장님) ──
  async function payWage() {
    const rows = staff.map(s => ({ uid: s.uid, amount: (res.byUid[s.uid]?.wage || 0) - (paid[s.uid]?.wage || 0) })).filter(r => r.amount > 0)
    if (!rows.length) return alert('새로 넣을 시급 부스트가 없어요')
    if (!window.confirm(`${rows.map(r => `${nameOf(r.uid)} ${won(r.amount)}`).join(', ')}\n\n${+month.slice(5)}월 상여에 넣을까요?`)) return
    setBusy(true)
    try {
      const np = await addBoostToBonuses(month, rows, paid)
      setMdoc(d => ({ ...d, paid: np })); setMsg('상여에 넣었어요. 급여관리에서 부스트 시급으로 따로 보여요.')
    } catch (e) { console.error(e); alert('넣지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  // ── 설정 (사장님) ──
  const openSettings = () => setEdit(JSON.parse(JSON.stringify({ split: cfg.split, penaltyPct: cfg.penaltyPct, notice: cfg.notice || '', startDate: boostStart(cfg), extra: extraOf(cfg), exclude: cfg.exclude || [], firstTab: cfg.firstTab || 'guide', rules: cfg.rules || [] })))
  const setRule = (id, patch) => setEdit(e => ({ ...e, rules: e.rules.map(r => r.id === id ? { ...r, ...patch } : r) }))
  async function saveSettings() {
    const clean = {
      split: edit.split || DEFAULT_BOOST.split,
      penaltyPct: Math.max(0, Math.min(100, +edit.penaltyPct || 0)),
      startDate: edit.startDate || DEFAULT_BOOST.startDate,
      extra: { streakPct: +edit.extra.streakPct || 0, streakMax: +edit.extra.streakMax || 0, tenure: (edit.extra.tenure || []).filter(t => +t.months > 0 && +t.pct > 0).map(t => ({ months: +t.months, pct: +t.pct })), noPerfect: { months: +(edit.extra.noPerfect?.months) || 0, pct: +(edit.extra.noPerfect?.pct) || 0 } },
      notice: (edit.notice || '').trim(),
      exclude: (edit.exclude || []).filter(Boolean),
      firstTab: edit.firstTab || 'guide',
      rules: edit.rules.filter(r => +r.threshold > 0 && +r.amount > 0).map(r => ({ id: r.id, name: (r.name || '').trim(), slot: r.slot, days: r.days || 'all', threshold: +r.threshold, step1: isTwoStep(r) ? +r.step1 : 0, kind: 'wage', amount: +r.amount, on: r.on !== false })),
    }
    const badStep = edit.rules.find(r => +r.step1 > 0 && +r.threshold > 0 && +r.step1 >= +r.threshold)
    if (badStep && !window.confirm(`'${badStep.name || SLOT_LABEL[badStep.slot]}' 조건의 1단계 기준이 2단계 기준보다 작지 않아요. 1단계 없이 (한 번에 둘 다) 저장할까요?`)) return
    setBusy(true)
    clean.history = nextHistory(cfg, clean, todayStr)   // 오늘부터 이 설정, 지난 날은 그날 설정 그대로
    try { await setDoc(doc(db, 'boost', 'config'), clean); setCfg({ ...DEFAULT_BOOST, ...clean }); setEdit(null); setMsg('부스트 조건을 저장했어요') }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

  // 이 달 부스트 받은 사람 (횟수 순): 모두에게 보여 줌, 금액은 빼고
  const board = Object.entries(res.byUid).map(([uid, u]) => {
    const byRule = {}
    for (const it of u.items) { const k = it.rule.name || dayTag(it.rule) + SLOT_LABEL[it.rule.slot]; byRule[k] = (byRule[k] || 0) + 1 }
    return { uid, n: u.items.length, half: u.items.filter(it => it.half).length, byRule }
  }).filter(b => b.n > 0).sort((a, b) => b.n - a.n || String(nameOf(a.uid)).localeCompare(String(nameOf(b.uid)), 'ko'))
  const rewardText = x => `+${won(x.wage)}`
  // 조건 시급(시간당 + 금액) 몫과 개근·근속 % 몫을 나눠 보여 줌
  const splitText = x => !x.base && x.extra > 0 ? `+${won(x.wage)} (1단계 개근·근속 %)` : x.extra > 0 ? `+${won(x.wage)} (조건 시급 ${won(x.base)} + 개근·근속 ${won(x.extra)})` : `+${won(x.wage)} (조건 시급 ${won(x.base)})`
  const tabs = [['guide', '가이드'], ...(isOwner ? [['today', '오늘'], ['month', '모두의 부스트'], ['people', '직원별'], ['calc', '계산기'], ['settings', '설정']] : isStore ? [['today', '오늘'], ['month', '모두의 부스트'], ['calc', '계산기']] : [['today', '오늘'], ['mine', '내 부스트'], ['month', '모두의 부스트'], ['calc', '계산기']])]
  // 처음 보이는 탭: 사장님이 설정에서 고름 (기본 가이드). 그 역할에 없는 탭이면 가이드
  const first = tabs.some(t => t[0] === cfg.firstTab) ? cfg.firstTab : 'guide'
  const tab = tabs.some(t => t[0] === tabPick) ? tabPick : first

  return (
    <AstryxPage>
    <VStack gap={4} maxWidth={900}>
      <PageHeader title="부스트" sub="매출이 기준을 넘은 타임에 일한 사람은 시급이 올라가요" right={<MonthNav value={month} options={monthOpts} onChange={setMonth} label={mLabel}/>}/>
      {msg && <Banner status="info" title={msg} isDismissable onDismiss={() => setMsg('')}/>}
      {isOwner && todayStr < start && <Banner status="warning" title={`직원·매장 계정에는 ${startLabel}부터 보여요`} description="그 전까지는 '곧 시작해요' 안내만 보이고, 부스트도 그날부터 계산돼요. 공개일은 설정에서 바꿀 수 있어요."/>}

      <Banner status="info" title="부스트 조건은 바뀔 수 있어요" description={cfg.notice || DEFAULT_NOTICE}/>

      <LedgerCard title={splitDays && !allRules ? (isCur && todayEv && rules.some(r => r.days === 'event') ? '오늘은 할인·이벤트 기간 부스트 조건' : `오늘 (${WD[new Date(`${todayStr}T00:00:00`).getDay()]}요일) 부스트 조건`) : '지금 부스트 조건'}>
        {splitDays && (
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <Text type="supporting" color="secondary">{allRules ? '평일·토요일 조건을 모두 보고 있어요.' : nowRules.length ? '오늘 요일에 맞는 조건만 보여요.' : '오늘은 부스트 조건이 없는 날이에요.'}</Text>
            <Button size="sm" variant="ghost" label={allRules ? '오늘 조건만 보기' : '다른 요일 조건도 보기'} onClick={() => setAllRules(v => !v)}/>
          </HStack>
        )}
        {rules.length === 0 ? <Text color="secondary">{isOwner ? "'설정' 탭에서 조건을 만들어 주세요. 예: 오전 타임 매출 100만 원 넘으면 시급 +1,000원" : '아직 조건이 없어요. 사장님이 정하면 여기에 나와요.'}</Text> : (
          <Grid columns={{ minWidth: 220 }} gap={2}>
            {shownRules.map(r => (
              <Card key={r.id} variant="muted">
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text type="supporting" weight="bold" color="secondary">{r.name || SLOT_LABEL[r.slot]}</Text>
                    {r.days && r.days !== 'all' && <Badge variant={r.days === 'sat' ? 'blue' : r.days === 'event' ? 'warning' : 'neutral'} label={DAY_TYPES[r.days]}/>}
                  </HStack>
                  <Text type="supporting" color="secondary">{dayTag(r)}{SLOT_LABEL[r.slot]} 매출</Text>
                  {isTwoStep(r) ? <>
                    <Text type="large" weight="bold" hasTabularNumbers>1단계 {manLabel(step1Of(r))} 넘으면</Text>
                    <Text weight="bold" color="accent">개근·근속 % 부스트</Text>
                    <Text type="large" weight="bold" hasTabularNumbers>2단계 {manLabel(+r.threshold)} 넘으면</Text>
                    <Text weight="bold" color="accent" hasTabularNumbers>모두 시급 +{(+r.amount).toLocaleString('ko-KR')}원 더</Text>
                  </> : <>
                    <Text type="display-3" hasTabularNumbers>{manLabel(+r.threshold)} 넘으면</Text>
                    <Text type="large" weight="bold" color="accent" hasTabularNumbers>시급 +{(+r.amount).toLocaleString('ko-KR')}원</Text>
                  </>}
                </VStack>
              </Card>
            ))}
          </Grid>
        )}
        <Text type="supporting" color="secondary">타임 나누기, 개근·근속 추가 %, 지각·조퇴 규칙은 '가이드' 탭에 있어요.</Text>
      </LedgerCard>

      {myEx && (cfg.exclude || []).includes(user.uid) && (
        <Card>
          <VStack gap={1}>
            <Text weight="bold">이번엔 부스트 대상이 아니에요</Text>
            <Text type="supporting" color="secondary">사장님이 정한 대로 지금은 부스트를 받지 않아요. 궁금한 점은 사장님께 물어봐 주세요.</Text>
          </VStack>
        </Card>
      )}
      {myEx && !(cfg.exclude || []).includes(user.uid) && (
        <Card>
          <VStack gap={1}>
            <Text type="supporting" weight="bold" color="secondary">{mLabel(month)} 내 추가 부스트 (부스트 타임 시급에)</Text>
            <Text type="display-3" color={myEx.total > 0 ? 'accent' : 'secondary'} hasTabularNumbers>+{myEx.total}%</Text>
            {myEx.total > 0 && myWage > 0 && <Text weight="semibold" hasTabularNumbers>{`시급 ${myWage.toLocaleString('ko-KR')}원 × ${myEx.total}% = 부스트 타임마다 시간당 +${Math.round(myWage * myEx.total / 100).toLocaleString('ko-KR')}원 더`}</Text>}
            <Text type="supporting" hasTabularNumbers>{myEx.reduced ? '지난달 개근 못 함 · ' : `연속 개근 ${myEx.streak}달 +${myEx.streakPart}% · `}근속 {myEx.tenureM >= 12 ? `${Math.floor(myEx.tenureM / 12)}년${myEx.tenureM % 12 ? ` ${myEx.tenureM % 12}개월` : ''}` : `${myEx.tenureM}개월`} +{myEx.tenurePart}%</Text>
            {isCurMonth(month) && <Text type="supporting" weight="semibold">{`이번 달 개근하면 다음 달은 +${bonusParts(cfg, myEx.streak + 1, myEx.tenureM).total}%예요 (연속 개근 ${Math.min(myEx.streak + 1, +ex.streakMax || 0)}달${bonusParts(cfg, myEx.streak + 1, myEx.tenureM).tenurePart ? ` + 근속 ${bonusParts(cfg, myEx.streak + 1, myEx.tenureM).tenurePart}%` : ''}). 빠지면 근속 몫만 남아요.`}</Text>}
          </VStack>
        </Card>
      )}

      <PillTabs label="부스트" value={tab} onChange={setTab} items={tabs}/>

      {tab === 'guide' && <BoostGuide cfg={cfg} rules={rules}/>}

      {tab === 'today' && (
        <LedgerCard title={isCur ? `오늘 (${dayLabel(month, today)})` : '지난 달이에요'}>
          {!isCur ? <Text color="secondary">'이번 달' 또는 '달성한 날' 탭에서 그 달 기록을 볼 수 있어요.</Text> : todayRules.length === 0 ? <Text color="secondary">{rules.length ? '오늘은 해당하는 조건이 없어요.' : '조건이 없어요.'}</Text> : (
            <VStack gap={3}>
              {todayEv && todayRules.some(r => r.days === 'event') && <Banner status="info" title="오늘은 할인·이벤트 기간이라 이벤트용 조건이 적용돼요." description="할인 때문에 매장 부담이 커서 평소와 조건이 달라요."/>}
              {todayRules.map(r => {
                const sales = todaySales[r.slot] || 0, hit = sales >= +r.threshold, two = isTwoStep(r), s1 = step1Of(r), hit1 = sales >= s1
                const goal = two && !hit1 ? s1 : +r.threshold
                const mine = (res.byDay[today] || []).find(x => x.rule.id === r.id)?.people.find(p => p.uid === user.uid)
                return (
                  <VStack key={r.id} gap={1}>
                    <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                      <Text weight="semibold">{r.name || SLOT_LABEL[r.slot]}</Text>
                      <Badge variant={hit ? 'success' : hit1 ? 'info' : sales > 0 ? 'neutral' : 'neutral'} label={hit ? (two ? '2단계 달성' : '부스트 달성') : hit1 ? '1단계 달성' : sales > 0 ? `${two ? '1단계 ' : ''}${Math.floor(sales / s1 * 100)}%` : '아직 매출 기록 없음'}/>
                    </HStack>
                    <ProgressBar label={`${r.name || SLOT_LABEL[r.slot]} 진행`} isLabelHidden value={Math.min(sales, +r.threshold)} max={+r.threshold} variant={hit ? 'success' : 'accent'}/>
                    <Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[r.slot]} {won(sales)}{two ? ` / 1단계 ${won(s1)} · 2단계 ${won(r.threshold)}` : ` / 목표 ${won(r.threshold)}`}{!hit && sales > 0 ? ` · ${two ? (hit1 ? '2단계까지 ' : '1단계까지 ') : ''}${won(goal - sales)} 남음` : ''}</Text>
                    {two && hit1 && !hit && <Text type="supporting" weight="semibold">1단계 달성! 개근·근속 %가 있는 사람은 부스트가 붙어요. 2단계까지 넘으면 모두 시급 +{(+r.amount).toLocaleString('ko-KR')}원도 붙어요.</Text>}
                    {hit1 && (() => { const ps = (res.byDay[today] || []).find(x => x.rule.id === r.id)?.people || []; return ps.length ? <Text type="supporting" hasTabularNumbers>받는 사람: {ps.map(p => `${nameOf(p.uid)}${p.half ? '(절반)' : ''}`).join(' · ')}</Text> : null })()}
                    {mine && !isOwner && !isStore && <Text type="supporting" weight="semibold" color="accent">나도 받아요: {splitText(mine)} · 일한 시간 {hoursLabel(mine.mins)}{mine.step === 1 ? ' (1단계: 개근·근속 %만)' : ` × 시급 +${(+r.amount).toLocaleString('ko-KR')}원`}{mine.half ? ` (${mine.late ? '지각' : '조퇴'}이라 ${cfg.penaltyPct}%)` : ''}</Text>}
                  </VStack>
                )
              })}
              <Text type="supporting" color="secondary">매출은 매장에서 오전·미들·마감을 적을 때 바뀌어요. 시급 부스트는 일한 시간으로 계산해서 퇴근하면 확정돼요.</Text>
            </VStack>
          )}
        </LedgerCard>
      )}

      {tab === 'calc' && (
        <BoostCalc key={myWage} cfg={cfg} rules={rules} myUid={myEx ? user.uid : null}
          me={myEx ? { wage: myWage, streak: myEx.streak, tenureM: myEx.tenureM } : null}
          people={isOwner ? withWage.map(u => { const e = extraOfUid(u.uid); return { uid: u.uid, name: u.name, wage: u.baseWage, streak: e.streak, tenureM: e.tenureM } }) : null}/>
      )}

      {tab === 'mine' && (
        <LedgerCard title={`${mLabel(month)} 내 부스트`}>
          <Ledger rows={<>
            <LedgerRow label="조건 시급 (시간당 + 금액)" value={me.base || 0} text={won(me.base || 0)}/>
            {(me.extra || 0) > 0 && <LedgerRow label="개근·근속 추가 %" value={me.extra} text={won(me.extra)}/>}
            {me.adj ? <LedgerRow label="사장님이 고친 금액" value={me.adj} text={`${me.adj > 0 ? '+' : ''}${won(me.adj)}`}/> : null}
          </>} total={<LedgerRow label="시급 부스트 합계" value={me.wage} text={won(me.wage)} strong/>}/>
          {me.items.length === 0 && !(me.adjItems || []).length ? <Text color="secondary">이 달에 받은 부스트가 없어요.</Text> : (
            <List hasDividers edge="flush">
              {[...me.items].sort((a, b) => a.dd < b.dd ? 1 : -1).map((x, i) => (
                <ListItem key={i}
                  label={<Text weight="semibold" hasTabularNumbers>{dayLabel(month, x.dd)} · {x.rule.name || SLOT_LABEL[x.rule.slot]}</Text>}
                  description={<Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[x.rule.slot]} 매출 {won(x.sales)} · 일한 시간 {hoursLabel(x.mins)} · 조건 {won(x.base)}{x.extra ? ` + 시급 ${x.bonus}% ${won(x.extra)}` : ''}{x.half ? ` · ${x.late ? '지각' : '조퇴'}이라 ${cfg.penaltyPct}%` : ''}{x.skipped ? ` · ${SLOT_LABEL[x.skipped]}도 달성했지만 하나만 받아요` : ''}</Text>}
                  endContent={<Badge variant={x.half ? 'warning' : 'success'} label={rewardText(x)}/>}/>
              ))}
            </List>
          )}
          {(me.adjItems || []).length > 0 && (
            <VStack gap={1}>
              <Text type="supporting" weight="bold">사장님이 고친 금액</Text>
              {me.adjItems.map(a => <Text key={a.id} type="supporting" hasTabularNumbers>{`${dayLabel(month, a.dd)} ${+a.amount > 0 ? '+' : ''}${won(+a.amount)}${a.note ? ` · ${a.note}` : ''}`}</Text>)}
            </VStack>
          )}
          {paid[user.uid]?.wage ? <Text type="supporting" color="secondary">급여 상여에 들어감: {won(paid[user.uid].wage)}</Text> : <Text type="supporting" color="secondary">시급 부스트는 사장님이 확인한 뒤 그 달 급여의 상여로 들어가요.</Text>}
        </LedgerCard>
      )}

      {tab === 'month' && isStore && (() => {
        const sb = Object.entries(mdoc.board || {}).map(([uid, b]) => ({ uid, ...b })).filter(b => b.n > 0).sort((a, b) => b.wage - a.wage || b.n - a.n)
        const at = mdoc.boardAt ? new Date(mdoc.boardAt) : null
        return (
          <LedgerCard title={`${mLabel(month)} 부스트로 더 받은 사람`}>
            {sb.length === 0 ? <Text color="secondary">{board.length ? '사장님이 확인하면 금액이 나와요.' : '이 달에 부스트를 받은 사람이 없어요.'}</Text> : <>
              <List hasDividers edge="flush">
                {sb.map((b, i) => (
                  <ListItem key={b.uid}
                    label={<Text weight="semibold">{i + 1}. {nameOf(b.uid)}</Text>}
                    description={<Text type="supporting" color="secondary" hasTabularNumbers>{b.n}번 받음</Text>}
                    endContent={<Text type="large" weight="bold" color="accent" hasTabularNumbers>+{won(b.wage)}</Text>}/>
                ))}
              </List>
              <Ledger rows={null} total={<LedgerRow label="모두 합쳐" value={sb.reduce((a, b) => a + b.wage, 0)} text={`+${won(sb.reduce((a, b) => a + b.wage, 0))}`} strong/>}/>
              {at && <Text type="supporting" color="secondary">{`${at.getMonth() + 1}월 ${at.getDate()}일 ${pad(at.getHours())}:${pad(at.getMinutes())} 기준이에요. 사장님이 부스트나 급여관리 화면을 열면 새로 계산돼요.`}</Text>}
            </>}
          </LedgerCard>
        )
      })()}

      {tab === 'month' && !isStore && board.length > 0 && (
        <LedgerCard title={`${mLabel(month)} 부스트 받은 사람`}>
          <List hasDividers edge="flush">
            {board.map((b, i) => (
              <ListItem key={b.uid}
                label={<Text weight={b.uid === user.uid ? 'bold' : 'semibold'} color={b.uid === user.uid ? 'accent' : 'primary'}>{i + 1}. {nameOf(b.uid)}{b.uid === user.uid ? ' (나)' : ''}</Text>}
                description={<HStack gap={1} wrap="wrap">{Object.entries(b.byRule).map(([name, n]) => <Badge key={name} variant="success" label={`${name} ${n}번`}/>)}{b.half > 0 && <Badge variant="warning" label={`지각·조퇴로 절반 ${b.half}번`}/>}{extraOfUid(b.uid).total > 0 && <Badge variant="info" label={`추가 +${extraOfUid(b.uid).total}%`}/>}</HStack>}
                endContent={<VStack gap={0} hAlign="end"><Text weight="bold" hasTabularNumbers>{b.n}번</Text><Text type="supporting" weight="semibold" color="accent" hasTabularNumbers>조건 시급 +{won(res.byUid[b.uid]?.base || 0)}</Text>{(isOwner || b.uid === user.uid) && (res.byUid[b.uid]?.extra || 0) > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>개근·근속 +{won(res.byUid[b.uid].extra)}</Text>}</VStack>}/>
            ))}
          </List>
          <Text type="supporting" color="secondary">누가 몇 번 받았는지와 조건 시급(일한 시간 × 시급 + 금액)으로 더 받은 돈이 보여요. 개근·근속 % 몫은 본인과 사장님만 봐요.</Text>
        </LedgerCard>
      )}

      {tab === 'month' && (
        <LedgerCard title={`${mLabel(month)} 달성한 날`}>
          {hitDays.length === 0 ? <Text color="secondary">이 달에 달성한 부스트가 없어요.</Text> : hitDays.map(([dd, list], di) => (
            <VStack key={dd} gap={2}>
              {di > 0 && <Divider/>}
              <Text weight="bold" hasTabularNumbers>{dayLabel(month, dd)}</Text>
              {list.filter(x => x.hit).map(x => (
                <VStack key={x.rule.id} gap={1}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Badge variant={x.full ? 'success' : 'info'} label={x.rule.name || SLOT_LABEL[x.rule.slot]}/>
                    {isTwoStep(x.rule) && <Badge variant={x.full ? 'success' : 'info'} label={x.full ? '2단계' : '1단계만'}/>}
                    <Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[x.rule.slot]} {won(x.sales)} ({isTwoStep(x.rule) ? `1단계 ${won(step1Of(x.rule))} · 2단계 ${won(x.rule.threshold)}` : `목표 ${won(x.rule.threshold)}`})</Text>
                  </HStack>
                  {isOwner
                    ? (x.people.length ? <Text type="supporting" hasTabularNumbers>{x.people.map(p => `${nameOf(p.uid)} ${rewardText(p)}${p.half ? '(절반)' : ''}`).join(' · ')}</Text> : <Text type="supporting" color="secondary">그 타임에 출퇴근 기록이 있는 직원이 없어요</Text>)
                    : <VStack gap={0}>
                        {x.people.length ? <Text type="supporting" hasTabularNumbers>받은 사람: {x.people.map(p => `${nameOf(p.uid)}${p.half && !isStore ? '(절반)' : ''}`).join(' · ')}</Text> : <Text type="supporting" color="secondary">그 타임에 출퇴근 기록이 있는 직원이 없어요</Text>}
                        {(() => { const p = x.people.find(q => q.uid === user.uid); return p ? <Text type="supporting" weight="semibold" color="accent">나: {splitText(p)}{p.half ? ` (${cfg.penaltyPct}%)` : ''}</Text> : null })()}
                      </VStack>}
                </VStack>
              ))}
            </VStack>
          ))}
        </LedgerCard>
      )}

      {tab === 'people' && isOwner && (
        <LedgerCard title={`${mLabel(month)} 직원별 부스트`}>
          <Table data={staff.map(s => ({ id: s.uid, ...s, r: res.byUid[s.uid] || { wage: 0, points: 0, items: [] }, p: paid[s.uid] || {} }))} idKey="id" density="compact" columns={[
            { key: 'name', header: '이름', renderCell: r => <HStack gap={1} vAlign="center"><Text weight="semibold">{r.name}</Text>{(cfg.exclude || []).includes(r.id) && <Badge variant="neutral" label="부스트 제외"/>}</HStack> },
            { key: 'ex', header: '추가', renderCell: r => { const e = extraOfUid(r.id), w = withWage.find(u => u.uid === r.id)?.baseWage || 0; return <VStack gap={0}><Text weight="semibold" hasTabularNumbers>+{e.total}%{e.total > 0 && w > 0 ? ` (시간당 +${Math.round(w * e.total / 100).toLocaleString('ko-KR')}원)` : ''}</Text><Text type="supporting" color="secondary" hasTabularNumbers>개근 {e.streak}달 · 근속 {e.tenureM}개월</Text></VStack> } },
            { key: 'n', header: '받은 횟수', renderCell: r => <Text hasTabularNumbers>{r.r.items.length}번{r.r.items.some(x => x.half) ? ` (절반 ${r.r.items.filter(x => x.half).length})` : ''}</Text> },
            { key: 'wage', header: '시급 부스트', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{won(r.r.wage)}</Text>{r.r.items.length > 0 ? <Text type="supporting" color="secondary" hasTabularNumbers>조건 시급 {won(r.r.base || 0)}{r.r.extra > 0 ? ` + 개근·근속 ${won(r.r.extra)}` : ''}</Text> : null}{r.r.adj ? <Text type="supporting" color="accent" hasTabularNumbers>사장님 조정 {r.r.adj > 0 ? '+' : ''}{won(r.r.adj)}</Text> : null}{r.p.wage ? <Text type="supporting" color="secondary" hasTabularNumbers>상여에 넣음 {won(r.p.wage)}</Text> : null}</VStack> },
          ]}/>
          <HStack gap={2} wrap="wrap">
            <Button variant="primary" label="시급 부스트를 상여에 넣기" isDisabled={busy} onClick={payWage}/>
          </HStack>
          <Text type="supporting" color="secondary">이미 넣은 만큼은 빼고 새로 생긴 부스트만 넣어요. 달 중간에 넣어도 되고, 달이 끝난 뒤 한 번에 넣어도 돼요.</Text>
        </LedgerCard>
      )}
      {tab === 'people' && isOwner && (
        <AdjustCard month={month} staff={staff} adjust={mdoc.adjust || {}} paid={paid} onSaved={a => setMdoc(d => ({ ...d, adjust: a }))}/>
      )}

      {tab === 'settings' && isOwner && (
        <LedgerCard title="부스트 설정" right={!edit && <Button size="sm" label="고치기" onClick={openSettings}/>}>
          {!edit ? <Text color="secondary">'고치기'를 눌러 오전·오후를 나누는 시각, 지각·조퇴 때 받는 비율, 부스트 조건을 바꿔요.</Text> : (
            <VStack gap={3}>
              <HStack gap={3} wrap="wrap" vAlign="end">
                <VStack gap={1}><Text type="label">오전·오후 나누는 시각</Text><TimeSelect value={edit.split} onChange={v => setEdit(e => ({ ...e, split: v }))} label="나누는 시각" step={30}/></VStack>
                <TextInput label="지각·조퇴한 날 받는 비율 (%)" inputMode="numeric" width={200} value={String(edit.penaltyPct ?? '')} onChange={v => setEdit(e => ({ ...e, penaltyPct: moneyIn(v) }))}/>
              </HStack>
              <Card variant="muted">
                <VStack gap={2}>
                  <Text weight="bold">부스트에서 뺄 직원</Text>
                  <Text type="supporting" color="secondary">체크한 직원은 조건이 달성돼도 부스트를 받지 않아요 (그 직원 화면에는 '이번엔 부스트 대상이 아니에요'가 보여요). 날짜와 상관없이 그 직원의 모든 달 부스트 계산에서 빠지고, 체크를 풀면 다시 계산돼요. 이미 상여에 넣은 돈은 그대로예요.</Text>
                  <HStack gap={3} wrap="wrap">
                    {staff.map(u => (
                      <CheckboxInput key={u.uid} label={u.name || '이름 없음'} value={(edit.exclude || []).includes(u.uid)}
                        onChange={v => setEdit(e => ({ ...e, exclude: v ? [...new Set([...(e.exclude || []), u.uid])] : (e.exclude || []).filter(x => x !== u.uid) }))}/>
                    ))}
                  </HStack>
                </VStack>
              </Card>
              <Card variant="muted">
                <VStack gap={2}>
                  <Text weight="bold">오래·성실하게 일한 사람 추가 (%)</Text>
                  <HStack gap={2} wrap="wrap">
                    <TextInput label="연속 개근 1달마다 (%)" inputMode="numeric" width={170} value={String(edit.extra.streakPct ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, streakPct: moneyIn(v) } }))}/>
                    <TextInput label="최대 몇 달까지" inputMode="numeric" width={130} value={String(edit.extra.streakMax ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, streakMax: moneyIn(v) } }))}/>
                  </HStack>
                  {(edit.extra.tenure || []).map((t, i) => (
                    <HStack key={i} gap={2} wrap="wrap" vAlign="end">
                      <TextInput label={`근속 단계 ${i + 1}: 몇 개월 이상`} inputMode="numeric" width={170} value={String(t.months ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, tenure: e.extra.tenure.map((x, j) => j === i ? { ...x, months: moneyIn(v) } : x) } }))}/>
                      <TextInput label="추가 (%)" inputMode="numeric" width={100} value={String(t.pct ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, tenure: e.extra.tenure.map((x, j) => j === i ? { ...x, pct: moneyIn(v) } : x) } }))}/>
                      <Button size="sm" variant="ghost" label="빼기" onClick={() => setEdit(e => ({ ...e, extra: { ...e.extra, tenure: e.extra.tenure.filter((_, j) => j !== i) } }))}/>
                    </HStack>
                  ))}
                  <HStack><Button size="sm" label="+ 근속 단계" onClick={() => setEdit(e => ({ ...e, extra: { ...e.extra, tenure: [...(e.extra.tenure || []), { months: '', pct: '' }] } }))}/></HStack>
                  <HStack gap={2} wrap="wrap" vAlign="end">
                    <TextInput label="지난달 개근 못 했을 때: 근속 몇 개월 이상" inputMode="numeric" width={260} value={String(edit.extra.noPerfect?.months ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, noPerfect: { ...(e.extra.noPerfect || {}), months: moneyIn(v) } } }))}/>
                    <TextInput label="추가 (%)" inputMode="numeric" width={100} value={String(edit.extra.noPerfect?.pct ?? '')} onChange={v => setEdit(e => ({ ...e, extra: { ...e.extra, noPerfect: { ...(e.extra.noPerfect || {}), pct: moneyIn(v) } } }))}/>
                  </HStack>
                  <Text type="supporting" color="secondary">지난달 개근이면 연속 개근과 근속 중 가장 높은 단계를 더해서 붙여요. 개근을 못 했으면 위 근속 한 줄만 붙어요. 근속 12개월 = 1년.</Text>
                </VStack>
              </Card>
              <HStack><Selector label="부스트 탭을 열면 처음 보이는 화면" width={260} value={edit.firstTab || 'guide'} onChange={v => v && setEdit(e => ({ ...e, firstTab: v }))}
                options={[{ value: 'guide', label: '가이드' }, { value: 'today', label: '오늘' }, { value: 'month', label: '모두의 부스트' }, { value: 'calc', label: '계산기' }]}/></HStack>
              <HStack><DateInput label="공개일 (이 날부터 직원에게 보이고 부스트를 셈)" value={edit.startDate || ''} onChange={v => setEdit(e => ({ ...e, startDate: v || '' }))}/></HStack>
              <TextInput label="맨 위 안내 문구" isOptional placeholder={DEFAULT_NOTICE} value={edit.notice || ''} onChange={v => setEdit(e => ({ ...e, notice: v }))}/>
              <Text type="supporting" color="secondary">나누는 시각은 미들 매출을 적는 때쯤으로 맞추세요. 그 전에 일한 시간은 오전 타임, 그 뒤는 오후 타임으로 계산해요.</Text>
              {edit.rules.map((r, i) => (
                <Card key={r.id} variant="muted">
                  <VStack gap={2}>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <TextInput label={`조건 ${i + 1} 이름`} isOptional placeholder="오전 대박" width={150} value={r.name || ''} onChange={v => setRule(r.id, { name: v })}/>
                      <Selector label="요일" value={r.days || 'all'} onChange={v => v && setRule(r.id, { days: v })} options={[{ value: 'all', label: '매일' }, { value: 'weekday', label: '평일 (월~금)' }, { value: 'sat', label: '토요일' }, { value: 'event', label: '할인·이벤트 기간' }]}/>
                      <Selector label="타임" value={r.slot} onChange={v => v && setRule(r.id, { slot: v })} options={[{ value: 'am', label: '오전 타임' }, { value: 'pm', label: '오후 타임' }, { value: 'day', label: '하루 전체' }]}/>
                    </HStack>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <TextInput label="1단계 기준 매출 (개근·근속 %)" isOptional placeholder="비우면 한 번에" inputMode="numeric" width={210} value={+r.step1 ? moneyShow(r.step1) : (r.step1 === 0 || r.step1 === "0" ? "" : moneyShow(r.step1))} onChange={v => setRule(r.id, { step1: moneyIn(v) })}/>
                      <TextInput label={+r.step1 > 0 ? '2단계 기준 매출 (시급 +)' : '기준 매출 (원)'} inputMode="numeric" width={190} value={moneyShow(r.threshold)} onChange={v => setRule(r.id, { threshold: moneyIn(v) })}/>
                    </HStack>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <TextInput label="시급에 더할 금액 (원)" inputMode="numeric" width={160} value={moneyShow(r.amount)} onChange={v => setRule(r.id, { amount: moneyIn(v) })}/>
                      <CheckboxInput label="켜기" value={r.on !== false} onChange={v => setRule(r.id, { on: v })}/>
                      {(r.days || 'all') !== 'sat' && r.days !== 'event' && <Button size="sm" label="토요일용으로 복사" onClick={() => setEdit(e => ({ ...e, rules: [...e.rules.map(x => x.id === r.id && (x.days || 'all') === 'all' ? { ...x, days: 'weekday' } : x), { ...r, id: newId(), name: r.name ? `${r.name} (토)` : '', days: 'sat' }] }))}/>}
                      {r.days !== 'event' && <Button size="sm" label="이벤트용으로 복사" onClick={() => setEdit(e => ({ ...e, rules: [...e.rules, { ...r, id: newId(), name: r.name ? `${r.name} (이벤트)` : '', days: 'event' }] }))}/>}
                      <Button size="sm" variant="ghost" label="이 조건 빼기" onClick={() => setEdit(e => ({ ...e, rules: e.rules.filter(x => x.id !== r.id) }))}/>
                    </HStack>
                    {+r.threshold > 0 && +r.amount > 0 && <Text type="supporting" color="secondary">{ruleText(r)}</Text>}
                    {+r.step1 > 0 && +r.threshold > 0 && +r.step1 >= +r.threshold && <Text type="supporting" weight="bold" color="accent">1단계 기준은 2단계 기준보다 작아야 해요.</Text>}
                  </VStack>
                </Card>
              ))}
              <Text type="supporting" color="secondary">단계로 나누기: '1단계 기준 매출'을 넣으면 그 매출을 넘었을 때 개근·근속 %만 붙고, 2단계 기준까지 넘으면 모두에게 시급 +금액이 더 붙어요. 비워 두면 지금처럼 기준 하나를 넘을 때 둘 다 붙어요.</Text>
              <Text type="supporting" color="secondary">'할인·이벤트 기간' 조건은 매출분석의 할인·이벤트 일정에서 '부스트 따로 적용'을 체크한 기간에만 쓰여요. 그 기간에는 평소 조건 대신 이벤트용 조건만 적용하고, 이벤트용 조건이 없으면 평소 조건 그대로예요.</Text>
              <HStack><Button size="sm" label="+ 조건" onClick={() => setEdit(e => ({ ...e, rules: [...e.rules, { id: newId(), name: '', slot: 'am', days: 'all', threshold: '', kind: 'wage', amount: '', on: true }] }))}/></HStack>
              <HStack gap={2}>
                <Button variant="primary" label="저장" isDisabled={busy} onClick={saveSettings}/>
                <Button variant="ghost" label="취소" onClick={() => setEdit(null)}/>
              </HStack>
            </VStack>
          )}
        </LedgerCard>
      )}
    </VStack>
    </AstryxPage>
  )
}

// 사장님이 부스트 금액을 직접 고치기 (설정이 잘못돼 너무 많거나 적게 나왔을 때). boost/{ym}.adjust = {uid: [{id, dd, amount, note, at}]}
function AdjustCard({ month, staff, adjust, paid, onSaved }) {
  const [f, setF] = useState({ uid: '', dd: '', sign: 'plus', amount: '', note: '' })
  const [busy, setBusy] = useState(false)
  const days = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate()
  const nameOf = uid => staff.find(s => s.uid === uid)?.name || '—'
  async function write(uid, fn) {
    setBusy(true)
    try {
      const cur = ((await getDoc(doc(db, 'boost', month))).data() || {}).adjust || {}   // 다시 읽고 그 사람 것만 바꿈
      const list = fn(cur[uid] || [])
      await setDoc(doc(db, 'boost', month), { adjust: { [uid]: list } }, { merge: true })
      onSaved({ ...cur, [uid]: list })
    } catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  const add = () => {
    const amt = Math.round(+f.amount || 0) * (f.sign === 'minus' ? -1 : 1)
    if (!f.uid || !f.dd || !amt) return alert('직원, 날짜, 금액을 넣어 주세요')
    write(f.uid, l => [...l, { id: Date.now().toString(36), dd: f.dd, amount: amt, note: f.note.trim(), at: new Date().toISOString() }])
      .then(() => setF(x => ({ ...x, amount: '', note: '' })))
  }
  const all = Object.entries(adjust).flatMap(([uid, l]) => (l || []).map(a => ({ uid, ...a }))).sort((a, b) => a.dd < b.dd ? 1 : -1)
  return (
    <LedgerCard title="부스트 금액 고치기">
      <Text type="supporting" color="secondary">지난 날의 부스트는 그날 설정으로 계산돼서, 다음에 조건을 바꿔도 달라지지 않아요. 설정이 잘못돼 너무 많거나 적게 나온 날은 여기서 더하거나 빼 주세요. 직원 화면의 내 부스트에 메모와 함께 보여요.</Text>
      <HStack gap={2} wrap="wrap" vAlign="end">
        <Selector label="직원" width={150} value={f.uid} onChange={v => setF(x => ({ ...x, uid: v || '' }))} options={[{ value: '', label: '고르세요' }, ...staff.map(u => ({ value: u.uid, label: u.name || '이름 없음' }))]}/>
        <Selector label="날짜" width={110} value={f.dd} onChange={v => setF(x => ({ ...x, dd: v || '' }))} options={[{ value: '', label: '고르세요' }, ...Array.from({ length: days }, (_, i) => { const dd = pad(i + 1); return { value: dd, label: dayLabel(month, dd) } })]}/>
        <Selector label="더하기·빼기" width={120} value={f.sign} onChange={v => v && setF(x => ({ ...x, sign: v }))} options={[{ value: 'plus', label: '더 주기 +' }, { value: 'minus', label: '빼기 −' }]}/>
        <TextInput label="금액 (원)" inputMode="numeric" width={130} value={moneyShow(f.amount)} onChange={v => setF(x => ({ ...x, amount: moneyIn(v) }))}/>
        <TextInput label="메모" isOptional placeholder="예: 조건 금액 잘못 넣음" width={220} value={f.note} onChange={v => setF(x => ({ ...x, note: v }))}/>
        <Button variant="primary" label="고치기" isDisabled={busy} onClick={add}/>
      </HStack>
      {all.length > 0 && (
        <List hasDividers edge="flush">
          {all.map(a => (
            <ListItem key={a.uid + a.id}
              label={<Text weight="semibold" hasTabularNumbers>{nameOf(a.uid)} · {dayLabel(month, a.dd)} · {+a.amount > 0 ? '+' : ''}{won(+a.amount)}</Text>}
              description={a.note ? <Text type="supporting" color="secondary">{a.note}</Text> : undefined}
              endContent={<Button size="sm" variant="ghost" label="지우기" isDisabled={busy} onClick={() => window.confirm('이 조정을 지울까요?') && write(a.uid, l => l.filter(x => x.id !== a.id))}/>}/>
          ))}
        </List>
      )}
      {Object.values(paid || {}).some(p => p?.wage) && <Text type="supporting" color="secondary">이미 상여에 넣은 뒤 고쳤다면, 더 준 만큼은 '상여에 넣기'로 넣어지고 뺀 만큼은 급여관리 상여에서 직접 줄여 주세요.</Text>}
    </LedgerCard>
  )
}
