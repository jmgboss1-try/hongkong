// 황금 그릇 뽑기: 뚜껑 덮인 황금 그릇 9개를 섞고, 하나를 고르면 상품이 나옴
import { useEffect, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { AVATAR_CSS } from '../../lib/avatar'
import { GAME_CSS, drawPrize, amountOf, sfx } from './shared'
import { Confetti, Prize } from './parts'

const SPOT = i => [70 + (i % 3) * 110, 190 + Math.floor(i / 3) * 92]

export default function BowlGame({ player, prizes, onResult }) {
  const [phase, setPhase] = useState('ready')  // ready → shuffle → pick → open → done
  const [order, setOrder] = useState([0,1,2,3,4,5,6,7,8])   // order[그릇] = 자리
  const [picked, setPicked] = useState(null)
  const [inside, setInside] = useState([])
  const timers = useRef([])
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms))
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  function start() {
    // 그릇마다 속을 먼저 채움 (모두 상품 목록에서 같은 확률로)
    setInside(Array.from({ length:9 }, () => drawPrize(prizes)))
    setPhase('shuffle')
    for (let k = 0; k < 7; k++) later(k * 320, () => { setOrder(o => [...o].sort(() => Math.random() - 0.5)); sfx.toss() })
    later(7 * 320 + 200, () => setPhase('pick'))
  }
  function pick(b) {
    if (phase !== 'pick') return
    setPicked(b); setPhase('open'); sfx.ok()
    const prize = inside[b]
    later(1300, () => { setPhase('done'); amountOf(prize) > 0 ? sfx.win() : sfx.lose(); onResult?.(prize) })
  }
  const opened = b => (picked === b && phase !== 'pick') || phase === 'done'

  return (
    <div className="gm"><style>{AVATAR_CSS + GAME_CSS}</style>
      <svg viewBox="0 0 360 440" role="img" aria-label="황금 그릇 뽑기">
        <rect width="360" height="440" fill="#7A1710"/>
        {Array.from({ length:12 }).map((_, i) => <path key={i} d={`M180,60 L${i*68 - 220},440 L${i*68 - 186},440 Z`} fill="#8E1F16"/>)}
        <rect x="8" y="8" width="344" height="424" rx="10" fill="none" stroke="#D9A441" strokeWidth="4"/>
        <text x="180" y="50" textAnchor="middle" fontSize="26" fontWeight="900" fill="#F6D47A">황금 그릇 뽑기</text>
        <Avatar look={player.look} size={64} x={148} y={60}/>
        {order.map((spot, b) => {
          const [x, y] = SPOT(spot), prize = inside[b], up = opened(b), mine = picked === b
          return (
            <g key={b} onClick={() => pick(b)} style={{ transform:`translate(${x}px,${y}px)`, transition:'transform .28s ease-in-out', cursor: phase === 'pick' ? 'pointer' : 'default', opacity: phase === 'done' && !mine ? 0.45 : 1 }}>
              <rect x="-50" y="-44" width="100" height="84" fill="transparent"/>
              <ellipse cx="0" cy="30" rx="44" ry="8" fill="#00000055"/>
              <path d="M-42,6 Q-36,34 0,34 Q36,34 42,6 Z" fill="#C98A2E"/><ellipse cx="0" cy="6" rx="42" ry="11" fill="#E8B84B"/>
              {up && <g className="gm-pop"><ellipse cx="0" cy="6" rx="34" ry="8" fill="#FFF8E8"/><text y="4" textAnchor="middle" fontSize={prize.length > 6 ? 13 : 16} fontWeight="900" fill={amountOf(prize) ? '#C3261C' : '#6E6A63'} stroke="#FFF8E8" strokeWidth="4" paintOrder="stroke">{prize}</text></g>}
              <g className={phase === 'pick' ? 'gm-pulse' : undefined} style={{ transform: up ? 'translateY(-34px)' : 'none', opacity: up ? 0 : 1, transition:'transform .9s cubic-bezier(.3,1.5,.5,1), opacity .5s ease-in .5s', animationDelay:`${b * 0.08}s` }}>
                <path d="M-40,4 Q-38,-28 0,-30 Q38,-28 40,4 Z" fill="#F6C343" stroke="#A8741F" strokeWidth="2"/>
                <circle cx="0" cy="-33" r="7" fill="#E8B84B" stroke="#A8741F" strokeWidth="2"/>
                <path d="M-28,-8 Q-22,-22 -6,-24" fill="none" stroke="#FFF3C4" strokeWidth="4" strokeLinecap="round"/>
              </g>
              {mine && <rect x="-48" y="-44" width="96" height="84" rx="12" fill="none" stroke="#FFFFFF" strokeWidth="3"/>}
            </g>
          )
        })}
        {phase === 'done' && <><Confetti/><Prize x={180} y={232} prize={inside[picked]} name={player.name}/></>}
      </svg>
      <div className="gm-bar">
        <div className="gm-msg">{{ ready:`${player.name}님, 그릇을 섞을까요?`, shuffle:'섞는 중...', pick:'마음에 드는 그릇을 하나 골라요!', open:'두구두구...', done:'다른 그릇에는 이런 것들이 있었어요' }[phase]}</div>
        {phase === 'ready' && <button type="button" className="gm-btn" onClick={start}>섞기</button>}
      </div>
    </div>
  )
}
