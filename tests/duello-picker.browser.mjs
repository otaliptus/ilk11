// node tests/duello-picker.browser.mjs [base URL] [--webkit]. No live room is created.
import assert from "node:assert/strict"
import { chromium, webkit } from "playwright-core"

const base = process.argv.slice(2).find((arg) => arg.startsWith("http")) ?? "http://127.0.0.1:3000"
const browser = process.argv.includes("--webkit") ? await webkit.launch() : await chromium.launch({ channel: "chrome" })
try {
  for (const width of [320, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 640 }, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(10_000)
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    const actions = []
    const round = { number: 1, teams: [null, null], picked: [false, false], guesses: [null, null], deadline: null }
    const view = {
      mode: "ulke", you: 0, phase: "pick", round, score: [0, 0], watchers: 1,
      seats: ["Ali", "Berk"].map((name) => ({ name, ready: true, online: true })),
      used: [[], []], usedNations: [[], []], guessed: [[], []],
    }
    let socket
    const update = () => socket.send(JSON.stringify({ t: "state", view: { ...view, now: Date.now() } }))
    await page.routeWebSocket(/\/api\/duello\?/, (ws) => {
      socket = ws
      ws.onMessage((data) => {
        const message = JSON.parse(data)
        if (message.t === "hello") update()
        else actions.push(message)
      })
    })
    await page.goto(base + "/duello?oda=ABCDEF&mod=ulke")
    const input = page.getByRole("combobox")
    const list = page.getByRole("listbox")
    const options = page.getByRole("option")
    await page.getByPlaceholder("Takımını seç").waitFor()
    await page.evaluate(() => document.fonts.ready)
    const start = (await input.boundingBox()).y
    const stable = async () => {
      const field = await input.boundingBox()
      assert.equal(field.y, start, "round updates and filtering must not move the picker")
      assert.equal(await page.evaluate(() => window.scrollY), 0)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      if (await list.isVisible()) {
        const menu = await list.boundingBox()
        assert.ok(menu.y >= 52 && menu.y + menu.height <= page.viewportSize().height)
        assert.ok(menu.y >= field.y + field.height || menu.y + menu.height <= field.y)
      }
    }

    await input.tap()
    await input.fill("ga")
    await list.waitFor()
    await stable()
    round.picked[1] = true
    round.deadline = Date.now() + 4000
    update()
    await page.getByText("Son saniyeler").waitFor()
    await stable()
    await options.filter({ hasText: "Galatasaray" }).first().tap()
    await page.waitForFunction(() => document.querySelector('[role=combobox]').value === "")
    assert.deepEqual(actions.shift(), { t: "pick", team: 141 })

    view.phase = "guess"
    round.teams = [141, 3512410438]
    round.picked = [true, true]
    round.deadline = Date.now() + 20_000
    view.used[0].push(141)
    view.usedNations[1].push(3512410438)
    update()
    await page.getByPlaceholder("Oyuncu ara").waitFor()
    await stable()
    round.teams = [10483, 1729769739]
    update()
    await page.getByText("Birleşik Arap Emirlikleri").first().waitFor()
    await stable()
    round.teams = [141, 3512410438]
    update()
    await page.getByText("Türkiye").first().waitFor()
    socket.send(JSON.stringify({ t: "error", text: "Seçim hatası" }))
    await page.getByText("Seçim hatası").waitFor()
    await stable()
    await page.getByRole("button", { name: "Hata mesajını kapat" }).tap()
    await stable()
    await input.tap()
    await input.fill("ar")
    await list.waitFor()
    await stable()
    // Shrink the available viewport as a phone keyboard would. Only the list may scroll.
    await page.setViewportSize({ width, height: 390 })
    await page.waitForFunction(() => document.querySelector("[role=listbox]").getBoundingClientRect().bottom <= innerHeight)
    await stable()
    const menu = await list.boundingBox()
    const panel = await page.locator("[data-picker-panel]").boundingBox()
    assert.ok(menu.y + menu.height <= panel.y, "keep the timer and matchup visible above the keyboard")
    // Mobile WebKit can pan the visual viewport independently of the page.
    await page.evaluate(() => {
      Object.defineProperty(visualViewport, "offsetTop", { configurable: true, value: 70 })
      Object.defineProperty(visualViewport, "height", { configurable: true, value: 300 })
      visualViewport.dispatchEvent(new Event("scroll"))
    })
    const panned = await list.boundingBox()
    assert.ok(panned.y >= 70 && panned.y + panned.height <= panel.y)
    await stable()
    await page.evaluate(() => {
      delete visualViewport.offsetTop
      delete visualViewport.height
      visualViewport.dispatchEvent(new Event("resize"))
    })
    await input.press("End")
    await input.press("Home")
    await stable()
    await input.fill("arda")
    await options.filter({ hasText: "Arda Turan" }).waitFor()
    await stable()
    assert.equal(await options.first().textContent(), "Arda Turan")
    await options.first().tap()
    assert.equal(actions.shift().player, 21369)
    await page.setViewportSize({ width, height: 640 })

    view.phase = "pick"
    view.round = { number: 2, teams: [null, null], picked: [false, false], guesses: [null, null], deadline: null }
    view.last = { ...round, winner: 0, guesses: [{ player: 21369, ok: true }, null], answers: [21369] }
    view.score = [1, 0]
    update()
    await page.getByPlaceholder("Ülkeni seç").waitFor()
    await page.getByText("Ali aldı").waitFor()
    await stable()
    await page.locator("summary").tap()
    await page.locator("details").getByText("Türkiye").waitFor()
    await stable()
    assert.deepEqual(errors, [])
    await page.close()
    console.log("Düello picker passed at", width)
  }
} finally {
  await browser.close()
}
