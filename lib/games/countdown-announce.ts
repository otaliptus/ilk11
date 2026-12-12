import type { AnnouncePoliteness } from "@/components/live-announcer"

export interface CountdownAnnouncement {
  message: string
  politeness: AnnouncePoliteness
}

/**
 * Returns a discrete countdown announcement when crossing 30s, 10s, 5s, or expiry (0s).
 * Returns null on normal per-second ticks or already-expired initial renders.
 */
export function getCountdownAnnouncement(
  prevLeft: number | null,
  left: number
): CountdownAnnouncement | null {
  if (prevLeft === null) {
    if (left === 30) return { message: "30 saniye kaldı", politeness: "polite" }
    return null
  }
  if (left === prevLeft) return null
  if (left > prevLeft) {
    if (left === 30) return { message: "30 saniye kaldı", politeness: "polite" }
    return null
  }
  if (prevLeft > 0 && left === 0) return { message: "Süre doldu", politeness: "assertive" }
  if (prevLeft > 5 && left <= 5) return { message: "5 saniye kaldı", politeness: "assertive" }
  if (prevLeft > 10 && left <= 10) return { message: "10 saniye kaldı", politeness: "polite" }
  if (prevLeft > 30 && left <= 30) return { message: "30 saniye kaldı", politeness: "polite" }
  return null
}
