# What is where

Every file in the repository that matters, one line each. Line counts are
there to say which files are substantial, not as a target.

The shape to hold in your head: **the browser half runs on its own** (`src/`,
`index.html`, `assets/`, `sw.js`), **the server half is optional** (`server/`),
and **nothing is built** — what is in the repository is what runs.

---

## The app, in the browser

| Path | Lines | What it is |
|---|---:|---|
| `index.html` | 231 | The whole frame: the app bar (four links on top from 721px, a bottom bar on a phone), four sections (Up next, Explore, People, You) over six panels, the feedback tab, and 34 `<script>` tags. The only HTML the app has. |
| `assets/styles.css` | 2309 | Every style. Avenir Next, or the system face; one fir-green tint and a separate red for warnings; the scene colours (`--sc-*`, `--dsc-*` at night); the poster look at the end. The dark values are declared once as `--d-*` and assigned twice. |
| `assets/icon.svg` | — | The mark. The source for every other icon. |
| `assets/apple-touch-icon.png` | — | A 180px raster of it, because iOS ignores an SVG there. |
| `assets/social.svg` | — | The 1200×630 share card. |
| `assets/social.png` | — | The raster `og:image` actually points at, because no major platform renders an SVG share card. |

Both rasters are generated from the SVG beside them, so the SVG is the thing to
edit. To make them again:

```bash
rsvg-convert -w 180 -h 180 assets/icon.svg -o assets/apple-touch-icon.png
```

```bash
rsvg-convert -w 1200 -h 630 assets/social.svg -o assets/social.png
```
| `site.webmanifest` | — | Installability: name, icons, theme colours, and the Home / You shortcuts. |
| `sw.js` | 310 | The service worker. Network-first with a 2.5s stopwatch; a page served from the cache gets its scripts from the cache too. The cache name carries a version, the shell list and a digest of the shell's contents. |
| `privacy.html` | — | What is stored, where, who can see it, and how to take it with you or end it. |
| `terms.html` | — | The terms. |
| `robots.txt` | — | The finder is indexable; anything to do with accounts is not. |
| `sitemap.xml` | — | The three public pages. |

### `src/` — the code

| Path | Lines | What it is |
|---|---:|---|
| `src/data/core.js` | 347 | The interest taxonomy (32 interests, 6 groups), the city registry, the location matcher, and the circle prompt sets. Everything else reads from here. |
| `src/data/city-*.js` | 207–694 | Thirteen hand-curated metros, 309 listings. Each registers itself with `FYC.addCity`. The tests and the link checker read the directory, so a new file is picked up automatically. |
| `src/data/universal.js` | 564 | 27 recipes that build real deep links into national directories for any uncurated city, in the same shape a curated listing has. |
| `src/goals.js` | 88 | The fixed list of goals, each tied to an interest: which few to offer, how well a place suits one, and the line that says so. Shared with the server. Pure. |
| `src/intake.js` | 689 | The form: the five-question start (`QUICK`: city, how long, which newcomer, what you miss, one goal), then ~37 adaptive questions for tuning, a priority function, and an honest progress total. Pure, so it tests in Node. |
| `src/connect.js` | 71 | What turns a place into people you know: same faces, doing something together, a small group. The bonus match.js adds and the lines a listing shows. Pure. |
| `src/wish.js` | 276 | Something specific, typed on Explore: the word limit, what the words mean, how far each listing answers them, and the line that says so. Pure, tested in Node. |
| `src/match.js` | 362 | Scoring on six weighted dimensions, the explanations, and the diversity re-rank. Pure. |
| `src/schedule.js` | 273 | When a place's first step next runs: dates in the city's own time zone, the line Up next and a listing show, the days offered for a buddy, and the calendar file. Pure, tested in Node. |
| `src/data/schedules.js` | 365 | Each curated listing's schedule as data (days, part of the day, and a start time only where the organisation's own page states it, with that page and the day it was checked). Every listing has a line, null included. |
| `src/live.js` | 134 | Results that answer as you change things: the list so far beside the questions, the knobs on Explore laid over the answers without changing them, what moved between two rankings, and the slide of rows into their new places. Pure apart from the slide; tested in Node. |
| `src/map.js` | 271 | A small map with no library: tiles from the source in `src/data/tiles.js`, pins, drag, wheel, pinch and keys. Projection and fitting are pure and tested in Node. |
| `src/data/places.js` | generated | Where a listing's first step happens, for the listings that have one place or one area: the address or area from the organisation's own page, that page, and the point geocoded from it. Listings that happen across a city, move around or are online have none. |
| `src/data/tiles.js` | 41 | Where the map's tiles come from, named once: the URL template, name, attribution and privacy page. The map, the server's policy and (through `npm run stamp`) the page's policy all read it. DEPLOY.md says how to switch to a provider. |
| `src/triage.js` | 124 | A first triage for someone new to a city: the line on why this place first, the first-week list of official pages and who gets which, and whether someone is new enough for either. Pure functions, tested in Node. |
| `src/preferences.js` | 240 | What someone actually does, turned into a weighted profile that nudges the ranking by at most 18%. Storage is injectable. |
| `src/dom.js` | 324 | The helpers every screen needs: `el`, `svg`, `api`, the view turnstile, the visibility-aware interval, the error line, the guarded click, and `flag`, the quiet dot on a section that says in words what is waiting. Written once, because three copies had drifted. |
| `src/app.js` | 2929 | The finder's screens: the five-question start, the personality questions after it and what they add up to, tuning, Explore's wall of places and the one you open, Up next (one hero card, More like this, the saved places as rows), the You section, the theme, the back button, feedback. |
| `src/art.js` | 336 | Every drawing, built as inline SVG at run time: avatars, one pictogram per interest, five spot illustrations, a guide figure. No sprite sheet, nothing fetched. |
| `src/scenes.js` | 345 | The pictures: fifteen scenes for the 32 interests, each with the city's backdrop behind it. Colours come from the stylesheet. |
| `src/social.js` | 1069 | Accounts, discovery, the overlap graph, one-to-one messaging, the profile card, and the People bar (Circles, Chats, Everyone). Inert with no backend. |
| `src/circles.js` | 1550 | Circles: applying, vetting, the group chat, the readiness gate, the hours ledger, meetups and RSVPs. |
| `src/buddies.js` | 1256 | Accountability buddies, drawn onto Up next as a hero card per pact with a line on why you two: the "Who comes with you?" sheet for starting one three ways, the checks asked for while a match waits, answering an ask or an invite link, check-ins, a new day after a miss, who your buddy is, the private question after the day. Inert with no backend. |
| `src/joining.js` | 455 | Becoming a member, one question to a screen; a member's answers as others see them; editing yours; the note about missed meetups. |
| `src/vetting.js` | 440 | The checks before meeting: a live selfie in a server-picked pose, the twenty Big Five questions in four parts, or the ones answered at the start, sent with one tap. Drawn at the top of Up next and inside a circle's plan. |
| `src/personality.js` | 250 | The twenty Mini-IPIP statements, their scores, what they add up to (the answer that drove each trait, how sure), the four letters worked out from them, and how someone would fit a circle's mix. Pure; the server requires it too, so both score the same way. |

