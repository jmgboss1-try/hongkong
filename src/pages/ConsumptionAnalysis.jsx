// 야채 가격 비교 (/consumption, 사장 전용; 예전 '소비분석' 자리)
// 기준은 본사 발주 가격. 품목마다 본사 가격과 직접 알아본 구매처 가격을 단위당 값으로 비교하고,
// 달마다 실제로 산 기록을 남겨 '본사로 샀다면 얼마였는지' 대비 내가 더 가져간 돈(또는 더 낸 돈)을 본다.
// vegPrices/config = { items:[{ id, name, unit, monthly, hq:{price, qty, note, history}, offers:[{id, vendor, kind, price, qty, prep, note, history}] }] }
// vegPrices/{YYYY-MM} = { buys:[{ id, date, itemId, src:'hq'|offerId, qty, amount }] }
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Selector } from '@astryxdesign/core/Selector'
import { Table } from '@astryxdesign/core/Table'
import { List, ListItem } from '@astryxdesign/core/List'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout as DialogLayout, LayoutContent } from '@astryxdesign/core/Layout'
import { AstryxPage, PageHeader, MonthNav, LedgerCard, Ledger, LedgerRow } from '../astryx/AstryxPage'

const pad = n => String(n).padStart(2, '0')
const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const signWon = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n || 0)).toLocaleString('ko-KR')}원`
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}` }
const thisMonth = () => todayStr().slice(0, 7)
const mLabel = ym => `${ym.slice(0,4)}년 ${+ym.slice(5,7)}월`
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const numOf = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0 }
const fmtQty = n => (Math.round(n * 100) / 100).toLocaleString('ko-KR')
const moneyShow = v => v === '' || v == null ? '' : (+v).toLocaleString('ko-KR')
const moneyIn = v => v.replace(/[^0-9]/g, '')
const qtyIn = v => v.replace(/[^0-9.]/g, '')

const CONFIG = doc(db, 'vegPrices', 'config')
const monthDoc = ym => doc(db, 'vegPrices', ym)

// 처음 열 때 넣어 두는 예시 (사장님이 말한 양파 가격)
const SEED = [{
  id: 'onion', name: '양파', unit: 'kg', monthly: '',
  hq: { price: 24000, qty: 10, note: '깐 양파' },
  offers: [
    { id: 'o1', vendor: '직접 주문', kind: '깐 양파', price: 19000, qty: 10, prep: '', note: '18,000~20,000원' },
    { id: 'o2', vendor: '직접 주문', kind: '피양파', price: 17000, qty: 15, prep: '직접 까야 함', note: '' },
  ],
}]

// 단위당 가격 (가격이나 수량이 없으면 null)
const unitOf = p => p && numOf(p.price) > 0 && numOf(p.qty) > 0 ? numOf(p.price) / numOf(p.qty) : null
const offerName = o => [o.vendor, o.kind].filter(Boolean).join(' · ') || '구매처'
function bestOffer(item) {
  let best = null
  for (const o of item.offers || []) { const u = unitOf(o); if (u != null && (!best || u < best.u)) best = { o, u } }
  return best
}
// 구매 기록 하나: 본사로 샀다면 얼마, 이득(+)/손해(−), 본사로 샀으면 가장 싼 곳 대비 더 낸 돈
function buyCalc(b, item) {
  const qty = numOf(b.qty), amount = numOf(b.amount)
  const hqU = unitOf(item?.hq)
  const hqCost = hqU != null ? hqU * qty : null
  const gain = hqCost != null ? hqCost - amount : null
  let missed = 0
  if (b.src === 'hq' && item) { const best = bestOffer(item); if (best && best.u * qty < amount) missed = amount - best.u * qty }
  return { qty, amount, hqCost, gain, missed }
}
// 가격이 바뀌면 이전 값을 history 에 남김
function withHistory(prev, next) {
  if (!prev) return next
  const changed = numOf(prev.price) !== numOf(next.price) || numOf(prev.qty) !== numOf(next.qty)
  if (!changed || !numOf(prev.price)) return { ...next, history: prev.history || [] }
  return { ...next, history: [...(prev.history || []), { until: todayStr(), price: numOf(prev.price), qty: numOf(prev.qty) }].slice(-12) }
}

