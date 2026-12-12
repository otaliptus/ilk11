import { TokenBucket } from "../../../lib/rate-limit"

// Both score endpoints share these limits. Bound memory and keep a larger
// allowance for schools and households using a shared network.
const budgets = new Map<string, TokenBucket>()

function take(key: string, capacity: number): number {
  const bucket = budgets.get(key) ?? new TokenBucket(capacity, 60_000)
  budgets.delete(key)
  budgets.set(key, bucket)
  if (budgets.size > 4096) {
    const oldest = budgets.keys().next().value
    if (oldest !== undefined) budgets.delete(oldest)
  }
  return bucket.take()
}

export function scoreLimit(request: Request, deviceId: string): Response | null {
  const ip = request.headers.get("CF-Connecting-IP")?.trim()
  const wait = (ip && take(`ip:${ip}`, 60)) || take(`device:${deviceId}`, 15)
  if (!wait) return null
  return Response.json({ error: "Çok fazla istek. Lütfen biraz bekle." }, {
    status: 429,
    headers: { "Retry-After": String(Math.ceil(wait / 1000)), "Cache-Control": "no-store" },
  })
}
