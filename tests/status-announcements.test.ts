import React, { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ALFABE_SECONDS } from "@/lib/games/alfabe"
import { getCountdownAnnouncement } from "@/lib/games/countdown-announce"
import type { DuelloView } from "@/lib/games/duello"
import type {
  AlfabePuzzle,
  BulmacaPuzzle,
  FazlalikPuzzle,
  HangisiPuzzle,
  HedefPuzzle,
  HocaPuzzle,
  KacPuzzle,
  KariyerPuzzle,
  KesisimPuzzle,
  KimPuzzle,
  KopruPuzzle,
  NewGameKey,
} from "@/lib/games/types"
import type { AnnouncePoliteness } from "@/components/live-announcer"

// Minimal DOM shim for mounting React 18 client components in Vitest's Node environment.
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
    key?: string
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
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this
  }
  blur() {}
  closest() {
    return null
  }
  querySelector(selector: string): MiniElement | null {
    const attrMatch = selector.match(/^\[([^=\]]+)="([^"]*)"\]$/)
    if (attrMatch) {
      const [, attr, val] = attrMatch
      return this.findAll((el) => el.getAttribute(attr) === val)[0] ?? null
    }
    return null
  }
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
  const windowListeners = new Map<string, Set<(e: unknown) => void>>()
  g.React = React
  g.IS_REACT_ACT_ENVIRONMENT = true
  g.document = doc
  g.window = g
  g.addEventListener = (type: string, fn: (e: unknown) => void) => {
    let set = windowListeners.get(type)
    if (!set) {
      set = new Set()
      windowListeners.set(type, set)
    }
    set.add(fn)
  }
  g.removeEventListener = (type: string, fn: (e: unknown) => void) => {
    windowListeners.get(type)?.delete(fn)
  }
  g.dispatchEvent = (event: { type: string; key?: string; preventDefault?: () => void }) => {
    event.preventDefault ??= () => {}
    for (const fn of windowListeners.get(event.type) ?? []) fn(event)
    return true
  }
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

const announceCalls: Array<{ message: string; politeness: AnnouncePoliteness }> = []
let lastPlayerSelect: ((player: { id: number; name: string; hint: string; duplicate: boolean }) => void) | undefined

vi.mock("@/components/live-announcer", async () => {
  const actual = await vi.importActual<typeof import("@/components/live-announcer")>("@/components/live-announcer")
  return {
    ...actual,
    useAnnounce: () => (message: string, politeness: AnnouncePoliteness = "polite") => {
      announceCalls.push({ message, politeness })
    },
  }
})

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
    lastPlayerSelect = props.onSelect
    return React.createElement("input", { "data-testid": "player-search", disabled: props.disabled })
  },
}))

const mockFetchLeaderboard = vi.fn()
const mockFetchGameLeaderboard = vi.fn()

vi.mock("@/lib/leaderboard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/leaderboard")>("@/lib/leaderboard")
  return {
    ...actual,
    fetchLeaderboard: (...args: unknown[]) => mockFetchLeaderboard(...args),
  }
})

vi.mock("@/lib/games/leaderboard", async () => {
  const actual = await vi.importActual<typeof import("@/lib/games/leaderboard")>("@/lib/games/leaderboard")
  return {
    ...actual,
    fetchGameLeaderboard: (...args: unknown[]) => mockFetchGameLeaderboard(...args),
    isBoardFinished: () => true,
  }
})

const kesisimPuzzle: KesisimPuzzle = {
  rows: [
    { id: 1, name: "Galatasaray" },
    { id: 2, name: "Fenerbahçe" },
    { id: 3, name: "Beşiktaş" },
  ],
  cols: [
    { id: 4, name: "Trabzonspor" },
    { id: 5, name: "Bursaspor" },
    { id: 6, name: "Başakşehir" },
  ],
  answers: [[10], [11], [12], [13], [14], [15], [16], [17], [18]],
}

const kimPuzzle: KimPuzzle = {
  player: 100,
  name: "Alex de Souza",
  nat: "Brezilya",
  group: 2,
  clubs: [{ id: 2, name: "Fenerbahçe" }],
  first: 2004,
  last: 2012,
  goals: 136,
  apps: 241,
}

