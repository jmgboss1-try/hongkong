import { useEffect, useState } from 'react'
import { VStack } from '@astryxdesign/core/Layout'
import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { List, ListItem } from '@astryxdesign/core/List'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import { Badge } from '@astryxdesign/core/Badge'
import { Table } from '@astryxdesign/core/Table'
import { ClickableCard } from '@astryxdesign/core/ClickableCard'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout as DialogLayout, LayoutContent } from '@astryxdesign/core/Layout'
import { Card } from '@astryxdesign/core/Card'
import { Selector } from '@astryxdesign/core/Selector'
import { DateInput } from '@astryxdesign/core/DateInput'
import { TextInput } from '@astryxdesign/core/TextInput'
import { AstryxPage, Legacy, PageHeader, LedgerCard } from '../astryx/AstryxPage'
import { db } from '../firebase'
import { doc, getDoc, setDoc, collection, query, where, getDocs } from 'firebase/firestore'
import { useAuth } from '../AuthContext'
import { toDate, hm, dayStatus, breakForShift, recBreak, planFor, reapplyDay, applyRecord, updateHolidays } from '../lib/attendance'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { deleteField, Timestamp } from 'firebase/firestore'
import TimeSelect from '../astryx/TimeSelect'
import { saveUser } from '../lib/privateInfo'

