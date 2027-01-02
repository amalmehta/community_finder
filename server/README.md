# The backend

Accounts, circles, people discovery and messaging. Node's built-in SQLite and
crypto — no dependencies, nothing to install.

```bash
npm run start:bg   # detached; survives closing the terminal
npm run status     # is it up, and on what pid
npm run log        # last 40 lines
npm run stop
```

Or in the foreground, where Ctrl-C stops it:

```bash
npm start                     # http://localhost:4000
PORT=8080 npm start           # somewhere else
SECURE=1  npm start           # behind HTTPS: marks the session cookie Secure
TRUST_PROXY=1 npm start       # behind one reverse proxy: count the limits
                              # against the visitor, not the proxy
```

`TRUST_PROXY` matters more than it looks. Every visitor behind a proxy on the
same host arrives from `127.0.0.1`, so without it the five-signups-an-hour and
ten-logins-in-fifteen-minutes limits are limits for everyone at once. Set it to
the number of proxies in front, and leave it at `0` when the process is exposed
directly — then the only `X-Forwarded-For` it could see is a forged one.

Run it in a terminal tab and it dies when that tab is closed, reused or
interrupted — which is easy to do by accident. `start:bg` detaches it, writes
`server/data/server.pid` and logs to `server/data/server.log`.

The database is created at `server/data/community.db` on first run and is
gitignored. Delete that file to start over.

## The Mac app

`community_finder.app` probes this server on launch and uses it if it answers,
falling back to its own bundled copy of the front end when it does not. Point it
at a different instance with View → Server… inside the app.

## What it serves

The same static app, plus an API. The front end calls `GET /api/me` on load:
if that succeeds, accounts are on and the app requires a profile. Served
statically instead (GitHub Pages), the call fails and the app runs exactly as
it did before, with no account and no network calls.

## Safety behaviour worth knowing

- **Nobody can message you until you accept.** A first contact is one
  introduction, capped at 300 characters. Nothing else can be sent until the
  recipient accepts it.