const alfabeLetters = "ABCDEFGHIK".split("")
const alfabePuzzle: AlfabePuzzle = {
  club: { id: 1, name: "Galatasaray" },
  letters: alfabeLetters.map((letter, idx) => ({
    letter,
    ids: [idx + 1],
    examples: [{ id: idx + 1, name: `${letter} Oyuncu` }],
  })),
}

const kariyerPuzzle: KariyerPuzzle = {
  player: 200,
  name: "Burak Yılmaz",
  position: "Forvet",
  nationality: "Türkiye",
  rows: [
    { club: "Trabzonspor", from: 2010, to: 2012, apps: 75, goals: 55 },
    { club: "Galatasaray", from: 2012, to: 2016, apps: 105, goals: 65 },
  ],
}

const hocaPuzzle: HocaPuzzle = {
  match: 1,
  date: "2020-05-01",
  season: 2019,
  team: { id: 1, name: "Galatasaray" },
  opponent: { id: 2, name: "Fenerbahçe" },
  home: true,
  coach: { id: 10, name: "Fatih Terim" },
  formation: "4-4-2",
  players: Array.from({ length: 11 }, (_, i) => ({ number: i + 1, country: "Türkiye", name: `Futbolcu ${i + 1}` })),
}

const kopruPuzzle: KopruPuzzle = {
  a: { id: 1, name: "Oyuncu A" },
  b: { id: 3, name: "Oyuncu B" },
  route: [{ id: 2, name: "Ara Oyuncu" }],
}

const hedefPuzzle: HedefPuzzle = {
  club: { id: 1, name: "Galatasaray" },
  stat: "goals",
  target: 50,
  values: { 10: 20, 11: 30, 12: 10 },
  top: [{ id: 11, name: "Golcü", value: 30 }],
  combo: [
    { id: 10, name: "Forvet A", value: 20 },
    { id: 11, name: "Forvet B", value: 30 },
  ],
}

const kacPuzzle: KacPuzzle = {
  questions: [
    { id: "q1", text: "Soru 1", detail: "", answer: 100, unit: "gol" },
    { id: "q2", text: "Soru 2", detail: "", answer: 50, unit: "maç" },
  ],
}

const hangisiPuzzle: HangisiPuzzle = {
  rounds: [
    {
      metric: "Süper Lig golü",
      a: { player: 1, name: "Oyuncu 1", detail: "", value: 80 },
      b: { player: 2, name: "Oyuncu 2", detail: "", value: 45 },
    },
    {
      metric: "Süper Lig maçı",
      a: { player: 3, name: "Oyuncu 3", detail: "", value: 100 },
      b: { player: 4, name: "Oyuncu 4", detail: "", value: 150 },
    },
  ],
}

const fazlalikPuzzle: FazlalikPuzzle = {
  rounds: [
    {
      club: { id: 1, name: "Galatasaray" },
      season: 2012,
      seasons: [2012],
      players: [
        { id: 1, name: "Oyuncu 1" },
        { id: 2, name: "Oyuncu 2" },
        { id: 3, name: "Oyuncu 3" },
        { id: 4, name: "Fazlalık Oyuncu" },
      ],
      odd: 4,
      oddClub: { id: 2, name: "Fenerbahçe" },
    },
  ],
}

const bulmacaPuzzle: BulmacaPuzzle = {
  rows: 3,
  cols: 4,
  words: [
    { dir: "across", row: 0, col: 0, answer: "ALEX", player: 1, name: "Alex", clue: "Brezilyalı 10 numara" },
    { dir: "down", row: 0, col: 0, answer: "ALI", player: 2, name: "Ali", clue: "Kaleci soyadı" },
  ],
}

const MOCK_PUZZLES: Record<NewGameKey, unknown> = {
  kesisim: kesisimPuzzle,
  kim: kimPuzzle,
  alfabe: alfabePuzzle,
  kariyer: kariyerPuzzle,
  hoca: hocaPuzzle,
  kopru: kopruPuzzle,
  hedef: hedefPuzzle,
  kac: kacPuzzle,
  hangisi: hangisiPuzzle,
  fazlalik: fazlalikPuzzle,
  bulmaca: bulmacaPuzzle,
}

