# Setting it up, running it, using it

Every command here was run on a clean checkout while this was being written.
Node 22 or later is the only requirement, and only for the server and the
tests — the finder itself needs nothing at all.

- [The fastest thing that works](#the-fastest-thing-that-works)
- [Running it properly](#running-it-properly)
- [With accounts, circles and messages](#with-accounts-circles-and-messages)
- [As a Mac app](#as-a-mac-app)
- [Using it](#using-it)
- [Checking it works](#checking-it-works)
- [Running one for other people](#running-one-for-other-people)
- [Changing the data](#changing-the-data)
- [When something is wrong](#when-something-is-wrong)

---

## The fastest thing that works

```bash
open index.html
```

That is genuinely it. No install, no build, no server. The 309 listings are
plain `<script>` tags rather than fetched JSON, so the page works straight off
the disk.

Two things do not work from `file://`, and neither matters for a look around: a
service worker cannot be registered, so there is no offline copy; and there is
no server, so there are no accounts, circles or messages.

## Running it properly

Over HTTP, which is what you want for the offline copy and anything that needs
a real origin:

```bash
npm start
```

Then open <http://localhost:4000>. The same command serves the static app and
the API — there is no separate front-end server.

To use a different port:

```bash
PORT=4100 npm start
```

## With accounts, circles and messages

`npm start` is already the full build. The database appears at
`server/data/community.db` on first run; nothing to create or migrate.

**To get to the social half you need a verified email address.** With no mail
provider configured — which is the default — the verification mail is written
to a file instead of being sent:

1. Open the app, go to **Circles**, and make an account (a username, a
   password, and whether you are eighteen; nothing else).
2. Go to **You**, put any address in the Email box, and press **Send
   verification link**.
3. Open the newest file in `server/data/outbox/` and click the link in it:

   ```bash
   ls -t server/data/outbox | head -1
   ```

4. You are now **Verified** (tier 1). Add your city and a couple of sentences
   about yourself on the You tab and you are **Introduced** (tier 2), which is
   what starting a circle needs.

To send real mail, implement a transport in `server/mail.js` and set
`MAIL_TRANSPORT` to its name. Nothing else changes.

### Running it in the background

```bash
npm run start:bg     # detached; pid and log in server/data/
npm run status
npm run log          # the last 40 lines
npm run stop
```

## As a Mac app

A real double-clickable `.app` with its own icon and Dock entry, with the whole
site bundled inside, so it works with no internet and no dev server.

```bash
npm run mac
open "mac/dist/community_finder.app"
```

It needs only the Xcode command line tools (`swiftc`, `iconutil`) — no npm, no
Electron. The result is about 1.9 MB, most of which is the icon and the 309
listings.

On launch it probes `http://127.0.0.1:4000/api/me` for two seconds. If a server
answers, it loads that and you get circles and messages; if not, it falls back
to the copy inside the bundle and runs as the finder alone. The title bar says
which. **View → Server…** (⌘,) points it somewhere else, including a deployed
instance, and **View → Reconnect to Server** (⇧⌘R) retries.

It is ad-hoc signed for local use, so moving it to another Mac means
right-click → Open the first time.

## Using it

### Finding somewhere to go

Five questions: where you are, how long you have been there (not moved yet,
under a month, a few months, over six months), which of these is you (you do
not know anyone there yet, moved for work, here to study, from another
country, with a partner or kids — any, or none), what you miss doing or want
to start (up to three tiles), and **Working towards something?**, one goal
from the few that go with those tiles. Tap it, or **Skip**. Five dots show
where you are.

A goal does three things. Places that suit it come up first. Circles near you
with the same goal are listed first and say **Your goal too**; starting a
circle, **Working towards** sets its goal. And asking for **Someone nearby**
looks first for someone with your goal, unless you untick the line that says
so. To change it, use **Change answers** on Explore.

For something the questions did not cover, type it in the field above the list
on Explore, in up to twenty words: *a small pottery class for beginners*. Places
that fit come first, and the line under it says what nothing here mentions.

Then twenty short personality statements, five at a time (**How would you
describe yourself?**), each answered from *Very inaccurate* to *Very
accurate*. **Skip these** goes straight on and is remembered. Answered, they
end on **What your answers add up to**: five traits, each a dot on a line,
what it leans to in words, how sure it is, and the statement that drove it;
then four letters worked out from them, labelled an approximation of the
Myers–Briggs, not the test. They stay in your browser. **Personality**, on
You, shows them again, **Answer again** reopens them and **Clear from this
device** forgets them. Backspace goes back a part; Enter goes on.

Then you land
on **Up next**, with one place to start: its first step, its day, a line on
why this one first when you are new, **Go with a buddy** and **Go on my own**
(or just **Save it** when no server is behind the app), and three more like
it.

Being new tips the choice towards places that are free, one-off, easy to walk
into alone and full of other newcomers — never past what you said you miss.
From another country adds language exchanges; with kids, family-friendly
places. In your first six months, and in one of the thirteen hand-picked
cities (all in the US), Up next also ends with **Your first week**: forwarding
your mail, a library card, your state ID or driver's license, registering to
vote, and health cover — plus the settling-in guide and a Social Security
number from abroad, and the school finder with kids. Each line is a government
page. Tick them as you go (the ticks stay in your browser, and nothing counts
them), or **Hide** the list.

**Tune my suggestions**, on You, asks the rest. Each of those decides what
comes next, so two people answering differently see different forms. A full
run is sixteen to twenty questions depending on what you say, and the bar
tells you where you are in *your* run rather than in a fixed twenty.

- **1–9** picks an option, **Enter** continues, **Backspace** goes back.
- The city field suggests the thirteen hand-picked cities as you type. Any
  other place works too; it gets the national directories instead.
- **Skip** is always there, on every question but the city.
- On a pick-up-to-three question the rest dim once three are chosen; unpick
  one to swap.
- **See results now** appears, while tuning, once there is enough to go on. It is remembered:
  reload and you land back on the results, not in the form.
- **Back** replays your earlier answers from scratch, so a changed answer
  leaves no residue, and coming back to a question prefills what you said.

Then: a wall of pictures, best fit first. The **arrow keys** walk it, **Enter**
opens a place, and **Escape** or the arrow on its picture goes back. Every listing carries the first step, what it
costs, what the commitment is, and what actually happens when you turn up.

The app has four sections: **Up next**, **Explore**, **People** and **You**
(along the top on a wide screen, along the bottom on a phone). **Up next**
opens on one card: your buddy if you have one, else the next place you saved,
else the best place to start. Your saved places are listed under it.
**Explore** is the full list. **People** holds **Circles**, **Chats** and
**Everyone**, switched by the bar under its title. A small dot on Up next or
People means something there is waiting on you; there are no counts.

**Save** (or **Go on my own**) puts something on Up next, under Saved, with a
four-step checklist: tap its row to open the steps. A saved
place follows the dataset, so a link fixed by the weekly checker reaches the
list you kept. **What it involves** on each saved place folds out the same
description and what-to-expect lines Explore shows. **Remove** and
**Start over** both leave an **Undo** line until you do something else.

A place has closed, or its details are wrong? **Report it**, at the foot of
the place, opens a box: say what is wrong and **Send**. It goes privately to
whoever runs the site, needs no account, and carries nothing you answered here.

### Circles

Three to six people in one city who share interests and one group chat. At the
top of **People**, **How many of you?** picks the kind: an **Accountability
buddy** (two of you, started from a saved place), a **Small circle** (3 or 4)
or a **Full circle** (5 or 6). Whoever starts a circle picks its exact size. You
talk; only once the circle has genuinely been a conversation does the app let
anyone propose doing something.

- **Applying is writing an answer**, not clicking a button. The host reads it;
  two existing members seconding you carries it without them.
- **The meetup button is locked** until three people have sent twenty messages
  across two days, from three different people, with nobody over half of it.
  The Plan tab's label counts it down.
- **A meetup is a proposal** until `max(2, ceil(members / 3))` people say yes,
  and a yes asks how you will get there. Only you ever see that plan.
- **Ordered by how you would fit in**, if you want: above the circles open to
  you, **Send my answers** sends your personality answers from the start.
  Circles still come in order of shared interests and how alive they are;
  among those otherwise level, the ones whose
  members are close to you on warmth, organisation and curiosity, and would be
  a mix of talkers and listeners and of temperaments with you in it, come
  first, with a line saying so. A circle needs three members who have sent
  theirs before it gets a line. A host sees the same kind of line on each
  application. **Remove my answers from the server** takes them back.

### Accountability buddies

Someone to hold you to one saved place. Needs an account and, for everything
but answering a friend's link, a confirmed email address. Everyone also does
the checks below, once, before they are paired.

- **Go with a buddy**, on the card at the top of Up next or on a saved place,
  opens **Who comes with you?**: **Someone nearby** (someone in the place's
  city after something with an interest in common), **A friend** (you send a
  link), **Someone from a circle** you have both spoken in, or **A local who
  knows the city** (below). Then a day (within three months) and how you will
  get there, and **Find my buddy**.
- **A local who knows the city** is someone who has lived there a year or
  more and offered to welcome people new to it. In your first months it is
  the way the sheet opens on, when someone is free; when nobody is, it says
  so. The ask goes to one local, picked by the server (most interests in
  common with the place, then whoever has fewest on the go), and you see who
  only once they say yes. They see you, your place and your plan. A no or a
  week without an answer just says the local could not this time; asking
  again goes to someone else.
- **Welcome a newcomer**, on You, is how you offer. Tick that you have lived
  in your city a year or more — nobody can check that, so it rests on your
  word — after the same checks as every buddy, which can be checked. At most
  two newcomers at a time, each yours to say yes or no to. **Stop offering**
  takes you out at once; anyone already going with you keeps you. Changing
  your city to somewhere else stops it too. If your selfie ages out, the card
  says nobody new is sent to you until you take another.
- A match starts at once. If you have not done the checks, the waiting card
  asks for them, and says whether someone nearby is looking too; finish them
  and you are paired on the spot if someone fits. A friend or a circle sees
  you straight away, so those ask for the checks first.
- Each pact is the card at the top of Up next: the place with your two faces
  on it, the day and your plan, and the one thing to do next. **Plans, and who
  {name} is** folds out both plans side by side, one line on why you were
  paired (the circle you share, the invite, or the city and interests you were
  matched on), and who they are.
- Your buddy sees the place, the day and the plan. Nothing else you have saved
  leaves the browser.
- Before your day the card's button is **Message**; if you have been early,
  **Been already? Say so** opens the check-in. Once your day has gone,
  **I went** and **I did not go** are there. Either is said once, with an
  optional line. A miss offers a new day. An ask from a circle waits a week
  for an answer. A small dot on Up next means something there is waiting on you.
- An invite link works once, for a week, and is shown only when it is made;
  **Make a new link** replaces it. Opening one lands on Up next, with a sign-up
  right there if you need one.
- Three pacts at most at once. **Step back**, in the fold, ends one; your
  buddy sees only that you did.

**The checks before a buddy.** **Do the checks** (or **Your buddy checks**)
opens them at the top of Up next. The You section lists where each one stands,
with **Review them** or **Finish them**:

- **Link LinkedIn.** You sign in on LinkedIn and come back. It shares your name
  and profile photo, nothing else. **Unlink** undoes it.
- **A live selfie.** **Open the camera**, do the pose it asks for, **Take it**,
  then **Use this**. Photos cannot be uploaded. A selfie lasts 30 days for
  starting pacts and is deleted when the last pact it was shown in ends.
- **Twenty personality questions**, optional, and only used for being
  matched with someone new: they pick who among the people nearby. In four
  parts of five. **Next** checks the part; **Back** keeps your
  answers. Nobody sees them. If you answered them at the start, **Send my
  answers** sends those instead; **Remove them** takes them back off the
  server.

Once paired, **Who they are**, in the card's fold, shows your buddy's selfie, the pose
they were asked for, and their LinkedIn name and photo. After your day, the
card asks privately whether anything felt off; **Something felt off** sends
your note to a moderator, never to them.

**For whoever runs the server.** Register an app at developer.linkedin.com,
add the product "Sign In with LinkedIn using OpenID Connect", set its redirect
URL to `https://<your host>/api/vetting/linkedin/callback`, and start the
server with `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and
`LINKEDIN_REDIRECT_URI` set. Until then nobody can be vetted. On your own
machine, `LINKEDIN_FAKE=1 npm start` plays LinkedIn's part (it refuses to run
with `SECURE=1`). Photos are encrypted with `DATA_KEY`, or with
`server/data/data.key` if that is unset: back the key up with the database.
Reports from the private question show up in `npm run moderate -- reports` as
`buddy-concern`; resolving them lifts a pause.

To try the match by hand, start the server with `LINKEDIN_FAKE=1`, make two
accounts in different browsers (or one in a private window), verify both
through `server/data/outbox/`, do the checks in each, save places in the same
city that share an interest, and ask for a match from each.

### Your data

Everything the finder knows is in your browser: the **You** tab shows what it
has learned from what you click, with buttons to pause or erase it. With an
account, the same tab has **Download everything** — a JSON file of everything
the server holds about you — and **Delete my account**, which opens a box on
the page asking for your password (masked) and cannot be undone.

## Checking it works

```bash
npm test
```

Around 9,640 assertions over the data and the pure engines, then 680 against a
real HTTP server on a throwaway database. Expect `0 failed` from both. They
take a few seconds and need no network.

```bash
npm run links
```

Fetches every URL in the dataset — 389 of them — and reports anything broken.
Expect **0 broken**. It also reports an "unverifiable" bucket, around 46 on the
last run: sites that answer 403 to anything that looks automated, sit behind a
virtual queue, or are intercepted by a corporate TLS proxy. Those are not dead
links. Pass `--all` to check the national directories too.

A single run can also throw up a transient 500 or a DNS blip. Re-run it before
changing a listing: this is a check on the world, and the world is flaky.

```bash
npm run stamp
```

Re-stamps the service worker's content digest. Run it after changing anything
the worker caches — the test suite tells you when it is stale, and names this
command.

**By hand, in a browser.** Type `Brooklyn`, pick a few interests, and confirm
you get New York listings. Then type `Boise, Idaho` and confirm you get the
national-routes view instead. Then turn the network off and reload: the app
should still open, with a line saying the links out will not work.

## Running one for other people

See **[DEPLOY.md](../DEPLOY.md)** for the Docker image, the environment
variables, TLS and the full checklist. The short version:

```bash
docker build -t community_finder .
```

```bash
docker run -d --name community_finder -p 4000:4000 -e SECURE=1 -v community_data:/app/server/data --restart unless-stopped community_finder
```

Set `SECURE=1` only behind TLS, and `TRUST_PROXY` to the number of proxies in
front of the process — leaving it at `0` behind one makes the signup and login
limits apply to the whole internet at once.

Two commands you will want on a schedule:

```bash
npm run backup
```

A consistent snapshot with `VACUUM INTO`, keeping the last 14. It prints the
restore command with every run. Daily is enough.

```bash
npm run moderate reports
```

The whole moderation surface. `npm run moderate` on its own lists what it can
do: look a user up, suspend them, resolve a report, inspect a circle. An app
where strangers message lonely people needs a person on the other end of that
command.

## Changing the data

**Adding a city**: copy an existing `src/data/city-*.js`, change the id, name,
aliases and listings, then add a `<script>` line to `index.html` and an entry
to `SHELL` in `sw.js`. The tests and the link checker find it off the directory
and will start enforcing it immediately — including that it covers all 32
interests. Then `npm run stamp && npm test && npm run links`.

**Adding a national route**: a recipe in `src/data/universal.js`. It needs the
same fields a curated listing has; the suite builds all 27 and checks them
against the same invariants.

**Changing the interest taxonomy**: `src/data/core.js`. Every city has to cover
every interest, so adding one means adding a listing for it in thirteen cities.

## When something is wrong

| What you see | What it is |
|---|---|
| `PORT=... is not a port number` | `PORT` was set to something that is not a number. |
| `Port 4000 is already in use` | Something else has it — the message names the pid. `npm run stop`, or `PORT=4100 npm start`. |
| `sw.js shell digest is X, should be Y` in the tests | A cached file changed. `npm run stamp`. |
| Circles says you need the "Introduced" tier | Verify an email address, then add a city and a bio on the You tab. |
| Verification mail never arrives | The default transport writes to `server/data/outbox/` rather than sending. Open the newest file there. |
| The app opens but every link out fails | You are offline. The app and your saved list still work; the links to real organisations do not. |
| `npm run stop` says "Not running" with a server running | The pid file names a process that is not this server. Check `npm run status`. |
