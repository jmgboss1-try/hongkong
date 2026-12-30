// 배달 레이스: 개근한 직원들이 스쿠터를 타고 달림. 상품을 먼저 뽑고 큰 상품 순서대로 결승에 들어옴
import { useEffect, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { AVATAR_CSS } from '../../lib/avatar'
import { GAME_CSS, drawPrize, amountOf, sfx, INK } from './shared'
import { Confetti } from './parts'

const BIKE = ['#C3261C', '#2B5C9E', '#2E7D45', '#B45309', '#6B4FA0', '#1D1B18', '#C77DA6', '#D9A441']
const W = 430, LANE_H = 86, TOP = 110, START = 40, FINISH = 1900

export default function RaceGame({ people, prizes, onResult }) {
  const [phase, setPhase] = useState('ready')   // ready → count → run → done
  const [count, setCount] = useState(3)
  const [xs, setXs] = useState(() => people.map(() => START))
  const [plan, setPlan] = useState(null)        // [{prize, rank, time, wob}]
  const [cheer, setCheer] = useState(0)
  const raf = useRef(0), timers = useRef([])
  useEffect(() => () => { cancelAnimationFrame(raf.current); timers.current.forEach(clearTimeout) }, [])
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms))

  function start() {
    const drawn = people.map(() => drawPrize(prizes))
    const ranked = drawn.map((p, i) => ({ i, k: amountOf(p) + Math.random() * 0.5 })).sort((a, b) => b.k - a.k)
    const pl = people.map((_, i) => { const rank = ranked.findIndex(r => r.i === i); return { prize:drawn[i], rank, time: 9 + rank * 0.7, wob: Math.random() * 6 } })
    setPlan(pl); setPhase('count'); setCount(3); sfx.beep()
    later(800, () => { setCount(2); sfx.beep() })
    later(1600, () => { setCount(1); sfx.beep() })
    later(2400, () => { setPhase('run'); sfx.beep(true); run(pl) })
  }
  function run(pl) {
    let t0
    const tick = ts => {
      t0 ??= ts
      const t = (ts - t0) / 1000
      // 앞서거니 뒤서거니 하다가 끝에는 정해진 시간에 들어옴
      setXs(pl.map(p => { const f = Math.min(1, t / p.time); return START + (FINISH - START) * Math.min(1, f + Math.sin(t * 1.7 + p.wob) * 0.07 * (1 - f) * Math.min(1, t / 1.5)) }))
      if (t < Math.max(...pl.map(p => p.time))) { raf.current = requestAnimationFrame(tick); return }
      setPhase('done'); sfx.win()
      pl.forEach((p, i) => onResult?.(people[i], p.prize))
    }
    raf.current = requestAnimationFrame(tick)
  }

  const H = TOP + people.length * LANE_H + 20
  const lead = Math.max(...xs)
  const cam = Math.max(0, Math.min(FINISH - W + 100, lead - W * 0.62))
  const moving = phase === 'run'

  return (
    <div className="gm"><style>{AVATAR_CSS + GAME_CSS}</style>
      {phase !== 'done' ? (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="배달 레이스">
          <rect width={W} height={TOP} fill="#8EC6E8"/>
          {Array.from({ length:22 }).map((_, i) => { const x = i * 120 - cam * 0.35, h = 46 + (i * 29) % 48; return (
            <g key={i}><rect x={x} y={TOP - h} width="92" height={h} fill={['#E8D9B0', '#D8C3B0', '#C9CED2', '#E7C9A0'][i % 4]}/>
              {[0, 1, 2].map(k => <rect key={k} x={x + 12 + k * 26} y={TOP - h + 12} width="14" height="14" fill="#5A7A96"/>)}</g>
          ) })}
          <rect y={TOP} width={W} height={H - TOP} fill="#4A4A4E"/>
          {people.map((_, i) => Array.from({ length:28 }).map((_, k) => <rect key={`${i}-${k}`} x={k * 80 - cam} y={TOP + i * LANE_H + LANE_H - 3} width="40" height="4" fill="#E8E4DC" opacity="0.6"/>))}
          {Array.from({ length:people.length * 4 + 1 }).map((_, k) => <g key={k}><rect x={FINISH + 40 - cam} y={TOP + k * LANE_H / 4} width="12" height={LANE_H / 4} fill={k % 2 ? '#fff' : INK}/><rect x={FINISH + 52 - cam} y={TOP + k * LANE_H / 4} width="12" height={LANE_H / 4} fill={k % 2 ? INK : '#fff'}/></g>)}
          {people.map((p, i) => {
            const x = xs[i] - cam, y = TOP + i * LANE_H + 6
            return (
              <g key={p.uid} transform={`translate(${x},${y})`}>
                {moving && [0, 1, 2].map(k => <circle key={k} className="gm-steam" cx={-18 - k * 13} cy={62 - k * 3} r={5 + k * 2 + (cheer % 2) * 2} fill="#D5D0C6" style={{ animationDuration:'.6s', animationDelay:`${k * 0.15}s` }}/>)}
                <g className={moving ? 'av-walk' : undefined}>
                  <Avatar look={{ ...p.look, hat:'redback', hold:'none' }} size={46} x={6} y={-2}/>
                  <rect x="-10" y="18" width="24" height="24" rx="3" fill="#F4F1EA" stroke={INK} strokeWidth="2"/><rect x="-6" y="24" width="16" height="7" fill="#C3261C"/>
                  <path d="M-10,44 H26 L38,58 H52 L58,30 H66 L70,62 H-8 Z" fill={BIKE[i % BIKE.length]} stroke={INK} strokeWidth="2" strokeLinejoin="round"/>
                  <rect x="54" y="24" width="18" height="6" rx="3" fill={INK}/><rect x="4" y="40" width="30" height="7" rx="3" fill={INK}/>
                </g>
                {[2, 60].map(cx => <g key={cx}><circle cx={cx} cy="65" r="10" fill={INK}/><circle cx={cx} cy="65" r="4" fill="#9AA0A6"/></g>)}
                <text x="30" y="80" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" stroke="#000" strokeWidth="3" paintOrder="stroke">{p.name}</text>
              </g>
            )
          })}
          {phase === 'count' && <text key={count} className="gm-pop" x={W / 2} y={H / 2 + 30} textAnchor="middle" fontSize="110" fontWeight="900" fill="#F6C343" stroke={INK} strokeWidth="8" paintOrder="stroke">{count}</text>}
        </svg>
      ) : (
        <svg viewBox={`0 0 ${W} ${120 + people.length * 74}`} role="img" aria-label="레이스 결과">
          <rect width={W} height={120 + people.length * 74} fill="#7A1710"/>
          <text x={W / 2} y="62" textAnchor="middle" fontSize="36" fontWeight="900" fill="#F6D47A">배달 완료!</text>
          {people.map((p, i) => ({ p, ...plan[i] })).sort((a, b) => a.rank - b.rank).map((r, k) => (
            <g key={r.p.uid} className="gm-pop" style={{ animationDelay:`${k * 0.25}s` }} transform={`translate(0,${92 + k * 74})`}>
              <rect x="40" width={W - 80} height="64" rx="12" fill={k === 0 ? '#FFF1C2' : '#FFF8E8'} stroke={k === 0 ? '#D9A441' : '#C9BBA4'} strokeWidth="4"/>
              <text x="90" y="42" textAnchor="middle" fontSize="28" fontWeight="900" fill={INK}>{k + 1}등</text>
              <Avatar look={r.p.look} size={42} x={140} y={6}/>
              <text x="200" y="41" fontSize="24" fontWeight="800" fill={INK}>{r.p.name}</text>
              <text x={W - 64} y="42" textAnchor="end" fontSize="28" fontWeight="900" fill={amountOf(r.prize) ? '#C3261C' : '#6E6A63'}>{r.prize}</text>
            </g>
          ))}
          <Confetti w={W} n={60}/>
        </svg>
      )}
      <div className="gm-bar">
        <div className="gm-msg">{{ ready:'개근 선수들, 출발 준비!', count:'준비...', run:'누가 먼저 배달할까요?', done:'한 달 개근 모두 고마워요!' }[phase]}</div>
        {phase === 'ready' && <button type="button" className="gm-btn" onClick={start}>출발</button>}
        {phase === 'run' && <button type="button" className="gm-btn" onClick={() => { setCheer(c => c + 1); sfx.tap() }}>응원하기 {cheer || ''}</button>}
      </div>
    </div>
  )
}
