import { useEffect, useState } from 'react'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { db, auth } from '../firebase'
import { compressImage } from './PhotoAttach'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Button } from '@astryxdesign/core/Button'
import { Banner } from '@astryxdesign/core/Banner'
import { Table } from '@astryxdesign/core/Table'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { LedgerCard, Legacy } from '../astryx/AstryxPage'
import PillTabs from '../astryx/PillTabs'
import { dateRange, addDays, todayStr, monthsOf, dayValue, loadSalesMonths } from '../lib/salesStats'

// 쿠팡이츠 광고 비교: 기간별 광고 성과를 영업일 하루 평균으로 나란히 봄
// 광고 화면 캡처(기간·숫자를 서버 /api/read-ad 가 읽음) 또는 엑셀(기간이 없어 직접 고름)로 넣음
// '쿠팡 전체 매출'은 앱에 입력한 쿠팡 매출을 불러와 씀 (기간끼리 같은 기준, 하루 평균은 매출이 입력된 날로 나눔)
// 영업일 = 그 기간에 앱에 쿠팡 매출이 있는 날 (매출이 없으면 영업을 안 한 날). 앱에 매출이 하나도 없는 기간만 직접 적음
// 비교: 가장 오래된 기간 = '제외 전'(기준), 그 뒤 기간은 모두 합쳐 '제외 후'. 기간별 흐름은 그래프로
// 저장: revenue/_coupangAds = { list:[{ id, from, to, days, memo, cost, orders, sales, total, clicks, views, newc }] }
//   (revenue 는 매장 계정도 쓸 수 있음. '_' 로 시작하는 문서는 매출 합계에서 빠짐)

const REF = ['revenue', '_coupangAds']
const FIELDS = [
  { key:'cost', label:'광고 비용', head:'광고 비용' }, { key:'orders', label:'광고 주문수', head:'광고 주문수' }, { key:'sales', label:'광고 매출', head:'광고 매출' },
  { key:'total', label:'전체 매출', head:'전체 매출' }, { key:'newc', label:'신규 고객', head:'광고로 인한 신규 고객' },
  { key:'clicks', label:'클릭수', head:'광고 클릭수' }, { key:'views', label:'노출수', head:'광고 노출수' },
]
const toNum = v => +String(v ?? '').replace(/[^0-9]/g, '') || 0
const comma = v => v === '' || v == null ? '' : toNum(v).toLocaleString('ko-KR')
const won = n => Math.round(n).toLocaleString('ko-KR')
const md = s => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`
const lastDay = to => to >= todayStr() ? addDays(todayStr(), -1) : to
// 기간 동안 앱에 입력한 쿠팡 매출 { sum, days(매출이 있는 날) }
function appTotal(months, from, to) {
  const v = dateRange(from, lastDay(to)).map(d => dayValue(months, d, 'coupang').sales).filter(x => x > 0)
  return { sum: v.reduce((a, b) => a + b, 0), days: v.length }
}
async function readAdImage(file) {
  const image = await compressImage(file, 1600, 400)
  const r = await fetch('/api/read-ad', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${await auth.currentUser.getIdToken()}` }, body:JSON.stringify({ image }) })
  const data = await r.json().catch(() => null)
  if (!r.ok || !data) throw new Error(data?.error || '캡처를 읽지 못했어요')
  return data
}
async function readAdExcel(file) {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer())
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header:1, raw:false })
  const h = rows.findIndex(r => r.includes('광고 비용'))
  const row = h >= 0 ? rows[h + 1] : null
  if (!row) throw new Error('쿠팡이츠 광고 엑셀이 아니에요 (광고 비용 칸을 못 찾았어요)')
  return Object.fromEntries(FIELDS.map(f => { const i = rows[h].indexOf(f.head); return [f.key, i >= 0 ? String(toNum(row[i])) : ''] }))
}

const ROWS = [
  ['광고 주문 / 일', e => e.orders / e.days, v => `${v.toFixed(1)}건`],
  ['광고 매출 / 일', e => e.sales / e.days, v => `${won(v)}원`],
  ['광고비 / 일', e => e.cost / e.days, v => `${won(v)}원`],
  ['신규 고객 / 일', e => e.newc / e.days, v => `${v.toFixed(1)}명`],
  ['쿠팡 전체 매출 / 일', e => e.total ? e.total / e.days : null, v => `${won(v)}원`],
  ['광고 없는 매출 / 일', e => e.total ? (e.total - e.sales) / e.days : null, v => `${won(v)}원`],
  ['광고 매출 비중', e => e.total ? e.sales / e.total * 100 : null, v => `${Math.round(v)}%`],
]

