// 야채 가격 비교 (/consumption, 사장 전용; 예전 '소비분석' 자리)
// 기준은 본사 발주 가격. 품목(양파) 안에 분류(깐 양파, 피양파)를 두고, 분류마다 본사 가격과 직접 알아본 구매처 가격을
// 단위당 값으로 비교한다. 본사 가격이 없는 분류(피양파)는 같은 품목의 다른 분류의 본사 가격과 비교한다.
// vegPrices/config = { items:[{ id, name, unit, kinds:[{ id, name, monthly, hq:{price, qty, note}, offers:[{id, vendor, price, qty, prep, note}] }] }] }
//   (예전 모양 { monthly, hq, offers } 는 읽을 때 분류로 나눔: normItem)
// vegPrices/{YYYY-MM} = { buys:[{ id, date, itemId, src, qty, amount }], prices:[{ id, date, itemId, src, price, qty }] }
//   src = 'hq:<분류 id>' 또는 구매처 id (예전 'hq' 는 'hq:k0')
// 야채값은 날마다 바뀌어서 가격은 날짜별 기록(prices)으로 남기고, 어느 날의 가격 = 그날까지의 마지막 기록 (없으면 config 값)
// 화면: 본사 대비 → 적기(시세 적기 / 산 것 적기) → 시세 흐름 그래프 → 날짜별 기록(그날 시세와 산 것) → 품목별 가격(접힘)
import { useEffect, useState } from 'react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from 'recharts'
import { db } from '../firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Grid } from '@astryxdesign/core/Grid'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Selector } from '@astryxdesign/core/Selector'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Table } from '@astryxdesign/core/Table'
import { List, ListItem } from '@astryxdesign/core/List'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Divider } from '@astryxdesign/core/Divider'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout as DialogLayout, LayoutContent } from '@astryxdesign/core/Layout'
import { AstryxPage, PageHeader, MonthNav, LedgerCard, Ledger, LedgerRow } from '../astryx/AstryxPage'
import { pageScrollTo } from '../lib/pageScroll'
import OrderReminder from '../components/OrderReminder'
import { commitChecks } from '../lib/orderList'

const pad = n => String(n).padStart(2, '0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`
const signWon = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n || 0)).toLocaleString('ko-KR')}원`
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}` }
const thisMonth = () => todayStr().slice(0, 7)
// 입고일 기준이라 오늘 주문해 내일 들어오는 것도 적을 수 있게 일주일 뒤까지 허용
const MAX_AHEAD = 7
const maxDateStr = () => { const d = new Date(); d.setDate(d.getDate() + MAX_AHEAD); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const mLabel = ym => `${ym.slice(0,4)}년 ${+ym.slice(5,7)}월`
const mdLabel = d => `${+d.slice(5,7)}/${+d.slice(8)}`
const dayLabel = d => `${+d.slice(5,7)}월 ${+d.slice(8)}일 (${DAYS_KR[new Date(+d.slice(0,4), +d.slice(5,7) - 1, +d.slice(8,10)).getDay()]})`
const dayBefore = d => { const x = new Date(+d.slice(0,4), +d.slice(5,7) - 1, +d.slice(8,10) - 1); return `${x.getFullYear()}-${pad(x.getMonth()+1)}-${pad(x.getDate())}` }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
const CART_KEY = 'vegCart', CART_VEG_KEY = 'vegCartVeg'
const numOf = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0 }
const fmtQty = n => (Math.round(n * 100) / 100).toLocaleString('ko-KR')
const moneyShow = v => v === '' || v == null ? '' : (+v).toLocaleString('ko-KR')
const moneyIn = v => String(v).replace(/[^0-9]/g, '')
const qtyIn = v => String(v).replace(/[^0-9.]/g, '')
const byDateDesc = (a, z) => a.date < z.date ? 1 : a.date > z.date ? -1 : 0

const CONFIG = doc(db, 'vegPrices', 'config')
const monthDoc = ym => doc(db, 'vegPrices', ym)
// 품목마다 한 색 (Astryx 분류색)
const ITEM_COLORS = ['var(--color-accent)', 'var(--color-icon-blue)', 'var(--color-icon-green)', 'var(--color-icon-orange)', 'var(--color-icon-purple)', 'var(--color-icon-teal)', 'var(--color-icon-pink)', 'var(--color-icon-cyan)', 'var(--color-icon-yellow)']

// 처음 열 때 넣어 두는 예시 (사장님이 말한 양파 가격)
const SEED = [{
  id: 'onion', name: '양파', unit: 'kg', kinds: [
    { id: 'k0', name: '깐 양파', monthly: '', hq: { price: 24000, qty: 10, note: '' }, offers: [{ id: 'o1', vendor: '직접 주문', price: 19000, qty: 10, prep: '', note: '18,000~20,000원' }] },
    { id: 'k1', name: '피양파', monthly: '', hq: { price: '', qty: '', note: '' }, offers: [{ id: 'o2', vendor: '직접 주문', price: 17000, qty: 15, prep: '직접 까야 함', note: '' }] },
  ],
}]

// 예전 모양(분류 없음)을 분류로: 구매처의 '상태'(kind) 글자가 같은 것끼리 한 분류. 본사는 상태가 본사 메모와 같은 분류(없으면 첫 분류) = k0
function normItem(it) {
  if (Array.isArray(it.kinds)) return it
  const offers = it.offers || [], hqNote = (it.hq?.note || '').trim()
  const names = [...new Set(offers.map(o => (o.kind || '').trim()))]
  const order = [hqNote, ...names.filter(n => n !== hqNote)]
  const kinds = order.map((n, i) => ({
    id: i === 0 ? 'k0' : `k${i}`, name: n, monthly: i === 0 ? (it.monthly ?? '') : '',
    hq: i === 0 ? { price: it.hq?.price ?? '', qty: it.hq?.qty ?? '', note: '' } : { price: '', qty: '', note: '' },
    offers: offers.filter(o => (o.kind || '').trim() === n).map(o => ({ id: o.id, vendor: o.vendor || '', price: o.price, qty: o.qty, prep: o.prep || '', note: o.note || '' })),
  })).filter((k, i) => i === 0 || k.offers.length)
  return { id: it.id, name: it.name, unit: it.unit || 'kg', kinds }
}
const normSrc = src => src === 'hq' ? 'hq:k0' : src
const normRec = r => ({ ...r, src: normSrc(r.src) })
const isHq = src => String(src).startsWith('hq:')

const unitOf = p => p && numOf(p.price) > 0 && numOf(p.qty) > 0 ? numOf(p.price) / numOf(p.qty) : null
const offerName = o => o?.vendor || '구매처'
const kindLabel = k => k?.name || '기본'
function monthsBack(ym, n) { const out = [], d = new Date(+ym.slice(0,4), +ym.slice(5,7) - 1, 1); for (let i = 0; i < n; i++) { out.unshift(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth() - 1) } return out }

