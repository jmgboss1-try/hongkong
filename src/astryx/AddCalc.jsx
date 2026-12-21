// 금액 칸 옆 작은 계산기: 지금 금액에 들어온 주문 금액을 더하거나 빼서 합계를 칸에 넣는다
import { useEffect, useRef, useState } from 'react'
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
// 열 때 이 버튼에서 계산기 창이 튀어나오고, 닫을 때 다시 버튼 안으로 쏙 들어간다
export function CalcButton({ label, value, onApply, size = 'lg' }) {
  const [open, setOpen] = useState(false)
  const btn = useRef(null)
  const done = () => { setOpen(false); bump(btn.current) }
  return <>
    <Button label={`${label} 계산기`} isIconOnly icon={<CalcIcon/>} size={size}
      onClick={e => { btn.current = e.currentTarget; setOpen(true) }}/>
    {open && <AddCalc label={label} start={+value || 0} from={btn} onClose={done}
      onApply={v => { onApply(String(v)); done() }}/>}
  </>
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
// 창(dialog)을 버튼 자리로 옮기고 줄이는 transform
function towardButton(dlg, el) {
  if (!dlg || !el?.isConnected) return null
  const a = el.getBoundingClientRect(), b = dlg.getBoundingClientRect()
  if (!b.width || !a.width) return null
  const dx = (a.left + a.width / 2) - (b.left + b.width / 2)
  const dy = (a.top + a.height / 2) - (b.top + b.height / 2)
  return `translate(${dx}px, ${dy}px) scale(${Math.max(0.06, a.width / b.width)})`
}
// 계산기가 버튼 안으로 들어간 뒤 버튼이 한 번 통통 튄다
function bump(el) {
  if (reduced() || !el?.animate) return
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(0.92)' }, { transform: 'scale(1)' }],
    { duration: 360, easing: 'ease-out' })
}

export default function AddCalc({ label, start, onApply: applyOut, onClose: closeOut, from }) {
  const box = useRef(null)      // 계산기 안쪽 내용 (창을 찾는 기준)
  const closing = useRef(false)
  const dlgOf = () => box.current?.closest('dialog')

  // 열릴 때: 버튼 자리에서 작게 시작해 커지며 튀어나온다
  // (Astryx 가 showModal 을 자기 useEffect 에서 부르므로, 창이 열린 직후에 시작)
  useEffect(() => {
    let tries = 0, raf = 0, dead = false
    const run = () => {
      if (dead) return
      const dlg = dlgOf()
      if (!dlg?.open) { if (tries++ < 5) raf = requestAnimationFrame(run); return }
      const from0 = towardButton(dlg, from?.current)
      if (!from0 || reduced() || !dlg.animate) return
      dlg.animate([
        { transform: from0, opacity: 0.2 },
        { transform: 'scale(1.03)', opacity: 1, offset: 0.75 },
        { transform: 'none', opacity: 1 },
      ], { duration: 520, easing: 'cubic-bezier(.3,.6,.35,1)' })
      try { dlg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, pseudoElement: '::backdrop' }) } catch { /* 지원 안 하는 브라우저 */ }
    }
    queueMicrotask(run)
    return () => { dead = true; cancelAnimationFrame(raf) }
  }, [from])

  // 닫힐 때: 버튼 안으로 빨려 들어간 뒤 실제로 닫는다
  const shrinkThen = fn => {
    if (closing.current) return
    closing.current = true
    const dlg = dlgOf(), to = towardButton(dlg, from?.current)
    if (!to || reduced() || !dlg.animate) { fn(); return }
    try { dlg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards', pseudoElement: '::backdrop' }) } catch { /* 지원 안 하는 브라우저 */ }
    const a = dlg.animate([
      { transform: 'none', opacity: 1 },
      { transform: 'scale(1.03)', opacity: 1, offset: 0.2 },
      { transform: to, opacity: 0.15 },
    ], { duration: 300, easing: 'cubic-bezier(.5,0,.75,.2)', fill: 'forwards' })
    a.onfinish = fn
  }
  const onClose = () => shrinkThen(closeOut)
  const onApply = v => shrinkThen(() => applyOut(v))

  // items: 이미 확정된 숫자들 (부호 포함). 첫 줄은 지금 칸에 있던 금액
  const [items, setItems] = useState(start > 0 ? [start] : [])
  const [sign, setSign] = useState(1)
  const [cur, setCur] = useState('')
  const [armed, setArmed] = useState(false)   // 방금 + 나 − 를 눌렀는지 (버튼 강조용)

  const typed = cur === '' ? 0 : +cur
  const total = items.reduce((s, v) => s + v, 0) + sign * typed

  const press = d => { setArmed(false); setCur(c => (c + d).replace(/^0+(?=\d)/, '').slice(0, 10)) }
  const back = () => setCur(c => c.slice(0, -1))
  const op = s => {
    if (cur !== '') { setItems(it => [...it, sign * +cur]); setCur('') }
    setSign(s); setArmed(true)
  }
  const clear = () => { setItems([]); setCur(''); setSign(1); setArmed(false) }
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
    ...(cur !== '' ? [{ v: sign * typed, typing: true, first: items.length === 0 }] : []),
  ]

  const key = (l, fn, variant) => <Button key={l} label={l} size="lg" width="100%" variant={variant} onClick={fn}/>

  return (
    <Dialog isOpen onOpenChange={o => { if (!o) onClose() }} width={360} maxHeight="94dvh">
      <DialogLayout header={<DialogHeader title={`${String(label).replace(/\s*\(.*\)\s*/, '')} 계산기`} subtitle="주문 금액을 더하면 합계가 칸에 들어가요" onOpenChange={o => { if (!o) onClose() }}/>}
        content={<LayoutContent padding={0}>
          <div ref={box}/>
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
              {key('7', () => press('7'))}{key('8', () => press('8'))}{key('9', () => press('9'))}{key('−', () => op(-1), armed && sign < 0 ? 'primary' : undefined)}
              {key('4', () => press('4'))}{key('5', () => press('5'))}{key('6', () => press('6'))}{key('+', () => op(1), armed && sign > 0 ? 'primary' : undefined)}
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
