# System design

How Community Finder is put together, what each piece is for, where the data
lives, what was decided and why, and what it does not do.

- [The shape of it](#the-shape-of-it)
- [Components](#components)
- [The main flows](#the-main-flows)
- [Where data lives](#where-data-lives)
- [Key decisions](#key-decisions)
- [Why circles work the way they do](#why-circles-work-the-way-they-do)
- [Accountability buddies](#accountability-buddies)
- [Security and privacy](#security-and-privacy)
- [Scale](#scale)
- [How it is tested](#how-it-is-tested)
- [Known limits](#known-limits)

---

## The shape of it

One codebase, two builds. The finder runs entirely in the browser and needs
nothing behind it. Everything other people are in — circles, buddies, messages — needs
the server, and the front end finds out which build it is in by asking
`GET /api/me` once on load and falling back to solo mode if that fails.

```mermaid
flowchart TB
    subgraph browser["The browser — all of this works with no server"]
        direction TB
        intake["intake.js<br/><i>20 adaptive questions</i>"]
        match["match.js<br/><i>six weighted dimensions</i>"]
        data["data/core.js + 13 city files<br/>+ universal.js<br/><i>309 listings, 32 interests</i>"]
        prefs["preferences.js<br/><i>what you actually click</i>"]
        app["app.js<br/><i>results, saved list, tabs</i>"]
        art["art.js · dom.js<br/><i>drawings, shared helpers</i>"]
        ls[("localStorage<br/><i>answers, saved list,<br/>click history, theme</i>")]
        sw["sw.js<br/><i>offline copy of the app</i>"]
    end

    subgraph server["The Node server — only for the parts with other people in them"]
        direction TB
        social["social.js<br/><i>accounts, people, messages</i>"]
        circles["circles.js<br/><i>vetting, chat, quorum, meetups</i>"]
        buddies["buddies.js<br/><i>one person, one first step</i>"]
        api["server/app.js<br/><i>HTTP, auth, rate limits, CSP</i>"]
        db["server/db.js<br/><i>schema and queries</i>"]
        sqlite[("SQLite<br/><i>node:sqlite, one file</i>")]
        mail["server/mail.js<br/><i>verification links</i>"]
    end

    intake --> match
    data --> match
    prefs -. "caps out at 18% of the score" .-> match
    match --> app
    app <--> ls
    prefs <--> ls
    art --- app
    sw -. "caches the shell" .-> app

    app -. "offers circles beside<br/>the places to go alone" .-> circles
    social --> api
    circles --> api
    app -. "a saved card asks<br/>for its buddy slot" .-> buddies
    buddies --> api
    api --> db --> sqlite
    api --> mail

    classDef store fill:#f2f1ee,stroke:#d4d1cb,color:#1a1a18
    class ls,sqlite store
```

The dotted lines are the only couplings worth naming: the learned profile can
only nudge the ranking, never drive it; the worker sits in front of the shell
and nothing else; and the finder's results offer circles without depending on
them existing.

## Components

### The browser half

| File | Its job |
|---|---|
| `src/data/core.js` | The interest taxonomy — 32 interests in 6 groups — the city registry, and the location matcher. Everything else reads from here. |
| `src/data/city-*.js` | Thirteen hand-curated metros, 309 organisations. Each registers itself with `FYC.addCity`, so adding a city means adding a file (and a line in `index.html` and `sw.js`). |
| `src/data/universal.js` | 27 recipes that build real, working deep links into national directories for any city nobody has curated. They produce the same shape a curated listing has, so everything downstream treats them identically. |
| `src/intake.js` | The adaptive form. Pure functions: a state object in, the next question out. No DOM, so it is tested in Node. |
| `src/match.js` | The scoring engine. A profile in, ranked and explained results out. Also pure. |
| `src/wish.js` | Something specific, typed on Explore: read against what each listing says, with no model and nothing sent. Pure. |
| `src/preferences.js` | What someone actually does — expands, opens, shares, saves, ticks off — turned into a weighted profile. Storage is injectable, so it tests without a browser. |
| `src/dom.js` | The helpers every screen needs: `el`, `api`, the view turnstile, the visibility-aware interval, the error line. One copy, because three copies had already drifted. |
| `src/app.js` | The finder's own screens: the form, the wall of places and the one you open, the saved list, the You tab, the theme, the back button. |
| `src/art.js` | Every drawing in the app, built as inline SVG at run time. Avatars, one pictogram per interest, five spot illustrations, a guide figure. |
| `src/scenes.js` | The pictures: fifteen scenes for the 32 interests, with the city's own backdrop, coloured from CSS tokens so night is the same drawing. Decorative; the app runs without it. |
| `src/social.js` | Accounts, discovery, one-to-one messaging. Inert with no backend. |
| `src/circles.js` | Circles: applying, the group chat, the readiness gate, meetups and RSVPs. |
| `src/buddies.js` | Accountability buddies, drawn onto Up next as one hero card per pact: the "Who comes with you?" sheet for starting one, answering one, the invite link, check-ins, who your buddy is, the private question after the day. Draws nothing without a backend. |
| `src/joining.js` | Becoming a member: one question to a screen, each kept as it is answered. Also what a member wrote as others see it, editing it, and the note about missed meetups. |
| `server/joining.js` | The questions, the ground rules, and what counts as an answer. |
| `src/vetting.js` | The checks before meeting: a live selfie in a pose the server picks and the twenty Big Five questions. Drawn at the top of Up next by buddies.js and inside a circle's plan by circles.js. |
| `sw.js` | The service worker. Caches the shell so the app opens with no signal. |

### The server half

| File | Its job |
|---|---|
| `server/app.js` | One HTTP server: routing, sessions, rate limits, the security headers, and the static files. No framework, no dependencies. |
| `server/db.js` | The schema and every query. `node:sqlite`, prepared statements, `tx()` for the writes that must be atomic. |
| `server/mail.js` | Verification mail. The default transport writes to `server/data/outbox/` so the whole flow works with no provider and no key; `resend` sends through Resend's HTTP API with the built-in `fetch`. |
| `server/preflight.js` | The production settings, checked in one pure function. The server runs it at startup when `SECURE=1` and refuses to start on an error; `npm run preflight` prints it on demand. |
| `tools/` | The things an operator runs: the link checker, backups, the moderation console, the daemon wrapper, the preflight, and the service-worker stamp. |
| `deploy/` | Production on one VPS: `compose.yaml` (the app plus Caddy for HTTPS), the `Caddyfile`, `.env.example`, `up.sh` (check, back up, build, start, wait for healthy) and `backup.sh` (nightly snapshot, copied off the machine encrypted). [DEPLOY.md](../DEPLOY.md) is the runbook. |

## The main flows

### Finding somewhere to go

```mermaid
sequenceDiagram
    participant P as Person
    participant I as intake.js
    participant M as match.js
    participant D as the data
    participant L as localStorage

    P->>I: types a city
    I->>I: nextQuestion(state) — priority over ~37 questions
    loop until done(state)
        I->>P: one question
        P->>I: an answer, or Skip
        I->>I: applyEffects — interests, dims, prefer
        I->>L: save the session
    end
    I->>M: toProfile(state)
    M->>D: findCity(location)
    alt a curated city
        D-->>M: its listings
    else anywhere else
        D-->>M: buildUniversal(city, interests)
    end
    M->>M: score · filter on overlap · relax budget · diversify
    M-->>P: a ranked list, each with its first step
    P->>L: saves one, and preferences.js records it
```

Two things in there are easy to miss. The matcher **filters** on interest
overlap before it ranks — a listing matching none of your interests is not a
match, and the app says outright which interests the city has nothing
hand-picked for, rather than padding the list. And budget is a stated
constraint, so it filters, but it relaxes if that would leave you with almost
nothing.

### A circle, from application to meetup

```mermaid
stateDiagram-v2
    [*] --> Applied: write an answer to the circle's question
    Applied --> Member: the host approves, or two members second it
    Applied --> [*]: declined
    Member --> Talking: the conversation starts
    Talking --> Talking: questions escalate as the circle earns them
    Talking --> Ready: all five conditions met
    Ready --> Proposed: somebody proposes a thing, a place and a time
    Proposed --> On: a quorum says yes, and not before
    Proposed --> [*]: called off
    On --> Met: it happens, and the hours go in the ledger
    Met --> Ready: a repeating meetup rolls on to its next date
    Ready --> Drifting: a fortnight unmet is a nudge, a month is named
    Drifting --> Proposed: a date in the diary stops the clock
```

The five conditions of the gate, enforced on the server (409, not a nudge):
three people, twenty messages, from three different people, across two separate
days, with nobody accounting for more than half of it.

### A buddy, from asking to going

```mermaid
stateDiagram-v2
    [*] --> Waiting: match me in my city
    [*] --> Invited: make a link for a friend
    [*] --> Asked: ask someone from a circle
    Waiting --> Active: someone in the same city wants a place with an interest in common
    Invited --> Active: the friend opens the link and picks their place, day and plan
    Asked --> Active: they say yes, with their own place, day and plan
    Asked --> Declined: not this time
    Waiting --> Lapsed: nobody by a day past your date
    Invited --> Lapsed: a week, unused
    Asked --> Lapsed: a week, unanswered
    Active --> Active: went (any time) or did not (after the day), said once; a miss gets a new day
    Active --> Ended: either of you steps back, or one blocks the other
```

Each side of an active pact is its own row: the place, the day, the plan, and
after the day one outcome and an optional line. Both people see both sides.

## Where data lives

| What | Where | Who can read it |
|---|---|---|
| Your answers to the start, your saved list, what you have clicked, your theme | `localStorage`, this browser | You. It is never transmitted, with or without an account. |
| Your twenty personality answers, or that you skipped them | `localStorage` (`fyc.personality.v1`), this browser | You. Sent only when you press **Send my answers**. |
| A copy of the app's own files | The service-worker cache, this browser | Nobody; it holds the app and nothing you typed. |
| Account, profile, interests and their visibility | `users`, `user_interests` | You, and — for the interests you marked visible — people discovery shows you to. |
| Connections and messages | `connections`, `messages` | The two people, and whoever runs the server. Plain text, not end-to-end encrypted. |
| Circles, applications, chat, vouches, meetups, RSVPs, attendance | `circles` and friends | The circle's members. An RSVP's if-then plan is shown to its author only. |
| Buddy pacts: who with, how found, the place's id and name, the day, the plan, went or not, a line | `buddies`, `buddy_sides` | The two people in the pact. Only what you send when you start or answer one leaves the browser — never the rest of your Saved list. An invite link's token is stored as a SHA-256 hash. Ended, lapsed and declined pacts are deleted after a year. |
| What you wrote when joining | `joining` | Members. |
| Meetups you missed | `no_shows` | You, for 90 days. |
| A linked LinkedIn account: the name on it, its profile photo, a hash of LinkedIn's id for it | `linkedin_links` | You; members, the first name and photo. The photo is encrypted at rest. Kept until you unlink it or delete the account. |
| Your selfie and the pose it was asked for | `selfies` | You; your buddy, once paired; members, if your LinkedIn has no photo (then kept up to 180 days). Encrypted at rest (AES-256-GCM). Deleted when the last pact it was shown in ends, or when it is over 30 days old and nothing live needs it. |
| Your twenty Big Five answers and the five scores from them, once you send them | `big_five` | You. Used to choose who a match goes to and to order circles by fit; shown to nobody, your buddy and hosts included. A host or member sees one line on how an applicant would fit, only for a circle with three or more answered members. Deleted with **Remove my answers from the server**. |
| Whether you answered the private question after a buddy's day | `buddy_checks` | You. A yes is a report (below), with your note. |
| Blocks and reports | `blocks`, `reports` | You, and whoever reads the reports. |
| Rate-limit counters | `actions` | Nobody; pruned after seven days. |
| An email address you asked to verify, and the one email with its link | Resend, the mail service, for as long as it keeps delivery logs | Resend, to deliver it. Only with `MAIL_TRANSPORT=resend`; the privacy page names it. |
| A report that a listing is wrong: the listing and what was typed | Nowhere on the server; an email through Resend | The operator, at `REPORT_TO`. It does not say who sent it. |
| A reset link, and, if asked for, how many things are waiting (never who or what) | An email through Resend | Resend, to deliver it, and whoever reads that inbox |
| Feedback: the stars and the words | Nowhere on the server; an email through Resend | The operator, at `REPORT_TO`. It does not say who sent it. |
| Word that a person was reported: how many reports are waiting, and nothing else | An email through Resend | The operator, at `REPORT_TO` |
| Snapshots of the whole database | `deploy/data/backups/` (the last 14), and an off-site bucket through an rclone crypt remote (30 days, by the bucket's lifecycle rule) | Whoever runs the server. Encrypted before it leaves the machine; the photo key is never stored with them. |

One SQLite file, WAL mode, foreign keys on. `tools/backup.js` takes a
consistent snapshot with `VACUUM INTO` while the server is running.

## Key decisions

**Zero build, zero dependencies.** Plain `<script>` tags and a global `FYC`
object; Node 22's built-in `node:sqlite` on the server. The cost is no module
system and no types. The gain is that `open index.html` works, the whole thing
is auditable in an afternoon, and there is no supply chain. For something
people are asked to trust with "I don't know anyone here", that trade is worth
making.

**Curated data, not an API.** 309 listings written by hand, each with a first
step, a cost, a commitment and what actually happens when you turn up. No API
gives you that, which is the entire product. The cost is decay, which is why
`tools/check-links.js` runs weekly in CI and opens an issue.

**The finder needs no account.** An account is asked for at the point you
reach for the parts other people are in, and never at the door. Your city and
interests come from the answers you already gave.

**Deterministic rules, no model.** Every score, every explanation and every
gate is arithmetic you can read. Reproducible, free to run, and explainable on
the card — "Matches Hiking + Birding" is true because the code says so.

**Pure functions where it matters.** `intake.js`, `match.js` and
`preferences.js` have no DOM and no I/O, which is why Back can replay a session
from scratch rather than keeping undo state, and why 9,000 assertions run in
Node in under a second.

**Network-first in the worker, not cache-first.** A deploy that hands people
new HTML driving old JavaScript was a real bug here once. The live copy wins
whenever there is one, with a 2.5-second stopwatch so a bad connection is not
worse than no worker — and a page that *does* come from the cache has its
scripts served from the cache too, so a load is always one build.

**Production is one VPS, Docker Compose and Caddy (2026-12-15).** Not a
platform (Fly.io, Render) and not Kubernetes: one process and one SQLite file
need one disk, and a $5 VPS with Caddy's automatic certificates is the fewest
moving parts that does TLS, restarts and log rotation. The trade is that OS
updates, the firewall and backups are the operator's, which is why
`deploy/up.sh` and `deploy/backup.sh` exist and DEPLOY.md is a runbook rather
than a list of options. `SECURE=1` and `TRUST_PROXY=1` are fixed in the
compose file because the layout decides them, and port 4000 is never
published, so the forwarded header `TRUST_PROXY` believes can only come from
Caddy.

**Production settings fail loudly, before the first request.** Each one has a
safe default for a laptop and a wrong one for the internet, and none of the
wrong ones announce themselves: the page loads, and the first sign is an email
that never arrives or a link to `http://`. So `server/preflight.js` checks
them together and a `SECURE=1` server will not start with any wrong. A server
that refuses to start is noticed in a minute; a half-working one, in a week.

**Email through Resend, over `fetch`.** Zero dependencies ruled out an SMTP
library, and SMTP by hand is a protocol to get wrong. Resend is one HTTPS
POST, free at this volume, and sits behind the same two-method interface as
the folder transport, so changing provider is one function. Runners-up:
Postmark (better reputation for transactional mail, smaller free tier) and SES
(cheapest at scale, needs request signing).

**Rate limits in the database, not in memory.** One row per limited action in
`actions`, pruned weekly. It survives a restart, and it gives a moderator
something to look at.

## Why circles work the way they do

Every mechanic in circles came out of the group-dynamics literature, and the
numbers are pinned by tests so they cannot drift away from what they cite.

| Mechanic | Where it comes from |
|---|---|
| The chat has a ceiling: nudged at 14 days, named as drifting at 28 | Ramirez & Zhang (2007) — partners who move online-to-offline late do *worse* than partners who never meet |
| Nobody may account for more than half the chat, and most of the circle has to be in it | Woolley, Chabris, Pentland, Hashmi & Malone (2010) — collective intelligence tracks the equality of conversational turn-taking |
| An hours ledger against 50 / 90 / 200, counting only confirmed time together | Hall (2018) — leisure hours, not messages, are what friendship costs |
| Meetups repeat by default | Adams — proximity, *repeated* unplanned interaction, somewhere safe to confide |
| Three escalating question sets, each unlocked by answering the one below | Aron et al. (1997) — the escalation is the mechanism, not the questions |
| A set only opens if two or more people *replied* | Reis & Shaver — disclosure builds closeness only when somebody responds |
| Everyone but the person concerned is told when an answer gets no reply | the same model: the disclosure happened, the response did not |
| Pairwise shared interests, and one-to-one threads inside a circle | Ren, Kraut & Kiesler (2007) — a group thread builds attachment to the *group*, not to its people |
| An if-then plan required on every yes | Gollwitzer & Sheeran (2006), 94 studies — when, where and how is most of the gap between meaning to go and going |
| Questions handed by name to members who have gone quiet | Preece, Nonnecke & Andrews (2004) — people who never post mostly have not been asked anything |
| A circle says what it is for in its members' own lines | Campbell (1958) on entitativity; Lickel et al. (2000); Postmes et al. (2005) on identity induced rather than handed down |
| Three to six people, five by default (the ceiling was eight until 2026-12-29; six is a product choice, for intimacy, not a finding) | Fay, Garrod & Carletta (2000) — five holds a dialogue, ten becomes serial monologue |

**None of this reasoning appears in the interface.** The rule is state and
instruction, never justification: a circle says "4 of 5" and "all five before
anyone can propose a meetup", and says nothing about collective intelligence.

## What makes a connection

Added 2026-12-28. Circles were built on the group-dynamics literature; the
finder's ranking was not, so a large one-off talk and a small weekly class
scored alike for someone who wanted friends. `src/connect.js` reads three
things off fields every listing already has.

| What changed | Where it comes from | How strong it is |
|---|---|---|
| Weekly and term-long places lean up (half the bonus). Listings say to keep to one session; *Go again* says same day and time | Hall (2018), [10.1177/0265407518761225](https://doi.org/10.1177/0265407518761225): hours together, and leisure hours especially, went with closer friendship among 355 adults who had just moved and 112 first-year students | Observational, self-reported hours |
| Shifts and classes lean up (0.3), small groups (0.2) | Yu, Zhou & Cai (2026), [10.3389/fpsyg.2026.1843858](https://doi.org/10.3389/fpsyg.2026.1843858): stable cohorts, repeated co-presence, shared goals and buddies as the parts of a group activity that may reduce loneliness | A narrative review of exercise groups; its authors call the causal evidence uneven |
| Going to a group is the product at all | Lasgaard et al. (2025), [10.1037/amp0001578](https://doi.org/10.1037/amp0001578), 280 studies: loneliness interventions help, SMD −0.50 across 122 randomised trials | Certainty graded low or very low. Psychological interventions did best, and this app is not one |
| A circle's unanswered member: "Ask about it before you give your own answer" | West et al. (2025), [10.1038/s44271-025-00342-2](https://doi.org/10.1038/s44271-025-00342-2), N = 646: follow-up questions and validation went with connection between strangers. Brooks & Yeomans (2025), [10.1037/xge0001693](https://doi.org/10.1037/xge0001693): people who ask, then answer it themselves, come across as insincere | Correlational, and less consistent in small talk than in deeper talk |

**The bound.** At most 0.06 of a score (`CONNECT_MAX`), under the newcomer
bonus, and only for someone who said friends, said they know nobody, or is in
their first months. Only a place that covers their first interest gets it:
the first version did not check, and moved the top pick off that interest in
85 of 2,496 profiles tried. Now it is none, and the suite checks. Anyone who asked for one-offs gets no push towards a
commitment. National directories get nothing: a search result says nothing
about who is in the room.

**What this does not show.** The weights (0.5, 0.3, 0.2) and the 0.06 are
judgement; no paper gives them. `size` and `commitment` describe the
organisation, not the session you walk into. Whether the change leads to more
friendships is unmeasured, and with no analytics it stays that way. Lasgaard,
Brooks, Yu and Hall were read as abstracts, West in full text.

## Shared goals

Added 2026-12-28, for "this should help folks focusing on similar goals".
People were matched on interests and a city; two people can both pick running
and want nothing alike. A goal is one of 23 in `src/goals.js`, each tied to an
interest.

- *One tap in the start.* **Working towards something?** is the fifth
  question: six choices at most, from the tiles just picked, and **Skip**. A
  fixed list, not free text: it matches exactly and needs no moderating.
  Nothing on it is about health, faith or identity.
- *Places.* The goal's interest leads the profile, and `match.js` adds at most
  0.05 (`GOAL_MAX`) for a place on that subject, most for a class or something
  that comes round again. The best of those is then put first: on score alone,
  an easier place on something else they picked led in 20 of 299 cases.
- *Circles.* A circle may name a goal. The list is put in goal order in the
  browser, so nobody's goal is sent to look at circles.
- *Buddies.* Among people who already fit on city and interest, the same goal
  comes first, then the Big Five, then the longest wait. A different goal is no
  bar: a small install has too few people to refuse any. The goal is sent only
  with a match, behind a ticked line that can be unticked, and is shown to the
  other person only when it is theirs too.

**Limits.** A list this short misses goals. "The same goal" says nothing about
pace or level: a first 5K can be next month or next year. That a shared goal
makes a better pair is a reasonable bet here, not something measured.

## Accountability buddies

Added 2026-12-13, for "Community Finder should help create accountability
buddies". A saved place is an intention, and most intentions stay saved. A
buddy is one other person who holds you to one first step.

**The one idea.** The buddy is held to a *place and a day*, not a habit. You
each pick a place from your own Saved list, a day, and an if-then plan; when
you have been, or once the day has gone, each of you says once whether you
went, and the other sees it. The
obvious version — a partner app with daily check-ins and a streak — was turned
down: the brief rules out streaks and guilt, and a first step has a natural end
where a habit does not. When you have both been, the card says so and stops
asking.

| Mechanic | Where it comes from |
|---|---|
| Your progress is reported to one other person, not kept to yourself | Harkin et al. (2016), 138 experiments — monitoring progress promotes reaching a goal, more so when it is reported to someone |
| Someone to go with, or alongside | Wing & Jeffery (1999) — 95% of people recruited with friends finished the programme, against 76% recruited alone |
| Every side carries an if-then plan of 12+ characters | Gollwitzer & Sheeran (2006), the same `INTENTION` rule a meetup yes follows |
| Your buddy sees your plan | The opposite of an RSVP's plan, which only its author sees: a promise nobody else can see is not one |

**Three ways to find one, three levels of trust.**

| Way | Who | What it asks of each side |
|---|---|---|
| Match | Someone waiting in the same city (the place's city, lowercased) whose place shares an interest with yours. Oldest waiter first. Not the same place: two people wanting one particular farm in one week is rare in a new install, two wanting to get growing is not. | Both verified email. |
| Invite | Whoever opens a link you send. | The sender verified; the friend needs only an account, because the sender knows them. |
| Circle | Someone you have *both* spoken with in a circle you share — the circle side thread's gate. | Both verified; they can say no. |

Pairing opens an ordinary accepted conversation in the inbox (or reuses one),
under the same blocks, reports and caps as every other. A declined
introduction or a block between two people means they are never paired, and a
block ends any pact between them.

**Limits** (`BUDDY` in `server/app.js`): three on the go at once (a pact
where both went no longer counts), five started a day, a day no more than 90
days out, an invite link good for a week and once, a circle ask answered
within a week, a match request good until a day past its own date. After a
no, the same two people are not paired again for 30 days, either way round. A
circle ask also counts against the day's new conversations. A check-in is said
once; a miss is followed by a new day, never rewritten.

**The invite token** is 24 random bytes, shown once to its maker, stored only
as a SHA-256 hash, and carried in the link's `#fragment`, which browsers never
send to a server — so it is in no access log and no `Referer`. The client
moves it to `sessionStorage` and takes it off the address bar the moment it
reads it, so it survives the detour through making an account and nothing
else. A lost link is remade, which kills the old one.

**Calm.** No streaks, scores or counts of days. What needs you — a buddy ask,
or your own day gone with no answer — is a small dot on Saved and a quiet
"Your turn" on the card, never a number and never because your buddy did
something. Stepping back takes two taps and tells your buddy only that you
stepped back.

**What would prove it wrong.** The weakest assumption is supply: matching
needs two people in one city wanting the same kind of thing in the same
fortnight, which a small install will rarely have. That is why the lapse says
so plainly and points at a friend, and why invite and circle exist. The check:
of pacts that go active, what share end with both sides "went", against how
many saved places are ticked "Go" with no buddy. Nothing records that yet.

**Scale.** Matching reads up to 200 waiting rows for a city and filters on
interests in JavaScript. Fine to thousands of users per city; past that, the
interests want a child table with an index and the match becomes one query.

### Vetting a buddy (2026-12-14)

Since 2027-01-01 LinkedIn is linked on joining, and the selfie and the
personality questions (no longer optional) are also asked before a circle
meetup. See [Joining](#joining-and-contact-that-carries-weight-2027-01-01).

Added for "there should also be more verification, like a current selfie and a
social account (like LinkedIn), so that it is safe", then "find three more ways
to make it more vetted, and include personality questions". A buddy is someone
you are about to meet, so before anyone is paired each person shows the other
that they are a real person. Asked of everyone, friends answering a link
included. Since one outing (Dec 15) a match asks at a different moment: you
join the queue first, and the checks are asked for while you wait. Nobody is
paired with you, or sees you, until both are done, and finishing them pairs
you on the spot if someone fits. An invite or a circle ask still needs them
first, because the other person sees you straight away.

| Check | What it is | Where it comes from |
|---|---|---|
| LinkedIn | Linked through LinkedIn's own sign-in (OpenID Connect, scope `openid profile`). The buddy sees the name and photo LinkedIn has. | The user's choice of social account. LinkedIn itself says this product does not verify identity and must not be presented as if it did, so the app says what it shows: that a real account carries this name. |
| A live selfie in a pose | The camera opens in the page; the server picks one of ten poses ("hold up three fingers beside your face"), good for one photo in ten minutes. No upload, no paste. The buddy sees the photo, the pose asked for, and the LinkedIn photo beside it. | Bumble's 2016 photo verification (a random pose to copy). A photo taken earlier, or someone else's, cannot be doing what was just asked. |
| The Big Five, for a match (optional) | The Mini-IPIP's twenty items (Donnellan et al. 2006), answered 1 to 5, scored into five trait means. Among people who already fit on city and interest, a match goes to whoever's five scores are nearest to yours; a tie, or someone who has not answered, goes to whoever has waited longest. Optional since one outing: it sharpens a match and never gates one. | The user asked for personality questions used to match. The items are public domain (ipip.ori.org). Similarity predicts friendship only weakly (Selfhout et al. 2010), so it ranks candidates and never excludes anyone. |
| A private question after the day | Once both days have gone (or both of you have said how it went), for a month: did anything about them feel off? Only moderators see the answer, as a `buddy-concern` report with your note. Two different people saying so pauses buddies on that account until a moderator resolves the reports. | Couchsurfing's private feedback channel to its safety team, never shown to the other member. |

Two more were offered and not chosen: a seven-day wait on new accounts before
meeting a stranger, and short "showed up" references. Both are easy to add
later in the same place.

**The LinkedIn round trip.** LinkedIn documents PKCE only for native apps, so
this is the confidential-client flow: the code comes back to the server and is
exchanged there with the client secret; the browser never sees a token. The
session cookie is `SameSite=Strict`, which means it is *not* sent on LinkedIn's
redirect back. A second cookie, `li_flow` (`HttpOnly; SameSite=Lax`, scoped to
`/api/vetting/linkedin`, ten minutes), carries a random value whose hash is
stored beside the state's hash. The callback needs both. Without that binding,
someone could start a link on their own account, send the LinkedIn page to
somebody else, and have *that* person's LinkedIn attached to their account. A
state is spent on first use, right or wrong. Only a hash of LinkedIn's `sub` is
kept, unique, so one LinkedIn account vets one person here. The photo is
fetched once, only over https from `*.licdn.com`, with redirects refused and a
512 KB cap. In the Mac app, LinkedIn's pages open inside the window, because
only that window has the session and the cookie.

**Photos at rest.** Selfies and LinkedIn photos are encrypted with AES-256-GCM
before they reach SQLite. The key is `DATA_KEY` if set, otherwise
`server/data/data.key`, made on first run with mode 600. A copied database or
a backup alone does not hand over anybody's face, provided the key is backed
up somewhere else; losing the key loses the photos, which for a selfie that
lives a few weeks is the acceptable failure.

**How long a selfie lives.** It is good for 30 days to start a pact. It is kept
while a buddy is looking at it, which is while a pact with someone in it is
still on and not both gone; then it is deleted. One taken while paired counts
as seen at once. Nothing is kept past 180 days, even under a pact nobody ends.
A buddy sees photos only while the pact is on: once both have gone, the card
stays but the photos and the LinkedIn name do not.

**A LinkedIn account vets one person at a time.** Unlinked, or with the
account deleted, its hash is held for 30 days before another account here can
link it, or for a year if the person was paused at the time. Without that, a
paused person could unlink, sign up again and link the same LinkedIn.

**No face-matching model.** The spec asks for the best model for the job, and
the best here is none. A face-comparison model (an open one such as ArcFace, or
a hosted one) would compare the selfie to the LinkedIn photo automatically, but
it means processing biometric data, which some places regulate (Illinois'
BIPA), it gives a false sense of certainty on exactly the cases that matter (a
LinkedIn photo from ten years ago), and its failures land unevenly across skin
tones. The person about to meet them looks at the two photos and the pose
instead, and can step back without a reason.

**What would prove it wrong.** The weakest assumption is that people have, and
will link, a LinkedIn account. Plenty of people the app is for (students,
retired people, anyone outside office work) do not. If the share of people who
open the checks and never finish them is high, the LinkedIn step is what to
look at first. Nothing records that yet.

## Joining, and contact that carries weight (2027-01-01)

Added for "it should not feel like a reddit or x where anonymous accounts meet
by chance", with "enough vetting so its not random, but not so much they dont
want to sign up". An account used to be a username and a password, and with it
you could see and write to everyone.

| Stage | What it takes | What it opens |
|---|---|---|
| Look around | Nothing | Places and events |
| Join, about 4 minutes | A confirmed email, LinkedIn, a city, three answers, the ground rules | Seeing members, writing to them, applying to circles |
| Before meeting, about 4 more | A live selfie, the twenty personality statements | Buddies and circle meetups |

Rules decide, not a person: nobody approves anyone by hand. An answer that is
too short, repeats itself or is copied from another member is sent back with
the reason. The effort is asked for where it is about to be worth something,
which is why the selfie waits until there is somebody to meet.

**The door is closed by default.** One check in the dispatcher refuses every
API route that is not on a short open list, so a route added later is closed
until someone opens it. `tests/run-join-tests.js` walks the server's own list
of routes to prove it. Membership is worked out each time, never stored.

**Four rules for contact.** They all do one thing: make each contact cost a
little, so that receiving one means something.

1. Three introductions a week, 80 characters or more, each replying to
   something the other person wrote. The introduction opens the conversation.
2. Five conversations open at once, counting introductions you are waiting on.
   Closing one tells the other person kindly.
3. An introduction is answered within seven days or closes by itself, with a
   note that it is not about them.
4. A yes to a meetup is a promise. It can be taken back until the day before.
   Two missed in 90 days rest new meetups and buddies for 30. Private to that
   person, with the reason and an "I was there" button.

No public scores, badges, follower counts or likes. Rule 4 rests on honesty:
"I was there" always settles a miss, because the alternative is a stranger's
word deciding against yours.

**What it costs.** People with no LinkedIn account cannot join, and until the
server has LinkedIn's secret nobody can. That was the user's choice.

## A first triage for someone new to a city (2026-12-15)

The ask: *"this should be like a first triage for folks moving to a city for
the first time. a way to help folks."* Four choices were put back and
answered: people first with practical setup kept light; for every kind of
newcomer (moved for work and alone, students and graduates, from another
country, couples and families); size someone up with a few questions, then
one step with the reason; and a local welcomer.

- *Two questions in the start.* After the city: **How long have you been
  there?** (not moved yet, under a month, a few months, over six months), then
  **Which of these is you?** (I do not know anyone there yet, moved for work,
  here to study, from another country, with a partner or kids; any or none).
  The tiles became **What do you miss doing, or want to start?** — the "what
  you miss" of the brief. *When are you free* moved to tuning. The start is
  four screens, not three: a deliberate trade against "flows take too many
  steps", since both new ones are a single tap (the first) or optional (the
  second), and they are what decides the step. The old "how new are you"
  belonging question is skipped for anyone who answered the first.
- *What they change, and what they do not.* Each answer keeps its own value
  on the profile (`profile.newcomer`). A first month or not moved yet leans to
  one-off; a few months, to weekly; for work, evenings and weekends; to study,
  cheap. From abroad adds language exchanges and with kids adds parents, at
  the weight of one picked interest. Nothing else is added to the interests:
  a version that added *New in town* and *Low-key hangs* at strength put them
  above what the person had picked, which is the opposite of people-first
  done well. Instead `match.js` adds a bounded bonus (`newcomerFit`, at most
  0.08 of a score) for places made for newcomers or for meeting people, and
  for places easy to walk into alone. It tips close calls; it never outranks
  what someone said they miss.
- *One step, and why.* Up next's card gains one line when the person is new
  or knows nobody: where they are in the move, then only what is true of the
  place (free, a one-off, easy to walk into alone), then one clause on who it
  suits when the place answers their situation (language exchanges from
  abroad, kids welcome with a family, made for meeting people when alone).
  `triage.js` writes it; a settled person who knows people gets no line. It
  goes once a step on the place is ticked.
- *Setup light.* **Your first week**, at the foot of Up next, for the first
  six months and only in the thirteen hand-picked cities, all in the US: five
  basics (forward your mail, a library card, a state ID or driver's license,
  register to vote, health cover) plus the settling-in guide and a Social
  Security number from abroad, and the school finder with kids. National,
  government pages only, each opened and read on Dec 15 (several refuse
  scripted requests, so a 403 from `curl` is not a dead link). Nothing curated
  per city: that would rot, and the brief said light. Ticks and **Hide** are
  in `localStorage`, with no count.
- *A local welcomer.* A fourth way in **Who comes with you?**, **A local who
  knows the city**, and the way it opens on for a newcomer when one is free.
  Locals offer on You. It is the circle ask's shape (`asked`, theirs to
  answer, the same `/accept`) with the server choosing who, so there is no
  list of welcomers to browse and the newcomer learns the name only on a
  yes. Two at a time per welcomer, so the generous few are not swamped.
  Whether one is free is a yes or a no, like `nearby`. Cities are typed
  freely on a profile, so both sides are read against the curated cities
  (a welcomer in Oakland welcomes to the Bay Area). Moving city ends the
  offer, since the year was about the old one; checks that lapse leave it on
  but stop the asks, and the card says so.
- *What it rests on.* "A year or more" is self-declared and the card says so.
  What can be checked is: the same LinkedIn and selfie as anyone a stranger
  meets, on both sides, the private question after the day, blocks, pauses,
  and the 30-day gap after a no. Both are meeting a stranger; the first time
  is somewhere public, as the sheet says.

Tests: client `a first triage: newcomers, one step, the first week, a local`
(the questions and profile, the bonus and its ceiling, the why line against
the place's facts, the list's links and who gets them, the sheet's fourth
way); server `a local welcomer: offered on You, asked from the sheet`
(opting in and its refusals, yes-or-no availability, asking, anonymity
until a yes, the cap of two, a no freeing the slot and not re-pairing, and
stopping).

#### Manual review: a first triage

- [ ] Cleared storage, Portland, *Under a month*, *I do not know anyone* and
      *From another country*: is the first place a good first week, and does
      the why line say true things about it?
- [ ] *Over six months* and nothing ticked: no why line, no first-week list.
- [ ] A city outside the thirteen: no first-week list.
- [ ] Each first-week link opens the right official page.
- [ ] As a newcomer with a welcomer free: the sheet opens on *A local who
      knows the city*; with none free, it says so and hides the form.
- [ ] As the welcomer: the ask card, then yes; the newcomer's card names
      them only after it. *Stop offering* and offering again on You.

## Real dates, the build, and a welcomer's terms (2026-12-19)

From a list of five additions and three improvements, four were picked: a3
(real dates instead of "Wednesday mornings"), i1 (show which build the Mac app
is), i2 (welcomers say what they are up for) and i3 (fill Denver's thinnest
interests).

### When a place next runs

Every listing said when it runs in words, and a buddy pact asks for a day, so
the day people agreed on had nothing to do with the day the place is on.
`src/data/schedules.js` now says the same thing as data, one line per listing,
and `src/schedule.js` turns it into dates in the city's own time zone (a
Saturday in Chicago is the Chicago Saturday, wherever the phone is).

The rule is that a wrong date is worse than none, so how sure a schedule is
decides how much it says:

| Precision | When | Shown |
|---|---|---|
| time | days and a start time from the organisation's page | "Tue 22 Dec, 7pm · in 3 days" on Up next and the listing; a timed calendar event |
| day | the days it runs, every week, nothing loose | "Sat 19 Dec, morning · today"; an all-day event that says to check the time |
| loose | "most weekends", "in season", every day, or a page that hedges | the words only; the days are still offered when picking one for a buddy, unless that would be every day |
| none | the words name no day | the words only |

How the data was made: a classifier read each listing's words into days and a
part of the day, the results were checked by hand with ten corrections, and
then a researcher read the organisation's own page for the 45 listings whose
words named a weekly session. 24 had a day and time stated there; each carries
its `source` and `checked` date, and the weekly link check now visits those
pages too. Five of them hedge (a dance "nearly every Friday", a shop open only
on listed Saturdays in winter, tutoring by application, a group now online
only, a schedule that changes by season) and stay `loose`. Four listings look
like they have stopped (a parkrun the site says no longer runs, a club site
unmaintained since 2018, a hackerspace whose Meetup group is gone, a domain
taken over by something else): they get no date, and are left for whoever
next reviews the data. Bikes Not Bombs had moved its volunteering to
Saturday afternoons in season (twice a month in winter, on Saturdays the
page does not name), and its listing was corrected; it stays `loose`. Four more
have moved and still redirect, so their links work for now: Lindy Groove
(lindygroove.la), Code for San Francisco (now SF Civic Tech), CRASH Space
(its blog) and Friends of Trees' volunteer page.

The calendar file is made on the device, an .ics with the start and end
written in UTC (worked out from the city's zone, so no calendar has to know
that zone's rules); the
Mac app, which has no browser to hand it to, saves it to Downloads and opens
it, so Calendar offers to add it. A calendar add counts as much as a save in
the preference tracker.

Limits: holidays are not known, so a date the week of Christmas may be a day
the place is shut; "time" means the page stated it on the checked date, not
that it still does.

### Which build this is

`mac/build.sh` writes `build.json` (commit, branch, day, uncommitted changes)
into the bundle and the commit into About; the window's subtitle in offline
mode reads "offline copy · c230df7, 19 Dec". The server answers `/build.json`
from its own checkout, or from `BUILD_COMMIT`, which `deploy/up.sh` passes to
the image; under `SECURE=1` it says the commit and its day only, not the
branch or whether the code has uncommitted changes. You shows the line under Privacy and Terms. A warning on a
mismatch between app and server was proposed and dropped: with a server, the
Mac app loads the server's own pages, so the two cannot differ; without one
there is nothing to compare against. Showing the build and its age is what
would have caught the Nov 19 copy.

### What a welcomer is up for

Five choices on the welcomer card (a coffee, a walk, going along to their
place, weekday evenings, weekends), saved as they are tapped, none meaning
anything. The list is in `core.js` so the server stores only those. The
newcomer sees them with the welcomer's name, once they have said yes, and not
before: the server picks the welcomer, so there is no earlier moment at which
a newcomer is choosing between them. It is in the account export and the
privacy page.

### Denver

Five interests that had one Denver listing each got a second, chosen for what
a newcomer's first weeks lean on, since there is no usage data to say which
are picked most: Spanish conversation, a running club, a board game group,
bookstore book clubs, and a social league that places people who sign up
alone. Each was checked on its own page; two rely on Meetup pages, which the
listings say. Eleven Denver interests still have one listing.

## Personality at the start, and circles that mix (2026-12-20)

Asked for: *"personality quiz (based on big-5, mbti) should be asked at the
beginning. groups should be formed with a complementary mix of traits (some
overlapping, some different)"*. Four choices were put back to the user and
all four went to the recommendation: the Big Five with an approximate
four-letter type, not separate MBTI questions; circles ordered by fit
rather than formed by the server; the questions after the four, skippable;
and which traits to share and which to mix taken from the team research.

```mermaid
flowchart LR
    A["The four questions"] --> B["Twenty statements<br/>(Mini-IPIP), skippable"]
    B --> C["What they add up to:<br/>five traits, how sure,<br/>four letters"]
    C --> D["Up next"]
    B -. "kept in the browser" .-> L[("fyc.personality.v1")]
    L -- "Send my answers<br/>(Circles or the checks)" --> S[("big_five")]
    S --> R["Circles open to you:<br/>interest first,<br/>then fit"]
    S --> H["A host's applications:<br/>one line on fit"]
    S --> M["Buddy match:<br/>nearest first"]
```

**One instrument.** The twenty statements are the Mini-IPIP (Donnellan,
Oswald, Baird & Lucas, 2006), four per trait, the same items the buddy checks
already asked, now in `src/personality.js` so the browser and the server score
them the same way. Eleven of the twenty are reverse-keyed, so agreeing with
everything scores near the middle, not the top. Four items a trait is short (the
Mini-IPIP's reliabilities are around .6 to .8 in its own paper), so the result
page shows no numbers, only a dot on a line, and says how sure each trait is:
*a clear read* a point or more from the middle, *a lean* half a point,
otherwise *near the middle*, one step less when the four answers were three or
more apart ("your answers pulled both ways"). It names the statement that
pushed each trait furthest, which is what a person needs to argue with it.

**MBTI as an approximation, not a test.** McCrae & Costa (1989) found the
MBTI's four scales measure four of the Big Five (E–I extraversion, S–N
openness, T–F agreeableness, J–P conscientiousness) and found no support for
its types being real categories; its items are proprietary as well. So the
four letters are worked out from the Big Five scores (3 or more is E, N, F,
J), any trait within half a point of the middle is named as able to go either
way, the page says it is not the Myers–Briggs test, and nothing is matched on
the letters. The mapping's direction comes from that paper's abstract and
secondary accounts; the coefficients were not checked against the full text.

**Which traits overlap and which differ.** Neuman, Wagner & Christiansen
(1999) separated a team's average on each trait from its spread, and found
teams rated better with a higher average of conscientiousness, agreeableness
and openness, and with more spread in extraversion and emotional stability.
So a circle is judged on being *close* on the first three and *mixed* on the
other two. That study is of work teams doing a job, not of friendships, and
similarity in personality predicts friendship only weakly (Selfhout et al.
2010), which is why fit only ever reorders circles that already match on city
and interest.

**The formula.** For someone with scores $x$ joining a circle whose $m \ge 3$
members have answered, with scores $y_1 \dots y_m$:

$$
\text{close}_t = 1 - \min\left(1,\ \frac{\lvert x_t - \bar{y}_t \rvert}{2}\right), \qquad t \in \{A, C, O\}
$$

$$
\text{mixed}_t = \min\left(1,\ \frac{\sigma(y_{1,t}, \dots, y_{m,t}, x_t)}{0.8}\right), \qquad t \in \{E, N\}
$$

$$
\text{fit} = \tfrac{1}{2}\,\overline{\text{close}} + \tfrac{1}{2}\,\overline{\text{mixed}} \in [0, 1]
$$

- $x_t$, $y_{i,t}$: trait means on the 1–5 scale; $\bar{y}_t$ the members' average.
- $\sigma$: the population standard deviation of the group *with you in it*.
- 2 and 0.8 are **invented parameters**: a gap of two points counts as fully
  different, and a spread of 0.8 (about a point either side of the middle)
  as fully mixed. Neither was fitted to data.

In words: you score well when you sit near the members' average on warmth,
organisation and curiosity, and when the group with you in it has both
talkers and listeners and a range of temperaments. `mixed` is about the group,
not you alone, so someone in the middle of a group that is already a mix
keeps it one.

**How much it moves.** A circle's rank is still `overlap × 4 + same city 3 +
alive 2 + speakers (≤ 2) + room 1`. Fit only breaks ties in that score, so it
never lifts a circle over one that shares more interests or is more alive. A
first version added `2 × fit` to the score instead; the fresh review showed
that could lift a circle sharing one interest over one sharing two, and that
the score sent back to the browser could be unpicked into the fit number. As
a tie-break it is in neither. In a city's list most circles tie on everything
but liveliness, so it still does most of the ordering among the ones that
matter to a newcomer.

**Privacy.** The answers stay in the browser (`fyc.personality.v1`, apart from
the intake so Start over keeps them) until a button sends them: **Send my
answers** above the circles, or in the buddy checks. On the server, fit is
worked out only when three or more of a circle's members have sent theirs,
and what leaves is one line naming traits ("Close on warmth and curiosity,
with a mix of talkers and listeners."), never a number or anyone's scores; a
test checks the circles list and the applications carry no trait keys.
**Remove my answers from the server** (`DELETE /api/vetting/bigfive`) deletes
the row at once; the account export already includes it. Sending or removing
is limited to five times a day: without it, sending made-up answers again and
again and reading the list back would work out a circle's averages, and from
the change when someone joins, that person's own. Answers sent before this
change were sent under "used only to choose who you are matched with", so a
`for_circles` column marks the ones sent since; older rows keep matching
buddies and are not used for circles until the person sends them again.

**Who is asked.** Everyone who starts from now on. People who finished the
start before this change are not interrupted; Circles and You offer the
twenty to them.

**What would prove it wrong.** That circles people join through a good fit
last no longer, or meet no more often, than the ones they join without one.
Nothing measures that yet: the hours ledger and attendance would, split by
whether the joiner had a fit line. Until then this is a defensible guess
borrowed from teams, labelled as one.

**Turned down.** Forming circles automatically from a queue, with the server
choosing a complementary mix: it needs enough people waiting in one city at
once, which a new install does not have, and it would take away the host's
question, which is the circles' whole vetting step. Separate MBTI-style
questions: a second, weaker measure of the same four traits.

## Security and privacy

### The threat model

Who we are defending against, and what stops them.

| Threat | What stops it |
|---|---|
| Someone reading another person's conversation | Every route resolves the connection *for that user* (`connectionForUser`), never by id alone. Circle routes go through `requireMember`. |
| Mass-messaging lonely people | Members only. Introductions are request-then-accept, 3 a week, 80 characters or more, each replying to something the other person wrote; five open conversations at most. Every route that writes a message counts against an hourly cap — including the two that used to leave a door open. |
| Session theft | `HttpOnly; SameSite=Strict; Path=/`, `Secure` under TLS. Expiry is enforced in the query, not just the cookie. Suspension deletes live sessions. |
| CSRF | `SameSite=Strict` plus an `Origin` check on every non-GET `/api/` request. |
| Brute force | 10 logins per IP per 15 minutes; 5 signups per IP per hour. Passwords are scrypt (N=16384) on libuv's threadpool, and an unknown username is hashed against a dummy so it costs the same as a real one. |
| Reading the server's own files | The static handler decodes once, normalises, strips leading `..`, checks an allowlist, and confirms the resolved path is under the web root. The database and `server/` are not reachable. |
| SQL injection | Every statement binds with `?`. The only interpolations are a placeholder count and a `PRAGMA table_info` over a hardcoded list. |
| XSS | `el()` sets `textContent` and has no way to pass markup. The one attribute that dispatches on its content — a meetup's anchor link — is checked for `http(s):` on the way in *and* on the way out. |
| A hidden interest being used to find you | Discovery and pairwise overlap both filter on `visible = 1` on both sides. |
| Reading or acting on someone else's buddy pact | Every pact route goes through `requireBuddy`, which answers 404 to anyone not in it — whether pact 41 exists is not theirs to learn. |
| A buddy link reaching the wrong person | Single-use, a week long, hashed at rest, in the URL fragment so it never reaches a log; anyone who has it sees the sender's name, place and day, never their plan. |
| Matching used to reach strangers | Both sides verified, blocks and declined introductions honoured, three pacts at most and five started a day. |
| Meeting someone who is not who they say | Everyone in a pact has linked LinkedIn through LinkedIn's sign-in and taken a live selfie in a pose the server picked; the buddy sees both before the day. |
| Someone else's LinkedIn attached to your account | The sign-in's state is bound to the browser that started it by its own `SameSite=Lax` cookie; a state comes back once; the code is exchanged on the server with the secret. |
| An old or borrowed photo passed off as a selfie | Camera only in the page, a pose chosen by the server and spent on one photo within ten minutes, a JPEG check on the bytes. |
| A copied database or backup exposing faces | Selfies and LinkedIn photos are AES-256-GCM encrypted at rest, keyed outside the database. |
| The LinkedIn photo fetch used to reach other hosts | https only, `*.licdn.com` only, no redirects followed, 512 KB cap, 8-second timeout. |
| Someone who makes meetings feel unsafe carrying on | The private question after the day; two people saying so pauses their buddies until a moderator has looked. Unlinking or a new account does not shed the pause: the LinkedIn is held. |
| Pausing somebody on purpose | A concern counts only through the question after a pact both sides were in, which opens only once both days have gone or both have said how it went. The ordinary report route refuses the reason. |
| A buddy who is no longer vetted by the time of pairing | The other side is checked again when a link is joined or an ask accepted, and a waiter's selfie must still be fresh to be matched. |
| Finding or targeting the people who welcome newcomers | No list: the server picks one welcomer per ask, and availability is a yes or a no. The newcomer sees who only after a yes and never who said no, on the card or in their export. Asking whether anyone is free is 30 cities an hour; asking counts against the day's new conversations, and both sides are vetted. |
| Someone unvetted waiting in the match queue | A waiting pact shows nobody anything. It is only paired, by either side's search or by `pairWaiting` when its owner finishes the checks, if both sides are vetted at that moment. |
| The development stand-in for LinkedIn left on | `LINKEDIN_FAKE` refuses to start with `SECURE=1`, and `createApp` throws if both are set. |
| Rate limits being sidestepped by a header | `X-Forwarded-For` is ignored unless `TRUST_PROXY` says how many proxies are in front, and then counted from the right. In production only Caddy can reach the app, and Caddy replaces the header a caller sent. |
| A verification email that links somewhere else | Links are built from `PUBLIC_URL`, never from the `Host` header the caller writes; with `SECURE=1` the server will not start without an `https://` one. Pinned by a test that forges `Host`. |
| A deployment running half-configured (mail to a folder, `http://` links, the fake LinkedIn) | `server/preflight.js` at startup under `SECURE=1`: any error and it does not start. |
| A backup leaking the database | Encrypted by an rclone crypt remote before it leaves the machine; the photo key and the crypt passwords are kept apart from it. `rclone copy`, never `sync`, so emptying the server cannot empty the off-site copy. |
| A secret leaking from the repository or the image | `deploy/.env` is git-ignored, mode 600, and `deploy/` is in `.dockerignore`; secrets reach the container as environment only. |

### What is deliberately not defended

- **Messages are plain text in SQLite.** Not end-to-end encrypted. Anyone with
  access to the server can read them, which the privacy page says outright.
- **Verified email is not unique.** Two accounts can verify the same address,
  so the trust tiers are weaker than they look against somebody determined.
- **The vouch graph can be gamed by one person with three addresses.** Tier 3
  is reachable without an independent party.
- **A LinkedIn account can itself be fake**, and a determined person can feed a
  camera a live deepfake. The checks raise the cost of pretending; they do not
  make it impossible, and the app never says the person is verified.
- **Two accounts could pause someone.** It takes two separate people with their
  own LinkedIn and selfies, each in a pact with the target and each waiting for
  the target's day, and a pause lasts only until a moderator looks; nothing is
  deleted or shown to anyone. (A fresh review first found a route around this,
  any two accounts filing the same reason through the report form; that is
  closed and pinned by a test.)
- **`script-src 'unsafe-inline'`** is a real weakening, scoped to the theme
  script in the page head. Removing it needs a nonce pipeline and a build step.

## More dynamic: live results, knobs, a map, motion (2026-12-19)

The app was a form and then lists you read. Each answer did nothing visible
until the end, and a list was a verdict you could only change by answering
again. Four changes, each built so that doing something shows its effect.

**The list so far.** Beside the four questions (under them on a phone), the
city, how many places, and the first five, re-ranked on every pick before
Continue and on every letter of the city. Before any interest is picked it
is the whole city. A pick says what it did ("That answer: 2 new"), and new
places are marked. `FYC.live.preview` ranks a copy of the session with the
unsaved pick applied (`profileWith`), so nothing is recorded until Continue.

**Knobs on Explore.** Folded under "Adjust the list": the interests answered,
each a switch; how easy a place must be to walk into alone, a three-stop
slider; free on weekdays, weeknights, weekends; cost. `FYC.live.tweak` lays
them over the profile without changing it, so "Back to my answers" is
exact. The rows slide to their new places (FLIP, in `FYC.live.flip`) and a
line says what moved. Stored in `fyc.tweaks.v1`; Start over clears them.

**Something specific, in your own words (2026-12-28).** A field above the
list, at most twenty words, counted as you type; the twenty-first is not
taken. `src/wish.js` reads it against each listing's name, first step,
description, small print, interests, size, hours and cost, and places that
fit come first, closest leading. It is a sort after the score, not a weight
in it, so the order is what the line under the field says it is. A place
outside the interests picked is let in when it is about what was typed. A
listing that only shares an interest (art, for pottery) is ranked near and
never counted as a fit, and a word nothing here says is reported. "Not" and
"no" put a place last rather than hiding it. Budget still holds, and what it
hid is counted. It reads words, not meaning: a phrase it has no word for
finds nothing, and says so. It is on Explore, not a sixth question, so the
start stays short. Kept with the knobs in `fyc.tweaks.v1`, never sent;
"Back to my answers" leaves it, Clear and Start over remove it.

**Saved places in order.** Up next is the first saved place not done, so the
order of Saved is the plan. A grip on each row drags it (pointer events, so
mouse and touch), and with the grip focused the arrow keys move it, with the
new position announced.

**Motion.** Tab changes and opening a listing are view transitions, the
row's picture growing into the listing's where the browser has the API
(Safari 18, Chrome 111). Rows slide rather than jump, the count in the list
so far ticks to its new value, rows and pills give under a press, and a
folded saved row eases open. "In 3 days" is redrawn when the date turns and
when the app comes back to the front on a later day, because the Mac app
stays open for days. Under Reduce Motion none of it moves: `vt()` and
`flip()` check the setting, and the stylesheet turns off transitions.

**The map.** A List/Map switch on Explore when at least two matches have a
spot. `src/map.js` is a small slippy map with no library (the page's policy
allows only its own scripts): OpenStreetMap tiles, drag, wheel, pinch,
double-click, keys, a pin per place, and dashed circles for places that are
an area rather than an address. Every match in the city with a spot is
pinned; the ones in your list are drawn full. Picking a pin opens its card
(where, the next date, and Open or the organisation's own page) and its row.

The map is the first thing the app loads from somewhere else, so it asks
first, names OpenStreetMap and says it will see the area being looked at.
Until that yes, and whenever List is chosen, no tile is requested. The
tiles are allowed by one more `img-src` host in both policies (the page's
and the server's), are never cached by the service worker, and offline the
map says it needs a connection and still shows the pins. In the dark theme
the tiles are dimmed, not inverted.

**Where places are.** `src/data/places.js`, generated: for each listing with
one place or one clear area, the address or area from the organisation's
own page (that page is kept as `source`), geocoded with Nominatim, or the US
Census geocoder where Nominatim matched only the street. 198 of 309 listings
have one; the rest happen across a city, move, or are online, and the map
says so. A test keeps every point within 60 km of its city and every entry
tied to a real listing with a source. A library system is pinned at its
central library, and its card says any branch works. A match on the street
rather than the building is dropped, not guessed at.

Finding the addresses meant reading every listing's own site again, which
turned up what a link check cannot:

- **Gone, and removed:** Game Haus (Glendale; closed, and its domain now
  redirects to a gambling site), Recycled Reads (Austin; the library's page
  says permanently closed), HUGE Improv Theater (Minneapolis; closed October
  2024). In their place, so neither city loses the interest: Friday Night
  Board Gaming at Paper Hero's Games in Van Nuys, and ushering at Theatre in
  the Round in Cedar-Riverside.
- **Domains that now answer for someone else:** the Minneapolis Audubon
  chapter (renamed Land of Lakes Bird Alliance; old domain now a gambling
  site), Emerald Tavern, Chicago Chess Center, The Record Co., Queen & Rook,
  Denver Turnverein, Labyrinth, Silverlake Conservatory and the Portland
  hackerspace each point at their real site now.
- **Renamed or moved:** Asmbly (was Austin Hackerspace), Humane Colorado
  (was the Dumb Friends League), and about twenty new neighbourhoods,
  among them Digital Gym, Curious Comedy, SCRAP, Literary Arts, Nova Labs
  (Fairfax, not Reston) and the Philadelphia meditation centre (Havertown).
- **Settled on a second pass**, each from the organisation's own site:
  - Closed, and replaced with the nearest equivalent so no city loses an
    interest:
    - Philly Swing (its domain shows a Delaware festival) → Jazz Attack's
      Thursday Lindy night.
    - Fab Lab San Diego ("Operated 2007–2018") → the Central Library's
      free IDEA Lab.
    - Bovine Metropolis (a "Launching Soon" page) → RISE Comedy's Thursday
      drop-in.
    - NYC Fixers Collective (nothing since 2014) → Brooklyn Repair Cafe.
    - Austin Partners in Education (its programmes moved to the district;
      its homepage now carries injected spam links) → AuSOME, the maths
      classroom volunteers it points to.
    - Open Seattle (its domain carries casino spam; the Meetup group is
      gone) → Seattle Community Network's monthly hack night.
  - Renamed, with new domains: San Diego Bird Alliance (was San Diego
    Audubon), SF Civic Tech (was Code for San Francisco, now online only),
    the San Diego Track Club (sdtc.com is for sale), and ctrl-H, now PDX
    Hackerspace. Claims their own sites no longer support were dropped:
    loaner binoculars, pace groups, weekend runs.
  - PHIT is at phillyimprovtheater.com now; phit.org is parked. Classes
    are in Old City, and the first step is the intro workshop.
  - The bird alliance's walks are free and open to all, but each needs
    registering for, and they are not reliably weekend mornings.

**Where tiles come from.** `src/data/tiles.js` names the source once: the
URL template, its name, attribution and privacy page. The map draws from
it, the question before the map names it, the server builds its policy's
`img-src` from it, and `npm run stamp` writes the same host into
`index.html`'s policy; the tests fail if any of them disagree.
OpenStreetMap's own servers are for light use, so the production preflight
warns while they are the source. Moving to a provider is DEPLOY.md's "Map
tiles": an account and a domain-restricted key, one file, `npm run stamp`.

## Scale

Sized for what this is: a few hundred to a few thousand people on one box.

| Decision | Right for today because | Change it when |
|---|---|---|
| One SQLite file, WAL | Reads are concurrent, writes are a trickle, and a backup is one `VACUUM INTO` | Sustained write concurrency. Postgres is the move, and `db.js` is the only file that changes. |
| One process, no cluster | The whole working set fits in memory and scrypt now runs off-thread | More CPU than one core can serve. `db.js` behind a pool first. |
| Polling, 5s open / 30s counts | Fewer moving parts than websockets; it pauses while the tab is hidden | A few thousand concurrent open conversations. Server-sent events next, not websockets. |
| 310 listings as `<script>` tags | ~400KB, cached by the worker, no fetch, works from `file://` | Past a few thousand listings. Split per city and load on demand. |
| Rate limits as database rows | Survives a restart; gives moderators an audit trail | `actions` becoming the hot table. It is pruned weekly and indexed on `(who, kind, at)`. |

## The interface

**One frame, four sections: Up next · Explore · People · You.** Above 720px
they are four words along the top (a sidebar until Dec 28); at 720px and under
the same buttons become a bottom bar, which is where a thumb is. Signing
out is an account action and lives on You, not in the navigation. Circles,
Chats and Everyone are three views of People, switched with a segmented
control under its title rather than being three destinations. What is waiting
is a dot on the section, never a count ([The look](#the-look)).

**Explore is a wall of pictures, then one place.** Every match is a drawing, a
name, its first step and where it is; the best fit comes first and widest.
Choosing one opens it on its own at every width, with a back button on its
picture. The arrow keys walk the wall by position. Until Dec 28 it was a list
with the open listing beside it, which showed more at once and asked you to
read two things.

**An open circle is three panes — Chat · People · Plan** — and opens on the
chat. The readiness count rides on the Plan tab's label and ticks over as you
send, so the gate is visible without a copy of it under the composer.

**State and instruction, never justification.** A circle says "4 of 5" and
"all five before anyone can propose a meetup", and says nothing about
conversational turn-taking. The reasoning is in the source comments and in this
file, where it belongs — it was once roughly 1,200 characters of commentary on
the circles screen alone.

### The look

A park poster: one flat drawing, one bold line, one button. Everything before
it is written down too, newest first, because each pass reversed part of the
last.

**Dec 28, "poster".** The ask was "simple but attractive", for the whole flow,
judged by eye. Three directions were mocked up on the real screens (a poster,
a printed programme, a single sentence you fill in); this is the one chosen.

- *Where it comes from.* The WPA national park posters and the flat travel
  posters after them: a few planes of colour, small people, big type. The
  default turned down was a photo grid. There are no photos of these 309
  places that are ours to use, and a stock one would show somewhere else.
- *Fifteen scenes, one city behind them.* `src/scenes.js` maps all 32
  interests to fifteen scenes, drawn in code. The far layer is chosen by city:
  a peak (Seattle, Portland, Denver, Los Angeles), a coast (San Francisco, San
  Diego), towers (New York, Chicago, Boston, Philadelphia), the monument
  (Washington DC), and hills for everywhere else, so a city nobody has drawn
  never gets somebody else's skyline. It is a kind of place, not a portrait.
- *Night, not grey.* Every scene colour is a token, `--sc-*` by day and
  `--dsc-*` by night, so dark mode is the same scene with a moon.
- *One thing at a time.* The questions sit on the sky. Up next is one picture
  and one filled button. Explore is a wall of pictures, then one place.
- *Links on top.* A picture wants the full width, and a sidebar took a fifth
  of it. This reverses the Dec 15 and Dec 20 sidebar.
- *White, fir green, and a separate red.* The accent is `#1f5a4d` (`#7cc4ab`
  at night) and `--mark` holds the same. Errors and caveats used to borrow the
  terracotta accent; they are now `--warn`. The app icon is unchanged.
- *Avenir Next*, which every Mac and iPhone has; elsewhere the system face.
  Nothing is downloaded.

What would prove this wrong: people take a drawing for the place itself and
feel misled when they arrive; two neighbours with the same scene look like the
same place; or people comparing places miss having the list beside the listing.

The suite pins it in `poster: a scene for every place, your city behind it`:
every interest has a scene, every token has a night value, text on the sky and
the mountain holds 4.5:1, and nothing is fetched.

#### Manual review: poster

- [ ] Type Portland, Chicago, San Diego, then a town not on the list: the
      background changes each time, and the last is hills.
- [ ] Every question reads easily over the picture, light and dark, on a phone.
- [ ] Up next: nothing in the picture runs behind the links.
- [ ] Explore: arrows walk the wall; opening a place starts at its picture;
      Back returns to the wall.
- [ ] At 720px the top links and the bottom bar swap, and neither shows twice.
- [ ] Print Up next: no pictures.

**Dec 15 (later), "one outing".** Field notes went out the same day and
still missed. Asked what was off, the answers were all four offered: it
still looked generic, there was too much text, Home did not pull you in, and
flows took too many steps. The ask was to rethink the flow, not restyle it,
and to aim for Apple-native polish. Three journeys were mocked up (one
outing, a weekly digest, a feed of people); this is the first.

- *Three questions, then one place* (four since the first triage, above).
  The start is city, what sounds good
  (six tiles), and when you are free: `QUICK` in intake.js, asked in that
  order, counted in three dots. Then straight to Up next, which opens on one
  card: the best place to start, with its first step, its day, and two ways
  to go. The other seventeen questions are still there, adaptive as before,
  behind **Tune my suggestions** on You (`session.tuning`). Three answers
  are enough for a profile and a match; the tests prove it for a real city.
- *Going with someone is the filled button.* "Go with a buddy" is the one
  filled button on the card and "Go on my own" is plain text under it:
  going with someone is the strongest lever in the buddies table below
  (Wing & Jeffery 1999). Going with a buddy saves the place and opens a
  sheet.
- *"Who comes with you?" is one sheet.* Three rows, a few words each:
  Someone nearby, A friend (send a link), Someone from a circle. The day and
  a one-line plan under them, then one line on the checks and *Find my
  buddy*. The paragraph per way about how matching works is gone from the
  screen; it is in the guide. The sheet is a `<dialog>`: from the bottom on
  a phone, a centred panel on a Mac.
- *The checks come once you are waiting.* A match no longer asks for
  LinkedIn and a selfie before it starts. You are put in the queue at once,
  and nobody is paired with you, or shown to you, until both are done. The
  waiting card asks for them with *Do the checks*, and says whether someone
  nearby fits: "Someone nearby is looking too. Two quick checks, then you
  are paired." or, with nobody yet, "Two quick checks, so you can be paired
  as soon as someone turns up." Whether, never how many, so the line cannot
  be used to count who waits where. Finishing the checks pairs you on the
  spot (`pairWaiting` in server/app.js), and every load of your buddies tries
  again, because a lifted pause or block, a "no" past its 30 days, or a pact
  between the two ending can each make a pair possible later. A friend or
  a circle sees you straight away, so those still need the checks first. The
  Big Five is optional: answered, it decides who among the people nearby;
  unanswered, the longest-waiting fit does.
- *Up next.* The section was Home. A large title, then one hero card: a
  buddy pact if there is one, else the next saved place with a step left,
  else the best place to start, with "More like this" as three rows under
  it. A pact's card is the place's drawing on its group's colour with your
  two faces on it, "{Place}, with {name}", the day and your plan, then the
  one thing to do (Message before the day, *I went* after). The plans side
  by side, why you two, and who they are fold under "Plans, and who {name}
  is". Saved places are a grouped list: a row with an icon tile, the next
  step, and a chevron that opens the steps.
- *Explore.* Find, renamed. Same list and listing.
- *Native, fully.* `-apple-system` / SF Pro everywhere, and the serif is
  gone again: titles are large and bold instead. One tint, terracotta; the
  blue `--mark` now holds the accent so nothing that uses it changed. The
  ground is the grouped-list grey `#f2f2f7` with white cells and no
  shadows; dark is true black with `#1c1c1e` cells. Filled buttons are
  rounded rectangles, 50px tall on the hero; secondary buttons are tinted
  text on grey. A selected section is tinted on a phone and a grey pill in
  the sidebar.

What would prove this wrong: people who want to browse first find Up next
in the way, or skip the buddy every time and feel nagged by the filled
button; or matching, now that it starts before the checks, leaves people
waiting on someone who never finishes them. Each is in the checklist below.

The suite pins it in `one outing: three questions, one place, who comes with
you`: the three questions and their order, that three answers make a
profile and a match, tuning picking up after them, the hero and its one
filled button, the sheet's three rows and its one line on the checks, the
waiting card, and the native list details. The server suite's
`one outing: checks asked for once you are waiting` proves a match waits
unvetted, pairs nobody before both checks, and pairs on the selfie that
finishes them.

#### Manual review: one outing

- [ ] With storage cleared: three screens, then Up next with one place. Is
      the place a good first suggestion for what you picked?
- [ ] "Go with a buddy" signed out, signed in without checks, and signed in
      with them: the sheet says the right thing each time, and *Do the
      checks* closes it first.
- [ ] Start a match without the checks: the waiting card asks for them; finish
      them with someone waiting nearby, and you are paired straight away.
- [ ] Up next with a pact, light and dark, phone and the Mac app (1040px):
      the faces sit on the picture, one filled button, and the fold opens.
- [ ] Saved rows: the chevron turns, the steps tick, Remove and Undo work.
- [ ] You: *Tune my suggestions* picks up at question four, and Up next
      changes once you finish.
- [ ] VoiceOver: the sheet is announced as a dialog with its title, and the
      dots say "Question 2 of 3".

**Dec 15, "field notes".** Its colour split, its serif and Home's opening
sentence were reversed by one outing the same day; the rest of what it did
still holds. Two things drove it. Buddies had made the app about
a person and a day, but the first screen was still a list of saved places, and
Circles, Inbox and Saved each had a tab, a count and a look of their own.
Then the baseline: Timeleft and 222, two apps that put strangers at one table.
What carried over is how they are paced and how they explain themselves: a
questionnaire in short parts you can come back to, one sentence on why you
were matched (Timeleft's silence on this is a common complaint), a quiet
private report after the day, and a page set like a magazine rather than a
dashboard (222). What did not: countdowns, a confirmation the night before,
rating people 1 to 5, and making the match a mystery on purpose.

- *Four sections, Home first.* Home, Find, People, You. Home is the old Saved
  panel (`?tab=plan` still lands there). It opens on a line of the date and
  city, then one sentence about what is next: "Did you make it to Growing
  Gardens?", "By Sunday 20 December, you and Maya go to Friends of Trees.", or
  the first saved place with a step left. Under it, each buddy pact is a card,
  then the saved places as a grid of cards with a drawing in the group's
  colour. People holds Circles, Chats and Everyone behind one bar, and reopens
  on whichever was open last.
- *A dot, never a number.* The tab counts are gone. A small blue dot on Home
  means a buddy is waiting on you; one on People means a circle or an
  introduction is. The words are in the tab's accessible name ("People, 2 in
  your circles and 1 introduction waiting"), via `flag()` in dom.js, which
  keeps one dot lit while any of its sources has something.
- *Two colours, two jobs.* The Nov 7 table gave the accent both *here* and
  *do this*. They are split now:

  | | means | where |
  |---|---|---|
  | **Accent** (terracotta `#b5562f`) | *do this* | the one filled button per screen |
  | **Mark** (muted blue `#3d5a80`, dark `#9fb6d6`) | *you are here* | the selected section, the open listing, progress, the rung you are on, the part of the questions you are on, the dot, links, focus |
  | **Moss** | *earned*, *confirmed*, *done* | unchanged |
  | **Group hues** | *which kind of thing* | unchanged, now also the drawing on each saved card |

- *A serif again, on the old lesson's terms.* Nov 7 dropped the serif because
  a 22px serif under a 14px bold sans read upside down. It is back only where
  that cannot happen: the title of a screen and the question being asked, set
  large at a medium weight, and the words people wrote (a buddy's plan, a
  note, a quote). Never a label, a button or a list name. It is the system's
  (New York on Apple, then Iowan Old Style, Charter, Georgia), so still
  nothing is downloaded. The sans is the plain system one; `ui-rounded` went
  with the cream.
- *Paper, not cream.* The ground is `#faf7f2`, the sidebar a shade under it
  (`#f5f1ea`), hairlines `#ebe5dc`. Ink is warm near-black. Dark mode keeps
  its warm near-black ground and gets a lighter blue for the mark.
- *A sidebar wherever a phone's bar is not.* From 721px the sections run down
  the left (188px, 224px from 1200px), the theme control at its foot, and the
  page moves over. At 720px and under they are the bottom bar.
  `--bar` carries the bar's height (56px, or 0 with the sidebar) so the Find
  panes still fill the frame exactly.
- *The buddy card says one thing.* "You and Maya", the faces, the place and
  the day, then two columns: your plan and theirs, in the serif. Under them,
  one line on why you two: "From Tuesday walkers, where you have both
  spoken.", "A friend you invited.", or "Matched in Portland on gardening and
  hiking, and on how you both answered the personality questions." The
  personality answers are named as a reason and never shown. One filled
  button: Message before the day, *I went* after it. "Been already? Say so"
  is a quiet link before the day, so the check-in box doesn't sit there for a
  week. A saved place's own card now only points to its pact.
- *Twenty questions, five at a time.* The Mini-IPIP is four parts of five,
  with "Part 2 of 4" and four short marks. Each part is checked before the
  next, Back keeps what you answered, and the last button is *Save my answers*.
- *You reads as settings.* On a wide screen each section is a row: its name
  in a left column, what you can change on the right, hairlines between, no
  boxes. Under the profile, the buddy checks at a glance (email, LinkedIn,
  selfie, personality questions) with one button to review or finish them.

What would prove this wrong: someone finds Home slower than the old list,
because they came to tick a step and now scroll past a buddy card first; or
the serif titles feel precious next to dense screens like a circle's chat.
Both are in the checklist below. The server and the data did not change.

The suite pins it in `field notes: a Home, four sections, a quieter look`:
the four tabs and their order, no counts, `flag()` exercised in a sandbox,
the sidebar, both colours in both palettes, where the serif may go (by
selector, so a new use has to be added on purpose), Home's lead, the pact
card's why line and its one filled button, the four parts, and the You
layout. The older tests that pinned terracotta on progress, the listing and
the ladder now pin the mark.

#### Manual review: field notes

- [ ] Home in both themes, wide and on a phone, with a buddy due, a buddy
      coming up, and no buddy at all: does the sentence at the top say the
      right thing in each case?
- [ ] Mac app (1040px window): the sidebar is there, the theme control sits at
      its foot, and the page doesn't slide under it.
- [ ] Resize across 720px: the sidebar and the bottom bar swap cleanly, and
      no width shows the sections across the top. Across 900px Find's two
      panes still fill the frame with no page scroll.
- [ ] People: Circles, Chats and Everyone each keep the bar; Back walks them in
      order; leaving and coming back reopens the last one.
- [ ] A circle's chat and the Everyone list in dark mode: is the mark blue
      readable on the dark cards, and do the serif titles sit well above dense
      lists?
- [ ] VoiceOver on the tabs: Home and People say what is waiting in words.
- [ ] The personality questions: Next with a gap says which are missing; Back
      keeps answers; Save on part 4.

The two passes before it:

**Nov 7, "quiet".** One typeface, one accent, a near-neutral grey ground, tight
10px corners, a hairline instead of a shadow, and an ink-black filled button.
What it got right still holds. Headings in a thin-stemmed serif read lighter
than the bold sans list below them, so there is one family and size and weight
do the work. And colours have one job each:

| | means | where |
|---|---|---|
| **Accent** (terracotta) | *here*, or *do this* | the filled button, progress through the form, the open listing, the rung you are on, links, focus |
| **Moss** | *earned*, *confirmed*, *done* | ticks, met conditions, a finished plan, a confirmed meetup |
| **Group hues** | *which kind of thing* | interest chips, the badge on each listing |

**Nov 19, "friendly".** In use, the quiet pass read as vanilla: a form on a
grey page, nobody home. Asked what did it, the answer was the grey, nothing
moving, and empty space. The changes, one for each:

- *The grey.* The ground is a light cream (`#fbf6ee`) and every neutral is
  warmed to match, dark mode included (`#1b1814`, not grey-black). Corners went
  to 14/10px, and a short, soft warm shadow sits under the hairline. The filled
  button is a terracotta pill. There is one per screen, so it is still the only
  accent fill there. Its text comes from `--on-accent`, which is white in light
  mode and near-black in dark, where the accent goes light. The font stack
  starts with `ui-rounded`, so Safari and the Mac app get SF Pro Rounded and
  other browsers fall back to the system sans. Nothing is downloaded.
- *Colour that means something.* Each of the six interest groups (Move, Make,
  Think and play, Grow, Give, Belong) has its own muted hue: a soft fill and a
  dark ink in light mode, the reverse in dark. A chip for a group or an
  interest wears its group's colour, and so does the badge on every listing,
  so the colour you picked in the questions is the colour of what comes back.
  The groups aren't related to each other, so they don't share a family.
  Every pair measures 6.3:1 or better.
- *Nothing moving.* An opening: the brand mark springs in, then the page eases
  up, about 0.7s in all, once per load. It animates only opacity and
  transform, so nothing is blocked, and it ends with no transform left on
  `<main>`, which would otherwise trap fixed-position children. The guide
  waves, its speech bubble rises, a chosen chip gives a small pop, and each
  question fades up rather than appearing. With Reduce Motion on, the global
  rule stops all of it, and the opening alone stays as a plain fade.
- *Empty space.* The first question was centred in a full-height frame, which
  left about a third of the screen blank above it. It still fills the frame, so
  questions don't jump, but it starts near the top. The guide's line, which
  used to be small grey text, is now a speech bubble beside it.

What would have proved this wrong: someone who liked the quiet version finds
the cream and the group hues busy on the dense screens (Circles, the Inbox),
which this pass did not redesign. Dec 15 kept the group hues and the motion and
replaced the cream, the rounded face and the tab counts. The manual review checklist below says where to
look.

The suite pins all of it: one family, the accent pill, a ground that is cream
but light (tone 5–16), soft corners, no 26px bloom, `--on-accent` in all three
palettes, every group hue in all three, the opening and its reduced-motion
fade, and the question starting near the top. The theme-colour test reads
`--bg` and `--d-bg` off the stylesheet and checks the six places that repeat
them (three HTML heads, the manifest, `BAR` in app.js, the Mac shell's error
page).

#### Manual review: the friendly pass

What the tests can't see:

- [ ] First load, light and dark: the mark springs, the page eases in, and
      nothing flickers or jumps.
- [ ] Turn on Reduce Motion (System Settings → Accessibility → Display): only
      a fade on load, and no wave, pop or rise.
- [ ] The Mac app: headings and body are in SF Pro Rounded, and the error page
      matches the cream.
- [ ] Circles, Inbox and You in both themes: do the cream and rounder corners
      sit well on the dense screens, or does anything look washed out?
- [ ] Pick chips from three different groups on the first question: is it
      lively, or loud?
- [ ] On a phone: the bottom bar's selected tab isn't a filled block, and the
      question isn't hidden under the bar.

### Small things a first visit trips on (Dec 10)

A walk through the app as someone new to it — a city, three interests, a few
saves, then the You tab on a phone — turned up fifteen places where it either
said something untrue or let work go without a way back. None is a redesign;
each is the smallest change that stops the stumble, and each is pinned in the
suite's `the fifteen` group.

| Where | What it did | What it does now |
|---|---|---|
| First question | Said "Twenty short questions" above a bar counting sixteen | "Up to twenty", the most it will ever ask |
| First question | Offered Skip on the one question that refuses it | No Skip on the city |
| First question | Gave no hint which cities have a hand-picked list | Suggests the thirteen as you type (a `<datalist>`; any place still works) |
| Pick up to three | Ignored the fourth tap without a word | The rest dim, still focusable, and a line says to unpick one |
| Every question | Drew a focus ring round the heading on a keyboard run | No ring on the heading, which is focused for screen readers, not as a control |
| Results | Start over wiped twenty answers in one tap | An Undo line until the next answer |
| Results | Underlined "Open the page →" inside a filled button | Buttons are never underlined |
| Results | Saved ✓ looked like Save | Moss, which is what *confirmed* wears |
| Results, phone | Wrapped the step actions two-and-one | The step gets the row; Save and Share split the next |
| Every tab | Jumped sideways as the page scrollbar came and went; Find scrolled the page 64px past its panes | `scrollbar-gutter: stable`; the leftover padding and the bar's 1px border are gone |
| Saved | Said "Read what it involves" with nothing to read | A fold with the blurb and what to expect, which stays open as you tick |
| Saved | Remove was final | An Undo line, for that visit |
| Phone | The feedback pill sat on the list and the detail | It waits on You there (`:has()`; where unsupported, nothing changes) |
| Feedback | Thanked you for saving an empty note | Save and Copy wait for a star or a word |
| You | Asked for the password to delete the account in `window.prompt()`, in clear | A masked field on the page; the sign-up password has Show / Hide |

Found on the way: a reload on You showed no sign-in card (and, signed in, no
profile), because social.js published its profile card only after the first
draw. It is published first now, and You is redrawn when signed out.

What would prove these wrong: the dimmed pills read as broken rather than full;
or the Undo lines read as clutter. Both are one quiet line, and both go with
the next thing you do.

#### Manual review: the fifteen

- [ ] Type "min" or "twin" in the city field in Safari and Chrome: the
      suggestions appear, and there is no ▼ on the field.
- [ ] Pick three interests, then try a fourth by tap and by number key: the
      line appears and the screen reader reads it.
- [ ] On a phone: no feedback pill on Find or Saved, and it is there on You.
- [ ] Switch between Find, Saved and You on a wide screen: nothing in the bar
      moves.
- [ ] Delete a throwaway account: a wrong password says so on the page, a
      right one says the account is gone on the page.

### The back button

Five tabs and a detail pane, and Back used to leave the app from all of them.
In a browser tab that is rude; installed to a phone, where Back is the system
gesture, the only way out of Saved was to close the app and reopen it.

Changing tab and opening a listing are history entries now, written in the
`?tab=` vocabulary the installed shortcuts already use. A listing gets `?org=`,
which makes it linkable as well as returnable — and a cold `?org=` link works
on a first visit with no answers given: the id names a city and a set of
interests, which is enough to rank that listing's neighbours around it. Answers
already given win, and the seeded session is never saved, so a half-finished
intake survives someone following a link. Closing a detail pane walks the
history rather than hiding the pane, so the entry that opened it is consumed
rather than waiting to be replayed.

### Offline, and on paper

Everything the finder needs is already in the bundle. The only thing it ever
needed the network for was fetching its own files — which meant it failed at
exactly the moment it was most useful: standing outside the place, no signal,
wanting the first step it told you about.

- **The network is asked first, with a stopwatch on it**, for the reason under
  *Key decisions*. After 2.5 seconds the cached copy answers instead; the slow
  fetch still finishes and still updates the cache.
- **A page that came from the cache gets its scripts from the cache**, so a
  marginal connection cannot assemble a half-new, half-old shell.
- **Any URL under the app opens the app**, so the installed `?tab=plan`
  shortcut works with the radio off.
- **The API is never cached.** A stale answer about who is in a circle is a lie
  with a timestamp on it.
- **Scope is read off the worker**, not assumed to be the root, because the app
  is served from a subdirectory on Pages and from `/` by the Node server.
- **The precache is all-or-nothing**, which is the right failure — a
  half-cached app that boots and then dies on a missing city is worse. What
  makes it safe is a test asserting every file in the list exists *and* that
  nothing the three cached pages reference is missing from it.

Being offline is not a problem with the app, so it gets no warning tint. The
banner says the true thing: everything here still works, but the links out will
not. It never disables them — `navigator.onLine` is false behind some captive
portals and true on others.

The saved list also prints. `@media print` drops everything that only works by
being tapped, drops the colour, and prints each first step's address after it.

### The data layer

SQLite through `node:sqlite`, WAL mode, no ORM and no migrations framework —
columns added after the first release are listed in `db.js` and applied on open.

- **Statements are prepared once and kept.** Measured at ~109µs a call on the
  discovery query when the change was made, about 1.45× faster than
  recompiling. (The figures in this section are from the commits that made each
  change; they have not been re-taken since.)
- **`synchronous = NORMAL`**, which SQLite recommends with WAL: an fsync per
  write cost roughly 3.3× (346µs against 105µs). Still safe against the
  application crashing; what it gives up is the last transactions in a power
  cut. Worth knowing before changing it back.
- **`busy_timeout = 5000`**, because `tools/backup.js` runs `VACUUM INTO`
  against the live file and a write in that window used to fail rather than
  wait.
- **Multi-table writes run in a transaction.** The dangerous ones are the
  clear-then-replace pairs: `setInterests` deletes every row and inserts the
  replacements, so a failure between the two left *nothing*. `tx()` begins
  inside its own try, so a failed `BEGIN` cannot leak the depth counter and
  silently turn every later transaction into no transaction at all.
- **Pruning** runs at startup and hourly: rate-limit actions older than a week,
  expired sessions, and spent or expired verification rows — that last one
  holds an email address and used to be kept forever.

Every query on a hot path is index-backed, and `EXPLAIN QUERY PLAN` is asserted
in the suite for the ones that were not. `meetups` and the sender-and-kind
lookups on `circle_messages` were the most recent two to get one.

## How it is tested

Two suites, no framework, no dependencies.

```bash
npm test
```

**`tests/run-tests.js`** — around 12,690 assertions over the data, the pure
engines and the source itself. Every listing has a valid first step, an https
URL, interests that exist and ratings in range — including all 27 fallback
recipes, which go through the same card. City lookup and its regressions
(`'la'` is inside Dallas; "Portland, Maine" is not Los Angeles). Matcher
behaviour: a nervous person gets gentle options first, budget is respected, the
comfort dial measurably re-ranks. The intake terminates however it is answered
and its progress bar reaches the end of every run. The service worker is run
for real in a VM under a subpath. And every text token is checked against every
surface it sits on, in both palettes, for a contrast ratio of 4.5:1.

**`tests/run-server-tests.js`** — around 840 assertions against a real HTTP
server on a throwaway database: signup, sessions, the request/accept/message
flow, outsiders locked out, blocking, reporting, rate limits, the whole life of
a circle, the whole life of a buddy pact by all three routes, and a group of regression tests for defects that were reproduced
before they were fixed — an unlimited message flood, a cookie that made every
route 500, a PATCH that blanked a profile, a declined connection that collided
with its own unique index.

Plus `npm run links`, which fetches every URL in the dataset. CI runs the
suites on every push and the link checker weekly, opening one issue when the
world moves on.

## Known limits

- **Thirteen cities are curated; everywhere else gets national directories.**
  Honest, and said on screen, but a directory is not a hand-checked listing.
- **Denver is the thinnest city.** Eleven of its thirty-two interests have
  exactly one listing, so picking one of those shows you a single group.
  Five more were given a second on 2026-12-19 (languages, running, board
  games, books, team sports), and LGBTQ+ one along the way. The
  suite now reports per-city depth so this is visible at review time.
- **The solo and gentleness ratings are judgement, not measurement.** They
  drive the comfort matching and nobody has checked them against what people
  actually find easy to walk into.
- **The data is a point-in-time snapshot.** The weekly link check catches a
  dead URL; it cannot catch a group that still has a website and stopped
  meeting, or a lapsed domain that now answers with somebody else's page.
  The address check on 2026-12-19 found several of each, two redirecting
  to gambling sites.
  Since 2026-12-28 it also lists links that lead to another domain, and each
  place has **Report it**: since 2026-12-31 a private email to the operator
  (`POST /api/listing-reports`, `REPORT_TO`), no account needed, five a day
  from one address and thirty in all. A static copy has no server to send it.
- **No password reset without a confirmed email**, and none is asked for at
  signup. Forgetting a password before adding one means a new account.
- **Emails about what is waiting are capped** at forty a day for the whole
  server, and reset links at thirty, to fit a free mail plan. Past that they
  wait for the next day. Raise `waitingEmailsPerDay` with the plan.
- **No horizontal scaling, and no analytics anywhere**, both deliberate.
- **The production deploy has not run on a real VPS yet.** `deploy/compose.yaml`
  is validated by `docker compose config`, the preflight, the Resend transport
  and the `PUBLIC_URL` links are tested, but Caddy's certificate, Resend's
  delivery and the rclone round trip are only proven by the first deploy and
  the first restore drill, which DEPLOY.md's checklist asks for.
- **The deployment is IPv4 only.** Docker's default network has no IPv6, so
  an `AAAA` record would bring every IPv6 visitor in from one internal
  address, sharing one set of rate limits. Turning on IPv6 for the compose
  network (Docker 27+) is the fix when it matters.
- **Buddy matching needs people.** In a small install most match requests
  will lapse; the card says so and offers a friend instead.
- **A buddy link points at the address the app was opened from.** From the
  Mac app on loopback, or `localhost`, that is a link nobody else can open.
  Invite links are for a deployed instance.
- **Joining needs LinkedIn sign-in set up.** Until whoever runs the server
  registers a LinkedIn app and sets `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`
  and `LINKEDIN_REDIRECT_URI`, nobody can join, so nobody sees anybody.
  The sign-in has been tested against a stub of LinkedIn's endpoints and the
  local stand-in, not yet against LinkedIn itself.
- **No LinkedIn, no membership.** People without an account there can only use
  the places.
- **Circle fit rests on research about work teams, not friends**, and
  nothing yet measures whether it helps. It needs three answered members in a
  circle, so in a new install it will rarely show. Answering again on You
  changes nothing on the server until **Send my newer answers**, which
  Circles offers when the copy in the browser is newer.

### And the limits of the circles argument

Every mechanic above cites something. None of them measures what it cites, and
the gaps are worth stating.

- **A circle needs three people before it can plan anything**, so a new city
  starts cold. That is the honest cost of refusing to seat strangers at a table
  on day one.
- **The drift thresholds (14 and 28 days) are a judgement call.** Ramirez &
  Zhang established the *direction* — late switches go worse — in a lab, not
  the crossover point in weeks.
- **Hours are self-reported.** Someone can claim a meetup they skipped; the
  only check is that two people confirm before it counts as the circle's hours
  rather than one person's.
- **"Two people replied" is a crude stand-in for "the room responded".** Reis
  and Shaver's point is about perceived understanding, which no amount of
  counting messages detects. A circle could answer two questions dismissively
  and still climb a rung.
- **The if-then plan is checked against nothing.** Nobody verifies the bus
  exists or that you got on it. The research is about writing the plan down.
- **One-to-one threads cut both ways.** They are the mechanism that turns a
  group into friendships, and they are also how a group quietly becomes two
  people and some bystanders. The gate is about safety, not about that.
- **The turn-taking check counts messages, which is not what Woolley et al.
  measured.** They recorded speaking turns and had coders rate social
  sensitivity; a message count cannot see that two of the four voices are
  saying "agreed" and nothing else. It is a floor against the obvious failure,
  not a measure of a balanced conversation.
- **A circle can fail that check honestly.** A host who answers everything
  because they are the only one with answers is counted the same as one who
  will not stop talking, and the only remedy offered to either is to post a
  question and wait.
- **Naming the quiet people can land badly.** Somebody who reads happily and
  never posts is now addressed by name in front of everyone, and "no
  obligation" is a sentence rather than a guarantee. Two at a time, never twice
  running — and no way to opt out of it yet. That last part is the gap.
- **What a circle says it is for is free text with nothing checking that the
  lines have anything to do with each other.** Lickel's shared goals are
  *actually* shared; eight people writing eight different things is what this
  would show, honestly, and it would still read as a group.
- **Vetting is the host's judgement plus two seconds.** A real filter, not a
  background check. Nothing here verifies that anyone is who they say.
- **Contact details are organisation contact *pages*,** never scraped personal
  email addresses — in the finder and in a meetup's anchor alike.
