// 부스트 설정 > 조건: 요일(평일·토요일·이벤트 기간) × 타임(오전·오후·하루) 표에 '만 원' 단위로 목표만 적게 함.
// 저장할 때 표를 boost/config.rules 로 바꿈 (id 는 '<줄>-<타임>' 으로 고정, 계산은 lib/boost.js 그대로)
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Grid } from '@astryxdesign/core/Grid'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Badge } from '@astryxdesign/core/Badge'
import { bonusParts } from '../lib/boost'

import { SLOTS, ROWS, fromMan, manIn, manText, rulesFromGrid } from '../lib/boostGrid'

function Cell({ g, set, row, slot, label }) {
  const c = g.cells[row][slot]
  const put = patch => set({ cells: { ...g.cells, [row]: { ...g.cells[row], [slot]: { ...c, ...patch } } } })
  const bad = g.twoStep && fromMan(c.s1) && fromMan(c.s2) && fromMan(c.s1) >= fromMan(c.s2)
  return (
    <VStack gap={1}>
      <Text weight="semibold">{label}</Text>
      {g.twoStep && <TextInput label="1단계 (만 원)" inputMode="decimal" width={130} placeholder="예: 100" value={c.s1} onChange={v => put({ s1: manIn(v) })}
        status={bad ? { type: 'error', message: '2단계보다 작게' } : undefined}/>}
      <TextInput label={g.twoStep ? '2단계 (만 원)' : '목표 (만 원)'} inputMode="decimal" width={130} placeholder={g.twoStep ? '예: 120' : '예: 100'} value={c.s2} onChange={v => put({ s2: manIn(v) })}/>
    </VStack>
  )
}

function Row({ g, set, row }) {
  const slots = SLOTS.filter(([sl]) => sl !== 'day' || g.useDay)
  return (
    <Grid columns={{ minWidth: 140 }} gap={3}>
      {slots.map(([sl, label]) => <Cell key={sl} g={g} set={set} row={row} slot={sl} label={label}/>)}
    </Grid>
  )
}

// 직원이 보게 될 문장 (저장 전 미리보기)
function Preview({ g }) {
  const rules = rulesFromGrid(g)
  if (!rules.length) return <Text type="supporting" color="secondary">아직 적은 목표가 없어요. 비워 두면 그 타임엔 부스트가 없어요.</Text>
  const when = r => r.days === 'all' ? '' : r.days === 'weekday' ? '평일 ' : r.days === 'sat' ? '토요일 ' : '할인·이벤트 기간 '
  return (
    <VStack gap={2}>
      {rules.map(r => (
        <VStack key={r.id} gap={0}>
          <Text type="supporting" weight="bold">{`${when(r)}${SLOTS.find(s => s[0] === r.slot)[1]}`}</Text>
          <Text type="supporting">{r.step1 ? `${manText(r.step1)} 넘으면 개근·근속 % → ${manText(r.threshold)} 넘으면 모두 시급 +${(+r.amount).toLocaleString('ko-KR')}원 더` : `${manText(r.threshold)} 넘으면 모두 시급 +${(+r.amount).toLocaleString('ko-KR')}원 (개근·근속 %도 같이)`}</Text>
        </VStack>
      ))}
    </VStack>
  )
}

