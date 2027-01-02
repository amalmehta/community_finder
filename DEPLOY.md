# Deploying

Two things can be deployed, independently: the finder, and the full app (on
Fly.io or a VPS).

## 1. The finder, as a static site

No server, no accounts, nothing transmitted. GitHub Pages still publishes this
from `main`, but since 2026-12-31 a copy served over HTTPS from
`/community_finder/` forwards to <https://communityfinder.app/>, by the first
script in each page.

Any static host works — push to `main` and GitHub Pages rebuilds, or copy
`index.html`, `privacy.html`, `terms.html`, `robots.txt`, `site.webmanifest`,
`sitemap.xml`, `sw.js`, `assets/` and `src/` anywhere. There is no build step.

Two things about `sw.js`, which is what makes the app open offline: it has to
sit beside `index.html` rather than on a CDN, because a worker can only take
charge of its own directory and below; and it must be served with
`Cache-Control: no-cache`. It decides where every other file comes from, so a
held copy of it outlives a deploy by whatever it had cached. GitHub Pages does
the right thing here on its own; the Node server is told to in `server/app.js`.

## 2. The full app, on Fly.io

What `communityfinder.app` runs on (2026-12-28): one always-on machine
and one 1 GB disk, set out in [`fly.toml`](fly.toml). Fly ends TLS, so there
is no Caddy and no server to patch. About $4 a month. Section 3 is the same
app on a VPS; the accounts it needs (Resend, LinkedIn) and the go-live
checklist there apply here too.

**Once.** The app, disk, `DATA_KEY` and certificate exist. To make them again:

```bash
fly apps create community-finder-amal
fly volumes create data -r sjc -s 1 --snapshot-retention 14
{ printf 'DATA_KEY='; openssl rand -base64 32; } | fly secrets import --stage
fly machine run alpine:3 --entrypoint /bin/sh -r sjc -v <volume id>:/data --restart no --rm -- -c "chown 1000:1000 /data"
fly ips allocate-v4 --shared && fly ips allocate-v6
fly certs add communityfinder.app      # prints the A and AAAA records to add
```

The `chown` matters: a new disk belongs to root and the app does not run as
root, so without it the database cannot be created.

**Secrets**, typed at a prompt so they stay out of the shell's history:

```bash
read -s "K?Resend key: " && printf 'RESEND_API_KEY=%s' "$K" | fly secrets import --stage; unset K
```

The same for `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`. Without those
two nobody can join, so the app is only the places. Keep a copy of `DATA_KEY` in your password
manager: `fly ssh console -C "printenv DATA_KEY"`.

**Deploy, and every update after:** `deploy/fly.sh`. The app is down for a few
seconds while the machine is replaced: one disk means one machine, so never
`fly scale count 2`. A bad setting stops it at the preflight; `fly logs` lists
what is wrong.

**`TRUST_PROXY` is 2 here**, not 1. Fly ends `X-Forwarded-For` with the
visitor's address and then the app's own.

**Backups.** Fly snapshots the disk daily and keeps 14 days
(`fly volumes snapshots list <volume id>`). They live with Fly, so they do not
cover losing the Fly account. For a copy elsewhere:
`fly ssh console -C "npm run backup"`, then `fly ssh sftp get` the file it names.

**Reports:** `fly ssh console -C "npm run moderate reports"`.

## 3. The full app, on a VPS

Accounts, circles, buddies and messaging. The shape is one small VPS, the
existing Docker image, and Caddy in front for HTTPS, all in
[`deploy/compose.yaml`](deploy/compose.yaml):

```mermaid
flowchart LR
  P[People] -->|https 443| C[Caddy<br/>certificates, http→https]
  C -->|http, private network| A[app: node server/app.js<br/>SECURE=1, TRUST_PROXY=1]
  A --> D[(deploy/data/<br/>community.db, backups)]
  A -->|verification email| R[Resend]
  A -->|sign-in| L[LinkedIn]
  K[host cron: deploy/backup.sh] --> D
  K -->|rclone crypt| B[(off-site bucket)]
  U[uptime check] -->|GET /api/health| C
```