vi.mock("@/lib/games/meta", async () => {
  const actual = await vi.importActual<typeof import("@/lib/games/meta")>("@/lib/games/meta")
  return {
    ...actual,
    NEW_GAMES: {
      ...actual.NEW_GAMES,
      hedef: { ...actual.NEW_GAMES.hedef, off: false },
    },
  }
})

vi.mock("@/lib/games/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/games/client")>("@/lib/games/client")
  return {
    ...actual,
    useDailyPuzzle: (game: NewGameKey) => ({
      daily: { game, dateKey: "2026-12-11", number: 1, puzzle: MOCK_PUZZLES[game] },
      error: null,
    }),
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
  constructor(_url: string) {
    FakeWebSocket.last = this
  }
  send(_data: string) {}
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

describe("getCountdownAnnouncement", () => {
  it("announces only 30s (polite), 10s (polite), 5s (assertive), and 0s expiry (assertive)", () => {
    expect(getCountdownAnnouncement(null, 120)).toBeNull()
    expect(getCountdownAnnouncement(null, 0)).toBeNull()
    expect(getCountdownAnnouncement(null, 30)).toEqual({ message: "30 saniye kaldı", politeness: "polite" })
    expect(getCountdownAnnouncement(31, 30)).toEqual({ message: "30 saniye kaldı", politeness: "polite" })
    expect(getCountdownAnnouncement(30, 29)).toBeNull()
    expect(getCountdownAnnouncement(12, 11)).toBeNull()
    expect(getCountdownAnnouncement(11, 10)).toEqual({ message: "10 saniye kaldı", politeness: "polite" })
    expect(getCountdownAnnouncement(10, 9)).toBeNull()
    expect(getCountdownAnnouncement(6, 5)).toEqual({ message: "5 saniye kaldı", politeness: "assertive" })
    expect(getCountdownAnnouncement(5, 4)).toBeNull()
    expect(getCountdownAnnouncement(2, 1)).toBeNull()
    expect(getCountdownAnnouncement(1, 0)).toEqual({ message: "Süre doldu", politeness: "assertive" })
    expect(getCountdownAnnouncement(0, 0)).toBeNull()
  })
})

describe("StatusMessage and useAnnounce integration across views", () => {
  let root: Root | null = null
  let container: MiniElement
  let doc: MiniDocument

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"))
    const dom = installMiniDom()
    doc = dom.doc
    container = doc.createElement("div")
    doc.body.appendChild(container)
    announceCalls.length = 0
    lastPlayerSelect = undefined
    mockFetchLeaderboard.mockReset()
    mockFetchGameLeaderboard.mockReset()
    ;(globalThis as Record<string, unknown>).WebSocket = FakeWebSocket
    ;(globalThis as Record<string, unknown>).fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("kim-players/meta.json")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              nats: [
                ["Brezilya", "br"],
                ["Türkiye", "tr"],
              ],
            }),
        })
      }
      if (url.includes("kim-players/4.json")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              100: [2004, 136, 241, 0, 2, 2012, 2],
            }),
        })
      }
      if (url.includes("kim-players/5.json")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              101: [2008, 50, 120, 1, 3, 2015, 1],
            }),
        })
      }
      if (url.includes("squads.json")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              clubs: { 1: "Galatasaray", 2: "Fenerbahçe" },
              squads: [
                [1, 2012, [1, 2]],
                [2, 2014, [2, 3]],
                [1, 2018, [9]],
              ],
            }),
        })
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
    })
  })

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    vi.useRealTimers()
  })

  it("HomeLeaderboard renders permanently mounted alert and status regions for errors and empty states", async () => {
    const { HomeLeaderboard } = await import("@/components/home-leaderboard")

    // Empty state
    mockFetchLeaderboard.mockResolvedValue({
      game: "ilk11",
      date: "2026-12-11",
      matches: { easy: "GS - FB", hard: "BJK - TS" },
      rankings: [],
    })

    root = createRoot(container as unknown as Element)
    await act(async () => {
      root!.render(React.createElement(HomeLeaderboard, { open: true, onOpenChange: () => {} }))
      await Promise.resolve()
      await Promise.resolve()
    })

    const alerts = container.findAll((el) => el.getAttribute("role") === "alert")
    const statuses = container.findAll((el) => el.getAttribute("role") === "status")
    expect(alerts.length).toBeGreaterThanOrEqual(1)
    expect(statuses.length).toBeGreaterThanOrEqual(1)
    expect(statuses.some((el) => el.textContent.includes("Henüz skor yok"))).toBe(true)
    expect(alerts.some((el) => el.className === "sr-only")).toBe(true)

    // Error state
    mockFetchLeaderboard.mockRejectedValue(new Error("Sunucu hatası"))
    const ilk10Btn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("İlk 10"))[0]
    await act(async () => {
      ilk10Btn.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.findAll((el) => el.getAttribute("role") === "alert" && el.textContent.includes("Sunucu hatası")).length).toBe(1)
  })

  it("KesisimGame highlights just the latest miss and announces it without a visible alert", async () => {
    const { KesisimGame } = await import("@/components/games/kesisim-game")
    root = createRoot(container as unknown as Element)
    act(() => root!.render(React.createElement(KesisimGame)))
    const cells = container.findAll((el) => el.hasAttribute("data-cell"))
    const highlighted = () => cells.filter((cell) => cell.className.includes("bg-yellow-")).map((cell) => cell.getAttribute("data-cell"))
    const miss = (id: number) => act(() => lastPlayerSelect!({ id, name: `Oyuncu ${id}`, hint: "", duplicate: false }))

    expect(container.textContent).toContain("9 kutuyu en fazla 12 tahminde doldur.")
    expect(container.textContent).toContain("Dolu kutu 0/9")
    expect(container.textContent).toContain("Kalan hak 12/12")
    act(() => cells[0].click())
    miss(99)
    expect(highlighted()).toEqual(["0"])
    expect(cells[0].getAttribute("aria-label")).toContain("yanlış tahmin")
    expect(cells[0].findAll((el) => el.tagName === "SVG")).toHaveLength(1)
    expect(container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")[0].textContent).toBe("")
    expect(announceCalls.at(-1)).toEqual({ message: "Yanlış tahmin: Oyuncu 99. Kalan hak: 11.", politeness: "assertive" })

    act(() => { vi.advanceTimersByTime(900) })
    act(() => cells[4].click())
    expect(highlighted()).toEqual([])
    miss(99)
    expect(highlighted()).toEqual([])
    expect(container.textContent).toContain("Bu oyuncuyu zaten kullandın.")
    expect(container.textContent).toContain("Kalan hak 11/12")
    expect(cells[4].getAttribute("aria-pressed")).toBe("true")
    miss(98)
    act(() => { vi.advanceTimersByTime(700) })
    expect(highlighted()).toEqual(["4"])
    act(() => { vi.advanceTimersByTime(800) })
    expect(highlighted()).toEqual([])
    expect(cells[4].getAttribute("aria-label")).toContain("boş")
    expect(container.textContent).toContain("Kalan hak 10/12")
  })

  it("KesisimGame reveals the final cell's answers after a twelfth-guess miss", async () => {
    const { KesisimGame } = await import("@/components/games/kesisim-game")
    localStorage.setItem("kesisim:2026-12-11:1-2-3-4-5-6", JSON.stringify({ cells: Array(9).fill(null), used: 11 }))
    root = createRoot(container as unknown as Element)
    act(() => root!.render(React.createElement(KesisimGame)))
    const cell = container.findAll((el) => el.getAttribute("data-cell") === "8")[0]
    act(() => cell.click())
    act(() => lastPlayerSelect!({ id: 99, name: "Oyuncu 99", hint: "", duplicate: false }))
    expect(cell.className).toContain("bg-yellow-")
    expect(container.textContent).toContain("Kalan hak 0/12")
    act(() => { vi.advanceTimersByTime(1500) })
    expect(cell.className).not.toContain("bg-yellow-")
    expect(cell.textContent).toContain("1 oyuncu")
  })

  it("KesisimGame mounts StatusMessage and re-announces repeated identical duplicate errors", async () => {
    const { KesisimGame } = await import("@/components/games/kesisim-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(KesisimGame))
    })

    const alertRegion = () => container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")[0]
    expect(alertRegion()).toBeDefined()
    expect(alertRegion().className).toBe("sr-only")

    // Solve cell 0 with player 10
    const cell0 = container.findAll((el) => el.getAttribute("data-cell") === "0")[0]
    act(() => cell0.click())
    act(() => lastPlayerSelect!({ id: 10, name: "Oyuncu 10", hint: "", duplicate: false }))

    // Select cell 1 and submit duplicate player 10 twice in a row
    const cell1 = container.findAll((el) => el.getAttribute("data-cell") === "1")[0]
    act(() => cell1.click())
    act(() => lastPlayerSelect!({ id: 10, name: "Oyuncu 10", hint: "", duplicate: false }))
    expect(alertRegion().textContent).toBe("Bu oyuncuyu zaten kullandın.")
    expect(announceCalls).toHaveLength(0)

    act(() => lastPlayerSelect!({ id: 10, name: "Oyuncu 10", hint: "", duplicate: false }))
    expect(announceCalls).toEqual([{ message: "Bu oyuncuyu zaten kullandın.", politeness: "assertive" }])
  })

  it("KimGame mounts StatusMessage, re-announces repeated duplicates, and announces tries and win outcome", async () => {
    const { KimGame, resetKimPlayerCache } = await import("@/components/games/kim-game")
    resetKimPlayerCache()
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>
    root = createRoot(container as unknown as Element)
    await act(async () => {
      root!.render(React.createElement(KimGame))
      await Promise.resolve()
      await Promise.resolve()
    })

    // Fresh visit renders immediately with 0 kim-players requests
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("kim-players"))).toHaveLength(0)

    const alertRegion = () => container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")[0]
    expect(alertRegion()).toBeDefined()
    expect(alertRegion().className).toBe("sr-only")

    // Wrong guess -> fetches meta.json + shard 5 (101 % 32) and announces polite remaining tries
    await act(async () => {
      lastPlayerSelect!({ id: 101, name: "Yanlış Oyuncu", hint: "", duplicate: false })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(announceCalls.at(-1)).toEqual({
      message: "Yanlış Oyuncu eklendi. Kalan hak: 7.",
      politeness: "polite",
    })

    // First duplicate -> StatusMessage only
    const countBeforeDup = announceCalls.length
    act(() => lastPlayerSelect!({ id: 101, name: "Yanlış Oyuncu", hint: "", duplicate: false }))
    expect(alertRegion().textContent).toBe("Bu oyuncuyu zaten denedin.")
    expect(announceCalls).toHaveLength(countBeforeDup)

    // Second identical duplicate -> assertive useAnnounce
    act(() => lastPlayerSelect!({ id: 101, name: "Yanlış Oyuncu", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Bu oyuncuyu zaten denedin.", politeness: "assertive" })

    // Winning guess -> fetches shard 4 (100 % 32) and announces polite win outcome
    await act(async () => {
      lastPlayerSelect!({ id: 100, name: "Alex de Souza", hint: "", duplicate: false })
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(announceCalls.at(-1)?.politeness).toBe("polite")
    expect(announceCalls.at(-1)?.message).toContain("Kazandın. Alex de Souza.")
  })

  it("prevents a second selection from overtaking a pending Kim guess", async () => {
    const { KimGame, resetKimPlayerCache } = await import("@/components/games/kim-game")
    resetKimPlayerCache()
    root = createRoot(container as unknown as Element)
    await act(async () => root!.render(React.createElement(KimGame)))

    const fetchMock = vi.mocked(globalThis.fetch)
    const original = fetchMock.getMockImplementation()!
    let release!: () => void
    const blocked = new Promise<void>((resolve) => { release = resolve })
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).includes("kim-players/5.json")) await blocked
      return original(url, init)
    })
    act(() => {
      lastPlayerSelect!({ id: 101, name: "İlk Oyuncu", hint: "", duplicate: false })
      lastPlayerSelect!({ id: 100, name: "Alex de Souza", hint: "", duplicate: false })
    })
    expect(container.textContent).toContain("İlk Oyuncu için bilgiler yükleniyor")
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("kim-players/4.json"))).toBe(false)
    expect(localStorage.getItem("kim:2026-12-11:100")).toBeNull()

    await act(async () => release())
    expect(JSON.parse(localStorage.getItem("kim:2026-12-11:100")!).guesses).toEqual([
      { player: 101, name: "İlk Oyuncu" },
    ])
    expect(announceCalls.at(-1)?.message).toContain("Kalan hak: 7.")
  })

  it("retries Kim guesses and saved games after download failures without losing attempts", async () => {
    const { KimGame, resetKimPlayerCache } = await import("@/components/games/kim-game")
    resetKimPlayerCache()
    const key = "kim:2026-12-11:100"
    const retry = () => container.findAll((el) => el.tagName === "BUTTON" && el.textContent === "Tekrar dene")[0]
    const fetchMock = vi.mocked(globalThis.fetch)
    const original = fetchMock.getMockImplementation()!
    let failShard = true
    fetchMock.mockImplementation(async (url, init) => {
      if (failShard && String(url).includes("kim-players/5.json")) {
        failShard = false
        return { ok: false, status: 503 } as Response
      }
      return original(url, init)
    })
    root = createRoot(container as unknown as Element)
    await act(async () => root!.render(React.createElement(KimGame)))
    await act(async () => lastPlayerSelect!({ id: 101, name: "İlk Oyuncu", hint: "", duplicate: false }))
    expect(localStorage.getItem(key)).toBeNull()
    expect(container.textContent).toContain("Tahmin hakkın korunuyor")
    await act(async () => retry().click())
    const saved = localStorage.getItem(key)!
    expect(JSON.parse(saved).guesses).toEqual([{ player: 101, name: "İlk Oyuncu" }])

    act(() => root!.unmount())
    resetKimPlayerCache()
    failShard = true
    root = createRoot(container as unknown as Element)
    await act(async () => root!.render(React.createElement(KimGame)))
    expect(container.textContent).toContain("Önceki tahminlerin yüklenemedi")
    expect(localStorage.getItem(key)).toBe(saved)
    await act(async () => retry().click())
    expect(container.textContent).toContain("İlk Oyuncu")
    expect(container.textContent).toContain("Kalan hak: 7")
    expect(localStorage.getItem(key)).toBe(saved)
  })

  it("KariyerGame, HocaGame, KopruGame, and HedefGame mount StatusMessage and announce outcomes and repeated errors", async () => {
    // KariyerGame
    const { KariyerGame } = await import("@/components/games/kariyer-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(KariyerGame))
    })
    expect(container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")).toHaveLength(1)
    act(() => lastPlayerSelect!({ id: 999, name: "Diğer Oyuncu", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Yanlış tahmin: Diğer Oyuncu. Kalan hak: 5.", politeness: "polite" })
    act(() => lastPlayerSelect!({ id: 999, name: "Diğer Oyuncu", hint: "", duplicate: false }))
    act(() => lastPlayerSelect!({ id: 999, name: "Diğer Oyuncu", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Bu oyuncuyu zaten denedin.", politeness: "assertive" })
    act(() => lastPlayerSelect!({ id: 200, name: "Burak Yılmaz", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Kazandın. Burak Yılmaz.", politeness: "polite" })
    act(() => root!.unmount())

    // HocaGame
    announceCalls.length = 0
    const { HocaGame } = await import("@/components/games/hoca-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(HocaGame))
    })
    expect(container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")).toHaveLength(1)
    act(() => lastPlayerSelect!({ id: 2, name: "Fenerbahçe", hint: "", duplicate: false }))
    expect(container.textContent).not.toContain("Futbolcu")
    expect(announceCalls.at(-1)).toEqual({ message: "Yanlış tahmin: Fenerbahçe. Kalan hak: 5.", politeness: "polite" })
    act(() => lastPlayerSelect!({ id: 2, name: "Fenerbahçe", hint: "", duplicate: false }))
    act(() => lastPlayerSelect!({ id: 2, name: "Fenerbahçe", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Bu takımı zaten denedin.", politeness: "assertive" })
    act(() => lastPlayerSelect!({ id: 1, name: "Galatasaray", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Kazandın. Galatasaray.", politeness: "polite" })
    for (const player of hocaPuzzle.players) expect(container.textContent).toContain(player.name)
    act(() => root!.unmount())

    // KopruGame
    announceCalls.length = 0
    const { KopruGame } = await import("@/components/games/kopru-game")
    root = createRoot(container as unknown as Element)
    await act(async () => {
      root!.render(React.createElement(KopruGame))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")).toHaveLength(1)
    act(() => lastPlayerSelect!({ id: 9, name: "Bağlantısız", hint: "", duplicate: false }))
    act(() => lastPlayerSelect!({ id: 9, name: "Bağlantısız", hint: "", duplicate: false }))
    expect(announceCalls).toHaveLength(0) // Changed from bench message to duplicate message
    act(() => lastPlayerSelect!({ id: 9, name: "Bağlantısız", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Bu oyuncu zaten kullanıldı.", politeness: "assertive" })
    act(() => root!.unmount())

    // HedefGame
    announceCalls.length = 0
    const { HedefGame } = await import("@/components/games/hedef-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(HedefGame))
    })
    expect(container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")).toHaveLength(1)
    act(() => lastPlayerSelect!({ id: 10, name: "Forvet A", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({
      message: "Forvet A: 20. Toplam 20 / 50. Kalan hak: 2.",
      politeness: "polite",
    })
    act(() => lastPlayerSelect!({ id: 10, name: "Forvet A", hint: "", duplicate: false }))
    act(() => lastPlayerSelect!({ id: 10, name: "Forvet A", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({ message: "Bu oyuncu zaten seçildi.", politeness: "assertive" })
    act(() => lastPlayerSelect!({ id: 11, name: "Forvet B", hint: "", duplicate: false }))
    expect(announceCalls.at(-1)).toEqual({
      message: "Tam isabet. Toplam 50 / 50. 100 puan.",
      politeness: "polite",
    })
  })

  it("KacGame, HangisiGame, and FazlalikGame announce round outcomes politely on submit/pick", async () => {
    // HangisiGame
    const { HangisiGame } = await import("@/components/games/hangisi-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(HangisiGame))
    })
    const opt1 = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Oyuncu 1"))[0]
    act(() => opt1.click())
    expect(announceCalls.at(-1)).toEqual({
      message: "Doğru. Oyuncu 1: 80, Oyuncu 2: 45.",
      politeness: "polite",
    })
    act(() => root!.unmount())

    // FazlalikGame
    announceCalls.length = 0
    const { FazlalikGame } = await import("@/components/games/fazlalik-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(FazlalikGame))
    })
    const oddBtn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Fazlalık Oyuncu"))[0]
    act(() => oddBtn.click())
    expect(announceCalls.at(-1)).toEqual({
      message: "Doğru. Galatasaray 2012/13. Fazlalık: Fazlalık Oyuncu, Fenerbahçe 2012/13.",
      politeness: "polite",
    })
    act(() => root!.unmount())

    // KacGame
    announceCalls.length = 0
    const { KacGame } = await import("@/components/games/kac-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(KacGame))
    })
    const inputEl = container.findAll((el) => el.tagName === "INPUT")[0] as unknown as Record<string, unknown>
    const inputPropsKey = Object.keys(inputEl).find((key) => key.startsWith("__reactProps$"))
    expect(inputPropsKey).toBeDefined()
    const inputProps = inputEl[inputPropsKey!] as { onChange: (event: { target: { value: string } }) => void }
    act(() => {
      inputProps.onChange({ target: { value: "100" } })
    })
    const formEl = container.findAll((el) => el.tagName === "FORM")[0] as unknown as Record<string, unknown>
    const formPropsKey = Object.keys(formEl).find((key) => key.startsWith("__reactProps$"))
    expect(formPropsKey).toBeDefined()
    const formProps = formEl[formPropsKey!] as { onSubmit: (event: { preventDefault: () => void }) => void }
    act(() => {
      formProps.onSubmit({ preventDefault: () => {} })
    })
    expect(announceCalls).toEqual([
      {
        message: "Doğru. Cevap: 100 gol. Tahminin: 100, +2 puan.",
        politeness: "polite",
      },
    ])
  })

  it("BulmacaGame announces active word changes and solved word score increases without intra-word chatter", async () => {
    const { BulmacaGame } = await import("@/components/games/bulmaca-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(BulmacaGame))
    })

    // Initial mount selects word 0 without announcing
    expect(announceCalls).toHaveLength(0)

    // Intra-word tap (cell 1 is still word 0 across) -> no announcement
    const cell1 = container.findAll((el) => el.getAttribute("data-cell") === "1")[0]
    act(() => cell1.click())
    expect(announceCalls).toHaveLength(0)

    // Switch to down clue -> announces new clue once
    const downClueBtn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Kaleci soyadı"))[0]
    act(() => downClueBtn.click())
    expect(announceCalls).toEqual([{ message: "1 yukarıdan aşağı: Kaleci soyadı", politeness: "polite" }])

    // Type A, L, I to solve word 1 -> announces score update and auto-advances to word 0
    announceCalls.length = 0
    const pressKey = (letter: string) => {
      const btn = container.findAll((el) => el.tagName === "BUTTON" && el.getAttribute("aria-label") === letter)[0]
      act(() => btn.click())
    }
    pressKey("A")
    pressKey("L")
    expect(announceCalls).toHaveLength(0) // Intra-word typing does not announce
    pressKey("I")
    expect(announceCalls).toEqual([
      {
        message: "Kelime çözüldü. Skor: 1/2. 1 soldan sağa: Brezilyalı 10 numara",
        politeness: "polite",
      },
    ])
  })

  it("AlfabeGame announces only discrete timer thresholds (30s, 10s, 5s, expiry) and repeated invalid notices", async () => {
    const { AlfabeGame } = await import("@/components/games/alfabe-game")
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(AlfabeGame))
    })

    const startBtn = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.includes("Başla"))[0]
    act(() => startBtn.click())

    // StatusMessage mounted empty
    const alertRegion = () => container.findAll((el) => el.tagName === "P" && el.getAttribute("role") === "alert")[0]
    expect(alertRegion()).toBeDefined()
    expect(alertRegion().className).toBe("sr-only")

    // Select letter A and submit invalid player twice -> second call triggers assertive announce
    const letterA = container.findAll((el) => el.tagName === "BUTTON" && el.textContent.trim() === "A")[0]
    act(() => letterA.click())
    act(() => lastPlayerSelect!({ id: 999, name: "Zeki Oyuncu", hint: "", duplicate: false }))
    expect(alertRegion().textContent).toBe("Adı da soyadı da A ile başlamıyor.")
    expect(announceCalls).toHaveLength(0)

    act(() => lastPlayerSelect!({ id: 999, name: "Zeki Oyuncu", hint: "", duplicate: false }))
    expect(announceCalls).toEqual([{ message: "Adı da soyadı da A ile başlamıyor.", politeness: "assertive" }])
    announceCalls.length = 0

    // Advance full 120s countdown tick by tick
    for (let t = 0; t < ALFABE_SECONDS * 1000; t += 250) {
      act(() => vi.advanceTimersByTime(250))
    }

    expect(announceCalls).toEqual([
      { message: "30 saniye kaldı", politeness: "polite" },
      { message: "10 saniye kaldı", politeness: "polite" },
      { message: "5 saniye kaldı", politeness: "assertive" },
      { message: "Süre doldu", politeness: "assertive" },
    ])
  })

  it("DuelloGame Countdown announces only discrete thresholds in Pick (30s) and Guess (20s) without per-second chatter", async () => {
    const { DuelloGame } = await import("@/components/games/duello-game")
    mockRoomCode = "ABCDEF"
    root = createRoot(container as unknown as Element)
    act(() => {
      root!.render(React.createElement(DuelloGame))
    })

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

    for (let t = 0; t < 30_000; t += 200) {
      act(() => vi.advanceTimersByTime(200))
    }

    expect(announceCalls).toEqual([
      { message: "30 saniye kaldı", politeness: "polite" },
      { message: "10 saniye kaldı", politeness: "polite" },
      { message: "5 saniye kaldı", politeness: "assertive" },
      { message: "Süre doldu", politeness: "assertive" },
    ])

    // Guess phase (20s)
    announceCalls.length = 0
    const guessStart = Date.now()
    act(() => {
      FakeWebSocket.last!.emitState(
        duelloView({
          phase: "guess",
          round: { number: 1, teams: [1, 2], picked: [true, true], guesses: [null, null], deadline: guessStart + 20_000 },
          used: [[1], [2]],
          now: guessStart,
        })
      )
    })

    for (let t = 0; t < 20_000; t += 200) {
      act(() => vi.advanceTimersByTime(200))
    }

    expect(announceCalls).toEqual([
      { message: "10 saniye kaldı", politeness: "polite" },
      { message: "5 saniye kaldı", politeness: "assertive" },
      { message: "Süre doldu", politeness: "assertive" },
    ])
  })
})
