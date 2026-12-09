// Parses a Transfermarkt club season page (leistungsdaten, all competitions, compact view).
import fs from "node:fs/promises"
import path from "node:path"
import { gunzipSync } from "node:zlib"
import * as cheerio from "cheerio"

// Cached pages are gzipped HTML, one per club and season.
export const pageFile = (cache, club, season) => path.join(cache, `${club}-${season}.html.gz`)
export const readPage = async (file) => gunzipSync(await fs.readFile(file)).toString("utf8")

const SKIP = ["Not used during this season", "Not in squad during this season"]

// Players who appeared (apps > 0). Transfermarkt's empty page for a season without data gives [].
export function parseSquad(html) {
  if (!html.includes('<table class="items">')) {
    if (html.includes('<span class="empty">No information</span>')) return []
    throw new Error("no squad table")
  }
  const $ = cheerio.load(html)
  const players = []
  $("table.items > tbody > tr").each((_, tr) => {
    const row = $(tr)
    if (!/\b(odd|even)\b/.test(row.attr("class") ?? "")) return
    if (SKIP.some((text) => row.text().includes(text))) return
    const cells = row.children("td")
    const link = $(cells[1]).find('a[href*="/profil/spieler/"]').first()
    const id = Number((link.attr("href") ?? "").match(/\/profil\/spieler\/(\d+)/)?.[1])
    if (!id) return
    const apps = Number($(cells[5]).text().trim())
    if (!Number.isInteger(apps) || apps <= 0) return
    players.push({
      id,
      name: (link.attr("title") || link.text()).replace(/\s+/g, " ").trim(),
      pos: $(cells[1]).find("table.inline-table tr").eq(1).text().trim(),
      nat: $(cells[3])
        .find("img.flaggenrahmen")
        .map((__, img) => $(img).attr("title"))
        .get(),
      apps,
    })
  })
  return players
}
