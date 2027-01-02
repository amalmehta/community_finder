# Prompt log

Every prompt given in each working session, word for word and in order, with a
line on what it led to. Secrets, keys and personal data are redacted.

This log starts the day it was created. The sessions before it — the original
build, the circles work and the three rounds of group-dynamics reading — are
not here, and their record is the commit history and the changelog at the
bottom of the project brief.

---

## 2026-11-19 — find fifteen improvements, and bring the docs up to standard

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> find 15 ways to improve this
>
> Bring it up to standard too, where it isn't already:
> - Add a visual to the README: Add a clear visual to the README: a screenshot
>   of it working, or a diagram of how it works.
> - Add a system design doc: Write docs/SYSTEM-DESIGN.md: the architecture with
>   a Mermaid diagram, each component's job, the main flows, where data lives,
>   key decisions and known limits.
> - Add instructions: Write docs/INSTRUCTIONS.md: how to set it up, run it and
>   use it, checked by following the steps. Link it from the README.
> - Add a file structure doc: Write docs/FILE-STRUCTURE.md: what's where in this
>   repo, one line per file or folder that matters. Link it from the README.
>
> How to go about it:
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG line
>   if the project keeps one.

Led to: a read of the whole codebase and three parallel reviews (the server,
the circles and social UI, and the tests and data). Fifteen defects were ranked
and presented, eight of them reproduced against a running server before being
reported.

Then four questions, answered through the question widget:

> **How much should I build in this pass?**
> → All 15 plus the small fixes

> **README.md is 802 lines with no screenshot or diagram — the research shape
> rather than the product shape your spec asks for. How should I handle it?**
> → Cut it down, move the rest to docs/

> **Denver has exactly one hand-picked listing for 17 of its 32 interests, so
> those chips can only ever show one group. What should I do?**
> → Add a test floor only

> **Everything on this branch is unpublished — the live site has no Circles and
> 10 of the 13 cities. What should I do at the end?**
> → Commit and push, you merge

Led to: the whole of the change described in the changelog entry for this date
— eight server defects, the client defects, the public-facing fixes, the
service worker, account export and deletion, the four documents, and the
screenshots. Both suites green at 9,532 and 458 assertions.

---

## 2026-11-19 — update via the meta doc: make it feel friendly, not vanilla

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> update via the meta doc
>
> How to go about it:
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG line
>   if the project keeps one.

Led to: a read of the brief and a diff of the meta doc since the project's
last update (Nov 9) to see which instructions were new for it.

> update the ui/ux to feel friendly not vanilla

Led to: screenshots of the current UI, and three mockups of the first
question — A, warm welcome; B, noticeboard; C, same quiet with a warmer
voice — then two questions through the question widget:

> **Which direction for making Community Finder feel friendly rather than
> vanilla?**
> → A · Warm welcome (Recommended)

> **When it feels vanilla to you, what's doing most of it?**
> → "grayyyyy", The look, Nothing moves, Empty space

Led to: the friendly pass. Cream ground and warm neutrals in both themes, a
terracotta pill button, rounded system type, six group hues on the chips and
listing badges, the guide in a speech bubble, an opening animation with a
reduced-motion fade, motion on chips and questions, and the first question
moved up from mid-screen. Tests updated to pin the new decisions, a
`friendly` group added, the README screenshots retaken, and "The look" in
docs/SYSTEM-DESIGN.md rewritten with a manual review checklist. Both suites
green at 9,556 and 458.

## 2026-12-10 — fifteen things to improve, mostly UI/UX

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> find 15 things to improve. esp ui.ux
>
> Bring it up to standard too, where it isn't already:
> - Commit 1 changed file: Review the uncommitted changes, group them into
>   sensible commits with clear messages, and commit them.
>
> How to go about it:
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG line
>   if the project keeps one.

