// 야채 가격 화면의 '발주 때 챙길 야채': 본사·푸디스트에 없어서 따로 사는 품목(새송이버섯, 부추, 숙주…)을
// 발주할 때 잊지 않도록 보여 주는 목록. 품목마다 오늘 '챙김' 또는 '오늘은 필요 없음'으로 표시하고, 다음 날 비워진다.
// vegPrices/orderList = { list:[{id, name, note}], checked:{ 'YYYY-MM-DD': [id…] }, skipped:{ 'YYYY-MM-DD': [id…] } }  (오늘 것만 남김)
import { useEffect, useState } from 'react'
import { getDoc, setDoc } from 'firebase/firestore'
import { VStack, HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Divider } from '@astryxdesign/core/Divider'
import { LedgerCard } from '../astryx/AstryxPage'
import { REF, SEED, todayStr } from '../lib/orderList'

const newId = () => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// pending/onPending: 체크하면 바로 저장하지 않고 야채 가격 화면의 발주 목록에 담음 (저장 전 [{id,name}])
export default function OrderReminder({ pending = [], onPending }) {
  const [list, setList] = useState(null)       // null = 불러오는 중
  const [seeded, setSeeded] = useState(false)  // 아직 저장한 적 없는 처음 목록
  const [checked, setChecked] = useState([])
  const [skipped, setSkipped] = useState([])
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(true)

  useEffect(() => {
    getDoc(REF).then(s => {
      const d = s.exists() ? s.data() : null
      setList(d?.list || SEED)
      setSeeded(!d?.list)
      setChecked(d?.checked?.[todayStr()] || [])
      setSkipped(d?.skipped?.[todayStr()] || [])
    }).catch(() => { setList(SEED); setSeeded(true) })
  }, [])

  // 다른 기기에서 바꾼 것을 덮어쓰지 않도록 다시 읽고, 바꿀 부분만 고쳐서 저장
  const write = async (fn) => {
    setErr('')
    try {
      const s = await getDoc(REF)
      const d = s.exists() ? s.data() : {}
      const day = todayStr()
      const cur = { list: d.list || list || SEED, checked: d.checked?.[day] || [], skipped: d.skipped?.[day] || [] }
      const next = fn(cur)
      await setDoc(REF, { list: next.list, checked: { [day]: next.checked }, skipped: { [day]: next.skipped } })
      setList(next.list); setChecked(next.checked); setSkipped(next.skipped); setSeeded(false)
    } catch { setErr('저장하지 못했어요. 인터넷 연결을 확인해 주세요.') }
  }

  const toggle = (id, on) => write(c => ({ ...c, checked: on ? [...new Set([...c.checked, id])] : c.checked.filter(x => x !== id), skipped: c.skipped.filter(x => x !== id) }))
  const skip = (id, on) => write(c => ({ ...c, skipped: on ? [...new Set([...c.skipped, id])] : c.skipped.filter(x => x !== id), checked: c.checked.filter(x => x !== id) }))
  const add = () => {
    const n = name.trim()
    if (!n) return
    if ((list || []).some(x => x.name === n)) { setErr(`'${n}'은(는) 이미 목록에 있어요.`); return }
    write(c => ({ ...c, list: [...c.list, { id: newId(), name: n, note: note.trim() }] }))
    setName(''); setNote('')
  }
  const remove = id => write(c => ({ list: c.list.filter(x => x.id !== id), checked: c.checked.filter(x => x !== id), skipped: c.skipped.filter(x => x !== id) }))
  const move = (id, dir) => write(c => {
    const i = c.list.findIndex(x => x.id === id), j = i + dir
    if (i < 0 || j < 0 || j >= c.list.length) return c
    const l = [...c.list];[l[i], l[j]] = [l[j], l[i]]
    return { ...c, list: l }
  })
  const clearChecks = () => write(c => ({ ...c, checked: [], skipped: [] }))

  if (!list) return null
  const isPending = id => !checked.includes(id) && pending.some(p => p.id === id)
  const done = list.filter(x => checked.includes(x.id)).length
  const off = list.filter(x => skipped.includes(x.id)).length
  const left = list.filter(x => !checked.includes(x.id) && !skipped.includes(x.id) && !isPending(x.id))
  // 체크: 발주 목록에 담기 (저장은 발주 목록에서). 이미 저장된 체크를 풀 때만 바로 기록
  const onCheck = (x, on) => {
    if (checked.includes(x.id)) { if (!on) toggle(x.id, false); return }
    if (onPending) onPending({ id: x.id, name: x.name }, on)
    else toggle(x.id, on)
  }

  return (
    <LedgerCard title="발주 때 챙길 야채" right={<>
      {list.length > 0 && <Badge variant={left.length === 0 ? 'success' : 'warning'} label={left.length === 0 ? '오늘 다 챙김' : `${left.length}개 남음`}/>}
      <Button size="sm" variant="ghost" label={open ? '접기' : '펼치기'} onClick={() => setOpen(o => !o)}/>
    </>}>
      {!open ? (
        left.length > 0 && <Text color="secondary">{left.map(x => x.name).join(' · ')}</Text>
      ) : <>
        <Text type="supporting" color="secondary">본사·푸디스트에 없어서 따로 사는 야채예요. 발주할 건 체크하면 아래 발주 목록에 같이 담겨요 (거기서 한꺼번에 저장). 오늘 안 사도 되는 건 '오늘은 필요 없음'을 눌러 두면 남은 것만 보여요. 둘 다 오늘만 남고 내일은 다시 비워져요.</Text>
        {seeded && <Text type="supporting" color="secondary">처음 목록을 넣어 뒀어요. '목록 고치기'에서 더하거나 지울 수 있어요.</Text>}
        {list.length === 0 ? <Text color="secondary">목록이 비었어요. '목록 고치기'에서 품목을 더해 주세요.</Text> : (
          <VStack gap={2}>
            {list.map((x, i) => (
              <HStack key={x.id} gap={2} vAlign="center" hAlign="between">
                {skipped.includes(x.id) ? (
                  <HStack gap={2} vAlign="center">
                    <Text color="secondary">{x.name}</Text>
                    <Badge variant="neutral" label="오늘은 필요 없음"/>
                  </HStack>
                ) : (
                  <HStack gap={2} vAlign="center">
                    <CheckboxInput label={x.name} description={x.note || undefined} value={checked.includes(x.id) || isPending(x.id)} onChange={v => onCheck(x, v)}/>
                    {isPending(x.id) && <Badge variant="warning" label="목록에 담음"/>}
                  </HStack>
                )}
                {!editing && !checked.includes(x.id) && !isPending(x.id) && (
                  <Button size="sm" variant="ghost" label={skipped.includes(x.id) ? '되돌리기' : '오늘은 필요 없음'} onClick={() => skip(x.id, !skipped.includes(x.id))}/>
                )}
                {editing && (
                  <HStack gap={1}>
                    <Button size="sm" variant="ghost" label="위로" isDisabled={i === 0} onClick={() => move(x.id, -1)}/>
                    <Button size="sm" variant="ghost" label="아래로" isDisabled={i === list.length - 1} onClick={() => move(x.id, 1)}/>
                    <Button size="sm" variant="destructive" label="삭제" onClick={() => remove(x.id)}/>
                  </HStack>
                )}
              </HStack>
            ))}
          </VStack>
        )}
        {editing && (
          <Card variant="muted">
            <VStack gap={2}>
              <HStack gap={2} wrap="wrap" vAlign="end">
                <TextInput label="품목" placeholder="예: 깻잎" width={150} value={name} onChange={setName} onEnter={add}/>
                <TextInput label="메모 (선택)" placeholder="예: 시장에서, 2봉" width={200} value={note} onChange={setNote} onEnter={add}/>
                <Button label="더하기" variant="primary" onClick={add}/>
              </HStack>
            </VStack>
          </Card>
        )}
        {err && <Text color="error">{err}</Text>}
        <Divider/>
        <HStack gap={2} wrap="wrap">
          <Button size="sm" label={editing ? '다 고쳤어요' : '목록 고치기'} onClick={() => setEditing(e => !e)}/>
          {done + off > 0 && <Button size="sm" variant="ghost" label="오늘 표시 모두 풀기" onClick={clearChecks}/>}
        </HStack>
      </>}
    </LedgerCard>
  )
}
