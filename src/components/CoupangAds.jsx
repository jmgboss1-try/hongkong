import { useEffect, useState } from 'react'
import { db } from '../firebase'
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
import { dateRange, addDays, todayStr } from '../lib/salesStats'
import { loadHolidays, inHoliday } from '../lib/attendance'

// 쿠팡이츠 광고 비교: 기간별 광고 성과를 영업일 하루 평균으로 나란히 봄
// 광고 화면 엑셀은 기간 합계 한 줄이고 파일 안에 기간이 없어서, 기간은 직접 고름
// 저장: revenue/_coupangAds = { list:[{ id, from, to, days, memo, cost, orders, sales, total, clicks, views, newc }] }
//   (revenue 는 매장 계정도 쓸 수 있음. '_' 로 시작하는 문서는 매출 합계에서 빠짐)

const REF = ['revenue', '_coupangAds']
const FIELDS = [
  { key:'cost', label:'광고 비용', head:'광고 비용' }, { key:'orders', label:'광고 주문수', head:'광고 주문수' }, { key:'sales', label:'광고 매출', head:'광고 매출' },
  { key:'total', label:'전체 매출 (엑셀에만 있음)', head:'전체 매출' }, { key:'newc', label:'신규 고객', head:'광고로 인한 신규 고객' },
  { key:'clicks', label:'클릭수', head:'광고 클릭수' }, { key:'views', label:'노출수', head:'광고 노출수' },
]
const toNum = v => +String(v ?? '').replace(/[^0-9]/g, '') || 0
const comma = v => v === '' || v == null ? '' : toNum(v).toLocaleString('ko-KR')
const won = n => Math.round(n).toLocaleString('ko-KR')
const md = s => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`
// 영업일: 일요일·임시휴무를 뺀 날. 아직 안 끝난 오늘부터는 세지 않음
function businessDays(from, to, holidays) {
  const last = to >= todayStr() ? addDays(todayStr(), -1) : to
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

  useEffect(() => {
    let off = false
    Promise.all([getDoc(doc(db, ...REF)), loadHolidays()]).then(([s, h]) => { if (!off) { setList(s.exists() ? (s.data().list || []) : []); setHolidays(h) } }).catch(e => console.error(e))
    return () => { off = true }
  }, [])

  const blank = () => ({ id:'', from:'', to:'', days:'', memo:'', ...Object.fromEntries(FIELDS.map(f => [f.key, ''])) })
  // 기간을 바꾸면 영업일을 다시 셈 (직접 고칠 수 있음)
  const setPeriod = (key, v) => setForm(f => { const n = { ...f, [key]: v || '' }; const c = businessDays(n.from, n.to, holidays); return { ...n, days: c ? String(c) : '' } })

  async function onFile(file) {
    if (!file) return
    setError('')
    try { const v = await readAdExcel(file); setForm(f => ({ ...(f || blank()), ...v })) }
    catch (e) { setError(e.message || '파일을 읽지 못했어요') }
  }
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
  const cell = (row, i) => {
    const [, get, fmt] = row, v = get(list[i]), prev = i > 0 ? get(list[i - 1]) : null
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
        {list.length === 0 && !form && <Text type="supporting" color="secondary">쿠팡이츠 광고 화면에서 받은 엑셀을 기간별로 넣으면, 영업일 하루 평균으로 나란히 비교해요.</Text>}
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
                <span style={{ fontSize:12, marginRight:6 }}>광고 엑셀 고르기</span>
                <input type="file" accept=".xlsx,.xls,.csv" onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }}/>
              </label></Legacy>
              <Text type="supporting" color="secondary">파일 안에는 기간이 없어요. 광고 화면에서 고른 기간을 그대로 적어 주세요.</Text>
              <HStack gap={2} vAlign="end" wrap="wrap">
                <DateInput label="시작일" value={form.from} onChange={v => setPeriod('from', v)}/>
                <DateInput label="종료일" value={form.to} onChange={v => setPeriod('to', v)}/>
                <TextInput label="영업일 수" inputMode="numeric" width={90} value={form.days} onChange={v => setForm(f => ({ ...f, days:v }))}/>
              </HStack>
              <HStack gap={2} wrap="wrap">
                {FIELDS.map(f => <TextInput key={f.key} label={f.label} inputMode="numeric" width={150} value={comma(form[f.key])} onChange={v => setForm(cur => ({ ...cur, [f.key]: String(v || '').replace(/[^0-9]/g, '') }))}/>)}
              </HStack>
              <TextInput label="메모" placeholder="예: '홍콩반점' 검색어 제외 후" value={form.memo} onChange={v => setForm(f => ({ ...f, memo:v }))}/>
              <HStack gap={2}>
                <Button variant="primary" label="저장" isDisabled={!ready || busy} onClick={save}/>
                <Button variant="ghost" label="취소" onClick={() => setForm(null)}/>
              </HStack>
            </VStack>
          </Card>
        )}
        {error && <Banner status="error" title={error}/>}
      </VStack>
    </LedgerCard>
  )
}