Led to: the one uncommitted file (Shortcuts.md, in the main checkout on
`get-requests-carry-no-body`) committed on its own. Then a walk through the
app as a new visitor — desktop, phone and dark mode — checked against the
decisions the suite already pins (no reasons list on a result, no printed
question count), and fifteen fixes: honest intake copy, no Skip on the city,
city suggestions, a visible pick-three limit, no focus ring on question
headings, Undo for Start over and for Remove, "What it involves" on saved
places, link-buttons without underlines, a moss Saved state, the phone step
actions, no sideways jump or stray page scroll, the feedback pill off the
phone list, no empty feedback, and the account-deletion password asked in a
masked field rather than `window.prompt()`. Found on the way: a reload on You
showed no sign-in card. A `the fifteen` test group pins them; both suites green
at 9,590 and 458. Listed in docs/SYSTEM-DESIGN.md under "Small things a first
visit trips on", with a manual checklist.

## 2026-12-13 — accountability buddies

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> Community finder should help create accountability buddies
>
> How to go about it:
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG line
>   if the project keeps one.

Led to: a read of the brief, the docs and the server, Saved tab and circle
code, and one push-back — the obvious version, two strangers nagging each
other about habits, fights the brief's calm rule and drifts from what the app
is for, and matching on one exact place would rarely find anybody. Then four
questions, answered through the question widget:

> **What should an accountability buddy hold you to in Community Finder?**
> → A saved place (Recommended)

> **Who should the buddy be?**
> → Matched in my city (Recommended), A friend I invite, Someone from my circle

> **What does the accountability itself look like?**
> → One date, one check-in (Recommended)

> **When it's built and tested, how should it land?**
> → Commit and push, I merge (Recommended)

Led to: buddy pacts on the server (`buddies`, `buddy_sides`, eleven routes,
`BUDDY` limits, export and the badge count), `src/buddies.js` drawing them into
each saved card and the head of the Saved tab, an invite link whose token
rides in the URL fragment and is stored hashed, and a test group in each suite.
Walked through in the browser as both sides of a match, a friend opening a
link signed out, and a circle ask, in light, dark and at phone width. Then a
fresh reviewer read the diff and found eight defects — a finished pact still
holding a slot, an ask that never lapsed, a no that could be re-asked at once,
a check-in that could be rewritten, a second end rewriting who stepped back,
an update lost while typing, a silent error, and "verify your email" shown
while loading — all fixed and the server ones pinned by tests. Both suites
green at 9,615 and 549.

## 2026-12-14 — vetting a buddy

> "can you open this latest version?" then "should be a mac app. open that"

Rebuilt the Mac app from the branch and ran the branch's server on port 4000,
which the app looks for first.

> "there should also be more verification, like upload a current selfie + social account (like linkedin) so that it is safe."

> **How should the social account be proven?** → Sign in with LinkedIn (Recommended)
> **Who sees the selfie, and for how long?** → Buddy, once paired (Recommended)
> **Who has to do it?** → Everyone

> "find 3 more ways to make it more vetted. it should also include personality questions"

Researched: LinkedIn's OpenID Connect docs (it warns the product does not
verify identity; PKCE is documented only for native apps), Tinder's and
Bumble's photo verification (Bumble's random pose), Couchsurfing's references
and private safety feedback, the IPIP's public-domain terms, and the evidence
on personality similarity and friendship (weak). Offered four ways with the
evidence for each.

> **Which extra vetting?** → Pose-matched selfie, Private after-meeting check
> **How should the personality questions be used?** → Big Five, used to match ("big 5, not buddy")

Led to: `src/vetting.js`; LinkedIn sign-in as a confidential client with its
own `SameSite=Lax` cookie binding the round trip to the browser that started
it; a live selfie in a pose the server picks; the Mini-IPIP scored on the
server and used to rank matches; photos encrypted at rest; a private question
after the day that files a `buddy-concern` report, with two from different
people pausing an account; the Mac app given the camera and LinkedIn's pages.
Checked in the browser end to end, with a drawn test pattern standing in for
the camera because the pane blocks it. Suites green at 9,640 and 649.


