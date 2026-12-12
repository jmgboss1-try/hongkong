// 유니폼 불출대장 공용 (Uniform.jsx, 출퇴근 알림)
export const UNIFORM_ITEMS = [
  { key: 'apron', label: '앞치마', unit: '개', sizes: null },
  { key: 'short', label: '반팔 티셔츠', unit: '장', sizes: ['S', 'M', 'L', 'XL', '2XL'] },
  { key: 'long', label: '긴팔 티셔츠', unit: '장', sizes: ['S', 'M', 'L', 'XL', '2XL'] },
]
const byKey = Object.fromEntries(UNIFORM_ITEMS.map(it => [it.key, it]))

// '반팔 티셔츠 L 2장' (qty 0이면 개수 빼고)
export function uniformLabel(r) {
  const it = byKey[r.item] || { label: r.item, unit: '개' }
  return [it.label, r.size, r.qty ? `${r.qty}${it.unit}` : ''].filter(Boolean).join(' ')
}
