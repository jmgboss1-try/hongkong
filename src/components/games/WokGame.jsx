// 웍 불맛: 불을 키워 게이지를 채우면 웍을 돌리고, 완성된 짬뽕 그릇에서 상품이 나옴
import { useEffect, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { AVATAR_CSS } from '../../lib/avatar'
import { GAME_CSS, drawPrize, amountOf, sfx, clamp, INK } from './shared'
import { Confetti, Prize, Bowl } from './parts'

const FOOD = ['#C3261C', '#2E7D45', '#F6C343', '#FFFFFF', '#F08A4B', '#E8D9B0']

export default function WokGame({ player, prizes, onResult }) {
  const [phase, setPhase] = useState('ready')   // ready → cook → toss → serve → done
  const [heat, setHeat] = useState(0)
  const [prize, setPrize] = useState(null)
  const timers = useRef([])
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms))
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  // 가만히 있으면 불이 조금씩 줄어듦
  useEffect(() => {
    if (phase !== 'cook') return
    const id = setInterval(() => setHeat(h => (h >= 100 ? h : Math.max(0, h - 1.4))), 100)
    return () => clearInterval(id)
  }, [phase])

  function press() {
    if (phase === 'ready') { setPrize(drawPrize(prizes)); setPhase('cook'); sfx.ok(); return }
    if (phase !== 'cook') return
    const next = clamp(heat + 9, 0, 100)
    setHeat(next); sfx.fire(next)
    if (next < 100) return
    setPhase('toss')
    ;[0, 600, 1200].forEach(t => later(t, sfx.toss))
    later(1900, () => setPhase('serve'))
    later(3300, () => { setPhase('done'); amountOf(prize) > 0 ? sfx.win() : sfx.lose(); onResult?.(prize) })
  }

  const cooking = phase === 'cook' || phase === 'toss'
  const fire = phase === 'cook' ? heat : phase === 'toss' ? 100 : 6
  const msg = { ready:`${player.name} 셰프, 주문 들어왔어요!`, cook: heat > 70 ? '불맛 난다! 조금만 더!' : heat > 30 ? '좋아요, 계속 눌러요!' : '버튼을 빠르게 눌러 불을 키워요', toss:'웍 돌리기!', serve:'짬뽕 나왔습니다~', done: amountOf(prize) > 0 ? '불맛 최고!' : '맛은 최고였어요!' }[phase]

  return (
    <div className="gm"><style>{AVATAR_CSS + GAME_CSS}</style>
      <svg viewBox="0 0 360 440" role="img" aria-label="웍 불맛 게임">
        {/* 주방 벽 타일·후드 */}
        <rect width="360" height="440" fill="#D9DCDD"/>
        {Array.from({ length:12 }).map((_, r) => Array.from({ length:9 }).map((_, c) => <rect key={`${r}-${c}`} x={c*42 - (r%2)*21} y={r*26} width="40" height="24" fill="#E7E9E8"/>))}
        <path d="M40,0 H320 L290,54 H70 Z" fill="#9AA0A6" stroke="#5E6268" strokeWidth="2"/><rect x="70" y="54" width="220" height="10" fill="#7C8187"/>
        <rect x="18" y="84" width="70" height="30" rx="4" fill="#C3261C"/><text x="53" y="104" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">홍콩반점</text>
        {/* 셰프 */}
        <g className={phase === 'toss' ? 'gm-shake' : undefined}>
          <Avatar look={{ ...player.look, hat:'chef', top:'chef', hold:'ladle' }} pose={cooking ? 'work' : 'idle'} size={128} x={116} y={118}/>
        </g>
        {/* 화구와 불 */}
        <rect y="330" width="360" height="110" fill="#8A9097"/><rect y="330" width="360" height="8" fill="#C9CED2"/>
        <ellipse cx="180" cy="338" rx="70" ry="10" fill="#2F2B28"/>
        {[-46, -24, 0, 24, 46].map((dx, i) => { const h = (fire / 100) * (i === 2 ? 112 : i % 2 ? 92 : 68) + 8; return (
          <g key={dx} className="gm-flame" style={{ animationDelay:`${i * 0.05}s` }}>
            <path d={`M${180+dx-17},338 Q${180+dx-14},${338-h*0.5} ${180+dx*1.25},${338-h} Q${180+dx+14},${338-h*0.5} ${180+dx+17},338 Z`} fill="#E8572A"/>
            <path d={`M${180+dx-8},338 Q${180+dx-6},${338-h*0.3} ${180+dx},${338-h*0.6} Q${180+dx+6},${338-h*0.3} ${180+dx+8},338 Z`} fill="#F6C343"/>
          </g>
        ) })}
        {/* 웍과 재료 */}
        <g className={phase === 'toss' ? 'gm-shake' : undefined}>
          <path d="M104,278 Q114,322 180,324 Q246,322 256,278 Z" fill="#2F2B28" stroke={INK} strokeWidth="3"/>
          <ellipse cx="180" cy="278" rx="76" ry="13" fill="#4A4440" stroke="#6E6A63" strokeWidth="3"/>
          <rect x="254" y="272" width="66" height="11" rx="5" fill="#5A4636"/>
          {phase !== 'serve' && phase !== 'done' && Array.from({ length:16 }).map((_, i) => (
            <rect key={i} x={126 + (i*37) % 104} y={272 + (i % 3) * 3} width="9" height="7" rx="2" fill={FOOD[i % FOOD.length]}>
              {phase === 'toss' && <animate attributeName="y" values={`${272};${140 + (i*23) % 80};${274}`} dur="0.6s" repeatCount="3" begin={`${(i % 4) * 0.03}s`}/>}
            </rect>
          ))}
        </g>
        {(phase === 'serve' || phase === 'done') && <g className="gm-pop">
          {[-22, 0, 22].map((dx, i) => <path key={dx} className="gm-steam" style={{ animationDelay:`${i * 0.5}s` }} d={`M${180+dx},338 q-10,-12 0,-22 q10,-10 0,-22`} fill="none" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round"/>)}
          <Bowl x={180} y={360} s={1.7}/>
        </g>}
        {/* 불맛 게이지 */}
        <rect x="326" y="120" width="20" height="190" rx="10" fill="#FFFFFF" stroke="#5E6268" strokeWidth="2"/>
        <rect x="329" y={123 + 184 * (1 - heat/100)} width="14" height={184 * heat/100} rx="7" fill={heat > 70 ? '#C3261C' : heat > 30 ? '#E8742A' : '#F6C343'}/>
        <text x="336" y="326" textAnchor="middle" fontSize="11" fontWeight="800" fill={INK}>불맛</text>
        {phase === 'done' && <><Confetti/><Prize x={180} y={170} prize={prize} name={player.name}/></>}
      </svg>
      <div className="gm-bar">
        <div className="gm-msg">{msg}</div>
        {(phase === 'ready' || phase === 'cook') && <button type="button" className="gm-btn" onClick={press}>{phase === 'ready' ? '요리 시작' : '불 키우기'}</button>}
      </div>
    </div>
  )
}