Then a fresh reviewer read the vetting change and reproduced eight defects
against it: any two accounts could pause anyone by filing a report with the
concern's reason; a pact where both went kept showing the other person's
current photos; a paused person could unlink LinkedIn and link it to a new
account; the private question opened on one person's own "I went"; an inviter
or asker who had since dropped their checks could still be paired; a selfie
retaken mid-pact, or under a pact nobody ended, outlived its rules; a waiter's
stale selfie still matched; and two accounts linking one LinkedIn at once got
a 500. Plus smaller ones: a camera stream left running if cancelled during the
permission prompt, a stale pose, sign-out not dropping a LinkedIn sign-in in
progress, a key-file race, and a pact's number cut off a long note. All fixed;
the server ones pinned by a new test group. Suites green at 9,642 and 676.

## 2026-12-15 — a full UI/UX revamp, baselined on Timeleft and 222

> open the mac app

> this needs a full blown ui/ux revamp

> look at classical apps for the baseline (timeleft, 222), then make it even
> better

Read how Timeleft and 222 pace strangers into a first meeting, and what their
users praise and complain about. Then three mockups (Paper & ink, Warm
companion, Field notes) on one page, and two questions:

> **Which direction?** → C · Field notes (Recommended)
> **How far should it go?** → Look + layout + flows (Recommended)

Led to: four sections (Home, Find, People, You) with a sidebar from 900px;
Home opening on one sentence about what is next, each buddy pact as its own
card with a line on why the two of you were paired, and saved places as a
grid; Circles, Chats and Everyone behind one People bar; quiet dots instead of
tab counts; terracotta kept for the one filled button and a muted blue for
where you are; a system serif for screen titles and for what people wrote;
the twenty personality questions in four parts of five; You laid out as
settings, with the buddy checks at a glance. Found on the way: Back blanked
the title of whichever screen it restored. Server and data unchanged. The
tests that pinned the old look were moved to the new one, and a `field notes`
group was added. README screenshots retaken.

Then a fresh reviewer read the change and found: signed out, Back could land
on Chats; two filled buttons on Home (Message on every pact before the day,
and again once "Been already" opened I went); an ended pact waiting on its
private question blocked starting another buddy for the place; focus lost in
the People bar and between the parts of the questions; Find's detail pane
squeezed to 228px at 900px by the sidebar; a fixed aria-controls on People;
and three docs lines still naming the old tabs. All fixed and pinned. Suites
green at 9,711 and 676.

## 2026-12-15 — one outing: rethinking the flow, Apple-native

> add that taste-profile line

> open the PR

> yes, update the PR description

> update the PR title too

> still not good enough. ask away

> **Which part feels off?** → Both (app + PR text)
> **What's off?** → Still looks generic, Too much text, Home doesn't pull me
> in, Flows take too many steps
> **How far?** → Rethink the product flow
> **Benchmark?** → Apple-native polish

Three journeys mocked up as phone and Mac screens on one page (A · one outing,
B · a weekly digest, C · a feed of people), then:

> **Which journey?** → A · One outing (Recommended)
> **Type?** → Go fully native (Recommended)
> **Three-screen start?** → Yes, 3 screens (Recommended)

Led to: a start of three questions (city, six tiles, when free) and straight
to **Up next**, which opens on one card: the best place to start with *Go
with a buddy* filled and *Go on my own* plain, and three more as rows; the
other seventeen questions behind *Tune my suggestions* on You. *Who comes
with you?* as one sheet of three rows, a day, a one-line plan and one line on
the checks. On the server, a match no longer waits on the checks to start:
it queues, pairs nobody until both sides are vetted, and pairs on the spot
when the checks are finished; the Big Five became optional. A pact is a hero
card with both faces on the place's picture and its details folded. Saved
places became a grouped list. Home → Up next, Find → Explore. SF Pro
everywhere, the serif and the blue gone, one terracotta tint, the
grouped-list grey ground with white cells, no shadows, true black in the
dark. The look tests were moved to it and a `one outing` group added on each
side. README screenshots retaken.

