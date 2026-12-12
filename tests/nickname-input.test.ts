import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { NicknameInput } from "@/components/ui/nickname-input"
import { ResultPanel } from "@/components/games/result-panel"
import { LeaderboardSubmit } from "@/components/leaderboard-submit"
import { Start as DuelloStart, Lobby as DuelloLobby } from "@/components/games/duello-game"
import { DUELLO_NAME_MAX, type DuelloView } from "@/lib/games/duello"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

function getInputs(html: string): string[] {
  return html.match(/<input\b[^>]*>/g) ?? []
}

describe("NicknameInput", () => {
  it("enforces type=text, autocomplete=nickname, default name=nickname, and forwards props", () => {
    const html = renderToStaticMarkup(
      React.createElement(NicknameInput, {
        id: "rumuz-field",
        placeholder: "Rumuz",
        maxLength: 20,
        "aria-invalid": true,
        "aria-describedby": "rumuz-field-error",
        className: "custom-nickname-class",
      })
    )

    expect(html).toContain('type="text"')
    expect(html).toMatch(/autocomplete="nickname"/i)
    expect(html).toContain('name="nickname"')
    expect(html).toContain('id="rumuz-field"')
    expect(html).toContain('placeholder="Rumuz"')
    expect(html).toMatch(/maxlength="20"/i)
    expect(html).toContain('aria-invalid="true"')
    expect(html).toContain('aria-describedby="rumuz-field-error"')
    expect(html).toContain("custom-nickname-class")
  })

  it("allows overriding name while keeping autocomplete=nickname and type=text enforced", () => {
    const unsafeProps = {
      name: "player-alias",
      autoComplete: "off",
      type: "email",
    } as unknown as React.ComponentProps<typeof NicknameInput>

    const html = renderToStaticMarkup(React.createElement(NicknameInput, unsafeProps))

    expect(html).toContain('name="player-alias"')
    expect(html).toContain('type="text"')
    expect(html).toMatch(/autocomplete="nickname"/i)
  })

  it("is a forwardRef component", () => {
    expect((NicknameInput as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for("react.forward_ref")
    )
    expect(NicknameInput.displayName).toBe("NicknameInput")
  })
})

describe("NicknameInput consumers", () => {
  it("renders autocomplete=nickname on ResultPanel Rumuz input with maxlength=20", () => {
    const html = renderToStaticMarkup(
      React.createElement(ResultPanel, {
        game: "bulmaca",
        dateKey: "2026-04-01",
        score: 100,
        shareText: "Bulmaca 100",
      })
    )

    const inputs = getInputs(html)
    expect(inputs).toHaveLength(1)
    expect(inputs[0]).toContain('placeholder="Rumuz"')
    expect(inputs[0]).toMatch(/autocomplete="nickname"/i)
    expect(inputs[0]).toContain('type="text"')
    expect(inputs[0]).toContain('name="nickname"')
    expect(inputs[0]).toMatch(/maxlength="20"/i)
  })

  it("renders autocomplete=nickname on LeaderboardSubmit Rumuz input with maxlength=20", () => {
    const html = renderToStaticMarkup(
      React.createElement(LeaderboardSubmit, {
        game: "ilk11",
        submissionKey: "2026-04-01:easy",
        gameDate: "2026-04-01",
        payload: {
          difficulty: "easy",
          game_id: 1,
          match_name: "Galatasaray vs Fenerbahçe",
          solved: 11,
          total_attempts: 11,
          failed: 0,
          is_complete: true,
        },
      })
    )

    const inputs = getInputs(html)
    expect(inputs).toHaveLength(1)
    expect(inputs[0]).toContain('placeholder="Rumuz"')
    expect(inputs[0]).toMatch(/autocomplete="nickname"/i)
    expect(inputs[0]).toContain('type="text"')
    expect(inputs[0]).toContain('name="nickname"')
    expect(inputs[0]).toMatch(/maxlength="20"/i)
  })

  it("renders autocomplete=nickname on Duello Start Adın input and omits it on room code input", () => {
    const html = renderToStaticMarkup(
      React.createElement(DuelloStart, {
        invalid: false,
        mode: "superlig",
        onMode: () => {},
      })
    )

    const inputs = getInputs(html)
    expect(inputs).toHaveLength(2)

    const nicknameInput = inputs.find((tag) => tag.includes('placeholder="Adın"'))
    const roomCodeInput = inputs.find((tag) => tag.includes('placeholder="ODA KODU"'))

    expect(nicknameInput).toBeDefined()
    expect(nicknameInput).toMatch(/autocomplete="nickname"/i)
    expect(nicknameInput).toContain('type="text"')
    expect(nicknameInput).toContain('name="nickname"')
    expect(nicknameInput).toMatch(new RegExp(`maxlength="${DUELLO_NAME_MAX}"`, "i"))

    expect(roomCodeInput).toBeDefined()
    expect(roomCodeInput).not.toMatch(/autocomplete=/i)
  })

  it("renders autocomplete=nickname on Duello Lobby open-seat Adın input", () => {
    const view: DuelloView = {
      mode: "superlig",
      phase: "lobby",
      you: null,
      seats: [{ name: "Ali", online: true, ready: false }, null],
      score: [0, 0],
      round: null,
      last: null,
      notice: null,
      rejected: null,
      used: [[], []],
      guessed: [[], []],
      result: null,
      watchers: 1,
      now: Date.now(),
    }

    const html = renderToStaticMarkup(
      React.createElement(DuelloLobby, {
        view,
        send: () => {},
      })
    )

    const inputs = getInputs(html)
    expect(inputs).toHaveLength(1)
    expect(inputs[0]).toContain('placeholder="Adın"')
    expect(inputs[0]).toMatch(/autocomplete="nickname"/i)
    expect(inputs[0]).toContain('type="text"')
    expect(inputs[0]).toContain('name="nickname"')
    expect(inputs[0]).toMatch(new RegExp(`maxlength="${DUELLO_NAME_MAX}"`, "i"))
  })
})
