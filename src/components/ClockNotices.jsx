// 출퇴근 화면 알림 (태그한 직원 본인에게): 어제 부스트 달성 소식, 확정됐는데 아직 확인 안 한 급여
//  보건증은 오른쪽 위 작은 빨간 상자 (CertBadge, 끝나기 30일 전부터)
//  근태·퇴근 안 찍은 날·다음 근무는 사장님 뜻으로 안 보여 줌 (2026-12)
//  아무것도 쓰지 않고 읽기만 함. 아바타 탭 미리보기에서도 같은 걸 씀 (사장님은 모두 읽을 수 있음)
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { VStack } from '@astryxdesign/core/Layout'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Badge } from '@astryxdesign/core/Badge'
import { db } from '../firebase'
import { doc, getDoc } from 'firebase/firestore'
import { loadMyPayslip, loadMyPrivate } from '../lib/privateInfo'
import { boostStart, cfgOnDate, minutesInSlot, SLOT_LABEL, DEFAULT_BOOST } from '../lib/boost'
import { certStatus } from '../lib/healthCert'

const pad = n => String(n).padStart(2, '0')
const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

// 어제 부스트 조건을 달성했으면 한 줄로 (동기부여). 어제 그 타임에 일했으면 축하
async function boostYesterday(uid, now) {
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const ym = ymOf(y), dd = pad(y.getDate()), date = `${ym}-${dd}`
  const read = (c, id) => getDoc(doc(db, c, id)).then(x => x.exists() ? x.data() : {})
  const [cfg, month, att] = await Promise.all([read('boost', 'config'), read('boost', ym), read('attendance', ym)])
  if (date < boostStart(cfg)) return null
  const dc = cfgOnDate(cfg, date)
  const s = month?.days?.[dd]
  const hits = (dc?.rules || []).filter(r => r.on !== false && +r.threshold > 0 && +r.amount > 0 && (s?.[r.slot] || 0) >= +r.threshold)
  if (!hits.length) return null
  const slots = [...new Set(hits.map(r => r.slot))].sort((a, b) => ['am', 'pm', 'day'].indexOf(a) - ['am', 'pm', 'day'].indexOf(b))
  const split = dc?.split || DEFAULT_BOOST.split
  const excluded = new Set(cfg?.exclude || [])
  const worked = u => slots.some(sl => minutesInSlot(att?.[u]?.[dd], sl, split, now) > 0)
  const people = Object.keys(att || {}).filter(u => !u.startsWith('_') && !excluded.has(u) && worked(u))
  if (!people.length) return null
  const when = slots.includes('day') ? '어제' : `어제 ${slots.map(sl => SLOT_LABEL[sl].replace(' 타임', '')).join('·')} 타임에`
  return people.includes(uid)
    ? { id: 'boost', status: 'success', title: `축하해요! ${when} 목표 매출을 달성해서 부스트 시급을 받았어요`, description: '함께 만든 결과예요. 오늘도 화이팅!' }
    : { id: 'boost', status: 'success', title: `${when} 목표 매출을 달성해서 부스트 시급을 받은 사람이 ${people.length}명 있어요!`, description: '오늘은 우리 차례! 오늘도 화이팅!' }
}

async function buildNotices({ uid, now = new Date() }) {
  const out = []
  const cheer = await boostYesterday(uid, now).catch(() => null)
  if (cheer) out.push(cheer)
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
  useEffect(() => {
    if (!uid || !me) return
    let off = false
    buildNotices({ uid }).then(l => { if (!off) setList(l) }).catch(e => console.warn('알림을 못 만들었어요', e))
    return () => { off = true }
  }, [uid, kind]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!list?.length) return null
  return (
    <VStack gap={2}>
      {list.map(n => (
        <Banner key={n.id} status={n.status} title={n.title} description={n.description}
          endContent={n.go ? <Button size="sm" label={n.goLabel} isDisabled={!!preview} onClick={() => nav(n.go)}/> : undefined}/>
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