// 본사 대비 한눈에: '본사보다 N원 싸게 샀어요' + 두 막대 (본사였다면 / 실제로 낸 돈), 빠진 만큼이 아낀 돈
function SavingBars({ hq, paid, missed, noHq }) {
  const gain = hq - paid, max = Math.max(hq, paid, 1)
  const pct = hq > 0 ? Math.round(Math.abs(gain) / hq * 100) : 0
  const bar = (label, v, color, note) => (
    <VStack gap={1}>
      <HStack hAlign="between" vAlign="center"><Text color="secondary">{label}</Text><Text weight="semibold" hasTabularNumbers>{won(v)}</Text></HStack>
      <div style={{ height: 14, borderRadius: 7, background: 'var(--color-background-muted)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(2, v / max * 100)}%`, height: '100%', borderRadius: 7, background: color }}/>
      </div>
      {note}
    </VStack>
  )
  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Text type="large" weight="bold" hasTabularNumbers>{gain >= 0 ? `본사보다 ${won(gain)} 싸게 샀어요` : `본사보다 ${won(-gain)} 더 냈어요`}</Text>
        {pct > 0 && <Badge variant={gain >= 0 ? 'success' : 'error'} label={gain >= 0 ? `${pct}% 아낌` : `${pct}% 더 냄`}/>}
      </HStack>
      {bar('본사에서 샀다면', hq, 'var(--color-border)')}
      {bar('실제로 낸 돈', paid, gain >= 0 ? 'var(--color-icon-green)' : 'var(--color-accent)',
        gain > 0 && <Text type="supporting" color="secondary">막대가 짧은 만큼({won(gain)})이 아낀 돈이에요</Text>)}
      {missed > 0 && <Text type="supporting" color="secondary">본사에서 산 것 중 가장 싼 곳보다 더 낸 돈 {won(missed)}</Text>}
      {noHq > 0 && <Text type="supporting" color="secondary">본사 가격이 없어 빠진 기록 {noHq}건 (아래에 있어요)</Text>}
    </VStack>
  )
}

export default function ConsumptionAnalysis() {
  const [items, setItems] = useState([])
  const [month, setMonth] = useState(thisMonth())
  const [buys, setBuys] = useState([])
  const [prevBuys, setPrevBuys] = useState({}) // { ym: buys } 지난 달들 (달별 이득)
  const [logs, setLogs] = useState([])         // 날짜별 시세 기록 (불러온 6달)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [edit, setEdit] = useState(null)       // 품목 편집 중인 사본
  // 오늘 발주 칸: vals[src] = { price, qty(포장당 단위량), count(산 개수), amount(낸 금액, 직접 고쳤을 때만) }
  const [form, setForm] = useState({ date: todayStr(), itemId: '', kindId: '', vals: {} })
  const [buyEdit, setBuyEdit] = useState(null) // 날짜별 기록에서 고치는 구매 { id, date, packs, qty, amount }
  const [logEdit, setLogEdit] = useState(null) // { id, date, price, qty }
  const [chartSel, setChartSel] = useState({ itemId: '', kindId: '' })
  const [openItems, setOpenItems] = useState({}) // 품목별 가격: 펼친 품목
  const [jTab, setJTab] = useState('buy')         // 날짜별 기록 탭: 'buy' 산 것 / 'price' 시세
  // 발주 목록 (저장 전): 입고 적기에서 담은 것 [{id, date, itemId, kindId, prices, buys}] + 발주 때 챙길 야채에서 체크한 것 {date, items:[{id,name}]}
  // 한꺼번에 저장을 눌러야 기록되고, 저장 전엔 이 기기에만 남는다 (발주를 통째로 취소하면 비우면 끝)
  const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem(CART_KEY)) || [] } catch { return [] } })
  const [cartVeg, setCartVeg] = useState(() => { try { const v = JSON.parse(localStorage.getItem(CART_VEG_KEY)); return v?.date === todayStr() ? v.items : [] } catch { return [] } })
  const [remKey, setRemKey] = useState(0)
  useEffect(() => { localStorage.setItem(CART_KEY, JSON.stringify(cart)) }, [cart])
  useEffect(() => { localStorage.setItem(CART_VEG_KEY, JSON.stringify({ date: todayStr(), items: cartVeg })) }, [cartVeg])

  const monthOpts = (() => { const out = [], d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 23); for (let i = 0; i < 25; i++) { out.push(`${d.getFullYear()}-${pad(d.getMonth()+1)}`); d.setMonth(d.getMonth() + 1) } return out })()

  useEffect(() => {
    let off = false
    ;(async () => {
      setLoading(true)
      try {
        const win = monthsBack(month, 6)   // 그래프·달별 이득용 6달
        const [cfg, ...snaps] = await Promise.all([getDoc(CONFIG), ...win.map(m => getDoc(monthDoc(m)))])
        if (off) return
        const list = (cfg.exists() ? (cfg.data().items || []) : SEED).map(normItem)
        const data = win.map((m, i) => snaps[i].exists() ? snaps[i].data() : {})
        setItems(list)
        setBuys((data.at(-1).buys || []).map(normRec))
        const pb = {}; win.slice(0, -1).forEach((m, i) => { if (data[i].buys?.length) pb[m] = data[i].buys.map(normRec) })
        setPrevBuys(pb)
        setLogs(data.flatMap(d => (d.prices || []).map(normRec)))
        const first = list[0]
        setForm(f => f.itemId ? f : { ...f, itemId: first?.id || '', kindId: first?.kinds[0]?.id || '', date: month === thisMonth() ? todayStr() : `${month}-01` })
      } catch (e) { console.error(e) }
      if (!off) setLoading(false)
    })()
    return () => { off = true }
  }, [month])

  // ── 품목·분류·구매처 찾기 ──
  const itemOf = id => items.find(i => i.id === id)
  const kindOf = (item, kindId) => item?.kinds.find(k => k.id === kindId)
  function kindOfSrc(item, src) {
    if (!item) return null
    if (isHq(src)) return kindOf(item, src.slice(3))
    return item.kinds.find(k => k.offers.some(o => o.id === src)) || null
  }
  function baseOf(item, src) {
    const k = kindOfSrc(item, src)
    if (!k) return null
    return isHq(src) ? k.hq : k.offers.find(o => o.id === src)
  }
  // 그날의 시세: 그날까지 마지막 기록, 없으면 품목에 적어 둔 값
  function at(item, src, date) {
    let last = null
    for (const l of logs) if (l.itemId === item.id && l.src === src && l.date <= date && (!last || l.date >= last.date)) last = l
    const base = baseOf(item, src) || {}
    return last ? { ...base, price: last.price, qty: last.qty, since: last.date } : base
  }
  // 분류의 비교 기준 본사: 그 분류의 본사 가격, 없으면 같은 품목에서 본사 가격이 있는 첫 분류
  function hqSrcFor(item, kind, date) {
    if (!item || !kind) return null
    const has = k => unitOf(at(item, `hq:${k.id}`, date)) != null
    if (has(kind)) return `hq:${kind.id}`
    const other = item.kinds.find(has)
    return other ? `hq:${other.id}` : null
  }
  function srcName(item, src) {
    if (isHq(src)) { const k = kindOfSrc(item, src); return item.kinds.length > 1 ? `본사 ${kindLabel(k)}` : '본사' }
    const k = kindOfSrc(item, src), o = k?.offers.find(x => x.id === src)
    return o ? `${offerName(o)}${item.kinds.length > 1 ? ` ${kindLabel(k)}` : ''}` : '지운 구매처'
  }
  // 같은 본사 가격과 비교되는 구매처들 중 그날 가장 싼 곳
  function bestFor(item, hqSrc, date) {
    let best = null
    for (const k of item.kinds) {
      if (hqSrcFor(item, k, date) !== hqSrc) continue
      for (const o of k.offers) { const u = unitOf(at(item, o.id, date)); if (u != null && (!best || u < best.u)) best = { o, k, u } }
    }
    return best
  }
  // 구매 기록 하나: 본사로 샀다면 얼마, 이득(+)/손해(−), 본사로 샀으면 가장 싼 곳 대비 더 낸 돈
  function buyCalc(b) {
    const item = itemOf(b.itemId), qty = numOf(b.qty), amount = numOf(b.amount)
    const kind = kindOfSrc(item, b.src)
    const hqSrc = isHq(b.src) ? b.src : hqSrcFor(item, kind, b.date)
    const hqU = item && hqSrc ? unitOf(at(item, hqSrc, b.date)) : null
    const hqCost = hqU != null ? hqU * qty : null
    let missed = 0
    if (isHq(b.src) && item) { const best = bestFor(item, b.src, b.date); if (best && best.u * qty < amount) missed = amount - best.u * qty }
    return { item, qty, amount, hqCost, gain: hqCost != null ? hqCost - amount : null, missed }
  }

  async function saveItems(next) {
    setBusy(true)
    try { await setDoc(CONFIG, { items: next }); setItems(next); setBusy(false); return true }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false); return false
  }
  // 달 문서의 한 칸(buys 또는 prices)을 다시 읽고 고쳐 쓰기
  async function rewrite(ym, field, fn) {
    const snap = await getDoc(monthDoc(ym))
    const next = fn((snap.exists() ? (snap.data()[field] || []) : []))
    await setDoc(monthDoc(ym), { [field]: next }, { merge: true })
    return next.map(normRec)
  }

  // ── 시세 기록 ──
  // 같은 날·같은 구매처 기록은 하나만 (새 것으로 바꿈)
  async function writeLogs(date, entries) {
    const same = l => l.date === date && entries.some(e => e.itemId === l.itemId && e.src === normSrc(l.src))
    const add = entries.map(e => ({ id: newId(), date, itemId: e.itemId, src: e.src, price: e.price, qty: e.qty }))
    await rewrite(date.slice(0, 7), 'prices', cur => [...cur.filter(l => !same(l)), ...add])
    setLogs(ls => [...ls.filter(l => !same(l)), ...add])
  }
  async function removeLog(l) {
    if (!window.confirm(`${mdLabel(l.date)} 시세 기록을 지울까요?`)) return
    setBusy(true)
    try { await rewrite(l.date.slice(0, 7), 'prices', cur => cur.filter(x => x.id !== l.id)); setLogs(ls => ls.filter(x => x.id !== l.id)) }
    catch (e) { console.error(e); alert('지우지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  async function saveLogEdit(l) {
    const e = logEdit, price = numOf(e.price), qty = numOf(e.qty)
    if (!e.date || e.date > maxDateStr()) return alert(`입고일은 ${MAX_AHEAD}일 뒤까지만 적을 수 있어요`)
    if (!(price > 0) || !(qty > 0)) return alert('가격과 수량을 넣어 주세요')
    const rec = { id: l.id, date: e.date, itemId: l.itemId, src: l.src, price, qty }
    const clash = x => x.id !== l.id && x.date === e.date && x.itemId === l.itemId && normSrc(x.src) === l.src
    setBusy(true)
    try {
      if (e.date.slice(0, 7) !== l.date.slice(0, 7)) await rewrite(l.date.slice(0, 7), 'prices', cur => cur.filter(x => x.id !== l.id))
      await rewrite(e.date.slice(0, 7), 'prices', cur => [...cur.filter(x => x.id !== l.id && !clash(x)), rec])
      setLogs(ls => [...ls.filter(x => x.id !== l.id && !clash(x)), rec])
      setLogEdit(null)
    } catch (err) { console.error(err); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

  // ── 오늘 발주 칸 (그날 시세 + 산 개수를 한 번에) ──
  // 구매처마다 한 줄: 포장 하나 가격(직전 가격이 미리 들어감), 포장당 kg, 산 개수. 저장 한 번에 바뀐 시세와 산 것이 같이 남는다
  const fItem = itemOf(form.itemId), fKind = kindOf(fItem, form.kindId) || fItem?.kinds[0]
  const dayLogOf = (it, src, date) => logs.find(l => l.itemId === it.id && l.src === src && l.date === date)
  const fSources = fItem && fKind && form.date ? [{ src: `hq:${fKind.id}`, name: '본사' }, ...fKind.offers.map(o => ({ src: o.id, name: offerName(o) }))]
    .map(x => ({ ...x, cur: at(fItem, x.src, form.date), prev: at(fItem, x.src, dayBefore(form.date)), dayLog: dayLogOf(fItem, x.src, form.date), pack: baseOf(fItem, x.src)?.pack || '' })) : []
  function rv(x, k) {
    const v = form.vals?.[x.src]?.[k]
    if (v != null) return v
    if (k === 'price' || k === 'qty') { const n = numOf(x.cur?.[k]); return n ? String(n) : '' }
    if (k === 'amount') { const c = numOf(rv(x, 'count')), p = numOf(rv(x, 'price')); return c > 0 && p > 0 ? String(Math.round(c * p)) : '' }
    return ''
  }
  const setRV = (src, patch) => setForm(f => ({ ...f, vals: { ...f.vals, [src]: { ...f.vals?.[src], ...patch } } }))
  const rowUnit = x => { const p = numOf(rv(x, 'price')), q = numOf(rv(x, 'qty')); return p > 0 && q > 0 ? p / q : null }
  const hqRowUnit = (() => { if (!fItem || !fKind) return null; const h = hqSrcFor(fItem, fKind, form.date); const r = fSources.find(x => x.src === h); return r ? rowUnit(r) : h ? unitOf(at(fItem, h, form.date)) : null })()
  const patchForm = patch => setForm(f => ({ ...f, ...patch }))
  const resetForm = () => setForm(f => ({ ...f, vals: {} }))

  // 입고 적기 → 발주 목록에 담기 (아직 저장 안 함). 같은 날·같은 품목·분류를 다시 담으면 새 것으로 바꿈
  function addToCart() {
    if (!fItem || !fKind) return alert('품목을 골라 주세요')
    if (!form.date) return alert('날짜를 넣어 주세요')
    const prices = [], newBuys = []
    for (const x of fSources) {
      const price = numOf(rv(x, 'price')), qty = numOf(rv(x, 'qty')), count = numOf(rv(x, 'count'))
      const changed = price > 0 && qty > 0 && (price !== numOf(x.cur?.price) || qty !== numOf(x.cur?.qty))
      if (count > 0) {
        if (!(price > 0) || !(qty > 0)) return alert(`${x.name}의 가격과 ${x.pack || '포장'}당 ${fItem.unit}을 넣어 주세요`)
        const amount = numOf(rv(x, 'amount'))
        if (!(amount > 0)) return alert(`${x.name}에 낸 금액을 넣어 주세요`)
        newBuys.push({ id: newId(), date: form.date, itemId: fItem.id, src: x.src, packs: count, pack: x.pack, qty: Math.round(count * qty * 100) / 100, amount })
      }
      // 바뀐 시세, 그리고 그날 산 곳의 시세는 그날 기록으로 남김
      if (changed || (count > 0 && !x.dayLog)) prices.push({ itemId: fItem.id, src: x.src, price, qty })
    }
    if (!prices.length && !newBuys.length) return alert('바뀐 시세나 산 개수가 없어요. 가격을 고치거나 산 개수를 넣어 주세요.')
    if (form.date > maxDateStr()) return alert(`입고일은 ${MAX_AHEAD}일 뒤까지만 적을 수 있어요`)
    const entry = { id: newId(), date: form.date, itemId: fItem.id, kindId: fKind.id, prices, buys: newBuys }
    setCart(c => [...c.filter(e => !(e.date === entry.date && e.itemId === entry.itemId && e.kindId === entry.kindId)), entry])
    resetForm()
  }
  const removeFromCart = id => setCart(c => c.filter(e => e.id !== id))
  const toggleCartVeg = (item, on) => setCartVeg(v => on ? [...v.filter(x => x.id !== item.id), item] : v.filter(x => x.id !== item.id))
  function clearCart() {
    if (!window.confirm('발주 목록을 모두 비울까요? 저장하지 않은 내용은 사라져요.')) return
    setCart([]); setCartVeg([])
  }
  // 한꺼번에 저장: 날짜마다 시세 기록, 달마다 산 것, 그리고 챙길 야채 체크
  async function saveCart() {
    if (!cart.length && !cartVeg.length) return
    if (cart.some(e => e.date > maxDateStr())) return alert(`입고일은 ${MAX_AHEAD}일 뒤까지만 적을 수 있어요`)
    setBusy(true)
    try {
      const byDate = {}
      for (const e of cart) (byDate[e.date] ||= []).push(...e.prices)
      for (const [date, prices] of Object.entries(byDate)) if (prices.length) await writeLogs(date, prices)
      const byYm = {}
      for (const e of cart) if (e.buys.length) (byYm[e.date.slice(0, 7)] ||= []).push(...e.buys)
      const other = []
      for (const [ym, nb] of Object.entries(byYm)) {
        const next = await rewrite(ym, 'buys', cur => [...cur, ...nb])
        if (ym === month) setBuys(next); else other.push(mLabel(ym))
      }
      if (cartVeg.length) { await commitChecks(cartVeg.map(x => x.id)); setRemKey(k => k + 1) }
      setCart([]); setCartVeg([])
      if (other.length) alert(`${other.join(', ')} 기록으로 저장했어요`)
    } catch (e) { console.error(e); alert('저장하지 못했어요. 목록은 그대로 있으니 다시 눌러 주세요.') }
    setBusy(false)
  }
  // 날짜별 기록에서 구매 하나 고치기 (날짜·개수·양·금액)
  async function saveBuyEdit(b) {
    const e = buyEdit, qty = numOf(e.qty), amount = numOf(e.amount)
    if (!e.date) return alert('날짜를 넣어 주세요')
    if (e.date > maxDateStr()) return alert(`입고일은 ${MAX_AHEAD}일 뒤까지만 적을 수 있어요`)
    if (!(qty > 0) || !(amount > 0)) return alert('양과 금액을 넣어 주세요')
    const item = itemOf(e.itemId)
    if (!item || !kindOfSrc(item, e.src)) return alert('품목과 구매처를 골라 주세요')
    const nb = { ...b, date: e.date, itemId: e.itemId, src: e.src, qty, amount, ...(numOf(e.packs) > 0 ? { packs: numOf(e.packs) } : {}) }
    // 구매처를 바꾸면 그 구매처의 포장 이름으로
    if (e.src !== b.src) { const p = at(item, e.src, e.date)?.pack; if (p) nb.pack = p; else delete nb.pack }
    const ym = e.date.slice(0, 7)
    setBusy(true)
    try {
      if (ym !== month) await rewrite(month, 'buys', cur => cur.filter(x => x.id !== b.id))
      const next = await rewrite(ym, 'buys', cur => [...cur.filter(x => x.id !== b.id), nb])
      if (ym === month) setBuys(next); else setBuys(bs => bs.filter(x => x.id !== b.id))
      setBuyEdit(null)
    } catch (err) { console.error(err); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  async function removeBuy(id) {
    if (!window.confirm('이 구매 기록을 지울까요?')) return
    setBusy(true)
    try { setBuys(await rewrite(month, 'buys', cur => cur.filter(b => b.id !== id))) }
    catch (e) { console.error(e); alert('지우지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }

  // ── 이번 달 합계 ──
  const rows = buys.map(b => ({ b, ...buyCalc(b) }))
  const counted = rows.filter(r => r.hqCost != null)
  const sumHq = counted.reduce((a, r) => a + r.hqCost, 0)
  const sumPaid = counted.reduce((a, r) => a + r.amount, 0)
  const sumMissed = rows.reduce((a, r) => a + r.missed, 0)
  const noHq = rows.length - counted.length
  const history = Object.fromEntries(Object.entries(prevBuys).map(([m, bs]) => [m, bs.reduce((a, b) => a + (buyCalc(b).gain || 0), 0)]))

  // ── 날짜별 기록 (이 달) ──
  const monthLogs = logs.filter(l => l.date.slice(0, 7) === month)
  const journalDays = [...new Set([...rows.map(r => r.b.date), ...monthLogs.map(l => l.date)])].sort().reverse()

  // ── 분류별 지금 가격과 한 달 예상 이득 ──
  const asOf = month === thisMonth() ? todayStr() : `${month}-31`
  function kindView(item, kind) {
    const hqSrc = hqSrcFor(item, kind, asOf), hqU = hqSrc ? unitOf(at(item, hqSrc, asOf)) : null
    const offers = kind.offers.map(o => ({ o, cur: at(item, o.id, asOf) })).map(x => ({ ...x, u: unitOf(x.cur) }))
    const best = offers.filter(x => x.u != null).sort((a, z) => a.u - z.u)[0] || null
    const m = numOf(kind.monthly)
    const monthly = best && hqU != null && m > 0 && best.u < hqU ? (hqU - best.u) * m : 0
    return { hqSrc, hqU, borrowed: !!hqSrc && hqSrc !== `hq:${kind.id}`, offers, best, m, monthly }
  }
  const planTotal = items.reduce((a, it) => a + it.kinds.reduce((b, k) => b + kindView(it, k).monthly, 0), 0)
  // 바로 전 가격 (지금과 다른 마지막 기록)
  function prevOf(item, src) {
    const cur = at(item, src, asOf), u = unitOf(cur)
    const p = logs.filter(l => l.itemId === item.id && l.src === src && l.date < (cur.since || '0')).sort(byDateDesc).find(l => unitOf(l) !== u)
    if (p) return p
    const base = baseOf(item, src)
    return cur.since && base && unitOf(base) != null && unitOf(base) !== u ? base : null
  }
  // 시세 흐름 그래프 (모든 품목 한 장): 시세를 적었거나 산 적이 있는 구매처마다 선 하나, 품목마다 한 색, 본사는 점선.
  // 품목(·분류)을 고르면 그 선만 진하게, 나머지는 흐리게
  function allChart() {
    const boughtSrc = new Set([...buys, ...Object.values(prevBuys).flat()].map(b => `${b.itemId}|${b.src}`))
    const series = []
    items.forEach((it, ii) => {
      for (const k of it.kinds) {
        const own = [`hq:${k.id}`, ...k.offers.map(o => o.id)].filter(src => logs.some(l => l.itemId === it.id && l.src === src) || boughtSrc.has(`${it.id}|${src}`))
        if (!own.length) continue
        const hq = hqSrcFor(it, k, asOf)
        const srcs = [...new Set([...(hq ? [hq] : []), ...own])]
        for (const src of srcs) {
          if (series.some(x => x.key === `${it.id}|${src}`)) continue
          series.push({ key: `${it.id}|${src}`, itemId: it.id, kindId: kindOfSrc(it, src)?.id, src, it, color: ITEM_COLORS[ii % ITEM_COLORS.length],
            name: `${it.name} ${srcName(it, src)}` })
        }
      }
    })
    const dates = [...new Set(logs.filter(l => series.some(x => x.itemId === l.itemId && x.src === l.src)).map(l => l.date))].sort()
    if (!series.length || !dates.length) return null
    const end = month === thisMonth() && todayStr() > dates.at(-1) ? todayStr() : null
    const chartRows = (end ? [...dates, end] : dates).map(d => {
      const r = { label: mdLabel(d) }
      for (const x of series) { const u = unitOf(at(x.it, x.src, d)); if (u != null) r[x.key] = Math.round(u) }
      return r
    })
    return { rows: chartRows, series }
  }
  const chart = allChart()
  const cItem = itemOf(chartSel.itemId)
  const lit = x => !cItem || (x.itemId === cItem.id && (!chartSel.kindId || x.kindId === chartSel.kindId))
  const chartItems = chart ? items.filter(it => chart.series.some(x => x.itemId === it.id)) : []
  // 흐린 선은 툴팁에서 빼기
  const renderTip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null
    const shown = payload.filter(pl => { const x = chart.series.find(sr => sr.key === pl.dataKey); return x && lit(x) && pl.value != null })
    if (!shown.length) return null
    return (
      <div style={{ background: 'var(--color-background-card)', border: '1px solid var(--color-border)', borderRadius: 6, padding: '6px 10px', fontSize: 12, color: 'var(--color-text-primary)' }}>
        <div style={{ fontWeight: 700, marginBottom: 2 }}>{label}</div>
        {shown.map(pl => { const x = chart.series.find(sr => sr.key === pl.dataKey); return <div key={pl.dataKey} style={{ color: x.color }}>{x.name} {Math.round(pl.value).toLocaleString('ko-KR')}원/{x.it.unit}</div> })}
      </div>
    )
  }

  // 선 색 = 분류 (한 품목 안에서 분류마다 다른 색), 점선 = 본사
  const lineColor = x => ITEM_COLORS[Math.max(0, x.it.kinds.findIndex(k => k.id === x.kindId)) % ITEM_COLORS.length]
  // 분류마다 지금 가장 싼 구매처가 본사보다 몇 % 싼지 한 줄씩
  function saveLines(it) {
    const out = []
    for (const k of it.kinds) {
      const hq = hqSrcFor(it, k, asOf)
      const hu = hq ? unitOf(at(it, hq, asOf)) : null
      const offers = chart.series.filter(x => x.itemId === it.id && x.kindId === k.id && !isHq(x.src))
        .map(x => ({ x, u: unitOf(at(it, x.src, asOf)) })).filter(o => o.u != null).sort((a, b) => a.u - b.u)
      if (!hu || !offers.length) continue
      const best = offers[0], pct = Math.round((1 - best.u / hu) * 100)
      const who = offerName(k.offers.find(o => o.id === best.x.src) || {})
      const name = it.kinds.length > 1 ? `${kindLabel(k)}: ` : ''
      out.push({ k: k.id, good: pct > 0, text: pct > 0 ? `${name}${who} ${pct}% 싸요 (본사 ${Math.round(hu).toLocaleString('ko-KR')}원 → ${Math.round(best.u).toLocaleString('ko-KR')}원/${it.unit})`
        : pct < 0 ? `${name}본사가 ${-pct}% 더 싸요` : `${name}본사와 같아요` })
    }
    return out
  }

  // ── 품목 편집 ──
  const blankKind = () => ({ id: newId(), name: '', monthly: '', hq: { price: '', qty: '', pack: '', note: '' }, offers: [] })
  const blankOffer = () => ({ id: newId(), vendor: '', price: '', qty: '', pack: '', prep: '', note: '' })
  function openEdit(it) {
    if (!it) return setEdit({ id: newId(), name: '', unit: 'kg', kinds: [blankKind()], isNew: true })
    const today = todayStr()
    setEdit({ id: it.id, name: it.name, unit: it.unit, kinds: it.kinds.map(k => {
      const h = at(it, `hq:${k.id}`, today)
      return {
        ...k, hq: { ...k.hq, price: h.price ?? '', qty: h.qty ?? '' },
        offers: k.offers.map(o => { const c = at(it, o.id, today); return { ...o, price: c.price ?? '', qty: c.qty ?? '' } }),
      }
    }) })
  }
  const setK = (kid, patch) => setEdit(e => ({ ...e, kinds: e.kinds.map(k => k.id === kid ? { ...k, ...patch } : k) }))
  const setKHq = (kid, patch) => setEdit(e => ({ ...e, kinds: e.kinds.map(k => k.id === kid ? { ...k, hq: { ...k.hq, ...patch } } : k) }))
  const setO = (kid, oid, patch) => setEdit(e => ({ ...e, kinds: e.kinds.map(k => k.id === kid ? { ...k, offers: k.offers.map(o => o.id === oid ? { ...o, ...patch } : o) } : k) }))
  function moveOffer(fromKid, oid, toKid) {
    setEdit(e => {
      const o = e.kinds.find(k => k.id === fromKid).offers.find(x => x.id === oid)
      return { ...e, kinds: e.kinds.map(k => k.id === fromKid ? { ...k, offers: k.offers.filter(x => x.id !== oid) } : k.id === toKid ? { ...k, offers: [...k.offers, o] } : k) }
    })
  }
  async function saveEdit() {
    const e = edit
    if (!e.name.trim()) return alert('품목 이름을 넣어 주세요')
    if (e.kinds.length > 1 && e.kinds.some(k => !k.name.trim())) return alert('분류가 둘 이상이면 분류마다 이름을 넣어 주세요 (예: 깐 양파, 피양파)')
    const old = itemOf(e.id), today = todayStr()
    const clean = {
      id: e.id, name: e.name.trim(), unit: (e.unit || 'kg').trim(),
      kinds: e.kinds.map(k => ({
        id: k.id, name: k.name.trim(), monthly: k.monthly === '' ? '' : numOf(k.monthly),
        hq: { price: numOf(k.hq.price) || '', qty: numOf(k.hq.qty) || '', pack: (k.hq.pack || '').trim(), note: k.hq.note || '' },
        offers: k.offers.filter(o => o.vendor || numOf(o.price)).map(o => ({ id: o.id, vendor: o.vendor || '', price: numOf(o.price), qty: numOf(o.qty), pack: (o.pack || '').trim(), prep: o.prep || '', note: o.note || '' })),
      })),
    }
    // 바뀐 가격은 오늘 날짜 시세로도 남겨 그래프에 이어지게
    const changed = []
    for (const k of clean.kinds) for (const [src, v] of [[`hq:${k.id}`, k.hq], ...k.offers.map(o => [o.id, o])]) {
      if (!(numOf(v.price) > 0 && numOf(v.qty) > 0)) continue
      const c = old ? at(old, src, today) : null
      if (!c || numOf(c.price) !== numOf(v.price) || numOf(c.qty) !== numOf(v.qty)) changed.push({ itemId: clean.id, src, price: numOf(v.price), qty: numOf(v.qty) })
    }
    // 같은 포장 가격인데 포장당 kg만 다르게 적힌 예전 기록: 잘못 적은 걸 고친 거면 예전 시세·산 것도 같이 고친다
    const fixes = [], allBuys = [...buys, ...Object.values(prevBuys).flat()]
    for (const k of clean.kinds) for (const [src, v] of [[`hq:${k.id}`, k.hq], ...k.offers.map(o => [o.id, o])]) {
      const price = numOf(v.price), qty = numOf(v.qty)
      if (!(price > 0 && qty > 0)) continue
      const oldLogs = logs.filter(l => l.itemId === clean.id && normSrc(l.src) === src && numOf(l.price) === price && numOf(l.qty) > 0 && numOf(l.qty) !== qty)
      if (!oldLogs.length) continue
      const oldQtys = new Set(oldLogs.map(l => numOf(l.qty)))
      const oldBuys = allBuys.filter(b => b.itemId === clean.id && normSrc(b.src) === src && numOf(b.packs) > 0 && [...oldQtys].some(q => Math.abs(numOf(b.qty) - numOf(b.packs) * q) < 0.001))
      fixes.push({ src, qty, oldQty: [...oldQtys].map(fmtQty).join('·'), oldLogs, oldBuys })
    }
    const doFix = fixes.length > 0 && window.confirm(fixes.map(f => `${srcName(clean, f.src)}: 포장당 ${f.oldQty}${clean.unit} → ${fmtQty(f.qty)}${clean.unit}`).join('\n')
      + `\n\n잘못 적은 걸 고친 건가요?\n확인: 예전 기록(시세 ${fixes.reduce((a, f) => a + f.oldLogs.length, 0)}건, 산 것 ${fixes.reduce((a, f) => a + f.oldBuys.length, 0)}건)도 새 값으로 고쳐요.\n취소: 예전 기록은 그대로 두고 오늘부터 바뀐 걸로 남겨요.`)
    const next = old ? items.map(i => i.id === e.id ? clean : i) : [...items, clean]
    if (!await saveItems(next)) return
    const logChanges = changed
    if (logChanges.length) { try { await writeLogs(today, logChanges) } catch (err) { console.error(err) } }
    if (doFix) {
      setBusy(true)
      try {
        const logFix = new Map(), buyFix = new Map()
        for (const f of fixes) {
          for (const l of f.oldLogs) logFix.set(l.id, f.qty)
          for (const b of f.oldBuys) buyFix.set(b.id, numOf(b.packs) * f.qty)
        }
        const months = new Set([...fixes.flatMap(f => [...f.oldLogs.map(l => l.date), ...f.oldBuys.map(b => b.date)]).map(d => d.slice(0, 7))])
        for (const ym of months) {
          await rewrite(ym, 'prices', cur => cur.map(l => logFix.has(l.id) ? { ...l, qty: logFix.get(l.id) } : l))
          const nb = await rewrite(ym, 'buys', cur => cur.map(b => buyFix.has(b.id) ? { ...b, qty: buyFix.get(b.id) } : b))
          if (ym === month) setBuys(nb); else setPrevBuys(pb => pb[ym] ? { ...pb, [ym]: nb } : pb)
        }
        setLogs(ls => ls.map(l => logFix.has(l.id) ? { ...l, qty: logFix.get(l.id) } : l))
      } catch (err) { console.error(err); alert('예전 기록을 고치지 못했어요. 다시 시도해 주세요.') }
      setBusy(false)
    }
    setEdit(null)
  }
  async function removeItem(it) {
    if (!window.confirm(`${it.name} 품목을 지울까요? 이미 적은 기록은 남지만 계산에서 빠져요.`)) return
    await saveItems(items.filter(i => i.id !== it.id))
  }
  async function moveItem(it, dir) {
    const i = items.findIndex(x => x.id === it.id), j = i + dir
    if (j < 0 || j >= items.length) return
    const next = [...items]; [next[i], next[j]] = [next[j], next[i]]
    await saveItems(next)
  }

  const unitWon = (u, unit) => u == null ? '—' : `${Math.round(u).toLocaleString('ko-KR')}원/${unit}`
  // 품목의 모든 구매처 (분류별 본사 + 직접 사는 곳)
  const srcOpts = it => (it?.kinds || []).flatMap(k => [{ value: `hq:${k.id}`, label: srcName(it, `hq:${k.id}`) }, ...k.offers.map(o => ({ value: o.id, label: srcName(it, o.id) }))])
  // 본사 대비에서 빠진 이유
  function noHqReason(r) {
    if (!r.item) return '품목이 지워졌어요'
    if (!kindOfSrc(r.item, r.b.src)) return '구매처가 지워졌어요'
    const later = logs.some(l => l.itemId === r.item.id && isHq(l.src) && l.date > r.b.date)
    return later ? `${dayLabel(r.b.date)}까지 적힌 본사 가격이 없어요 (그 뒤에 적은 가격만 있어요)` : '이 품목에 본사 가격이 없어요'
  }
  const editBuy = b => setBuyEdit({ id: b.id, date: b.date, itemId: b.itemId, src: b.src, packs: b.packs != null ? String(b.packs) : '', qty: String(b.qty), amount: String(b.amount),
    perQty: numOf(b.packs) > 0 ? numOf(b.qty) / numOf(b.packs) : 0, perAmt: numOf(b.packs) > 0 ? numOf(b.amount) / numOf(b.packs) : 0 })
  // 개수를 바꾸면 양·금액도 1포장 값 × 개수로 따라감. 양·금액을 직접 고치면 그 값이 새 1포장 기준
  const editPacks = v => setBuyEdit(x => { const n = numOf(v); return { ...x, packs: v, ...(n > 0 && x.perQty > 0 ? { qty: String(Math.round(x.perQty * n * 100) / 100) } : {}), ...(n > 0 && x.perAmt > 0 ? { amount: String(Math.round(x.perAmt * n)) } : {}) } })
  const editQty = v => setBuyEdit(x => ({ ...x, qty: v, ...(numOf(x.packs) > 0 && numOf(v) > 0 ? { perQty: numOf(v) / numOf(x.packs) } : {}) }))
  const editAmount = v => setBuyEdit(x => ({ ...x, amount: v, ...(numOf(x.packs) > 0 && numOf(v) > 0 ? { perAmt: numOf(v) / numOf(x.packs) } : {}) }))
  const kindOpts = it => (it?.kinds || []).map(k => ({ value: k.id, label: kindLabel(k) }))
  const itemName = it => it?.name || '지운 품목'
  // 포장 표시: '박스(9kg)' / 포장 이름이 없으면 '9kg'
  const packLabel = (p, unit) => { const q = numOf(p?.qty); return p?.pack ? `${p.pack}${q ? `(${fmtQty(q)}${unit})` : ''}` : q ? `${fmtQty(q)}${unit}` : '' }

  return (
    <AstryxPage>
    <VStack gap={4}>
      <PageHeader title="야채 가격 비교" sub="본사 발주 가격을 기준으로 직접 사는 곳과 비교해요"
        right={<MonthNav value={month} options={monthOpts} onChange={setMonth} label={mLabel}/>}/>

      {loading ? <Text color="secondary">불러오는 중...</Text> : <>

      <LedgerCard title={`${mLabel(month)} 본사 대비`}>
        {rows.length === 0 ? <Text color="secondary">이 달 구매 기록이 없어요. 아래 '입고 적기'에 산 개수를 적으면 본사로 샀을 때와 비교해 드려요.</Text> : (
          <SavingBars hq={sumHq} paid={sumPaid} missed={sumMissed} noHq={noHq}/>
        )}
        {noHq > 0 && (
          <Card variant="muted">
            <VStack gap={2}>
              <Text weight="bold">본사 대비에서 빠진 기록 {noHq}건</Text>
              <Text type="supporting" color="secondary">본사 가격과 비교할 수 없어서 위 합계에 들어가지 않았어요. 구매처를 바꾸거나, 품목별 가격에서 본사 가격을 적으면 들어가요.</Text>
              <List hasDividers edge="flush">
                {rows.filter(r => r.hqCost == null).map(r => (
                  <ListItem key={r.b.id}
                    label={<Text weight="semibold" hasTabularNumbers>{dayLabel(r.b.date)} · {itemName(r.item)} <Text color="secondary">{r.item ? srcName(r.item, r.b.src) : ''}</Text> · {won(r.amount)}</Text>}
                    description={<Text type="supporting" color="secondary">{noHqReason(r)}</Text>}
                    endContent={<Button size="sm" variant="ghost" label="수정" isDisabled={busy} onClick={() => { setJTab('buy'); editBuy(r.b); setTimeout(() => document.getElementById(`buy-${r.b.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50) }}/>}/>
                ))}
              </List>
            </VStack>
          </Card>
        )}
        {planTotal > 0 && <Text type="supporting" color="secondary">한 달 사용량을 적은 분류를 모두 가장 싼 곳에서 사면 한 달에 약 {won(planTotal)} (1년 약 {won(planTotal * 12)}) 아낄 수 있어요.</Text>}
        {Object.keys(history).length > 0 && (
          <HStack gap={2} wrap="wrap">
            {Object.entries(history).sort().map(([m, g]) => <Badge key={m} variant={g >= 0 ? 'success' : 'error'} label={`${+m.slice(5)}월 ${signWon(g)}`}/>)}
          </HStack>
        )}
      </LedgerCard>

      <OrderReminder key={remKey} pending={cartVeg} onPending={toggleCartVeg}/>

      <LedgerCard title="입고 적기 (입고일 기준)">
        {items.length === 0 ? <Text color="secondary">먼저 아래 '품목별 가격'에서 품목을 추가해 주세요.</Text> : (
          <Card variant="muted">
            <VStack gap={3}>
              <HStack gap={2} wrap="wrap" vAlign="end">
                <DateInput label="입고일" value={form.date} onChange={v => patchForm({ date: v || '', vals: {} })}/>
                <Selector label="품목" value={form.itemId} onChange={v => patchForm({ itemId: v, kindId: itemOf(v)?.kinds[0]?.id || '', vals: {} })} options={items.map(i => ({ value: i.id, label: i.name }))}/>
                {fItem?.kinds.length > 1 && <Selector label="분류" value={fKind?.id || ''} onChange={v => patchForm({ kindId: v, vals: {} })} options={kindOpts(fItem)}/>}
              </HStack>
              <Text type="supporting" color="secondary">날짜는 주문한 날이 아니라 물건이 들어온 입고일로 적어요. 가격은 직전 시세가 미리 들어가 있어요. 바뀐 것만 고치고, 산 곳에 개수를 넣은 뒤 '발주 목록에 담기'를 누르세요. 아래 발주 목록에서 '한꺼번에 저장'을 눌러야 시세와 산 것이 기록돼요.</Text>
              {fSources.map((x, xi) => {
                const u = rowUnit(x), prevU = unitOf(x.prev), count = numOf(rv(x, 'count'))
                const unitName = x.pack || '포장'
                return (
                  <VStack key={x.src} gap={1}>
                    {xi > 0 && <Divider/>}
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="bold">{x.name}</Text>
                      {packLabel(x.cur, fItem.unit) && <Text type="supporting" color="secondary">{packLabel(x.cur, fItem.unit)}</Text>}
                      {x.dayLog && <Badge variant="neutral" label="이 날 시세 적음"/>}
                    </HStack>
                    <HStack gap={2} wrap="wrap" vAlign="end">
                      <TextInput label={`${unitName} 가격`} inputMode="numeric" width={130} placeholder={isHq(x.src) ? '본사에 없으면 비워 두기' : ''} value={moneyShow(moneyIn(rv(x, 'price')))} onChange={v => setRV(x.src, { price: moneyIn(v) })} onEnter={addToCart}/>
                      <TextInput label={`${unitName}당 ${fItem.unit}`} inputMode="decimal" width={90} value={rv(x, 'qty')} onChange={v => setRV(x.src, { qty: qtyIn(v) })}/>
                      <TextInput label="산 개수" inputMode="decimal" width={80} value={rv(x, 'count')} onChange={v => setRV(x.src, { count: qtyIn(v) })} onEnter={addToCart}/>
                      {count > 0 && <TextInput label="낸 금액" inputMode="numeric" width={120} value={moneyShow(moneyIn(rv(x, 'amount')))} onChange={v => setRV(x.src, { amount: moneyIn(v) })} onEnter={addToCart}/>}
                    </HStack>
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      {numOf(x.prev?.price) > 0 ? `직전 ${won(x.prev.price)} / ${packLabel(x.prev, fItem.unit)}${x.prev.since ? ` (${mdLabel(x.prev.since)})` : ''}` : '직전 시세 없음'}
                      {u != null && <> · <Text type="supporting" weight="semibold" color={hqRowUnit != null && !isHq(x.src) && u < hqRowUnit ? 'accent' : 'primary'}>{unitWon(u, fItem.unit)}{hqRowUnit != null && !isHq(x.src) ? ` (본사보다 ${Math.round(Math.abs(1 - u / hqRowUnit) * 100)}% ${u < hqRowUnit ? '쌈' : '비쌈'})` : ''}</Text></>}
                      {u != null && prevU != null && Math.round(u) !== Math.round(prevU) ? ` · 직전보다 ${u > prevU ? '+' : '−'}${Math.round(Math.abs(u - prevU)).toLocaleString('ko-KR')}원/${fItem.unit}` : ''}
                      {count > 0 && numOf(rv(x, 'qty')) > 0 ? ` · 산 양 ${fmtQty(count * numOf(rv(x, 'qty')))}${fItem.unit}` : ''}
                    </Text>
                  </VStack>
                )
              })}
              <HStack gap={2}>
                <Button variant="primary" label="발주 목록에 담기" onClick={addToCart}/>
                <Button variant="ghost" label="다시 쓰기" onClick={resetForm}/>
              </HStack>
            </VStack>
          </Card>
        )}
      </LedgerCard>

      {(cart.length > 0 || cartVeg.length > 0) && (
        <LedgerCard title="발주 목록 (아직 저장 안 됨)" right={<Badge variant="warning" label={`${cart.length + cartVeg.length}개`}/>}>
          <Text type="supporting" color="secondary">'한꺼번에 저장'을 눌러야 기록돼요. 발주를 통째로 취소하면 '전부 비우기'만 누르면 돼요. 저장하기 전에는 이 기기에만 남아요.</Text>
          <VStack gap={2}>
            {[...cart].sort((a, b) => a.date.localeCompare(b.date)).map(e => {
              const it = itemOf(e.itemId), k = kindOf(it, e.kindId)
              const title = it ? `${it.name}${it.kinds.length > 1 && k ? ` ${kindLabel(k)}` : ''}` : '지운 품목'
              const sum = e.buys.reduce((t, b) => t + b.amount, 0)
              return (
                <Card key={e.id} variant="muted">
                  <HStack gap={2} hAlign="between" vAlign="start">
                    <VStack gap={1}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text weight="bold">{title}</Text>
                        <Badge variant="neutral" label={`${mdLabel(e.date)} 입고`}/>
                      </HStack>
                      {e.buys.map(b => (
                        <Text key={b.id} type="supporting" hasTabularNumbers>{it ? srcName(it, b.src) : ''} · {fmtQty(b.packs)}{b.pack || '개'} ({fmtQty(b.qty)}{it?.unit || ''}) · {won(b.amount)}</Text>
                      ))}
                      {e.prices.filter(pr => !e.buys.some(b => b.src === pr.src)).map(pr => (
                        <Text key={pr.src} type="supporting" color="secondary" hasTabularNumbers>시세만 · {it ? srcName(it, pr.src) : ''} {won(pr.price)} / {fmtQty(pr.qty)}{it?.unit || ''}</Text>
                      ))}
                    </VStack>
                    <VStack gap={1} hAlign="end">
                      {sum > 0 && <Text weight="semibold" hasTabularNumbers>{won(sum)}</Text>}
                      <Button size="sm" variant="ghost" label="빼기" onClick={() => removeFromCart(e.id)}/>
                    </VStack>
                  </HStack>
                </Card>
              )
            })}
            {cartVeg.length > 0 && (
              <Card variant="muted">
                <VStack gap={1}>
                  <Text weight="bold">따로 살 야채</Text>
                  <HStack gap={2} wrap="wrap">
                    {cartVeg.map(v => <Button key={v.id} size="sm" variant="ghost" label={`${v.name} 빼기`} onClick={() => toggleCartVeg(v, false)}/>)}
                  </HStack>
                </VStack>
              </Card>
            )}
          </VStack>
          {cart.some(e => e.buys.length) && <Text weight="bold" hasTabularNumbers>산 것 합계 {won(cart.reduce((t, e) => t + e.buys.reduce((u, b) => u + b.amount, 0), 0))}</Text>}
          <HStack gap={2}>
            <Button variant="primary" label="한꺼번에 저장" isDisabled={busy} onClick={saveCart}/>
            <Button variant="ghost" label="전부 비우기" isDisabled={busy} onClick={clearCart}/>
          </HStack>
        </LedgerCard>
      )}

      {items.length > 0 && (
        <LedgerCard title="시세 흐름">
          {!chart ? <Text color="secondary">아직 적은 시세가 없어요. '입고 적기'로 적으면 여기에 품목마다 선으로 그려져요.</Text> : (
            <VStack gap={2}>
              <HStack gap={1} wrap="wrap">
                <Button size="sm" variant={!cItem ? 'primary' : 'secondary'} label="전체" onClick={() => setChartSel({ itemId: '', kindId: '' })}/>
                {chartItems.map(it => <Button key={it.id} size="sm" variant={cItem?.id === it.id ? 'primary' : 'secondary'} label={it.name} onClick={() => setChartSel({ itemId: it.id, kindId: '' })}/>)}
              </HStack>
              {cItem && cItem.kinds.length > 1 && (
                <HStack gap={1} wrap="wrap">
                  <Button size="sm" variant={!chartSel.kindId ? 'primary' : 'ghost'} label={`${cItem.name} 전체`} onClick={() => setChartSel(c => ({ ...c, kindId: '' }))}/>
                  {cItem.kinds.filter(k => chart.series.some(x => x.kindId === k.id)).map(k => <Button key={k.id} size="sm" variant={chartSel.kindId === k.id ? 'primary' : 'ghost'} label={kindLabel(k)} onClick={() => setChartSel(c => ({ ...c, kindId: k.id }))}/>)}
                </HStack>
              )}
              {!cItem ? (
                <>
                  <Text type="supporting" color="secondary">품목마다 따로 그렸어요 · 1단위(kg·개)당 가격, 최근 6달 · 점선 = 본사, 실선 = 다른 구매처 · 색 = 분류 · 품목을 누르면 크게 보여요</Text>
                  <Grid columns={{ minWidth: 280, max: 3, repeat: 'fit' }} gap={3}>
                    {chartItems.map(it => {
                      const ser = chart.series.filter(x => x.itemId === it.id)
                      return (
                        <Card key={it.id} variant="muted" padding={3}><VStack gap={1}>
                          <HStack hAlign="between" vAlign="center" gap={1}>
                            <Text weight="bold">{it.name}</Text>
                            <Button size="sm" variant="ghost" label="크게 보기" onClick={() => setChartSel({ itemId: it.id, kindId: '' })}/>
                          </HStack>
                          <ResponsiveContainer width="100%" height={130}>
                            <LineChart data={chart.rows} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-secondary)' }} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} minTickGap={24}/>
                              <YAxis tick={{ fontSize: 10, fill: 'var(--color-text-secondary)' }} tickFormatter={n => n.toLocaleString('ko-KR')} width={44} tickLine={false} axisLine={false} domain={['auto', 'auto']}/>
                              <Tooltip content={renderTip}/>
                              {ser.map(x => <Line key={x.key} type="stepAfter" dataKey={x.key} name={x.name} stroke={lineColor(x)} strokeDasharray={isHq(x.src) ? '5 4' : undefined}
                                strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={false}/>)}
                            </LineChart>
                          </ResponsiveContainer>
                          {saveLines(it).map(t => <Text key={t.k} type="supporting" color={t.good ? 'primary' : 'secondary'} weight={t.good ? 'bold' : 'normal'}>{t.text}</Text>)}
                        </VStack></Card>
                      )
                    })}
                  </Grid>
                </>
              ) : (
                <>
                  <Text type="supporting" color="secondary">1단위(kg·개)당 가격 · 최근 6달 · 점선 = 본사, 실선 = 다른 구매처 · 색 = 분류</Text>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={chart.rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="var(--color-border)" vertical={false}/>
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} tickLine={false} axisLine={{ stroke: 'var(--color-border)' }} minTickGap={12}/>
                      <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} tickFormatter={n => n.toLocaleString('ko-KR')} width={56} tickLine={false} axisLine={false} domain={['auto', 'auto']}/>
                      <Tooltip content={renderTip}/>
                      <Legend wrapperStyle={{ fontSize: 12 }}/>
                      {chart.series.filter(lit).map(x => <Line key={x.key} type="stepAfter" dataKey={x.key} name={x.name} stroke={lineColor(x)}
                        strokeDasharray={isHq(x.src) ? '6 4' : undefined} strokeWidth={3} dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false}/>)}
                    </LineChart>
                  </ResponsiveContainer>
                  {saveLines(cItem).filter(t => !chartSel.kindId || t.k === chartSel.kindId).map(t => <Text key={t.k} color={t.good ? 'primary' : 'secondary'} weight={t.good ? 'bold' : 'normal'}>{t.text}</Text>)}
                </>
              )}
            </VStack>
          )}
        </LedgerCard>
      )}

      <LedgerCard title={`${mLabel(month)} 입고일별 기록`} right={
        <SegmentedControl label="기록 종류" size="sm" value={jTab} onChange={v => v && setJTab(v)}>
          <SegmentedControlItem value="buy" label={`산 것 ${rows.length}`}/>
          <SegmentedControlItem value="price" label={`시세 ${monthLogs.length}`}/>
        </SegmentedControl>}>
        {(() => { const days = journalDays.filter(d => jTab === 'buy' ? rows.some(r => r.b.date === d) : monthLogs.some(l => l.date === d)); return days.length === 0 })()
          ? <Text color="secondary">{jTab === 'buy' ? '이 달에 산 것을 적지 않았어요.' : '이 달에 적은 시세가 없어요.'}</Text>
          : journalDays.filter(d => jTab === 'buy' ? rows.some(r => r.b.date === d) : monthLogs.some(l => l.date === d)).map((d, di) => {
          const dayBuys = jTab === 'buy' ? rows.filter(r => r.b.date === d) : []
          const dayLogs = jTab === 'price' ? monthLogs.filter(l => l.date === d) : []
          const dayGain = dayBuys.reduce((a, r) => a + (r.gain || 0), 0)
          return (
            <Card key={d} variant={di % 2 === 0 ? 'muted' : 'transparent'} padding={3}><VStack gap={2}>
              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <Text type="large" weight="bold" hasTabularNumbers>{dayLabel(d)}</Text>
                {dayBuys.some(r => !isHq(r.b.src)) && <Badge variant={dayGain >= 0 ? 'success' : 'error'} label={`이 날 본사 대비 ${signWon(dayGain)}`}/>}
              </HStack>
              {dayBuys.length > 0 && (
                <List hasDividers edge="flush">
                  {dayBuys.map(r => buyEdit?.id === r.b.id ? (
                    <ListItem key={r.b.id} label={<VStack gap={2}>
                      <span id={`buy-${r.b.id}`}/>
                      <Text weight="semibold">산 것 고치기</Text>
                      <HStack gap={2} wrap="wrap" vAlign="end">
                        <Selector label="품목" value={buyEdit.itemId || ''} onChange={v => v && setBuyEdit(x => ({ ...x, itemId: v, src: srcOpts(itemOf(v))[0]?.value || '' }))} options={items.map(i => ({ value: i.id, label: i.name }))}/>
                        <Selector label="구매처" value={buyEdit.src || ''} onChange={v => v && setBuyEdit(x => ({ ...x, src: v }))} options={srcOpts(itemOf(buyEdit.itemId))}/>
                      </HStack>
                      <HStack gap={2} wrap="wrap" vAlign="end">
                        <DateInput label="입고일" value={buyEdit.date} onChange={v => setBuyEdit(x => ({ ...x, date: v || '' }))}/>
                        {r.b.packs != null && <TextInput label={`${r.b.pack || '포장'} 개수`} inputMode="decimal" width={90} value={buyEdit.packs} onChange={v => editPacks(qtyIn(v))}/>}
                        <TextInput label={`산 양 (${r.item?.unit || ''})`} inputMode="decimal" width={100} value={buyEdit.qty} onChange={v => editQty(qtyIn(v))}/>
                        <TextInput label="낸 금액" inputMode="numeric" width={120} value={moneyShow(buyEdit.amount)} onChange={v => editAmount(moneyIn(v))}/>
                        <Button size="sm" variant="primary" label="저장" isDisabled={busy} onClick={() => saveBuyEdit(r.b)}/>
                        <Button size="sm" variant="ghost" label="취소" onClick={() => setBuyEdit(null)}/>
                      </HStack>
                    </VStack>}/>
                  ) : (
                    <ListItem key={r.b.id}
                      label={<Text weight="semibold">산 것 · {itemName(r.item)} {r.b.packs ? `${fmtQty(r.b.packs)}${r.b.pack || '개'} (${fmtQty(r.qty)}${r.item?.unit || ''})` : `${fmtQty(r.qty)}${r.item?.unit || ''}`} <Text color="secondary">{r.item ? srcName(r.item, r.b.src) : ''}</Text></Text>}
                      description={<Text type="supporting" color="secondary" hasTabularNumbers>{won(r.amount)}{r.hqCost != null && !isHq(r.b.src) ? ` · 본사였다면 ${won(r.hqCost)}` : ''}{r.missed > 0 ? ` · 가장 싼 곳이었다면 ${won(r.amount - r.missed)}` : ''}</Text>}
                      endContent={<HStack gap={1} vAlign="center" wrap="wrap">
                        {!isHq(r.b.src) && r.gain != null && <Badge variant={r.gain >= 0 ? 'success' : 'error'} label={signWon(r.gain)}/>}
                        {r.missed > 0 && <Badge variant="warning" label={`${won(r.missed)} 더 냄`}/>}
                        <Button size="sm" variant="ghost" label="수정" isDisabled={busy} onClick={() => editBuy(r.b)}/>
                        <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeBuy(r.b.id)}/>
                      </HStack>}/>
                  ))}
                </List>
              )}
              {dayLogs.length > 0 && (
                <List hasDividers edge="flush">
                  {dayLogs.map(l => {
                    const it = itemOf(l.itemId)
                    if (logEdit?.id === l.id) return (
                      <ListItem key={l.id} label={<VStack gap={2}>
                        <Text weight="semibold">시세 · {itemName(it)} {it ? srcName(it, l.src) : ''}</Text>
                        <HStack gap={2} wrap="wrap" vAlign="end">
                          <DateInput label="입고일" value={logEdit.date} onChange={v => setLogEdit(x => ({ ...x, date: v || '' }))}/>
                          <TextInput label="가격" inputMode="numeric" width={130} value={moneyShow(logEdit.price)} onChange={v => setLogEdit(x => ({ ...x, price: moneyIn(v) }))}/>
                          <TextInput label={`수량 (${it?.unit || ''})`} inputMode="decimal" width={90} value={logEdit.qty} onChange={v => setLogEdit(x => ({ ...x, qty: qtyIn(v) }))}/>
                          <Button size="sm" variant="primary" label="저장" isDisabled={busy} onClick={() => saveLogEdit(l)}/>
                          <Button size="sm" variant="ghost" label="취소" onClick={() => setLogEdit(null)}/>
                        </HStack>
                      </VStack>}/>
                    )
                    return (
                      <ListItem key={l.id}
                        label={<Text>시세 · {itemName(it)} <Text color="secondary">{it ? srcName(it, l.src) : ''}</Text></Text>}
                        description={<Text type="supporting" color="secondary" hasTabularNumbers>{won(l.price)} / {fmtQty(numOf(l.qty))}{it?.unit || ''} = {unitWon(unitOf(l), it?.unit || '')}</Text>}
                        endContent={<HStack gap={1}>
                          <Button size="sm" variant="ghost" label="수정" isDisabled={busy} onClick={() => setLogEdit({ id: l.id, date: l.date, price: String(l.price), qty: String(l.qty) })}/>
                          <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeLog(l)}/>
                        </HStack>}/>
                    )
                  })}
                </List>
              )}
            </VStack></Card>
          )
        })}
      </LedgerCard>

      <LedgerCard title={`품목별 가격 (${items.length}개)`} right={<Button size="sm" variant="primary" label="+ 품목" onClick={() => openEdit(null)}/>}>
        {items.length === 0 && <EmptyState title="품목이 없어요" description="+ 품목으로 본사 가격과 직접 사는 곳 가격을 적어 주세요." isCompact/>}
        {items.length > 0 && <Text type="supporting" color="secondary">'펼치기'를 누르면 구매처별 지금 가격과 본사 대비가 펼쳐져요. 이름·분류·구매처는 수정에서 바꿔요.</Text>}
        {items.map((it, idx) => {
          const views = it.kinds.map(k => ({ k, v: kindView(it, k) }))
          const bestPct = Math.max(...views.map(({ v }) => v.best && v.hqU != null && v.best.u < v.hqU ? Math.round((1 - v.best.u / v.hqU) * 100) : 0))
          return (
            <VStack key={it.id} gap={2}>
              {idx > 0 && <Divider/>}
              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text weight="bold">{it.name}</Text>
                  {it.kinds.length > 1 && <Text type="supporting" color="secondary">{it.kinds.map(kindLabel).join(' · ')}</Text>}
                  {bestPct > 0 && <Badge variant="success" label={`본사보다 최대 ${bestPct}% 쌈`}/>}
                </HStack>
                <Button size="sm" variant={openItems[it.id] ? 'secondary' : 'ghost'} label={openItems[it.id] ? '접기' : '펼치기'} onClick={() => setOpenItems(o => ({ ...o, [it.id]: !o[it.id] }))}/>
              </HStack>
              {openItems[it.id] && <Card variant="muted">
                <VStack gap={3}>
                  <HStack gap={1} wrap="wrap">
                    <Button size="sm" label="수정" onClick={() => openEdit(it)}/>
                    <Button size="sm" variant="ghost" label="위로" isDisabled={busy || idx === 0} onClick={() => moveItem(it, -1)}/>
                    <Button size="sm" variant="ghost" label="아래로" isDisabled={busy || idx === items.length - 1} onClick={() => moveItem(it, 1)}/>
                    <Button size="sm" variant="ghost" label="그래프 보기" onClick={() => { setChartSel({ itemId: it.id, kindId: it.kinds[0]?.id || '' }); pageScrollTo({ top: 0, behavior: 'smooth' }) }}/>
                    <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => removeItem(it)}/>
                  </HStack>
                  {views.map(({ k, v }, ki) => {
                    const hqRow = v.hqSrc ? { id: v.hqSrc, name: v.borrowed ? srcName(it, v.hqSrc) : '본사', note: v.borrowed ? '비교 기준' : (k.hq?.note || ''), cur: at(it, v.hqSrc, asOf), u: v.hqU, prep: '', prev: v.borrowed ? null : prevOf(it, v.hqSrc) } : null
                    const data = [...(hqRow ? [hqRow] : []), ...v.offers.map(x => ({ id: x.o.id, name: offerName(x.o), note: '', cur: x.cur, u: x.u, prep: [x.o.prep, x.o.note].filter(Boolean).join(' · '), prev: prevOf(it, x.o.id) }))]
                    return (
                      <VStack key={k.id} gap={2}>
                        {ki > 0 && <Divider/>}
                        {(it.kinds.length > 1 || k.name) && (
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Text weight="bold">{kindLabel(k)}</Text>
                            {v.best && v.hqU != null && v.best.u < v.hqU && <Badge variant="success" label={`가장 싼 곳 ${Math.round((1 - v.best.u / v.hqU) * 100)}% 쌈`}/>}
                            {v.best && v.hqU != null && v.best.u >= v.hqU && <Badge variant="neutral" label="본사가 가장 쌈"/>}
                            {v.hqU == null && <Badge variant="warning" label="비교할 본사 가격 없음"/>}
                          </HStack>
                        )}
                        {data.length === 0 ? <Text type="supporting" color="secondary">수정에서 가격을 적어 주세요.</Text> : (
                          <VStack gap={0} isScrollable>
                            <Table data={data} idKey="id" density="compact" columns={[
                              { key: 'name', header: '구매처', renderCell: r => <VStack gap={0}><Text weight={isHq(r.id) ? 'bold' : 'semibold'}>{r.name}</Text>{r.note && <Text type="supporting" color="secondary">{r.note}</Text>}</VStack> },
                              { key: 'price', header: '지금 가격', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{numOf(r.cur?.price) ? `${won(r.cur.price)} / ${packLabel(r.cur, it.unit)}` : '—'}</Text>{r.prev && <Text type="supporting" color="secondary" hasTabularNumbers>전에 {won(r.prev.price)} / {packLabel({ ...r.cur, ...r.prev, pack: r.cur?.pack }, it.unit)}</Text>}</VStack> },
                              { key: 'u', header: `1${it.unit}당`, renderCell: r => { const top = v.best && v.best.o.id === r.id; return <Text weight={top ? 'bold' : 'normal'} color={top ? 'accent' : 'primary'} hasTabularNumbers>{unitWon(r.u, it.unit)}</Text> } },
                              { key: 'diff', header: '본사 대비', renderCell: r => isHq(r.id) || r.u == null || v.hqU == null ? <Text color="secondary">{isHq(r.id) ? '기준' : '—'}</Text>
                                : <Text color={r.u < v.hqU ? 'primary' : 'accent'} hasTabularNumbers>{r.u < v.hqU ? '−' : '+'}{Math.round(Math.abs(v.hqU - r.u)).toLocaleString('ko-KR')}원 ({Math.round(Math.abs(1 - r.u / v.hqU) * 100)}% {r.u < v.hqU ? '쌈' : '비쌈'})</Text> },
                              { key: 'prep', header: '손질·메모', renderCell: r => <Text type="supporting" color="secondary">{r.prep || ''}</Text> },
                            ]}/>
                          </VStack>
                        )}
                        <Text type="supporting" color="secondary">{v.m > 0
                          ? `한 달 ${fmtQty(v.m)}${it.unit} 쓰면 ${v.monthly > 0 ? `가장 싼 곳(${offerName(v.best.o)})으로 한 달 약 ${won(v.monthly)} 아껴요` : '본사보다 싼 곳이 없어요'}`
                          : '수정에서 한 달 사용량을 적으면 한 달 예상 이득이 나와요.'}</Text>
                      </VStack>
                    )
                  })}
                </VStack>
              </Card>}
            </VStack>
          )
        })}
      </LedgerCard>
      </>}

      {edit && (
        <Dialog isOpen onOpenChange={o => { if (!o) setEdit(null) }} width={680} maxHeight="90dvh" purpose="form">
          <DialogLayout header={<DialogHeader title={edit.isNew ? '품목 추가' : `${edit.name} 수정`} onOpenChange={o => { if (!o) setEdit(null) }}/>}
            content={<LayoutContent padding={0}>
          <VStack gap={3} padding={4}>
            <HStack gap={2} wrap="wrap">
              <TextInput label="품목" placeholder="양파" width={160} value={edit.name} onChange={v => setEdit(e => ({ ...e, name: v }))}/>
              <TextInput label="단위" placeholder="kg" width={90} value={edit.unit} onChange={v => setEdit(e => ({ ...e, unit: v }))}/>
            </HStack>
            <Text type="supporting" color="secondary">포장은 박스·망·개처럼 그 구매처가 파는 단위예요. 포장 하나 가격과 포장 하나가 몇 {edit.unit || 'kg'}인지 적으면 1{edit.unit || 'kg'}당으로 비교해요. 분류는 깐 양파·피양파처럼 같은 품목의 종류예요. 분류에 본사 가격이 없으면 같은 품목의 다른 분류의 본사 가격과 비교해요.</Text>
            {edit.kinds.map((k, ki) => (
              <Card key={k.id}>
                <VStack gap={3}>
                  <HStack gap={2} wrap="wrap" vAlign="end">
                    <TextInput label={`분류 ${ki + 1}`} placeholder={ki === 0 ? '깐 양파' : '피양파'} isOptional={edit.kinds.length === 1} width={160} value={k.name} onChange={v => setK(k.id, { name: v })}/>
                    <TextInput label={`한 달 사용량 (${edit.unit || ''})`} isOptional inputMode="decimal" width={150} value={String(k.monthly ?? '')} onChange={v => setK(k.id, { monthly: qtyIn(v) })}/>
                    {edit.kinds.length > 1 && <Button size="sm" variant="ghost" label="이 분류 빼기" onClick={() => {
                      if ((k.offers.length || numOf(k.hq.price)) && !window.confirm(`${kindLabel(k)} 분류와 그 안의 구매처를 뺄까요? 이미 적은 기록은 남지만 계산에서 빠져요.`)) return
                      setEdit(e => ({ ...e, kinds: e.kinds.filter(x => x.id !== k.id) }))
                    }}/>}
                  </HStack>
                  <VStack gap={1}>
                    <Text weight="bold">본사 가격</Text>
                    <HStack gap={2} wrap="wrap">
                      <TextInput label="포장" isOptional placeholder="박스" width={90} value={k.hq.pack || ''} onChange={v => setKHq(k.id, { pack: v })}/>
                      <TextInput label="포장 가격" isOptional inputMode="numeric" width={130} value={moneyShow(k.hq.price)} onChange={v => setKHq(k.id, { price: moneyIn(v) })}/>
                      <TextInput label={`포장당 ${edit.unit || ''}`} inputMode="decimal" width={100} value={String(k.hq.qty ?? '')} onChange={v => setKHq(k.id, { qty: qtyIn(v) })}/>
                      <TextInput label="메모" isOptional width={160} value={k.hq.note || ''} onChange={v => setKHq(k.id, { note: v })}/>
                    </HStack>
                  </VStack>
                  <Text weight="bold">직접 사는 곳</Text>
                  {k.offers.map(o => (
                    <Card key={o.id} variant="muted">
                      <VStack gap={2}>
                        <HStack gap={2} wrap="wrap">
                          <TextInput label="구매처" placeholder="OO청과" width={150} value={o.vendor} onChange={v => setO(k.id, o.id, { vendor: v })}/>
                          <TextInput label="포장" isOptional placeholder="망" width={90} value={o.pack || ''} onChange={v => setO(k.id, o.id, { pack: v })}/>
                          <TextInput label="포장 가격" inputMode="numeric" width={120} value={moneyShow(o.price)} onChange={v => setO(k.id, o.id, { price: moneyIn(v) })}/>
                          <TextInput label={`포장당 ${edit.unit || ''}`} inputMode="decimal" width={100} value={String(o.qty ?? '')} onChange={v => setO(k.id, o.id, { qty: qtyIn(v) })}/>
                        </HStack>
                        <HStack gap={2} wrap="wrap" vAlign="end">
                          <TextInput label="손질 (참고)" isOptional placeholder="직접 까야 함, 30분" width={180} value={o.prep || ''} onChange={v => setO(k.id, o.id, { prep: v })}/>
                          <TextInput label="메모" isOptional placeholder="배송비 포함" width={160} value={o.note || ''} onChange={v => setO(k.id, o.id, { note: v })}/>
                          {edit.kinds.length > 1 && <Selector label="분류 옮기기" size="sm" value={k.id} onChange={to => to && to !== k.id && moveOffer(k.id, o.id, to)} options={edit.kinds.map(x => ({ value: x.id, label: x.name || '이름 없음' }))}/>}
                          <Button size="sm" variant="ghost" label="이 구매처 빼기" onClick={() => setK(k.id, { offers: k.offers.filter(x => x.id !== o.id) })}/>
                        </HStack>
                      </VStack>
                    </Card>
                  ))}
                  <HStack><Button size="sm" label="+ 구매처" onClick={() => setK(k.id, { offers: [...k.offers, blankOffer()] })}/></HStack>
                </VStack>
              </Card>
            ))}
            <HStack><Button label="+ 분류" onClick={() => setEdit(e => ({ ...e, kinds: [...e.kinds, blankKind()] }))}/></HStack>
            <Text type="supporting" color="secondary">여기서 가격을 바꾸면 오늘 날짜의 시세로도 남아요. 날마다 바뀌는 시세는 위 '입고 적기'에서 적는 게 편해요.</Text>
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
