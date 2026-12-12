import React, { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ALFABE_LETTERS, ALFABE_SECONDS, alfabePuzzleId } from "@/lib/games/alfabe"
import type { DuelloView } from "@/lib/games/duello"
import type { AlfabePuzzle } from "@/lib/games/types"

// Minimal DOM shim so react-dom/client can mount and update components in Vitest's Node environment.
class MiniNode {
  nodeType: number
  nodeName: string
  parentNode: MiniNode | null = null
  childNodes: MiniNode[] = []
  ownerDocument: MiniDocument | null = null
  listeners = new Map<string, Set<(e: unknown) => void>>()

  constructor(nodeType: number, nodeName: string, ownerDocument: MiniDocument | null) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.ownerDocument = ownerDocument
  }

  get firstChild() {
    return this.childNodes[0] ?? null
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }
  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null
    const index = this.parentNode.childNodes.indexOf(this)
    return index >= 0 ? (this.parentNode.childNodes[index + 1] ?? null) : null
  }

  appendChild(child: MiniNode) {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }

  insertBefore(child: MiniNode, ref: MiniNode | null) {
    if (!ref) return this.appendChild(child)
    if (child.parentNode) child.parentNode.removeChild(child)
    const index = this.childNodes.indexOf(ref)
    child.parentNode = this
    if (index === -1) this.childNodes.push(child)
    else this.childNodes.splice(index, 0, child)
    return child
  }

  removeChild(child: MiniNode) {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) {
      this.childNodes.splice(index, 1)
      child.parentNode = null
    }
    return child
  }

  addEventListener(type: string, fn: (e: unknown) => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(fn)
  }

  removeEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.get(type)?.delete(fn)
  }

  dispatchEvent(event: {
    type: string
    target?: unknown
    currentTarget?: unknown
    bubbles?: boolean
    preventDefault?: () => void
    stopPropagation?: () => void
  }) {
    event.target ??= this
    event.preventDefault ??= () => {}
    event.stopPropagation ??= () => {}
    let cur: MiniNode | null = this
    while (cur) {
      event.currentTarget = cur
      for (const fn of cur.listeners.get(event.type) ?? []) fn(event)
      if (!event.bubbles) break
      cur = cur.parentNode
    }
    return true
  }

  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join("")
  }
  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null
    this.childNodes = []
    if (value !== "") {
      this.appendChild(new MiniText(String(value), this.ownerDocument))
    }
  }
}

class MiniText extends MiniNode {
  private _val: string
  constructor(val: string, doc: MiniDocument | null) {
    super(3, "#text", doc)
    this._val = val
  }
  get nodeValue() {
    return this._val
  }
  set nodeValue(v: string) {
    this._val = String(v)
  }
  get data() {
    return this._val
  }
  set data(v: string) {
    this._val = String(v)
  }
  get textContent() {
    return this._val
  }
  set textContent(v: string) {
    this._val = String(v)
  }
}

class MiniElement extends MiniNode {
  tagName: string
  style: Record<string, string> = {}
  attrs = new Map<string, string>()
  disabled = false
  value = ""
  type = ""

  constructor(tag: string, doc: MiniDocument | null) {
    super(1, tag.toUpperCase(), doc)
    this.tagName = tag.toUpperCase()
  }

  get className() {
    return this.attrs.get("class") ?? ""
  }
  set className(v: string) {
    this.attrs.set("class", v)
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v))
    if (k === "disabled") this.disabled = true
  }
  removeAttribute(k: string) {
    this.attrs.delete(k)
    if (k === "disabled") this.disabled = false
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null
  }
  hasAttribute(k: string) {
    return this.attrs.has(k)
  }
  focus() {}
  blur() {}
  get innerHTML() {
    return ""
  }
  set innerHTML(_v: string) {
    for (const child of this.childNodes) child.parentNode = null
    this.childNodes = []
  }
  click() {
    this.dispatchEvent({ type: "click", bubbles: true })
  }
  findAll(predicate: (el: MiniElement) => boolean): MiniElement[] {
    const out: MiniElement[] = []
    const walk = (node: MiniNode) => {
      if (node instanceof MiniElement && predicate(node)) out.push(node)
      for (const child of node.childNodes) walk(child)
    }
    walk(this)
    return out
  }
}

