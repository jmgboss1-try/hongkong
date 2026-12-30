// 개근 게임 공통: 상품 뽑기, 효과음, 움직임 CSS
// 상품은 항상 먼저 무작위로 정해지고 게임은 그걸 보여 주는 연출 (손재주로 결과가 달라지지 않음)
import { parseAmount } from '../../lib/rewards'

export const INK = '#1D1B18'
export const drawPrize = prizes => prizes[Math.floor(Math.random() * prizes.length)] || '꽝'
export const amountOf = parseAmount
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

let ctx = null, muted = false
export const setMuted = m => { muted = m }
function tone(freq, dur, type = 'square', vol = 0.06, delay = 0, slide) {
  if (muted) return
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(freq, t)
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur)
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur)
  } catch { /* 소리를 못 냄 */ }
}
export const sfx = {
  tap: () => tone(420, 0.07, 'square', 0.04),
  fire: p => tone(120 + p * 3, 0.18, 'sawtooth', 0.05, 0, 320 + p * 4),
  toss: () => tone(300, 0.25, 'triangle', 0.08, 0, 700),
  step: () => tone(160, 0.03, 'triangle', 0.03),
  ok: () => { tone(660, 0.1); tone(880, 0.16, 'square', 0.06, 0.1) },
  no: () => tone(200, 0.3, 'sawtooth', 0.06, 0, 90),
  beep: hi => tone(hi ? 900 : 500, hi ? 0.4 : 0.15),
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.5 : 0.14, 'square', 0.06, i * 0.12)),
  lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.25, 'triangle', 0.08, i * 0.18)),
}

export const GAME_CSS = `
.gm { font-family: inherit; color: #F7F1E3; background: #1F1712; border-radius: 12px; overflow: hidden; user-select: none; -webkit-user-select: none; touch-action: manipulation; max-width: 100% }
.gm svg { display: block; width: 100% }
.gm-bar { display: flex; flex-direction: column; gap: 8px; padding: 12px; text-align: center }
.gm-msg { font-size: 16px; font-weight: 700; min-height: 24px }
.gm-sub { font-size: 13px; color: #C9BBA4 }
.gm-btn { font: inherit; font-size: 18px; font-weight: 800; border: 0; border-radius: 10px; padding: 14px 18px; background: #C3261C; color: #fff; box-shadow: 0 4px 0 #7A150F; cursor: pointer }
.gm-btn:active { transform: translateY(3px); box-shadow: 0 1px 0 #7A150F }
.gm-btn:disabled { opacity: .45; cursor: default }
.gm-pop { animation: gmPop .5s cubic-bezier(.2,1.6,.4,1) both; transform-box: fill-box; transform-origin: center }
.gm-shake { animation: gmShake .18s linear infinite }
.gm-flame { animation: gmFlame .22s ease-in-out infinite; transform-box: fill-box; transform-origin: 50% 100% }
.gm-steam { animation: gmSteam 1.8s ease-out infinite }
.gm-fall { animation: gmFall 1.8s linear infinite }
.gm-pulse { animation: gmPulse .9s ease-in-out infinite; transform-box: fill-box; transform-origin: center }
@keyframes gmPop { from { opacity: 0; transform: scale(.3) } to { opacity: 1; transform: scale(1) } }
@keyframes gmShake { 0%,100% { transform: translate(0,0) } 25% { transform: translate(2px,-1px) } 75% { transform: translate(-2px,1px) } }
@keyframes gmFlame { 0%,100% { transform: scaleY(1) } 50% { transform: scaleY(1.18) } }
@keyframes gmSteam { 0% { opacity: 0; transform: translateY(0) } 30% { opacity: .8 } 100% { opacity: 0; transform: translateY(-34px) } }
@keyframes gmFall { from { transform: translateY(-40px) } to { transform: translateY(560px) } }
@keyframes gmPulse { 0%,100% { transform: scale(1) } 50% { transform: scale(1.12) } }
`
