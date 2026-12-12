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
const PAGE = 20
const monthLabel = ym => `${ym.slice(0, 4)}년 ${+ym.slice(5, 7)}월`
// 한 번에 준 것 = 같은 직원 · 같은 날 · 같은 저장(at)
const groupOf = recs => {
  const m = new Map()
  for (const r of recs) {
    const k = `${r.uid}|${r.date}|${r.at || r.id}`
    if (!m.has(k)) m.set(k, { key: k, uid: r.uid, name: r.name, date: r.date, at: r.at || '', recs: [] })
    m.get(k).recs.push(r)
  }
  return [...m.values()]
}
const groupState = g => g.recs.every(r => r.returnedDate) ? 'returned' : g.recs.some(r => !r.receivedAt && !r.returnedDate) ? 'wait' : g.recs.some(r => r.returnedDate) ? 'part' : 'ok'
const STATE_BADGE = { wait: ['warning', '확인 대기'], ok: ['success', '받음 확인'], part: ['blue', '일부 반납'], returned: ['neutral', '반납함'] }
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
  const [who, setWho] = useState('')       // 불출 기록: 한 직원만 보기 (빈 값 = 전체)
  const [open, setOpen] = useState({})    // 펼친 묶음 { key: true/false }
  const [limit, setLimit] = useState(PAGE) // 처음엔 최근 PAGE 묶음만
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
  const tabRecs = tab === 'wait' ? waiting : tab === 'returned' ? all.filter(r => r.returnedDate) : all
  const groups = groupOf(tabRecs.filter(r => !who || r.uid === who))
  const shownGroups = tab === 'wait' ? groups : groups.slice(0, limit)   // 확인 대기는 짧아서 전부
  const months = shownGroups.reduce((acc, g) => {
    const ym = (g.date || '').slice(0, 7), last = acc[acc.length - 1]
    if (last && last.ym === ym) last.groups.push(g); else acc.push({ ym, groups: [g] })
    return acc
  }, [])
  const isOpen = g => open[g.key] ?? (!canIssue && groupState(g) === 'wait')   // 직원은 확인할 묶음이 펼쳐져 있음
  const pickTab = v => { setTab(v); setLimit(PAGE) }
  const pickWho = v => { setWho(v || ''); setLimit(PAGE) }
  async function receiveAll(g) {
    const rs = g.recs.filter(r => !r.receivedAt && !r.returnedDate)
    try { const at = new Date().toISOString(); await Promise.all(rs.map(r => updateDoc(doc(db, 'uniforms', r.id), { receivedAt: at }))); await load() }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  const total = UNIFORM_ITEMS.reduce((s, it) => s + form.rows[it.key].qty, 0)

  const row = r => (
    <ListItem key={r.id} align="start"
      label={<HStack gap={2} vAlign="center" wrap="wrap">
        <Text weight="bold">{uniformLabel(r)}</Text>
        {r.returnedDate ? <Badge variant="neutral" label="반납함"/> : r.receivedAt ? <Badge variant="success" label="받음 확인"/> : <Badge variant="warning" label="확인 대기"/>}
      </HStack>}
      description={<VStack gap={1}>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {r.reason} · {r.by} 줌{r.receivedAt ? ` · ${dateLabel(r.receivedAt.slice(0, 10))} 받음` : ''}{r.returnedDate ? ` · ${dateLabel(r.returnedDate)} 반납 (${r.returnedBy})` : ''}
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
                  <ListItem key={p.uid} label={<Text weight="bold">{p.name}</Text>} isSelected={who === p.uid}
                    onClick={() => { pickWho(who === p.uid ? '' : p.uid); if (tab === 'wait') pickTab('all') }}
                    endContent={<Text type="supporting" color="secondary">{who === p.uid ? '보는 중' : '기록 보기'}</Text>}
                    description={<Text type="supporting">{Object.entries(p.items).map(([k, n]) => `${k} ${n}`).join(' · ')}</Text>}/>
                ))}
              </List>
            )}
          </LedgerCard>
        )}

        <LedgerCard title={canIssue ? '불출 기록' : '내가 받은 유니폼'}>
          <PillTabs value={tab} onChange={pickTab} items={[['wait', `확인 대기 ${groupOf(waiting).length}`], ['all', `전체 ${groupOf(all).length}`], ['returned', `반납 ${groupOf(all.filter(r => r.returnedDate)).length}`]]}/>
          {canIssue && (
            <HStack gap={2} vAlign="end" wrap="wrap">
              <Selector label="직원" value={who} onChange={pickWho}
                options={[{ value: '', label: '전체 직원' }, ...[...new Map(all.map(r => [r.uid, r.name])).entries()].sort((a, b) => (a[1] || '').localeCompare(b[1] || '')).map(([uid, name]) => ({ value: uid, label: name || '(이름 없음)' }))]}/>
              {who && <Button variant="ghost" label="전체 보기" onClick={() => pickWho('')}/>}
            </HStack>
          )}
          {list === null ? <Text color="secondary">불러오는 중...</Text> : !groups.length ? (
            <EmptyState title={tab === 'wait' ? (canIssue ? '확인 기다리는 게 없어요' : '확인할 게 없어요') : '아직 없어요'}/>
          ) : (
            <VStack gap={4}>
              {months.map(m => (
                <VStack key={m.ym} gap={2}>
                  <Text type="supporting" weight="bold" color="secondary">{monthLabel(m.ym)}</Text>
                  {m.groups.map(g => {
                    const st = groupState(g), opened = isOpen(g), reasons = [...new Set(g.recs.map(r => r.reason))].join('·')
                    const pending = g.recs.filter(r => !r.receivedAt && !r.returnedDate).length
                    return (
                      <Card key={g.key} variant="muted" padding={1}>
                        <List edge="flush">
                          <ListItem align="start" onClick={() => setOpen(o => ({ ...o, [g.key]: !opened }))}
                            label={<HStack gap={2} vAlign="center" wrap="wrap">
                              <Text weight="bold" hasTabularNumbers>{dateLabel(g.date)}</Text>
                              {canIssue && <Text weight="bold">{g.name}</Text>}
                              <Badge label={reasons}/>
                            </HStack>}
                            description={<Text type="supporting" color="secondary">{g.recs.map(r => uniformLabel(r)).join(' · ')}</Text>}
                            endContent={<HStack gap={2} vAlign="center"><Badge variant={STATE_BADGE[st][0]} label={STATE_BADGE[st][1]}/><Text type="supporting" color="secondary">{opened ? '접기' : '펼치기'}</Text></HStack>}/>
                        </List>
                        {opened && (
                          <VStack gap={2}>
                            <List hasDividers edge="flush">{g.recs.map(row)}</List>
                            {!canIssue && pending > 1 && <HStack hAlign="end"><Button variant="primary" label={`${pending}개 모두 받았어요`} onClick={() => receiveAll(g)}/></HStack>}
                          </VStack>
                        )}
                      </Card>
                    )
                  })}
                </VStack>
              ))}
              {shownGroups.length < groups.length && (
                <Button variant="secondary" label={`이전 기록 더 보기 (${groups.length - shownGroups.length}묶음 남음)`} onClick={() => setLimit(n => n + PAGE)}/>
              )}
            </VStack>
          )}
        </LedgerCard>
      </VStack>
    </AstryxPage>
  )
}