class MiniDocument extends MiniNode {
  documentElement: MiniElement
  body: MiniElement
  head: MiniElement
  activeElement: MiniElement | null = null
  defaultView: unknown = null

  constructor() {
    super(9, "#document", null)
    this.documentElement = new MiniElement("html", this)
    this.head = new MiniElement("head", this)
    this.body = new MiniElement("body", this)
    this.documentElement.appendChild(this.head)
    this.documentElement.appendChild(this.body)
    this.appendChild(this.documentElement)
  }

  createElement(tag: string) {
    return new MiniElement(tag, this)
  }
  createElementNS(_ns: string, tag: string) {
    return new MiniElement(tag, this)
  }
  createTextNode(text: string) {
    return new MiniText(text, this)
  }
}

function installMiniDom() {
  const doc = new MiniDocument()
  const g = globalThis as Record<string, unknown>
  g.React = React
  g.IS_REACT_ACT_ENVIRONMENT = true
  g.document = doc
  g.window = g
  g.requestAnimationFrame = (callback: FrameRequestCallback) => {
    callback(Date.now())
    return 1
  }
  g.cancelAnimationFrame = () => {}
  doc.defaultView = g
  g.Node = MiniNode
  g.Element = MiniElement
  g.HTMLElement = MiniElement
  g.HTMLInputElement = MiniElement
  g.HTMLIFrameElement = MiniElement
  g.SVGElement = MiniElement
  g.location = { protocol: "https:", host: "example.com", origin: "https://example.com" }
  const store = new Map<string, string>()
  g.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  }
  const sstore = new Map<string, string>()
  g.sessionStorage = {
    getItem: (k: string) => sstore.get(k) ?? null,
    setItem: (k: string, v: string) => sstore.set(k, v),
    removeItem: (k: string) => sstore.delete(k),
    clear: () => sstore.clear(),
  }
  return { doc, store }
}

const spyState = {
  playerSearchRenders: 0,
  lastPlayerSearchDisabled: undefined as boolean | undefined,
  lastOnSelect: undefined as ((player: { id: number; name: string; hint: string; duplicate: boolean }) => void) | undefined,
}

vi.mock("next/link", () => ({
  default: ({ children, ...props }: { children?: React.ReactNode }) => React.createElement("a", props, children),
}))

let mockRoomCode: string | null = "ABCDEF"
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => ({
    get: (key: string) => (key === "oda" ? mockRoomCode : null),
  }),
}))

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { open?: boolean; children?: React.ReactNode }) => React.createElement("div", { "data-dialog": "1" }, children),
  DialogContent: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  DialogHeader: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children),
  DialogTitle: ({ children }: { children?: React.ReactNode }) => React.createElement("h2", null, children),
}))

vi.mock("@/components/games/player-search", () => ({
  PlayerSearch: (props: {
    disabled?: boolean
    onSelect: (player: { id: number; name: string; hint: string; duplicate: boolean }) => void
  }) => {
    spyState.playerSearchRenders++
    spyState.lastPlayerSearchDisabled = props.disabled
    spyState.lastOnSelect = props.onSelect
    return React.createElement("input", { "data-testid": "player-search", disabled: props.disabled })
  },
}))

vi.mock("@/lib/games/leaderboard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/games/leaderboard")>("@/lib/games/leaderboard")
  return {
    ...actual,
    fetchGameLeaderboard: vi.fn().mockResolvedValue({ game: "alfabe", date: "2026-12-11", rankings: [] }),
  }
})

const LETTERS = "ABCDEFGHIK".split("")
const mockPuzzle: AlfabePuzzle = {
  club: { id: 1, name: "Galatasaray" },
  letters: LETTERS.map((letter, idx) => ({
    letter,
    ids: [idx + 1],
    examples: [{ id: idx + 1, name: `${letter} Oyuncu` }],
  })),
}
const mockDaily = { game: "alfabe" as const, dateKey: "2026-12-11", number: 4, puzzle: mockPuzzle }

