"use client"

import * as React from "react"

export type AnnouncePoliteness = "polite" | "assertive"

export type AnnounceFn = (message: string, politeness?: AnnouncePoliteness) => void

interface LiveAnnouncerContextValue {
  announce: AnnounceFn
  announceRoot: AnnounceFn
}

const noopAnnounce: AnnounceFn = () => {}

const LiveAnnouncerContext = React.createContext<LiveAnnouncerContextValue | null>(null)

export interface AnnouncementScheduler {
  schedule: (callback: () => void) => number
  cancel: (handle: number) => void
}

const defaultScheduler: AnnouncementScheduler = {
  schedule: (callback) => {
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      return window.requestAnimationFrame(callback)
    }
    return globalThis.setTimeout(callback, 0) as unknown as number
  },
  cancel: (handle) => {
    if (typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(handle)
      return
    }
    globalThis.clearTimeout(handle)
  },
}

/**
 * Clears the live region text first and reinserts the trimmed message on the next
 * animation frame so repeated identical announcements trigger fresh speech output.
 */
export function scheduleLiveAnnouncement(
  message: string,
  setText: (next: string) => void,
  pendingHandleRef: { current: number | null },
  scheduler: AnnouncementScheduler = defaultScheduler
): void {
  const trimmed = message.trim()
  if (!trimmed) return

  if (pendingHandleRef.current !== null) {
    scheduler.cancel(pendingHandleRef.current)
    pendingHandleRef.current = null
  }

  setText("")
  pendingHandleRef.current = scheduler.schedule(() => {
    pendingHandleRef.current = null
    setText(trimmed)
  })
}

export function LiveAnnouncerProvider({ children }: { children: React.ReactNode }) {
  const parent = React.useContext(LiveAnnouncerContext)
  const [politeMessage, setPoliteMessage] = React.useState("")
  const [assertiveMessage, setAssertiveMessage] = React.useState("")
  const politeFrameRef = React.useRef<number | null>(null)
  const assertiveFrameRef = React.useRef<number | null>(null)

  React.useEffect(() => {
    return () => {
      if (politeFrameRef.current !== null) {
        defaultScheduler.cancel(politeFrameRef.current)
        politeFrameRef.current = null
      }
      if (assertiveFrameRef.current !== null) {
        defaultScheduler.cancel(assertiveFrameRef.current)
        assertiveFrameRef.current = null
      }
    }
  }, [])

  const announce = React.useCallback<AnnounceFn>((message, politeness = "polite") => {
    if (politeness === "assertive") {
      scheduleLiveAnnouncement(message, setAssertiveMessage, assertiveFrameRef)
    } else {
      scheduleLiveAnnouncement(message, setPoliteMessage, politeFrameRef)
    }
  }, [])

  const announceRoot = parent ? parent.announceRoot : announce

  const value = React.useMemo<LiveAnnouncerContextValue>(
    () => ({ announce, announceRoot }),
    [announce, announceRoot]
  )

  return (
    <LiveAnnouncerContext.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-live-announcer="polite"
      >
        {politeMessage}
      </div>
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
        data-live-announcer="assertive"
      >
        {assertiveMessage}
      </div>
    </LiveAnnouncerContext.Provider>
  )
}

export function useAnnounce(): AnnounceFn {
  const context = React.useContext(LiveAnnouncerContext)
  return context ? context.announce : noopAnnounce
}

export function useRootAnnounce(): AnnounceFn {
  const context = React.useContext(LiveAnnouncerContext)
  return context ? context.announceRoot : noopAnnounce
}