export function RulesGrid({ g, set }) {
  return (
    <VStack gap={3}>
      <Card variant="muted">
        <VStack gap={2}>
          <Text weight="bold">1. 목표를 넘으면 시급을 얼마나 올려 줄까요?</Text>
          <HStack gap={2} vAlign="end" wrap="wrap">
            <TextInput label={g.useDay ? '오전·오후 타임 목표를 넘으면 (원)' : '시급에 더할 금액 (원)'} inputMode="numeric" width={170} value={g.amount ? (+String(g.amount).replace(/[^0-9]/g, '')).toLocaleString('ko-KR') : ''} onChange={v => set({ amount: v.replace(/[^0-9]/g, '') })}/>
            <Text type="supporting" color="secondary">{g.useDay ? '오전·오후 조건에 모두 같은 금액이에요.' : '모든 조건에 같은 금액이에요.'}</Text>
          </HStack>
          {g.mixedAmount && <Text type="supporting" color="secondary">예전에는 조건마다 금액이 달랐는데, 저장하면 이 금액 하나로 맞춰요.</Text>}
        </VStack>
      </Card>

      <Card variant="muted">
        <VStack gap={2}>
          <Text weight="bold">2. 목표를 몇 단계로 할까요?</Text>
          <SegmentedControl label="단계" value={g.twoStep ? 'two' : 'one'} onChange={v => v && set({ twoStep: v === 'two' })}>
            <SegmentedControlItem value="one" label="한 번에"/>
            <SegmentedControlItem value="two" label="두 단계로"/>
          </SegmentedControl>
          <Text type="supporting" color="secondary">{g.twoStep
            ? '1단계를 넘으면 개근·근속 %가 있는 사람만 받고, 2단계까지 넘으면 모두에게 시급이 더 붙어요.'
            : '목표 하나를 넘으면 시급 +금액과 개근·근속 %가 한 번에 붙어요.'}</Text>
        </VStack>
      </Card>

      <Card variant="muted">
        <VStack gap={3}>
          <Text weight="bold">3. 언제, 얼마를 넘으면?</Text>
          <Text type="supporting" color="secondary">목표는 만 원 단위로 적어요 (100 = 100만 원). 비워 둔 칸은 부스트가 없어요.</Text>

          <VStack gap={2}>
            <HStack gap={2} vAlign="center"><Badge variant="neutral" label={g.sat === 'same' ? '매일' : '평일'}/><Text weight="bold">{g.sat === 'same' ? '평일·토요일' : ROWS.wd}</Text></HStack>
            <Row g={g} set={set} row="wd"/>
          </VStack>

          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap"><Badge variant="blue" label="토요일"/>
              <SegmentedControl label="토요일" size="sm" value={g.sat} onChange={v => v && set({ sat: v })}>
                <SegmentedControlItem value="same" label="평일과 같게"/>
                <SegmentedControlItem value="own" label="따로 정하기"/>
                <SegmentedControlItem value="none" label="부스트 없음"/>
              </SegmentedControl>
            </HStack>
            {g.sat === 'own' && <Row g={g} set={set} row="sat"/>}
          </VStack>

          <VStack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap"><Badge variant="warning" label="할인·이벤트 기간"/>
              <SegmentedControl label="할인·이벤트 기간" size="sm" value={g.ev} onChange={v => v && set({ ev: v })}>
                <SegmentedControlItem value="same" label="평소와 같게"/>
                <SegmentedControlItem value="own" label="따로 정하기"/>
              </SegmentedControl>
            </HStack>
            {g.ev === 'own' && <>
              <Text type="supporting" color="secondary">매출분석의 할인·이벤트 일정에서 '부스트를 이벤트용 조건으로 따로 적용'을 체크한 기간에만 써요. 할인 때문에 매장 부담이 크니 목표를 조금 높게 잡아요.</Text>
              <Row g={g} set={set} row="ev"/>
            </>}
          </VStack>

          <CheckboxInput label="하루 전체 매출로도 목표 정하기 (오전·오후와 따로 더 받음)" value={g.useDay} onChange={v => set({ useDay: v })}/>
          {g.useDay && (
            <VStack gap={1}>
              <TextInput label="하루 전체 목표를 넘으면 시급에 더할 금액 (원)" inputMode="numeric" width={280} value={g.dayAmount ? (+String(g.dayAmount).replace(/[^0-9]/g, '')).toLocaleString('ko-KR') : ''} onChange={v => set({ dayAmount: v.replace(/[^0-9]/g, '') })}/>
              <Text type="supporting" color="secondary">{`오전·오후 목표와 하루 전체 목표를 둘 다 넘은 날은 시간당 ${((+String(g.amount).replace(/[^0-9]/g, '') || 0) + (+String(g.dayAmount).replace(/[^0-9]/g, '') || 0)).toLocaleString('ko-KR')}원이 더해져요 (오전·오후 ${(+String(g.amount).replace(/[^0-9]/g, '') || 0).toLocaleString('ko-KR')}원 + 하루 전체 ${(+String(g.dayAmount).replace(/[^0-9]/g, '') || 0).toLocaleString('ko-KR')}원).`}</Text>
            </VStack>
          )}
        </VStack>
      </Card>

      <Card variant="muted">
        <VStack gap={2}>
          <Text weight="bold">직원에게는 이렇게 보여요</Text>
          <Preview g={g}/>
        </VStack>
      </Card>
    </VStack>
  )
}

// 개근·근속 % 를 바꾸면 실제로 얼마가 붙는지 (시급 기준) 바로 보여 줌
export function ExtraPreview({ extra, wage = 10320 }) {
  const cfg = { extra }
  const max = Math.max(1, +extra.streakMax || 0)
  const tiers = [...(extra.tenure || [])].filter(t => +t.months > 0).sort((a, b) => a.months - b.months)
  const rows = [
    ['새로 온 직원 (개근 기록 없음)', bonusParts(cfg, 0, 0).total],
    ...(+extra.noPerfect?.months > 0 ? [[`지난달 개근 못 함, 근속 ${extra.noPerfect.months}개월 이상`, bonusParts(cfg, 0, +extra.noPerfect.months).total]] : []),
    ...Array.from({ length: max }, (_, i) => [`연속 개근 ${i + 1}달`, bonusParts(cfg, i + 1, 0).total]),
    ...tiers.map(t => [`연속 개근 ${max}달 + 근속 ${t.months}개월`, bonusParts(cfg, max, +t.months).total]),
  ]
  return (
    <VStack gap={1}>
      <Text type="supporting" weight="bold">{`이렇게 붙어요 (시급 ${wage.toLocaleString('ko-KR')}원 기준, 부스트 받은 타임에 시간당)`}</Text>
      {rows.map(([label, pct]) => (
        <HStack key={label} hAlign="between" gap={2}>
          <Text type="supporting">{label}</Text>
          <Text type="supporting" weight="semibold" hasTabularNumbers>{`+${pct}% · ${Math.round(wage * pct / 100).toLocaleString('ko-KR')}원`}</Text>
        </HStack>
      ))}
    </VStack>
  )
}
