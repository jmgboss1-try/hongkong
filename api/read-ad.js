// 쿠팡이츠 광고 화면 캡처 인식 — 기간과 광고 성과 숫자를 Claude로 읽어 돌려줌 (매출분석 → 쿠팡 광고 비교)
//
// Vercel 서버 함수 (POST /api/read-ad)
//   요청: Authorization: Bearer <Firebase ID 토큰>, body { image: 'data:image/jpeg;base64,...' }
//   응답: { from, to, orders, sales, views, clicks, cost, newc, notes }
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { createRemoteJWKSet, jwtVerify } from 'jose'

const FIREBASE_KEYS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

const num = z.number().int().nullable()
const Ad = z.object({
  from:   z.string().nullable().describe('조회 기간 시작일 YYYY-MM-DD'),
  to:     z.string().nullable().describe('조회 기간 종료일 YYYY-MM-DD'),
  orders: num.describe('광고 성과 요약의 "주문수" (건)'),
  sales:  num.describe('광고 성과 요약의 "매출" (원)'),
  views:  num.describe('"노출수"'),
  clicks: num.describe('"클릭수"'),
  cost:   num.describe('"비용" (광고비, 원)'),
  newc:   num.describe('"신규 고객" (명)'),
  notes:  z.string().describe('읽기 애매했던 점 (한국어, 없으면 빈 문자열)'),
})

const PROMPT = `쿠팡이츠 사장님 사이트의 "광고 성과 요약" 화면 캡처예요. 요약 칸의 숫자와 조회 기간을 읽어 주세요.
- 기간은 "26.10.01 ~ 26.12.23"처럼 적혀 있으면 2026-10-01, 2026-12-23이에요.
- 아래 그래프의 눈금 숫자는 읽지 마세요. 요약 칸의 숫자만 써요.
- 숫자는 쉼표 없이 정수로. 보이지 않는 값은 null.`

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST만 가능해요' })
  if (!process.env.ANTHROPIC_API_KEY) return res.status(500).json({ error: '서버에 ANTHROPIC_API_KEY가 설정되지 않았어요' })

  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || 'terry-hongkong'
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  try {
    await jwtVerify(token, FIREBASE_KEYS, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId })
  } catch {
    return res.status(401).json({ error: '로그인이 필요해요' })
  }

  const m = String(req.body?.image || '').match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/)
  if (!m) return res.status(400).json({ error: '사진 형식이 올바르지 않아요' })

  try {
    const client = new Anthropic()
    const response = await client.messages.parse({
      model: 'claude-haiku-5-5',
      max_tokens: 16000,
      output_config: { effort: 'low', format: zodOutputFormat(Ad) },
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } },
        { type: 'text', text: PROMPT },
      ] }],
    })
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      return res.status(422).json({ error: '캡처에서 숫자를 읽지 못했어요' })
    }
    return res.status(200).json(response.parsed_output)
  } catch (err) {
    console.error(err)
    if (err instanceof Anthropic.RateLimitError) return res.status(429).json({ error: '요청이 많아요. 잠시 후 다시 시도해 주세요' })
    if (err instanceof Anthropic.APIError) return res.status(502).json({ error: `사진 인식 서버 오류 (${err.status})` })
    return res.status(500).json({ error: '사진을 읽는 중 오류가 발생했어요' })
  }
}
