// Token bucket for short bursts. State is local to the isolate or room.
export class TokenBucket {
  private remaining: number
  private updatedAt: number

  constructor(private capacity: number, private windowMs: number, now = Date.now()) {
    this.remaining = capacity
    this.updatedAt = now
  }

  // Zero accepts the event. Otherwise return the wait for the next token.
  take(now = Date.now()): number {
    const interval = this.windowMs / this.capacity
    this.remaining = Math.min(this.capacity, this.remaining + Math.max(0, now - this.updatedAt) / interval)
    this.updatedAt = now
    if (this.remaining < 1) return Math.ceil((1 - this.remaining) * interval)
    this.remaining -= 1
    return 0
  }
}