vi.mock("@/lib/games/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/games/client")>("@/lib/games/client")
  return {
    ...actual,
    useDailyPuzzle: () => ({ daily: mockDaily, error: null }),
    usePlayerIndex: () => ({ players: [], error: null }),
  }
})

class FakeWebSocket {
  static OPEN = 1
  static last: FakeWebSocket | null = null
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: ((e: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  sent: string[] = []
  constructor(_url: string) {
    FakeWebSocket.last = this
  }
  send(data: string) {
    this.sent.push(data)
  }
  close() {
    this.readyState = 3
  }
  emitState(view: DuelloView) {
    this.onmessage?.({ data: JSON.stringify({ t: "state", view }) })
  }
}

function duelloView(overrides: Partial<DuelloView>): DuelloView {
  const now = Date.now()
  return {
    mode: "superlig",
    phase: "pick",
    you: 0,
    seats: [
      { name: "A", ready: true, online: true },
      { name: "B", ready: true, online: true },
    ],
    score: [0, 0],
    round: { number: 1, teams: [null, null], picked: [false, true], guesses: [null, null], deadline: now + 30_000 },
    last: null,
    notice: null,
    rejected: null,
    used: [[], []],
    guessed: [[], []],
    result: null,
    watchers: 0,
    now,
    ...overrides,
  }
}

describe("countdown timer isolation", () => {
  let root: Root | null = null
  let container: MiniElement
  let store: Map<string, string>
  let origDateTimeFormat: typeof Intl.DateTimeFormat
  let dtfAllocations = 0

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"))
    const dom = installMiniDom()
    store = dom.store
    ;(globalThis as Record<string, unknown>).WebSocket = FakeWebSocket
    container = dom.doc.createElement("div")
    dom.doc.body.appendChild(container)
    spyState.playerSearchRenders = 0
    spyState.lastPlayerSearchDisabled = undefined
    spyState.lastOnSelect = undefined
    dtfAllocations = 0
    origDateTimeFormat = Intl.DateTimeFormat
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(Intl as any).DateTimeFormat = function (...args: ConstructorParameters<typeof Intl.DateTimeFormat>) {
      dtfAllocations++
      return new origDateTimeFormat(...args)
    } as unknown as typeof Intl.DateTimeFormat
  })

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    Intl.DateTimeFormat = origDateTimeFormat
    vi.useRealTimers()
  })

  it("isolates AlfabeGame timer: zero PlayerSearch/GameLeaderboard re-renders over 120s and expires on timeout", async () => {
    const { AlfabeGame } = await import("@/components/games/alfabe-game")
    // Exclude one-time module-level TURKEY_DATE_FORMATTER initialization in lib/date.ts.
    dtfAllocations = 0

    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })

    // Closed GameLeaderboard should allocate zero Intl.DateTimeFormat instances on initial mount.
    expect(dtfAllocations).toBe(0)

    const startBtn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Başla"))[0]
    act(() => startBtn.click())

    const letterA = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.trim() === "A")[0]
    act(() => letterA.click())

    expect(container.textContent).toContain("Süre: 2:00")
    const psBefore = spyState.playerSearchRenders
    const dtfBefore = dtfAllocations

    // Sub-second ticks should keep 2:00 without re-rendering PlayerSearch.
    for (let t = 0; t < 750; t += 250) {
      act(() => vi.advanceTimersByTime(250))
      expect(container.textContent).toContain("Süre: 2:00")
    }
    // Crossing 1s updates timer to 1:59.
    act(() => vi.advanceTimersByTime(250))
    expect(container.textContent).toContain("Süre: 1:59")
    expect(spyState.playerSearchRenders).toBe(psBefore)
    expect(dtfAllocations).toBe(dtfBefore)

    // Advance the remaining 119 seconds tick-by-tick.
    for (let t = 1000; t < ALFABE_SECONDS * 1000; t += 250) {
      act(() => vi.advanceTimersByTime(250))
    }

    expect(spyState.playerSearchRenders).toBe(psBefore)
    expect(dtfAllocations).toBe(dtfBefore)
    expect(container.textContent).toContain("Süre: 0:00")
    // Game finished: PlayerSearch unmounted and example list shown.
    expect(container.findAll((el) => el.getAttribute("data-testid") === "player-search")).toHaveLength(0)
    expect(container.textContent).toContain("A Oyuncu")
  })

  it("marks AlfabeGame immediately finished without scheduling a timer when reloaded past ALFABE_SECONDS", async () => {
    const { AlfabeGame } = await import("@/components/games/alfabe-game")
    const storageKey = `alfabe:${mockDaily.dateKey}:${alfabePuzzleId(mockPuzzle)}`
    store.set(
      storageKey,
      JSON.stringify({
        cells: Array.from({ length: ALFABE_LETTERS }, () => null),
        wrong: 0,
        stopped: false,
        startedAt: Date.now() - (ALFABE_SECONDS + 10) * 1000,
      })
    )

    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })

    expect(container.textContent).toContain("Süre: 0:00")
    expect(container.textContent).toContain("A Oyuncu")
    expect(vi.getTimerCount()).toBe(0)
  })

  it("stops AlfabeTimer and freezes displayed second when Bitir is clicked or all letters are filled", async () => {
    const { AlfabeGame } = await import("@/components/games/alfabe-game")

    // Case 1: Bitir
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })
    act(() => {
      container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Başla"))[0].click()
    })
    for (let t = 0; t < 30_000; t += 250) {
      act(() => vi.advanceTimersByTime(250))
    }
    expect(container.textContent).toContain("Süre: 1:30")

    act(() => {
      container.findAll((el) => el.tagName === "BUTTON" && el.textContent.trim() === "Bitir")[0].click()
    })
    expect(vi.getTimerCount()).toBe(0)
    act(() => vi.advanceTimersByTime(60_000))
    expect(container.textContent).toContain("Süre: 1:30")

    act(() => root!.unmount())
    root = null
    store.clear()

    // Case 2: All 10 letters filled
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })
    act(() => {
      container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Başla"))[0].click()
    })
    for (let t = 0; t < 15_000; t += 250) {
      act(() => vi.advanceTimersByTime(250))
    }
    expect(container.textContent).toContain("Süre: 1:45")

    for (let i = 0; i < ALFABE_LETTERS; i++) {
      const letter = LETTERS[i]
      const btn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.trim() === letter)[0]
      act(() => btn.click())
      act(() => {
        spyState.lastOnSelect!({ id: i + 1, name: `${letter} Oyuncu`, hint: "", duplicate: false })
      })
    }

    expect(vi.getTimerCount()).toBe(0)
    act(() => vi.advanceTimersByTime(60_000))
    expect(container.textContent).toContain("Süre: 1:45")
  })

  it("clears AlfabeGame timers and prevents expiration when Süreyi kapat is clicked mid-round", async () => {
    const { AlfabeGame } = await import("@/components/games/alfabe-game")

    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })
    act(() => {
      container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Başla"))[0].click()
    })
    for (let t = 0; t < 10_000; t += 250) {
      act(() => vi.advanceTimersByTime(250))
    }
    expect(container.textContent).toContain("Süre: 1:50")

    act(() => {
      container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Süreyi kapat"))[0].click()
    })

    expect(vi.getTimerCount()).toBe(0)
    expect(container.textContent).toContain("Süre: Süresiz")

    // Advancing past ALFABE_SECONDS must not expire the untimed round.
    act(() => vi.advanceTimersByTime((ALFABE_SECONDS + 30) * 1000))
    expect(container.textContent).toContain("Süre: Süresiz")
    expect(container.textContent).not.toContain("A Oyuncu")
  })

  it("isolates DuelloGame Countdown in Pick (30s) and Guess (20s), disables Guess input at zero, and resets across rounds", async () => {
    const { DuelloGame } = await import("@/components/games/duello-game")
    mockRoomCode = "ABCDEF"

    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(DuelloGame))
    })

    // Pick phase: 30s countdown -> 0 PlayerSearch re-renders
    const pickStart = Date.now()
    act(() => {
      FakeWebSocket.last!.onopen?.()
      FakeWebSocket.last!.emitState(
        duelloView({
          phase: "pick",
          round: { number: 1, teams: [null, null], picked: [false, true], guesses: [null, null], deadline: pickStart + 30_000 },
          now: pickStart,
        })
      )
    })

    const psBeforePick = spyState.playerSearchRenders
    for (let t = 0; t < 30_000; t += 200) {
      act(() => vi.advanceTimersByTime(200))
    }
    expect(spyState.playerSearchRenders).toBe(psBeforePick)
    // Interval stopped once remaining seconds reached zero.
    expect(vi.getTimerCount()).toBe(0)

    // Guess phase: 20s countdown with +5s server clock offset
    const clientNow = Date.now()
    const serverNow = clientNow + 5_000
    act(() => {
      FakeWebSocket.last!.emitState(
        duelloView({
          phase: "guess",
          round: { number: 1, teams: [1, 2], picked: [true, true], guesses: [null, null], deadline: serverNow + 20_000 },
          used: [[1], [2]],
          now: serverNow,
        })
      )
    })

    expect(spyState.lastPlayerSearchDisabled).toBe(false)
    const psBeforeGuess = spyState.playerSearchRenders

    // Advance 19.8s tick-by-tick: zero PlayerSearch re-renders, still enabled.
    for (let t = 0; t < 19_800; t += 200) {
      act(() => vi.advanceTimersByTime(200))
    }
    expect(spyState.playerSearchRenders).toBe(psBeforeGuess)
    expect(spyState.lastPlayerSearchDisabled).toBe(false)

    // Final 200ms reaches deadline: single re-render disables PlayerSearch and stops timers.
    act(() => vi.advanceTimersByTime(200))
    expect(spyState.playerSearchRenders).toBe(psBeforeGuess + 1)
    expect(spyState.lastPlayerSearchDisabled).toBe(true)
    expect(vi.getTimerCount()).toBe(0)

    // Round 2 arrives with a new deadline: Guess resets expired state and re-enables PlayerSearch.
    const round2ServerNow = Date.now() + 5_000
    act(() => {
      FakeWebSocket.last!.emitState(
        duelloView({
          phase: "guess",
          round: { number: 2, teams: [3, 4], picked: [true, true], guesses: [null, null], deadline: round2ServerNow + 20_000 },
          used: [
            [1, 3],
            [2, 4],
          ],
          now: round2ServerNow,
        })
      )
    })
    expect(spyState.lastPlayerSearchDisabled).toBe(false)

    // Already-elapsed deadline immediately disables input without scheduling timers.
    const elapsedServerNow = Date.now() + 5_000
    act(() => {
      FakeWebSocket.last!.emitState(
        duelloView({
          phase: "guess",
          round: { number: 3, teams: [5, 6], picked: [true, true], guesses: [null, null], deadline: elapsedServerNow - 1_000 },
          used: [
            [1, 3, 5],
            [2, 4, 6],
          ],
          now: elapsedServerNow,
        })
      )
    })
    expect(spyState.lastPlayerSearchDisabled).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("memoizes GameLeaderboard and skips Intl.DateTimeFormat allocations while closed", async () => {
    const { GameLeaderboard } = await import("@/components/games/game-leaderboard")
    const onOpenChange = vi.fn()

    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(GameLeaderboard, { game: "alfabe", open: false, onOpenChange, finished: false }))
    })
    expect(dtfAllocations).toBe(0)

    // Re-rendering with same props or toggled finished while closed still allocates zero formatters.
    act(() => {
      root!.render(React.createElement(GameLeaderboard, { game: "alfabe", open: false, onOpenChange, finished: true }))
    })
    expect(dtfAllocations).toBe(0)

    // Opening formats the 7 dates once (14 Intl.DateTimeFormat instances).
    await act(async () => {
      root!.render(React.createElement(GameLeaderboard, { game: "alfabe", open: true, onOpenChange, finished: true }))
      await Promise.resolve()
    })
    expect(dtfAllocations).toBe(14)

    // Subsequent re-renders while open do not re-allocate formatters.
    await act(async () => {
      root!.render(React.createElement(GameLeaderboard, { game: "alfabe", open: true, onOpenChange, finished: false }))
      await Promise.resolve()
    })
    expect(dtfAllocations).toBe(14)
  })
})