Then a fresh reviewer read the change and found twelve things: *Change
answers* after the start skipped straight to Up next; two filled buttons
when an ask, an invite or the checks sat above the card; Escape under the
sheet could navigate Explore instead; "then you are paired" with nobody
there; a match kept apart by a block or a pause never retried once it
lifted; pairing not in one transaction; *More like this* leading nowhere
mid-tuning; focus lost when the sheet closed; the card always naming the
first step; dead CSS and code; `nearby` as a count anyone could probe; and
two docs lines. All fixed, and the server ones pinned (a lifted block now
pairs on the next load). Suites green at 9,753 and 701.

---

## 2026-12-15 — tabs on the side

> something is just wrong with the entire layout. structurally it should have
> tabs on the side

The window being looked at was an old copy of the Mac app, built on Nov 19
from another branch, with tabs across the top, and blank because its server
had stopped. This branch already had the sidebar from 900px, but between
721px and 900px (a narrow Mac window, a tablet) it still fell back to tabs
across the top. Led to: the sidebar from 721px, 188px wide below 1200px; the
bottom bar on a phone unchanged; no width with top tabs. Layout tests moved
to the new breakpoint.

---

## 2026-12-15 — a first triage for people new to a city

> this should be like a first triage for folks moving to a city for the
> first time. a way to help folks

Asked back, four questions, answered:

> **Scope?** → People first, setup light
> **Who for?** → Moved for work, alone · Students and grads · From another country · Couples and families
> **Triage?** → Size up, then one step
> **Helpers?** → Yes, a local welcomer

Led to: two questions in the start, *How long have you been there?* and
*Which of these is you?*, and the tiles asking *What do you miss doing, or
want to start?* (four screens; *when* moved to tuning). The answers ride on
the profile, add only the interests a situation brings (languages from
abroad, parents with kids), and pull towards easy, newcomer-friendly places
through a bounded bonus in the matcher rather than through the interests,
after a first cut put *New in town* above what people had picked. Up next's
card says why this place first in the person's own terms, using only what is
true of the place. *Your first week*, under it, lists government pages for
the first six months in the thirteen US cities. And *A local who knows the
city*: locals offer on You, a newcomer asks from the sheet, the server picks
one, the name is shared only on a yes, two at a time each. A crash on an
unnamed ask's card was found in the browser and fixed.

---
## 2026-12-15 — production on one VPS

Started from another session, which relayed the request:

> i want to productionize this

Answers to the first batch of questions: one VPS with Docker; a subdomain of
amalmehta.com; never charge money; the user sets up and pays for the
LinkedIn OpenID app, email sending, off-site backups and uptime monitoring.
Then, on the audit and plan: build all eight items, with Resend for email.

Led to: `PUBLIC_URL`, so verification links stop coming from the `Host`
header the caller writes; a Resend transport over `fetch`; `server/preflight.js`
and `npm run preflight`, which a `SECURE=1` server runs at startup and refuses
to start on; `deploy/` with Compose, Caddy, `.env.example`, `up.sh` and an
encrypted off-site `backup.sh`; DEPLOY.md rewritten as the runbook; one line
on the privacy page naming Resend; a `production` test group. A fresh
reviewer then found five things that would have broken a real deploy (IPv6
visitors sharing one rate limit, `up.sh` failing for a user that is not uid
1000, a restore into a folder that did not exist yet, a decrypted copy left
where `git add` could take it, two spellings of the backup remote) and five
smaller ones; all fixed. Suites green at 9,818 and 800 after merging the sidebar change and the newcomer triage.

---
## 2026-12-19 — real dates, the build, a welcomer's terms, Denver

> 0, 5/10, 3/10

then, from the list that came back:

> a3 i1 i2 i3

Led to: `src/schedule.js` and `src/data/schedules.js`, a schedule for every
listing and a checked start time for 24, read from each organisation's own
page; dates on Up next and in a listing with Add to calendar, the buddy day
picker starting on a day the place runs; the Mac app opening calendar files;
the build on You, in the Mac window and in About, and `/build.json` on the
server; five things a welcomer can say they are up for, shown to the newcomer
with their name; five Denver listings. The research also found four listings
that look closed and four that moved, listed in the design doc. Suites green
at 11,456 and 813.