const pad = n => String(n).padStart(2,'0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const T = { ink:'#1D1B18', sub:'#6E6A63', faint:'#A8A39A', rule:'#DCD7CE', soft:'#ECE8E1', accent:'var(--hk-accent)', red:'#B42318', green:'#2E7D45', blue:'#2B5C9E', amber:'#B45309', purple:'#6B4FA0' }
const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
const ymOfDate = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}`
const toMin = s => { const [h,m] = String(s).split(':').map(Number); return h*60 + (m||0) }
const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay()+6)%7)); return x }

// 퇴근 예정이 없는 근무(출근만 정함)는 화면 계산용으로 매장 마감(22:00)까지로 봄
const STORE_CLOSE = 22*60
const endMinOf = s => { const a = toMin(s.start); if (!s.end) return Math.max(STORE_CLOSE, a + 60); const b = toMin(s.end); return b <= a ? 1440 : b }

function PendingCard({ u, onApprove, onReject }) {
  const [selGrade, setSelGrade] = useState('3')
  const [joinDate, setJoinDate] = useState(u.createdAt?.slice(0,10)||'')
  const [wage, setWage] = useState(10030)
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={3}>
        <VStack gap={0}>
          <Text weight="bold">{u.name}</Text>
          <Text type="supporting" color="secondary">{u.email}</Text>
          <Text type="supporting" color="secondary">가입 신청일: {u.createdAt?.slice(0,10)}</Text>
        </VStack>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <Selector label="등급" value={selGrade} onChange={v=>v && setSelGrade(v)}
            options={[{ value:'1', label:'대선배 (1년↑)' }, { value:'2', label:'고오급인력 (6개월~1년)' }, { value:'3', label:'병아리 (6개월↓)' }]}/>
          <DateInput label="입사일" value={joinDate} onChange={v=>setJoinDate(v || '')}/>
          <TextInput label="시급 (원)" inputMode="numeric" width={130} value={wage ? (+wage).toLocaleString('ko-KR') : ''} onChange={v=>setWage(+v.replace(/[^0-9]/g,'') || 0)}/>
        </HStack>
        <HStack gap={2}>
          <Button variant="primary" label="승인" onClick={()=>onApprove(u,selGrade,joinDate,wage)}/>
          <Button variant="destructive" label="거절" onClick={()=>onReject(u.uid)}/>
        </HStack>
      </VStack>
    </Card>
  )
}

// 스케쥴: 지금 매장 현황 + 이번 주 근무표 + 시간대별 인원
// 근무표는 인원관리의 요일별 예정 시각(shiftTimes)에 대타 게시판(확정된 대타)과 임시휴무를 반영하고,
// 지난 날에는 NFC 출퇴근 기록(지각·결근)을 겹쳐 보여줌. 매장 일정 메모는 events/{달}[dd]
// ── 움직임 ── (움직임 줄이기 설정이면 모두 꺼짐)
//  지금 매장: 사람마다 오늘 하루 막대(예정은 옅게, 실제 근무는 진하게)가 자라고 '지금' 선이 그어짐, 상태 점이 깜박임
//  근무표: 주를 넘기면 그 방향에서 표가 미끄러져 들어옴. 시간대별 인원: 칸이 요일 순서대로 톡톡 채워짐
const ST_CSS = `@keyframes stGrow { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes stFromR { from { opacity:0; transform: translateX(28px) } to { opacity:1; transform:none } }
@keyframes stFromL { from { opacity:0; transform: translateX(-28px) } to { opacity:1; transform:none } }
@keyframes stPop { 0% { opacity:0; transform: scale(.55) } 70% { opacity:1; transform: scale(1.06) } 100% { opacity:1; transform: scale(1) } }
@keyframes stPulse { 0% { box-shadow: 0 0 0 0 var(--st-c) } 100% { box-shadow: 0 0 0 7px transparent } }
@keyframes stNow { 0%, 100% { opacity: 1 } 50% { opacity: .45 } }
@keyframes stIn { from { opacity:0; transform: translateY(6px) } to { opacity:1; transform:none } }
.st-grow { transform-origin: left; animation: stGrow .7s cubic-bezier(.2,.8,.2,1) both }
.st-from-r { animation: stFromR .35s cubic-bezier(.2,.8,.2,1) both }
.st-from-l { animation: stFromL .35s cubic-bezier(.2,.8,.2,1) both }
.st-pop { animation: stPop .34s ease-out both }
.st-pulse { animation: stPulse 1.5s ease-out infinite }
.st-now { animation: stNow 2s ease-in-out infinite }
.st-in { animation: stIn .25s ease-out both }
@media (prefers-reduced-motion: reduce) { .st-grow, .st-from-r, .st-from-l, .st-pop, .st-pulse, .st-now, .st-in { animation: none } }`

export default function Staff() {
  const { isOwner, user } = useAuth()
  // 다른 직원의 지각·조퇴·결근과 실제 출퇴근 시각은 사장님과 본인만 봄
  const seeAtt = u => isOwner || u?.uid === user?.uid
  const [weekOffset, setWeekOffset] = useState(0)
  const goWeek = w => setWeekOffset(w)
  const [staff, setStaff] = useState([])
  const [pending, setPending] = useState([])
  const [att, setAtt] = useState({})         // { 'YYYY-MM': attendance 문서 }
  const [events, setEvents] = useState({})   // { 'YYYY-MM': events 문서 }
  const [subs, setSubs] = useState([])
  const [holidays, setHolidays] = useState([])
  const [cfg, setCfg] = useState(null)       // attendance/_config (매장 브레이크)
  const [loading, setLoading] = useState(true)
  const [editDay, setEditDay] = useState(null) // 매장 일정 고치는 날짜 'YYYY-MM-DD'
  const [evText, setEvText] = useState('')
  const [plans, setPlans] = useState({})       // { 'YYYY-MM': schedule 문서 } 근무표에서 직접 바꾼 날·일찍 마감
  const [cellEdit, setCellEdit] = useState(null)   // { uid, ds, start, end }
  const [closeEdit, setCloseEdit] = useState(null) // { ds, time }
  const [holEdit, setHolEdit] = useState(null)     // 임시휴무 등록 창 { startDate, endDate, reason }
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [now, setNow] = useState(() => new Date())

  const monday = mondayOf(now); monday.setDate(monday.getDate() + weekOffset*7)
  const week = Array.from({length:7}, (_,i) => { const d = new Date(monday); d.setDate(d.getDate()+i); return d })
  const prevWeek = week.map(d => { const x = new Date(d); x.setDate(x.getDate()-7); return x })
  const months = [...new Set([ymOfDate(new Date()), ...week.map(ymOfDate), ...prevWeek.map(ymOfDate)])]
  const monthsKey = months.join(',')

  // 1분마다 '지금' 다시 계산 (늦은 사람 표시)
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t) }, [])

  useEffect(() => {
    let off = false
    async function load() {
      try {
        const opt = p => p.then(x => x.exists() ? x.data() : null).catch(() => null)
        const [usersSnap, subDoc, holDoc, cfgDoc, ...monthDocs] = await Promise.all([
          getDocs(collection(db,'users')),
          opt(getDoc(doc(db,'substitutes','requests'))),
          opt(getDoc(doc(db,'checklist','holidays'))),
          opt(getDoc(doc(db,'attendance','_config'))),
          ...monthsKey.split(',').flatMap(ym => [opt(getDoc(doc(db,'attendance',ym))), opt(getDoc(doc(db,'events',ym))), opt(getDoc(doc(db,'schedule',ym)))]),
        ])
        if (off) return
        const list = []
        usersSnap.forEach(d => { const u = d.data(); if (u.status==='approved' && !u.noWork && !['owner','store','investor'].includes(u.role)) list.push({ uid:d.id, ...u }) })
        setStaff(list.sort((a,b)=>(a.joinDate||'').localeCompare(b.joinDate||'')))
        setSubs(subDoc?.list || []); setHolidays(holDoc?.list || []); setCfg(cfgDoc)
        const a = {}, e = {}, pl = {}
        monthsKey.split(',').forEach((ym,i) => { a[ym] = monthDocs[i*3] || {}; e[ym] = monthDocs[i*3+1] || {}; pl[ym] = monthDocs[i*3+2] || {} })
        setAtt(a); setEvents(e); setPlans(pl)
        if (isOwner) {
          const pSnap = await getDocs(query(collection(db,'users'), where('status','==','pending')))
          const pl = []; pSnap.forEach(d => pl.push({ uid:d.id, ...d.data() }))
          if (!off) setPending(pl)
        }
      } catch(err) { console.error(err) }
      if (!off) setLoading(false)
    }
    load()
    return () => { off = true }
  }, [monthsKey, isOwner, reloadKey])

  async function approveUser(u, grade, joinDate, wage) {
    await saveUser(u.uid, { ...u, status:'approved', grade:+grade, wage:+wage||10030, joinDate:joinDate||'' })
    setPending(p => p.filter(x=>x.uid!==u.uid))
    setStaff(s => [...s, { ...u, status:'approved', joinDate }])
  }
  async function rejectUser(uid) {
    await setDoc(doc(db,'users',uid), {status:'rejected'}, {merge:true})
    setPending(p => p.filter(x=>x.uid!==uid))
  }
  async function saveEvent(ds, text) {
    const ym = ds.slice(0,7), dd = ds.slice(8,10)
    const cur = { ...(events[ym]||{}) }
    if (text) cur[dd] = text; else delete cur[dd]
    await setDoc(doc(db,'events',ym), cur)
    setEvents(e => ({ ...e, [ym]: cur })); setEditDay(null)
  }

  // ── 하루 한 사람의 근무 (예정 + 대타 + 기록) ──
  const nameOf = uid => staff.find(u=>u.uid===uid)?.name || '—'
  const holidayOf = ds => holidays.find(h => h.startDate <= ds && ds <= h.endDate) || null
  const closedOf = d => d.getDay() === 0 || !!holidayOf(dateStr(d))
  const dayLabel = ds => { const d = new Date(+ds.slice(0,4), +ds.slice(5,7)-1, +ds.slice(8,10)); return `${d.getMonth()+1}/${d.getDate()} (${DAYS_KR[d.getDay()]})` }
  function cellOf(u, d) {
    const ds = dateStr(d), ym = ds.slice(0,7), dd = ds.slice(8,10)
    const rec = att[ym]?.[u.uid]?.[dd] || null
    const override = plans[ym]?.shifts?.[u.uid]?.[dd] || null   // 근무표에서 직접 넣은 칸
    const absent = plans[ym]?.absent?.[u.uid]?.[dd] || null     // 사장님이 '갑자기 빠짐'으로 표시한 날 {reason, at} (근무는 그대로 두어 결근으로 잡힘)
    const planned = rec?.schedStart ? { start:rec.schedStart, end:rec.schedEnd } : (rec?.in ? null : planFor(u, d, plans[ym], u.uid))
    const gaveAway = subs.find(r => r.requesterUid===u.uid && r.date===ds && r.confirmedUid)
    const seeking = subs.find(r => r.requesterUid===u.uid && r.date===ds && !r.confirmedUid)
    const covering = subs.filter(r => r.confirmedUid===u.uid && r.date===ds)
      .map(r => {
        // 일찍 마감한 날이면 대타 근무도 마감 시각까지만
        const close = plans[ym]?.closeAt?.[dd], end = `${r.endH}:${r.endM}`
        return { start:`${r.startH}:${r.startM}`, end: close && toMin(close) > toMin(`${r.startH}:${r.startM}`) && toMin(close) < toMin(end) ? close : end, for:r.requesterUid }
      })
    const closed = closedOf(d)
    const shifts = []   // 실제로 이 사람이 매장에 있을 예정인 시간 (인원 계산용)
    // 브레이크: 지난 날은 기록에 붙은 것, 앞으로는 매장 브레이크(풀타임만)
    const brk = rec?.in ? recBreak(rec) : (planned ? breakForShift(cfg, d, planned) : null)
    if (planned && !gaveAway && !closed) shifts.push({ ...planned, brk })
    covering.forEach(c => shifts.push(c))
    const past = ds < dateStr(now)
    const today = ds === dateStr(now)
    const st = rec?.in ? dayStatus(rec, planned) : null
    const late = !rec?.in && planned && !gaveAway && !closed && !rec?.excused &&
      (past || (today && now.getHours()*60+now.getMinutes() > toMin(planned.start)))
    return { ds, rec, planned, override, absent, brk, gaveAway, seeking, covering, closed, shifts, past, today, st, missing: late }
  }

  // ── 근무표 고치기 (사장) ──
  // 칸 하나: {start,end} 직접 시간 / {off:true} 휴무 / null 기본 패턴으로 되돌리기. 오늘까지의 날이면 찍힌 기록도 새 근무표로 다시 계산
  async function writePlan(entries) { // entries: [{ d, uid, val }]  uid 없으면 마감 시각
    setBusy(true)
    try {
      const next = { ...plans }
      for (const { d, uid, val } of entries) {
        const ym = ymOfDate(d), dd = pad(d.getDate())
        const field = uid ? { shifts: { [uid]: { [dd]: val ?? deleteField() } } } : { closeAt: { [dd]: val ?? deleteField() } }
        await setDoc(doc(db,'schedule',ym), field, { merge:true })
        const cur = { ...(next[ym]||{}) }
        if (uid) { const sh = { ...(cur.shifts||{}) }, mine = { ...(sh[uid]||{}) }; if (val) mine[dd] = val; else delete mine[dd]; sh[uid] = mine; cur.shifts = sh }
        else { const c = { ...(cur.closeAt||{}) }; if (val) c[dd] = val; else delete c[dd]; cur.closeAt = c }
        next[ym] = cur
      }
      setPlans(next)
      const todayStr = dateStr(new Date())
      const touched = [...new Set(entries.map(e => dateStr(e.d)))].filter(ds => ds <= todayStr)
      for (const ds of touched) {
        const d = new Date(+ds.slice(0,4), +ds.slice(5,7)-1, +ds.slice(8,10))
        await reapplyDay(d, { users: staff, plan: next[ds.slice(0,7)], cfg })
      }
      if (touched.length) setReloadKey(k => k+1)
    } catch(e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  async function saveCell(val) {
    const { uid, ds } = cellEdit
    if (val && !val.off && !val.start) return alert('출근 시각을 넣어 주세요')
    if (val && !val.off && !val.end) val = { start: val.start }
    await writePlan([{ d: new Date(+ds.slice(0,4), +ds.slice(5,7)-1, +ds.slice(8,10)), uid, val }])
    setCellEdit(null)
  }
  // 찍힌 출퇴근 기록 고치기 (근무관리의 기록 수정과 같은 방식: 시간을 바꾸면 근무시간도 다시 계산)
  const recFields = rec => rec?.in ? { hasRec:true, rIn:hm(toDate(rec.in)), rOut: rec.out ? hm(toDate(rec.out)) : '', bStart:rec.breakStart||'', bEnd:rec.breakEnd||'', noBreak:!!rec.noBreak, earlyLeave:!!rec.earlyLeave } : { hasRec:false }
  async function saveRec() {
    const e = cellEdit, ym = e.ds.slice(0,7), dd = e.ds.slice(8,10)
    if (!e.rIn) return alert('출근 시각을 넣어 주세요')
    if ((e.bStart && !e.bEnd) || (!e.bStart && e.bEnd)) return alert('휴게는 시작과 끝을 같이 넣어 주세요')
    setBusy(true)
    try {
      const at = (t, plusDay) => { const [h,m] = t.split(':').map(Number); return new Date(+e.ds.slice(0,4), +e.ds.slice(5,7)-1, +dd + (plusDay?1:0), h, m) }
      const inD = at(e.rIn), outD = e.rOut ? at(e.rOut, e.rOut < e.rIn) : null
      const snap = await getDoc(doc(db,'attendance',ym))
      const orig = (snap.exists() ? snap.data() : {})[e.uid]?.[dd] || {}
      const brkChanged = e.bStart !== (orig.breakStart||'') || e.bEnd !== (orig.breakEnd||'') || !!e.noBreak !== !!orig.noBreak
      const brk = e.noBreak ? { noBreak:true } : e.bStart ? { breakStart:e.bStart, breakEnd:e.bEnd, noBreak:false } : { breakStart:null, breakEnd:null, noBreak:false }
      const rec = { ...orig, in: Timestamp.fromDate(inD), ...(outD ? { out: Timestamp.fromDate(outD) } : {}), ...brk, earlyLeave: !!e.earlyLeave }
      if (!outD) delete rec.out
      await setDoc(doc(db,'attendance',ym), { [e.uid]: { [dd]: { in: rec.in, out: outD ? rec.out : deleteField(), editedByOwner: true, earlyLeave: !!e.earlyLeave, ...(brkChanged ? { editedBreak: true } : {}), ...brk } } }, { merge:true })
      if (outD) await applyRecord(ym, e.uid, dd, rec)
      setCellEdit(null); setReloadKey(k => k+1)
    } catch(err) { console.error(err); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  // '갑자기 빠짐': 근무표는 그대로(예정 근무가 남아 결근으로 잡힘) 두고 schedule/{달}.absent 에 사유만 남김. null 이면 표시 지우기
  async function saveAbsent(val) {
    const { uid, ds } = cellEdit, ym = ds.slice(0,7), dd = ds.slice(8,10)
    setBusy(true)
    try {
      const field = { absent: { [uid]: { [dd]: val ?? deleteField() } } }
      // 이미 '휴무'로 바꿔 둔 칸이면 휴무를 풀어 원래 근무로 되돌림 (그래야 결근으로 잡힘)
      if (val && cellEdit.offOverride) field.shifts = { [uid]: { [dd]: deleteField() } }
      await setDoc(doc(db,'schedule',ym), field, { merge:true })
      setPlans(ps => {
        const cur = { ...(ps[ym] || {}) }
        const ab = { ...(cur.absent || {}) }, mine = { ...(ab[uid] || {}) }
        if (val) mine[dd] = val; else delete mine[dd]
        ab[uid] = mine; cur.absent = ab
        if (val && cellEdit.offOverride) { const sh = { ...(cur.shifts || {}) }, m2 = { ...(sh[uid] || {}) }; delete m2[dd]; sh[uid] = m2; cur.shifts = sh }
        return { ...ps, [ym]: cur }
      })
      setCellEdit(null)
    } catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  // 미리 말한 휴무: 칸을 휴무로 바꾸고 당일 결근 표시는 지움
  async function saveOff() {
    const { uid, ds } = cellEdit, ym = ds.slice(0,7), dd = ds.slice(8,10)
    if (cellEdit.absent) {
      await setDoc(doc(db,'schedule',ym), { absent: { [uid]: { [dd]: deleteField() } } }, { merge:true }).catch(e => console.error(e))
      setPlans(ps => { const cur = { ...(ps[ym] || {}) }, ab = { ...(cur.absent || {}) }, mine = { ...(ab[uid] || {}) }; delete mine[dd]; ab[uid] = mine; cur.absent = ab; return { ...ps, [ym]: cur } })
    }
    await saveCell({ off:true })
  }
  async function saveClose(val) {
    const { ds } = closeEdit
    await writePlan([{ d: new Date(+ds.slice(0,4), +ds.slice(5,7)-1, +ds.slice(8,10)), val }])
    setCloseEdit(null)
  }
  // 임시휴무: 체크리스트의 '임시휴무 설정'과 같은 목록 (전 직원 결근·주휴 계산에 적용)
  async function changeHolidays(change, done) {
    setBusy(true)
    try { setHolidays(await updateHolidays(change)); done?.() }
    catch (e) { console.error(e); alert('저장하지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  function addHoliday() {
    const { startDate, endDate, reason } = holEdit
    if (!startDate || !endDate) return
    if (startDate > endDate) return alert('종료일이 시작일보다 빨라요')
    changeHolidays(list => [...list, { id:'h_'+Date.now(), startDate, endDate, reason: reason.trim() || '임시휴무' }], () => setHolEdit(null))
  }
  function removeHoliday(h) {
    if (!window.confirm(`${h.startDate} ~ ${h.endDate} 임시휴무를 지울까요?`)) return
    changeHolidays(list => list.filter(x => x.id !== h.id))
  }
  // 지난주 근무표에서 직접 넣은 칸(시간·휴무)을 이번 주 같은 요일로 복사
  async function copyLastWeek() {
    const entries = []
    days.forEach((d, i) => {
      const p = prevWeek[i], src = plans[ymOfDate(p)]?.shifts || {}
      for (const u of staff) { const v = src[u.uid]?.[pad(p.getDate())]; if (v) entries.push({ d, uid:u.uid, val:v }) }
    })
    if (!entries.length) return alert('지난주에 직접 넣은 칸이 없어요. (기본 패턴만 쓰는 직원은 매주 자동으로 채워져요)')
    if (!window.confirm(`지난주에 직접 넣은 ${entries.length}칸을 이번 주 같은 요일에 넣을까요? 이번 주에 이미 넣은 같은 칸은 바뀌어요.`)) return
    await writePlan(entries)
  }

  // ── 지금 매장 ──
  const todayD = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const nowMin = now.getHours()*60 + now.getMinutes()
  const todayRows = staff.map(u => ({ u, c: cellOf(u, todayD) }))
    .filter(({c}) => c.shifts.length || c.rec?.in)
    .map(({u,c}) => {
      const s = c.shifts[0], inD = toDate(c.rec?.in), outD = toDate(c.rec?.out)
      let state, color
      if (!seeAtt(u)) {
        if (outD) { state = '퇴근'; color = T.sub }
        else if (inD) { state = '근무 중'; color = T.green }
        else if (c.absent) { state = '오늘 못 와요'; color = T.sub }
        else if (s && !(s.end && nowMin >= endMinOf(s))) { state = `${s.start} 출근 예정`; color = T.sub }
        else { state = '—'; color = T.sub }
        return { u, c, s, state, color, order: s ? toMin(s.start) : 9999 }
      }
      if (outD) { state = `퇴근 ${hm(outD)}`; color = T.sub }
      else if (c.absent && !inD) { state = '당일 결근 (오늘 못 와요)'; color = T.red }
      else if (inD) { state = `근무 중 · ${hm(inD)} 출근${c.st?.late ? ` (지각 ${c.st.late}분)` : ''}`; color = c.st?.late ? T.red : T.green }
      else if (s && s.end && nowMin >= endMinOf(s)) { state = '안 왔어요 (결근)'; color = T.red }
      else if (s && nowMin > toMin(s.start)) { state = `아직 안 옴 · ${nowMin - toMin(s.start)}분 지남`; color = T.red }
      else if (s) { state = `${s.start} 출근 예정`; color = T.sub }
      else { state = '—'; color = T.sub }
      return { u, c, s, state, color, order: s ? toMin(s.start) : 9999 }
    }).sort((a,b) => a.order - b.order)
  const inNow = todayRows.filter(r => r.c.rec?.in && !r.c.rec?.out).length
  const plannedNow = todayRows.filter(r => r.s && toMin(r.s.start) <= nowMin && nowMin < endMinOf(r.s)).length

  // ── 이번 주 근무표 ──
  const showSun = staff.some(u => week[6] && cellOf(u, week[6]).shifts.length)
  const days = showSun ? week : week.slice(0,6)
  // 사장은 모든 직원 (유동 근무자 칸을 채우려면), 직원은 이번 주에 근무가 있는 사람만
  const rows = isOwner ? staff : staff.filter(u => days.some(d => { const c = cellOf(u, d); return c.planned || c.shifts.length || c.rec?.in }))
  // 시간대별 인원: 예정(대타 반영) 기준, 한 시간 칸에 걸쳐 있으면 1명
  let hFrom = 24, hTo = 0
  const shiftsByDay = days.map(d => rows.flatMap(u => cellOf(u, d).shifts))
  shiftsByDay.flat().forEach(s => { hFrom = Math.min(hFrom, Math.floor(toMin(s.start)/60)); hTo = Math.max(hTo, Math.ceil(endMinOf(s)/60)) })
  const hours = hTo > hFrom ? Array.from({length:hTo-hFrom}, (_,i)=>hFrom+i) : []
  // 그 시간 칸에 근무하는 분이 있으면 1명 (브레이크로 그 시간 전체를 쉬면 빼고)
  const ov = (a0,a1,b0,b1) => Math.max(0, Math.min(a1,b1) - Math.max(a0,b0))
  const countAt = (list, h) => list.filter(s => {
    const a = toMin(s.start), b = endMinOf(s), h0 = h*60, h1 = h0+60
    const work = ov(a, b, h0, h1), rest = s.brk ? ov(Math.max(a, toMin(s.brk.start)), Math.min(b, toMin(s.brk.end)), h0, h1) : 0
    return work - rest > 0
  }).length
  const maxCount = Math.max(1, ...hours.flatMap(h => shiftsByDay.map(l => countAt(l, h))))

  const weekLabel = `${monday.getMonth()+1}월 ${monday.getDate()}일 ~ ${days[days.length-1].getMonth()+1}월 ${days[days.length-1].getDate()}일`

  return (
    <AstryxPage>
    <VStack gap={4} maxWidth={1100}>
      <PageHeader title="스케쥴" right={<>
        <Button size="sm" label="이전 주" onClick={()=>goWeek(weekOffset-1)}/>
        <Button size="sm" label="이번 주" variant={weekOffset===0 ? 'primary' : 'secondary'} onClick={()=>goWeek(0)}/>
        <Button size="sm" label="다음 주" onClick={()=>goWeek(weekOffset+1)}/>
      </>}/>

      <Legacy><style>{ST_CSS}</style></Legacy>
      {/* 사장: 가입 승인 대기 */}
      {isOwner && pending.length>0 && (
        <LedgerCard title={`가입 승인 대기 ${pending.length}명`}>
          {pending.map(u=><PendingCard key={u.uid} u={u} onApprove={approveUser} onReject={rejectUser}/>)}
        </LedgerCard>
      )}

      {loading ? <Text color="secondary">불러오는 중...</Text> : <>
        {/* 지금 매장: 사람마다 상태 점 + 오늘 하루 막대 (점선 = 예정, 진한 막대 = 실제 근무, 빨간 선 = 지금) */}
        <LedgerCard title={`지금 매장 · ${hm(now)}`} right={<Text type="supporting" color="secondary">{closedOf(todayD) ? (holidayOf(dateStr(todayD))?.reason || '오늘은 휴무일') : `지금 근무 예정 ${plannedNow}명 · 출근해 있는 사람 ${inNow}명`}</Text>}>
          {todayRows.length === 0 ? <Text color="secondary">오늘 근무 예정인 사람이 없어요</Text> :
            (() => {
              // 오늘 하루 막대의 눈금: 가장 이른 출근 ~ 가장 늦은 퇴근(예정) 시각
              const minOf = d => d.getHours()*60 + d.getMinutes()
              let a0 = 24*60, a1 = 0
              todayRows.forEach(({u, s, c}) => {
                if (s) { a0 = Math.min(a0, toMin(s.start)); a1 = Math.max(a1, endMinOf(s)) }
                if (!seeAtt(u)) return
                const i = toDate(c.rec?.in), o = toDate(c.rec?.out)
                if (i && !isNaN(i)) a0 = Math.min(a0, minOf(i))
                if (o && !isNaN(o)) a1 = Math.max(a1, minOf(o))
              })
              a0 = Math.floor(a0/60)*60; a1 = Math.max(a0 + 60, Math.ceil(a1/60)*60)
              const pct = m => `${Math.min(100, Math.max(0, (m - a0) / (a1 - a0) * 100))}%`
              const wid = (m0, m1) => `${Math.max(0.8, Math.min(100, (Math.min(m1, a1) - Math.max(m0, a0)) / (a1 - a0) * 100))}%`
              const showNow = !closedOf(todayD) && nowMin >= a0 && nowMin <= a1
              return <>
                <List hasDividers edge="flush">
                  {todayRows.map(({u, s, state, c}, i) => {
                    const inD = toDate(c.rec?.in), outD = toDate(c.rec?.out), see = seeAtt(u)
                    const working = inD && !outD, late = see && !inD && s && nowMin > toMin(s.start) && !c.absent
                    const bad = see && (late || c.st?.late)
                    return (
                      <ListItem key={u.uid} align="start"
                        startContent={<StatusDot variant={outD ? 'neutral' : working ? 'success' : late ? 'error' : 'neutral'} label={outD ? '퇴근' : working ? '근무 중' : late ? '아직 안 옴' : '출근 예정'} isPulsing={!!(working || late)}/>}
                        label={<HStack gap={2} vAlign="center" wrap="wrap"><Text weight="bold">{u.name}</Text><Text type="supporting" color="secondary" hasTabularNumbers>{s ? `${s.start}~${s.end||''}` : '예정 없음'}{c.covering.length ? ` (${nameOf(c.covering[0].for)} 대타)` : ''}</Text></HStack>}
                        endContent={<Text weight="bold" color={bad ? 'accent' : 'secondary'} hasTabularNumbers>{state}</Text>}
                        description={
                          <Legacy>
                            <div aria-hidden="true" style={{position:'relative', height:8, borderRadius:4, background:'var(--color-background-muted)', marginTop:6}}>
                              {s && <span className="st-grow" style={{position:'absolute', top:0, bottom:0, left:pct(toMin(s.start)), width:wid(toMin(s.start), endMinOf(s)), borderRadius:4,
                                background:'rgba(var(--hk-accent-rgb),.16)', border:'1px dashed rgba(var(--hk-accent-rgb),.45)', boxSizing:'border-box', animationDelay:`${i*50}ms`}}/>}
                              {inD && see && <span className="st-grow" style={{position:'absolute', top:1, bottom:1, left:pct(minOf(inD)), width:wid(minOf(inD), outD ? minOf(outD) : nowMin), borderRadius:3,
                                background: outD ? T.faint : T.green, animationDelay:`${120 + i*50}ms`}}/>}
                              {showNow && <span className="st-now" style={{position:'absolute', top:-3, bottom:-3, left:pct(nowMin), width:2, marginLeft:-1, borderRadius:1, background:T.accent}}/>}
                            </div>
                          </Legacy>}/>
                    )
                  })}
                </List>
                <HStack hAlign="between">
                  <Text type="supporting" color="secondary" hasTabularNumbers>{a0/60}시</Text>
                  {showNow && <Text type="supporting" color="accent">지금 {hm(now)} · 점선 = 예정, 진한 막대 = 실제 근무</Text>}
                  <Text type="supporting" color="secondary" hasTabularNumbers>{a1/60}시</Text>
                </HStack>
              </>
            })()}
        </LedgerCard>

        {/* 이번 주 근무표 (Astryx 표): 사장님은 칸을 눌러 그날 시간·휴무를 바꿈. 고치는 칸·일정·마감 입력은 아직 예전 입력칸 */}
        <LedgerCard title={`${weekOffset===0 ? '이번 주' : weekOffset===1 ? '다음 주' : weekOffset===-1 ? '지난주' : ''} 근무표 · ${weekLabel}`}
          right={isOwner ? <>
            <Text type="supporting" color="secondary">칸을 눌러 그날 시간·휴무를 바꿔요 (파란 글씨 = 직접 넣은 칸)</Text>
            <Button size="sm" label="지난주와 같게" isDisabled={busy} onClick={copyLastWeek}/>
            <Button size="sm" label="임시휴무" onClick={()=>{ const t = dateStr(new Date()); setHolEdit({ startDate:t, endDate:t, reason:'' }) }}/>
          </> : <Text type="supporting" color="secondary">대타·임시휴무 반영, 지난 날은 실제 출퇴근</Text>}>
          {rows.length === 0 ? <Text color="secondary">인원관리에서 직원별 요일 출퇴근 예정 시각을 넣으면 근무표가 만들어져요</Text> : (() => {
            const showClose = isOwner || days.some(d => plans[ymOfDate(d)]?.closeAt?.[pad(d.getDate())])
            const data = [{ id:'_event', kind:'event' }, ...(showClose ? [{ id:'_close', kind:'close' }] : []), ...rows.map(u => ({ id:u.uid, kind:'user', u })), { id:'_count', kind:'count' }]
            const cellOfDay = (row, d, i) => {
              const ds = dateStr(d)
              if (row.kind === 'event') {
                const ev = events[ds.slice(0,7)]?.[ds.slice(8,10)], hol = holidayOf(ds)
                return <VStack gap={1}>
                  {hol && <Text type="supporting" weight="bold" color="secondary">{hol.reason || '임시휴무'}</Text>}
                  {!hol && d.getDay()===0 && <Text type="supporting" color="secondary">휴무</Text>}
                  {editDay === ds
                    ? <VStack gap={1}>
                        <TextInput label="일정" isLabelHidden size="sm" hasAutoFocus placeholder="일정" value={evText} onChange={v=>setEvText(v)} onEnter={()=>saveEvent(ds, evText.trim())}/>
                        <HStack gap={1} wrap="wrap" hAlign="center">
                          <Button size="sm" variant="primary" label="저장" onClick={()=>saveEvent(ds, evText.trim())}/>
                          <Button size="sm" variant="ghost" label="취소" onClick={()=>setEditDay(null)}/>
                        </HStack>
                      </VStack>
                    : ev ? (isOwner ? <Button size="sm" variant="ghost" label={ev} onClick={()=>{ setEvText(ev); setEditDay(ds) }}/> : <Text type="supporting" weight="bold" color="accent">{ev}</Text>)
                    : isOwner && <Button size="sm" variant="ghost" label="+ 일정" onClick={()=>{ setEvText(''); setEditDay(ds) }}/>}
                </VStack>
              }
              if (row.kind === 'close') {
                const close = plans[ds.slice(0,7)]?.closeAt?.[ds.slice(8,10)]
                return close ? (isOwner ? <Button size="sm" variant="ghost" label={`${close} 마감`} onClick={()=>setCloseEdit({ ds, time:close, had:true })}/> : <Text type="supporting" weight="bold" color="accent">{close} 마감</Text>)
                  : isOwner && !closedOf(d) ? <Button size="sm" variant="ghost" label="+ 마감" onClick={()=>setCloseEdit({ ds, time:'20:00' })}/> : null
              }
              if (row.kind === 'count') { const l = shiftsByDay[i]; return <Text weight="bold" hasTabularNumbers>{l.length ? `${l.length}명` : ''}</Text> }
              const u = row.u, c = cellOf(u, d)
              const inD = toDate(c.rec?.in), outD = toDate(c.rec?.out), see = seeAtt(u)
              if (c.closed) return <Text type="supporting" color="secondary">—</Text>
              const body = (
                <VStack gap={0}>
                  {c.override?.off && !c.rec?.in && <Text type="supporting" color="secondary">휴무</Text>}
                  {c.planned && <Text weight="semibold" hasTabularNumbers hasStrikethrough={!!c.gaveAway} color={c.gaveAway ? 'secondary' : c.override && !c.rec?.in ? 'accent' : 'primary'}>{c.planned.start}~{c.planned.end||''}{c.planned.cut ? ' (마감)' : ''}</Text>}
                  {c.brk && c.planned && !c.gaveAway && <Text type="supporting" color="secondary" hasTabularNumbers>휴게 {c.brk.start}~{c.brk.end}</Text>}
                  {c.gaveAway && <Text type="supporting" color="secondary">대타 {nameOf(c.gaveAway.confirmedUid)}</Text>}
                  {c.seeking && !c.gaveAway && !c.past && <Badge variant="warning" label="대타 구하는 중"/>}
                  {c.covering.map((v,k) => <Text key={k} type="supporting" weight="semibold" hasTabularNumbers>{v.start}~{v.end} {nameOf(v.for)} 대신</Text>)}
                  {inD && see && <Text type="supporting" hasTabularNumbers color={c.st?.late || c.st?.leftEarly ? 'accent' : 'secondary'}>{hm(inD)}~{outD ? hm(outD) : ''}{c.st?.late ? ` 지각${c.st.late}분` : ''}{c.st?.leftEarly ? ' 조퇴' : ''}</Text>}
                  {!see ? null : c.absent && !c.rec?.in ? <Badge variant="error" label="당일 결근"/> : c.missing && <Text type="supporting" weight="bold" color="accent">{c.past ? '결근' : '아직 안 옴'}</Text>}
                  {isOwner && c.absent?.reason && !c.rec?.in && <Text type="supporting" color="secondary">{c.absent.reason}</Text>}
                  {!c.planned && !c.override?.off && !c.covering.length && !inD && <Text color="secondary">{isOwner ? '+' : '·'}</Text>}
                </VStack>
              )
              return isOwner
                ? <ClickableCard label={`${u.name} ${d.getMonth()+1}/${d.getDate()} 시간 바꾸기`} variant="transparent" padding={1}
                    onClick={()=>setCellEdit({ uid:u.uid, ds:c.ds, start:c.planned?.start || '', end:c.planned?.end || '', override:!!c.override, offOverride:!!c.override?.off, absent:c.absent, ...recFields(c.rec) })}>{body}</ClickableCard>
                : body
            }
            return (
              <VStack key={`w${weekOffset}`} gap={0} isScrollable>
                <Table data={data} idKey="id" density="compact" dividers="grid" verticalAlign="top" columns={[
                  { key:'name', header:'이름', width:84, renderCell: r => <Text weight="bold" color={r.kind === 'user' ? 'primary' : 'secondary'}>{r.kind === 'event' ? '매장 일정' : r.kind === 'close' ? '일찍 마감' : r.kind === 'count' ? '근무 인원' : r.u.name}</Text> },
                  ...days.map((d, i) => {
                    const isToday = dateStr(d) === dateStr(now)
                    return { key:dateStr(d), header:`${DAYS_KR[d.getDay()]} ${d.getMonth()+1}/${d.getDate()}${isToday ? ' 오늘' : ''}`, width:110, renderCell: r => cellOfDay(r, d, i) }
                  }),
                ]}/>
              </VStack>
            )
          })()}
        </LedgerCard>

        {cellEdit && (
          <Dialog isOpen onOpenChange={o => { if (!o) setCellEdit(null) }} width={360}>
            <DialogLayout header={<DialogHeader title={`${nameOf(cellEdit.uid)} · ${dayLabel(cellEdit.ds)}`} onOpenChange={o => { if (!o) setCellEdit(null) }}/>}
              content={<LayoutContent padding={0}>
            <VStack gap={3} padding={4}>
              {cellEdit.hasRec && <>
                <Text weight="bold">찍힌 출퇴근</Text>
                <VStack gap={1}><Text type="label">출근</Text><TimeSelect value={cellEdit.rIn} onChange={v=>setCellEdit(x=>({...x,rIn:v}))} label="실제 출근" step={1} allHours/></VStack>
                <VStack gap={1}><Text type="label">퇴근</Text><TimeSelect value={cellEdit.rOut} onChange={v=>setCellEdit(x=>({...x,rOut:v}))} label="실제 퇴근" step={1} allHours clearable/></VStack>
                <VStack gap={1}><Text type="label">휴게 (없으면 비워 두기)</Text>
                  <HStack gap={1} vAlign="center" wrap="wrap">
                    <TimeSelect value={cellEdit.bStart} onChange={v=>setCellEdit(x=>({...x,bStart:v,noBreak:false}))} label="휴게 시작" step={1} allHours clearable/>
                    <Text>~</Text>
                    <TimeSelect value={cellEdit.bEnd} onChange={v=>setCellEdit(x=>({...x,bEnd:v,noBreak:false}))} label="휴게 끝" step={1} allHours clearable/>
                  </HStack>
                </VStack>
                <HStack gap={3} wrap="wrap">
                  <CheckboxInput label="못 쉼" value={!!cellEdit.noBreak} onChange={v=>setCellEdit(x=>({...x,noBreak:v}))}/>
                  <CheckboxInput label="조퇴" value={!!cellEdit.earlyLeave} onChange={v=>setCellEdit(x=>({...x,earlyLeave:v}))}/>
                </HStack>
                <HStack gap={2}><Button variant="primary" label="출퇴근 기록 저장" isDisabled={busy} onClick={saveRec}/></HStack>
                <Text type="supporting" color="secondary">저장하면 근무관리의 그날 근무시간도 다시 계산돼요. 일찍 온 시간 인정은 근무관리에서 정해요.</Text>
                <Text weight="bold">예정 시간</Text>
              </>}
              <VStack gap={1}><Text type="label">출근</Text><TimeSelect value={cellEdit.start} onChange={v=>setCellEdit(x=>({...x,start:v}))} label="출근 예정"/></VStack>
              <VStack gap={1}><Text type="label">퇴근 (선택)</Text><TimeSelect value={cellEdit.end} onChange={v=>setCellEdit(x=>({...x,end:v}))} label="퇴근 예정" clearable/></VStack>
              <HStack gap={2} wrap="wrap">
                <Button variant="primary" label="저장" isDisabled={busy} onClick={()=>{ if(!cellEdit.start) return alert('출근 시각을 골라주세요'); saveCell({ start:cellEdit.start, end:cellEdit.end || null }) }}/>
                <Button label="휴무" isDisabled={busy} onClick={()=>{ if (cellEdit.ds <= dateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate()+1))) setCellEdit(x=>({...x, askOff:true, reason:x.absent?.reason || ''})); else saveCell({ off:true }) }}/>
                {cellEdit.override && <Button label="기본으로" isDisabled={busy} onClick={()=>saveCell(null)}/>}
                <Button variant="ghost" label="취소" onClick={()=>setCellEdit(null)}/>
              </HStack>
              {cellEdit.askOff && (
                <Card variant="muted">
                  <VStack gap={2}>
                    <Text weight="bold">미리 말한 휴무인가요, 갑자기 빠진 건가요?</Text>
                    <Text type="supporting" color="secondary">미리 말한 휴무는 쉬는 날로 바뀌어 개근이 유지돼요. 갑자기 빠진 건 근무를 그대로 두어 결근으로 남고, 이번 달 개근이 아니게 돼요.</Text>
                    <HStack><Button label="미리 말한 휴무 (개근 유지)" isDisabled={busy} onClick={()=>saveOff()}/></HStack>
                    <TextInput label="빠진 사유" isOptional placeholder="개인 사정, 아파서 등" value={cellEdit.reason || ''} onChange={v=>setCellEdit(x=>({...x, reason:v}))}/>
                    <HStack gap={2} wrap="wrap">
                      <Button variant="primary" label="갑자기 빠짐 (결근으로 남김)" isDisabled={busy} onClick={()=>saveAbsent({ reason:(cellEdit.reason || '').trim(), at:new Date().toISOString() })}/>
                      <Button variant="ghost" label="돌아가기" onClick={()=>setCellEdit(x=>({...x, askOff:false}))}/>
                    </HStack>
                    <Text type="supporting" color="secondary">사정을 봐주고 싶으면 나중에 근무관리 → 출퇴근에서 그날을 '결근 아님'으로 바꾸면 돼요.</Text>
                  </VStack>
                </Card>
              )}
              {cellEdit.absent && !cellEdit.askOff && (
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge variant="error" label="당일 결근으로 표시됨"/>
                  {cellEdit.absent.reason && <Text type="supporting" color="secondary">{cellEdit.absent.reason}</Text>}
                  <Button size="sm" variant="ghost" label="표시 지우기" isDisabled={busy} onClick={()=>saveAbsent(null)}/>
                </HStack>
              )}
            </VStack>
              </LayoutContent>}/>
          </Dialog>
        )}
        {holEdit && (
          <Dialog isOpen onOpenChange={o => { if (!o) setHolEdit(null) }} width={400}>
            <DialogLayout header={<DialogHeader title="임시휴무" onOpenChange={o => { if (!o) setHolEdit(null) }}/>}
              content={<LayoutContent padding={0}><VStack gap={3} padding={4}>
              <Text type="supporting" color="secondary">가게가 문을 닫는 날이에요. 전 직원이 결근으로 잡히지 않고, 주휴에서도 빠진 날로 보지 않아요.</Text>
              <DateInput label="시작일" value={holEdit.startDate} onChange={v=>setHolEdit(h=>({ ...h, startDate:v||'', endDate: h.endDate < (v||'') ? v : h.endDate }))}/>
              <DateInput label="종료일" value={holEdit.endDate} onChange={v=>setHolEdit(h=>({ ...h, endDate:v||'' }))}/>
              <TextInput label="사유" placeholder="예: 추석 연휴" value={holEdit.reason} onChange={v=>setHolEdit(h=>({ ...h, reason:v }))}/>
              <HStack gap={2}><Button variant="primary" label="등록" isDisabled={busy || !holEdit.startDate || !holEdit.endDate} onClick={addHoliday}/></HStack>
              {holidays.length > 0 && (
                <List hasDividers edge="flush">
                  {[...holidays].sort((a,b)=>b.startDate.localeCompare(a.startDate)).map(h => (
                    <ListItem key={h.id} label={<Text hasTabularNumbers>{h.startDate === h.endDate ? h.startDate : `${h.startDate} ~ ${h.endDate}`}</Text>} description={h.reason}
                      endContent={<Button size="sm" variant="ghost" label="삭제" isDisabled={busy} onClick={()=>removeHoliday(h)}/>}/>
                  ))}
                </List>
              )}
            </VStack></LayoutContent>}/>
          </Dialog>
        )}
        {closeEdit && (
          <Dialog isOpen onOpenChange={o => { if (!o) setCloseEdit(null) }} width={360}>
            <DialogLayout header={<DialogHeader title={`일찍 마감 · ${dayLabel(closeEdit.ds)}`} onOpenChange={o => { if (!o) setCloseEdit(null) }}/>}
              content={<LayoutContent padding={0}>
            <VStack gap={3} padding={4}>
              <VStack gap={1}><Text type="label">마감 시각</Text><TimeSelect value={closeEdit.time} onChange={v=>setCloseEdit(c=>({...c,time:v}))} label="마감 시각"/></VStack>
              <HStack gap={2} wrap="wrap">
                <Button variant="primary" label="저장" isDisabled={busy || !closeEdit.time} onClick={()=>saveClose(closeEdit.time)}/>
                {closeEdit.had && <Button label="지우기" isDisabled={busy} onClick={()=>saveClose(null)}/>}
                <Button variant="ghost" label="취소" onClick={()=>setCloseEdit(null)}/>
              </HStack>
            </VStack>
              </LayoutContent>}/>
          </Dialog>
        )}

        {/* 시간대별 인원 (예정 기준, 대타 반영. 진할수록 사람이 많음) */}
        {hours.length > 0 && (
          <LedgerCard title="시간대별 인원" right={<Text type="supporting" color="secondary">예정 기준 (대타 반영). 진할수록 사람이 많아요</Text>}>
            <Table key={`h${weekOffset}`} data={hours.map(h => ({ h }))} idKey="h" density="compact" columns={[
              { key:'h', header:'시간', width:64, renderCell: r => <Text color="secondary" hasTabularNumbers>{r.h}시</Text> },
              ...days.map((d, i) => ({ key:dateStr(d), header:`${DAYS_KR[d.getDay()]} ${d.getMonth()+1}/${d.getDate()}`, align:'center', renderCell: r => {
                const n = countAt(shiftsByDay[i], r.h)
                return n > 0 && <Legacy><div className="st-pop" style={{animationDelay:`${i*70 + (r.h - hours[0])*25}ms`, borderRadius:6, padding:'3px 0', fontWeight:700, textAlign:'center',
                  color: n/maxCount > 0.6 ? 'var(--color-on-accent)' : 'var(--color-text-primary)', background:`rgba(var(--hk-accent-rgb),${0.12 + 0.68*n/maxCount})`}}>{n}</div></Legacy>
              } })),
            ]}/>
          </LedgerCard>
        )}
      </>}
    </VStack>
    </AstryxPage>
  )
}