One process and one SQLite file is the right size for this app now. What
would have to change, and when, is under Scale in the
[system design](docs/SYSTEM-DESIGN.md#scale).

### What you set up, once

Each of these is an account in your name. Nothing here was signed up for or
bought for you.

| Service | For | Cost (Dec 2026, check before signing up) |
|---|---|---|
| A VPS (Hetzner, DigitalOcean…) | The app. 1 vCPU, 1–2 GB, Ubuntu 24.04 is plenty | About $5–6 a month |
| DNS for `communityfinder.app` | An `A` record at the root → the VPS's IPv4 address. No `AAAA` record: Docker's default network is IPv4, so every IPv6 visitor would reach the app from one internal address and share one set of rate limits | Free |
| [Resend](https://resend.com) | Verification email. Add the domain `mail.communityfinder.app`, add the DNS records it shows (SPF, DKIM), make an API key with **sending access** only | Free up to 3,000 a month, 100 a day |
| [LinkedIn developer app](https://developer.linkedin.com) | Joining. Add the product *Sign In with LinkedIn using OpenID Connect*; authorized redirect URL `https://communityfinder.app/api/vetting/linkedin/callback` | Free |
| A bucket: [Backblaze B2](https://www.backblaze.com/cloud-storage) or [Cloudflare R2](https://www.cloudflare.com/developer-platform/r2/) | Off-site backups, encrypted before they leave | Cents a month at this size |
| [UptimeRobot](https://uptimerobot.com) or similar | An email when the site stops answering | Free tier |

### The server, once

As root on a fresh Ubuntu 24.04 VPS:

```bash
adduser deploy && usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy   # your SSH key, for the new user
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw enable
apt-get update && apt-get install -y unattended-upgrades git rclone
dpkg-reconfigure -plow unattended-upgrades                 # security updates, on their own
curl -fsSL https://get.docker.com | sh && usermod -aG docker deploy
```

Then, as `deploy` (log in again so the docker group applies). `id -u` must
say `1000`, the same uid as the app inside the container, so the backup cron
can read what the app writes; `deploy/up.sh` refuses otherwise. On a fresh
Ubuntu it is. If an image already has a uid-1000 user (often `ubuntu`), use
that user instead of making `deploy`.

```bash
git clone https://github.com/amalmehta/community_finder.git
cd community_finder
cp deploy/.env.example deploy/.env && chmod 600 deploy/.env
openssl rand -base64 32          # paste as DATA_KEY in deploy/.env, and into your password manager
nano deploy/.env                 # PUBLIC_URL, RESEND_API_KEY, MAIL_FROM, DATA_KEY, LINKEDIN_*
```

`deploy/.env.example` says what each line is. `deploy/.env` is git-ignored,
kept out of the image by `.dockerignore`, and readable only by `deploy`.

### Deploy, and every update after

```bash
deploy/up.sh
```

It refuses without `deploy/.env`. It then gives `deploy/data/` to the app's
user, builds the image, and runs the **preflight**. Then it backs up the
database if the app is already running, starts the app and Caddy, and waits
until the health check passes. Caddy gets its certificate on
the first start, which takes about a minute and needs the DNS record in place.

It finishes by asking `PUBLIC_URL/api/health` from outside, so "Live at"
means DNS, the firewall and the certificate all work, not only the container.

An update is `git pull && deploy/up.sh`. When the app is already running,
`up.sh` takes a backup first, so every update has a snapshot from just before
it. A rollback is `git checkout <the last good commit> && deploy/up.sh`, for
any commit that has `deploy/` in it. If the update changed the database's
shape, also restore that snapshot (below).

### The preflight

```bash
docker compose -f deploy/compose.yaml run --rm --no-deps app node tools/preflight.js   # deploy/.env, as the container sees it
npm run preflight                                                 # the current shell's environment
```

It checks every production setting at once and exits 1 on anything that would
leave the deployment broken or unsafe. Those are: `SECURE` off, `PUBLIC_URL`
missing, not `https://` or carrying a path, mail still going to a folder, a
Resend key or sender missing, a `DATA_KEY` that is not 32 bytes, a LinkedIn
redirect that is not `PUBLIC_URL`'s, or `LINKEDIN_FAKE` left on. It warns
about what only switches a part off: no LinkedIn (nobody can join), no `DATA_KEY`
(the key is a file in `deploy/data/`), or `TRUST_PROXY=0`. The server runs the
same check whenever it starts with `SECURE=1` and will not start on an error,
so a deployment cannot quietly run half-configured.

### What the compose file decides for you

- **`SECURE=1` and `TRUST_PROXY=1` are fixed**, not left to `.env`. TLS ends at
  Caddy, and Caddy is the one proxy. Caddy replaces any `X-Forwarded-For` a
  caller sends with the address it saw, which is what the app counts from.
- **Port 4000 is not published.** Only Caddy can reach the app. Published, it
  would let anyone skip the proxy and forge the header `TRUST_PROXY` believes.
- **The app's filesystem is read-only**, except `deploy/data/` and a `/tmp`
  in memory. It has no Linux capabilities and cannot gain privileges.
- **Logs rotate**: 10 MB × 5 per container (`docker compose logs app`). The
  app logs one line per request, with no query strings, bodies or cookies.
- **Both restart** unless you stop them, including after a reboot.

### Environment

| Variable | Default | What it does |
|---|---|---|
| `PUBLIC_URL` | unset | Scheme and host people reach the app at, e.g. `https://communityfinder.app`. Verification links and the LinkedIn redirect are built from it, never from the request's `Host` header (which the caller writes). Caddy gets its certificate for this host. Required with `SECURE=1` |
| `PORT` | `4000` | Port to listen on |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of this process. Leave at `0` when nothing is, or the rate limits can be sidestepped with a header. The compose file sets `1` |
| `SECURE` | unset | Set to `1` **only** behind TLS. Marks the session cookie `Secure`, sends HSTS, and turns on the preflight at startup. The compose file sets it |
| `MAIL_TRANSPORT` | `file` | `file` writes verification emails to `server/data/outbox/` and the log, for development. `resend` sends them through Resend |
| `RESEND_API_KEY`, `MAIL_FROM` | unset | For `resend`: a sending-only key, and a sender on a domain verified in Resend, e.g. `Community Finder <hello@mail.communityfinder.app>` |
| `REPORT_TO` | unset | The inbox for "this listing is wrong", for feedback, and for word that a person has been reported. Keep it a secret (`fly secrets`), not in `fly.toml`. Unset, the app takes neither, and reports of people wait unannounced |
| `DB` | `server/data/community.db` | Used by the backup and moderation tools |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` | unset | LinkedIn sign-in, which joining needs (see server/README.md, Joining). Without them nobody can become a member |
| `LINKEDIN_REDIRECT_URI` | `PUBLIC_URL` + `/api/vetting/linkedin/callback` | Only if it has to differ, which in production it cannot |
| `DATA_KEY` | unset | 32 bytes, base64 (`openssl rand -base64 32`). Encrypts selfies and LinkedIn photos at rest. Unset, `server/data/data.key` is created on first run |
| `LINKEDIN_FAKE` | unset | `1` on a developer's machine only. Refused with `SECURE=1` |

Rotating a secret: a new Resend key or LinkedIn secret is edit `deploy/.env`,
then `deploy/up.sh`, then revoke the old one at the provider. `DATA_KEY` does
not rotate. A new one makes every stored photo unreadable. They are
short-lived, so that is a lost day of selfies, not lost accounts.

### Backups

`deploy/backup.sh` takes a consistent snapshot while the app keeps running
(`npm run backup`: `VACUUM INTO`, read back and checked, the last 14 kept in
`deploy/data/backups/`). It then copies the new ones off the machine with
rclone. The snapshot holds messages, email addresses and password hashes, so
it goes through an rclone **crypt** remote and is encrypted before it leaves.

Once, as `deploy`. Make a bucket and an application key at B2 or R2, then:

```bash
rclone config        # n → "offsite-raw", the B2 or S3 (R2) type, your key
                     # n → "offsite", type crypt, remote "offsite-raw:<bucket>/community-finder",
                     #     let it generate both passwords, and put them in your password manager
deploy/backup.sh offsite:                  # once by hand, to see it work
crontab -e           # 15 3 * * *  $HOME/community_finder/deploy/backup.sh offsite: >> $HOME/backup.log 2>&1
```

Set a lifecycle rule on the bucket to delete objects after 30 days. The script
uses `rclone copy`, never `sync`: if `deploy/data/` were emptied, `sync` would
empty the off-site copy to match.

**Three things to keep in your password manager**, apart from the bucket:
`DATA_KEY`, the two rclone crypt passwords, and `deploy/.env` itself. A backup
is useless without the crypt passwords. Its photos stay unreadable without
`DATA_KEY`, which is the point of keeping them apart.

**Restore**, once a quarter as a drill and for real when needed:

```bash
cd ~/community_finder/deploy
rclone lsf offsite:                                    # pick a community-<stamp>.db
rclone copy offsite: data/restore --include 'community-<stamp>.db'
docker compose stop app
rm -f data/community.db-wal data/community.db-shm
cp data/restore/community-<stamp>.db data/community.db
rm -r data/restore                                     # the decrypted copy
docker compose start app && docker compose ps
```

It decrypts into `data/restore/`, inside the git-ignored, private `data/`,
never beside the code where a `git add` could pick it up. (The restore line
`npm run backup` prints is for running without Docker; this is the Docker one.)

On a new VPS: do *The server, once*, put back `deploy/.env` from your password
manager and `rclone config` the crypt remote with the same passwords. Run
`deploy/up.sh` once, which makes `data/` and an empty database. Then restore
as above.

### Watching it

- **Uptime**: an HTTP(S) monitor on `https://communityfinder.app/api/health`,
  every 5 minutes, alerting by email. It answers 200 with `db: "ok"`, or 503
  if the database stops answering. It shows nothing private.
- **Logs**: `docker compose -f deploy/compose.yaml logs --tail 100 app`. A
  failed email shows as a `MAIL resend` line with Resend's reason.
- **Backups**: `tail ~/backup.log`. A backup nobody looks at is a hope, not a
  backup. Look after the first week, then at each restore drill.
- **Reports**: `docker compose -f deploy/compose.yaml exec app npm run moderate reports`.

Without Docker, on any host with Node 22+, `npm run start:bg`, `npm run status`
and `npm run stop` run it detached, with the same environment variables. TLS,
log rotation and restarts are then yours to arrange.

## Before you let anyone in

- [ ] **`deploy/up.sh` finished with "healthy"**, which means the preflight
      passed: TLS via Caddy, `SECURE=1`, `TRUST_PROXY=1`, an `https://`
      `PUBLIC_URL`, real email and a valid `DATA_KEY`
- [ ] **Email actually arrives.** Sign up, add your own address, click the
      link. Check it did not land in spam. If it did, Resend's domain page
      shows which DNS record is missing. Verification is what unlocks
      messaging, so the social half of the app is inert without it
- [ ] **LinkedIn sign-in works end to end**, or nobody can join
- [ ] **`DATA_KEY`, the rclone crypt passwords and `deploy/.env` are in your
      password manager**, and the key is not beside the backups
- [ ] **Backups scheduled and one restored.** `npm run backup` runs inside
      `deploy/backup.sh` from cron; do the restore drill once before launch
- [ ] **Someone reads the reports.** `npm run moderate reports` is the whole
      moderation surface. An app where strangers message lonely people needs a
      person on the other end of that command
- [ ] **Uptime check on `/api/health`**, alerting you by email
- [ ] **Decide the privacy and terms pages are true for you.** They describe
      what the software does, including that messages are stored in plain text
      and readable by whoever runs the server, and that verification email is
      delivered through Resend
- [ ] **Map tiles from a provider**, if you expect real traffic. Below.
- [ ] **Link check is green.** `npm run links` — the dataset decays, and CI runs
      it weekly only on the GitHub repository

### Map tiles

The map on Explore draws OpenStreetMap's tiles from `tile.openstreetmap.org`
by default. Those servers are run by volunteers for light use, and their
[tile policy](https://operations.osmfoundation.org/policies/tiles/) asks heavy
users to go elsewhere. A small launch is fine; for real traffic, switch to a
provider. Any that serves raster tiles from an `https` URL template works,
for example MapTiler, Stadia Maps or Thunderforest, or tiles you host.

1. **Make an account with the provider** and create a key restricted to your
   domain (`PUBLIC_URL`'s host). The key ships in the page, as every web
   map's does; the domain restriction is what protects it.
2. **Edit `src/data/tiles.js`:** `url` becomes the provider's template with
   the key in it. Only `{z}`, `{x}` and `{y}` are filled in per tile: pick
   one subdomain in place of `{s}`, and write `@2x` or nothing in place of
   `{r}`. Then `name`,
   `attribution`, `attributionUrl` and `privacyUrl` become the provider's, as
   its terms ask.
3. **Name the provider in `privacy.html`**, in "The map": its name, the
   host tiles come from, and the link to its privacy policy, in place of
   OpenStreetMap's.
4. **`npm run stamp`**, which writes the new host into `index.html`'s policy,
   then **`npm test`**, which fails if the page, the server, the privacy
   page and `tiles.js` disagree. The server builds its own policy from `tiles.js`.
5. Deploy as usual, and rebuild the Mac app if you ship it.

Nothing else names the tile host. The map asks before it loads any tile,
whichever source it is.

## What is deliberately not here

- **No password reset without an email.** None is asked for at signup, by
  design. Someone who never confirms one and forgets their password needs a
  new account
- **No end-to-end encryption.** Messages are plain text in SQLite
- **No horizontal scaling.** One process, one SQLite file. That is appropriate
  for the size this is; it is not a cluster
- **No analytics.** None, anywhere, deliberately
- **No billing.** It is free, and nothing in it charges anyone
