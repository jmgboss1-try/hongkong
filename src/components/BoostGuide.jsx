// 부스트 가이드: 부스트 탭을 처음 여는 사람이 규칙을 한 번에 이해하도록.
//  숫자(조건, 나누는 시각, 지각 비율, 추가 %)는 전부 지금 설정(cfg)에서 가져와서, 설정을 바꾸면 가이드도 같이 바뀜
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { useState } from 'react'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { LedgerCard } from '../astryx/AstryxPage'
import { SLOT_LABEL, extraOf, bonusParts, boostStart, dayTag, isTwoStep, step1Of } from '../lib/boost'

const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const man = n => n >= 10000 && n % 10000 === 0 ? `${(n / 10000).toLocaleString('ko-KR')}만 원` : won(n)
const yrs = m => +m % 12 === 0 ? `${+m / 12}년` : `${m}개월`

function Rule({ n, title, children }) {
  return (
    <HStack gap={3} vAlign="start">
      <div style={{flexShrink:0}}><Badge variant="info" label={String(n)}/></div>
      <VStack gap={1}>
        <Text weight="bold">{title}</Text>
        {children}
      </VStack>
    </HStack>
  )
}
const P = ({ children }) => <Text type="supporting">{children}</Text>

export default function BoostGuide({ cfg, rules }) {
  const [part, setPart] = useState('intro') // 가이드를 4칸으로 나눠서 한 칸씩 (스크롤 줄이기)
  const ex = extraOf(cfg)
  const split = cfg?.split || '15:00'
  const pen = +(cfg?.penaltyPct ?? 50)
  const start = boostStart(cfg)
  const tiers = (ex.tenure || []).filter(t => +t.months > 0).sort((a, b) => a.months - b.months)
  const streakMax = +ex.streakMax || 0, streakPct = +ex.streakPct || 0
  // 예시: 시급 12,000원, 연속 개근 최대 + 근속 1년, 오전(또는 첫) 조건 타임에 3시간
  const r0 = rules.find(r => r.slot === 'am') || rules[0]
  const exPct = bonusParts(cfg, streakMax, 12).total
  const exHour = r0 ? +r0.amount + 12000 * exPct / 100 : 0
  const amRule = rules.find(r => r.slot === 'am'), pmRule = rules.find(r => r.slot === 'pm'), dayRule = rules.find(r => r.slot === 'day')

  const faq = [
    ['못 나오는 날이 생기면요?', "최소 3일 전에 사장님께 말하고 '대타 구함'에 직접 올려 두면 결근이 아니에요. 당일이나 전날 갑자기 빠지면 결근이고, 그달 개근이 안 돼요. 미리 말했더라도 한 달에 이틀 이상 빠지면 개근이 안 될 수 있어요 (정말 피치 못할 사정이면 사장님이 보고 인정해 줄 수 있어요)."],
    ['출퇴근을 안 찍으면요?', '부스트는 출퇴근 기록으로 일한 시간을 계산해요. 출근을 안 찍은 날은 받을 수 없고, 퇴근을 안 찍은 날은 사장님이 퇴근 시각을 고쳐 넣은 뒤에 계산돼요.'],
    ['타임에 조금만 걸쳐서 일했어요.', `그 타임 안에 일한 시간만큼만 받아요. 예: 13:00~17:00 일했고 오전 타임만 달성했다면 13:00~${split} 시간만 부스트예요.`],
    ['쉬는 시간도 들어가요?', '휴게(브레이크) 시간은 빼고 계산해요.'],
    ['매출은 언제 반영돼요?', '매장에서 오전·미들·마감 매출을 적을 때마다 바뀌어요. 오후 타임과 하루 전체는 마감 매출을 적어야 확정돼요.'],
    ['오늘 달성했는지 어디서 봐요?', "'오늘' 탭에 타임별 진행 막대와 받는 사람이 나와요."],
    ['내가 얼마 받을지 미리 알 수 있어요?', "'계산기' 탭에서 내 실제 근무로 '이런 날이 며칠이면 얼마'를 계산해 볼 수 있어요."],
    ['다른 사람이 받은 건요?', "'모두의 부스트'에서 누가 몇 번 받았는지와 각자의 조건 시급을 볼 수 있어요. 개근·근속 몫은 본인과 사장님만 봐요."],
    ['내 부스트에 금액이 두 줄로 나와요.', "'조건 시급'은 조건에 적힌 금액(시간당 +금액)으로 누구나 똑같이 받는 돈이고, '개근·근속'은 내 시급에 추가 %가 붙어서 더 받는 돈이에요. 둘을 더한 게 합계예요."],
    ['부스트를 못 받는 사람도 있어요?', '사장님이 정한 경우 부스트 대상에서 빠질 수 있어요. 그러면 내 화면에 따로 안내가 나와요.'],
    ['조건은 바뀌어요?', '매출 흐름에 따라 날마다 바뀔 수 있어요. 매출이 꾸준히 목표를 넘으면 목표도 올라가요. 바뀌면 이 화면에 바로 나와요.'],
    ['조건이 바뀌면 이미 받은 부스트는요?', '그대로예요. 부스트는 그날 정해져 있던 조건으로 계산하고, 다음 날 조건이 바뀌어도 지난 날 받은 금액은 바뀌지 않아요. 같은 날 안에 조건이 바뀌면 그날은 바뀐 조건으로 계산해요.'],
    ['금액이 잘못 나온 것 같아요.', "사장님께 말해 주세요. 설정 실수로 너무 많거나 적게 나온 날은 사장님이 금액을 고칠 수 있고, 고친 내용은 '내 부스트'에 메모와 함께 나와요."],
  ]

  return (
    <VStack gap={4}>
      <div className="hk-pill" style={{overflowX:'auto', scrollbarWidth:'none'}}>
        <div style={{width:'max-content'}}>
          <SegmentedControl label="부스트 가이드" value={part} onChange={v => v && setPart(v)}>
            <SegmentedControlItem value="intro" label="부스트란?"/>
            <SegmentedControlItem value="time" label="타임"/>
            <SegmentedControlItem value="pay" label="받는 돈"/>
            <SegmentedControlItem value="faq" label="자주 묻는 것"/>
          </SegmentedControl>
        </div>
      </div>

      {part === 'intro' && <>
      <Card variant="red">
        <VStack gap={2}>
          <Text type="large" weight="bold" color="inherit">부스트가 뭐예요?</Text>
          <Text color="inherit">매장 매출이 목표를 넘은 타임에 일한 사람은, 그 타임에 일한 시간만큼 시급이 올라가요.</Text>
          <Text color="inherit">평소 시간은 원래 시급 그대로예요. 매장이 잘 될수록 같이 더 받는 제도예요.</Text>
          <Text color="inherit">{`받는 돈은 두 가지예요. 누구나 똑같이 받는 '조건 시급'(시간당 +${r0 ? (+r0.amount).toLocaleString('ko-KR') : '1,000'}원 같은 금액)과, 오래·성실하게 일한 사람만 더 받는 '개근·근속 %'예요.`}</Text>
          <Text type="supporting" color="inherit">{+start.slice(5, 7)}월 {+start.slice(8)}일부터 시작해요.</Text>
        </VStack>
      </Card>

      <LedgerCard title="조건">
        <VStack gap={4}>
          <Rule n={1} title="조건: 이 매출을 넘으면">
            {rules.length === 0 ? <P>아직 조건이 없어요. 사장님이 정하면 여기에 나와요.</P> : rules.map(r => (
              <P key={r.id}>{isTwoStep(r)
                ? `${r.name ? `${r.name}: ` : ''}${dayTag(r)}${SLOT_LABEL[r.slot]} 매출 ${man(step1Of(r))} 넘으면 → 1단계: 개근·근속 % 부스트 / ${man(+r.threshold)}까지 넘으면 → 2단계: 모두 시급 +${(+r.amount).toLocaleString('ko-KR')}원 더`
                : `${r.name ? `${r.name}: ` : ''}${dayTag(r)}${SLOT_LABEL[r.slot]} 매출 ${man(+r.threshold)} 넘으면 → 그 타임 시급 +${(+r.amount).toLocaleString('ko-KR')}원`}</P>
            ))}
            {rules.some(isTwoStep) && <P>두 단계로 나뉜 조건은 1단계를 넘으면 개근·근속 %가 있는 사람(지난달 개근했거나 오래 일한 사람)이 먼저 받아요. 2단계까지 넘으면 그 타임에 일한 모두에게 조건 시급이 더 붙어요. 개근·근속이 쌓일수록 1단계부터 받을 수 있어요.</P>}
            {rules.some(r => r.days === 'event') && <P>할인·이벤트 기간에는 매장이 할인을 부담해서 매출이 같아도 남는 돈이 적어요. 그래서 그 기간엔 '이벤트 기간' 조건만 적용돼요. 오늘이 이벤트 기간이면 '오늘' 탭에 따로 알려 줘요.</P>}
          </Rule>
        </VStack>
      </LedgerCard>
      </>}

      {part === 'time' && (
      <LedgerCard title="타임 나누기">
        <VStack gap={4}>
          <Rule n={2} title="타임 나누기">
            <P>{`오전 타임: 문 연 때부터 ${split} 전까지 일한 시간. 매출은 얼리 + 오전 + 미들이에요.`}</P>
            <P>{`오후 타임: ${split}부터 마감까지 일한 시간. 매출은 하루 매출에서 오전 타임 매출을 뺀 나머지예요.`}</P>
            {dayRule && <P>하루 전체: 그날 일한 시간 전부. 매출은 하루 전체 매출이에요.</P>}
          </Rule>
          <Rule n={3} title="오전·오후는 하나만">
            <P>오전과 오후가 둘 다 달성돼도 한 사람은 더 많이 받는 타임 하나만 받아요. 나머지 시간은 원래 시급이에요.</P>
            {amRule && pmRule && <P>{`예: 9시~19시 일하고 오전·오후 둘 다 달성 → 오전 타임 시간만 +${(+amRule.amount).toLocaleString('ko-KR')}원, ${split} 이후는 원래 시급.`}</P>}
            {dayRule && <P>하루 전체 조건은 따로예요. 달성하면 오전·오후 부스트에 더해서 받아요.</P>}
          </Rule>
        </VStack>
      </LedgerCard>
      )}

      {part === 'pay' && (
      <LedgerCard title="받는 돈">
        <VStack gap={4}>
          <Rule n={4} title="조건 시급: 누구나 똑같이">
            <P>조건을 넘은 타임에 일했다면 신입이든 오래 일한 사람이든 똑같이, 그 타임에 일한 시간마다 조건에 적힌 금액이 원래 시급에 더해져요.</P>
            {rules.length > 0 && <P>{`지금 조건: ${[...new Map(rules.map(r => [`${dayTag(r)}${SLOT_LABEL[r.slot]}`, `${dayTag(r)}${SLOT_LABEL[r.slot]} 시간당 +${(+r.amount).toLocaleString('ko-KR')}원`])).values()].join(' · ')}`}</P>}
            {r0 && <P>{`예: ${SLOT_LABEL[r0.slot]}에 4시간 일했으면 4 × ${(+r0.amount).toLocaleString('ko-KR')}원 = ${won(+r0.amount * 4)}이 조건 시급이에요.`}</P>}
            <P>{"화면에는 '조건 시급'으로 따로 나와요. 이 금액은 내 시급과 상관없어서 '모두의 부스트'에서 다른 사람 것도 보여요."}</P>
          </Rule>
          <Rule n={5} title="오래·성실하게 일하면 % 더">
            <P>{`연속 개근: 1달마다 +${streakPct}% (최대 ${streakMax}달, +${streakPct * streakMax}%)`}</P>
            {tiers.length > 0 && <P>{`근속: ${tiers.map(t => `${yrs(t.months)} +${t.pct}%`).join(' · ')} (가장 높은 단계 하나)`}</P>}
            <P>{`둘을 더한 %가 내 시급에 붙어요. 단, 지난달 개근이 먼저예요. 지난달 개근을 못 했으면 근속 ${yrs(ex.noPerfect?.months ?? 6)} 이상일 때 +${ex.noPerfect?.pct ?? 5}%만 붙어요.`}</P>
            <P>이 %도 부스트를 받은 타임에 일한 시간에만 붙어요 (하루 전체 조건을 받은 날은 그날 일한 시간 전부). 개근이 한 번 끊기면 연속은 처음부터예요.</P>
            <P>{"화면에는 '개근·근속'으로 조건 시급과 따로 나와요. 내 시급으로 계산하는 돈이라 나와 사장님만 볼 수 있어요."}</P>
          </Rule>
          <Rule n={6} title="못 나오는 날 (휴무·결근)">
            <P>부득이하게 못 나오는 날은 최소 3일 전에 사장님께 말하고, '대타 구함'에 본인이 직접 올려 두세요. 이렇게 미리 말한 휴무는 결근이 아니라서 개근에 영향이 없어요.</P>
            <P>당일이나 전날 갑자기 못 나오면 결근으로 처리돼요. 결근이 있는 달은 개근이 안 되고 연속 개근도 처음부터 다시 세요. 그래서 다음 달 부스트 %도 줄어요 (5번). 조건 시급은 그대로 받아요.</P>
            <P>미리 말한 휴무도 한 달에 하루까지예요. 한 달에 이틀 이상 빠지면 어떤 사정이든, 대타를 구했더라도 그달 개근이 안 될 수 있어요. 정말 피치 못할 사정이면 사장님이 보고 개근으로 인정해 줄 수 있어요.</P>
          </Rule>
          <Rule n={7} title="지각·조퇴한 날">
            <P>{pen >= 100 ? '지각·조퇴해도 그대로 받아요.' : `그날 지각(예정 시각보다 늦게 출근)하거나 조퇴하면 그날 부스트는 조건 시급과 개근·근속 몫 모두 ${pen}%만 받아요.`}</P>
          </Rule>
          <Rule n={8} title="받는 돈 계산">
            <P>조건 시급 = 조건 금액 × 그 타임에 일한 시간</P>
            <P>개근·근속 = 내 시급 × 추가 % × 그 타임에 일한 시간</P>
            <P>받는 돈 = 조건 시급 + 개근·근속</P>
            {r0 && <P>{`예: 시급 12,000원, 연속 개근 ${streakMax}달 + 근속 1년(+${exPct}%)인 사람이 ${SLOT_LABEL[r0.slot]}에 3시간 → (${(+r0.amount).toLocaleString('ko-KR')} + ${(12000 * exPct / 100).toLocaleString('ko-KR')}) × 3 = ${won(exHour * 3)} 더 (조건 시급 ${won(+r0.amount * 3)} + 개근·근속 ${won(12000 * exPct / 100 * 3)})${pen < 100 ? `. 그날 지각했으면 ${won(exHour * 3 * pen / 100)}` : ''}`}</P>}
          </Rule>
          <Rule n={9} title="언제 받아요?">
            <P>퇴근을 찍으면 그날 부스트가 정해지고, 사장님이 확인한 뒤 그 달 급여에 상여로 들어가요. 임금명세서에도 상여로 나와요.</P>
          </Rule>
        </VStack>
      </LedgerCard>
      )}

      {part === 'faq' && (
      <LedgerCard title="자주 묻는 것">
        <VStack gap={3}>
          {faq.map(([q, a]) => (
            <VStack key={q} gap={1}>
              <Text weight="semibold">{q}</Text>
              <Text type="supporting" color="secondary">{a}</Text>
            </VStack>
          ))}
        </VStack>
      </LedgerCard>
      )}
    </VStack>
  )
}
