// 분실물 (/lost-found): 손님이 두고 간 물건을 적고, 주인이 찾아가면 표시
//  lostFound/{id} = { date, time, spot, spotText, item, memo, keep, keepText, photos, by, byUid, at,
//                     status:'kept'|'returned'|'disposed', doneDate, doneMemo, doneBy,
//                     seen: { uid: {name, at} } }  ← 직원이 '확인했어요' (출퇴근 화면 알림이 이걸로 꺼짐)
//  한 건이 문서 하나 (사진도 그 문서 안에, 2장까지)
import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc } from 'firebase/firestore'
import { useAuth } from '../AuthContext'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Banner } from '@astryxdesign/core/Banner'
import { TextInput } from '@astryxdesign/core/TextInput'
import { DateInput } from '@astryxdesign/core/DateInput'
import { List, ListItem } from '@astryxdesign/core/List'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { AstryxPage, PageHeader, LedgerCard } from '../astryx/AstryxPage'
import PillTabs from '../astryx/PillTabs'
import TimeSelect from '../astryx/TimeSelect'
import { PhotoField, PhotoThumbs } from '../astryx/PhotoField'
import { pageScrollTo } from '../lib/pageScroll'

const pad = n => String(n).padStart(2, '0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const todayStr = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth()+1)}-${pad(n.getDate())}` }
const nowTime = () => { const n = new Date(); return `${pad(n.getHours())}:${pad(Math.floor(n.getMinutes() / 5) * 5)}` }
const dateLabel = s => { const d = new Date(`${s}T00:00:00`); return `${d.getMonth()+1}/${d.getDate()} (${DAYS_KR[d.getDay()]})` }
const daysSince = s => Math.round((new Date(`${todayStr()}T00:00:00`) - new Date(`${s}T00:00:00`)) / 86400000)

// 습득 위치: 매장 배치도 기준 (매장 탭과 같은 이름)
const SPOTS = [
  ['4인석', ['1','2','3','4','5','6']],
  ['2인석', ['A1','A2']],
  ['바 자리', ['B1','B2','B3']],
  ['그 밖', ['셀프바','키오스크','카운터','화장실','입구','기타']],
]
const spotName = s => /^\d$/.test(s) ? `${s}번 테이블` : /^[AB]\d$/.test(s) ? `${s} 자리` : s
// 보관 위치: 주인이 오면 바로 꺼내 줄 수 있게
const KEEPS = ['카운터 서랍','카운터','주방','창고','기타']
const keepName = r => r.keep === '기타' ? (r.keepText || '기타') : (r.keep || '')
const ITEMS = ['휴대폰','지갑','카드','우산','이어폰','열쇠','안경','옷·모자','가방','기타']

// 시간대: 영업 흐름에 맞춰
function partOf(t) {
  if (!t) return ''
  const m = +t.slice(0, 2) * 60 + +t.slice(3, 5)
  return m < 630 ? '얼리' : m < 840 ? '점심' : m < 1020 ? '오후' : m < 1260 ? '저녁' : '마감'
}
const STATUS = { kept: { label:'보관 중', badge:'warning' }, returned: { label:'주인 찾아감', badge:'success' }, disposed: { label:'처리함', badge:'neutral' } }
const LONG_DAYS = 30   // 이만큼 지나면 '오래 보관' 표시

const emptyForm = () => ({ date: todayStr(), time: nowTime(), spot: '', spotText: '', item: '', memo: '', keep: '', keepText: '', photos: [] })

export default function LostFound() {
  const { user, userData, isOwner, isStore, isInvestor } = useAuth()
  const isStaff = !!user && !isOwner && !isStore && !isInvestor
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState('kept')
  const [editId, setEditId] = useState('')   // 수정 중인 기록
  const [done, setDone] = useState(null)   // { id, status, memo } 찾아감·처리 적는 중
  const set = patch => setForm(f => ({ ...f, ...patch }))

  const fetchList = () => getDocs(collection(db, 'lostFound'))
    .then(s => ({ list: s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => `${b.date} ${b.time}` < `${a.date} ${a.time}` ? -1 : 1), err: '' }))
    .catch(e => { console.error(e); return { list: [], err: '분실물 목록을 못 불러왔어요. 권한(규칙)을 확인해 주세요.' } })
  const apply = r => { setList(r.list); setErr(r.err) }
  const load = () => fetchList().then(apply)
  useEffect(() => { fetchList().then(apply) }, [])

  async function save() {
    if (!form.spot) return alert('어디서 주웠는지 골라 주세요')
    if (form.spot === '기타' && !form.spotText.trim()) return alert('위치를 적어 주세요')
    if (!form.item.trim()) return alert('어떤 물건인지 적어 주세요')
    if (!form.keep) return alert('어디에 보관했는지 골라 주세요')
    if (form.keep === '기타' && !form.keepText.trim()) return alert('보관한 곳을 적어 주세요')
    setSaving(true)
    try {
      const body = {
        date: form.date || todayStr(), time: form.time || '', spot: form.spot, spotText: form.spot === '기타' ? form.spotText.trim() : '',
        item: form.item.trim(), memo: form.memo.trim(), keep: form.keep, keepText: form.keep === '기타' ? form.keepText.trim() : '', photos: form.photos || [],
      }
      if (editId) {
        await updateDoc(doc(db, 'lostFound', editId), { ...body, editedBy: isStore ? '매장' : (userData?.name || ''), editedAt: new Date().toISOString() })
        setEditId(''); setForm(emptyForm()); await load(); setSaving(false); return
      }
      const id = `${Date.now()}`
      await setDoc(doc(db, 'lostFound', id), {
        ...body,
        by: isStore ? '매장' : (userData?.name || ''), byUid: user?.uid || '', at: new Date().toISOString(), status: 'kept',
        seen: isStaff ? { [user.uid]: { name: userData?.name || '', at: new Date().toISOString() } } : {},
      })
      setForm(emptyForm()); setTab('kept'); await load()
    } catch (e) { console.error(e); alert('저장하지 못했어요: ' + (e.code || e.message)) }
    setSaving(false)
  }

  async function finish() {
    try {
      await updateDoc(doc(db, 'lostFound', done.id), { status: done.status, doneDate: todayStr(), doneMemo: done.memo.trim(), doneBy: isStore ? '매장' : (userData?.name || '') })
      setDone(null); await load()
    } catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  async function see(r) {
    try { await updateDoc(doc(db, 'lostFound', r.id), { [`seen.${user.uid}`]: { name: userData?.name || '', at: new Date().toISOString() } }); await load() }
    catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
  }
  function startEdit(r) {
    setEditId(r.id); setDone(null)
    setForm({ date: r.date || todayStr(), time: r.time || '', spot: r.spot || '', spotText: r.spotText || '', item: r.item || '', memo: r.memo || '', keep: r.keep || '', keepText: r.keepText || '', photos: r.photos || [] })
    pageScrollTo({ top: 0, behavior: 'smooth' })
  }
  function cancelEdit() { setEditId(''); setForm(emptyForm()) }
  async function undo(id) {
    try { await updateDoc(doc(db, 'lostFound', id), { status: 'kept', doneDate: '', doneMemo: '', doneBy: '' }); await load() }
    catch (e) { alert('되돌리지 못했어요: ' + (e.code || e.message)) }
  }
  async function remove(r) {
    if (!confirm(`'${r.item}' 기록을 지울까요? 되돌릴 수 없어요.`)) return
    try { await deleteDoc(doc(db, 'lostFound', r.id)); if (editId === r.id) cancelEdit(); await load() }
    catch (e) { alert('지우지 못했어요: ' + (e.code || e.message)) }
  }

  const count = k => (list || []).filter(r => (r.status || 'kept') === k).length
  const shown = (list || []).filter(r => (r.status || 'kept') === tab)
  const part = partOf(form.time)

  return (
    <AstryxPage>
      <VStack gap={4}>
        <PageHeader title="분실물" sub="손님이 두고 간 물건을 적어 두고, 찾아가면 표시해요"/>
        {err && <Banner status="error" title={err}/>}

        <LedgerCard title={editId ? '분실물 고치기' : '분실물 적기'}>
          <VStack gap={3}>
            <HStack gap={3} wrap="wrap" vAlign="end">
              <DateInput label="주운 날짜" value={form.date} onChange={v => set({ date: v || todayStr() })}/>
              <VStack gap={1}>
                <Text type="supporting" weight="bold">주운 시각</Text>
                <HStack gap={2} vAlign="center">
                  <TimeSelect value={form.time} onChange={v => set({ time: v })}/>
                  {part && <Badge label={part}/>}
                </HStack>
              </VStack>
            </HStack>

            <VStack gap={2}>
              <Text type="supporting" weight="bold">주운 곳</Text>
              {SPOTS.map(([group, spots]) => (
                <HStack key={group} gap={2} vAlign="center" wrap="wrap">
                  <Text type="supporting" color="secondary">{group}</Text>
                  {spots.map(s => <Button key={s} size="sm" variant={form.spot === s ? 'primary' : 'secondary'} label={s} onClick={() => set({ spot: form.spot === s ? '' : s })}/>)}
                </HStack>
              ))}
              {form.spot === '기타' && <TextInput label="어디였는지" placeholder="예: 에어컨 옆 바닥" value={form.spotText} onChange={v => set({ spotText: v })}/>}
            </VStack>

            <VStack gap={2}>
              <Text type="supporting" weight="bold">어떤 물건</Text>
              <HStack gap={2} wrap="wrap">
                {ITEMS.map(x => <Button key={x} size="sm" variant={form.item === x ? 'primary' : 'secondary'} label={x} onClick={() => set({ item: x === '기타' ? '' : x })}/>)}
              </HStack>
              <TextInput label="물건 이름" placeholder="예: 검은색 아이폰, 갈색 반지갑" value={form.item} onChange={v => set({ item: v })}/>
              <TextInput label="특징 (선택)" placeholder="예: 카드 2장 들어 있음" value={form.memo} onChange={v => set({ memo: v })}/>
            </VStack>

            <VStack gap={2}>
              <Text type="supporting" weight="bold">어디에 보관했나요</Text>
              <HStack gap={2} wrap="wrap">
                {KEEPS.map(k => <Button key={k} size="sm" variant={form.keep === k ? 'primary' : 'secondary'} label={k} onClick={() => set({ keep: form.keep === k ? '' : k })}/>)}
              </HStack>
              {form.keep === '기타' && <TextInput label="보관한 곳" placeholder="예: 사장님 사무실 선반" value={form.keepText} onChange={v => set({ keepText: v })}/>}
            </VStack>

            <PhotoField images={form.photos} onChange={v => set({ photos: v })} max={2}/>
            <HStack gap={2}>
              <Button variant="primary" label={saving ? '저장 중...' : editId ? '고친 내용 저장' : '분실물 저장'} isDisabled={saving} onClick={save}/>
              {editId ? <Button variant="ghost" label="고치기 취소" onClick={cancelEdit}/> : <Button variant="ghost" label="지우고 새로" onClick={() => setForm(emptyForm())}/>}
            </HStack>
          </VStack>
        </LedgerCard>

        <LedgerCard title="분실물 목록">
          <PillTabs value={tab} onChange={setTab} items={[['kept', `보관 중 ${count('kept')}`], ['returned', `주인 찾아감 ${count('returned')}`], ['disposed', `처리함 ${count('disposed')}`]]}/>
          {list === null ? <Text color="secondary">불러오는 중...</Text> : !shown.length ? (
            <EmptyState title={tab === 'kept' ? '보관 중인 분실물이 없어요' : '아직 없어요'}/>
          ) : (
            <List hasDividers edge="flush">
              {shown.map(r => {
                const st = r.status || 'kept', old = st === 'kept' && daysSince(r.date) >= LONG_DAYS
                const seenNames = Object.values(r.seen || {}).map(x => x.name).filter(Boolean)
                const needSee = isStaff && st === 'kept' && !r.seen?.[user.uid]
                return (
                  <ListItem key={r.id} align="start"
                    label={<HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="bold">{r.item}</Text>
                      <Badge variant="blue" label={r.spot === '기타' ? (r.spotText || '기타') : spotName(r.spot)}/>
                      {partOf(r.time) && <Badge label={partOf(r.time)}/>}
                      {st !== 'kept' && <Badge variant={STATUS[st].badge} label={STATUS[st].label}/>}
                      {old && <Badge variant="warning" label={`${daysSince(r.date)}일째 보관`}/>}
                    </HStack>}
                    description={<VStack gap={1}>
                      <Text type="supporting" color="secondary" hasTabularNumbers>
                        {dateLabel(r.date)} {r.time}{st === 'kept' ? ` · 보관 ${daysSince(r.date)}일째` : ''}{r.by ? ` · 적은 사람 ${r.by}` : ''}
                      </Text>
                      {r.memo && <Text type="supporting">{r.memo}</Text>}
                      {st === 'kept' && keepName(r) && <Text type="supporting" weight="bold">보관: {keepName(r)}</Text>}
                      {st === 'kept' && <Text type="supporting" color="secondary">{seenNames.length ? `확인한 직원 ${seenNames.length}명: ${seenNames.join(', ')}` : '아직 확인한 직원이 없어요'}</Text>}
                      {st !== 'kept' && <Text type="supporting" color="secondary">{dateLabel(r.doneDate)} {STATUS[st].label}{r.doneMemo ? ` · ${r.doneMemo}` : ''}{r.doneBy ? ` (${r.doneBy})` : ''}</Text>}
                      <PhotoThumbs images={r.photos} label={`${r.item} 사진`}/>
                      {done?.id === r.id && (
                        <Card variant="muted" padding={3}>
                          <VStack gap={2}>
                            <TextInput label={done.status === 'returned' ? '찾아간 분 (선택)' : '어떻게 처리했는지 (선택)'}
                              placeholder={done.status === 'returned' ? '예: 010-12**-**** 본인 확인' : '예: 한 달 지나 경찰서에 맡김'}
                              value={done.memo} onChange={v => setDone(d => ({ ...d, memo: v }))}/>
                            <HStack gap={2}>
                              <Button size="sm" variant="primary" label="저장" onClick={finish}/>
                              <Button size="sm" variant="ghost" label="취소" onClick={() => setDone(null)}/>
                            </HStack>
                          </VStack>
                        </Card>
                      )}
                    </VStack>}
                    endContent={<HStack gap={1} wrap="wrap" hAlign="end">
                      {needSee && <Button size="sm" variant="primary" label="확인했어요" onClick={() => see(r)}/>}
                      {st === 'kept' && done?.id !== r.id && <>
                         <Button size="sm" variant={needSee ? 'secondary' : 'primary'} label="주인 찾아감" onClick={() => setDone({ id: r.id, status: 'returned', memo: '' })}/>
                        <Button size="sm" label="처리함" onClick={() => setDone({ id: r.id, status: 'disposed', memo: '' })}/>
                      </>}
                      {st !== 'kept' && <Button size="sm" variant="ghost" label="되돌리기" onClick={() => undo(r.id)}/>}
                      {(isOwner || isStore) && done?.id !== r.id && <Button size="sm" variant="ghost" label={editId === r.id ? '고치는 중' : '수정'} isDisabled={editId === r.id} onClick={() => startEdit(r)}/>}
                      {(isOwner || isStore) && <Button size="sm" variant="ghost" label="삭제" onClick={() => remove(r)}/>}
                    </HStack>}/>
                )
              })}
            </List>
          )}
        </LedgerCard>
      </VStack>
    </AstryxPage>
  )
}
