// 부스트 계산기: 시급·연속 개근·근속·근무 시간·달성한 조건을 넣으면 그날 더 받는 돈과 한 달 합계를 보여 줌
//  계산은 실제와 같은 computeBoost 에 가짜 하루를 넣어서 함 (저장 안 함)
import { useState } from 'react'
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
import { computeBoost, bonusParts, SLOT_LABEL } from '../lib/boost'

const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const num = v => String(v).replace(/[^0-9]/g, '')
const commas = v => v === '' || v == null ? '' : (+v).toLocaleString('ko-KR')
const hoursLabel = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`
const D = { y: 2099, m: 0, d: 5 }   // 계산용 가짜 날 (공개일 뒤)

// rules: 지금 켜진 조건 / me: { wage, streak, tenureM } 본인 값 (없으면 빈칸) / people: 사장님용 [{uid, name, wage, streak, tenureM}]
export default function BoostCalc({ cfg, rules, me, people }) {
  const [f, setF] = useState(() => ({
    who: '', wage: me?.wage ? String(me.wage) : '', streak: String(me?.streak ?? 0), tenure: String(me?.tenureM ?? 0),
    start: '09:00', end: '15:00', late: false, days: '8', pay: '',
    hit: Object.fromEntries((rules || []).map(r => [r.id, r.slot !== 'day'])),
  }))
  const set = p => setF(x => ({ ...x, ...p }))
  const pickWho = uid => {
    const p = (people || []).find(x => x.uid === uid)
    set(p ? { who: uid, wage: p.wage ? String(p.wage) : f.wage, streak: String(p.streak || 0), tenure: String(p.tenureM || 0) } : { who: '' })
  }

  // 가짜 하루로 실제 계산
  const toD = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return new Date(D.y, D.m, D.d, h, m || 0) }
  let inD = toD(f.start), outD = toD(f.end); if (outD <= inD) outD = new Date(outD.getTime() + 86400000)
  const hitRules = (rules || []).filter(r => f.hit[r.id])
  const sales = { am: 0, pm: 0, day: 0 }
  for (const r of rules || []) if (f.hit[r.id]) sales[r.slot] = Math.max(sales[r.slot], +r.threshold)
  const join = new Date(D.y, D.m - (+f.tenure || 0), D.d)
  const joinDate = `${join.getFullYear()}-${String(join.getMonth() + 1).padStart(2, '0')}-${String(join.getDate()).padStart(2, '0')}`
  const rec = { in: inD, out: outD, schedStart: f.late ? (() => { const t = new Date(inD.getTime() - 10 * 60000); return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` })() : f.start }
  const res = computeBoost({ ym: '2099-01', cfg: { ...cfg, startDate: '2000-01-01' }, days: { '05': sales }, att: { me: { '05': rec } },
    staff: [{ uid: 'me', joinDate, baseWage: +f.wage || 0 }], streaks: { me: +f.streak || 0 }, now: outD })
  const r = res.byUid.me || { wage: 0, base: 0, extra: 0, items: [] }
  const pct = bonusParts(cfg, +f.streak || 0, +f.tenure || 0)
  const days = Math.max(0, +f.days || 0), month = r.wage * days, monthNet = Math.round(month * 0.967)
  const workMins = Math.round((outD - inD) / 60000)

  return (
    <LedgerCard title="부스트 계산기" right={<Text type="supporting" color="secondary">넣어 보기만 하고 저장은 안 돼요</Text>}>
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
          <VStack gap={1}>
            <Text type="label">그날 달성한 조건</Text>
            {(rules || []).length === 0 ? <Text type="supporting" color="secondary">아직 조건이 없어요.</Text> : (rules || []).map(x => (
              <CheckboxInput key={x.id} label={`${x.name || SLOT_LABEL[x.slot]} (${SLOT_LABEL[x.slot]} ${(+x.threshold).toLocaleString('ko-KR')}원 넘으면 시급 +${(+x.amount).toLocaleString('ko-KR')}원)`} value={!!f.hit[x.id]} onChange={v => set({ hit: { ...f.hit, [x.id]: v } })}/>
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
    </LedgerCard>
  )
}