### Which file to open

| If you want to change… | Open |
|---|---|
| A listing, or add a city | `src/data/city-*.js` |
| What the form asks, or in what order | `src/intake.js` |
| The personality statements, their scoring, or how a circle's mix is judged | `src/personality.js` |
| How results are ranked | `src/wish.js` | 276 | Something specific, typed on Explore: the word limit, what the words mean, how far each listing answers them, and the line that says so. Pure, tested in Node. |
| `src/match.js` |
| What a newcomer is told, or the first-week links | `src/triage.js` |
| What a result card says | `src/app.js` (`detailPane`, `factLine`) |
| A national directory route | `src/data/universal.js` |
| Anything about how it looks | `assets/styles.css` |
| The circle gate's numbers | `server/app.js` (`READY_RULE`) — the client only draws it |
| A buddy rule: how many at once, how long a link lasts | `server/app.js` (`BUDDY`) |
| What vetting asks: the poses, the twenty questions, how long a selfie lasts, what pauses someone | `server/app.js` (`VET`, `POSES`, `BIG_FIVE`) |
| What joining asks, and what counts as an answer | `server/joining.js` |
| An API route, auth, or a rate limit | `server/app.js` |
| A table or a query | `server/db.js` |

## `server/` — accounts, circles, messages

| Path | Lines | What it is |
|---|---:|---|
| `server/app.js` | 2937 | One HTTP server: routes, sessions, rate limits, security headers, static files. No framework, no dependencies. |
| `server/db.js` | 1746 | The schema and every query, on `node:sqlite`. Prepared statements, `tx()` for atomic writes, the export and the account deletion. |
| `server/mail.js` | 116 | Verification mail. The default transport writes to `server/data/outbox/`; `resend` sends through Resend's HTTP API. |
| `server/preflight.js` | 124 | The production settings: what the server takes from the environment (`serverOptions`), and the check run at startup under `SECURE=1` and by `npm run preflight`. |
| `server/README.md` | — | The API, the safety rules, and how to change the limits. |
| `server/data/` | — | **Not in git.** The database, its backups, the outbox, the pid file and the log. |

## `tests/` — both suites

