// 부스트 계산기: 시급·연속 개근·근속·근무 시간·달성한 조건을 넣으면 그날 더 받는 돈과 한 달 합계를 보여 줌
//  계산은 실제와 같은 computeBoost 에 가짜 하루를 넣어서 함 (저장 안 함)
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { doc, getDoc } from 'firebase/firestore'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { TextInput } from '@astryxdesign/core/TextInput'
import { Selector } from '@astryxdesign/core/Selector'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { List, ListItem } from '@astryxdesign/core/List'
import { LedgerCard, Ledger, LedgerRow } from '../astryx/AstryxPage'
import TimeSelect from '../astryx/TimeSelect'
import { computeBoost, bonusParts, SLOT_LABEL, rulesOn, hasDayRules, hasEventRules, isTwoStep, step1Of, ruleText } from '../lib/boost'

const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const num = v => String(v).replace(/[^0-9]/g, '')
const commas = v => v === '' || v == null ? '' : (+v).toLocaleString('ko-KR')
const hoursLabel = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`
const D = { y: 2099, m: 0, d: 5 }   // 계산용 가짜 날 (공개일 뒤)
// 조건 달성 값: false / 'step1' (1단계만) / true (끝까지). 그 값만큼 매출을 넣음
const salesFor = (r, v) => v === 'step1' && isTwoStep(r) ? step1Of(r) : v ? +r.threshold : 0
// 달성한 조건 고르기: 한 단계 조건은 체크, 두 단계 조건은 안 넘음 / 1단계만 / 2단계까지
function RuleHit({ rule: x, value, onChange }) {
  const name = `${x.name || SLOT_LABEL[x.slot]} (${ruleText(x)})`
  if (!isTwoStep(x)) return <CheckboxInput label={name} value={!!value} onChange={onChange}/>
  return (
    <VStack gap={1}>
      <Text type="supporting">{name}</Text>
      <SegmentedControl label={`${x.name || SLOT_LABEL[x.slot]} 달성`}  size="sm" value={value === 'step1' ? 'step1' : value ? 'full' : 'none'} onChange={v => v && onChange(v === 'step1' ? 'step1' : v === 'full')}>
        <SegmentedControlItem value="none" label="못 넘음"/>
        <SegmentedControlItem value="step1" label="1단계만"/>
        <SegmentedControlItem value="full" label="2단계까지"/>
      </SegmentedControl>
    </VStack>
  )
}

// rules: 지금 켜진 조건 / me: { wage, streak, tenureM } 본인 값 (없으면 빈칸) / people: 사장님용 [{uid, name, wage, streak, tenureM}]
export default function BoostCalc({ cfg, rules: allRules, me, people, myUid }) {
  const now0 = new Date(), thisYm = `${now0.getFullYear()}-${String(now0.getMonth() + 1).padStart(2, '0')}`
  const prevD = new Date(now0.getFullYear(), now0.getMonth() - 1, 1), prevYm = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`
  const canReal = !!(myUid || people?.length)
  const [f, setF] = useState(() => ({
    mode: myUid || people?.length ? 'real' : 'manual', ym: thisYm,
    who: '', wage: me?.wage ? String(me.wage) : '', streak: String(me?.streak ?? 0), tenure: String(me?.tenureM ?? 0),
    start: '09:00', end: '15:00', late: false, days: '8', pay: '', dayType: 'weekday',
    hit: Object.fromEntries((allRules || []).map(r => [r.id, r.slot !== 'day'])),
  }))
  // 평일·토요일 조건이 따로 있으면 어느 날로 계산할지 고름 (가짜 날: 2099-01-05 월 / 01-03 토)
  const split = hasDayRules(allRules), evOn = hasEventRules(allRules)
  const fakeDD = split && f.dayType === 'sat' ? '03' : '05'
  const fakeEv = evOn && f.dayType === 'event'
  const rules = rulesOn(allRules, `2099-01-${fakeDD}`, fakeEv)
  const set = p => setF(x => ({ ...x, ...p }))
  const pickWho = uid => {
    const p = (people || []).find(x => x.uid === uid)
    set(p ? { who: uid, wage: p.wage ? String(p.wage) : f.wage, streak: String(p.streak || 0), tenure: String(p.tenureM || 0) } : { who: '' })
  }

  // 가짜 하루로 실제 계산
  const toD = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return new Date(D.y, D.m, +fakeDD, h, m || 0) }
  let inD = toD(f.start), outD = toD(f.end); if (outD <= inD) outD = new Date(outD.getTime() + 86400000)
  const hitRules = (rules || []).filter(r => f.hit[r.id])
  const sales = { am: 0, pm: 0, day: 0 }
  for (const r of rules || []) if (f.hit[r.id]) sales[r.slot] = Math.max(sales[r.slot], salesFor(r, f.hit[r.id]))
  const join = new Date(D.y, D.m - (+f.tenure || 0), D.d)
  const joinDate = `${join.getFullYear()}-${String(join.getMonth() + 1).padStart(2, '0')}-${String(join.getDate()).padStart(2, '0')}`
  const rec = { in: inD, out: outD, schedStart: f.late ? (() => { const t = new Date(inD.getTime() - 10 * 60000); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` })() : f.start }
  const res = computeBoost({ ym: '2099-01', cfg: { ...cfg, startDate: '2000-01-01', history: null }, days: { [fakeDD]: fakeEv ? { ...sales, ev: true } : sales }, att: { me: { [fakeDD]: rec } },
    staff: [{ uid: 'me', joinDate, baseWage: +f.wage || 0 }], streaks: { me: +f.streak || 0 }, now: outD })
  const r = res.byUid.me || { wage: 0, base: 0, extra: 0, items: [] }
  const pct = bonusParts(cfg, +f.streak || 0, +f.tenure || 0)
  const days = Math.max(0, +f.days || 0), month = r.wage * days, monthNet = Math.round(month * 0.967)
  const workMins = Math.round((outD - inD) / 60000)

  return (
    <LedgerCard title="부스트 계산기" right={<Text type="supporting" color="secondary">넣어 보기만 하고 저장은 안 돼요</Text>}>
      {canReal && (
        <SegmentedControl label="계산 방법" value={f.mode} onChange={v => v && set({ mode: v })}>
          <SegmentedControlItem value="real" label="내 실제 근무로"/>
          <SegmentedControlItem value="manual" label="직접 넣어 보기"/>
        </SegmentedControl>
      )}
      {f.mode === 'real' && canReal ? <RealBoost cfg={cfg} rules={allRules} f={f} set={set} uid={f.who || myUid || ''} people={people} pickWho={pickWho} thisYm={thisYm} prevYm={prevYm}/> : <>
      <Card variant="muted">
        <VStack gap={3}>
          {people?.length > 0 && <Selector label="직원 값 불러오기 (선택)" width={220} value={f.who} onChange={pickWho} options={[{ value: '', label: '직접 넣기' }, ...people.map(p => ({ value: p.uid, label: p.name || '이름 없음' }))]}/>}
          <HStack gap={2} wrap="wrap" vAlign="end">
            <TextInput label="내 시급 (원)" inputMode="numeric" width={150} value={commas(f.wage)} onChange={v => set({ wage: num(v) })}/>
            <TextInput label="연속 개근 (달)" inputMode="numeric" width={130} value={f.streak} onChange={v => set({ streak: num(v) })}/>
            <TextInput label="근속 (개월)" inputMode="numeric" width={120} value={f.tenure} onChange={v => set({ tenure: num(v) })}/>
          </HStack>
          <HStack gap={2} wrap="wrap" vAlign="end">
            <VStack gap={1}><Text type="label">출근</Text><TimeSelect value={f.start} onChange={v => set({ start: v })} label="출근"/></VStack>
            <VStack gap={1}><Text type="label">퇴근</Text><TimeSelect value={f.end} onChange={v => set({ end: v })} label="퇴근"/></VStack>
            <CheckboxInput label="그날 지각·조퇴" value={f.late} onChange={v => set({ late: v })}/>
          </HStack>
          {(split || evOn) && (
            <SegmentedControl label="어느 날로 계산할까요" value={f.dayType} onChange={v => v && set({ dayType: v })}>
              <SegmentedControlItem value="weekday" label={split ? '평일' : '평소'}/>
              {split && <SegmentedControlItem value="sat" label="토요일"/>}
              {evOn && <SegmentedControlItem value="event" label="할인·이벤트 기간"/>}
            </SegmentedControl>
          )}
          <VStack gap={1}>
            <Text type="label">그날 달성한 조건</Text>
            {(rules || []).length === 0 ? <Text type="supporting" color="secondary">아직 조건이 없어요.</Text> : (rules || []).map(x => (
              <RuleHit key={x.id} rule={x} value={f.hit[x.id]} onChange={v => set({ hit: { ...f.hit, [x.id]: v } })}/>
            ))}
          </VStack>
          <HStack gap={2} wrap="wrap" vAlign="end">
            <TextInput label="이런 날이 한 달에 며칠" inputMode="numeric" width={170} value={f.days} onChange={v => set({ days: num(v) })}/>
            <TextInput label="원래 월급 (선택, 원)" inputMode="numeric" width={180} value={commas(f.pay)} onChange={v => set({ pay: num(v) })}/>
          </HStack>
        </VStack>
      </Card>

      <HStack gap={2} wrap="wrap">
        <Badge variant={pct.total > 0 ? 'success' : 'neutral'} label={`추가 +${pct.total}%${pct.reduced ? ' (지난달 개근 못 함)' : ''}`}/>
        <Badge variant="neutral" label={`일한 시간 ${hoursLabel(workMins)}`}/>
        {f.late && <Badge variant="warning" label={`지각·조퇴라 ${cfg?.penaltyPct ?? 50}%`}/>}
      </HStack>
      {hitRules.length === 0 ? <Text color="secondary">달성한 조건을 하나 이상 골라 보세요.</Text> : r.items.length === 0 ? <Text color="secondary">달성한 조건의 타임에 일한 시간이 없어요. 출퇴근 시각이나 오전·오후 나누는 시각({cfg?.split || '15:00'})을 확인해 보세요.</Text> : (
        <List hasDividers edge="flush">
          {r.items.map((x, i) => (
            <ListItem key={i}
              label={<Text weight="semibold">{x.rule.name || SLOT_LABEL[x.rule.slot]}</Text>}
              description={<Text type="supporting" color="secondary" hasTabularNumbers>{`조건 ${(+x.rule.amount).toLocaleString('ko-KR')}원 × ${hoursLabel(x.mins)} = ${won(x.base)}`}{x.extra ? ` · 시급 ${x.bonus}% × ${hoursLabel(x.extraMins)} = ${won(x.extra)}` : ''}{x.skipped ? ` · ${SLOT_LABEL[x.skipped]}도 달성했지만 하나만 받아요` : ''}</Text>}
              endContent={<Text weight="bold" hasTabularNumbers>{won(x.wage)}</Text>}/>
          ))}
        </List>
      )}
      <Ledger rows={<>
        <LedgerRow label="그날 더 받는 돈" value={r.wage} text={won(r.wage)}/>
        <LedgerRow label={`한 달 (${days}일)`} value={month} text={won(month)}/>
        <LedgerRow label="3.3% 떼고" value={monthNet} text={won(monthNet)}/>
        {+f.pay > 0 && <LedgerRow label="원래 월급 + 부스트" value={+f.pay + month} text={`${won(+f.pay + month)} (+${(month / +f.pay * 100).toFixed(1)}%)`}/>}
      </>}/>
      <Text type="supporting" color="secondary">실제 계산과 같은 규칙이에요: 오전·오후가 둘 다 달성돼도 한 타임만, 하루 전체 조건은 따로 더, 시급 %는 하루 한 번. 부스트는 그 달 급여의 상여로 들어가요.</Text>
      </>}
    </LedgerCard>
  )
}

// 실제 근무로 계산: 고른 달(이번 달·지난달)의 내 출퇴근 기록 하루하루에 '그날 이 조건을 달성했다면'을 넣어 계산
//  하루 평균 부스트 × 달성한 날 수 = 이 달 부스트, 월급은 내 기록과 같은 방식(근무시간 × 시급 + 주휴)으로 지금까지 일한 만큼
function RealBoost({ cfg, rules, f, set, uid, people, pickWho, thisYm, prevYm }) {
  const [loaded, setData] = useState(null)
  const key = `${uid}|${f.ym}`
  const data = loaded?.key === key ? loaded : null
  useEffect(() => {
    if (!uid) return
    let off = false
    const safe = p => p.then(s => s.exists() ? s.data() : {}).catch(() => ({}))
    Promise.all([safe(getDoc(doc(db, 'attendance', f.ym))), safe(getDoc(doc(db, 'workhours', f.ym))), safe(getDoc(doc(db, 'workextra', f.ym))), safe(getDoc(doc(db, 'boost', f.ym)))])
      .then(([a, h, e, b]) => { if (!off) setData({ key: `${uid}|${f.ym}`, att: a[uid] || {}, wh: h[uid] || {}, we: e[uid] || {}, ev: Object.fromEntries(Object.entries(b.days || {}).filter(([, x]) => x?.ev).map(([dd]) => [dd, true])) }) })
    return () => { off = true }
  }, [uid, f.ym])

  const wage = +f.wage || 0
  const hitRules = (rules || []).filter(r => f.hit[r.id])
  // 그날 요일에 맞는 조건만 '달성'으로 (평일·토요일 기준이 다를 수 있음)
  const salesOn = dd => {
    const x = { am: 0, pm: 0, day: 0 }
    const ev = !!data?.ev?.[dd]
    for (const r of rulesOn(rules, `${f.ym}-${dd}`, ev)) if (f.hit[r.id]) x[r.slot] = Math.max(x[r.slot], salesFor(r, f.hit[r.id]))
    return ev ? { ...x, ev: true } : x
  }
  const recs = Object.entries(data?.att || {}).filter(([dd, r]) => /^\d{2}$/.test(dd) && r?.in && r?.out).sort((a, b) => a[0] < b[0] ? -1 : 1)
  const join = (() => { const t = +f.tenure || 0, d = new Date(+f.ym.slice(0, 4), +f.ym.slice(5, 7) - 1 - t, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01` })()
  const res = computeBoost({ ym: f.ym, cfg: { ...cfg, startDate: '2000-01-01', exclude: [], history: null }, days: Object.fromEntries(recs.map(([dd]) => [dd, salesOn(dd)])),
    att: { [uid || 'x']: Object.fromEntries(recs) }, staff: [{ uid: uid || 'x', joinDate: join, baseWage: wage }], streaks: { [uid || 'x']: +f.streak || 0 } })
  const perDay = recs.map(([dd, r]) => {
    const its = (res.byUid[uid || 'x']?.items || []).filter(x => x.dd === dd)
    return { dd, r, wage: its.reduce((a, x) => a + x.wage, 0), half: its.some(x => x.half), late: its.some(x => x.late) }
  })
  const worked = perDay.length, avg = worked ? Math.round(perDay.reduce((a, x) => a + x.wage, 0) / worked) : 0
  const n = Math.min(+f.days || 0, worked || +f.days || 0), boost = avg * n
  // 기본급 + 주휴 (내 기록과 같은 계산)
  const hours = Object.values(data?.wh || {}).reduce((a, v) => a + (+v || 0), 0) + Object.values(data?.we || {}).reduce((a, v) => a + (+v || 0), 0) / 60
  let holiday = 0
  for (let w = 1; w <= 31; w += 7) { let h = 0; for (let d = w; d < w + 7 && d <= 31; d++) h += +(data?.wh?.[String(d).padStart(2, '0')] || 0); if (h >= 15) holiday += Math.round(Math.min(h, 40) / 40 * 8 * wage) }
  const basePay = Math.round(hours * wage) + holiday
  const hm = d => { const x = d?.toDate ? d.toDate() : new Date(d); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}` }
  const DAYS = ['일','월','화','수','목','금','토']
  const ymLabel = ym => `${+ym.slice(5, 7)}월`
  const pct = bonusParts(cfg, +f.streak || 0, +f.tenure || 0)

  return (
    <VStack gap={3}>
      <Card variant="muted">
        <VStack gap={3}>
          <HStack gap={2} wrap="wrap" vAlign="end">
            {people?.length > 0 && <Selector label="직원" width={180} value={f.who} onChange={pickWho} options={[{ value: '', label: '고르세요' }, ...people.map(p => ({ value: p.uid, label: p.name || '이름 없음' }))]}/>}
            <SegmentedControl label="기준 달" value={f.ym} onChange={v => v && set({ ym: v })}>
              <SegmentedControlItem value={thisYm} label={`이번 달 (${ymLabel(thisYm)}, 지금까지)`}/>
              <SegmentedControlItem value={prevYm} label={`지난달 (${ymLabel(prevYm)})`}/>
            </SegmentedControl>
          </HStack>
          <HStack gap={2} wrap="wrap" vAlign="end">
            <TextInput label="시급 (원)" inputMode="numeric" width={140} value={commas(f.wage)} onChange={v => set({ wage: num(v) })}/>
            <TextInput label="연속 개근 (달)" inputMode="numeric" width={130} value={f.streak} onChange={v => set({ streak: num(v) })}/>
            <TextInput label="근속 (개월)" inputMode="numeric" width={120} value={f.tenure} onChange={v => set({ tenure: num(v) })}/>
          </HStack>
          <VStack gap={1}>
            <Text type="label">이런 조건을 달성한 날이라면</Text>
            {(rules || []).map(x => (
              <RuleHit key={x.id} rule={x} value={f.hit[x.id]} onChange={v => set({ hit: { ...f.hit, [x.id]: v } })}/>
            ))}
          </VStack>
          <TextInput label={`그런 날이 며칠이면 (근무한 날 ${worked}일 중)`} inputMode="numeric" width={220} value={f.days} onChange={v => set({ days: num(v) })}/>
        </VStack>
      </Card>

      {!uid ? <Text color="secondary">직원을 골라 주세요.</Text> : !data ? <Text color="secondary">불러오는 중...</Text> : worked === 0 ? <Text color="secondary">{ymLabel(f.ym)}에 출퇴근을 찍은 날이 아직 없어요. 지난달로 바꿔 보거나 '직접 넣어 보기'를 써 주세요.</Text> : <>
        <HStack gap={2} wrap="wrap">
          <Badge variant={pct.total > 0 ? 'success' : 'neutral'} label={`추가 +${pct.total}%${pct.reduced ? ' (지난달 개근 못 함)' : ''}`}/>
          <Badge variant="neutral" label={`하루 평균 부스트 ${won(avg)}`}/>
          {perDay.some(x => x.half) && <Badge variant="warning" label={`지각·조퇴한 날 ${perDay.filter(x => x.half).length}일은 ${cfg?.penaltyPct ?? 50}%`}/>}
        </HStack>
        {hitRules.length === 0 ? <Text color="secondary">달성한 조건을 하나 이상 골라 보세요.</Text> : null}
        <Ledger rows={<>
          <LedgerRow label={`${ymLabel(f.ym)} 기본급 + 주휴`} note={`${f.ym === thisYm ? '지금까지 ' : ''}${Math.round(hours * 10) / 10}시간 × ${wage.toLocaleString('ko-KR')}원 + 주휴 ${holiday.toLocaleString('ko-KR')}`} value={basePay} text={won(basePay)}/>
          <LedgerRow label={`부스트 ${n}일`} note={`하루 평균 ${won(avg)} × ${n}일`} value={boost} text={`+${won(boost)}`}/>
          <LedgerRow label="합계 (세전)" value={basePay + boost} text={`${won(basePay + boost)}${basePay ? ` (+${(boost / basePay * 100).toFixed(1)}%)` : ''}`} strong/>
          <LedgerRow label="3.3% 떼고" value={Math.round((basePay + boost) * 0.967)} text={won(Math.round((basePay + boost) * 0.967))} sub/>
        </>}/>
        <details>
          <summary><Text type="supporting" weight="semibold">날마다 보기 ({worked}일)</Text></summary>
          <List hasDividers edge="flush">
            {perDay.map(x => {
              const d = new Date(+f.ym.slice(0, 4), +f.ym.slice(5, 7) - 1, +x.dd)
              return <ListItem key={x.dd}
                label={<Text hasTabularNumbers>{`${+f.ym.slice(5, 7)}/${+x.dd} (${DAYS[d.getDay()]}) ${hm(x.r.in)}~${hm(x.r.out)}`}</Text>}
                description={x.half ? <Text type="supporting" color="secondary">{x.late ? '지각' : '조퇴'}한 날이라 {cfg?.penaltyPct ?? 50}%</Text> : undefined}
                endContent={<Text weight="semibold" hasTabularNumbers>{x.wage ? `+${won(x.wage)}` : '0원 (그 타임에 일 안 함)'}</Text>}/>
            })}
          </List>
        </details>
        <Text type="supporting" color="secondary">내 실제 출퇴근 시각으로 날마다 '이 조건을 달성했다면' 받는 돈을 계산해서 평균을 냈어요. 지각·조퇴한 날은 실제처럼 줄어들어요. 기본급·주휴는 내 기록 탭과 같은 방식이고, 확정된 급여와는 조금 다를 수 있어요.</Text>
      </>}
    </VStack>
  )
}
