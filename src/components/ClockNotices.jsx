// 출퇴근 화면 알림 (태그한 직원 본인에게): 보관 중인 분실물 (확인 누를 때까지), 어제 부스트 달성 소식,
//  확정됐는데 아직 확인 안 한 급여
//  보건증은 오른쪽 위 작은 빨간 상자 (CertBadge, 끝나기 30일 전부터)
//  근태·퇴근 안 찍은 날·다음 근무는 사장님 뜻으로 안 보여 줌 (2026-12)
//  쓰는 건 분실물 '확인했어요' 하나뿐 (lostFound/{id}.seen.<uid>). 아바타 탭 미리보기에서는 버튼이 꺼져 있음
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { VStack } from '@astryxdesign/core/Layout'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Badge } from '@astryxdesign/core/Badge'
import { db } from '../firebase'
import { doc, getDoc, getDocs, collection, query, where, updateDoc } from 'firebase/firestore'
import { loadMyPayslip, loadMyPrivate } from '../lib/privateInfo'
import { boostStart, cfgOnDate, minutesInSlot, SLOT_LABEL, DEFAULT_BOOST, rulesOn, nearMissNotices, step1Of } from '../lib/boost'
import { certStatus } from '../lib/healthCert'
import { PhotoThumbs } from '../astryx/PhotoField'
import { uniformLabel } from '../lib/uniform'
import { Text } from '@astryxdesign/core/Text'

const pad = n => String(n).padStart(2, '0')
const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

// 어제 부스트 조건을 달성했으면 한 줄로 (동기부여). 어제 그 타임에 일했으면 축하
// 아깝게 못 넘은 타임 (목표의 NEAR_PCT% 이상, 달성 못 함)은 '아쉬워요' 알림 (모두에게, 동기부여)
async function boostYesterday(uid, now) {
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const ym = ymOf(y), dd = pad(y.getDate()), date = `${ym}-${dd}`
  const read = (c, id) => getDoc(doc(db, c, id)).then(x => x.exists() ? x.data() : {})
  const [cfg, month, att] = await Promise.all([read('boost', 'config'), read('boost', ym), read('attendance', ym)])
  if (date < boostStart(cfg)) return null
  const dc = cfgOnDate(cfg, date)
  const s = month?.days?.[dd]
  const active = rulesOn((dc?.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0), date, s?.ev)
  const full = active.filter(r => (s?.[r.slot] || 0) >= +r.threshold)   // 시급 +까지 (2단계 또는 한 단계 조건)
  const part = active.filter(r => !full.includes(r) && (s?.[r.slot] || 0) >= step1Of(r))   // 1단계만 (개근·근속 %)
  const near = nearMissNotices(active, s, new Set(full.map(r => r.slot)))
  const partOnly = part.filter(p => !full.some(f => f.slot === p.slot))
  const slotName = [...new Set(partOnly.map(r => r.slot))].map(sl => sl === 'day' ? '하루 매출' : SLOT_LABEL[sl]).join('·')
  const partNote = partOnly.length
    ? [{ id: 'boost1', status: 'success', title: `어제 ${slotName} 1단계 목표를 넘었어요!`, description: '그 타임에 일한 사람 중 개근·근속 %가 있는 사람은 부스트를 받아요. 2단계까지 넘으면 모두 시급 +도 붙어요!' }]
    : []
  const hits = full
  if (!hits.length) return [...partNote, ...near]
  const slots = [...new Set(hits.map(r => r.slot))].sort((a, b) => ['am', 'pm', 'day'].indexOf(a) - ['am', 'pm', 'day'].indexOf(b))
  const split = dc?.split || DEFAULT_BOOST.split
  const excluded = new Set(cfg?.exclude || [])
  const worked = u => slots.some(sl => minutesInSlot(att?.[u]?.[dd], sl, split, now) > 0)
  const people = Object.keys(att || {}).filter(u => !u.startsWith('_') && !excluded.has(u) && worked(u))
  if (!people.length) return [...partNote, ...near]
  const when = slots.includes('day') ? '어제' : `어제 ${slots.map(sl => SLOT_LABEL[sl].replace(' 타임', '')).join('·')} 타임에`
  return [people.includes(uid)
    ? { id: 'boost', status: 'success', title: `축하해요! ${when} 목표 매출을 달성해서 부스트 시급을 받았어요`, description: '함께 만든 결과예요. 오늘도 화이팅!' }
    : { id: 'boost', status: 'success', title: `${when} 목표 매출을 달성해서 부스트 시급을 받은 사람이 ${people.length}명 있어요!`, description: '오늘은 우리 차례! 오늘도 화이팅!' }, ...partNote, ...near]
}

// 분실물: 보관 중이고 내가 아직 확인 안 한 것 (내가 적은 것, 입사 전 것은 빼고). 확인할 때까지 매번 보여 줌
const spotName = s => /^\d$/.test(s) ? `${s}번 테이블` : /^[AB]\d$/.test(s) ? `${s} 자리` : s
async function lostNotices(uid, me) {
  const s = await getDocs(query(collection(db, 'lostFound'), where('status', '==', 'kept')))
  const join = me?.joinDate || ''
  return s.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(r => r.byUid !== uid && !r.seen?.[uid] && (r.date || '') >= join)
    .sort((a, b) => `${a.date} ${a.time}` < `${b.date} ${b.time}` ? -1 : 1)
    .map(r => {
      const d = new Date(`${r.date}T00:00:00`)
      const keep = r.keep === '기타' ? (r.keepText || '기타') : (r.keep || '')
      const where_ = r.spot === '기타' ? (r.spotText || '기타') : spotName(r.spot)
      return {
        id: 'lost' + r.id, lostId: r.id, status: 'warning',
        title: `분실물: ${r.item} (${where_})`,
        description: <VStack gap={1}>
          <Text type="supporting">{d.getMonth() + 1}/{d.getDate()} {r.time}{r.by ? ` · ${r.by} 님이 적음` : ''}</Text>
          {keep && <Text type="supporting" weight="bold">보관: {keep}</Text>}
          {r.memo && <Text type="supporting">{r.memo}</Text>}
          <Text type="supporting">주인이 찾으러 오면 돌려주고 분실물 탭에서 '주인 찾아감'을 눌러 주세요.</Text>
          <PhotoThumbs images={r.photos} label={`${r.item} 사진`}/>
        </VStack>,
      }
    })
}

