// 야채 가격 '발주 때 챙길 야채' 문서 (vegPrices/orderList) 공용 부분
import { db } from '../firebase'
import { doc, getDoc, setDoc } from 'firebase/firestore'

export const REF = doc(db, 'vegPrices', 'orderList')
export const SEED = [
  { id: 'seed-saesong', name: '새송이버섯', note: '' },
  { id: 'seed-buchu', name: '부추', note: '' },
  { id: 'seed-sukju', name: '숙주', note: '' },
]
const pad = n => String(n).padStart(2, '0')
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

// 야채 가격의 '한꺼번에 저장'에서 부름: 오늘 체크한 품목으로 기록 (다시 읽고 고쳐 씀)
export async function commitChecks(ids) {
  const s = await getDoc(REF)
  const d = s.exists() ? s.data() : {}
  const day = todayStr()
  const checked = [...new Set([...(d.checked?.[day] || []), ...ids])]
  const skipped = (d.skipped?.[day] || []).filter(x => !ids.includes(x))
  await setDoc(REF, { list: d.list || SEED, checked: { [day]: checked }, skipped: { [day]: skipped } })
}

