// 출퇴근 화면 알림 (태그한 직원 본인에게): 이번 달 근태, 퇴근 안 찍은 날, 다음 근무, 확정된 급여 확인, 보건증 만료
//  아무것도 쓰지 않고 읽기만 함. 아바타 탭 미리보기에서도 같은 걸 씀 (사장님은 모두 읽을 수 있음)
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { VStack } from '@astryxdesign/core/Layout'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { db } from '../firebase'
import { doc, getDoc } from 'firebase/firestore'
import { loadMonthContext, monthStatus, planFor } from '../lib/attendance'
import { loadMyPayslip, loadMyPrivate } from '../lib/privateInfo'
import { certStatus } from '../lib/healthCert'

const pad = n => String(n).padStart(2, '0')
const DAYS_KR = ['일','월','화','수','목','금','토']
const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
const md = s => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`

// kind: 'in' | 'out' | 'already' | 'soon' ... / now: 미리보기에서 바꿀 수 있게
async function buildNotices({ uid, me, kind, now = new Date() }) {
  const out = []
  const ym = ymOf(now), prev = ymOf(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const nextYm = ymOf(new Date(now.getFullYear(), now.getMonth() + 1, 1))
  const safe = p => p.catch(() => null)
  const [ctx, priv, payPrev, payCur, planNext] = await Promise.all([
    safe(loadMonthContext(ym)), safe(loadMyPrivate(uid, me)), safe(loadMyPayslip(uid, prev)), safe(loadMyPayslip(uid, ym)),
    safe(getDoc(doc(db, 'schedule', nextYm)).then(s => s.exists() ? s.data() : null)),
  ])

  // 1) 급여 확정 → 확인해 달라고
  for (const [m, p] of [[prev, payPrev], [ym, payCur]]) {
    const pay = p?.pay
    if (pay?.confirmedByOwner && !pay.checkedByEmp)
      out.push({ id: 'pay' + m, status: 'info', title: `${+m.slice(5)}월 급여가 확정됐어요`, description: '내 급여에서 금액을 보고 확인을 눌러 주세요. 이상한 곳이 있으면 문의를 남겨 주세요.', go: '/my-payroll', goLabel: '내 급여 보기' })
  }

  // 2) 보건증
  const cs = certStatus(priv?.healthCertDate, now)
  if (cs.level === 'expired') out.push({ id: 'cert', status: 'error', title: `보건증이 ${cs.untilLabel}에 끝났어요`, description: '보건소에서 검사를 받고 새 보건증을 받아 사장님께 보여 주세요.' })
  else if (cs.level === 'soon') out.push({ id: 'cert', status: 'warning', title: `보건증이 ${cs.untilLabel}에 끝나요 (${cs.daysLeft === 0 ? '오늘까지' : `${cs.daysLeft}일 남음`})`, description: '결과가 나오기까지 며칠 걸리니 미리 보건소에서 검사를 받아 주세요. 새 보건증을 받으면 사장님께 보여 주세요.' })

  // 3) 이번 달 근태
  if (ctx) {
    const st = monthStatus({ ym, uid, user: { uid, ...me }, recs: ctx.att[uid], holidays: ctx.holidays, subs: ctx.subs, plan: ctx.plan, since: ctx.since, now })
    const c = st.cnt
    const noOutDays = st.days.filter(d => d.noOut && d.counted).map(d => md(d.dateStr))
    if (noOutDays.length) out.push({ id: 'noout', status: 'error', title: `퇴근을 안 찍은 날이 있어요: ${noOutDays.join(', ')}`, description: '그날 근무시간이 아직 안 들어갔어요. 사장님께 퇴근한 시각을 알려 주세요.' })
    if (st.started && c.worked > 0) {
      if (st.perfect) out.push({ id: 'att', status: 'success', title: `이번 달 지금까지 개근이에요 (${c.worked}일 출근)`, description: '지각·결근 없이 이번 달을 마치면 다음 달 부스트 추가가 올라가요.' })
      else {
        const parts = [c.late && `지각 ${c.late}번`, c.absent && `결근 ${c.absent}번`, c.leftEarly && `조퇴 ${c.leftEarly}번`].filter(Boolean)
        out.push({ id: 'att', status: 'warning', title: `이번 달 ${parts.join(' · ')}`, description: '이번 달은 개근이 아니에요. 다음 달은 처음부터 다시 시작해요.' })
      }
    }
    // 4) 퇴근할 때: 다음 근무
    if (kind === 'out' || kind === 'already') {
      for (let i = 1; i <= 7; i++) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)
        if (d.getDay() === 0) continue
        const ds = `${ymOf(d)}-${pad(d.getDate())}`
        if ((ctx.holidays || []).some(h => h.startDate <= ds && ds <= h.endDate)) continue
        const plan = ymOf(d) === ym ? ctx.plan : planNext
        const p = planFor({ uid, ...me }, d, plan, uid)
        if (p?.start) { out.push({ id: 'next', status: 'info', title: `다음 근무: ${i === 1 ? '내일' : md(ds)} (${DAYS_KR[d.getDay()]}) ${p.start} 출근`, description: '근무표가 바뀌면 스케쥴 탭에서 확인해 주세요.' }); break }
      }
    }
  }
  return out
}

export default function ClockNotices({ uid, me, kind, preview }) {
  const nav = useNavigate()
  const [list, setList] = useState(null)
  useEffect(() => {
    if (!uid || !me) return
    let off = false
    buildNotices({ uid, me, kind }).then(l => { if (!off) setList(l) }).catch(e => console.warn('알림을 못 만들었어요', e))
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