- **Nothing about people is open to non-members.** The dispatcher refuses every
  `/api/` route that is not in `OPEN_API` until `store.isMember` is true, so a
  new route is closed unless someone opens it. See [Joining](#joining).
- **3 introductions a week**, at least 80 characters, each naming which of the
  other person's answers it replies to. Five conversations open at once. An
  introduction nobody answers closes after 7 days.
- **Hidden interests are never used for discovery.** An interest can shape your
  own results while being invisible to everyone else — which matters for the
  support and LGBTQ+ categories.
- **Reporting someone also blocks them.** Nobody should have to report a person
  and then keep hearing from them.
- **Blocking is mutual and immediate**: they vanish from your discovery, you
  vanish from theirs, and any existing connection is closed.

- **Strong alignment can skip the request step**: 3+ shared visible interests,
  the same city, and both people verified. Every leg is checked server-side, the
  recipient can turn it off with `openToDirect`, and blocking still wins. See
  `DIRECT_RULE` in `server/app.js`.
- **Contacting anyone requires a verified email.** The finder does not.

Limits and the alignment rule are configurable — see `DEFAULT_LIMITS` and
`DIRECT_RULE` in `server/app.js`.

## Circles

A circle is a small, vetted, local group with one group chat. The order is
fixed: talk, then decide to meet. Four things enforce it.

**Joining is an application, not a click.** Every circle has a question its
host wrote, and you answer it in 40 characters or more. The host can let you in
outright; failing that, two existing members seconding you carries it. Circles
are local — applying requires the same city as the circle.

**Trust tiers** (`trustOf` in `server/app.js`), which a circle sets a floor on:

| Tier | Name | Earned by |
|---|---|---|
| 0 | New here | an account, and nothing else |
| 1 | Verified | a confirmed email address |
| 2 | Introduced | tier 1, plus a city, three interests and the written answers from joining |
| 3 | Vouched for | tier 2, plus two people who have talked with you in a circle |

Starting a circle needs tier 2. A vouch is only possible between members of the
same circle, and only once the person has actually said something in it, which
is what stops it becoming a follow button.

**The readiness gate** (`READY_RULE`). Nobody — host included — can propose a
meetup until the circle has had a real conversation:

- three people in it,
- twenty messages,
- from at least three different people, and from `minVoices` (60%) of the circle
  once 60% of it is more than three,
- across two separate days,
- with no single person accounting for more than `maxShare` (50%) of the
  messages.

`POST /api/circles/:id/meetups` returns 409 with exactly what is missing until
all five are met. The front end draws the same five as a checklist, so the gate
is visible rather than a disabled button.

The last two are from Woolley, Chabris, Pentland, Hashmi & Malone (2010), who
found a group's collective intelligence predicted by the equality of
conversational turn-taking rather than by the ability of its members. The first
three checks could not tell a conversation from a broadcast: twenty messages
from three of eight people passed, and so did twenty messages where one person
wrote seventeen. `circleStats` returns `loudest` (the largest per-sender count)
and `readiness` turns it into a percentage. It is the only check expressed as a
ceiling: checks carry either `need` (a floor) or `max`, and the only part of the
gate a circle can fail by talking more.

**The ceiling** (`DRIFT_RULE`). The floor above stops cold meetings; this stops
the opposite failure. Ramirez & Zhang (2007) found that late online-to-offline
switches produce worse outcomes than never meeting at all. `circles.ready_at`
is stamped the first time a circle passes the gate, and the clock runs from
whichever is later, that or the last occurrence:

| Days ready and unmet | `drift.stage` | What happens |
|---|---|---|
| a confirmed meetup is in the future | `planned` | clock stopped |
| 0–13 | `ok` | nothing |
| 14–27 | `nudge` | the circle is told it is time |
| 28+ | `drifting` | named as avoidance, **and `POST /prompt` returns 409** |

Refusing the icebreaker is deliberate: posting another question to a circle
that has been able to meet for a month is the avoidance, not the cure. It is
checked before the twelve-hour prompt limit, so the person gets the useful
refusal rather than "wait twelve hours".

**Hours, not messages** (`HALL`). Hall (2018): ~50 hours together to a casual
friend, 90 to a friend, 200+ to a close friend. `meetup_occurrences` is the
ledger and `attendance` is the record; hours are banked only when someone says
they were there (`POST /api/occurrences/:id/attended`). An occurrence counts
towards the *circle's* hours only once two people have confirmed, so one person
claiming a meetup nobody attended does nothing.

**Repeating** (`CADENCES`: weekly, fortnightly, monthly). A recurring meetup row
is always the *next* occurrence. When its end time passes, `rollCircle` files an
occurrence, clears the RSVPs and advances the date; a one-off becomes `done`
instead. Rolling is lazy — it happens when a member looks at the circle.

**A meetup is a proposal until a quorum says yes.** Quorum is
`max(2, ceil(members / 3))`. Enough yes RSVPs flips it to `on` automatically; it
never happens because one person pushed. A proposal can be anchored to a
hand-checked listing from the finder's own city data, so "do something" names a
real place. Every meetup card carries the first-meetup checklist from
`FYC.MEETUP_SAFETY`.

**A yes carries a plan** (`INTENTION`, `PLAN_ASK`). Gollwitzer & Sheeran (2006),
meta-analysing 94 studies, found that naming when, where and how you will act
moves people from intending to doing with a medium-to-large effect. A yes is
exactly a bare intention, and the quorum means others are relying on it, so
`POST /api/meetups/:id/rsvp` requires `plan` of 12 characters or more when
`answer` is `yes` — and nothing at all for `maybe` or `no`. Proposing counts as
your yes, so `POST /api/circles/:id/meetups` requires one too. The plan lives on
the RSVP row, is returned only to its author as `myPlan`, and is deleted with
the RSVP when a recurring meetup rolls on: each date needs its own cue.

**Questions that escalate as the circle earns them** (`PROMPT_SETS`,
`DISCLOSURE`). Aron et al. (1997) produced more closeness between strangers in
45 minutes than small talk ever does, by walking them up three sets of
increasingly personal questions — the escalation is the mechanism. Reis &
Shaver's intimacy model supplies the condition: disclosure only builds closeness
when somebody responds to it. So `FYC.PROMPT_SETS` has three sets (Easy,
Personal, Real) and a circle opens the next one by answering two questions at
its current level, where "answered" means two or more different people replied
before the next question went up (`promptRuns` in `db.js`). A question nobody
answers buys nothing, and a circle cannot reach the deep end by waiting.
`POST /api/circles/:id/prompt` draws from the earned set and reports
`disclosure` back.

**And when nobody replies, the rest of the circle hears about it.**
`lastUnanswered` finds the case the model warns about: someone answered the
question, nobody said anything back, and the person who went first is worse off
than if they had said nothing. After `respondAfterHours` (4) it appears on the
circle as `respond` — for everyone **except** the person it happened to. Telling
them nobody replied would be the one genuinely cruel thing the app could do.

**The question is handed to whoever has gone quiet** (`QUIET`, `quietMembers`).
Preece, Nonnecke & Andrews (2004) asked people in online communities why they
read without posting: not indifference, but having nothing to add yet, not
wanting to intrude, and never having been asked anything. So
`POST /api/circles/:id/prompt` picks up to `invite` (2) members who have said
nothing for `quietHours` (48) and joined more than `graceHours` (24) ago,
quietest first, and stores their ids on the message's `invites` column. Excluded:
whoever pressed the button, and anyone named on the previous question
(`lastInvites`) — nobody is spotlit twice running. `GET /messages` resolves the
ids to names as `invited` and the raw column never leaves the server. The
question itself still comes from the fixed list; this only records who it was
handed to. It is also what gets a circle past the turn-taking half of the gate.

**What the circle says it is** (`WANTS`, `story`). Campbell (1958) called it
entitativity; Lickel, Hamilton et al. (2000) identified the features behind the
perception — interaction, shared goals, duration, importance to the members —
and Postmes, Spears, Lee & Novak (2005) found an identity induced from members'
own contributions held more strongly than one deduced from a label handed down.
`POST /api/circles/:id/wants` stores one line per membership (8–140 characters,
empty clears it), returned to other members as `wants`. The circle view's
`story` carries `since`, `days`, `occurrences` and `regulars` — who has
attended every single occurrence, from `regulars` in `db.js`, which needs at
least two before anyone counts as one. `story` is computed only for members and
only when `viewCircle` is called with `deep`, so a list of sixty circles does
not pay for it.

**Bonds, not just a shared subject** (`BOND`, `sideThread`). Ren, Kraut &
Kiesler (2007) separate identity-based attachment (to the group and its
subject) from bond-based attachment (to the particular people in it). One group
thread can only build the first, and the second is what survives the group
going quiet. Two things make the second possible: the member list shows what any
two people both picked (`sharedInterests`, visible interests on both sides
only), and `POST /api/circles/:id/threads` opens a one-to-one conversation with
someone from the circle. The door is narrow — you have both already spoken
there, which is what stops it being a cold DM — and the thread is an ordinary
accepted connection, so it lands in Messages under the same blocking, reporting
and daily caps as everything else. `openToDirect` is still respected.

Circles are capped at 4–8 people, 6 by default (`CAP_RANGE`); past the cap an
application is waitlisted rather than refused. The ceiling was 12 and came down
on the strength of Fay, Garrod & Carletta (2000) — the same discussion task held
a dialogue in groups of five and collapsed into serial monologue in groups of
ten — and Dunbar, Duncan & Nettle (1995), who found conversations fragmenting
past about four people. `createApp` calls `store.lowerCaps(CAP_RANGE.max)` once
at startup, which brings existing circles under the new ceiling without removing
anyone: a circle with ten members keeps `cap` 10 and loses only its empty
seats. A non-member sees a circle's name, city,
description, joining question, size and liveliness — never the conversation,
never the member list, and not how deep its questions have got. Questions come
from `FYC.PROMPT_SETS` in `src/data/core.js`, shared with the front end so
nobody can post an invented one, rate-limited to one per circle per twelve
hours.

### Endpoints

```
GET    /api/circles                      discovery, ranked; your circles; your trust
POST   /api/circles                      start one (tier 2+)
GET    /api/circles/:id                  detail — shopfront, or everything if you are in it
PATCH  /api/circles/:id                  host edits
POST   /api/circles/:id/close            stop new people joining
POST   /api/circles/:id/apply            a written answer
DELETE /api/circles/:id/apply            withdraw
POST   /api/circles/:id/applications/:a/(approve|decline|second)
POST   /api/circles/:id/leave
DELETE /api/circles/:id/members/:uid     host removes someone
GET    /api/circles/:id/messages?since=  members only; prompts carry `invited`
POST   /api/circles/:id/messages
POST   /api/circles/:id/read             move the unread marker
POST   /api/circles/:id/prompt           the next question, from the set you have earned
POST   /api/circles/:id/threads          one-to-one, if you have both spoken here
POST   /api/circles/:id/wants            your line on what you came for; '' clears it
POST   /api/circles/:id/vouch
POST   /api/circles/:id/meetups          409 until the circle is ready; needs a plan
POST   /api/meetups/:id/rsvp             yes | maybe | no; a yes needs a plan
POST   /api/meetups/:id/cancel           proposer or host
POST   /api/occurrences/:id/attended     were you there? the only thing that banks hours
GET    /api/unread                       every badge in the header, in one call
```

## Buddies

An accountability buddy is one other person holding you to one first step: a
place from your Saved list, a day, and an if-then plan (the same `INTENTION`
rule a meetup yes follows). After the day, each side says once whether they
went, with an optional line, and the other sees it. Harkin et al. (2016) and
Wing & Jeffery (1999) are the reasons; `BUDDY` in `server/app.js` holds the
numbers.

- **Match**: same city (the place's), places sharing an interest, oldest
  waiter first. Both sides verified. Lapses a day past its own date.
- **Invite**: a link with a 24-byte token in the `#fragment`, stored only as
  SHA-256, single-use, a week. The sender must be verified; the friend needs
  only an account.
- **Circle**: someone you have both spoken with in a circle you share. Both
  verified, and it counts against the day's new conversations.
- **Local** (2026-12-15): a newcomer asks someone who offered to welcome
  people new to the place's city (`users.welcomer`, the time they offered, 0
  when not). The server picks one: in the same city (both read by `cityKey`
  against the curated cities, so a welcomer in "Oakland" is in "San Francisco
  Bay Area"; elsewhere the words before a comma), vetted, `pairable`, with
  fewer than `BUDDY.maxWelcomes` (2) open welcomes and room under their own
  cap; most interests shared with the place first, then fewest open welcomes,
  then whoever offered longest. Created `asked`, like a circle ask, and
  accepted through the same `/accept`. The newcomer is not told who until it
  is accepted (`them` is null on their side until `paired_at`), nor who said
  no. With nobody free, the start answers 409 with `noLocal: true`. Counts
  against the day's new conversations. Offering is `PATCH /api/me
  { welcomer: true, yearHere: true }`: the year is the person's word, which
  nothing here can check; the LinkedIn and selfie (`needs.welcome`) and a
  city on the profile are checked. `{ welcomer: false }` stops it, and so
  does a `city` that `cityKey` reads as somewhere else, or blank; a pact
  already accepted carries on. `GET /api/buddies` says, as
  `welcomer.findable`, whether an ask could reach them today (a selfie past
  30 days leaves the offer on and stops the asks). The export leaves the
  welcomer's name out of a newcomer's pact until a yes, as the card does.

Three on the go per person (a pact where both went no longer counts), five
started a day, a day at most 90 days out. An ask lapses after a week, and
after a no the same two are not paired again for 30 days. A check-in is said
once; a miss gets a new day through `/again`. `/end` works only on something
still going.
Pairing opens (or reuses) an accepted inbox conversation; a block or a
declined introduction means two people are never paired, and a block ends any
pact between them. Every pact route answers 404 to anyone not in the pact.

```
GET    /api/buddies                    your pacts, from your side; needsMe for the dot
GET    /api/buddies/candidates         circle members you could ask
GET    /api/buddies/local?city=        { free }: is a local welcomer free there, yes or no only; 30 an hour
POST   /api/buddies                    via match | invite | circle | local, with a place, a day, a plan
POST   /api/buddies/invite             what a link is for, before anyone signs in (no plan)
POST   /api/buddies/join               accept a link with your own place, day and plan
POST   /api/buddies/:id/accept         accept a circle or local ask, likewise
POST   /api/buddies/:id/decline
POST   /api/buddies/:id/checkin        { went: true|false, note }
POST   /api/buddies/:id/again          a new day and plan after a miss
POST   /api/buddies/:id/link           a fresh invite link; the old one stops working
POST   /api/buddies/:id/end            step back, call it off, or dismiss
```

`GET /api/unread` carries `buddies`: asks waiting on you, and your own days gone
with no answer. A buddy checking in is not counted.

### Joining

```
GET    /api/join                       what is left (needs, meetNeeds) and what has been answered
POST   /api/join                       any of { hoping, bring, free: [ids], agree: true }
POST   /api/threads/:id/close          close a conversation; readable for 14 days
POST   /api/occurrences/:id/attended   { attended, missing: [user ids] }
GET    /api/people/:id/photo           a member's photo, or 204
```

A member has a confirmed email, a linked LinkedIn account, a city, the three
answers and the ground rules. It is worked out from those each time (`MEMBER`
in `db.js`), never stored, so unlinking LinkedIn ends it at once. Everyone else
gets 403 `{ needs, stage: 'join' }`. Saying yes to a meetup, proposing one and
having a buddy also need the selfie and the personality answers: 403
`{ needs, stage: 'meet' }`. Two missed meetups in 90 days rest both for 30:
403 `{ restUntil }`. The questions and what counts as an answer are in
`joining.js`; the numbers are `LIMITS` and `TURNING_UP` in `app.js`.

### Vetting

Every pact asks the same of everyone in it, friends answering a link included:
a LinkedIn account linked through LinkedIn's sign-in, a selfie taken live
in a pose this server picked, under 30 days old, and the twenty Mini-IPIP
answers. An invite or a circle ask
needs them before it starts. A match does not: it is created waiting, and is
only paired once both sides are vetted, either by the other side's search or
by `pairWaiting`, which runs when a selfie is saved and when LinkedIn comes
back linked. `GET /api/vetting` says what is left as `needs.pair`. A match
goes to the fitting waiter whose Big Five is nearest, and on a tie to the
oldest.
Refusals are 403 with `needs: [...]`. A waiting pact of yours carries
`nearby`: 1 if a vetted person fits it now, else 0. Never how many, never who.
`GET /api/buddies` retries pairing your waiting matches on every load. Once paired, each sees
the other's selfie, its pose, and their LinkedIn name and photo, through the
pact. Once both days have gone (or both have said how it went), each is asked once,
privately, whether anything felt off; a yes is a `buddy-concern` report, and
two different people with open ones, each from a pact with that person, pause
that account's buddies. `POST /api/reports` refuses that reason. The other
side is re-checked when a link is joined or an ask accepted. Photos are served
only while the pact is on and not both gone. An unlinked LinkedIn (or one
whose account was deleted) is held for 30 days, a year if its owner was
paused, before another account can link it (`linkedin_released`). `VET`, `POSES` and `BIG_FIVE` in `server/app.js`
hold the rules.

```
GET    /api/vetting                    what is done, what each way still needs, the twenty items
POST   /api/vetting/pose               a pose for the next selfie (one photo, ten minutes)
POST   /api/vetting/selfie             { pose, image: data:image/jpeg;base64,... } (200 KB max)
POST   /api/vetting/selfie/delete
GET    /api/vetting/photo/selfie|linkedin   your own
POST   /api/vetting/bigfive            { answers: [20 × 1..5] }
GET    /api/vetting/linkedin/start     redirect to LinkedIn; sets li_flow
GET    /api/vetting/linkedin/callback  LinkedIn sends you back here
POST   /api/vetting/linkedin/unlink
GET    /api/buddies/:id/photo/selfie|linkedin   the other person's, while the pact is on
POST   /api/buddies/:id/check          { off: true|false, note }  once, after the day
```

| Variable | What it does |
|---|---|
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | Your LinkedIn app (product: Sign In with LinkedIn using OpenID Connect). Both or neither |
| `LINKEDIN_REDIRECT_URI` | Defaults to `PUBLIC_URL` + `/api/vetting/linkedin/callback`, which is what to register with LinkedIn. With `SECURE=1` it has to be exactly that |
| `LINKEDIN_FAKE=1` | Development only: this server plays LinkedIn. Refused with `SECURE=1` |
| `DATA_KEY` | 32 bytes, base64: the key photos are encrypted with. Unset, `server/data/data.key` is made on first run |

## Mail

`server/mail.js` has one interface and two transports. The default, `file`,
writes to the console and `server/data/outbox/`, which is enough to run and
test the whole verification flow with no provider. `MAIL_TRANSPORT=resend`
sends through [Resend](https://resend.com)'s HTTP API with the built-in
`fetch`, with `RESEND_API_KEY` and `MAIL_FROM`; still nothing to install. A
failed send answers the person with a plain 502 and logs Resend's reason, with
their address taken out of it. Another provider is another transport in that
file.

The link in the email is built from `PUBLIC_URL`. Without it (a developer's
machine) it falls back to the request's `Host` header. That header is written
by the caller, so with `SECURE=1` the server will not start without
`PUBLIC_URL`.

## Production settings

`npm run preflight` checks every setting a deployment needs and lists what is
wrong. With `SECURE=1` the server runs the same check at startup and refuses to
start on an error. The list, and the deployment it belongs to, is in
[DEPLOY.md](../DEPLOY.md).

## Passwords

scrypt (N=16384) with a per-user random salt, compared with
`timingSafeEqual`. Sessions are 32 random bytes in an httpOnly, SameSite=Strict
cookie, and mutations additionally check the Origin header.

An email address is optional. A confirmed one can reset a forgotten password
(`POST /api/reset`, then `/api/reset/finish`): the link works once, for an
hour, only its hash is stored, and using it ends every session. The answer
never says whether an address has an account. Moving a confirmed address takes
the current password. Without a confirmed address, a forgotten password still
means a new account.

With a confirmed address, someone can also ask to be emailed when something is
waiting (`PATCH /api/me {"notify": true}`, off by default). Every five minutes
the server looks for people who have been away ten minutes with something
unseen, and sends counts only, at most once a day until they come back.

## Tests

```bash
node tests/run-server-tests.js
node tests/run-join-tests.js
```

Around 680 assertions covering signup and sign-in, session isolation, interest
visibility, the request/accept/message flow, outsiders being kept out of other
people's threads, blocking, reporting, rate limits, the full circle lifecycle
(trust tiers, written applications, member seconding, the readiness gate,
quorum, vouching, caps and waitlists, host tools), the drift clock and its
refusal of icebreakers, the hours ledger, recurring meetups rolling forward,
the escalating question sets refusing to advance on an unanswered question, the
responsiveness nudge staying hidden from the person it is about, the one-to-one
thread gate in both directions, if-then plans being required on a yes and
visible to nobody else, the turn-taking check holding the gate shut on a circle
where one person wrote most of it, a question being handed by name to the member
who has never spoken (and never to whoever asked for it, or the same person
twice running), what a circle says it is for staying inside it, the ceiling
coming down to eight without removing anyone, an unread badge that counts only
circles the list will show and a read marker clamped to a message that exists,
a request body cut at any byte
offset arriving intact, the signup and login limits counting against the
visitor's address rather than the reverse proxy's, a buddy pact by all three
routes (matching only across a shared interest in one city, a hashed
single-use invite link, a circle ask only between people who have both spoken,
check-ins, a new day after a miss, lapsing, blocks ending a pact, the ceiling
of three, and the export), and that the server will not
serve its own source or escape the project directory.

Two things are relaxed, both because a circle's whole life happens in
milliseconds there: the "two separate days" rung of the readiness gate, via
`createApp({ ready: { minDays: 1 } })`, and the four-hour grace period before
anyone is told nobody replied, via `disclosure: { respondAfterHours: 0 }`. The
other four rungs, and everything else, are tested at their real values. The
twelve-hour gap between questions, the 48-hour quiet window and the 24-hour
grace period for a new member are all real, and the tests work around them by
winding the message clock and the join dates back rather than switching the
rules off.
