// 보건증 (건강진단결과서): 검진일부터 1년 유효. 끝나기 30일 전부터 출퇴근 화면·인원관리에 알림
//  검진일은 userPrivate/{uid}.healthCertDate (개인 정보: 본인과 사장님만)
export const CERT_WARN_DAYS = 30
const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function certStatus(date, now = new Date()) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { level: 'none' }
  const [y, m, d] = date.split('-').map(Number)
  const end = new Date(y + 1, m - 1, d - 1)          // 1년 되는 날 전날까지
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const daysLeft = Math.round((end - today) / 86400000)
  const level = daysLeft < 0 ? 'expired' : daysLeft <= CERT_WARN_DAYS ? 'soon' : 'ok'
  return { level, until: ymd(end), daysLeft, untilLabel: `${end.getFullYear()}년 ${end.getMonth() + 1}월 ${end.getDate()}일` }
}
