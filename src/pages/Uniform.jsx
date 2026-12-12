// 유니폼 불출대장 (/uniform): 사장님·매장 계정이 직원에게 준 유니폼을 적고, 직원이 '받았어요'로 확인
//  uniforms/{id} = { date, uid, name, item:'apron'|'short'|'long', size, qty, reason, memo,
//                    by, byUid, at, receivedAt, returnedDate, returnedBy }
//  한 번에 여러 품목을 주면 품목마다 문서 하나. 돈은 안 받음 (기본 지급)
//  직원은 자기 것만 보고 '받았어요' (receivedAt만 바꿀 수 있음, 규칙 참고). 출퇴근 화면에도 알림
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { collection, doc, getDocs, query, where, writeBatch, updateDoc, deleteDoc } from 'firebase/firestore'
import { useAuth } from '../AuthContext'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Banner } from '@astryxdesign/core/Banner'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { Selector } from '@astryxdesign/core/Selector'
import { List, ListItem } from '@astryxdesign/core/List'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { AstryxPage, PageHeader, LedgerCard } from '../astryx/AstryxPage'
import PillTabs from '../astryx/PillTabs'
import { UNIFORM_ITEMS, uniformLabel } from '../lib/uniform'

const pad = n => String(n).padStart(2, '0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const todayStr = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}` }
const dateLabel = s => { const d = new Date(`${s}T00:00:00`); return `${d.getMonth()+1}/${d.getDate()} (${DAYS_KR[d.getDay()]})` }
const REASONS = ['입사', '교체', '추가', '분실']
const sortNew = (a, b) => (`${b.date} ${b.at}` < `${a.date} ${a.at}` ? -1 : 1)

const emptyRows = () => Object.fromEntries(UNIFORM_ITEMS.map(it => [it.key, { qty: 0, size: it.sizes ? 'L' : '' }]))
const emptyForm = () => ({ date: todayStr(), uid: '', reason: '입사', memo: '', rows: emptyRows() })

export default function Uniform() {
  const { user, userData, isOwner, isStore } = useAuth()
  const canIssue = isOwner || isStore
  const [list, setList] = useState(null)
  const [staff, setStaff] = useState([])
  const [err, setErr] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState('wait')
  const [ed, setEd] = useState(null)   // 고치는 중인 기록 { id, date, item, size, qty, reason, memo }
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const setRow = (k, patch) => setForm(f => ({ ...f, rows: { ...f.rows, [k]: { ...f.rows[k], ...patch } } }))

  const fetchAll = () => Promise.all([
    getDocs(canIssue ? collection(db, 'uniforms') : query(collection(db, 'uniforms'), where('uid', '==', user?.uid || '-'))),
    canIssue ? getDocs(collection(db, 'users')) : Promise.resolve(null),
  ]).then(([s, us]) => ({
    list: s.docs.map(d => ({ id: d.id, ...d.data() })).sort(sortNew),
    staff: us ? us.docs.map(d => ({ uid: d.id, ...d.data() }))
      .filter(u => (u.role || 'staff') === 'staff' && !['pending', 'rejected', 'retired'].includes(u.status))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '')) : [],
    err: '',
  })).catch(e => { console.error(e); return { list: [], staff: [], err: '유니폼 기록을 못 불러왔어요. 권한(규칙)을 확인해 주세요.' } })
  const apply = r => { setList(r.list); setStaff(r.staff); setErr(r.err) }
  const load = () => fetchAll().then(apply)
  useEffect(() => { fetchAll().then(apply) }, [user?.uid, canIssue]) // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    const who = staff.find(s => s.uid === form.uid)
    if (!who) return alert('받는 직원을 골라 주세요')
    const picked = UNIFORM_ITEMS.filter(it => form.rows[it.key].qty > 0)
    if (!picked.length) return alert('줄 유니폼 개수를 넣어 주세요')
    setSaving(true)
    try {
      const b = writeBatch(db), at = new Date().toISOString()
      picked.forEach((it, i) => {
        const r = form.rows[it.key]
        b.set(doc(db, 'uniforms', `${Date.now()}-${i}`), {
          date: form.date || todayStr(), uid: who.uid, name: who.name || '', item: it.key, size: r.size || '', qty: r.qty,
          reason: form.reason, memo: form.memo.trim(), by: isStore ? '매장' : (userData?.name || '사장님'), byUid: user?.uid || '', at,
          receivedAt: '', returnedDate: '', returnedBy: '',
        })
      })
      await b.commit()
      setForm(emptyForm()); setTab('wait'); await load()
    } catch (e) { console.error(e); alert('저장하지 못했어요: ' + (e.code || e.message)) }
    setSaving(false)
  }

  async function receive(r) {
    try { await updateDoc(doc(db, 'uniforms', r.id), { receivedAt: new Date().toISOString() }); await load() }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  async function giveBack(r, undo) {
    if (!undo && !confirm(`${r.name} 님의 ${uniformLabel(r)}을(를) 반납받았나요?`)) return
    try {
      await updateDoc(doc(db, 'uniforms', r.id), undo ? { returnedDate: '', returnedBy: '' } : { returnedDate: todayStr(), returnedBy: isStore ? '매장' : (userData?.name || '사장님') })
      await load()
    } catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  async function saveEdit() {
    if (!(ed.qty > 0)) return alert('개수는 1 이상이어야 해요. 없애려면 삭제를 눌러 주세요')
    try {
      await updateDoc(doc(db, 'uniforms', ed.id), { date: ed.date || todayStr(), item: ed.item, size: ed.size || '', qty: ed.qty, reason: ed.reason, memo: (ed.memo || '').trim(),
        editedBy: isStore ? '매장' : (userData?.name || '사장님'), editedAt: new Date().toISOString() })
      setEd(null); await load()
    } catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  async function remove(r) {
    if (!confirm(`${r.name} 님 ${uniformLabel(r)} 기록을 지울까요?`)) return
    try { await deleteDoc(doc(db, 'uniforms', r.id)); await load() }
    catch (e) { alert('지우지 못했어요: ' + (e.code || e.message)) }
  }

  const all = list || []
  const waiting = all.filter(r => !r.receivedAt && !r.returnedDate)
  const holding = all.filter(r => !r.returnedDate)
  const byPerson = Object.values(holding.reduce((m, r) => {
    const p = m[r.uid] || (m[r.uid] = { uid: r.uid, name: r.name, items: {} })
    const k = uniformLabel({ ...r, qty: 0 })
    p.items[k] = (p.items[k] || 0) + (+r.qty || 0)
    return m
  }, {})).sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  const shown = tab === 'wait' ? waiting : tab === 'returned' ? all.filter(r => r.returnedDate) : all
  const total = UNIFORM_ITEMS.reduce((s, it) => s + form.rows[it.key].qty, 0)

  const row = r => (
    <ListItem key={r.id} align="start"
      label={<HStack gap={2} vAlign="center" wrap="wrap">
        {canIssue && <Text weight="bold">{r.name}</Text>}
        <Text weight={canIssue ? 'normal' : 'bold'}>{uniformLabel(r)}</Text>
        <Badge label={r.reason}/>
        {r.returnedDate ? <Badge variant="neutral" label="반납함"/> : r.receivedAt ? <Badge variant="success" label="받음 확인"/> : <Badge variant="warning" label="확인 대기"/>}
      </HStack>}
      description={<VStack gap={1}>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {dateLabel(r.date)} 불출 · {r.by}{r.receivedAt ? ` · ${dateLabel(r.receivedAt.slice(0, 10))} 받음` : ''}{r.returnedDate ? ` · ${dateLabel(r.returnedDate)} 반납 (${r.returnedBy})` : ''}
        </Text>
        {r.memo && <Text type="supporting">{r.memo}</Text>}
        {ed?.id === r.id && (() => {
          const it = UNIFORM_ITEMS.find(x => x.key === ed.item) || UNIFORM_ITEMS[0]
          const se = p => setEd(e => ({ ...e, ...p }))
          return (
            <Card variant="muted" padding={3}>
              <VStack gap={2}>
                <DateInput label="준 날짜" value={ed.date} onChange={v => se({ date: v || todayStr() })}/>
                <HStack gap={1} wrap="wrap">
                  {UNIFORM_ITEMS.map(x => <Button key={x.key} size="sm" variant={ed.item === x.key ? 'primary' : 'secondary'} label={x.label} onClick={() => se({ item: x.key, size: x.sizes ? (x.sizes.includes(ed.size) ? ed.size : 'L') : '' })}/>)}
                </HStack>
                {it.sizes && <HStack gap={1} wrap="wrap">{it.sizes.map(sz => <Button key={sz} size="sm" variant={ed.size === sz ? 'primary' : 'secondary'} label={sz} onClick={() => se({ size: sz })}/>)}</HStack>}
                <HStack gap={1} vAlign="center">
                  <Button size="sm" label="−" isDisabled={ed.qty <= 1} onClick={() => se({ qty: ed.qty - 1 })}/>
                  <Text weight="bold" hasTabularNumbers>{ed.qty}{it.unit}</Text>
                  <Button size="sm" label="+" onClick={() => se({ qty: ed.qty + 1 })}/>
                </HStack>
                <HStack gap={1} wrap="wrap">{REASONS.map(x => <Button key={x} size="sm" variant={ed.reason === x ? 'primary' : 'secondary'} label={x} onClick={() => se({ reason: x })}/>)}</HStack>
                <TextInput label="메모 (선택)" value={ed.memo || ''} onChange={v => se({ memo: v })}/>
                <HStack gap={2}>
                  <Button size="sm" variant="primary" label="저장" onClick={saveEdit}/>
                  <Button size="sm" variant="ghost" label="취소" onClick={() => setEd(null)}/>
                </HStack>
              </VStack>
            </Card>
          )
        })()}
      </VStack>}
      endContent={<HStack gap={1} wrap="wrap" hAlign="end">
        {!canIssue && !r.receivedAt && !r.returnedDate && <Button size="sm" variant="primary" label="받았어요" onClick={() => receive(r)}/>}
        {canIssue && !r.returnedDate && <Button size="sm" label="반납받음" onClick={() => giveBack(r)}/>}
        {canIssue && r.returnedDate && <Button size="sm" variant="ghost" label="반납 취소" onClick={() => giveBack(r, true)}/>}
        {canIssue && ed?.id !== r.id && <Button size="sm" variant="ghost" label="수정" onClick={() => setEd({ id: r.id, date: r.date, item: r.item, size: r.size || '', qty: +r.qty || 1, reason: r.reason || '추가', memo: r.memo || '' })}/>}
        {canIssue && <Button size="sm" variant="ghost" label="삭제" onClick={() => remove(r)}/>}
      </HStack>}/>
  )

  return (
    <AstryxPage>
      <VStack gap={4}>
        <PageHeader title="유니폼" sub={canIssue ? '직원에게 준 앞치마·티셔츠를 적어 두고, 직원이 받았는지 확인해요' : '매장에서 받은 유니폼이에요. 받았으면 확인을 눌러 주세요'}/>
        {err && <Banner status="error" title={err}/>}

        {canIssue && (
          <LedgerCard title="유니폼 주기">
            <VStack gap={3}>
              <HStack gap={3} wrap="wrap" vAlign="end">
                <DateInput label="준 날짜" value={form.date} onChange={v => set({ date: v || todayStr() })}/>
                <Selector label="받는 직원" value={form.uid} onChange={v => set({ uid: v || '' })}
                  options={[{ value: '', label: '직원 고르기' }, ...staff.map(s => ({ value: s.uid, label: s.name || '(이름 없음)' }))]}/>
              </HStack>
              <VStack gap={2}>
                {UNIFORM_ITEMS.map(it => {
                  const r = form.rows[it.key]
                  return (
                    <Card key={it.key} variant="muted" padding={3}>
                      <HStack gap={3} vAlign="center" wrap="wrap" hAlign="between">
                        <Text weight="bold">{it.label}</Text>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          {it.sizes && (
                            <HStack gap={1}>
                              {it.sizes.map(sz => <Button key={sz} size="sm" variant={r.size === sz ? 'primary' : 'secondary'} label={sz} onClick={() => setRow(it.key, { size: sz })}/>)}
                            </HStack>
                          )}
                          <HStack gap={1} vAlign="center">
                            <Button size="sm" label="−" isDisabled={r.qty <= 0} onClick={() => setRow(it.key, { qty: r.qty - 1 })}/>
                            <Text weight="bold" hasTabularNumbers>{r.qty}{it.unit}</Text>
                            <Button size="sm" label="+" onClick={() => setRow(it.key, { qty: r.qty + 1 })}/>
                          </HStack>
                        </HStack>
                      </HStack>
                    </Card>
                  )
                })}
              </VStack>
              <VStack gap={2}>
                <Text type="supporting" weight="bold">왜 주나요</Text>
                <HStack gap={2} wrap="wrap">
                  {REASONS.map(x => <Button key={x} size="sm" variant={form.reason === x ? 'primary' : 'secondary'} label={x} onClick={() => set({ reason: x })}/>)}
                </HStack>
              </VStack>
              <TextInput label="메모 (선택)" placeholder="예: 앞치마 끈 떨어져서 교체" value={form.memo} onChange={v => set({ memo: v })}/>
              <HStack gap={2}>
                <Button variant="primary" label={saving ? '저장 중...' : `불출 저장${total ? ` (${total}개)` : ''}`} isDisabled={saving} onClick={save}/>
                <Button variant="ghost" label="지우고 새로" onClick={() => setForm(emptyForm())}/>
              </HStack>
            </VStack>
          </LedgerCard>
        )}

        {canIssue && (
          <LedgerCard title="직원별로 갖고 있는 것">
            {list === null ? <Text color="secondary">불러오는 중...</Text> : !byPerson.length ? <EmptyState title="아직 나눠 준 유니폼이 없어요"/> : (
              <List hasDividers edge="flush">
                {byPerson.map(p => (
                  <ListItem key={p.uid} label={<Text weight="bold">{p.name}</Text>}
                    description={<Text type="supporting">{Object.entries(p.items).map(([k, n]) => `${k} ${n}`).join(' · ')}</Text>}/>
                ))}
              </List>
            )}
          </LedgerCard>
        )}

        <LedgerCard title={canIssue ? '불출 기록' : '내가 받은 유니폼'}>
          <PillTabs value={tab} onChange={setTab} items={[['wait', `확인 대기 ${waiting.length}`], ['all', `전체 ${all.length}`], ['returned', `반납 ${all.filter(r => r.returnedDate).length}`]]}/>
          {list === null ? <Text color="secondary">불러오는 중...</Text> : !shown.length ? (
            <EmptyState title={tab === 'wait' ? (canIssue ? '확인 기다리는 게 없어요' : '확인할 게 없어요') : '아직 없어요'}/>
          ) : <List hasDividers edge="flush">{shown.map(row)}</List>}
        </LedgerCard>
      </VStack>
    </AstryxPage>
  )
}
