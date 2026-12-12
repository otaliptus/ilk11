import { describe, expect, it } from "vitest"
import { scoreLimit } from "../functions/api/_lib/scoreLimit"
import { TokenBucket } from "@/lib/rate-limit"

describe("TokenBucket", () => {
  it("allows a burst and refills gradually up to its capacity", () => {
    const budget = new TokenBucket(2, 1000, 0)
    expect(budget.take(0)).toBe(0)
    expect(budget.take(0)).toBe(0)
    expect(budget.take(200)).toBe(300)
    expect(budget.take(500)).toBe(0)
    expect(budget.take(500)).toBe(500)
    expect(budget.take(5000)).toBe(0)
    expect(budget.take(5000)).toBe(0)
    expect(budget.take(5000)).toBe(500)
  })
})

it("returns a retry delay for an exhausted score allowance and leaves other players independent", () => {
  const request = new Request("https://play.example.test/api/scores")
  const device = crypto.randomUUID()
  for (let i = 0; i < 15; i++) expect(scoreLimit(request, device)).toBeNull()
  const limited = scoreLimit(request, device)
  expect(limited?.status).toBe(429)
  expect(Number(limited?.headers.get("Retry-After"))).toBeGreaterThan(0)
  expect(scoreLimit(request, crypto.randomUUID())).toBeNull()
})