| Path | Lines | What it is |
|---|---:|---|
| `tests/run-tests.js` | 3646 | ~9,800 assertions: data integrity for curated listings *and* fallback recipes, city lookup, the matcher, the intake, the preference tracker, the service worker run for real in a VM, and a contrast check of every text token against every surface in both palettes. |
| `tests/run-join-tests.js` | 400 | The door and the contact rules: every route on the server tried by someone who has not joined, then each rule at its real limit. |
| `tests/run-server-tests.js` | 3043 | ~800 assertions against a real HTTP server on a throwaway database, including a group pinning defects that were reproduced before they were fixed. |

## `tools/` — the things an operator runs

| Path | Lines | What it is |
|---|---:|---|
| `tools/check-links.js` | 93 | Fetches every URL in the dataset and reports what no longer resolves. `--all` adds the national directories. |
| `tools/backup.js` | 74 | A consistent SQLite snapshot with `VACUUM INTO`, verified before older ones are pruned. Keeps 14. |
| `tools/moderate.js` | 156 | The moderation console: reports, users, suspensions, circles. |
| `tools/server-daemon.js` | 127 | Start, stop, status and log for a detached server. Checks the pid is actually this server before signalling it. |
| `tools/preflight.js` | 22 | Prints the production check for the current environment; exits 1 if anything would leave a deployment broken. |
| `tools/stamp.js` | 80 | Stamps the shell digest into `sw.js`. `--check` is what the test suite runs. |

## `deploy/` — production on one VPS

| Path | What it is |
|---|---|
| `deploy/compose.yaml` | The app and Caddy. `SECURE=1` and `TRUST_PROXY=1` fixed, port 4000 unpublished, read-only filesystem, rotating logs, restarts. |
| `deploy/Caddyfile` | HTTPS for `PUBLIC_URL`, certificates fetched and renewed by Caddy, proxying to the app. |
| `deploy/.env.example` | Every production setting, explained. Copied to `deploy/.env`, which is **not in git**. |
| `deploy/up.sh` | The deploy and every update: checks the settings, backs up, builds, starts, waits for healthy. |
| `deploy/backup.sh` | The nightly cron: a snapshot, then `rclone copy` to an encrypted off-site remote. |
| `deploy/data/` | **Not in git.** The live database and its backups on the server. |

## `mac/` — the native wrapper

| Path | What it is |
|---|---|
| `mac/build.sh` | Builds `mac/dist/community_finder.app`. Needs only the Xcode command line tools. |
| `mac/Sources/main.swift` | A Cocoa app hosting a `WKWebView`, with the menus, the server picker and link handling. Grants the camera to its own pages for the buddy selfie, and keeps LinkedIn's sign-in inside the window. |
| `mac/Sources/StaticServer.swift` | A read-only HTTP server on loopback, so the page gets a real web origin and `localStorage` works. |
| `mac/makeicon.swift` | Draws the app icon at every size `iconutil` wants. |
| `mac/build/`, `mac/dist/` | **Not in git.** Build output. |

## Documentation and configuration

| Path | What it is |
|---|---|
| `README.md` | What this is, what it looks like, and where everything else is. |
| `docs/SYSTEM-DESIGN.md` | Architecture, components, flows, where data lives, decisions, the threat model, scale and limits. |
| `docs/INSTRUCTIONS.md` | Setting it up, running it, using it, and running one for other people. |
| `docs/FILE-STRUCTURE.md` | This file. |
| `docs/PROMPTS.md` | What was asked for in each session, word for word, and what it led to. |
| `docs/images/` | The screenshots the README uses. Not shipped with the app. |
| `DEPLOY.md` | The production runbook: what to sign up for, the server, `deploy/up.sh`, the preflight, environment variables, backups and restore, monitoring, and the checklist before letting anyone in. |
| `package.json` | Fourteen scripts and `engines: node >= 22`. No dependencies, so no lock file. |
| `Dockerfile`, `.dockerignore` | The image: non-root, data on a volume, health check on `/api/health`. `deploy/` stays out of the build context. |
| `.github/workflows/check-links.yml` | Both suites on every push; the link checker weekly, opening one issue when the world moves on. |
| `CLAUDE.md`, `Shortcuts.md` | Project conventions. |
| `.gitignore` | `server/data/`, `deploy/.env`, `deploy/data/`, `mac/build/`, `mac/dist/`, `.claude/`, and the project brief. |

## What is deliberately absent

- **No lock file, no `node_modules/`.** There are no dependencies.
- **No build output in `src/`.** What is in the repository is what runs.
- **No `server/data/` in git.** The database, backups and outbox are an
  install's own.
- **No test framework.** Both suites are plain Node with an `ok()` and an
  `eq()`.
