# Operations

This project is static-first. Keep game payloads on Cloudflare Pages static assets, and reserve Pages Functions/D1 for leaderboard actions.

## Data And Build Flow

Normal build:

```bash
npm run build
```

This regenerates ignored daily payloads under `public/data/daily/` before `next build`.

Data checks:

```bash
npm run data:validate:all
```

This validates the canonical CSV, public pools, runtime JSON, and daily payload order. It also prints today's İlk11 source ids for a quick sanity check.

Tracked data scripts are intentionally limited to the scripts required by build/validation:

- `scripts/build-pools.mjs`
- `scripts/build-ilk11-runtime-json.mjs`
- `scripts/build-ilk11-daily-json.mjs`
- `scripts/validate-games.mjs`
- `scripts/validate-ilk11-runtime.mjs`
- `scripts/lib/games-csv.mjs`
- `scripts/lib/ilk11-runtime.mjs`

Other local scraper/backfill helpers stay ignored unless they become part of the normal build.

## Daily games (Kesişim, Kariyer, Hangisi, Kadro, Köprü, Fazlalık, Kaç, Hedef, Bulmaca, Kim, Alfabe)

Source data is Transfermarkt Süper Lig tables, club league stats (from 1985/86) and fixtures with scores (from 2000/01), stored in `data/superlig/`, plus coach histories and transfers in `data/ilk10-sources/`. Daily puzzle selection generally starts in 2000/01. League totals and running fixture counts include the current season through the last verified match in `data/superlig/snapshot.json`. Club matching counts one recorded Süper Lig or Türkiye Kupası appearance from 1985/86 onwards. A contract or an unused substitute does not count. Köprü and Fazlalık require each teammate to have appeared for the same club in the same season. One can qualify through the league and the other through the Cup. Questions about individual past seasons and titles still use completed seasons.

```bash
npm run games:fetch -- --from 2026 --to 2026 --refresh 2026 --fixtures
npm run games:data -- --refresh 2026                          # check fixtures, standings and starts, then merge
npm run cup:fetch -- --refresh 2026                          # refresh the latest season across all divisions
npm run cup:data -- --refresh 2026                           # update data/superlig/cup.json
npm run games:build                                           # validate and publish daily puzzles locally
npm run games:schedule -- --until 2028-06-30                   # append days to data/schedule/*.json
npm run games:kariyer-gaps                                     # label career gaps for new Kariyer days
```

