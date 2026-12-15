# Deploying

Two things can be deployed, independently.

## 1. The finder, as a static site

No server, no accounts, nothing transmitted. This is what is published today at
<https://amalmehta.com/community_finder/>.

Any static host works — push to `main` and GitHub Pages rebuilds, or copy
`index.html`, `privacy.html`, `terms.html`, `robots.txt`, `site.webmanifest`,
`sitemap.xml`, `sw.js`, `assets/` and `src/` anywhere. There is no build step.

Two things about `sw.js`, which is what makes the app open offline: it has to
sit beside `index.html` rather than on a CDN, because a worker can only take
charge of its own directory and below; and it must be served with
`Cache-Control: no-cache`. It decides where every other file comes from, so a
held copy of it outlives a deploy by whatever it had cached. GitHub Pages does
the right thing here on its own; the Node server is told to in `server/app.js`.

## 2. The full app, with accounts and messaging

```bash
docker build -t community_finder .
docker run -d --name community_finder \
  -p 4000:4000 \
  -e SECURE=1 \
  -v community_data:/app/server/data \
  --restart unless-stopped \
  community_finder
```

Or without Docker, on any host with Node 22+:

```bash
npm run start:bg        # detached, pid file and log in server/data/
npm run status
npm run stop
```

### Environment

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `4000` | Port to listen on |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of this process. Leave at `0` when nothing is, or the rate limits can be sidestepped with a header |
| `SECURE` | unset | Set to `1` **only** behind TLS. Marks the session cookie `Secure` and sends HSTS |
| `MAIL_TRANSPORT` | `file` | `file` writes verification emails to `server/data/outbox/` and the log. Anything else needs a transport implemented in `server/mail.js` |
| `DB` | `server/data/community.db` | Used by the backup and moderation tools |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_REDIRECT_URI` | unset | LinkedIn sign-in for vetting buddies (see server/README.md, Vetting). Without them nobody can have a buddy. Keep the secret in your platform's secret store |
| `DATA_KEY` | unset | 32 bytes, base64. Encrypts selfies and LinkedIn photos at rest. Unset, `server/data/data.key` is created on first run |
| `LINKEDIN_FAKE` | unset | `1` on a developer's machine only. Refused with `SECURE=1` |

### Put it behind TLS

The server speaks plain HTTP by design; terminate TLS at a reverse proxy
(Caddy, nginx, a platform router) and set `SECURE=1`. Without TLS the session
cookie travels in the clear and the `Secure` flag must stay off, which is why it
is opt-in rather than automatic.

Caddy is two lines:

```
community.example.com {
    reverse_proxy 127.0.0.1:4000
}
```

Set `TRUST_PROXY=1` along with it. Caddy and nginx both appear to this process
as a connection from `127.0.0.1`, so without it every visitor shares one
address — and the signup and login limits, which are the only thing standing
between a new deployment and a scripted form, become limits for the whole
internet at once. Five accounts an hour and ten login attempts in fifteen
minutes is a lock-out, not a defence.

Count the proxies, and set it to that many. One is the usual answer; two if a
CDN sits in front of Caddy. It must stay `0` when the process is exposed
directly, because then the only `X-Forwarded-For` header it could ever see is
one the caller wrote themselves.

## Before you let anyone in

- [ ] **TLS terminated** and `SECURE=1` set
- [ ] **`TRUST_PROXY` set to the number of proxies in front.** Unset behind one,
      the signup and login limits apply to everybody at once
- [ ] **Email actually sends.** The default transport writes to a folder. Until
      a real transport is configured nobody can verify an address, and
      verification is what unlocks messaging — the social half of the app is
      inert without it
- [ ] **The photo key backed up, apart from the database backups.** A backup
      cannot show its selfies without `DATA_KEY` (or `server/data/data.key`),
      which is the point; keep the key in your secret store, not beside them.
- [ ] **LinkedIn sign-in registered**, or buddies stay off for everyone.
- [ ] **Backups scheduled.** `npm run backup` takes a consistent snapshot with
      `VACUUM INTO` and keeps the last 14. A daily cron entry is enough.
      Restore instructions print with every backup
- [ ] **Someone reads the reports.** `npm run moderate reports` is the whole
      moderation surface. An app where strangers message lonely people needs a
      person on the other end of that command
- [ ] **Health check wired up.** `GET /api/health` returns 200 with `db: "ok"`,
      503 if the database stops answering. The Dockerfile already uses it
- [ ] **Log rotation.** The server writes one line per request to stdout;
      `start:bg` appends to `server/data/server.log`, which nothing truncates
- [ ] **Decide the privacy and terms pages are true for you.** They describe
      what the software does, including that messages are stored in plain text
      and readable by whoever runs the server
- [ ] **Link check is green.** `npm run links` — the dataset decays, and CI runs
      it weekly only on the GitHub repository

## What is deliberately not here

- **No password reset.** No email is stored at signup, by design. A forgotten
  password means a new account
- **No end-to-end encryption.** Messages are plain text in SQLite
- **No horizontal scaling.** One process, one SQLite file. That is appropriate
  for the size this is; it is not a cluster
- **No analytics.** None, anywhere, deliberately
