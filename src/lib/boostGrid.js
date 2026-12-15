// 부스트 설정 표 (요일 × 타임, 만 원 단위) ↔ boost/config.rules. 화면은 components/BoostRulesEditor.jsx
export const SLOTS = [['am', '오전 타임'], ['pm', '오후 타임'], ['day', '하루 전체']]
export const ROWS = { wd: '평일 (월~금)', sat: '토요일', ev: '할인·이벤트 기간' }
const ROW_DAYS = { all: 'wd', weekday: 'wd', sat: 'sat', event: 'ev' }
const toMan = n => (+n > 0 ? String(+(+n / 10000).toFixed(1)) : '')
export const fromMan = v => { const n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return n > 0 ? Math.round(n * 10000) : 0 }
export const manIn = v => String(v).replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1')
export const manText = n => `${(+(n / 10000).toFixed(1)).toLocaleString('ko-KR')}만 원`
const emptyCells = () => ({ am: { s1: '', s2: '' }, pm: { s1: '', s2: '' }, day: { s1: '', s2: '' } })

// 저장된 조건 → 표
export function gridFromRules(rules) {
  const on = (rules || []).filter(r => r.on !== false && +r.threshold > 0)
  const slotRules = on.filter(r => r.slot !== 'day'), dayRules = on.filter(r => r.slot === 'day')
  // 금액은 오전·오후 하나, 하루 전체 하나 (하루 전체는 오전·오후 위에 더 받으니 따로 정함)
  const g = { amount: String(slotRules[0]?.amount || on[0]?.amount || 1000), dayAmount: String(dayRules[0]?.amount || 500), twoStep: on.some(r => +r.step1 > 0 && +r.step1 < +r.threshold),
    sat: on.some(r => r.days === 'sat') ? 'own' : on.some(r => (r.days || 'all') === 'all') || !on.length ? 'same' : 'none',
    ev: on.some(r => r.days === 'event') ? 'own' : 'same', useDay: on.some(r => r.slot === 'day'),
    cells: { wd: emptyCells(), sat: emptyCells(), ev: emptyCells() }, mixedAmount: new Set(slotRules.map(r => +r.amount)).size > 1 || new Set(dayRules.map(r => +r.amount)).size > 1 }
  for (const r of on) {
    const row = ROW_DAYS[r.days || 'all'] || 'wd', c = g.cells[row][r.slot]
    if (!c || c.s2) continue
    c.s2 = toMan(r.threshold); c.s1 = +r.step1 > 0 && +r.step1 < +r.threshold ? toMan(r.step1) : ''
  }
  return g
}

// 표 → 저장할 조건
export function rulesFromGrid(g) {
  const won = v => Math.round(+String(v ?? '').replace(/[^0-9]/g, '')) || 0
  const rows = [['wd', g.sat === 'same' ? 'all' : 'weekday'], ...(g.sat === 'own' ? [['sat', 'sat']] : []), ...(g.ev === 'own' ? [['ev', 'event']] : [])]
  const slots = SLOTS.filter(([sl]) => sl !== 'day' || g.useDay)
  const out = []
  for (const [row, days] of rows) for (const [sl, label] of slots) {
    const amount = won(sl === 'day' ? g.dayAmount : g.amount)
    const c = g.cells[row][sl], threshold = fromMan(c.s2), step1 = g.twoStep ? fromMan(c.s1) : 0
    if (!threshold || !amount) continue
    const name = days === 'all' ? label : `${row === 'wd' ? '평일' : row === 'sat' ? '토요일' : '이벤트'} ${label.replace(' 타임', '')}`
    out.push({ id: `${row}-${sl}`, name, slot: sl, days, threshold, step1: step1 > 0 && step1 < threshold ? step1 : 0, kind: 'wage', amount, on: true })
  }
  return out
}

// 표에서 바로 고칠 수 없는 잘못 (1단계 ≥ 2단계)
export function gridProblem(g) {
  if (!g.twoStep) return ''
  for (const row of Object.keys(ROWS)) for (const [sl, label] of SLOTS) {
    const c = g.cells[row][sl]
    if (fromMan(c.s1) && fromMan(c.s2) && fromMan(c.s1) >= fromMan(c.s2)) return `${ROWS[row]} ${label}: 1단계는 2단계보다 작아야 해요.`
  }
  return ''
}

