import fs from "node:fs"
import path from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it, vi } from "vitest"

// Components rely on Next.js automatic JSX runtime; expose React for Vitest's default classic transform.
;(globalThis as typeof globalThis & { React: typeof React }).React = React

import {
  Grid,
  buildBulmacaCellLabel,
  handleBulmacaGridKeyDown,
} from "@/components/games/bulmaca-game"
import {
  bulmacaCells,
  bulmacaInitialState,
  bulmacaNumbers,
  bulmacaReveal,
  bulmacaType,
} from "@/lib/games/bulmaca"
import type { BulmacaPuzzle } from "@/lib/games/types"

// K A R A   1 across KARA, 1 down KOÇ, 2 down ACI; cells are numbered row * 4 + col.
// O · · C
// Ç · · I
const toyPuzzle: BulmacaPuzzle = {
  rows: 3,
  cols: 4,
  words: [
    { row: 0, col: 0, dir: "across", answer: "KARA", clue: "a", player: 1, name: "Bir Kara" },
    { row: 0, col: 0, dir: "down", answer: "KOÇ", clue: "b", player: 2, name: "İki Koç" },
    { row: 0, col: 3, dir: "down", answer: "ACI", clue: "c", player: 3, name: "Üç Acı" },
  ],
}

describe("Bulmaca Grid accessible labels (WCAG 2.5.3 Label in Name)", () => {
  it("prefixes starting cells with visible clue number and lists all intersecting clue directions", () => {
    const html = renderToStaticMarkup(
      React.createElement(Grid, {
        puzzle: toyPuzzle,
        state: bulmacaInitialState(),
        cursor: { cell: 0, dir: "across" },
        finished: false,
        onTap: () => {},
        gridRef: { current: null },
        getTabIndex: (cell) => (cell === 0 ? 0 : -1),
      })
    )
    const $ = cheerio.load(html)

    // Cell 0 starts both 1 across and 1 down: visible number "1" appears once at the start.
    expect($('button[data-cell="0"]').attr("aria-label")).toBe(
      "1, Satır 1, Sütun 1, 1 soldan sağa, 1 yukarıdan aşağı, boş"
    )
    // Cell 3 is on 1 across AND starts 2 down: visible number "2" appears at the start and both clues are included.
    expect($('button[data-cell="3"]').attr("aria-label")).toBe(
      "2, Satır 1, Sütun 4, 1 soldan sağa, 2 yukarıdan aşağı, boş"
    )
    // Cell 1 is only on 1 across (not a starting cell).
    expect($('button[data-cell="1"]').attr("aria-label")).toBe(
      "Satır 1, Sütun 2, 1 soldan sağa, boş"
    )
    // Cell 4 is only on 1 down (not a starting cell).
    expect($('button[data-cell="4"]').attr("aria-label")).toBe(
      "Satır 2, Sütun 1, 1 yukarıdan aşağı, boş"
    )
  })

  it("places visible clue number and letter in order at the start of aria-label for typed, solved, and revealed cells", () => {
    // Type "A" into cell 3 (starts 2 down, intersects 1 across) and solve 1 down ("KOC").
    let state = bulmacaType(toyPuzzle, bulmacaInitialState(), 3, "A")
    state = bulmacaType(toyPuzzle, state, 0, "K")
    state = bulmacaType(toyPuzzle, state, 4, "O")
    state = bulmacaType(toyPuzzle, state, 8, "C")

    const html = renderToStaticMarkup(
      React.createElement(Grid, {
        puzzle: toyPuzzle,
        state,
        cursor: { cell: 1, dir: "across" },
        finished: false,
        onTap: () => {},
        gridRef: { current: null },
        getTabIndex: (cell) => (cell === 1 ? 0 : -1),
      })
    )
    const $ = cheerio.load(html)

    // Solved starting cell 0: "1 K" at start, status "çözüldü".
    expect($('button[data-cell="0"]').attr("aria-label")).toBe(
      "1 K, Satır 1, Sütun 1, 1 soldan sağa, 1 yukarıdan aşağı, çözüldü"
    )
    // Typed (unsolved) intersecting starting cell 3: "2 A" at start, no duplicate letter.
    expect($('button[data-cell="3"]').attr("aria-label")).toBe(
      "2 A, Satır 1, Sütun 4, 1 soldan sağa, 2 yukarıdan aşağı"
    )
    // Solved non-starting cell 4: "O" at start, status "çözüldü".
    expect($('button[data-cell="4"]').attr("aria-label")).toBe(
      "O, Satır 2, Sütun 1, 1 yukarıdan aşağı, çözüldü"
    )

    // Revealed state: cell 3 was typed right ("A" -> "doğru"), cell 1 was empty (revealed "A" -> "yanlış").
    const revealedState = bulmacaReveal(toyPuzzle, state)
    const revealedHtml = renderToStaticMarkup(
      React.createElement(Grid, {
        puzzle: toyPuzzle,
        state: revealedState,
        cursor: null,
        finished: true,
        onTap: () => {},
        gridRef: { current: null },
        getTabIndex: () => -1 as const,
      })
    )
    const $revealed = cheerio.load(revealedHtml)
    expect($revealed('button[data-cell="3"]').attr("aria-label")).toBe(
      "2 A, Satır 1, Sütun 4, 1 soldan sağa, 2 yukarıdan aşağı, doğru"
    )
    expect($revealed('button[data-cell="1"]').attr("aria-label")).toBe(
      "A, Satır 1, Sütun 2, 1 soldan sağa, yanlış"
    )
  })

  it("ensures every button[data-cell] includes all visible text in order inside aria-label", () => {
    const cells = bulmacaCells(toyPuzzle)
    const numbers = bulmacaNumbers(toyPuzzle)
    const label = buildBulmacaCellLabel({
      row: 0,
      col: 3,
      startNumber: 2,
      shown: "A",
      cellEntry: cells.get(3),
      numbers,
      solved: false,
      isRight: false,
      isWrongRevealed: false,
    })
    expect(label.startsWith("2 A")).toBe(true)
    expect(label).toContain("1 soldan sağa")
    expect(label).toContain("2 yukarıdan aşağı")
  })
})