export default function ConsumptionAnalysis() {
  const [items, setItems] = useState([])
  const [month, setMonth] = useState(thisMonth())
  const [buys, setBuys] = useState([])
  const [history, setHistory] = useState({})   // { ym: 이득 합 }
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null)       // 품목 편집 중인 사본
  const [form, setForm] = useState({ date: todayStr(), itemId: '', src: 'hq', qty: '', amount: '' })

  const monthOpts = (() => { const out = [], d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 23); for (let i = 0; i < 25; i++) { out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth() + 1) } return out })()

  useEffect(() => {
    let off = false
    ;(async () => {
      setLoading(true)
      try {
        const recent = monthOpts.slice(-14, -1).filter(m => m <= month).slice(-6)
        const [cfg, cur, ...prev] = await Promise.all([getDoc(CONFIG), getDoc(monthDoc(month)), ...recent.filter(m => m !== month).map(m => getDoc(monthDoc(m)))])
        if (off) return
        const list = cfg.exists() ? (cfg.data().items || []) : SEED
        setItems(list)
        setBuys(cur.exists() ? (cur.data().buys || []) : [])
        const h = {}
        recent.filter(m => m !== month).forEach((m, i) => {
          const bs = prev[i]?.exists() ? (prev[i].data().buys || []) : []
          if (bs.length) h[m] = bs.reduce((a, b) => a + (buyCalc(b, list.find(x => x.id === b.itemId)).gain || 0), 0)
        })
        setHistory(h)
        setForm(f => ({ ...f, itemId: f.itemId || list[0]?.id || '', date: month === thisMonth() ? todayStr() : `${month}-01` }))
      } catch (e) { console.error(e) }
      if (!off) setLoading(false)
    })()
    return () => { off = true }
  }, [month]) // eslint-disable-line react-hooks/exhaustive-deps

  const itemOf = id => items.find(i => i.id === id)

  async function saveItems(next) {
    setBusy(true)
    try { await setDoc(CONFIG, { items: next }); setItems(next); setBusy(false); return true }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false); return false
  }
  // 달 문서는 저장 직전에 다시 읽어서 고친다
  async function updateBuys(fn) {
    setBusy(true)
    try {
      const snap = await getDoc(monthDoc(month))
      const next = fn(snap.exists() ? (snap.data().buys || []) : [])
      await setDoc(monthDoc(month), { buys: next }, { merge: true })
      setBuys(next); setBusy(false); return true
    } catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false); return false
  }

  // ── 구매 기록 입력 ──
  const fItem = itemOf(form.itemId)
  const srcPrice = it => form.src === 'hq' ? it?.hq : it?.offers?.find(o => o.id === form.src)
  const suggest = (it, src, qty) => { const u = unitOf(src === 'hq' ? it?.hq : it?.offers?.find(o => o.id === src)); return u != null && numOf(qty) > 0 ? String(Math.round(u * numOf(qty))) : '' }
  const setFormQty = qty => setForm(f => ({ ...f, qty, amount: f.amountTouched ? f.amount : suggest(fItem, f.src, qty) }))
  async function addBuy() {
    if (!fItem) return alert('품목을 골라 주세요')
    if (!(numOf(form.qty) > 0)) return alert(`수량(${fItem.unit})을 넣어 주세요`)
    if (!(numOf(form.amount) > 0)) return alert('낸 금액을 넣어 주세요')
    if (form.date.slice(0, 7) !== month) return alert(`${mLabel(month)} 날짜로 넣어 주세요`)
    const b = { id: newId(), date: form.date, itemId: fItem.id, src: form.src, qty: numOf(form.qty), amount: numOf(form.amount) }
    if (await updateBuys(cur => [...cur, b])) setForm(f => ({ ...f, qty: '', amount: '', amountTouched: false }))
  }
  async function removeBuy(id) {
    if (!window.confirm('이 구매 기록을 지울까요?')) return
    await updateBuys(cur => cur.filter(b => b.id !== id))
  }

  // ── 이번 달 합계 ──
  const rows = buys.map(b => ({ b, item: itemOf(b.itemId), ...buyCalc(b, itemOf(b.itemId)) })).sort((a, z) => a.b.date < z.b.date ? 1 : a.b.date > z.b.date ? -1 : 0)
  const counted = rows.filter(r => r.hqCost != null)
  const sumHq = counted.reduce((a, r) => a + r.hqCost, 0)
  const sumPaid = counted.reduce((a, r) => a + r.amount, 0)
  const sumGain = sumHq - sumPaid
  const sumMissed = rows.reduce((a, r) => a + r.missed, 0)
  const noHq = rows.length - counted.length

  // ── 한 달 사용량 기준 예상 이득 ──
  const plan = items.map(it => {
    const hqU = unitOf(it.hq), best = bestOffer(it), m = numOf(it.monthly)
    const per = hqU != null && best ? hqU - best.u : null
    return { it, hqU, best, m, monthly: per != null && m > 0 && per > 0 ? per * m : 0 }
  })
  const planTotal = plan.reduce((a, p) => a + p.monthly, 0)

  // ── 품목 편집 ──
  const openEdit = it => setEdit(it ? JSON.parse(JSON.stringify(it)) : { id: newId(), name: '', unit: 'kg', monthly: '', hq: { price: '', qty: '', note: '' }, offers: [], isNew: true })
  const setE = patch => setEdit(e => ({ ...e, ...patch }))
  const setHq = patch => setEdit(e => ({ ...e, hq: { ...e.hq, ...patch } }))
  const setOffer = (id, patch) => setEdit(e => ({ ...e, offers: e.offers.map(o => o.id === id ? { ...o, ...patch } : o) }))
  async function saveEdit() {
    const e = edit
    if (!e.name.trim()) return alert('품목 이름을 넣어 주세요')
    const old = itemOf(e.id)
    const clean = {
      id: e.id, name: e.name.trim(), unit: (e.unit || 'kg').trim(), monthly: e.monthly === '' ? '' : numOf(e.monthly),
      hq: withHistory(old?.hq, { price: numOf(e.hq.price), qty: numOf(e.hq.qty), note: e.hq.note || '' }),
      offers: e.offers.filter(o => o.vendor || o.kind || numOf(o.price)).map(o => withHistory(old?.offers?.find(x => x.id === o.id),
        { id: o.id, vendor: o.vendor || '', kind: o.kind || '', price: numOf(o.price), qty: numOf(o.qty), prep: o.prep || '', note: o.note || '' })),
    }
    const next = old ? items.map(i => i.id === e.id ? clean : i) : [...items, clean]
    if (await saveItems(next)) setEdit(null)
  }
  async function removeItem(it) {
    if (!window.confirm(`${it.name} 품목을 지울까요? 이미 적은 구매 기록은 남지만 본사 기준 계산에서 빠져요.`)) return
    await saveItems(items.filter(i => i.id !== it.id))
  }
  async function moveItem(it, dir) {
    const i = items.findIndex(x => x.id === it.id), j = i + dir
    if (j < 0 || j >= items.length) return
    const next = [...items]; [next[i], next[j]] = [next[j], next[i]]
    await saveItems(next)
  }

  const unitWon = (u, unit) => u == null ? '—' : `${Math.round(u).toLocaleString('ko-KR')}원/${unit}`

  return (
    <AstryxPage>
    <VStack gap={4}>
      <PageHeader title="야채 가격 비교" sub="본사 발주 가격을 기준으로 직접 사는 곳과 비교해요"
        right={<MonthNav value={month} options={monthOpts} onChange={setMonth} label={mLabel}/>}/>

      {loading ? <Text color="secondary">불러오는 중...</Text> : <>

      <LedgerCard title={`${mLabel(month)} 본사 대비`}>
        {rows.length === 0 ? <Text color="secondary">이 달 구매 기록이 없어요. 아래 '구매 기록'에 산 것을 적으면 본사로 샀을 때와 비교해 드려요.</Text> : (
          <Ledger
            rows={<>
              <LedgerRow label="본사로 샀다면" value={sumHq}/>
              <LedgerRow label="실제로 낸 돈" value={sumPaid} minus/>
              {sumMissed > 0 && <LedgerRow sub label="본사에서 사서 더 낸 돈" note="가장 싼 곳 기준" value={sumMissed} tone="bad"/>}
              {noHq > 0 && <LedgerRow sub label={`본사 가격이 없어 빠진 기록 ${noHq}건`} text=""/>}
            </>}
            total={<LedgerRow strong label={sumGain >= 0 ? '내가 더 가져간 돈' : '본사보다 더 낸 돈'} text={signWon(sumGain)} tone={sumGain < 0 ? 'bad' : undefined}/>}
          />
        )}
        {planTotal > 0 && <Text type="supporting" color="secondary">한 달 사용량을 적은 품목을 모두 가장 싼 곳에서 사면 한 달에 약 {won(planTotal)} (1년 약 {won(planTotal * 12)}) 아낄 수 있어요.</Text>}
        {Object.keys(history).length > 0 && (
          <HStack gap={2} wrap="wrap">
            {Object.entries(history).sort().map(([m, g]) => <Badge key={m} variant={g >= 0 ? 'success' : 'error'} label={`${+m.slice(5)}월 ${signWon(g)}`}/>)}
          </HStack>
        )}
      </LedgerCard>

      <LedgerCard title="구매 기록">
        {items.length === 0 ? <Text color="secondary">먼저 아래에서 품목을 추가해 주세요.</Text> : (
          <Card variant="muted">
            <VStack gap={2}>
              <HStack gap={2} wrap="wrap" vAlign="end">
                <DateInput label="날짜" value={form.date} onChange={v => setForm(f => ({ ...f, date: v || '' }))}/>
                <Selector label="품목" value={form.itemId} onChange={v => setForm(f => ({ ...f, itemId: v, src: 'hq', amount: f.amountTouched ? f.amount : suggest(itemOf(v), 'hq', f.qty) }))}
                  options={items.map(i => ({ value: i.id, label: i.name }))}/>
                <Selector label="어디서" value={form.src} onChange={v => setForm(f => ({ ...f, src: v, amount: f.amountTouched ? f.amount : suggest(fItem, v, f.qty) }))}
                  options={[{ value: 'hq', label: '본사' }, ...(fItem?.offers || []).map(o => ({ value: o.id, label: offerName(o) }))]}/>
              </HStack>
              <HStack gap={2} wrap="wrap" vAlign="end">
                <TextInput label={`수량 (${fItem?.unit || ''})`} inputMode="decimal" width={120} value={form.qty} onChange={v => setFormQty(qtyIn(v))}/>
                <TextInput label="낸 금액" inputMode="numeric" width={150} value={moneyShow(form.amount)} onChange={v => setForm(f => ({ ...f, amount: moneyIn(v), amountTouched: true }))} onEnter={addBuy}/>
                <Button variant="primary" label="기록" isDisabled={busy} onClick={addBuy}/>
              </HStack>
              {fItem && unitOf(srcPrice(fItem)) != null && <Text type="supporting" color="secondary">금액은 적어 둔 가격({unitWon(unitOf(srcPrice(fItem)), fItem.unit)})으로 채워져요. 실제로 낸 금액이 다르면 고쳐 주세요.</Text>}
            </VStack>
          </Card>
        )}
        {rows.length > 0 && (
          <List hasDividers edge="flush">
            {rows.map(r => {
              const src = r.b.src === 'hq' ? '본사' : offerName(r.item?.offers?.find(o => o.id === r.b.src) || { vendor: '지운 구매처' })
              return (
                <ListItem key={r.b.id}
                  label={<Text weight="semibold">{r.item?.name || '지운 품목'} {fmtQty(r.qty)}{r.item?.unit || ''} <Text color="secondary">· {src}</Text></Text>}
                  description={<Text type="supporting" color="secondary" hasTabularNumbers>{+r.b.date.slice(5,7)}/{+r.b.date.slice(8)} · {won(r.amount)}{r.hqCost != null && r.b.src !== 'hq' ? ` · 본사였다면 ${won(r.hqCost)}` : ''}{r.missed > 0 ? ` · 가장 싼 곳이었다면 ${won(r.amount - r.missed)}` : ''}</Text>}
                  endContent={<HStack gap={1} vAlign="center">
                    {r.b.src !== 'hq' && r.gain != null && <Badge variant={r.gain >= 0 ? 'success' : 'error'} label={signWon(r.gain)}/>}
                    {r.missed > 0 && <Badge variant="warning" label={`${won(r.missed)} 더 냄`}/>}
                    <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeBuy(r.b.id)}/>
                  </HStack>}/>
              )
            })}
          </List>
        )}
      </LedgerCard>

      <LedgerCard title="품목별 가격" right={<Button size="sm" variant="primary" label="+ 품목" onClick={() => openEdit(null)}/>}>
        {items.length === 0 && <EmptyState title="품목이 없어요" description="+ 품목으로 본사 가격과 직접 사는 곳 가격을 적어 주세요." isCompact/>}
        {plan.map(({ it, hqU, best, m, monthly }, idx) => {
          const data = [
            { id: 'hq', name: '본사', kind: it.hq?.note || '', price: it.hq?.price, qty: it.hq?.qty, u: hqU, prep: '', hist: it.hq?.history },
            ...(it.offers || []).map(o => ({ id: o.id, name: o.vendor || '구매처', kind: o.kind, price: o.price, qty: o.qty, u: unitOf(o), prep: [o.prep, o.note].filter(Boolean).join(' · '), hist: o.history })),
          ]
          return (
            <Card key={it.id} variant="muted">
              <VStack gap={2}>
                <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text type="large" weight="bold">{it.name}</Text>
                    {best && hqU != null && best.u < hqU && <Badge variant="success" label={`가장 싼 곳 ${Math.round((1 - best.u / hqU) * 100)}% 쌈`}/>}
                    {best && hqU != null && best.u >= hqU && <Badge variant="neutral" label="본사가 가장 쌈"/>}
                    {hqU == null && <Badge variant="warning" label="본사 가격 없음"/>}
                  </HStack>
                  <HStack gap={1}>
                    <Button size="sm" variant="ghost" label="위로" isDisabled={busy || idx === 0} onClick={() => moveItem(it, -1)}/>
                    <Button size="sm" variant="ghost" label="아래로" isDisabled={busy || idx === items.length - 1} onClick={() => moveItem(it, 1)}/>
                    <Button size="sm" label="수정" onClick={() => openEdit(it)}/>
                    <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeItem(it)}/>
                  </HStack>
                </HStack>
                <VStack gap={0} isScrollable>
                  <Table data={data} idKey="id" density="compact" columns={[
                    { key: 'name', header: '구매처', renderCell: r => <VStack gap={0}><Text weight={r.id === 'hq' ? 'bold' : 'semibold'}>{r.name}</Text>{r.kind && <Text type="supporting" color="secondary">{r.kind}</Text>}</VStack> },
                    { key: 'price', header: '가격', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{numOf(r.price) ? `${won(r.price)} / ${fmtQty(numOf(r.qty))}${it.unit}` : '—'}</Text>{r.hist?.length > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>전에 {won(r.hist.at(-1).price)} / {fmtQty(r.hist.at(-1).qty)}{it.unit}</Text>}</VStack> },
                    { key: 'u', header: `1${it.unit}당`, renderCell: r => <Text weight={best && r.id !== 'hq' && best.o.id === r.id ? 'bold' : 'normal'} color={best && r.id !== 'hq' && best.o.id === r.id ? 'accent' : 'primary'} hasTabularNumbers>{unitWon(r.u, it.unit)}</Text> },
                    { key: 'diff', header: '본사 대비', renderCell: r => r.id === 'hq' || r.u == null || hqU == null ? <Text color="secondary">기준</Text>
                      : <Text color={r.u < hqU ? 'primary' : 'accent'} hasTabularNumbers>{r.u < hqU ? '−' : '+'}{Math.round(Math.abs(hqU - r.u)).toLocaleString('ko-KR')}원 ({Math.round(Math.abs(1 - r.u / hqU) * 100)}% {r.u < hqU ? '쌈' : '비쌈'})</Text> },
                    { key: 'prep', header: '손질·메모', renderCell: r => <Text type="supporting" color="secondary">{r.prep || ''}</Text> },
                  ]}/>
                </VStack>
                {m > 0
                  ? <Text type="supporting" color="secondary">한 달 {fmtQty(m)}{it.unit} 쓰면 {monthly > 0 ? `가장 싼 곳(${offerName(best.o)})으로 한 달 약 ${won(monthly)} 아껴요` : '본사보다 싼 곳이 없어요'}</Text>
                  : <Text type="supporting" color="secondary">수정에서 한 달 사용량을 적으면 한 달 예상 이득이 나와요.</Text>}
              </VStack>
            </Card>
          )
        })}
      </LedgerCard>
      </>}

      {edit && (
        <Dialog isOpen onOpenChange={o => { if (!o) setEdit(null) }} width={640} maxHeight="90dvh" purpose="form">
          <DialogLayout header={<DialogHeader title={edit.isNew ? '품목 추가' : `${edit.name} 수정`} onOpenChange={o => { if (!o) setEdit(null) }}/>}
            content={<LayoutContent padding={0}>
          <VStack gap={3} padding={4}>
            <HStack gap={2} wrap="wrap">
              <TextInput label="품목" placeholder="양파" width={160} value={edit.name} onChange={v => setE({ name: v })}/>
              <TextInput label="단위" placeholder="kg" width={90} value={edit.unit} onChange={v => setE({ unit: v })}/>
              <TextInput label={`한 달 사용량 (${edit.unit || ''})`} isOptional inputMode="decimal" width={150} value={String(edit.monthly ?? '')} onChange={v => setE({ monthly: qtyIn(v) })}/>
            </HStack>
            <Card variant="muted">
              <VStack gap={2}>
                <Text weight="bold">본사 가격 (기준)</Text>
                <HStack gap={2} wrap="wrap">
                  <TextInput label="가격" inputMode="numeric" width={130} value={moneyShow(edit.hq.price)} onChange={v => setHq({ price: moneyIn(v) })}/>
                  <TextInput label={`수량 (${edit.unit || ''})`} inputMode="decimal" width={110} value={String(edit.hq.qty ?? '')} onChange={v => setHq({ qty: qtyIn(v) })}/>
                  <TextInput label="상태·메모" isOptional placeholder="깐 양파" width={160} value={edit.hq.note || ''} onChange={v => setHq({ note: v })}/>
                </HStack>
              </VStack>
            </Card>
            <Text weight="bold">직접 사는 곳</Text>
            {edit.offers.map(o => (
              <Card key={o.id} variant="muted">
                <VStack gap={2}>
                  <HStack gap={2} wrap="wrap">
                    <TextInput label="구매처" placeholder="OO청과" width={140} value={o.vendor} onChange={v => setOffer(o.id, { vendor: v })}/>
                    <TextInput label="상태" isOptional placeholder="피양파" width={110} value={o.kind} onChange={v => setOffer(o.id, { kind: v })}/>
                    <TextInput label="가격" inputMode="numeric" width={120} value={moneyShow(o.price)} onChange={v => setOffer(o.id, { price: moneyIn(v) })}/>
                    <TextInput label={`수량 (${edit.unit || ''})`} inputMode="decimal" width={100} value={String(o.qty ?? '')} onChange={v => setOffer(o.id, { qty: qtyIn(v) })}/>
                  </HStack>
                  <HStack gap={2} wrap="wrap" vAlign="end">
                    <TextInput label="손질 (참고)" isOptional placeholder="직접 까야 함, 30분" width={200} value={o.prep || ''} onChange={v => setOffer(o.id, { prep: v })}/>
                    <TextInput label="메모" isOptional placeholder="배송비 포함" width={180} value={o.note || ''} onChange={v => setOffer(o.id, { note: v })}/>
                    <Button size="sm" variant="ghost" label="이 구매처 빼기" onClick={() => setEdit(e => ({ ...e, offers: e.offers.filter(x => x.id !== o.id) }))}/>
                  </HStack>
                </VStack>
              </Card>
            ))}
            <HStack><Button size="sm" label="+ 구매처" onClick={() => setEdit(e => ({ ...e, offers: [...e.offers, { id: newId(), vendor: '', kind: '', price: '', qty: '', prep: '', note: '' }] }))}/></HStack>
            <Text type="supporting" color="secondary">가격을 바꾸면 이전 가격이 '전에'로 남아요.</Text>
            <HStack gap={2}>
              <Button variant="primary" label="저장" isDisabled={busy} onClick={saveEdit}/>
              <Button variant="ghost" label="취소" onClick={() => setEdit(null)}/>
            </HStack>
          </VStack>
            </LayoutContent>}/>
        </Dialog>
      )}
    </VStack>
    </AstryxPage>
  )
}
