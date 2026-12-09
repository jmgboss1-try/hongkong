// 출퇴근 화면 알림 (태그한 직원 본인에게): 확정됐는데 아직 확인 안 한 급여만
//  보건증은 오른쪽 위 작은 빨간 상자 (CertBadge, 끝나기 30일 전부터)
//  근태·퇴근 안 찍은 날·다음 근무는 사장님 뜻으로 안 보여 줌 (2026-12)
//  아무것도 쓰지 않고 읽기만 함. 아바타 탭 미리보기에서도 같은 걸 씀 (사장님은 모두 읽을 수 있음)
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { VStack } from '@astryxdesign/core/Layout'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Badge } from '@astryxdesign/core/Badge'
import { loadMyPayslip, loadMyPrivate } from '../lib/privateInfo'
import { certStatus } from '../lib/healthCert'

const pad = n => String(n).padStart(2, '0')
const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`

async function buildNotices({ uid, now = new Date() }) {
  const out = []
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
