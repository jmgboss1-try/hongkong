import { useEffect, useState } from 'react'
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
import { dateRange, addDays, todayStr, monthsOf, dayValue, loadSalesMonths } from '../lib/salesStats'
import { loadHolidays, inHoliday } from '../lib/attendance'

// 쿠팡이츠 광고 비교: 기간별 광고 성과를 영업일 하루 평균으로 나란히 봄
// 광고 화면 캡처(기간·숫자를 서버 /api/read-ad 가 읽음) 또는 엑셀(기간이 없어 직접 고름)로 넣음
// '쿠팡 전체 매출'은 앱에 입력한 쿠팡 매출을 불러와 씀 (기간끼리 같은 기준, 하루 평균은 매출이 입력된 날로 나눔)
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
// 영업일: 일요일·임시휴무를 뺀 날. 아직 안 끝난 오늘부터는 세지 않음
function businessDays(from, to, holidays) {
  const last = lastDay(to)
  if (!from || !to || from > last) return 0
  return dateRange(from, last).filter(d => new Date(d + 'T00:00:00').getDay() !== 0 && !inHoliday(holidays, d)).length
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

export default function CoupangAds() {
  const [list, setList] = useState([])
  const [holidays, setHolidays] = useState([])
  const [form, setForm] = useState(null)   // 넣거나 고치는 중인 기간
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [note, setNote] = useState('')
  const [appSales, setAppSales] = useState({})   // id → { sum, days } 앱에 입력한 쿠팡 매출

  useEffect(() => {
    let off = false
    Promise.all([getDoc(doc(db, ...REF)), loadHolidays()]).then(([s, h]) => { if (!off) { setList(s.exists() ? (s.data().list || []) : []); setHolidays(h) } }).catch(e => console.error(e))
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
  // 기간을 바꾸면 영업일을 다시 셈 (직접 고칠 수 있음)
  const setPeriod = (key, v) => setForm(f => { const n = { ...f, [key]: v || '' }; const c = businessDays(n.from, n.to, holidays); return { ...n, days: c ? String(c) : '' } })

  async function onFile(file) {
    if (!file) return
    setError(''); setNote('')
    const isImage = file.type.startsWith('image/')
    setReading(true)
    try {
      if (!isImage) { const v = await readAdExcel(file); setForm(f => ({ ...(f || blank()), ...v })) }
      else {
        const d = await readAdImage(file)
        const from = d.from || '', to = d.to || '', days = businessDays(from, to, holidays)
        const nums = Object.fromEntries(['cost','orders','sales','newc','clicks','views'].map(k => [k, d[k] == null ? '' : String(d[k])]))
        setForm(f => ({ ...(f || blank()), ...nums, from, to, days: days ? String(days) : '' }))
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
  function save() {
    const item = { id: form.id || 'ad_' + Date.now(), from: form.from, to: form.to, days: toNum(form.days), memo: form.memo.trim(), ...Object.fromEntries(FIELDS.map(f => [f.key, toNum(form[f.key])])) }
    write(cur => [...cur.filter(x => x.id !== item.id), item].sort((a, b) => a.from.localeCompare(b.from)))
  }
  const remove = e => { if (window.confirm(`${md(e.from)}~${md(e.to)} 기록을 지울까요?`)) write(cur => cur.filter(x => x.id !== e.id)) }
  const edit = e => { setError(''); setForm({ ...e, days:String(e.days), ...Object.fromEntries(FIELDS.map(f => [f.key, e[f.key] ? String(e[f.key]) : ''])) }) }
  const ready = form && form.from && form.to && form.from <= form.to && toNum(form.days) > 0 && toNum(form.orders) > 0

  // 왼쪽부터 오래된 기간. 값 아래에 바로 앞 기간과의 차이
  // 전체 매출은 하루 평균 × 영업일로 맞춰, 빠진 날이 있어도 평균이 낮아지지 않게 함
  const shown = list.map(e => { const a = appSales[e.id]; return { ...e, total: a?.days ? a.sum / a.days * e.days : 0 } })
  const missing = list.filter(e => appSales[e.id] && appSales[e.id].days < e.days)
  const cell = (row, i) => {
    const [, get, fmt] = row, v = get(shown[i]), prev = i > 0 ? get(shown[i - 1]) : null
    if (v == null) return <Text color="secondary">—</Text>
    const diff = prev ? (v - prev) / prev * 100 : null
    return (
      <VStack gap={0}>
        <Text weight="semibold" hasTabularNumbers>{fmt(v)}</Text>
        {diff != null && <Text type="supporting" color="secondary" hasTabularNumbers>{Math.abs(diff) < 0.5 ? '같음' : `${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(0)}%`}</Text>}
      </VStack>
    )
  }

  return (
    <LedgerCard title="쿠팡 광고 비교" right={!form && <Button size="sm" label="기간 추가" onClick={() => { setError(''); setForm(blank()) }}/>}>
      <VStack gap={3}>
        {list.length === 0 && !form && <Text type="supporting" color="secondary">쿠팡이츠 광고 화면 캡처(또는 엑셀)를 기간별로 넣으면, 영업일 하루 평균으로 나란히 비교해요.</Text>}
        {list.length > 0 && (
          <HStack isScrollable>
            <Table data={ROWS.map((r, k) => ({ id:String(k), row:r }))} idKey="id" density="compact" columns={[
              { key:'label', header:'영업일 하루 평균', width:150, renderCell: x => <Text type="supporting" color="secondary">{x.row[0]}</Text> },
              ...list.map((e, i) => ({ key:e.id, header:`${md(e.from)}~${md(e.to)} (${e.days}일)`, width:130, align:'end', renderCell: x => cell(x.row, i) })),
            ]}/>
          </HStack>
        )}
        {list.length > 0 && <>
          <Text type="supporting" color="secondary">검색어를 빼면 광고 주문은 줄어드는 게 정상이에요. '쿠팡 전체 매출'이 유지되는지를 보세요. 방학·연말 영향은 같은 기간 배민 매출과 비교해요.</Text>
          <Text type="supporting" color="secondary">전체 매출은 앱에 입력한 쿠팡 매출이에요.{missing.length > 0 && ` 매출이 없는 날은 평균에서 뺐어요: ${missing.map(e => `${md(e.from)}~${md(e.to)} ${e.days - appSales[e.id].days}일`).join(', ')}`}</Text>
          <VStack gap={1}>
            {list.map(e => (
              <HStack key={e.id} gap={2} vAlign="center" wrap="wrap">
                <Text type="supporting" hasTabularNumbers weight="semibold">{md(e.from)}~{md(e.to)}</Text>
                <Text type="supporting" color="secondary">{e.memo}</Text>
                <Button size="sm" variant="ghost" label="수정" onClick={() => edit(e)}/>
                <Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={() => remove(e)}/>
              </HStack>
            ))}
          </VStack>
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
                <TextInput label="영업일 수" inputMode="numeric" width={90} value={form.days} onChange={v => setForm(f => ({ ...f, days:v }))}/>
              </HStack>
              <HStack gap={2} wrap="wrap">
                {FIELDS.filter(f => f.key !== 'total').map(f => <TextInput key={f.key} label={f.label} inputMode="numeric" width={150} value={comma(form[f.key])} onChange={v => setForm(cur => ({ ...cur, [f.key]: String(v || '').replace(/[^0-9]/g, '') }))}/>)}
              </HStack>
              {formKey && formSales?.key === formKey && (
                <Text weight="semibold" hasTabularNumbers>{formSales.days ? `쿠팡 전체 매출 ${won(formSales.sum)}원 (앱에 입력한 ${formSales.days}일)` : '이 기간에 앱에 입력한 쿠팡 매출이 없어요'}</Text>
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
