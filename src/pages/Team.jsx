import { useEffect, useState } from 'react'
import { db } from '../firebase'
import { collection, getDocs } from 'firebase/firestore'
import GradeBadge from '../astryx/GradeBadge'
import { VStack } from '@astryxdesign/core/Layout'
import { Text, Heading } from '@astryxdesign/core/Text'
import { Card } from '@astryxdesign/core/Card'
import { Grid } from '@astryxdesign/core/Grid'
import { HStack } from '@astryxdesign/core/Layout'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'
import CharAvatar from '../components/Avatar'
import { lookOf, defaultLook, AVATAR_CSS } from '../lib/avatar'
import { loadAvatarRules, perfectStreaks, tenureMonths, canUse, allowedLook } from '../lib/avatarRules'
import { AstryxPage, PageHeader, Legacy } from '../astryx/AstryxPage'

// 팀원 캐릭터: 매장 화면과 같은 규칙으로 (쓸 수 없는 아이템은 기본으로)
function TeamChar({ u, rules, streak }) {
  const look = allowedLook(lookOf(u), key => canUse(key, { rules, user:u, streak, tenure:tenureMonths(u.joinDate) }), defaultLook(u.uid))
  return (
    <Legacy><div style={{ background:'#EFE6D8', borderRadius:6, padding:'6px 0', display:'flex', justifyContent:'center' }}>
      <svg width="120" height="160" viewBox="-30 -50 210 290" aria-label={`${u.name} 캐릭터`}><CharAvatar look={look} size={150} pose="work" role={u.position}/></svg>
    </div></Legacy>
  )
}


export default function Team() {
  const [employees, setEmployees] = useState([])
  const [loading, setLoading] = useState(true)
  const [rules, setRules] = useState(null)
  const [streaks, setStreaks] = useState({})
  const { user } = useAuth()
  const nav = useNavigate()

  // 재직 중인 직원 이름·입사일만 (예전 meta 문서에는 시급이 들어 있어 더 이상 읽지 않음)
  useEffect(()=>{
    getDocs(collection(db,'users')).then(snap => {
      const list = []
      snap.forEach(d => {
        const u = d.data()
        if (u.status === 'approved' && !['owner','store','investor'].includes(u.role) && u.name)
          list.push({ ...u, uid:d.id, name:String(u.name), joinDate:u.joinDate || '' })
      })
      list.sort((a,b) => (a.joinDate || '9') < (b.joinDate || '9') ? -1 : 1)
      setEmployees(list)
      perfectStreaks(list).then(setStreaks).catch(() => {})
    }).catch(e => console.error(e)).finally(() => setLoading(false))
    loadAvatarRules().then(setRules)
  },[])

  return (
    <AstryxPage>
    <VStack gap={4}>
      <Legacy><style>{AVATAR_CSS}</style></Legacy>
      <PageHeader title="팀원 소개" sub="홍콩반점 중앙대점 함께하는 멤버들과 캐릭터"/>
      {loading ? <Text color="secondary">불러오는 중...</Text> : <>
        <Card variant="red" padding={4}>
          <VStack gap={1}>
            <Heading level={3}>홍콩반점 중앙대점</Heading>
            <Text color="inherit">총 {employees.length}명이 함께하고 있어요</Text>
          </VStack>
        </Card>
        <Grid columns={{ minWidth: 200, repeat: 'fill' }} gap={3}>
          {employees.map(e => (
            <Card key={e.uid} padding={4}>
              <VStack gap={2}>
                {rules && <TeamChar u={e} rules={rules} streak={streaks[e.uid] || 0}/>}
                <HStack gap={2} vAlign="center"><Heading level={4}>{e.name}</Heading>{e.uid === user?.uid && <Badge variant="info" label="나"/>}</HStack>
                <GradeBadge joinDate={e.joinDate}/>
                {e.joinDate && <Text type="supporting" color="secondary" hasTabularNumbers>입사일 {e.joinDate}</Text>}
                {e.uid === user?.uid && <Button size="sm" label="내 캐릭터 꾸미기" onClick={() => nav('/my-schedule')}/>}
              </VStack>
            </Card>
          ))}
        </Grid>
      </>}
    </VStack>
    </AstryxPage>
  )
}