For a full Cup rebuild, run `npm run cup:fetch` and `npm run cup:data` without `--refresh`. The fetcher discovers Türkiye Kupası seasons (Transfermarkt competition TRP) from each club’s performance tables, including years in lower divisions for clubs in `tables.json`. It resumes from `pipeline/.cache/cup/`. Review empty squads and incomplete starting lineups in the build log. The [TFF Cup archive](https://www.tff.org/Default.aspx?pageId=411) can fill gaps. `data/superlig/cup-tff.json` stores verified player IDs, club-seasons and the TFF match IDs for each correction. Check the TFF starter and substitute-on lists and confirm the player’s identity before adding a record. If both sources include a player the build takes the higher appearance count for that club and season. Keep Cup stats separate from `stints.json` so they never inflate league totals. Club games share `duello-players.json`, while league-stat games keep using `players.json`.

`data/schedule/*.json` is append-only: existing days are never regenerated. Kesişim stores the clubs. The build preserves scheduled players, clubs, question IDs and targets. After adding historical appearances, check for directly connected Köprü endpoints, alternative Fazlalık trios and ambiguous Bulmaca clues. If a scheduled puzzle becomes invalid, correct just the affected endpoint, odd player or clue and rerun validation. It refreshes club intersections, Alfabe answers, Kariyer spells, Hangisi career totals, Köprü routes, Fazlalık shared seasons, Kim careers, Kaç running counts and Hedef rankings. Hedef replaces example solutions when player totals change. For an existing target it checks that a familiar example and at least twelve playable solutions remain. New targets require twelve solutions using familiar players. Kariyer gap labels come from Transfermarkt transfer and injury histories. Newly restored gaps without a documented reason are labelled “Süper Lig maçı yok”. The build requires a gaps list for today and later days.

`npm run build` runs `games:build`, which writes `public/data/games/` and `public/data/home/`. It fails when a schedule has fewer than 30 days left.

## İlk11 and İlk10 Lock

`tests/golden/ilk11.json` and `tests/golden/ilk10.json` hold the daily picks for 2026-2027. `npm test` fails if a code or data change moves any of them. New İlk10 questions go in as `draft`: `npm run ilk10:fetch` downloads referee, coach and transfer data into `data/ilk10-sources/`, and `npm run ilk10:drafts` adds Transfermarkt top-10 lists as drafts. After an intended rotation change, run `npm run test:golden:update`.

Keep exactly ten scoring rows on ranked İlk10 boards. Give every ranked answer a `scoreLabel` with its unit. When more names share tenth place, put them in `cutoffAlternatives` on the **first** row tied with tenth. For instance, four players tied for ninth compete for two slots. Each gets a separate entry, even when the displayed scores are identical. Use aliases only for spellings of the same person or club. Rank by the underlying number before formatting it for display.

For goal rankings with a complete scoring table, put the remaining goalscorers and their stable IDs in `belowCutoff.entries`. Set `belowCutoff.zeroLabel` only when the source covers every player with a goal. These entries supply feedback after a miss and never fill a scoring slot. Leave `belowCutoff` out for partial tables.

Keep the question ID stable when correcting a list. Browsers replay saved guesses for that question and date against the revised answers on load. Published leaderboard totals do not include the original guesses.

## Generated Files

Do not commit these generated build outputs:

- `.next/`
- `out/`
- `out-ilk10/`
- `out-ilk11/`
- `public/data/daily/`
- `public/data/games/`
- `public/data/home/`
- `pipeline/.cache/`

The deployed site still includes `public/data/daily/` because `npm run build` creates it before static export.

## Leaderboard

Leaderboard storage is D1:

- `scores` for İlk11
- `ilk10_scores` for İlk10
- `game_scores` for Kesişim, Kariyer and Hangisi (`/api/leaderboard`, one row per device per day)

The API returns a bounded leaderboard (`100` rows per table view; İlk11 is `100` per difficulty). This protects D1 reads and keeps response size predictable.

Run only pending migrations in order. Deploy the new Pages handlers before applying 0005 and take a D1 backup first. Until 0005 runs, submissions still use the nickname key and duplicate nicknames are rejected. Migration 0005 switches to device IDs, retains valid historical scores and moves excluded rows to `scores_archive_0005` and `ilk10_scores_archive_0005`. Older Pages handlers cannot write the new schema.

Use Node 24 for the test suite, which runs the migration against in-memory SQLite.

```bash
npm run db:migrate:0002
npm run db:migrate:0003
npm run db:migrate:0004
npm run db:migrate:0005
```

For local D1:

```bash
npm run db:migrate:0002:local
npm run db:migrate:0003:local
npm run db:migrate:0004:local
npm run db:migrate:0005:local
```

## Deploy Flow

Before deploy:

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run data:validate:all
npm run build:ilk10-subdomain
npm run build:ilk11-subdomain
```

Then deploy the three Pages outputs:

- `out` -> `play`
- `out-ilk11` -> `missing-eleven-tr`
- `out-ilk10` -> `ilk10`


## Düello

Live two-player rooms run in a separate Worker, `workers/duello`: Durable Object `DuelloRoom`, one per room code, and `DuelloLobby`, one list of open and live rooms that rooms report to. The `play` Pages project binds them as `DUELLO` and `DUELLO_LOBBY` (production and preview), and `functions/api/duello.ts` forwards `/api/duello?oda=CODE` WebSockets and `/api/duello?liste=1` to them. Game rules live in `lib/games/duello.ts`; the Worker reads `/data/games/duello.json` (club → players, 1985/86 onwards) from the site, so data updates need no Worker deploy.

The first visitor's link sets the room mode. Süper Lig is the default. Avrupa (`&mod=avrupa`) uses 100 European clubs. In Takım × Ülke (`&mod=ulke`), players alternate picking a Süper Lig club and a primary nationality. Each seat has its own used clubs, countries and footballers. If neither seat can guess a matching player, the picks are spent, the roles swap and the score stays the same. The build generates `/data/games/nations.json` for search and `/data/games/duello-ulke.json` for the Worker from the same appearance records. Keep nation IDs stable across releases. Clients send `ulke=1` when listing or joining rooms by code to signal support for nation picks. Avrupa keeps its 1992/93 eligibility rule. For clubs in both datasets, each player’s recorded Süper Lig and Türkiye Kupası appearances fill gaps in the all-competitions data by club and season. The build takes the higher count for each season to avoid counting the same match twice. The Avrupa Worker reads the two selected clubs from `/data/games/duello-avrupa/<clubId>.json`. Player searches load an initial-letter index and a two-letter index for matches inside a name. The Worker sends the display names for revealed guesses and previous answers.

Deploy Pages before upgrading the Worker. Keep `duello-avrupa.json` and `avrupa-players.json` available while older Workers, open rooms and cached clients still use them. The updated client only requests the full Avrupa index if a visible name is missing from an older room. To refresh Avrupa data (pages cached in `pipeline/.cache/tm-europe`, one request every 6–8 s; a full fetch takes about 7 hours, and Transfermarkt blocks faster clients):

```bash
npm run europe:fetch -- --from 2026 --to 2026 --refresh 2026
npm run europe:data -- --refresh 2026
```

The season refresh reads all 100 club pages and preserves earlier seasons and undated records. A full `europe:data` build fails while pages are missing. `npm run europe:data -- --partial` builds anyway: a club season without a page takes every player the [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets) export (unzipped into `pipeline/.cache/transfermarkt-datasets`, 2012/13 on), FootballSquads or Wikidata club stints (`node pipeline/europe/wikidata.mjs`, cached in `pipeline/.cache/wikidata-europe`) have there. `data/europe/coverage.json` lists those club seasons by source.

FootballSquads has squads for 1993/94–2017/18 where the site has the club's league (not Serbia, Cyprus, Bulgaria, Romania, Israel, Belarus, Azerbaijan or Croatia). `npm run europe:footballsquads` maps the clubs to squad pages (`data/europe/footballsquads.json`) and fetches them into `pipeline/.cache/footballsquads` (one request every 4–6 s, resumable, about 3 hours). Players are matched to Transfermarkt ids by date of birth and name, with dates from the dataset and from Wikidata (`node pipeline/europe/wikidata.mjs --births` after the fetch, cached in `pipeline/.cache/wikidata-births`). Unmatched players at two or more of the clubs get a negative id. The Düello rules credit FootballSquads in Avrupa mode.

GitHub Actions does not deploy the Worker. After changing `workers/duello` or `lib/games/duello.ts`:

```bash
cd workers/duello && npx wrangler deploy
```

When updating both the data and the room rules, publish Pages first and verify the new JSON before deploying the Worker. Clients without a mode still default to Süper Lig.