// 유니폼: 나에게 준 것 중 아직 '받았어요'를 안 누른 것
async function uniformNotices(uid) {
  const s = await getDocs(query(collection(db, 'uniforms'), where('uid', '==', uid)))
  return s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => !r.receivedAt && !r.returnedDate)
    .map(r => {
      const d = new Date(`${r.date}T00:00:00`)
      return {
        id: 'uni' + r.id, uniId: r.id, status: 'info',
        title: `유니폼을 받았나요? ${uniformLabel(r)}`,
        description: `${d.getMonth() + 1}/${d.getDate()} ${r.by || '매장'}에서 줬어요${r.memo ? ` · ${r.memo}` : ''}. 받았으면 확인을 눌러 주세요.`,
      }
    })
}

async function buildNotices({ uid, me, now = new Date() }) {
  const out = []
  out.push(...await uniformNotices(uid).catch(e => { console.warn('유니폼 알림을 못 읽었어요', e); return [] }))
  out.push(...await lostNotices(uid, me).catch(e => { console.warn('분실물 알림을 못 읽었어요', e); return [] }))
  const cheer = await boostYesterday(uid, now).catch(() => null)
  if (cheer?.length) out.push(...cheer)
  const ym = ymOf(now), prev = ymOf(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const safe = p => p.catch(() => null)
  const [payPrev, payCur] = await Promise.all([safe(loadMyPayslip(uid, prev)), safe(loadMyPayslip(uid, ym))])
  // 급여 확정 → 아직 확인 안 했을 때만
  for (const [m, p] of [[prev, payPrev], [ym, payCur]]) {
    const pay = p?.pay
    if (pay?.confirmedByOwner && !pay.checkedByEmp)
      out.push({ id: 'pay' + m, status: 'info', title: `${+m.slice(5)}월 급여가 확정됐어요`, description: '내 급여에서 금액을 보고 확인을 눌러 주세요. 이상한 곳이 있으면 문의를 남겨 주세요.', go: '/my-payroll', goLabel: '내 급여 보기' })
  }
  return out
}

export default function ClockNotices({ uid, me, kind, preview }) {
  const nav = useNavigate()
  const [list, setList] = useState(null)
  const [busy, setBusy] = useState('')
  useEffect(() => {
    if (!uid || !me) return
    let off = false
    buildNotices({ uid, me }).then(l => { if (!off) setList(l) }).catch(e => console.warn('알림을 못 만들었어요', e))
    return () => { off = true }
  }, [uid, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  async function gotUniform(n) {
    setBusy(n.id)
    try {
      await updateDoc(doc(db, 'uniforms', n.uniId), { receivedAt: new Date().toISOString() })
      setList(l => l.filter(x => x.id !== n.id))
    } catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
    setBusy('')
  }
  async function seeLost(n) {
    setBusy(n.id)
    try {
      await updateDoc(doc(db, 'lostFound', n.lostId), { [`seen.${uid}`]: { name: me?.name || '', at: new Date().toISOString() } })
      setList(l => l.filter(x => x.id !== n.id))
    } catch (e) { alert('저장하지 못했어요: ' + (e.code || e.message)) }
    setBusy('')
  }
  if (!list?.length) return null
  return (
    <VStack gap={2}>
      {list.map(n => (
        <Banner key={n.id} status={n.status} title={n.title} description={n.description}
          endContent={n.uniId ? <Button size="sm" variant="primary" label={busy === n.id ? '저장 중...' : '받았어요'} isDisabled={!!preview || !!busy} onClick={() => gotUniform(n)}/>
            : n.lostId ? <Button size="sm" variant="primary" label={busy === n.id ? '저장 중...' : '확인했어요'} isDisabled={!!preview || !!busy} onClick={() => seeLost(n)}/>
            : n.go ? <Button size="sm" label={n.goLabel} isDisabled={!!preview} onClick={() => nav(n.go)}/> : undefined}/>
      ))}
    </VStack>
  )
}

// 보건증: 끝나기 30일 전부터 '보건증 D-12', 지나면 '보건증 기한 만료' (빨간 작은 상자)
export function CertBadge({ uid, me }) {
  const [cs, setCs] = useState(null)
  useEffect(() => {
    if (!uid) return
    let off = false
    loadMyPrivate(uid, me).then(p => { if (!off) setCs(certStatus(p?.healthCertDate)) }).catch(() => {})
    return () => { off = true }
  }, [uid]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!cs || (cs.level !== 'expired' && cs.level !== 'soon')) return null
  const label = cs.level === 'expired' ? '보건증 기한 만료' : `보건증 ${cs.daysLeft === 0 ? '오늘까지' : `D-${cs.daysLeft}`}`
  return <Badge variant="error" label={label}/>
}
