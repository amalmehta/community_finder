# Community Finder

For the problem of *"I live here and I don't know anyone."* — most of all
the first months after a move. It asks five questions and gives you one good
place to start, and someone to go with —
each place with the one thing you cannot get without ringing round: **the
concrete first step, what it costs, what the commitment is, and what actually
happens when you turn up.**

**[Open it →](https://communityfinder.app/)**

![Up next after the start, for someone under a month in Portland: a drawing of a library across the top, Find one event at your nearest branch, a line saying why, a filled Go with a buddy and a plain Go on my own, and three more places beside it](docs/images/upnext.png)

Where you are, how long you have been there, which kind of newcomer you are
(on your own, here for work or to study, from another country, with a partner
or kids), what you miss doing, and one goal if you have one (a first 5K, a new
language), which you can skip. It is a first triage: those answers pick
**one first step** and say why — something free, one-off and easy to walk into
alone in your first weeks, among people who are new too — and **Go with a
buddy** (or, with no server behind the app, **Save it**). Under it, for your
first months, a short **first week** list of practical basics, each a
government page: forwarding mail, a library card, your state ID, registering
to vote, health cover, and from abroad or with kids the pages those need. And
a newcomer can ask **a local who knows the city**: someone who has lived there
a year or more, offered to welcome people, and done the same checks.
Then, if you like, twenty short personality statements (the Big Five's
Mini-IPIP): what they add up to, how sure each trait is and which answer
drove it, and four Myers–Briggs-style letters worked out from them and
labelled as an approximation. They stay in your browser until you choose to
send them. Seventeen more questions are there when you want sharper suggestions (**Tune
my suggestions**, on You), chosen one at a time: what you have already said
decides what comes next, and once your chosen areas are drilled out it probes
the ones you skipped, at half weight — which is where the surprises come from.

![The third question, Which of these is you?, on the sky over a drawing of Portland: the mountain, the firs and three people running](docs/images/intake.png)

It assumes you are capable. It does not write your messages for you, reassure
you, or tell you it's okay to leave early. It tells you that the bird walk
lends binoculars, that the shelter wants an orientation first, that the league
places solo sign-ups on a team — the specifics that decide whether something is
worth your Saturday.

---

## What is in it

- **Thirteen cities are hand-curated** — the SF Bay Area, New York, Los
  Angeles, Chicago, Seattle, Austin, Boston, Philadelphia, Washington DC, San
  Diego, Denver, Portland and Minneapolis. 309 organisations, every link
  checked weekly by CI. Every city covers every one of the 32 interests, and
  the test suite enforces it.
- **Every other city works too.** A fallback engine builds live, working links
  into national directories — Meetup, VolunteerMatch, parkrun, Feeding America,
  CenterLink, Repair Café, Audubon, RRCA and more — pointed at the city you
  typed and the interests you picked.
- **And, with a server behind it, circles**: three to six people in one city
  who share interests and one group chat. You talk first. Only once the circle
  has genuinely been a conversation does the app let anyone propose meeting —
  and then only if enough people say yes. Every mechanic in it comes from the
  group-dynamics literature, and the numbers are
  [pinned by tests](docs/SYSTEM-DESIGN.md#why-circles-work-the-way-they-do).
  Send your personality answers and the circles open to you are ordered by
  how you would round them out: close to the members on warmth, organisation
  and curiosity, and a mix of talkers and listeners and of temperaments, the
  split work-team research supports. Fit only breaks ties, so shared
  interests still come first, and nobody sees anyone's scores.
  [How it is worked out](docs/SYSTEM-DESIGN.md#personality-at-the-start-and-circles-that-mix-2026-12-20).
- **Members, not strangers.** Places need no account. Seeing or writing to
  people takes about four minutes first: a confirmed email, LinkedIn, a city,
  three answers in your own words and the ground rules. Members see a first
  name, a photo and those answers. Three introductions a week, each replying
  to something the other person wrote; five open conversations at most; and a
  yes to a meetup is a promise.
  [Why, and the exact rules](docs/SYSTEM-DESIGN.md#joining-and-contact-that-carries-weight-2027-01-01).
- **And accountability buddies**: one other person who holds you to the first
  step of a place you saved. You each name a place, a day and how you will get
  there; after the day, each of you says once whether you went. Matched with
  someone in your city who wants something similar, a link sent to a friend,
  or someone you have both spoken with in a circle. No streaks, no scores.
  Everyone is checked before they are paired, friends included: a live selfie
  in a pose the app picks, which your buddy sees beside your LinkedIn photo,
  and twenty Big Five questions, which pick who among the people nearby you
  are matched with. For a match you join the queue first and do them while you
  wait. After the day, each of you is
  asked privately whether anything felt off, and only a moderator sees the
  answer.
  [Why it works that way](docs/SYSTEM-DESIGN.md#accountability-buddies).

![The Who comes with you? sheet over Up next: Someone nearby, A friend, Someone from a circle and A local who knows the city as four rows, and Do the checks](docs/images/sheet.png)

![Up next with a buddy: Growing Gardens, with sol_test, both faces on a drawing of raised beds under the mountain, the day, the plan, and Message sol_test](docs/images/buddy.png)

It opens on **Up next**: one card, your buddy if you have one, else the next
place you saved, else the best place to start. The other sections are
**Explore**, **People** (circles, chats, everyone) and **You**. It is meant to
look like a park poster: one flat drawing of people doing the thing, a big bold
line, one button, and white space. The far background is your own city (Portland
gets its mountain, Chicago its towers), and dark mode is the same place at night.
Four links along the top on a wide screen, a tab bar on a phone
([why](docs/SYSTEM-DESIGN.md#the-look)).

Dark mode is checked on every component:

![Explore in dark mode: the same pictures at night, with a moon](docs/images/results-dark.png)

![Explore in light mode: Portland’s places as a wall of pictures, the best fit the widest, each with its first step](docs/images/results.png)

## How it works

```mermaid
flowchart LR
    A["Five questions<br/>(the rest to tune,<br/>adaptive)"] --> B["A profile:<br/>city, ranked interests,<br/>comfort, budget, when,<br/>where in a move"]
    A --> P["Twenty personality<br/>statements, skippable<br/>(kept in the browser)"]
    P -. "if you send them" .-> Q["Circles ordered<br/>by how you would fit"]
    B --> C{"Is this city<br/>curated?"}
    C -->|yes| D["309 hand-written<br/>listings"]
    C -->|no| E["27 recipes →<br/>real directory links"]
    D --> F["Score on six<br/>weighted dimensions"]
    E --> F
    F --> G["Filter on overlap ·<br/>respect budget ·<br/>diversify"]
    G --> H["A ranked list, each<br/>with its first step"]
    I["What you actually<br/>click"] -. "at most 18%<br/>of the score" .-> F
```

All of that runs in your browser. There is no build step, no dependency and no
network call — the listings are plain `<script>` tags, so `open index.html`
works off the disk. The one exception is the map on Explore, which you have
to ask for: its tiles come from OpenStreetMap, and it says so before it loads
any. A service worker keeps a copy so it opens with no signal.
With a Node server behind it the same app adds accounts, circles, buddies and messages;
without one it falls back to the finder alone.

## Run it

```bash
open index.html
```

Or, to get the offline copy, accounts and circles:

```bash
npm start
```

Node 22+, no dependencies, nothing to install. Then <http://localhost:4000>.
There is a native Mac wrapper too — `npm run mac`.

```bash
npm test
```

Around 12,690 assertions over the data and the engines, then 840 against a real
HTTP server. Both expect `0 failed`.

## Where everything is

| | |
|---|---|
| **[Setting it up, running it, using it](docs/INSTRUCTIONS.md)** | Every command, checked by following it |
| **[System design](docs/SYSTEM-DESIGN.md)** | Architecture, flows, where data lives, decisions, threat model, limits |
| **[What is where](docs/FILE-STRUCTURE.md)** | Every file that matters, one line each |
| **[Deploying](DEPLOY.md)** | Production on one VPS: `deploy/up.sh`, HTTPS by Caddy, email, encrypted backups, and the checklist before letting anyone in |
| **[The API](server/README.md)** | Routes, safety rules, rate limits |
| [Prompt log](docs/PROMPTS.md) | What was asked for in each session, and what it led to |
| [Privacy](privacy.html) · [Terms](terms.html) | What is stored, where, and who can see it |

## Privacy, briefly

Your answers, your saved list and the record of what you click are in your
browser and are never transmitted — with or without an account. The **You** tab
shows exactly what has been inferred and can pause or erase it. With an
account, the same tab will hand you everything the server holds about you as a
file, and delete the account outright. No analytics, anywhere, deliberately.

## Known limits

Thirteen curated metros; everywhere else gets national directories, which is
useful but not the same. Denver is the thinnest city — eleven of its
thirty-two interests have exactly one listing. The data is a point-in-time
snapshot, so the weekly link check catches a dead URL but not a group that
still has a website and stopped meeting. The solo and gentleness ratings are
judgement, not measurement. Messages are plain text in SQLite, readable by
whoever runs the server, and the privacy page says so.

The longer list, including what the circles research does and does not
support, is in **[the system design doc](docs/SYSTEM-DESIGN.md#known-limits)**.