describe("Bulmaca keyboard shortcut scoping (WCAG 2.1.4 Character Key Shortcuts)", () => {
  it("does not attach a global window keydown listener in bulmaca-game.tsx", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "../components/games/bulmaca-game.tsx"),
      "utf8"
    )
    expect(source).not.toContain('window.addEventListener("keydown"')
    expect(source).not.toContain("window.addEventListener('keydown'")
    expect(source).toContain("onKeyDown={onKeyDown}")
    expect(source).toContain("onKeyDown={handleGridKeyDown}")
  })

  it("handles arrow keys, Backspace, and letters inside InteractiveGrid and syncs focus", () => {
    const createHandlers = () => ({
      finished: false,
      requestFocusSync: vi.fn(),
      move: vi.fn(),
      erase: vi.fn(),
      type: vi.fn(),
    })

    const makeEvent = (key: string, mods: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {}) => ({
      key,
      ctrlKey: Boolean(mods.ctrlKey),
      metaKey: Boolean(mods.metaKey),
      altKey: Boolean(mods.altKey),
      preventDefault: vi.fn(),
    })

    const arrowHandlers = createHandlers()
    const arrowEvent = makeEvent("ArrowRight")
    expect(handleBulmacaGridKeyDown(arrowEvent, arrowHandlers)).toBe(true)
    expect(arrowEvent.preventDefault).toHaveBeenCalledTimes(1)
    expect(arrowHandlers.requestFocusSync).toHaveBeenCalledTimes(1)
    expect(arrowHandlers.move).toHaveBeenCalledWith("across", 1)

    const backspaceHandlers = createHandlers()
    const backspaceEvent = makeEvent("Backspace")
    expect(handleBulmacaGridKeyDown(backspaceEvent, backspaceHandlers)).toBe(true)
    expect(backspaceEvent.preventDefault).toHaveBeenCalledTimes(1)
    expect(backspaceHandlers.requestFocusSync).toHaveBeenCalledTimes(1)
    expect(backspaceHandlers.erase).toHaveBeenCalledTimes(1)

    const letterHandlers = createHandlers()
    const letterEvent = makeEvent("ş")
    expect(handleBulmacaGridKeyDown(letterEvent, letterHandlers)).toBe(true)
    expect(letterEvent.preventDefault).toHaveBeenCalledTimes(1)
    expect(letterHandlers.requestFocusSync).toHaveBeenCalledTimes(1)
    expect(letterHandlers.type).toHaveBeenCalledWith("ş")
  })

  it("preserves native behavior for Tab, Enter, Space, modifier shortcuts, and finished state", () => {
    const keysToIgnore = [
      { key: "Tab" },
      { key: "Enter" },
      { key: " " },
      { key: "Escape" },
      { key: "a", ctrlKey: true },
      { key: "r", metaKey: true },
      { key: "ArrowLeft", altKey: true },
    ]

    for (const spec of keysToIgnore) {
      const handlers = {
        finished: false,
        requestFocusSync: vi.fn(),
        move: vi.fn(),
        erase: vi.fn(),
        type: vi.fn(),
      }
      const event = {
        key: spec.key,
        ctrlKey: Boolean(spec.ctrlKey),
        metaKey: Boolean(spec.metaKey),
        altKey: Boolean(spec.altKey),
        preventDefault: vi.fn(),
      }
      expect(handleBulmacaGridKeyDown(event, handlers)).toBe(false)
      expect(event.preventDefault).not.toHaveBeenCalled()
      expect(handlers.requestFocusSync).not.toHaveBeenCalled()
      expect(handlers.move).not.toHaveBeenCalled()
      expect(handlers.erase).not.toHaveBeenCalled()
      expect(handlers.type).not.toHaveBeenCalled()
    }

    const finishedHandlers = {
      finished: true,
      requestFocusSync: vi.fn(),
      move: vi.fn(),
      erase: vi.fn(),
      type: vi.fn(),
    }
    const letterEvent = {
      key: "A",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    }
    expect(handleBulmacaGridKeyDown(letterEvent, finishedHandlers)).toBe(false)
    expect(letterEvent.preventDefault).not.toHaveBeenCalled()
    expect(finishedHandlers.requestFocusSync).not.toHaveBeenCalled()
    expect(finishedHandlers.type).not.toHaveBeenCalled()
  })
})
