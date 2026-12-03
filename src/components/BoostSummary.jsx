// 급여관리: 이 달 매출 부스트 (직원별 시급 부스트·포인트, 상여에 넣은 것과 아직 안 넣은 것). 계산은 src/lib/boost.js, 지급은 부스트 탭에서
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../firebase'
import { doc, getDoc } from 'firebase/firestore'
import { HStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Table } from '@astryxdesign/core/Table'
import { LedgerCard } from '../astryx/AstryxPage'
import { DEFAULT_BOOST, computeBoost, syncBoostMonth } from '../lib/boost'
import { perfectStreaks } from '../lib/avatarRules'

const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`

export default function BoostSummary({ month, staff }) {
  const nav = useNavigate()
  const [data, setData] = useState(null)
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        await syncBoostMonth(month).catch(() => {})
        const [c, m, a, streaks] = await Promise.all([getDoc(doc(db, 'boost', 'config')), getDoc(doc(db, 'boost', month)), getDoc(doc(db, 'attendance', month)),
          perfectStreaks(staff || [], new Date(+month.slice(0,4), +month.slice(5,7) - 1, 1)).catch(() => ({}))])
        if (!off) setData({ cfg: { ...DEFAULT_BOOST, ...(c.data() || {}) }, m: m.data() || {}, att: a.data() || {}, streaks })
      } catch (e) { console.warn('부스트를 못 불러왔어요', e); if (!off) setData(null) }
    })()
    return () => { off = true }
  }, [month, (staff || []).length])  // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !(data.cfg.rules || []).length) return null
  const people = (staff || []).map(s => ({ uid: s.uid, name: s.name, joinDate: s.joinDate }))
  const res = computeBoost({ ym: month, cfg: data.cfg, days: data.m.days || {}, att: data.att, staff: people, streaks: data.streaks })
  const paid = data.m.paid || {}
  const rows = people.map(p => {
    const r = res.byUid[p.uid] || { wage: 0, points: 0, items: [] }, pd = paid[p.uid] || {}
    return { id: p.uid, name: p.name, n: r.items.length, wage: r.wage, wagePaid: pd.wage || 0, points: r.points, pointsPaid: pd.points || 0 }
  }).filter(r => r.n > 0 || r.wagePaid || r.pointsPaid)
  if (!rows.length) return null
  const notYet = rows.reduce((a, r) => a + Math.max(0, r.wage - r.wagePaid), 0)
  return (
    <LedgerCard title="이번 달 매출 부스트" right={<Button size="sm" label="부스트 탭" onClick={() => nav('/boost')}/>}>
      <Table data={rows} idKey="id" density="compact" columns={[
        { key: 'name', header: '이름', renderCell: r => <Text weight="semibold">{r.name}</Text> },
        { key: 'n', header: '받은 횟수', renderCell: r => <Text hasTabularNumbers>{r.n}번</Text> },
        { key: 'wage', header: '시급 부스트', renderCell: r => <Text hasTabularNumbers>{won(r.wage)}</Text> },
        { key: 'paid', header: '상여에 넣음', renderCell: r => <Text hasTabularNumbers color={r.wagePaid >= r.wage ? 'primary' : 'accent'}>{won(r.wagePaid)}{r.wage > r.wagePaid ? ` (남은 ${won(r.wage - r.wagePaid)})` : ''}</Text> },
        { key: 'points', header: '포인트', renderCell: r => <Text hasTabularNumbers>{r.points}P{r.pointsPaid ? ` (준 ${r.pointsPaid}P)` : ''}</Text> },
      ]}/>
      <HStack><Text type="supporting" color="secondary">
        상여에 넣은 시급 부스트는 위 인건비와 각 직원의 상여에 '매출 부스트'로 들어가 있어요.{notYet > 0 ? ` 아직 안 넣은 ${won(notYet)}은 인건비에 빠져 있어요. 부스트 탭 → 직원별에서 넣을 수 있어요.` : ''}
      </Text></HStack>
    </LedgerCard>
  )
}
