// With npm run dev running, use: node tests/alfabe-picker.browser.mjs [local Alfabe URL]
import assert from "node:assert/strict"
import { chromium } from "playwright-core"

const browser = await chromium.launch({ channel: "chrome" })
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 820 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  })
  page.setDefaultTimeout(5000)

  // Keep both valid and invalid guesses independent of today's club and roster.
  const players = [
    [1, "Gökhan Süzen", ""],
    [2, "Gökhan Sakar", ""],
    [3, "Gökhan Sazdağı", ""],
    ...Array.from({ length: 80 }, (_, i) => [10 + i, `Gökhan A${i}`, ""]),
  ]
  await page.route("**/data/games/duello-players.json*", (route) => route.fulfill({ json: players }))
  await page.route("**/data/games/alfabe/*.json*", (route) => {
    const dateKey = new URL(route.request().url()).pathname.split("/").at(-1).slice(0, 10)
    const letters = [..."ABCDEFGHIS"].map((letter) => ({
      letter,
      ids: ["G", "S"].includes(letter) ? [1] : [],
      examples: [],
    }))
    const puzzle = { club: { id: 1, name: "Test" }, letters }
    return route.fulfill({ json: { game: "alfabe", dateKey, number: 1, puzzle } })
  })

  await page.goto(process.argv[2] ?? "http://127.0.0.1:3000/alfabe")
  await page.getByRole("checkbox").tap()
  await page.getByRole("button", { name: /Başla/ }).tap()
  await page.getByRole("button", { name: "G", exact: true }).tap()
  const input = page.getByRole("combobox")
  const list = page.getByRole("listbox")
  const options = page.getByRole("option")
  await input.waitFor()

  // Simulate the smaller visible area above the phone keyboard.
  await page.setViewportSize({ width: 390, height: 410 })
  await input.fill("gokhan su")
  await page.getByText("1 sonuç", { exact: true }).waitFor()
  await input.press("Backspace")
  await page.getByText("3 sonuç", { exact: true }).waitFor()
  assert.deepEqual(await options.allTextContents(), ["Gökhan Sakar", "Gökhan Sazdağı", "Gökhan Süzen"])
  await page.waitForFunction(() => {
    const rows = [...document.querySelectorAll('[role="option"]')]
    return rows.length === 3 && rows.every((row) => row.getBoundingClientRect().bottom <= window.innerHeight)
  })

  // Changing letters while the list is open must work on the first tap.
  await page.getByRole("button", { name: "S", exact: true }).tap()
  await page.getByRole("combobox", { name: /S harfi/ }).waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "combobox")
  assert.equal(await input.inputValue(), "")

  await input.fill("gokhan s")
  await page.getByRole("option", { name: "Gökhan Sakar" }).tap()
  const notice = page.getByText(/Test formasıyla kayıtlı Süper Lig veya Türkiye Kupası maçı yok/)
  await notice.waitFor()
  await input.fill("gök")
  await notice.waitFor({ state: "hidden" })
  await page.getByText("83 sonuç").waitFor()
  assert.ok((await options.count()) < players.length)
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    // Press Enter before the browser has delivered the scroll event.
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
  })
  assert.equal(await input.inputValue(), "gök", "Enter during a scroll must not submit the old selection")
  await page.getByRole("option", { name: "Gökhan Süzen" }).waitFor()
  await input.press("Enter")
  assert.equal(await input.inputValue(), "gök", "Enter must not select an offscreen player")

  await input.fill("gokhan")
  await page.waitForFunction(() => document.querySelector('[role="listbox"]')?.scrollTop === 0)
  await input.press("Escape")
  await input.press("ArrowUp")
  await page.getByRole("option", { selected: true, name: "Gökhan Süzen" }).waitFor()
  await input.press("Enter")
  await page.getByRole("button", { name: /S Gökhan Süzen/ }).waitFor()
  console.log("Alfabe picker passed")
} finally {
  await browser.close()
}
