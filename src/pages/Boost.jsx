// 부스트 (/boost, 직원·사장님·매장계정): 오전·오후 타임 매출이 기준을 넘으면 그 타임에 일한 직원이 시급 추가나 포인트를 받음.
// 그날 지각·조퇴하면 절반. 사장님이 설정에서 조건을 정하고, 달마다 '상여로 넣기'·'포인트 주기'로 지급. 계산은 src/lib/boost.js
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { doc, getDoc, setDoc, getDocs, collection, arrayUnion } from 'firebase/firestore'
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
import { TabList, Tab } from '@astryxdesign/core/TabList'
import { AstryxPage, PageHeader, MonthNav, LedgerCard, Ledger, LedgerRow } from '../astryx/AstryxPage'
import TimeSelect from '../astryx/TimeSelect'
import { useAuth } from '../AuthContext'
import { DEFAULT_BOOST, SLOT_LABEL, computeBoost, ruleText, syncBoostMonth, boostStart, bonusParts, extraOf, tenureAt } from '../lib/boost'
import { perfectStreaks } from '../lib/avatarRules'
import { DateInput } from '@astryxdesign/core/DateInput'
import { syncPayslipsQuiet } from '../lib/privateInfo'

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
  const [tab, setTab] = useState('today')
  const [edit, setEdit] = useState(null)        // 설정 편집 사본
  const [busy, setBusy] = useState(false)
  const [streaks, setStreaks] = useState({})   // uid → 이 달 시작 기준 연속 개근 개월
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
        us.forEach(d => { const u = d.data(); if (u.status === 'approved' && !['owner', 'store', 'investor'].includes(u.role)) people.push({ uid: d.id, ...u }) })
        people.sort((x, y) => String(x.name).localeCompare(String(y.name), 'ko'))
        setStaff(people)
        // 연속 개근 (지난달부터 거꾸로): 이 달 1일 기준
        perfectStreaks(people, new Date(+month.slice(0,4), +month.slice(5,7) - 1, 1)).then(st => { if (!off) setStreaks(st) }).catch(e => console.warn('연속 개근을 못 셌어요', e))
      } catch (e) { console.error(e); setMsg('불러오지 못했어요. 새로고침해 주세요.') }
    })()
    return () => { off = true }
  }, [user?.uid, isOwner, isStore, month]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!cfg) return <AstryxPage><Text color="secondary">{msg || '불러오는 중...'}</Text></AstryxPage>

  // 공개 전: 직원·매장계정은 안내만 (사장님은 미리 보고 설정)
  const start = boostStart(cfg), todayStr = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}` })()
  const startLabel = `${+start.slice(5,7)}월 ${+start.slice(8)}일 (${DAYS_KR[new Date(+start.slice(0,4), +start.slice(5,7) - 1, +start.slice(8,10)).getDay()]})`
  if (!isOwner && todayStr < start) return (
    <AstryxPage>
    <VStack gap={4} maxWidth={720}>
      <PageHeader title="부스트" sub="매출이 기준을 넘은 타임에 일한 사람은 시급이 오르거나 포인트를 받아요"/>
      <Card>
        <VStack gap={3} hAlign="center">
          <Badge variant="info" label="곧 시작해요"/>
          <Text type="display-3" justify="center">{startLabel}부터 열려요</Text>
          <Text color="secondary" justify="center">그날부터 오전·오후 타임 매출이 목표를 넘으면, 그 타임에 일한 사람은 시급이 오르거나 포인트를 받아요.</Text>
          <Text color="secondary" justify="center">지각·조퇴 없이 제시간에 일할수록 더 많이 받아요. 조건은 시작하는 날 여기에 나와요.</Text>
        </VStack>
      </Card>
    </VStack>
    </AstryxPage>
  )

  const days = mdoc.days || {}
  const res = computeBoost({ ym: month, cfg, days, att, staff, streaks })
  const ex = extraOf(cfg)
  const refDate = isCurMonth(month) ? new Date() : new Date(+month.slice(0,4), +month.slice(5,7), 0)
  const extraOfUid = uid => { const u = staff.find(x => x.uid === uid); return { streak: streaks[uid] || 0, tenureM: tenureAt(u?.joinDate, refDate), ...bonusParts(cfg, streaks[uid] || 0, tenureAt(u?.joinDate, refDate)) } }
  const tierText = (ex.tenure || []).filter(t => +t.months > 0).sort((a, b) => a.months - b.months).map(t => `${+t.months % 12 === 0 ? `${+t.months / 12}년` : `${t.months}개월`} +${t.pct}%`).join(' · ')
  const streakText = Array.from({ length: +ex.streakMax || 0 }, (_, i) => `${i + 1}달${i + 1 === +ex.streakMax ? ' 이상' : ''} +${(i + 1) * (+ex.streakPct || 0)}%`).join(' · ')
  const myEx = !isOwner && !isStore ? extraOfUid(user.uid) : null
  const rules = (cfg.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0)
  const nameOf = uid => staff.find(s => s.uid === uid)?.name || '—'
  const isCur = month === thisMonth()
  const today = isCur ? todayDD() : null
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
      const bs = await getDoc(doc(db, 'bonuses', month)), b = bs.exists() ? bs.data() : {}
      const [y, m] = month.split('-').map(Number), last = `${month}-${pad(new Date(y, m, 0).getDate())}`
      for (const r of rows) b[r.uid] = [...(b[r.uid] || []), { id: `boost-${newId()}`, date: last, amount: r.amount, memo: `${m}월 매출 부스트 (시급 추가)` }]
      await setDoc(doc(db, 'bonuses', month), b)
      syncPayslipsQuiet(month)
      const np = { ...paid }; for (const r of rows) np[r.uid] = { ...(np[r.uid] || {}), wage: (np[r.uid]?.wage || 0) + r.amount, at: new Date().toISOString() }
      await setDoc(doc(db, 'boost', month), { paid: np }, { merge: true })
      setMdoc(d => ({ ...d, paid: np })); setMsg('상여에 넣었어요. 급여관리에서 확인할 수 있어요.')
    } catch (e) { console.error(e); alert('넣지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  async function payPoints() {
    const rows = staff.map(s => ({ uid: s.uid, amount: (res.byUid[s.uid]?.points || 0) - (paid[s.uid]?.points || 0) })).filter(r => r.amount > 0)
    if (!rows.length) return alert('새로 줄 포인트 부스트가 없어요')
    if (!window.confirm(`${rows.map(r => `${nameOf(r.uid)} ${r.amount}P`).join(', ')}\n\n포인트로 줄까요?`)) return
    setBusy(true)
    try {
      const now = new Date(), date = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`
      for (const r of rows) await setDoc(doc(db, 'points', r.uid), { games: arrayUnion({ id: `boost-${month}-${r.uid}-${newId()}`, date, amount: r.amount, note: `${+month.slice(5)}월 매출 부스트` }) }, { merge: true })
      const np = { ...paid }; for (const r of rows) np[r.uid] = { ...(np[r.uid] || {}), points: (np[r.uid]?.points || 0) + r.amount, at: new Date().toISOString() }
      await setDoc(doc(db, 'boost', month), { paid: np }, { merge: true })
      setMdoc(d => ({ ...d, paid: np })); setMsg('포인트를 줬어요. 포인트 탭에 바로 보여요.')
    } catch (e) { console.error(e); alert('주지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

  // ── 설정 (사장님) ──
  const openSettings = () => setEdit(JSON.parse(JSON.stringify({ split: cfg.split, penaltyPct: cfg.penaltyPct, notice: cfg.notice || '', startDate: boostStart(cfg), extra: extraOf(cfg), rules: cfg.rules || [] })))
  const setRule = (id, patch) => setEdit(e => ({ ...e, rules: e.rules.map(r => r.id === id ? { ...r, ...patch } : r) }))
  async function saveSettings() {
    const clean = {
      split: edit.split || DEFAULT_BOOST.split,
      penaltyPct: Math.max(0, Math.min(100, +edit.penaltyPct || 0)),
      startDate: edit.startDate || DEFAULT_BOOST.startDate,
      extra: { streakPct: +edit.extra.streakPct || 0, streakMax: +edit.extra.streakMax || 0, tenure: (edit.extra.tenure || []).filter(t => +t.months > 0 && +t.pct > 0).map(t => ({ months: +t.months, pct: +t.pct })) },
      notice: (edit.notice || '').trim(),
      rules: edit.rules.filter(r => +r.threshold > 0 && +r.amount > 0).map(r => ({ id: r.id, name: (r.name || '').trim(), slot: r.slot, threshold: +r.threshold, kind: r.kind, amount: +r.amount, on: r.on !== false })),
    }
    setBusy(true)
    try { await setDoc(doc(db, 'boost', 'config'), clean); setCfg({ ...DEFAULT_BOOST, ...clean }); setEdit(null); setMsg('부스트 조건을 저장했어요') }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

  // 이 달 부스트 받은 사람 (횟수 순): 모두에게 보여 줌, 금액은 빼고
  const board = Object.entries(res.byUid).map(([uid, u]) => {
    const byRule = {}
    for (const it of u.items) { const k = it.rule.name || SLOT_LABEL[it.rule.slot]; byRule[k] = (byRule[k] || 0) + 1 }
    return { uid, n: u.items.length, half: u.items.filter(it => it.half).length, byRule }
  }).filter(b => b.n > 0).sort((a, b) => b.n - a.n || String(nameOf(a.uid)).localeCompare(String(nameOf(b.uid)), 'ko'))
  const rewardText = x => [x.wage ? `+${won(x.wage)}` : '', x.points ? `+${x.points}P` : ''].filter(Boolean).join(' · ')
  const tabs = isOwner ? [['today', '오늘'], ['month', '모두의 부스트'], ['people', '직원별'], ['settings', '설정']] : isStore ? [['today', '오늘'], ['month', '모두의 부스트']] : [['today', '오늘'], ['mine', '내 부스트'], ['month', '모두의 부스트']]

  return (
    <AstryxPage>
    <VStack gap={4} maxWidth={900}>
      <PageHeader title="부스트" sub="매출이 기준을 넘은 타임에 일한 사람은 시급이 오르거나 포인트를 받아요" right={<MonthNav value={month} options={monthOpts} onChange={setMonth} label={mLabel}/>}/>
      {msg && <Banner status="info" title={msg} isDismissable onDismiss={() => setMsg('')}/>}
      {isOwner && todayStr < start && <Banner status="warning" title={`직원·매장 계정에는 ${startLabel}부터 보여요`} description="그 전까지는 '곧 시작해요' 안내만 보이고, 부스트도 그날부터 계산돼요. 공개일은 설정에서 바꿀 수 있어요."/>}

      <Banner status="info" title="부스트 조건은 바뀔 수 있어요" description={cfg.notice || DEFAULT_NOTICE}/>

      <LedgerCard title="지금 부스트 조건">
        {rules.length === 0 ? <Text color="secondary">{isOwner ? "'설정' 탭에서 조건을 만들어 주세요. 예: 오전 타임 매출 100만 원 넘으면 시급 +1,000원" : '아직 조건이 없어요. 사장님이 정하면 여기에 나와요.'}</Text> : (
          <Grid columns={{ minWidth: 220 }} gap={2}>
            {rules.map(r => (
              <Card key={r.id} variant="muted">
                <VStack gap={1}>
                  <Text type="supporting" weight="bold" color="secondary">{r.name || SLOT_LABEL[r.slot]}</Text>
                  <Text type="supporting" color="secondary">{SLOT_LABEL[r.slot]} 매출</Text>
                  <Text type="display-3" hasTabularNumbers>{manLabel(+r.threshold)} 넘으면</Text>
                  <Text type="large" weight="bold" color="accent" hasTabularNumbers>{r.kind === 'wage' ? `시급 +${(+r.amount).toLocaleString('ko-KR')}원` : `${(+r.amount).toLocaleString('ko-KR')}포인트`}</Text>
                </VStack>
              </Card>
            ))}
          </Grid>
        )}
        <Card variant="muted">
          <VStack gap={1}>
            <Text weight="bold">오래·성실하게 일하면 더 받아요</Text>
            <Text type="supporting" hasTabularNumbers>연속 개근: {streakText}</Text>
            <Text type="supporting" hasTabularNumbers>근속: {tierText}</Text>
            <Text type="supporting" color="secondary">둘은 더해져서 모든 부스트에 붙어요. 예: 연속 개근 3달 + 근속 1년이면 +{bonusParts(cfg, +ex.streakMax || 0, 12).total}%. 개근이 한 번 끊기면 연속은 처음부터예요.</Text>
          </VStack>
        </Card>
        <Text type="supporting" color="secondary">
          오전 타임 = 얼리 + 오전 + 미들 매출 ({cfg.split} 전에 일한 시간), 오후 타임 = 나머지 ({cfg.split}부터). 시급 추가는 그 타임에 일한 시간만큼 받아요.
          {+cfg.penaltyPct < 100 ? ` 그날 지각하거나 조퇴하면 ${cfg.penaltyPct}%만 받아요.` : ''}
        </Text>
      </LedgerCard>

      {myEx && (
        <Card>
          <VStack gap={1}>
            <Text type="supporting" weight="bold" color="secondary">{mLabel(month)} 내 추가 부스트</Text>
            <Text type="display-3" color={myEx.total > 0 ? 'accent' : 'secondary'} hasTabularNumbers>+{myEx.total}%</Text>
            <Text type="supporting" hasTabularNumbers>연속 개근 {myEx.streak}달 +{myEx.streakPart}% · 근속 {myEx.tenureM >= 12 ? `${Math.floor(myEx.tenureM / 12)}년${myEx.tenureM % 12 ? ` ${myEx.tenureM % 12}개월` : ''}` : `${myEx.tenureM}개월`} +{myEx.tenurePart}%</Text>
            {isCurMonth(month) && <Text type="supporting" weight="semibold">{myEx.streak < (+ex.streakMax || 0) ? `이번 달도 개근하면 다음 달은 연속 ${myEx.streak + 1}달, +${Math.min(myEx.streak + 1, +ex.streakMax) * (+ex.streakPct || 0)}%가 돼요` : '연속 개근 최대예요. 이번 달도 개근하면 그대로 유지돼요'}</Text>}
          </VStack>
        </Card>
      )}

      <TabList value={tab} onChange={v => v && setTab(v)}>
        {tabs.map(([v, l]) => <Tab key={v} value={v} label={l}/>)}
      </TabList>

      {tab === 'today' && (
        <LedgerCard title={isCur ? `오늘 (${dayLabel(month, today)})` : '지난 달이에요'}>
          {!isCur ? <Text color="secondary">'이번 달' 또는 '달성한 날' 탭에서 그 달 기록을 볼 수 있어요.</Text> : rules.length === 0 ? <Text color="secondary">조건이 없어요.</Text> : (
            <VStack gap={3}>
              {rules.map(r => {
                const sales = todaySales[r.slot] || 0, hit = sales >= +r.threshold
                const mine = (res.byDay[today] || []).find(x => x.rule.id === r.id)?.people.find(p => p.uid === user.uid)
                return (
                  <VStack key={r.id} gap={1}>
                    <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                      <Text weight="semibold">{r.name || SLOT_LABEL[r.slot]}</Text>
                      <Badge variant={hit ? 'success' : sales > 0 ? 'info' : 'neutral'} label={hit ? '부스트 달성' : sales > 0 ? `${Math.floor(sales / +r.threshold * 100)}%` : '아직 매출 기록 없음'}/>
                    </HStack>
                    <ProgressBar label={`${r.name || SLOT_LABEL[r.slot]} 진행`} isLabelHidden value={Math.min(sales, +r.threshold)} max={+r.threshold} variant={hit ? 'success' : 'accent'}/>
                    <Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[r.slot]} {won(sales)} / 목표 {won(r.threshold)}{!hit && sales > 0 ? ` · ${won(+r.threshold - sales)} 남음` : ''}</Text>
                    {hit && (() => { const ps = (res.byDay[today] || []).find(x => x.rule.id === r.id)?.people || []; return ps.length ? <Text type="supporting" hasTabularNumbers>받는 사람: {ps.map(p => `${nameOf(p.uid)}${p.half ? '(절반)' : ''}`).join(' · ')}</Text> : null })()}
                    {mine && !isOwner && !isStore && <Text type="supporting" weight="semibold" color="accent">나도 받아요: {rewardText(mine)}{mine.half ? ` (${mine.late ? '지각' : '조퇴'}이라 ${cfg.penaltyPct}%)` : ''}</Text>}
                  </VStack>
                )
              })}
              <Text type="supporting" color="secondary">매출은 매장에서 오전·미들·마감을 적을 때 바뀌어요. 시급 부스트는 일한 시간으로 계산해서 퇴근하면 확정돼요.</Text>
            </VStack>
          )}
        </LedgerCard>
      )}

      {tab === 'mine' && (
        <LedgerCard title={`${mLabel(month)} 내 부스트`}>
          <Ledger rows={<>
            <LedgerRow label="시급 부스트" value={me.wage} text={won(me.wage)}/>
            <LedgerRow label="포인트 부스트" text={`${me.points.toLocaleString('ko-KR')}P`}/>
          </>}/>
          {me.items.length === 0 ? <Text color="secondary">이 달에 받은 부스트가 없어요.</Text> : (
            <List hasDividers edge="flush">
              {[...me.items].sort((a, b) => a.dd < b.dd ? 1 : -1).map((x, i) => (
                <ListItem key={i}
                  label={<Text weight="semibold" hasTabularNumbers>{dayLabel(month, x.dd)} · {x.rule.name || SLOT_LABEL[x.rule.slot]}</Text>}
                  description={<Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[x.rule.slot]} 매출 {won(x.sales)} · 일한 시간 {hoursLabel(x.mins)}{x.bonus ? ` · 추가 +${x.bonus}%` : ''}{x.half ? ` · ${x.late ? '지각' : '조퇴'}이라 ${cfg.penaltyPct}%` : ''}</Text>}
                  endContent={<Badge variant={x.half ? 'warning' : 'success'} label={rewardText(x)}/>}/>
              ))}
            </List>
          )}
          {(paid[user.uid]?.wage || paid[user.uid]?.points) ? <Text type="supporting" color="secondary">지급됨: {paid[user.uid]?.wage ? `상여 ${won(paid[user.uid].wage)}` : ''}{paid[user.uid]?.wage && paid[user.uid]?.points ? ' · ' : ''}{paid[user.uid]?.points ? `${paid[user.uid].points}P` : ''}</Text> : <Text type="supporting" color="secondary">시급 부스트는 사장님이 확인한 뒤 그 달 급여의 상여로 들어가요.</Text>}
        </LedgerCard>
      )}

      {tab === 'month' && board.length > 0 && (
        <LedgerCard title={`${mLabel(month)} 부스트 받은 사람`}>
          <List hasDividers edge="flush">
            {board.map((b, i) => (
              <ListItem key={b.uid}
                label={<Text weight={b.uid === user.uid ? 'bold' : 'semibold'} color={b.uid === user.uid ? 'accent' : 'primary'}>{i + 1}. {nameOf(b.uid)}{b.uid === user.uid ? ' (나)' : ''}</Text>}
                description={<HStack gap={1} wrap="wrap">{Object.entries(b.byRule).map(([name, n]) => <Badge key={name} variant="success" label={`${name} ${n}번`}/>)}{b.half > 0 && <Badge variant="warning" label={`지각·조퇴로 절반 ${b.half}번`}/>}{extraOfUid(b.uid).total > 0 && <Badge variant="info" label={`추가 +${extraOfUid(b.uid).total}%`}/>}</HStack>}
                endContent={<Text weight="bold" hasTabularNumbers>{b.n}번</Text>}/>
            ))}
          </List>
          <Text type="supporting" color="secondary">누가 몇 번 받았는지만 보여요. 받은 금액은 본인과 사장님만 봐요.</Text>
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
                    <Badge variant="success" label={x.rule.name || SLOT_LABEL[x.rule.slot]}/>
                    <Text type="supporting" color="secondary" hasTabularNumbers>{SLOT_LABEL[x.rule.slot]} {won(x.sales)} (목표 {won(x.rule.threshold)})</Text>
                  </HStack>
                  {isOwner || isStore
                    ? (x.people.length ? <Text type="supporting" hasTabularNumbers>{x.people.map(p => `${nameOf(p.uid)} ${rewardText(p)}${p.half ? '(절반)' : ''}`).join(' · ')}</Text> : <Text type="supporting" color="secondary">그 타임에 출퇴근 기록이 있는 직원이 없어요</Text>)
                    : <VStack gap={0}>
                        {x.people.length ? <Text type="supporting" hasTabularNumbers>받은 사람: {x.people.map(p => `${nameOf(p.uid)}${p.half ? '(절반)' : ''}`).join(' · ')}</Text> : <Text type="supporting" color="secondary">그 타임에 출퇴근 기록이 있는 직원이 없어요</Text>}
                        {(() => { const p = x.people.find(q => q.uid === user.uid); return p ? <Text type="supporting" weight="semibold" color="accent">나: {rewardText(p)}{p.half ? ` (${cfg.penaltyPct}%)` : ''}</Text> : null })()}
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
            { key: 'name', header: '이름', renderCell: r => <Text weight="semibold">{r.name}</Text> },
            { key: 'ex', header: '추가', renderCell: r => { const e = extraOfUid(r.id); return <VStack gap={0}><Text weight="semibold" hasTabularNumbers>+{e.total}%</Text><Text type="supporting" color="secondary" hasTabularNumbers>개근 {e.streak}달 · 근속 {e.tenureM}개월</Text></VStack> } },
            { key: 'n', header: '받은 횟수', renderCell: r => <Text hasTabularNumbers>{r.r.items.length}번{r.r.items.some(x => x.half) ? ` (절반 ${r.r.items.filter(x => x.half).length})` : ''}</Text> },
            { key: 'wage', header: '시급 부스트', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{won(r.r.wage)}</Text>{r.p.wage ? <Text type="supporting" color="secondary" hasTabularNumbers>상여에 넣음 {won(r.p.wage)}</Text> : null}</VStack> },
            { key: 'points', header: '포인트', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{r.r.points}P</Text>{r.p.points ? <Text type="supporting" color="secondary" hasTabularNumbers>줌 {r.p.points}P</Text> : null}</VStack> },
          ]}/>
          <HStack gap={2} wrap="wrap">
            <Button variant="primary" label="시급 부스트를 상여에 넣기" isDisabled={busy} onClick={payWage}/>
            <Button label="포인트 부스트 주기" isDisabled={busy} onClick={payPoints}/>
          </HStack>
          <Text type="supporting" color="secondary">이미 넣은 만큼은 빼고 새로 생긴 부스트만 넣어요. 달 중간에 넣어도 되고, 달이 끝난 뒤 한 번에 넣어도 돼요.</Text>
        </LedgerCard>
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
                  <Text type="supporting" color="secondary">연속 개근(지난달까지)과 근속 중 가장 높은 단계를 더해서 모든 부스트에 붙여요. 근속 12개월 = 1년.</Text>
                </VStack>
              </Card>
              <HStack><DateInput label="공개일 (이 날부터 직원에게 보이고 부스트를 셈)" value={edit.startDate || ''} onChange={v => setEdit(e => ({ ...e, startDate: v || '' }))}/></HStack>
              <TextInput label="맨 위 안내 문구" isOptional placeholder={DEFAULT_NOTICE} value={edit.notice || ''} onChange={v => setEdit(e => ({ ...e, notice: v }))}/>
              <Text type="supporting" color="secondary">나누는 시각은 미들 매출을 적는 때쯤으로 맞추세요. 그 전에 일한 시간은 오전 타임, 그 뒤는 오후 타임으로 계산해요.</Text>
              {edit.rules.map((r, i) => (
                <Card key={r.id} variant="muted">
                  <VStack gap={2}>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <TextInput label={`조건 ${i + 1} 이름`} isOptional placeholder="오전 대박" width={150} value={r.name || ''} onChange={v => setRule(r.id, { name: v })}/>
                      <Selector label="타임" value={r.slot} onChange={v => v && setRule(r.id, { slot: v })} options={[{ value: 'am', label: '오전 타임' }, { value: 'pm', label: '오후 타임' }, { value: 'day', label: '하루 전체' }]}/>
                      <TextInput label="기준 매출 (원)" inputMode="numeric" width={150} value={moneyShow(r.threshold)} onChange={v => setRule(r.id, { threshold: moneyIn(v) })}/>
                    </HStack>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <Selector label="보상" value={r.kind} onChange={v => v && setRule(r.id, { kind: v })} options={[{ value: 'wage', label: '시급 추가 (원/시간)' }, { value: 'points', label: '포인트' }]}/>
                      <TextInput label={r.kind === 'wage' ? '시급에 더할 금액 (원)' : '줄 포인트'} inputMode="numeric" width={160} value={moneyShow(r.amount)} onChange={v => setRule(r.id, { amount: moneyIn(v) })}/>
                      <CheckboxInput label="켜기" value={r.on !== false} onChange={v => setRule(r.id, { on: v })}/>
                      <Button size="sm" variant="ghost" label="이 조건 빼기" onClick={() => setEdit(e => ({ ...e, rules: e.rules.filter(x => x.id !== r.id) }))}/>
                    </HStack>
                    {+r.threshold > 0 && +r.amount > 0 && <Text type="supporting" color="secondary">{ruleText(r)}</Text>}
                  </VStack>
                </Card>
              ))}
              <HStack><Button size="sm" label="+ 조건" onClick={() => setEdit(e => ({ ...e, rules: [...e.rules, { id: newId(), name: '', slot: 'am', threshold: '', kind: 'wage', amount: '', on: true }] }))}/></HStack>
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