// 그래프에서 고를 수 있는 항목: [값, 탭 이름, [막대 key, 이름, 색, 계산]…, 표시]
const CHARTS = [
  ['sales', '매출', [['ad', '광고 매출', 'var(--color-accent)', e => e.sales / e.days], ['free', '광고 없는 매출', 'var(--color-icon-green)', e => e.total ? Math.max(0, e.total - e.sales) / e.days : 0]], v => `${won(v)}원`],
  ['orders', '광고 주문', [['v', '광고 주문 / 일', 'var(--color-accent)', e => e.orders / e.days]], v => `${v.toFixed(1)}건`],
  ['cost', '광고비', [['v', '광고비 / 일', 'var(--color-accent)', e => e.cost / e.days]], v => `${won(v)}원`],
  ['newc', '신규 고객', [['v', '신규 고객 / 일', 'var(--color-accent)', e => e.newc / e.days]], v => `${v.toFixed(1)}명`],
]
// 여러 기간을 하나로 합침. 전체 매출은 하나라도 없으면 0(—)
const merge = items => {
  const sum = k => items.reduce((a, e) => a + (e[k] || 0), 0)
  return { days:sum('days'), cost:sum('cost'), orders:sum('orders'), sales:sum('sales'), newc:sum('newc'), total: items.every(e => e.total > 0) ? sum('total') : 0 }
}