---
## 2026-12-19 — more dynamic and interactive

> i want it to feel way more dynamic / interactive

Asked which kinds; all four were chosen (live results, hands-on controls, a
city map, motion), and a real map loaded online over a drawn one.

Led to: `src/live.js`, the list so far beside the four questions, re-ranked
on every tap and every letter of the city; knobs on Explore (interests on and
off, a walking-in-alone slider, free-on days, cost) that re-rank in place and
say what moved; saved places reordered by drag or arrow keys, which sets what
Up next offers; view transitions between tabs and into a listing, rows that
slide, a count that ticks, dates redrawn at midnight, all off under Reduce
Motion; `src/map.js` and `src/data/places.js`, a map on Explore that asks
before it loads OpenStreetMap's tiles, with a pin for each listing that has
one place, its address from the organisation's own page. The address check
also found listings that closed, moved or whose domains now go elsewhere.

---
## 2026-12-19 — do it all

> do it all

Asked what "all" meant; all four were chosen: settle the listings left open,
pin more of the map, make the tile source switchable for launch, and merge
both PRs.

Led to: five closed listings replaced from each organisation's own site
(Jazz Attack, the Central Library IDEA Lab, RISE Comedy, Brooklyn Repair
Cafe, AuSOME, Seattle Community Network) and six corrected (PHIT, both bird
alliances, SF Civic Tech, the San Diego Track Club, ctrl-H); 198 of 309 listings on the map, up from 162, with
library systems pinned at their central branch and saying any branch works;
`src/data/tiles.js`, the one place the tile source is named, which the map,
both content policies and the production preflight read, and a "Map tiles"
runbook in DEPLOY.md. A provider account and key stay with you.


---

## 2026-12-20 — a personality quiz at the start, and circles with a mix of traits

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> personality quiz (based on big-5, mbti) should be asked at the beginning.
> groups should be formed with a complementary mix of traits (some
> overlapping, some different)
>
> How to go about it:
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG
>   line if the project keeps one.

Asked four things, and the recommendation was chosen for each: the Big Five
with four letters worked out from it (MBTI's scales are four Big Five traits,
McCrae & Costa 1989, and its items are proprietary), not separate MBTI
questions; circles ordered by how someone would fit, not formed by the
server; the twenty after the four questions, skippable; and members close on
agreeableness, conscientiousness and openness and mixed on extraversion and
emotional stability (Neuman, Wagner & Christiansen 1999).

Led to: `src/personality.js`, the Mini-IPIP shared by the browser and the
server, with what the answers add up to, how sure each trait is, the answer
that drove it, the four letters, and a fit score for a circle; the twenty in
four parts after the four questions, a result page, and a Personality card on
You; answers kept in the browser until **Send my answers** on Circles or in
the buddy checks; circles ranked as before with fit breaking ties, with one
line saying why and the same line for a host on each
application, only once three members have answered and never with anyone's
scores; `DELETE /api/vetting/bigfive` to take them back. Two test groups,
privacy page and docs updated.

---

## 2026-12-28 — a simple but attractive layout

> community_finder: update this existing project. It's already built, so change
> what's here rather than starting it again.
>
> What I want changed, in my words:
> needs to be a simple but attractive layout.
>
> - Read community_finder.md and follow its META-INSTRUCTIONS, then the README
>   and docs, and work the way the project already does.
> - Edit what's here in place. Before rewriting a file wholesale or deleting
>   anything, show me what would change and wait for my yes.
> - Keep the README and docs in step with what changes, and add a CHANGELOG
>   line if the project keeps one.

Answered with the prompt: the whole flow, because it is ugly, judged by eye.
Shown three mockups and asked twice: "A. Poster" and "Links on top" were
chosen.

