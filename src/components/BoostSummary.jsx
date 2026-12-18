// 급여관리: 이 달 매출 부스트 (직원별 시급 부스트·포인트, 상여에 넣은 것과 아직 안 넣은 것). 계산은 src/lib/boost.js, 지급은 부스트 탭에서
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../firebase'
import { doc, getDoc } from 'firebase/firestore'
import { HStack, VStack } from '@astryxdesign/core/Layout'
import { Text } from '@astryxdesign/core/Text'
import { Button } from '@astryxdesign/core/Button'
import { Table } from '@astryxdesign/core/Table'
import { LedgerCard } from '../astryx/AstryxPage'
import { DEFAULT_BOOST, computeBoost, syncBoostMonth, addBoostToBonuses, unpaidBoostDays, wageForMonth, saveBoostBoardQuiet } from '../lib/boost'
import { perfectStreaks } from '../lib/avatarRules'

const won = n => `${Math.round(n || 0).toLocaleString('ko-KR')}원`

// onPaid: 상여에 넣은 뒤 급여관리를 다시 불러오게
export default function BoostSummary({ month, staff, onPaid }) {
  const nav = useNavigate()
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        await syncBoostMonth(month).catch(() => {})
        const [c, m, a, streaks] = await Promise.all([getDoc(doc(db, 'boost', 'config')), getDoc(doc(db, 'boost', month)), getDoc(doc(db, 'attendance', month)),
          perfectStreaks(staff || [], new Date(+month.slice(0,4), +month.slice(5,7) - 1, 1)).catch(() => ({}))])
        const d = { cfg: { ...DEFAULT_BOOST, ...(c.data() || {}) }, m: m.data() || {}, att: a.data() || {}, streaks }
        // 매장 화면(포스)용 '누가 얼마 받았나' 요약도 최신으로
        if ((staff || []).length && (d.cfg.rules || []).length) {
          const ppl = staff.map(s => ({ uid: s.uid, name: s.name, joinDate: s.joinDate, noWork: s.noWork, baseWage: wageForMonth(s, month) }))
          saveBoostBoardQuiet(month, computeBoost({ ym: month, cfg: d.cfg, days: d.m.days || {}, att: d.att, staff: ppl, streaks, adjust: d.m.adjust }).byUid, d.m.board)
        }
        if (!off) setData(d)
      } catch (e) { console.warn('부스트를 못 불러왔어요', e); if (!off) setData(null) }
    })()
    return () => { off = true }
  }, [month, (staff || []).length])  // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !(data.cfg.rules || []).length) return null
  const people = (staff || []).map(s => ({ uid: s.uid, name: s.name, joinDate: s.joinDate, noWork: s.noWork, baseWage: wageForMonth(s, month) }))  // 급여관리 직원 목록에는 시급(개인 정보)이 합쳐져 있음
  const res = computeBoost({ ym: month, cfg: data.cfg, days: data.m.days || {}, att: data.att, staff: people, streaks: data.streaks, adjust: data.m.adjust })
  const paid = data.m.paid || {}
  const rows = people.map(p => {
    const r = res.byUid[p.uid] || { wage: 0, extra: 0, points: 0, items: [] }, pd = paid[p.uid] || {}
    return { id: p.uid, name: p.name, n: r.items.length, wage: r.wage, base: r.base || 0, extra: r.extra, wagePaid: pd.wage || 0 }
  }).filter(r => r.n > 0 || r.wagePaid)
  if (!rows.length) return null
  const notYet = rows.reduce((a, r) => a + Math.max(0, r.wage - r.wagePaid), 0)
  async function pay() {
    const list = rows.map(r => ({ uid: r.id, amount: r.wage - r.wagePaid, name: r.name, days: unpaidBoostDays(res.byUid[r.id], r.wagePaid) })).filter(r => r.amount > 0)
    if (!list.length) return
    if (!window.confirm(`${list.map(r => `${r.name} ${won(r.amount)}${r.days.length ? ` (${r.days.map(d => `${+month.slice(5)}/${+d}`).join('·')})` : ''}`).join('\n')}\n\n${+month.slice(5)}월 상여에 넣을까요?`)) return
    setBusy(true)
    try {
      const np = await addBoostToBonuses(month, list, paid)
      setData(d => ({ ...d, m: { ...d.m, paid: np } }))
      onPaid?.()
    } catch (e) { console.error(e); alert('넣지 못했어요. 다시 시도해 주세요.') }
    setBusy(false)
  }
  return (
    <LedgerCard title="이번 달 매출 부스트 (시급)" right={<HStack gap={1}>{notYet > 0 && <Button size="sm" variant="primary" label={`남은 ${won(notYet)} 상여에 넣기`} isDisabled={busy} onClick={pay}/>}<Button size="sm" label="부스트 탭" onClick={() => nav('/boost')}/></HStack>}>
      <Table data={rows} idKey="id" density="compact" columns={[
        { key: 'name', header: '이름', renderCell: r => <Text weight="semibold">{r.name}</Text> },
        { key: 'n', header: '받은 횟수', renderCell: r => <Text hasTabularNumbers>{r.n}번</Text> },
        { key: 'wage', header: '시급 부스트', renderCell: r => <VStack gap={0}><Text hasTabularNumbers>{won(r.wage)}</Text><Text type="supporting" color="secondary" hasTabularNumbers>조건 시급 {won(r.base)}{r.extra > 0 ? ` + 개근·근속 ${won(r.extra)}` : ''}</Text></VStack> },
        { key: 'paid', header: '상여에 넣음', renderCell: r => <Text hasTabularNumbers color={r.wagePaid >= r.wage ? 'primary' : 'accent'}>{won(r.wagePaid)}{r.wage > r.wagePaid ? ` (남은 ${won(r.wage - r.wagePaid)})` : ''}</Text> },
      ]}/>
      <HStack><Text type="supporting" color="secondary">
        상여에 넣은 부스트 시급은 위 인건비와 아래 직원별 급여에 '부스트 시급'으로 따로 보이고, 세무 보고서에는 급여에 합산돼요.{notYet > 0 ? ` 아직 안 넣은 ${won(notYet)}은 인건비에 빠져 있어요. 오른쪽 위 버튼으로 넣으세요.` : ''}
      </Text></HStack>
    </LedgerCard>
  )
}
