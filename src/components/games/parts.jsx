// 게임에서 같이 쓰는 그림 조각
import { INK, amountOf } from './shared'

const CONFETTI = ['#C3261C', '#F6C343', '#2E7D45', '#2B5C9E', '#FFFFFF', '#E8899A']
export function Confetti({ w = 360, n = 46 }) {
  return <g style={{ pointerEvents:'none' }}>{Array.from({ length:n }).map((_, i) => (
    <rect key={i} className="gm-fall" x={(i * 61) % w} y={0} width={i % 3 ? 6 : 9} height={i % 2 ? 10 : 6} fill={CONFETTI[i % CONFETTI.length]}
      style={{ animationDelay:`${-(i % 17) * 0.11}s`, animationDuration:`${1.6 + (i % 5) * 0.25}s` }}/>
  ))}</g>
}

// 결과 카드 (그림 가운데)
export function Prize({ x, y, prize, name, k = 1 }) {
  const win = amountOf(prize) > 0
  return (
    <g transform={`translate(${x},${y}) scale(${k})`}>
      <g className="gm-pop">
        <rect x="-120" y="-64" width="240" height="128" rx="14" fill="#FFF8E8" stroke={win ? '#D9A441' : '#8D9297'} strokeWidth="6"/>
        <text textAnchor="middle" y="-30" fontSize="14" fontWeight="700" fill="#6E6A63">{name ? `${name}님` : '결과'}</text>
        <text textAnchor="middle" y="14" fontSize={prize.length > 9 ? 24 : 36} fontWeight="900" fill={win ? '#C3261C' : INK}>{prize}</text>
        <text textAnchor="middle" y="46" fontSize="13" fontWeight="700" fill="#6E6A63">{win ? '한 달 개근 고마워요!' : '아쉽지만 다음 달에 또!'}</text>
      </g>
    </g>
  )
}

export function Bowl({ x, y, s = 1, color = '#C3261C' }) {
  return (
    <g transform={`translate(${x},${y}) scale(${s})`}>
      <path d="M-40,0 Q-36,30 0,32 Q36,30 40,0 Z" fill="#F4F1EA" stroke="#8A8378" strokeWidth="2"/>
      <ellipse cx="0" cy="0" rx="40" ry="12" fill="#FFFFFF" stroke="#8A8378" strokeWidth="2"/>
      <ellipse cx="0" cy="0" rx="32" ry="8" fill={color}/>
      <path d="M-18,-1 q6,-5 12,0 q6,5 12,0 q6,-5 12,0" fill="none" stroke="#F6D47A" strokeWidth="2.5"/>
      <rect x="6" y="-6" width="9" height="6" fill="#2E7D45"/><circle cx="-12" cy="-3" r="4" fill="#FFFFFF"/><circle cx="20" cy="1" r="3.5" fill="#F08A4B"/>
      <path d="M-30,14 Q0,26 30,14" fill="none" stroke="#C3261C" strokeWidth="3"/>
    </g>
  )
}