export default function CoupangAds() {
  const [list, setList] = useState([])
  const [form, setForm] = useState(null)   // 넣거나 고치는 중인 기간
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const [metric, setMetric] = useState('sales')
  const [showList, setShowList] = useState(false)
  const [appSales, setAppSales] = useState({})   // id → { sum, days } 앱에 입력한 쿠팡 매출

  useEffect(() => {
    let off = false
    getDoc(doc(db, ...REF)).then(s => { if (!off) setList(s.exists() ? (s.data().list || []) : []) }).catch(e => console.error(e))
    return () => { off = true }
  }, [])

  useEffect(() => {
    let off = false
    const ids = [...new Set(list.flatMap(e => monthsOf(e.from, e.to)))]
    loadSalesMonths(ids).then(months => {
      if (off) return
      setAppSales(Object.fromEntries(list.map(e => [e.id, appTotal(months, e.from, e.to)])))
    }).catch(err => console.error(err))
    return () => { off = true }
  }, [list])

  // 입력 창의 전체 매출: 기간을 고르면 앱에 입력한 값을 불러와 보여 줌
  const [formSales, setFormSales] = useState(null)   // { key, sum, days }
  const formKey = form?.from && form?.to && form.from <= form.to ? `${form.from}~${form.to}` : ''
  useEffect(() => {
    if (!formKey) return
    let off = false
    const [from, to] = formKey.split('~')
    loadSalesMonths(monthsOf(from, to)).then(months => { if (!off) setFormSales({ key:formKey, ...appTotal(months, from, to) }) }).catch(err => console.error(err))
    return () => { off = true }
  }, [formKey])

  const blank = () => ({ id:'', from:'', to:'', days:'', memo:'', ...Object.fromEntries(FIELDS.map(f => [f.key, ''])) })
  const setPeriod = (key, v) => setForm(f => ({ ...f, [key]: v || '' }))

  async function onFile(file) {
    if (!file) return
    setError(''); setNote('')
    const isImage = file.type.startsWith('image/')
    setReading(true)
    try {
      if (!isImage) { const v = await readAdExcel(file); setForm(f => ({ ...(f || blank()), ...v })) }
      else {
        const d = await readAdImage(file)
        const from = d.from || '', to = d.to || ''
        const nums = Object.fromEntries(['cost','orders','sales','newc','clicks','views'].map(k => [k, d[k] == null ? '' : String(d[k])]))
        setForm(f => ({ ...(f || blank()), ...nums, from, to }))
        setNote(d.notes || '')
      }
    }
    catch (e) { setError(e.message || '파일을 읽지 못했어요') }
    setReading(false)
  }
  // 맥에서 캡처를 복사해 두었으면 ⌘V(윈도우는 Ctrl+V)로 바로 넣기 (입력 창이 열려 있을 때)
  const open = !!form
  useEffect(() => {
    if (!open) return
    const onPaste = e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); onFile(f) } }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })
  async function write(change) {
    setBusy(true)
    try {
      const s = await getDoc(doc(db, ...REF))
      const next = change(s.exists() ? (s.data().list || []) : [])
      await setDoc(doc(db, ...REF), { list: next })
      setList(next); setForm(null)
    } catch (e) { console.error(e); setError('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  // 영업일: 앱에 매출이 있으면 그 날수, 하나도 없으면 직접 적은 값
  const appForm = formKey && formSales?.key === formKey ? formSales : null
  const formDays = appForm?.days || toNum(form?.days)
  function save() {
    const item = { id: form.id || 'ad_' + Date.now(), from: form.from, to: form.to, memo: form.memo.trim(), ...Object.fromEntries(FIELDS.map(f => [f.key, toNum(form[f.key])])), days: formDays }
    write(cur => [...cur.filter(x => x.id !== item.id), item].sort((a, b) => a.from.localeCompare(b.from)))
  }
  const remove = e => { if (window.confirm(`${md(e.from)}~${md(e.to)} 기록을 지울까요?`)) write(cur => cur.filter(x => x.id !== e.id)) }
  const edit = e => { setError(''); setForm({ ...e, days:String(e.days), ...Object.fromEntries(FIELDS.map(f => [f.key, e[f.key] ? String(e[f.key]) : ''])) }) }
  const ready = !!appForm && formDays > 0 && toNum(form.orders) > 0

  const shown = list.map(e => { const a = appSales[e.id]; return { ...e, days: a?.days || e.days, total: a?.sum || 0 } })
  const before = shown[0], after = shown.length > 1 ? merge(shown.slice(1)) : null
  const overlap = list.some((e, i) => i > 0 && e.from <= list[i - 1].to)
  const [, , bars, fmt] = CHARTS.find(c => c[0] === metric)
  const chartData = shown.map((e, i) => ({ name: i === 0 ? '제외 전' : `${md(e.from)}~${md(e.to)}`, ...Object.fromEntries(bars.map(([k, , , get]) => [k, Math.round(get(e) * 10) / 10])) }))
  const value = (row, e) => { const v = row[1](e); return v == null ? <Text color="secondary">—</Text> : <Text weight="semibold" hasTabularNumbers>{row[2](v)}</Text> }
  const change = row => {
    const a = row[1](before), b = after && row[1](after)
    if (!a || b == null) return null
    const d = (b - a) / a * 100
    return <Text type="supporting" color="secondary" hasTabularNumbers>{Math.abs(d) < 0.5 ? '같음' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(0)}%`}</Text>
  }

  return (
    <LedgerCard title="쿠팡 광고 비교" right={!form && <Button size="sm" label="기간 추가" onClick={() => { setError(''); setForm(blank()) }}/>}>
      <VStack gap={3}>
        {list.length === 0 && !form && <Text type="supporting" color="secondary">쿠팡이츠 광고 화면 캡처(또는 엑셀)를 기간별로 넣으면, 영업일 하루 평균으로 제외 전과 후를 비교해요.</Text>}
        {list.length > 0 && (
          <Table data={ROWS.map((r, k) => ({ id:String(k), row:r }))} idKey="id" density="compact" columns={[
            { key:'label', header:'영업일 하루 평균', renderCell: x => <Text type="supporting" color="secondary">{x.row[0]}</Text> },
            { key:'before', header:`제외 전 (${before.days}일)`, align:'end', renderCell: x => value(x.row, before) },
            ...(after ? [{ key:'after', header:`제외 후 (${after.days}일)`, align:'end', renderCell: x => <VStack gap={0}>{value(x.row, after)}{change(x.row)}</VStack> }] : []),
          ]}/>
        )}
        {list.length > 1 && (
          <VStack gap={2}>
            <PillTabs size="sm" label="그래프 항목" value={metric} onChange={setMetric} items={CHARTS.map(c => [c[0], c[1]])}/>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top:8, right:8, left:0, bottom:0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)"/>
                <XAxis dataKey="name" tick={{ fontSize:11, fill:'var(--color-text-secondary)' }}/>
                <YAxis width={44} tick={{ fontSize:11, fill:'var(--color-text-secondary)' }} tickFormatter={v => v >= 10000 ? `${Math.round(v / 10000)}만` : v}/>
                <Tooltip formatter={(v, n) => [fmt(v), n]} cursor={{ fill:'var(--color-background-muted)' }} contentStyle={{ background:'var(--color-background-card)', borderColor:'var(--color-border)' }}/>
                {bars.length > 1 && <Legend wrapperStyle={{ fontSize:12 }}/>}
                {bars.map(([k, name, color]) => <Bar key={k} dataKey={k} name={name} stackId="a" fill={color} maxBarSize={48} isAnimationActive={false}/>)}
              </BarChart>
            </ResponsiveContainer>
          </VStack>
        )}
        {list.length > 0 && <>
          <Text type="supporting" color="secondary">가장 오래된 기간이 '제외 전'이고, 그 뒤에 넣은 기간은 모두 '제외 후'로 합쳐요. 광고 주문은 줄어드는 게 정상이고, '쿠팡 전체 매출'이 유지되는지를 보세요.</Text>
          {overlap && <Banner status="warning" title="날짜가 겹치는 기간이 있어 두 번 계산돼요. 겹치는 기간은 하나만 남겨 주세요."/>}
          <HStack><Button size="sm" variant="ghost" label={showList ? '넣은 기간 접기' : `넣은 기간 ${list.length}개 보기`} onClick={() => setShowList(v => !v)}/></HStack>
          {showList && <VStack gap={1}>
            {list.map(e => (
              <HStack key={e.id} gap={2} vAlign="center" wrap="wrap">
                <Text type="supporting" hasTabularNumbers weight="semibold">{md(e.from)}~{md(e.to)}</Text>
                <Text type="supporting" color="secondary">{e.memo}</Text>
                <Button size="sm" variant="ghost" label="수정" onClick={() => edit(e)}/>
                <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => remove(e)}/>
              </HStack>
            ))}
          </VStack>}
        </>}
        {form && (
          <Card variant="muted" padding={3}>
            <VStack gap={3}>
              <Legacy><label style={{ display:'inline-block' }}>
                <span style={{ fontSize:12, marginRight:6 }}>{reading ? '읽는 중...' : '캡처 또는 엑셀 고르기'}</span>
                <input type="file" accept="image/*,.xlsx,.xls,.csv" disabled={reading} onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }}/>
              </label></Legacy>
              <Text type="supporting" color="secondary">'광고 성과 요약'이 보이게 캡처하면 기간과 숫자가 채워져요. 복사한 캡처는 ⌘V로 붙여넣을 수 있어요. 엑셀은 기간을 직접 골라 주세요. 저장 전에 숫자를 확인해 주세요.</Text>
              <HStack gap={2} vAlign="end" wrap="wrap">
                <DateInput label="시작일" value={form.from} onChange={v => setPeriod('from', v)}/>
                <DateInput label="종료일" value={form.to} onChange={v => setPeriod('to', v)}/>
                {appForm && !appForm.days && <TextInput label="영업일 수" inputMode="numeric" width={90} value={form.days} onChange={v => setForm(f => ({ ...f, days:v }))}/>}
              </HStack>
              <HStack gap={2} wrap="wrap">
                {FIELDS.filter(f => f.key !== 'total').map(f => <TextInput key={f.key} label={f.label} inputMode="numeric" width={150} value={comma(form[f.key])} onChange={v => setForm(cur => ({ ...cur, [f.key]: String(v || '').replace(/[^0-9]/g, '') }))}/>)}
              </HStack>
              {appForm && (
                <Text weight="semibold" hasTabularNumbers>{appForm.days ? `영업일 ${appForm.days}일 · 쿠팡 전체 매출 ${won(appForm.sum)}원 (앱에 입력한 매출 기준)` : '이 기간에 앱에 입력한 쿠팡 매출이 없어요. 영업일 수를 적어 주세요'}</Text>
              )}
              <TextInput label="메모" placeholder="예: '홍콩반점' 검색어 제외 후" value={form.memo} onChange={v => setForm(f => ({ ...f, memo:v }))}/>
              <HStack gap={2}>
                <Button variant="primary" label="저장" isDisabled={!ready || busy || reading} onClick={save}/>
                <Button variant="ghost" label="취소" onClick={() => setForm(null)}/>
              </HStack>
            </VStack>
          </Card>
        )}
        {note && form && <Banner status="warning" title={`확인해 주세요: ${note}`}/>}
        {error && <Banner status="error" title={error}/>}
      </VStack>
    </LedgerCard>
  )
}
