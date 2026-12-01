// 야채 가격 비교 (/consumption, 사장 전용; 예전 '소비분석' 자리)
// 기준은 본사 발주 가격. 품목마다 본사 가격과 직접 알아본 구매처 가격을 단위당 값으로 비교하고,
// 달마다 실제로 산 기록을 남겨 '본사로 샀다면 얼마였는지' 대비 내가 더 가져간 돈(또는 더 낸 돈)을 본다.
// vegPrices/config = { items:[{ id, name, unit, monthly, hq:{price, qty, note, history}, offers:[{id, vendor, kind, price, qty, prep, note, history}] }] }
// vegPrices/{YYYY-MM} = { buys:[{ id, date, itemId, src:'hq'|offerId, qty, amount }], prices:[{ id, date, itemId, src, price, qty }] }
// 야채값은 날마다 바뀌어서 가격은 날짜별 기록(prices)으로 남기고, 어느 날의 가격 = 그날까지의 마지막 기록 (없으면 config 값)
import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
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
const SERIES = ['var(--color-accent)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-text-primary)', 'var(--color-error)']
const mdLabel = d => `${+d.slice(5,7)}/${+d.slice(8)}`
// ym 를 끝으로 n 달 (오래된 것부터)
function monthsBack(ym, n) { const out = [], d = new Date(+ym.slice(0,4), +ym.slice(5,7) - 1, 1); for (let i = 0; i < n; i++) { out.unshift(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth() - 1) } return out }