Led to: `src/scenes.js`, fifteen drawn scenes with your city behind them; the
questions set on the sky; Up next as one picture and one button; Explore as a
wall of pictures and one place at a time; links on top in place of the
sidebar; white and fir green, with warnings in their own red; dark mode as
night. Look tests rewritten, a test group added, screenshots retaken.

---
## 2026-12-28 — what makes a great social connection

> find the latest research on what makes a great social connection and integrate that.

Led to: `src/connect.js`, a bounded lean towards places with the same faces, a
shared task and a small group, for people who want to meet people; "Meeting
people there" on a listing; a line on *Go again*; circles asking for a
follow-up question before your own answer; and "What makes a connection" in
the design doc, with each source and how strong it is.

---
## 2026-12-28 — people with similar goals

> this should help folks focusing on similar goals.

> and the survey should not be over-complicated

Asked what a goal is and where it should count: a specific one from a list, in
circles, buddy matching and places.

Led to: `src/goals.js`; one skippable tap at the end of the start; places that
suit the goal first; circles that can name one, with yours first; matches that
look for the same goal first; and what is sent, and when, in the privacy page.

---
## 2026-12-28 — something specific, in your own words

> also should allow the user to type in something specific about what they are looking for in a group (capped to a certain word limit)

Led to: `src/wish.js` and a field above the list on Explore, twenty words at
most; places that fit first, and a line saying what nothing here mentions.

---
## 2026-12-28 — the server, live

> deploy the server so circles and buddies work

Asked where to run it: Fly.io.

Led to: `fly.toml`, `deploy/fly.sh` and section 2 of DEPLOY.md.

---
## 2026-12-28 — listings that have closed or changed

> find 10 more ways to improve this

> Yes, start there

(to fixing the listings and adding a way to report bad ones)

Led to: "Report it on GitHub" on every place; two dead links and three moved
addresses fixed; Bike Austin rewritten to what it runs now; and a link checker
that sees past an incomplete certificate and reports redirect loops, wrong
certificates and links that lead to another domain.

---
## 2026-12-29 — buddies and communities, by size

> there should be diff modes. accountability buddies, communities (of diff sizes, max 6 for intimacy)

Led to: "How many of you?" at the top of People (a buddy, a small circle of 3 or
4, a full circle of 5 or 6); a size picked when starting a circle; and six as
the most any circle can hold, down from eight.

---
## 2026-12-31 — an address of its own

> it should just be called "communityfinder.com" nothing w my name

`communityfinder.com` belongs to another business, so: `communityfinder.app`.

Led to: that address in the page, the sitemap, the server and its emails, and
no more "Source" link on You.

> Where should reports about bad listings go? — Email me privately

Led to: "Report it" on a place is a box that emails the operator, in place of
the public GitHub issue that showed whose repository it is.

> Yes, redirect them

Led to: the older addresses forward to communityfinder.app, keeping the place a
link pointed at.

---
## 2027-01-01 — ten things to improve

> find 10 things to improve here

> Yes, start there

Led to: a link to a place, or to People, opens what it points at; feedback is
emailed to the operator; and so is word that a person has been reported.

> Yes, build those

Led to: a forgotten password can be reset through a confirmed address, and
anyone can ask for an email when something is waiting for them.

> the entire login page needs to be cleaned up /improved first

Led to: creating an account and signing in sit side by side on one short card,
with each rule under its field, mistakes said where they are, and the email
offered at sign-up rather than afterwards.

> it should not feel like a reddit or x where anonymous accounts meet by
> chance. the user needs to do enough onboarding stuff for the app to vet if
> they are serious etc

> there needs to be enough vetting so its not random, but not so much they dont
> want to sign up

> / for the interactions to carry weight

> Yes, build it

Led to: places stay open to anyone, and people do not. Seeing or writing to
members takes a confirmed email, LinkedIn, a city, three answers and the ground
rules; meeting takes a live selfie and the personality questions. Members see a
first name, a photo and those answers. Introductions are three a week and reply
to something the other person wrote, conversations are five at a time, and a
yes to a meetup is a promise.
