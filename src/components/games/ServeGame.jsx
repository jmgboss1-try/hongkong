// 홀 서빙: 우리 매장 도면에서 내 캐릭터로 음식 3개를 맞는 테이블에 배달하면 마지막 손님이 팁(상품)을 줌
import { useEffect, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { AVATAR_CSS, randomLook } from '../../lib/avatar'
import { MAP_W, MAP_H, NODES, TABLES, route, seatAisle } from '../../lib/storeMap'
import { GAME_CSS, drawPrize, amountOf, sfx, clamp } from './shared'
import { Confetti, Prize, Bowl } from './parts'

const MENU = [{ name:'짬뽕', hold:'jjamppong', color:'#C3261C' }, { name:'짜장면', hold:'jjajang', color:'#3B2A1E' }, { name:'탕수육', hold:'tangsu', color:'#D9A441' }]
const HOME = 'c3', SPEED = 260, VIEW_W = 520
const DINING = TABLES.filter(t => !t.bar)
const shuffle = a => [...a].sort(() => Math.random() - 0.5)

export default function ServeGame({ player, prizes, onResult }) {
  const [phase, setPhase] = useState('ready')   // ready → pick(주방에서 받기) → carry → done
  const [orders, setOrders] = useState([])
  const [done, setDone] = useState(0)
  const [pos, setPos] = useState({ x:NODES[HOME][0], y:NODES[HOME][1], node:HOME })
  const [walking, setWalking] = useState(false)
  const [say, setSay] = useState(null)          // { x, y, text }
  const [prize, setPrize] = useState(null)
  const [sec, setSec] = useState(0)
  const raf = useRef(0), sayTimer = useRef(0)
  useEffect(() => () => { cancelAnimationFrame(raf.current); clearTimeout(sayTimer.current) }, [])
  useEffect(() => {
    if (phase !== 'pick' && phase !== 'carry') return
    const id = setInterval(() => setSec(s => s + 1), 1000)
    return () => clearInterval(id)
  }, [phase])

  const bubble = (x, y, text) => { clearTimeout(sayTimer.current); setSay({ x, y, text }); sayTimer.current = setTimeout(() => setSay(null), 1800) }
  const order = orders[done]

  // 통로를 따라 걸어간 뒤 then 실행
  function walk(to, then) {
    const pts = route(pos.node, to).map(n => NODES[n])
    pts.unshift([pos.x, pos.y])
    let i = 1, last, x = pos.x, y = pos.y, stepped = 0
    setWalking(true)
    const tick = ts => {
      let left = SPEED * Math.min(0.05, last === undefined ? 0 : (ts - last) / 1000)
      last = ts
      stepped += left
      if (stepped > 48) { stepped = 0; sfx.step() }
      while (i < pts.length) {
        const d = Math.hypot(pts[i][0] - x, pts[i][1] - y)
        if (d > left) { x += (pts[i][0] - x) / d * left; y += (pts[i][1] - y) / d * left; break }
        left -= d; [x, y] = pts[i]; i++
      }
      if (i < pts.length) { setPos(p => ({ ...p, x, y })); raf.current = requestAnimationFrame(tick); return }
      setPos({ x, y, node:to }); setWalking(false); then()
    }
    raf.current = requestAnimationFrame(tick)
  }

  function start() {
    setOrders(shuffle(DINING).slice(0, 3).map((t, i) => ({ table:t, menu:MENU[i], seat:Math.floor(Math.random() * t.seats.length), look:{ ...randomLook(), special:[] } })))
    setPrize(drawPrize(prizes)); setDone(0); setSec(0); setPhase('pick'); sfx.ok()
    bubble(NODES[HOME][0], 120, '요리 나왔어요!')
  }
  function tapKitchen() {
    if (phase !== 'pick' || walking) return
    walk(HOME, () => { setPhase('carry'); sfx.ok(); bubble(NODES[HOME][0], 120, `${order.table.id}번 테이블 ${order.menu.name}!`) })
  }
  function tapTable(t) {
    if (phase !== 'carry' || walking) return
    walk(seatAisle(t.id, 0), () => {
      const [sx, sy] = t.seats[0]
      if (t.id !== order.table.id) { sfx.no(); bubble(sx, sy - 40, '저희 안 시켰는데요?'); return }
      const [cx, cy] = order.table.seats[order.seat]
      sfx.ok(); bubble(cx, cy - 40, done === 2 ? '친절해요! 팁 드릴게요' : '맛있게 먹겠습니다!')
      const n = done + 1
      setDone(n)
      if (n < 3) { setPhase('pick'); return }
      setPhase('done'); setTimeout(() => { amountOf(prize) > 0 ? sfx.win() : sfx.lose() }, 300); onResult?.(prize)
    })
  }

  // 카메라: 걷는 동안은 캐릭터를, 서 있을 때는 다음에 눌러야 할 곳(주방·테이블)을 비춤
  const focus = walking ? pos.x : phase === 'pick' ? NODES[HOME][0] : phase === 'carry' ? order.table.x + order.table.w / 2 : pos.x
  const camX = clamp(focus - VIEW_W / 2, 0, MAP_W - VIEW_W)
  const msg = phase === 'ready' ? `${player.name}님, 점심 피크 타임이에요!` : phase === 'pick' ? '위쪽 주방(빨간 표시)을 눌러 요리를 받아요' : phase === 'carry' ? `${order.table.id}번 테이블을 눌러 ${order.menu.name}을(를) 가져다줘요` : `3개 모두 배달 완료! ${sec}초`

  return (
    <div className="gm"><style>{AVATAR_CSS + GAME_CSS}</style>
      <svg viewBox={`0 0 ${VIEW_W} ${MAP_H}`} role="img" aria-label="홀 서빙 게임">
        <g style={{ transform:`translateX(${-camX}px)`, transition:`transform ${walking ? '.15s' : '.6s'} ease-out` }}>
        <rect width={MAP_W} height={MAP_H} fill="#4E4E4E"/>
        {Array.from({ length:20 }).map((_, r) => Array.from({ length:30 }).map((_, c) => (r + c) % 2 ? null : <rect key={`${r}-${c}`} x={c*32} y={r*32} width="32" height="32" fill="#474747"/>))}
        <rect x="48" y="8" width="529" height="168" fill="#D3D6D9"/>
        <rect width={MAP_W} height="8" fill="#EDE6D6"/><rect width="8" height={MAP_H} fill="#EDE6D6"/><rect x={MAP_W-8} width="8" height={MAP_H} fill="#EDE6D6"/>
        <rect y={MAP_H-8} width="448" height="8" fill="#EDE6D6"/><rect x="542" y={MAP_H-8} width={MAP_W-542} height="8" fill="#EDE6D6"/>
        {/* 주방 */}
        {[0,1,2].map(i => <g key={i}><rect x={120 + i*66} y="92" width="66" height="42" fill="#A9AEB4" stroke="#7C8187"/><rect className="gm-flame" x={139 + i*66} y="116" width="28" height="9" fill="#E8742A"/><ellipse cx={153 + i*66} cy="111" rx="22" ry="12" fill="#2F2B28"/></g>)}
        <rect x="120" y="134" width="457" height="40" fill="#B9BEC3" stroke="#7C8187"/><text x="300" y="159" textAnchor="middle" fontSize="14" fontWeight="800" fill="#4A4744">조리대</text>
        <rect x="577" y="8" width="8" height="258" fill="#EDE6D6"/>
        <rect x="8" y="340" width="44" height="272" fill="#D8D2C4"/><rect x="52" y="356" width="60" height="72" fill="#3B4A5A"/><rect x="56" y="498" width="64" height="114" fill="#6A5A48"/>
        <rect x="378" y="566" width="58" height="40" fill="#1D1B18"/><rect x="384" y="571" width="46" height="22" fill="#7FB2D9"/>
        <rect x="582" y="272" width="126" height="58" fill="#C3261C"/><text x="645" y="308" textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff">셀프바</text>
        {/* 테이블·손님 */}
        {TABLES.map(t => {
          const target = phase === 'carry' && order?.table.id === t.id
          const served = orders.slice(0, done).find(o => o.table.id === t.id)
          const guest = orders.find(o => o.table.id === t.id)
          return (
            <g key={t.id} onClick={() => tapTable(t)} style={{ cursor: phase === 'carry' ? 'pointer' : 'default' }}>
              <rect x={t.x - 24} y={t.y - 24} width={t.w + 48} height={t.h + 48} fill="transparent"/>
              {t.seats.map(([x, y], i) => <rect key={i} x={x-9} y={y-7} width="18" height="14" fill="#C9CBCE" stroke="#8D9297"/>)}
              {guest && <Avatar look={guest.look} size={30} apron={false} x={guest.table.seats[guest.seat][0] - 15} y={guest.table.seats[guest.seat][1] - 32}/>}
              <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="4" fill="#B98A54" stroke="#6E4E2C" strokeWidth="3"/>
              <text x={t.x + t.w/2} y={t.y + t.h/2 + 8} textAnchor="middle" fontSize="22" fontWeight="900" fill="#FFF3DD">{t.id}</text>
              {served && <Bowl x={t.x + t.w/2} y={t.y + 10} s={0.45} color={served.menu.color}/>}
              {target && <g transform={`translate(${t.x + t.w/2},${t.y - 34})`}><g className="gm-pulse"><path d="M-13,-16 H13 L0,6 Z" fill="#F6C343" stroke="#7A5A10" strokeWidth="2"/></g></g>}
            </g>
          )
        })}
        {/* 주방 창구 */}
        <g onClick={tapKitchen} style={{ cursor: phase === 'pick' ? 'pointer' : 'default' }}>
          <rect x="240" y="120" width="120" height="100" fill="transparent"/>
          {phase === 'pick' && <><g className="gm-pulse"><rect x="264" y="136" width="72" height="36" rx="6" fill="#C3261C"/></g><Bowl x={300} y={146} s={0.55} color={order.menu.color}/></>}
        </g>
        <g style={{ pointerEvents:'none' }}>
          <Avatar look={{ ...player.look, hold: phase === 'carry' ? order.menu.hold : 'tray' }} role="hall" pose={walking ? 'walk' : 'idle'} size={46} x={pos.x - 23} y={pos.y - 52}/>
          <text x={pos.x} y={pos.y + 14} textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" stroke="#000" strokeWidth="3" paintOrder="stroke">{player.name}</text>
        </g>
        {say && <g transform={`translate(${clamp(say.x, camX + 100, camX + VIEW_W - 100)},${Math.max(30, say.y)})`}><g className="gm-pop">
          <rect x="-96" y="-22" width="192" height="32" rx="10" fill="#fff" stroke="#1D1B18" strokeWidth="2"/>
          <text textAnchor="middle" y="-1" fontSize="15" fontWeight="800" fill="#1D1B18">{say.text}</text></g></g>}
        </g>
        {phase === 'done' && <><Confetti w={VIEW_W}/><Prize x={VIEW_W/2} y={300} prize={prize} name={player.name} k={1.4}/></>}
      </svg>
      <div className="gm-bar">
        <div className="gm-msg">{msg}</div>
        {phase === 'ready' ? <button type="button" className="gm-btn" onClick={start}>서빙 시작</button>
          : phase !== 'done' && <div className="gm-sub">배달 {done}/3 · {sec}초</div>}
      </div>
    </div>
  )
}
