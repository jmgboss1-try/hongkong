// 금액 칸 옆 작은 계산기: 지금 금액에 들어온 주문 금액을 더하거나 빼서 합계를 칸에 넣는다
import { useEffect, useState } from 'react'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Grid } from '@astryxdesign/core/Grid'
import { Card } from '@astryxdesign/core/Card'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout as DialogLayout, LayoutContent } from '@astryxdesign/core/Layout'

const won = n => Math.round(n || 0).toLocaleString('ko-KR')

// 계산기 그림 (선 그림, 글자색을 따라감)
function CalcIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4.5" y="2.5" width="15" height="19" rx="2.5"/>
      <rect x="7.5" y="5.5" width="9" height="4" rx="1"/>
      <path d="M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01"/>
    </svg>
  )
}

// 계산기 열기 버튼 (금액 칸 오른쪽, 계산기 그림만)
export function CalcButton({ label, value, onApply, size = 'lg' }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button label={`${label} 계산기`} isIconOnly icon={<CalcIcon/>} size={size} onClick={() => setOpen(true)}/>
    {open && <AddCalc label={label} start={+value || 0} onClose={() => setOpen(false)}
      onApply={v => { onApply(String(v)); setOpen(false) }}/>}
  </>
}

export default function AddCalc({ label, start, onApply, onClose }) {
  // items: 이미 확정된 숫자들 (부호 포함). 첫 줄은 지금 칸에 있던 금액
  const [items, setItems] = useState(start > 0 ? [start] : [])
  const [sign, setSign] = useState(1)
  const [cur, setCur] = useState('')

  const typed = cur === '' ? 0 : +cur
  const total = items.reduce((s, v) => s + v, 0) + sign * typed

  const press = d => setCur(c => (c + d).replace(/^0+(?=\d)/, '').slice(0, 10))
  const back = () => setCur(c => c.slice(0, -1))
  const op = s => {
    if (cur !== '') { setItems(it => [...it, sign * +cur]); setCur('') }
    setSign(s)
  }
  const clear = () => { setItems([]); setCur(''); setSign(1) }
  const undo = () => {
    if (cur !== '') { setCur(''); return }
    setItems(it => it.slice(0, -1))
  }
  const apply = () => onApply(Math.max(0, total))

  // 매장 POS 키보드로도 칠 수 있게
  useEffect(() => {
    const onKey = e => {
      if (e.isComposing) return
      if (/^[0-9]$/.test(e.key)) { press(e.key); e.preventDefault() }
      else if (e.key === '+') { op(1); e.preventDefault() }
      else if (e.key === '-') { op(-1); e.preventDefault() }
      else if (e.key === 'Backspace') { back(); e.preventDefault() }
      else if (e.key === 'Enter' || e.key === '=') { apply(); e.preventDefault() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const tape = [
    ...items.map((v, i) => ({ v, first: i === 0 })),
    ...(cur !== '' || items.length ? [{ v: sign * typed, typing: true, first: items.length === 0 }] : []),
  ]

  const key = (l, fn, variant) => <Button key={l} label={l} size="lg" width="100%" variant={variant} onClick={fn}/>

  return (
    <Dialog isOpen onOpenChange={o => { if (!o) onClose() }} width={360} maxHeight="94dvh">
      <DialogLayout header={<DialogHeader title={`${String(label).replace(/\s*\(.*\)\s*/, '')} 계산기`} subtitle="주문 금액을 더하면 합계가 칸에 들어가요" onOpenChange={o => { if (!o) onClose() }}/>}
        content={<LayoutContent padding={0}>
          <VStack gap={3} padding={4}>
            <Card variant="muted" padding={3}>
              <VStack gap={1} hAlign="end">
                {tape.length === 0 && <Text color="secondary">금액을 눌러 주세요</Text>}
                {tape.map((t, i) => (
                  <Text key={i} hasTabularNumbers color={t.typing ? 'primary' : 'secondary'}>
                    {(t.v < 0 || (t.typing && sign < 0)) ? '− ' : t.first ? '' : '+ '}{won(Math.abs(t.v))}
                  </Text>
                ))}
                <HStack hAlign="between" vAlign="center" width="100%">
                  <Text weight="bold">합계</Text>
                  <Text type="large" weight="bold" hasTabularNumbers color={total < 0 ? 'error' : 'primary'}>{won(total)}원</Text>
                </HStack>
              </VStack>
            </Card>
            <Grid columns={4} gap={2}>
              {key('7', () => press('7'))}{key('8', () => press('8'))}{key('9', () => press('9'))}{key('−', () => op(-1), sign < 0 && cur === '' && items.length ? 'primary' : undefined)}
              {key('4', () => press('4'))}{key('5', () => press('5'))}{key('6', () => press('6'))}{key('+', () => op(1), sign > 0 && cur === '' && items.length ? 'primary' : undefined)}
              {key('1', () => press('1'))}{key('2', () => press('2'))}{key('3', () => press('3'))}{key('지움', back)}
              {key('00', () => press('00'))}{key('0', () => press('0'))}{key('000', () => press('000'))}{key('취소', undo)}
            </Grid>
            {total < 0 && <Text type="supporting" color="error">합계가 0보다 작아요. 넣으면 0원이 돼요</Text>}
            <Button label={`${won(Math.max(0, total))}원 넣기`} variant="primary" size="lg" width="100%" onClick={apply}/>
            <Button label="비우기" variant="ghost" width="100%" onClick={clear}/>
          </VStack>
        </LayoutContent>}/>
    </Dialog>
  )
}