export default function ConsumptionAnalysis() {
  const [items, setItems] = useState([])
  const [month, setMonth] = useState(thisMonth())
  const [buys, setBuys] = useState([])
  const [prevBuys, setPrevBuys] = useState({}) // { ym: buys } 지난 달들 (달별 이득)
  const [logs, setLogs] = useState([])         // 날짜별 가격 기록 (불러온 달들)
  const [daily, setDaily] = useState({ date: todayStr(), itemId: '', vals: {} })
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
        const win = monthsBack(month, 6)   // 그래프·달별 이득용 6달
        const [cfg, ...snaps] = await Promise.all([getDoc(CONFIG), ...win.map(m => getDoc(monthDoc(m)))])
        if (off) return
        const list = cfg.exists() ? (cfg.data().items || []) : SEED
        const data = win.map((m, i) => snaps[i].exists() ? snaps[i].data() : {})
        setItems(list)
        setBuys(data.at(-1).buys || [])
        const pb = {}; win.slice(0, -1).forEach((m, i) => { if (data[i].buys?.length) pb[m] = data[i].buys })
        setPrevBuys(pb)
        setLogs(data.flatMap(d => d.prices || []))
        const first = list[0]?.id || ''
        setForm(f => ({ ...f, itemId: f.itemId || first, date: month === thisMonth() ? todayStr() : `${month}-01` }))
        setDaily(d => ({ ...d, itemId: d.itemId || first, vals: {} }))
      } catch (e) { console.error(e) }
      if (!off) setLoading(false)
    })()
    return () => { off = true }
  }, [month])

  const itemOf = id => items.find(i => i.id === id)
  // 그날의 가격: 그날까지 마지막 기록, 없으면 품목에 적어 둔 값
  const baseOf = (item, src) => src === 'hq' ? item?.hq : item?.offers?.find(o => o.id === src)
  function at(item, src, date) {
    let last = null
    for (const l of logs) if (l.itemId === item.id && l.src === src && l.date <= date && (!last || l.date >= last.date)) last = l
    const base = baseOf(item, src) || {}
    return last ? { ...base, price: last.price, qty: last.qty, since: last.date } : base
  }
  const asOf = month === thisMonth() ? todayStr() : `${month}-31`
  const curItem = (item, date = asOf) => item && ({ ...item, hq: at(item, 'hq', date), offers: (item.offers || []).map(o => ({ ...at(item, o.id, date), id: o.id })) })
  // 바로 전 가격 (지금과 다른 마지막 기록)
  function prevOf(item, src, date = asOf) {
    const cur = at(item, src, date), u = unitOf(cur)
    const ls = logs.filter(l => l.itemId === item.id && l.src === src && l.date < (cur.since || '0')).sort((a, b) => a.date < b.date ? 1 : -1)
    const p = ls.find(l => unitOf(l) !== u)
    if (p) return p
    const base = baseOf(item, src)
    return cur.since && base && unitOf(base) != null && unitOf(base) !== u ? { price: base.price, qty: base.qty } : null
  }
  // 가격 기록 쓰기: 날짜의 달 문서를 다시 읽고 같은 날·같은 구매처 기록은 바꿈
  async function writeLogs(date, entries) {
    const ym = date.slice(0, 7)
    const same = l => l.date === date && entries.some(e => e.itemId === l.itemId && e.src === l.src)
    const snap = await getDoc(monthDoc(ym))
    const add = entries.map(e => ({ id: newId(), date, ...e }))
    await setDoc(monthDoc(ym), { prices: [...(snap.exists() ? (snap.data().prices || []) : []).filter(l => !same(l)), ...add] }, { merge: true })
    setLogs(ls => [...ls.filter(l => !same(l)), ...add])
  }
  async function removeLog(l) {
    if (!window.confirm(`${mdLabel(l.date)} 가격 기록을 지울까요?`)) return
    setBusy(true)
    try {
      const ym = l.date.slice(0, 7), snap = await getDoc(monthDoc(ym))
      await setDoc(monthDoc(ym), { prices: (snap.exists() ? (snap.data().prices || []) : []).filter(x => x.id !== l.id) }, { merge: true })
      setLogs(ls => ls.filter(x => x.id !== l.id))
    } catch (e) { console.error(e); alert('지우지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  // ── 오늘 가격 적기 ──
  const dItem = itemOf(daily.itemId)
  const dSources = dItem ? [{ src: 'hq', name: '본사', o: at(dItem, 'hq', daily.date) }, ...(dItem.offers || []).map(o => ({ src: o.id, name: offerName(o), o: at(dItem, o.id, daily.date) }))] : []
  const dVal = (src, k) => daily.vals[src]?.[k] ?? String(numOf(dSources.find(x => x.src === src)?.o?.[k]) || '')
  const setDVal = (src, k, v) => setDaily(d => ({ ...d, vals: { ...d.vals, [src]: { ...d.vals[src], [k]: v } } }))
  async function saveDaily() {
    if (!dItem) return alert('품목을 골라 주세요')
    if (!daily.date || daily.date > todayStr()) return alert('오늘이나 지난 날짜로 적어 주세요')
    const entries = dSources.map(x => ({ itemId: dItem.id, src: x.src, price: numOf(dVal(x.src, 'price')), qty: numOf(dVal(x.src, 'qty')) }))
      .filter(e => e.price > 0 && e.qty > 0)
      .filter(e => { const o = dSources.find(x => x.src === e.src).o; return e.price !== numOf(o?.price) || e.qty !== numOf(o?.qty) })
    if (!entries.length) return alert('바뀐 가격이 없어요. 가격을 고친 뒤 저장해 주세요.')
    setBusy(true)
    try { await writeLogs(daily.date, entries); setDaily(d => ({ ...d, vals: {} })) }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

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
  const srcPrice = it => it ? at(it, form.src, form.date) : null
  const suggest = (it, src, qty) => { const u = it ? unitOf(at(it, src, form.date)) : null; return u != null && numOf(qty) > 0 ? String(Math.round(u * numOf(qty))) : '' }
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
  const rows = buys.map(b => ({ b, item: itemOf(b.itemId), ...buyCalc(b, curItem(itemOf(b.itemId), b.date)) })).sort((a, z) => a.b.date < z.b.date ? 1 : a.b.date > z.b.date ? -1 : 0)
  const counted = rows.filter(r => r.hqCost != null)
  const sumHq = counted.reduce((a, r) => a + r.hqCost, 0)
  const sumPaid = counted.reduce((a, r) => a + r.amount, 0)
  const sumGain = sumHq - sumPaid
  const sumMissed = rows.reduce((a, r) => a + r.missed, 0)
  const noHq = rows.length - counted.length
  const history = Object.fromEntries(Object.entries(prevBuys).map(([m, bs]) => [m, bs.reduce((a, b) => a + (buyCalc(b, curItem(itemOf(b.itemId), b.date)).gain || 0), 0)]))

  // ── 한 달 사용량 기준 예상 이득 ──
  const plan = items.map(raw => {
    const it = curItem(raw)
    const hqU = unitOf(it.hq), best = bestOffer(it), m = numOf(it.monthly)
    const per = hqU != null && best ? hqU - best.u : null
    return { it, raw, hqU, best, m, monthly: per != null && m > 0 && per > 0 ? per * m : 0 }
  })
  const planTotal = plan.reduce((a, p) => a + p.monthly, 0)

  // ── 품목 편집 ──
  const openEdit = it => setEdit(it ? JSON.parse(JSON.stringify(curItem(it, todayStr()))) : { id: newId(), name: '', unit: 'kg', monthly: '', hq: { price: '', qty: '', note: '' }, offers: [], isNew: true })
  const setE = patch => setEdit(e => ({ ...e, ...patch }))
  const setHq = patch => setEdit(e => ({ ...e, hq: { ...e.hq, ...patch } }))
  const setOffer = (id, patch) => setEdit(e => ({ ...e, offers: e.offers.map(o => o.id === id ? { ...o, ...patch } : o) }))
  async function saveEdit() {
    const e = edit
    if (!e.name.trim()) return alert('품목 이름을 넣어 주세요')
    const old = itemOf(e.id), oldCur = old ? curItem(old, todayStr()) : null
    const clean = {
      id: e.id, name: e.name.trim(), unit: (e.unit || 'kg').trim(), monthly: e.monthly === '' ? '' : numOf(e.monthly),
      hq: { price: numOf(e.hq.price), qty: numOf(e.hq.qty), note: e.hq.note || '' },
      offers: e.offers.filter(o => o.vendor || o.kind || numOf(o.price)).map(o =>
        ({ id: o.id, vendor: o.vendor || '', kind: o.kind || '', price: numOf(o.price), qty: numOf(o.qty), prep: o.prep || '', note: o.note || '' })),
    }
    // 바뀐 가격은 오늘 날짜 기록으로도 남겨 그래프에 이어지게
    const changed = [{ src: 'hq', v: clean.hq }, ...clean.offers.map(o => ({ src: o.id, v: o }))]
      .filter(({ src, v }) => v.price > 0 && v.qty > 0 && (() => { const c = oldCur && baseOf(oldCur, src); return !c || numOf(c.price) !== v.price || numOf(c.qty) !== v.qty })())
      .map(({ src, v }) => ({ itemId: clean.id, src, price: v.price, qty: v.qty }))
    const next = old ? items.map(i => i.id === e.id ? clean : i) : [...items, clean]
    if (!await saveItems(next)) return
    if (changed.length) { try { await writeLogs(todayStr(), changed) } catch (err) { console.error(err) } }
    setEdit(null)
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

  // 품목 그래프: 기록이 있는 날마다 각 구매처의 1단위당 가격 (그날까지 마지막 값)
  function priceChart(item) {
    const dates = [...new Set(logs.filter(l => l.itemId === item.id).map(l => l.date))].sort()
    if (!dates.length) return null
    const end = month === thisMonth() && todayStr() > dates.at(-1) ? todayStr() : null
    const all = end ? [...dates, end] : dates
    const series = [{ key: 'hq', name: '본사' }, ...(item.offers || []).map(o => ({ key: o.id, name: offerName(o) }))]
    const rows = all.map(d => {
      const r = { label: mdLabel(d) }
      for (const sr of series) { const u = unitOf(at(item, sr.key, d)); if (u != null) r[sr.key] = Math.round(u) }
      return r
    })
    return { rows, series }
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
        {items.length > 0 && (
          <Card variant="muted">
            <VStack gap={2}>
              <Text weight="bold">오늘 가격 적기</Text>
              <Text type="supporting" color="secondary">가격이 바뀐 날 고쳐서 저장하면 그날부터 그 가격으로 계산하고 그래프에 남아요. 바뀐 칸만 저장돼요.</Text>
              <HStack gap={2} wrap="wrap" vAlign="end">
                <DateInput label="날짜" value={daily.date} onChange={v => setDaily(d => ({ ...d, date: v || '', vals: {} }))}/>
                <Selector label="품목" value={daily.itemId} onChange={v => setDaily(d => ({ ...d, itemId: v, vals: {} }))} options={items.map(i => ({ value: i.id, label: i.name }))}/>
              </HStack>
              {dSources.map(x => (
                <HStack key={x.src} gap={2} wrap="wrap" vAlign="end">
                  <TextInput label={`${x.name} 가격`} inputMode="numeric" width={150} value={moneyShow(moneyIn(dVal(x.src, 'price')))} onChange={v => setDVal(x.src, 'price', moneyIn(v))} onEnter={saveDaily}/>
                  <TextInput label={`수량 (${dItem.unit})`} inputMode="decimal" width={100} value={dVal(x.src, 'qty')} onChange={v => setDVal(x.src, 'qty', qtyIn(v))}/>
                  <Text type="supporting" color="secondary" hasTabularNumbers>{x.o?.since ? `${mdLabel(x.o.since)}부터 이 가격` : '처음 적어 둔 가격'}</Text>
                </HStack>
              ))}
              <HStack><Button variant="primary" label="가격 저장" isDisabled={busy} onClick={saveDaily}/></HStack>
            </VStack>
          </Card>
        )}
        {plan.map(({ it, raw, hqU, best, m, monthly }, idx) => {
          const data = [
            { id: 'hq', name: '본사', kind: it.hq?.note || '', price: it.hq?.price, qty: it.hq?.qty, u: hqU, prep: '', prev: prevOf(raw, 'hq') },
            ...(it.offers || []).map(o => ({ id: o.id, name: o.vendor || '구매처', kind: o.kind, price: o.price, qty: o.qty, u: unitOf(o), prep: [o.prep, o.note].filter(Boolean).join(' · '), prev: prevOf(raw, o.id) })),
          ]
          const chart = priceChart(raw)
          const myLogs = logs.filter(l => l.itemId === raw.id).sort((a, b) => a.date < b.date ? 1 : -1)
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
                    { key: 'price', header: '가격', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{numOf(r.price) ? `${won(r.price)} / ${fmtQty(numOf(r.qty))}${it.unit}` : '—'}</Text>{r.prev && <Text type="supporting" color="secondary" hasTabularNumbers>전에 {won(r.prev.price)} / {fmtQty(numOf(r.prev.qty))}{it.unit}</Text>}</VStack> },
                    { key: 'u', header: `1${it.unit}당`, renderCell: r => <Text weight={best && r.id !== 'hq' && best.o.id === r.id ? 'bold' : 'normal'} color={best && r.id !== 'hq' && best.o.id === r.id ? 'accent' : 'primary'} hasTabularNumbers>{unitWon(r.u, it.unit)}</Text> },
                    { key: 'diff', header: '본사 대비', renderCell: r => r.id === 'hq' || r.u == null || hqU == null ? <Text color="secondary">기준</Text>
                      : <Text color={r.u < hqU ? 'primary' : 'accent'} hasTabularNumbers>{r.u < hqU ? '−' : '+'}{Math.round(Math.abs(hqU - r.u)).toLocaleString('ko-KR')}원 ({Math.round(Math.abs(1 - r.u / hqU) * 100)}% {r.u < hqU ? '쌈' : '비쌈'})</Text> },
                    { key: 'prep', header: '손질·메모', renderCell: r => <Text type="supporting" color="secondary">{r.prep || ''}</Text> },
                  ]}/>
                </VStack>
                {chart && (
                  <VStack gap={1}>
                    <Text type="supporting" color="secondary">1{it.unit}당 가격 흐름 (최근 6달, 적은 날마다 바뀜)</Text>
                    <ResponsiveContainer width="100%" height={200}>
                      <LineChart data={chart.rows} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="var(--color-border)" vertical={false}/>
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-secondary)' }} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} minTickGap={16}/>
                        <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-secondary)' }} tickFormatter={v => v.toLocaleString('ko-KR')} width={52} tickLine={false} axisLine={false} domain={['auto', 'auto']}/>
                        <Tooltip formatter={(v, n) => [`${Math.round(v).toLocaleString('ko-KR')}원/${it.unit}`, n]} contentStyle={{ background: 'var(--color-background-card)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}/>
                        <Legend wrapperStyle={{ fontSize: 11 }}/>
                        {chart.series.map((sr, k) => <Line key={sr.key} type="stepAfter" dataKey={sr.key} name={sr.name} stroke={sr.key === 'hq' ? 'var(--color-text-secondary)' : SERIES[(k - 1) % SERIES.length]} strokeDasharray={sr.key === 'hq' ? '5 3' : undefined} strokeWidth={sr.key === 'hq' ? 2 : 2.5} dot={{ r: 2.5 }} connectNulls isAnimationActive={false}/>)}
                      </LineChart>
                    </ResponsiveContainer>
                  </VStack>
                )}
                {myLogs.length > 0 && (
                  <details>
                    <summary><Text type="supporting" color="secondary">가격 기록 {myLogs.length}건</Text></summary>
                    <List hasDividers edge="flush">
                      {myLogs.map(l => (
                        <ListItem key={l.id}
                          label={<Text hasTabularNumbers>{mdLabel(l.date)} · {l.src === 'hq' ? '본사' : offerName(raw.offers?.find(o => o.id === l.src) || { vendor: '지운 구매처' })}</Text>}
                          description={<Text type="supporting" color="secondary" hasTabularNumbers>{won(l.price)} / {fmtQty(numOf(l.qty))}{it.unit} = {unitWon(unitOf(l), it.unit)}</Text>}
                          endContent={<Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeLog(l)}/>}/>
                      ))}
                    </List>
                  </details>
                )}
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
            <Text type="supporting" color="secondary">여기서 가격을 바꾸면 오늘 날짜의 가격 기록으로도 남아요. 날마다 바뀌는 가격은 '오늘 가격 적기'에서 적는 게 편해요.</Text>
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
