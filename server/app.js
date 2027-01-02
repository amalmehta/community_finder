/* community_finder — HTTP server.
 * Serves the static app and the social API. No dependencies.
 */
'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { open, createStore } = require('./db.js');
const { createMailer } = require('./mail.js');

const ROOT = path.join(__dirname, '..');

// The interest taxonomy is shared with the front end, so signup can't invent ids.
require(path.join(ROOT, 'src/data/core.js'));
const INTERESTS = globalThis.FYC.INTERESTS;
require(path.join(ROOT, 'src/goals.js'));
/** A goal's id if it is one of ours, else none. */
const cleanGoal = (x) => (typeof x === 'string' && globalThis.FYC.goals.get(x) ? x : '');
// And the curated cities, so a city typed on a profile ("Oakland", "SF")
// and a place's city ("San Francisco Bay Area") can be seen to be one.
fs.readdirSync(path.join(ROOT, 'src/data')).filter((f) => /^city-.+\.js$/.test(f)).sort()
  .forEach((f) => require(path.join(ROOT, 'src/data', f)));

// Every listing there is, so a report can only be about a real one and the
// email names it from our own data. The national directories are listed by id:
// their names have the city somebody typed in them.
require(path.join(ROOT, 'src/data/universal.js'));
const LISTINGS = new Map();
globalThis.FYC.buildUniversal('', Object.keys(INTERESTS)).forEach((o) => LISTINGS.set(o.id, { label: o.id, url: '' }));
globalThis.FYC.allOrgs().forEach((o) => LISTINGS.set(o.id, { label: `${o.name} (${o.id})`, url: o.url }));

/** What two people mean by the same city: the curated city it falls in, or
 *  else the words before a comma, without case or a leading "the". */
function cityKey(x) {
  const s = String(x || '').trim();
  if (!s) return '';
  const c = globalThis.FYC.findCity(s);
  if (c) return 'c:' + c.id;
  return s.split(',')[0].trim().toLowerCase().replace(/^the\s+/, '').replace(/\s+/g, ' ');
}

const SESSION_TTL = 30 * 24 * 3600 * 1000;   // 30 days
const VERIFY_TTL = 24 * 3600 * 1000;         // 24 hours
const DAY = 86400000, HOUR = 3600000;

// How long one message may be. Every other field the server stores is cut to
// a length — a display name to 30, a city to 60, a bio to 280 — and the two
// message bodies were the exception, taking whatever fitted inside the 64KB
// body limit. That is not a way in to anything, but a 60,000-character
// message is still a message nobody in the circle can scroll past, kept
// forever, and the composer gave no hint it would be accepted. The textareas
// now stop at the same number.
const MAX_MESSAGE = 2000;

// "Enough things align" to skip the request step. Deliberately strict: the
// recipient can still turn it off, block, and report, and rate limits apply.
const DIRECT_RULE = {
  minShared: 3,
  sameCity: true,
  bothVerified: true
};

/** Can `from` message `to` without waiting to be accepted? */
function directAllowed(from, to, shared) {
  if (!to.open_to_direct) return { ok: false, why: 'They only accept introductions.' };
  if (DIRECT_RULE.bothVerified && (!from.email_verified || !to.email_verified)) {
    return { ok: false, why: 'Both people need a verified email.' };
  }
  if (DIRECT_RULE.sameCity &&
      String(from.city || '').trim().toLowerCase() !== String(to.city || '').trim().toLowerCase()) {
    return { ok: false, why: 'Direct messages are for people in the same city.' };
  }
  if (shared < DIRECT_RULE.minShared) {
    return { ok: false, why: `${DIRECT_RULE.minShared} shared interests needed; you have ${shared}.` };
  }
  return { ok: true };
}

// ---------------------------------------------------------------- circles
// The whole point of this product: a circle talks first, and only once it has
// genuinely been a conversation can anyone propose doing something in person.
// These are the two gates that enforce the order.

const PROMPTS = globalThis.FYC.PROMPTS;

// Small by design, and smaller than it was. Fay, Garrod & Carletta (2000)
// recorded the same discussion task in groups of five and groups of ten: the
// fives held a dialogue, where what one person said was picked up and built
// on, while the tens collapsed into serial monologue addressed to the room.
// Dunbar, Duncan & Nettle (1995) found conversations in the wild fragmenting
// once more than about four people were in them. Five is the default; six is
// the ceiling, down from eight, because small is what makes it feel close.
const CAP_RANGE = { min: 3, max: 6, default: 5 };

/** The size a host asked for, inside the range. `members` is how many are in
 *  already: a circle from before the ceiling was six keeps everyone it has. */
function capOf(asked, fallback, members) {
  const floor = Math.max(CAP_RANGE.min, members || 0);
  return Math.min(Math.max(CAP_RANGE.max, floor), Math.max(floor, Math.round(Number(asked)) || fallback));
}

// Woolley, Chabris, Pentland, Hashmi & Malone (2010) found a group's
// collective intelligence predicted by two things more than by the ability of
// its members: the social sensitivity of the people in it, and the *equality*
// of conversational turn-taking. Groups with one dominant voice did worse.
// Neither of the first two gates could tell a conversation from a broadcast —
// twenty messages from three of eight people passed, and so did twenty
// messages where one person wrote seventeen. These two can.
const READY_RULE = {
  minMembers: 3,     // three is the smallest number that is not a pair
  minMessages: 20,   // enough that it is a thread, not an exchange of hellos
  minSpeakers: 3,    // not two people talking while the rest watch
  minDays: 2,        // across more than one sitting
  minVoices: 60,     // and at least this percent of the circle, once it is big
  maxShare: 50       // nobody is more than half of it
};

/** Why a circle can or cannot plan something yet, in the words the UI shows.
 *  Most checks are floors; `max` marks the one that is a ceiling. */
function readiness(stats, rule) {
  const voices = Math.max(rule.minSpeakers,
    Math.ceil(stats.members * rule.minVoices / 100));
  const share = stats.messages
    ? Math.round((stats.loudest || 0) * 100 / stats.messages) : 0;
  const checks = [
    { id: 'members', label: 'people in the circle', have: stats.members, need: rule.minMembers },
    { id: 'messages', label: 'messages between you', have: stats.messages, need: rule.minMessages },
    { id: 'speakers', label: 'different people talking', have: stats.speakers, need: voices },
    { id: 'days', label: 'separate days of conversation', have: stats.days, need: rule.minDays },
    { id: 'balance', label: 'of it from any one person', have: share, max: rule.maxShare, unit: '%' }
  ];
  const met = (c) => (c.max === undefined ? c.have >= c.need : c.have <= c.max);
  const done = checks.filter(met).length;
  return { ready: done === checks.length, checks, done, of: checks.length };
}

// Trust tiers. Each one is earned by doing something that costs a little
// effort, which is the only thing that reliably keeps a local group local.
const TRUST_LABELS = ['New here', 'Verified', 'Introduced', 'Vouched for'];

function trustOf(u, store) {
  const verified = !!u.email_verified;
  const interests = store.interestsOf(u.id).length;
  const wrote = String(u.bio || '').trim().length >= 40 || !!store.joiningOf(u.id).hoping;
  const city = String(u.city || '').trim();
  const vouches = store.vouchCount(u.id);
  const complete = verified && city.length >= 2 && wrote && interests >= 3;

  let tier = 0;
  if (verified) tier = 1;
  if (complete) tier = 2;
  if (complete && vouches >= 2) tier = 3;

  const missing = [];
  if (!verified) missing.push('Verify your email address.');
  if (city.length < 2) missing.push('Add your city.');
  if (!wrote) missing.push('Write a couple of sentences about yourself (40 characters or more).');
  if (interests < 3) missing.push('Pick at least three interests.');
  if (vouches < 2) missing.push('Be vouched for by two people you have talked to in a circle.');

  return { tier, label: TRUST_LABELS[tier], verified, complete, vouches, interests, missing };
}

/** Enough yes-votes to turn a proposal into a plan. Always at least two. */
function quorumFor(members) {
  return Math.min(members, Math.max(2, Math.ceil(members / 3)));
}

// The gate above is a floor. This is the ceiling, and it exists because of
// Ramirez & Zhang (2007): partners who switched from online to face-to-face
// *early* had better relational outcomes, while those who switched late had
// worse outcomes than partners who never met at all. Walther's hyperpersonal
// model gives the mechanism — text-only invites both sides to idealise, and a
// meeting months later has to survive that idealisation.
//
// So a circle that has been able to meet for weeks and has not is avoiding,
// and the honest thing is to say so rather than keep congratulating it on its
// conversation. The clock runs from whichever is later: becoming ready, or
// the last time the circle actually did something.
const DRIFT_RULE = { nudgeDays: 14, driftDays: 28 };

// Hall (2018): roughly 50 hours of time together to reach a casual friend, 90
// to a friend, 200+ to a close friend — and leisure hours count while hours
// spent working alongside someone do not. Messages are not hours. The ledger
// counts only time people confirm they actually spent together.
const HALL = [
  { hours: 50, label: 'casual friends' },
  { hours: 90, label: 'friends' },
  { hours: 200, label: 'close friends' }
];

// Adams's conditions for close friendship are proximity, *repeated* unplanned
// interaction, and somewhere safe enough to confide. A one-off meetup fails
// the middle one, which is the real defect in dinner-with-strangers apps: you
// never see those people again, so no hours ever accumulate.
const CADENCES = {
  '': { label: 'Just the once', days: 0 },
  weekly: { label: 'Every week', days: 7 },
  fortnightly: { label: 'Every two weeks', days: 14 },
  monthly: { label: 'Every four weeks', days: 28 }
};

// Ren, Kraut & Kiesler (2007) separate two reasons people stay with a group:
// identity-based attachment, to the group and its subject, and bond-based
// attachment, to the particular people in it. One group thread can only build
// the first — bonds need to know about individuals, and somewhere to talk to
// one of them. These are the two cheapest ways to make that possible without
// turning a circle into a dating app: show what any two people actually have
// in common, and open a one-to-one thread between people who have both
// already spoken in the circle.
const BOND = { bothSpoken: true };

// Aron et al. (1997): strangers taken up a ladder of escalating questions
// reported more closeness after forty-five minutes than small-talk controls,
// and the escalation is the mechanism rather than the questions. Reis &
// Shaver's intimacy model supplies the condition — disclosure only builds
// closeness when someone responds to it — so a circle earns the next set by
// answering the one it is on, and an unanswered question earns nothing.
const PROMPT_SETS = globalThis.FYC.PROMPT_SETS;
const DISCLOSURE = {
  answersToAdvance: 2,    // answered questions needed to open the next set
  answeredBy: 2,          // different people replying is what "answered" means
  respondAfterHours: 4    // how long someone hangs before anyone is nudged
};

// Gollwitzer & Sheeran (2006), meta-analysing 94 studies: forming an if-then
// plan that names when, where and how you will act has a medium-to-large
// effect on whether you do it — far more than intending to. A yes to a meetup
// is a goal intention, and the quorum means other people are relying on it,
// so saying yes costs one sentence about how you will actually get there.
const INTENTION = { minChars: 12 };
const PLAN_ASK = 'Say how you will get there: where you are setting off from, when, and how. ' +
  'That sentence is most of the difference between meaning to go and going.';

// Preece, Nonnecke & Andrews (2004) asked people in online communities why
// they read without ever posting. The reasons were not indifference: they had
// nothing to add yet, they did not want to intrude, and nobody had ever asked
// them anything. That is the gap between a circle of eight and a conversation
// between three, and it is also the gap the turn-taking gate above now
// refuses to let a circle meet across. So when the app posts a question it
// hands it to the people who have not spoken lately — by name, with no
// obligation, and never to the same person twice running.
const QUIET = {
  quietHours: 48,    // not a word in this long, and the question is yours
  graceHours: 24,    // somebody who joined this morning is not quiet, just new
  invite: 2          // two at most: a spotlight on everyone is a roll call
};

// Campbell (1958) called it entitativity — the degree to which a collection
// of people is perceived as a real unit rather than an aggregate. Lickel,
// Hamilton et al. (2000) sorted out which features drive that perception:
// interaction, shared goals, duration, and importance to the members.
// Postmes, Spears, Lee & Novak (2005) add that an identity induced from what
// members themselves contribute is held more strongly than one deduced from a
// label handed to them. A circle already has interaction and duration; what
// it has no way to say is what it is *for*, in the members' own words. So:
// one line each, and the lines together are the answer.
const WANTS = { maxChars: 140, minChars: 8 };

// ---------------------------------------------------------------- buddies
// A saved place is a goal intention, and most of them stay saved. Two
// findings say what turns one into going. Harkin et al. (2016), meta-analysing
// 138 experiments, found that monitoring progress toward a goal promotes
// reaching it, and that the effect is larger when the progress is reported to
// someone else rather than kept to yourself. Wing & Jeffery (1999) recruited
// people to the same programme alone or with friends: 95% of those who came
// with friends finished it, against 76% of those who came alone.
//
// So a buddy is one other person, a day, and an if-then plan (INTENTION, the
// same rule a meetup yes follows) — and after the day, a single honest
// "went" or "didn't", seen by that one person. No streaks, no scores, no
// daily check-ins: the brief rules them out, and a pact about one first step
// has a natural end.
const BUDDY = {
  maxLive: 3,          // pacts on the go at once: depth over a collection
  inviteDays: 7,       // how long an invite link works, and an ask waits
  declineDays: 30,     // after a no, the same two are not paired again for this long
  graceDays: 1,        // a match request waits until a day past its own date
  maxAheadDays: 90,    // further out than this is a wish, not a first step
  noteMax: 280,
  planMax: 280,
  maxWelcomes: 2       // newcomers one local welcomer is asked by or going with at once
};
// 'local' (2026-12-15): a newcomer asks a vetted local who offered to
// welcome people new to the city. It is a circle ask in shape — status
// 'asked', theirs to answer — except that the server picks who.
const BUDDY_VIA = ['match', 'invite', 'circle', 'local'];

// Vetting a buddy. Someone you are about to meet should be who they say they
// are, so every pact asks for two things of everyone in it:
//   - a LinkedIn account, linked through LinkedIn's own sign-in. LinkedIn says
//     plainly that this does not verify identity, and nothing here says it
//     does: it shows a buddy a name and a photo that a real account carries.
//   - a selfie taken live with the camera, in a pose the server picks. Bumble
//     introduced this (2016): a photo taken earlier, or someone else's, cannot
//     be holding up three fingers on request. The buddy is the judge, by
//     setting it beside the LinkedIn photo; no face is scanned by a model.
// Being matched with a stranger also takes the Big Five (below).
//
// After the day, each side is asked privately whether anything felt off.
// Only moderators see the answer (the shape of Couchsurfing's private
// feedback channel); two people saying so pauses buddies for that account
// until a moderator has looked.
const VET = {
  selfieFreshDays: 30,        // how old a selfie may be to start a pact with
  selfieKeptDays: 180,        // how long having taken one counts for a circle
  selfieMinBytes: 2 * 1024,
  selfieMaxBytes: 200 * 1024, // the client sends a 480px JPEG, about 40 KB
  poseMinutes: 10,            // a pose is good for one photo, taken soon
  selfiesPerDay: 10,
  photoMaxBytes: 512 * 1024,  // LinkedIn's own profile photo
  oauthMinutes: 10,
  concernPause: 2,            // different people, no moderator yet
  checkDays: 30,              // how long after the day the question is asked
  noteMax: 1000
};

// Things a person can do with their hands in front of a camera, worded so a
// mirrored preview does not matter (no left or right).
const POSES = [
  { id: 'three', text: 'Hold up three fingers beside your face' },
  { id: 'thumb', text: 'Give a thumbs up next to your chin' },
  { id: 'chin', text: 'Rest your chin on your fist' },
  { id: 'ear', text: 'Touch one ear' },
  { id: 'peace', text: 'Make a peace sign above your head' },
  { id: 'point', text: 'Point straight up with one finger' },
  { id: 'palm', text: 'Hold one open palm beside your face' },
  { id: 'eye', text: 'Cover one eye with your hand' },
  { id: 'ok', text: 'Make an OK sign with your fingers' },
  { id: 'both', text: 'Hold both hands up, palms out' }
];

// The Mini-IPIP (Donnellan, Oswald, Baird & Lucas, 2006): twenty items, four
// per Big Five trait, public domain (ipip.ori.org). The items, the scoring and
// how someone would fit into a circle live in src/personality.js, shared with
// the browser, which asks them at the start. Similarity in personality
// predicts friendship only weakly (Selfhout et al. 2010), so for a buddy this
// decides who a match goes to among people who already fit on city and
// interest, never whether anyone is matched at all; for circles it reorders,
// never filters.
const PERSONALITY = require(path.join(ROOT, 'src/personality.js'));
const BIG_FIVE = PERSONALITY.ITEMS;

/** Five trait means, 1 to 5, from twenty answers. Null if any is missing. */
function scoreBigFive(answers) { return PERSONALITY.score(answers); }

/** How far apart two people's five scores are. Infinity if either is missing. */
function traitDistance(x, y) {
  if (!x || !y) return Infinity;
  return Math.sqrt(['e', 'a', 'c', 'n', 'o'].reduce((s, k) => s + (x[k] - y[k]) ** 2, 0));
}

/**
 * Images of faces are encrypted at rest (AES-256-GCM), so a copied database
 * file or a backup does not hand over anybody's face. The key is DATA_KEY
 * (32 bytes, base64) if set, else a file beside the database made on first
 * run with owner-only permissions. Lose the key and the images are gone,
 * which for a selfie that lives a few weeks is an acceptable failure.
 */
function makeSealer(file, dataKey) {
  let key;
  if (dataKey) key = Buffer.from(String(dataKey), 'base64');
  else if (file === ':memory:') key = crypto.randomBytes(32);
  else {
    const kp = path.join(path.dirname(file), 'data.key');
    fs.mkdirSync(path.dirname(kp), { recursive: true });
    // Written whole to a file of its own, then linked into place: a second
    // process starting at the same moment either wins the link or reads a
    // complete key, never a half-written one.
    const tmp = kp + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex');
    fs.writeFileSync(tmp, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    try { fs.linkSync(tmp, kp); } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { fs.unlinkSync(tmp); }
    if (process.platform !== 'win32' && (fs.statSync(kp).mode & 0o077)) fs.chmodSync(kp, 0o600);
    key = Buffer.from(fs.readFileSync(kp, 'utf8').trim(), 'base64');
  }
  if (key.length !== 32) throw new Error('DATA_KEY must be 32 bytes, base64-encoded.');
  return {
    seal(buf) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(buf), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    /** The plain bytes, or null if they cannot be read with this key. */
    open(blob) {
      try {
        const b = Buffer.from(blob);
        const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
        d.setAuthTag(b.subarray(12, 28));
        return Buffer.concat([d.update(b.subarray(28)), d.final()]);
      } catch (e) { return null; }
    }
  };
}

/** How deep this circle has earned the right to ask, and what is left. */
function disclosureOf(runs, rule) {
  const answered = PROMPT_SETS.map(() => 0);
  runs.forEach((r) => {
    const d = globalThis.FYC.promptDepth(r.body);
    if (d && r.answeredBy >= rule.answeredBy) answered[d - 1]++;
  });
  let depth = 1;
  while (depth < PROMPT_SETS.length && answered[depth - 1] >= rule.answersToAdvance) depth++;
  const set = PROMPT_SETS[depth - 1];
  return {
    depth, of: PROMPT_SETS.length, label: set.label, note: set.note,
    answered: answered[depth - 1],
    needed: depth < PROMPT_SETS.length ? rule.answersToAdvance : 0,
    answeredBy: rule.answeredBy
  };
}

/** Where someone is on Hall's ladder, and what the next rung is. */
function hallLadder(hours) {
  const h = Math.round(hours * 10) / 10;
  return {
    hours: h,
    rungs: HALL,
    reached: HALL.filter((r) => h >= r.hours).slice(-1)[0] || null,
    next: HALL.filter((r) => h < r.hours)[0] || null
  };
}

// ---------------------------------------------------------------- helpers
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8'
};

// The app loads no third-party scripts, styles or fonts, so the policy can be
// strict. The one outside image source is the map's tiles, named once in
// src/data/tiles.js, which Explore loads only once someone asks to see them.
// 'unsafe-inline' covers only the theme script in index.html, which has to
// run before the stylesheet renders.
const TILES = require(path.join(ROOT, 'src/data/tiles.js'));
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:" + (TILES.host ? ' ' + TILES.host : ''),
  "connect-src 'self'",
  // The one <form> in the app cancels its own submit and sends the request
  // itself. index.html has said 'none' since it was written; this header was
  // the looser of two policies over the same files.
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "object-src 'none'"
].join('; ');

function securityHeaders(secure) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': CSP,
    // The camera is for the buddy selfie, on this origin only.
    'Permissions-Policy': 'geolocation=(), camera=(self), microphone=(), payment=()'
  };
  // Only meaningful over TLS, and actively harmful to send otherwise.
  if (secure) h['Strict-Transport-Security'] = 'max-age=15552000; includeSubDomains';
  return h;
}

let SECURE_MODE = false;

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, Object.assign({
    'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body)
      ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(data)
  }, securityHeaders(SECURE_MODE), headers));
  res.end(data);
}
const fail = (res, status, error) => send(res, status, { error });

/** An error the caller caused, and can be told about. Anything else is ours. */
class BadRequest extends Error {}

// Two things here used to be wrong, and both of them only in the cases that
// matter. The body was built with `buf += chunk`, which decodes each chunk as
// UTF-8 on its own — so a character split across a chunk boundary arrived as
// replacement characters. A bio with an accent in it, a message with an emoji
// in it, a name in Japanese: 24 of the 57 places a 58-byte body could be cut
// corrupted it, silently, and the corruption was then stored. TCP, TLS
// records and proxies all cut wherever they like. And the size limit counted
// the length of that string, which is UTF-16 units rather than bytes, so a
// body of 30,000 emoji measured 30,000 against a limit of 65,536 while
// actually being 70,000 bytes long.
//
// Collect the bytes, count the bytes, decode once at the end.
function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, settled = false;
    const stop = (err, drain) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(err);
      // Drain the rest to nowhere rather than destroying the socket. The
      // handler is about to answer 400, and a destroyed socket turns that
      // into a connection reset — the caller is left guessing at what was
      // wrong with a request we knew exactly what was wrong with.
      if (drain) req.resume(); else req.destroy();
    };
    req.on('data', (c) => {
      if (settled) return;
      bytes += c.length;
      if (bytes > limit) return stop(new BadRequest('body too large'), true);
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (!bytes) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        // Valid JSON is not necessarily an object. A body of `null`, `3` or
        // `true` parsed fine and was handed to a route that immediately read
        // a property off it, so every POST in the app answered 500 to a body
        // any HTTP client can send. Every route here wants an object; a scalar
        // is a request with no fields, which is what {} means.
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch (e) { reject(new BadRequest('invalid JSON')); }
    });
    req.on('error', (e) => stop(e));
  });
}

// decodeURIComponent throws URIError on a lone '%', and this is called from
// currentUser on essentially every route — so one malformed cookie turned the
// whole API into 500s, logout included. Logout is the one route that would
// clear the cookie, and it read it the same way, so there was no way out of it
// from inside the app. Anything able to write a cookie on the domain could put
// someone there. An undecodable value is not a session token either way.
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i <= 0) return;
    const raw = p.slice(i + 1).trim();
    try { out[p.slice(0, i).trim()] = decodeURIComponent(raw); }
    catch (e) { out[p.slice(0, i).trim()] = raw; }
  });
  return out;
}

// ---------------------------------------------------------------- passwords
//
// scryptSync is the whole point of scrypt — it is meant to be slow — and this
// is a single-threaded process, so it was slow for everybody at once. The same
// hash, measured on one machine with a 1 ms interval running alongside it:
// synchronous, 74 ms during which the interval fired **once**; asynchronous,
// 73 ms during which it fired **62 times**. The duration is the same and it is
// meant to be; what changed is who else is waiting. Every poll, every static
// file and the Docker health check used to queue behind somebody's sign-in,
// and a slower box than this one makes each of those numbers worse.
//
// crypto.scrypt is the same algorithm with the same parameters, run on libuv's
// threadpool. Still no dependency; the two call sites await it.
const SCRYPT = { N: 16384, r: 8, p: 1 };
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, SCRYPT, (err, buf) => {
      if (err) reject(err); else resolve({ hash: buf.toString('hex'), salt });
    });
  });
}
async function verifyPassword(password, salt, expected) {
  const { hash } = await hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex'), b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Something of the right shape to hash against when the username does not
// exist, so an unknown name costs exactly what a known one costs. The hash is
// 64 bytes of a password nobody has; it never matches.
const DUMMY_SALT = crypto.randomBytes(16).toString('hex');
const DUMMY_HASH = crypto.randomBytes(64).toString('hex');

// ---------------------------------------------------------------- validation
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

function cleanInterests(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.map((raw) => {
    const id = typeof raw === 'string' ? raw : raw && raw.id;
    if (!id || !INTERESTS[id] || seen.has(id)) return null;
    seen.add(id);
    return { id, visible: !(raw && raw.visible === false) };
  }).filter(Boolean).slice(0, 12);
}

/** What a welcomer is up for: known ids only, each once, in the list's order. */
const WELCOME_IDS = globalThis.FYC.WELCOME_FOR.map((w) => w.id);
function cleanWelcomeFor(list) {
  if (!Array.isArray(list)) return null;
  return WELCOME_IDS.filter((id) => list.indexOf(id) !== -1);
}
const welcomeForOf = (u) => (u.welcome_for || '').split(',').filter((id) => WELCOME_IDS.indexOf(id) !== -1);

const publicUser = (u, store) => ({
  id: u.id, username: u.username, display: u.display, city: u.city, bio: u.bio,
  discoverable: !!u.discoverable, createdAt: u.created_at,
  welcomer: !!u.welcomer,
  joined: store.isMember(u.id),
  email: u.email || '', emailVerified: !!u.email_verified,
  openToDirect: !!u.open_to_direct, notify: !!u.notify,
  interests: store.interestsOf(u.id).map((r) => ({ id: r.interest, visible: !!r.visible }))
});

// How long something has to sit unseen before it is worth an email, how long
// between emails to someone who has not been back, and how often to look.
const WAITING = { after: 10 * 60000, again: DAY, every: 5 * 60000 };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// ---------------------------------------------------------------- server
// Defaults are deliberately tight. Tests and self-hosting can adjust them.
const DEFAULT_LIMITS = {
  signupsPerIpPerHour: 5,
  loginsPerIpPer15Min: 10,
  // Introductions are few so that each is worth reading, and so are the
  // conversations they turn into.
  introsPerWeek: 3,
  introMin: 80,
  openConversations: 5,
  joinTriesPerDay: 40,
  localChecksPerHour: 30,
  messagesPerHour: 60,
  reportsPerDay: 10,
  // Listing reports need no account, and each one is an email. The ceiling for
  // everybody together keeps a script from using up the day's mail, which the
  // verification links need too.
  // Feedback is the same, and shares the ceiling.
  listingReportsPerIpPerDay: 5,
  feedbackPerIpPerDay: 5,
  inboxPerDay: 30,
  // Emails saying a person was reported. Past this the reports are still
  // kept; the last email already says to go and look.
  reportAlertsPerDay: 20,
  verificationsPerHour: 5,
  resetsPerIpPerHour: 5,
  resetsPerUserPerDay: 3,
  // The mail provider's own daily allowance is about a hundred. These two
  // leave room in it for people confirming an address.
  resetsPerDay: 30,
  waitingEmailsPerDay: 40,
  circleMessagesPerHour: 120,
  applicationsPerDay: 5,
  circlesPerWeek: 2,
  meetupsPerDay: 3,
  buddiesPerDay: 5,
  // Sending or removing personality answers. Without a limit, sending made-up
  // answers over and over and reading the circles list back would work out a
  // circle's average traits, and from a change in it, a new member's.
  bigFivePerDay: 5
};

const VERSION = require('../package.json').version;
const JOIN = require('./joining.js');

// Turning up. A yes can be taken back until a day before; later than that, or
// not coming at all, is a miss. Two misses in the window rest someone from
// new meetups and buddies for a while, and nobody but them is told.
const TURNING_UP = { noticeMs: DAY, windowDays: 90, misses: 2, restDays: 30 };

// What needs no membership. Everything else under /api/ is refused to anyone
// who has not finished joining, in the dispatcher, so a route added later is
// closed until somebody decides otherwise here. Three kinds are open: having
// an account and joining; the finder's own forms; and the ways out (blocking,
// reporting, ending, leaving), which must work even for someone whose
// membership has lapsed.
const OPEN_API = new RegExp('^/api/(?:' + [
  'signup', 'login', 'logout', 'me(?:/export)?', 'email', 'verify', 'reset(?:/.*)?', 'unsubscribe', 'join',
  'vetting(?:/.*)?', 'health', 'feedback', 'listing-reports',
  'blocks(?:/\\d+)?', 'reports', 'buddies/invite', 'buddies/\\d+/(?:end|decline|check)', 'circles/\\d+/leave',
  'threads/\\d+/close', 'requests/\\d+/decline'
].join('|') + ')$');

function createApp({ file = path.join(__dirname, 'data', 'community.db'), secure = false,
                    limits = {}, mailer = null, baseUrl = null, log = null, ready = {},
                    drift = {}, disclosure = {}, quiet = {}, trustProxy: hops = 0,
                    linkedin = null, dataKey = null, reportTo = null, waiting = {},
                    // Tests of everything behind the door turn the door off.
                    // Not read from the environment, so no deployment can.
                    membersOnly = true } = {}) {
  const L = Object.assign({}, DEFAULT_LIMITS, limits);
  // A whole number of proxies, or none. Eight is far more than anyone has,
  // and a nonsense value must not quietly mean "trust the header".
  const trustProxy = Math.max(0, Math.min(8, Math.floor(Number(hops) || 0)));
  // Tests run a circle's whole life in a few milliseconds, so the "separate
  // days" part of the gate has to be adjustable. Nothing else overrides it.
  const R = Object.assign({}, READY_RULE, ready);
  const D = Object.assign({}, DRIFT_RULE, drift);
  const DI = Object.assign({}, DISCLOSURE, disclosure);
  const Q = Object.assign({}, QUIET, quiet);
  const W = Object.assign({}, WAITING, waiting);
  SECURE_MODE = !!secure;
  const store = createStore(open(file));
  const sealer = makeSealer(file, dataKey);
  // LinkedIn sign-in, if the operator has registered an app for it. `fake`
  // stands in for LinkedIn on a developer's own machine and is refused over
  // TLS, so it cannot be left switched on in a deployment.
  const LI = linkedin ? Object.assign({
    authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
    tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
    userinfoUrl: 'https://api.linkedin.com/v2/userinfo',
    fetch: (...a) => fetch(...a)
  }, linkedin) : null;
  if (LI && LI.fake && secure) throw new Error('LINKEDIN_FAKE is for local development only.');
  const liReady = !!(LI && (LI.fake || (LI.clientId && LI.clientSecret && LI.redirectUri)));
  // Circles made under the old twelve-person ceiling come down to the new
  // one. Nobody is removed: a circle that already has ten people keeps room
  // for ten, and only loses the empty seats above it.
  store.lowerCaps(CAP_RANGE.max);
  const mail = mailer || createMailer();
  // Once now, then hourly. Only ever scheduling it meant a server that is
  // restarted more often than once an hour never pruned anything at all.
  store.prune();
  setInterval(() => store.prune(), HOUR).unref?.();

  function setSession(res, token) {
    const bits = [`sid=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${SESSION_TTL / 1000}`];
    if (secure) bits.push('Secure');
    res.setHeader('Set-Cookie', bits.join('; '));
  }

  function currentUser(req) {
    const u = store.sessionUser(cookies(req).sid);
    if (u) store.touch(u.id);
    return u;
  }

  // Two of the rate limits are the only defence a new deployment has against
  // somebody scripting the signup and login forms, and both of them key on
  // the address the connection came from. DEPLOY.md tells you to terminate
  // TLS at a reverse proxy on the same host — at which point every visitor
  // arrives from 127.0.0.1, all of them share one bucket, and five accounts
  // an hour and ten login attempts in fifteen minutes become the limit for
  // the whole internet at once. The first few real people lock everyone out.
  //
  // So the forwarded address is read, but only when the operator says how
  // many proxies are in front of this process. Trusting the header by
  // default would be worse than ignoring it: anyone could put whatever they
  // liked in X-Forwarded-For and have a limit per made-up address.
  //
  // Counting from the right is what makes it safe. A proxy appends the
  // address it saw to whatever was already there, so with one proxy in front
  // the last entry is the only one that proxy wrote, and a client that sends
  // its own X-Forwarded-For only pads the left-hand side.
  function clientIp(req) {
    const socket = String(req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
    if (!trustProxy) return socket;
    const chain = String(req.headers['x-forwarded-for'] || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    const hop = chain[chain.length - trustProxy];
    if (!hop) return socket;
    // "[::1]:51234" and "127.0.0.1:51234" both appear in the wild.
    return hop.replace(/^\[(.+)\](?::\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1')
      .replace(/^::ffff:/, '');
  }

  /** Mutations must come from our own origin: the session cookie is SameSite,
   *  but this closes the gap for clients that ignore that. */
  function sameOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;                       // same-origin fetches often omit it
    try {
      return new URL(origin).host === req.headers.host;
    } catch (e) { return false; }
  }

  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

  // ---- auth ----
  route('POST', /^\/api\/signup$/, async (req, res) => {
    const ip = clientIp(req);
    if (store.countSince('ip:' + ip, 'signup', HOUR) >= L.signupsPerIpPerHour) {
      return fail(res, 429, 'Too many accounts created from here. Try again in an hour.');
    }
    const body = await readJson(req);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const display = String(body.display || body.username || '').trim().slice(0, 30);

    if (!USERNAME_RE.test(username)) {
      return fail(res, 400, 'Username must be 3–20 characters: lowercase letters, numbers or underscores.');
    }
    if (password.length < 8) return fail(res, 400, 'Password must be at least 8 characters.');
    if (!body.ageOk) return fail(res, 400, 'You must confirm you are 18 or over.');
    if (store.userByName(username)) return fail(res, 409, 'That username is taken.');

    const { hash, salt } = await hashPassword(password);
    const id = store.createUser({
      username, display: display || username, pass: hash, salt,
      city: String(body.city || '').slice(0, 60), ageOk: true
    });
    if (body.bio) store.updateProfile(id, { city: String(body.city || '').slice(0, 60), bio: String(body.bio), discoverable: 1 });
    store.setInterests(id, cleanInterests(body.interests));
    store.note('ip:' + ip, 'signup');

    const token = crypto.randomBytes(32).toString('hex');
    store.createSession(token, id, SESSION_TTL);
    setSession(res, token);
    send(res, 201, { user: publicUser(store.userById(id), store) });
  });

  route('POST', /^\/api\/login$/, async (req, res) => {
    const ip = clientIp(req);
    if (store.countSince('ip:' + ip, 'login', 15 * 60000) >= L.loginsPerIpPer15Min) {
      return fail(res, 429, 'Too many attempts. Wait a few minutes.');
    }
    store.note('ip:' + ip, 'login');
    const body = await readJson(req);
    const user = store.userByName(String(body.username || '').trim());
    // Hash either way. `user && verify(...)` answered a username nobody has
    // in microseconds and a real one in most of a second, so the 401 that is
    // supposed to say nothing told you which half of it was wrong.
    const ok = await verifyPassword(
      String(body.password || ''),
      user ? user.salt : DUMMY_SALT,
      user ? user.pass : DUMMY_HASH
    ) && !!user;
    if (!ok) return fail(res, 401, 'That username and password do not match.');

    const token = crypto.randomBytes(32).toString('hex');
    store.createSession(token, user.id, SESSION_TTL);
    setSession(res, token);
    send(res, 200, { user: publicUser(user, store) });
  });

  route('POST', /^\/api\/logout$/, async (req, res) => {
    const was = currentUser(req);
    store.destroySession(cookies(req).sid);
    // A LinkedIn sign-in this person started and did not finish goes too, so
    // whoever signs in next on this browser cannot finish it for them.
    if (was) store.dropOauthStates(was.id);
    res.setHeader('Set-Cookie', ['sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0', flowCookie('', 0)]);
    send(res, 200, { ok: true });
  });

  route('GET', /^\/api\/me$/, async (req, res) => {
    const u = currentUser(req);
    send(res, 200, { user: u ? publicUser(u, store) : null, listingReports: !!reportTo });
  });

  route('PATCH', /^\/api\/me$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    if (body.notify === true && !u.email_verified) return fail(res, 400, 'Confirm an email address first.');
    // Offering to welcome newcomers. Asked for before anything else is
    // changed, so a refusal leaves the profile as it was. A year or more is
    // the person's word: nothing here can check how long someone has lived
    // somewhere, and the guide says so. What can be checked is checked: the
    // same LinkedIn and selfie as anyone a stranger meets, and a city.
    // A move ends the offer: a year in the old city says nothing about the
    // new one, and a blank city leaves nowhere for newcomers to find you.
    // Checked before anything is written, so a bad one changes nothing.
    const welcomeFor = body.welcomeFor === undefined ? null : cleanWelcomeFor(body.welcomeFor);
    if (body.welcomeFor !== undefined && !welcomeFor) return fail(res, 400, 'welcomeFor is a list.');
    const nextCity = body.city === undefined ? u.city : String(body.city || '').slice(0, 60);
    const moved = cityKey(nextCity) !== cityKey(u.city);
    if (body.welcomer === true && (!u.welcomer || moved)) {
      if (body.yearHere !== true) return fail(res, 400, 'Say that you have lived there a year or more.');
      if (!cityKey(nextCity)) return fail(res, 400, 'Add your city first: it is where newcomers find you.');
      if (vetBlocks(res, u, 'welcome')) return;
      store.setWelcomer(u.id, true);
    } else if (body.welcomer === false || (u.welcomer && moved)) {
      store.setWelcomer(u.id, false);
    }
    // A PATCH says what to change. openToDirect and interests were already
    // guarded; city and bio were not, so `PATCH {"discoverable":true}` blanked
    // both — and since trustOf asks for a city and a 40-character bio, that one
    // request dropped the person from "Introduced" to "New here", which takes
    // circle hosting away with it and can put them under a circle's min_trust.
    // An absent field means "leave it"; an empty string still means "clear it".
    store.updateProfile(u.id, {
      city: body.city === undefined ? u.city : String(body.city || '').slice(0, 60),
      bio: body.bio === undefined ? u.bio : String(body.bio),
      discoverable: body.discoverable === undefined ? !!u.discoverable : body.discoverable !== false
    });
    if (body.openToDirect !== undefined) store.setOpenToDirect(u.id, body.openToDirect !== false);
    if (typeof body.notify === 'boolean') store.setNotify(u.id, body.notify, crypto.randomBytes(24).toString('hex'));
    if (welcomeFor) store.setWelcomeFor(u.id, welcomeFor);
    if (body.interests) store.setInterests(u.id, cleanInterests(body.interests));
    send(res, 200, { user: publicUser(store.userById(u.id), store) });
  });

  // ---- taking it with you, and ending it ----
  //
  // privacy.html lists what this server holds and then says to ask whoever
  // runs it to delete the account. That is a sentence on a page rather than
  // something the app does, and it is the one promise in there that the code
  // did not keep. These two keep it.

  route('GET', /^\/api\/me\/export$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const data = store.exportOf(u.id);
    if (!data) return fail(res, 404, 'No such account.');
    res.setHeader('Content-Disposition',
      `attachment; filename="community-finder-${u.username}.json"`);
    send(res, 200, data);
  });

  route('DELETE', /^\/api\/me$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    // The password, because this is the one request that cannot be undone and
    // a session cookie is a thing a borrowed laptop has.
    const ok = await verifyPassword(String(body.password || ''), u.salt, u.pass);
    if (!ok) return fail(res, 403, 'That password does not match.');
    const out = store.deleteUser(u.id, { held: paused(u.id) });
    res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    send(res, 200, Object.assign({ deleted: true }, out));
  });

  // ---- email verification ----
  function origin(req) {
    return baseUrl || `http://${req.headers.host || '127.0.0.1:4000'}`;
  }

  route('POST', /^\/api\/email$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (store.countSince('u:' + u.id, 'verify', HOUR) >= L.verificationsPerHour) {
      return fail(res, 429, 'Too many verification emails. Wait an hour.');
    }
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 190) return fail(res, 400, 'That does not look like an email address.');
    if (store.emailInUse(email, u.id)) return fail(res, 409, 'That address is already in use.');
    // A confirmed address can set a new password, so moving it is moving the
    // account: it takes the password, as deleting does. The old one stays
    // until the new one is confirmed, or a typo would lose both.
    if (u.email_verified && email !== u.email) {
      if (store.countSince('u:' + u.id, 'pwcheck', HOUR) >= 10) return fail(res, 429, 'Too many attempts. Wait an hour.');
      store.note('u:' + u.id, 'pwcheck');
      if (!await verifyPassword(String(body.password || ''), u.salt, u.pass)) {
        return fail(res, 403, 'Type your current password to change the address.');
      }
    } else if (!u.email_verified) {
      store.setEmail(u.id, email);
    }
    const token = crypto.randomBytes(32).toString('hex');
    store.createVerification(token, u.id, email, VERIFY_TTL);
    store.note('u:' + u.id, 'verify');

    const link = `${origin(req)}/verify?token=${token}`;
    try {
      await mail.sendVerification({ to: email, link, display: u.display });
    } catch (e) {
      // This was `'Could not send the email: ' + e.message`, which is the
      // same mistake the 500 handler was fixed for: a transport's error text
      // is ours, not the caller's. The unconfigured one names a file in this
      // repository, and a real one would name a host, a port, and whatever
      // the provider wrote in its rejection.
      if (log) log(`${new Date().toISOString()} MAIL ${mail.transport} ${e && e.stack || e}`);
      return fail(res, 502, 'Could not send the email just now. Try again in a few minutes.');
    }
    send(res, 202, { sent: true, transport: mail.transport });
  });

  // ---- a forgotten password ----
  const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
  const mailFailed = (e) => { if (log) log(`${new Date().toISOString()} MAIL ${mail.transport} ${e && e.stack || e}`); };

  route('POST', /^\/api\/reset$/, async (req, res) => {
    // The Host header is whatever the caller says it is. With no PUBLIC_URL,
    // someone could ask for a link to another person's account that points at
    // a site of their own, so only this computer's own address will do.
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host || ''));
    if (!baseUrl && !local) return fail(res, 503, 'This server cannot send reset links until PUBLIC_URL is set.');
    const ip = 'ip:' + clientIp(req);
    if (store.countSince(ip, 'reset', HOUR) >= L.resetsPerIpPerHour) return fail(res, 429, 'Too many attempts. Try again in an hour.');
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 190) return fail(res, 400, 'That does not look like an email address.');
    store.note(ip, 'reset');
    const u = store.userByConfirmedEmail(email);
    if (u && store.countSince('u:' + u.id, 'reset', DAY) < L.resetsPerUserPerDay &&
        store.countSince('all', 'reset', DAY) < L.resetsPerDay) {
      store.note('u:' + u.id, 'reset');
      store.note('all', 'reset');
      const token = crypto.randomBytes(32).toString('hex');
      store.createReset(sha256(token), u.id, HOUR);
      // After the #, so it never reaches a server log or a proxy.
      const link = `${origin(req)}/reset#${token}`;
      // Not waited for: the time an email takes would say there is an account.
      setImmediate(() => Promise.resolve()
        .then(() => mail.sendReset({ to: u.email, link, display: u.display, username: u.username })).catch(mailFailed));
    }
    // The same answer either way, and for a limit too.
    send(res, 202, { ok: true });
  });

  route('POST', /^\/api\/reset\/finish$/, async (req, res) => {
    const body = await readJson(req);
    const password = String(body.password || ''), hash = sha256(body.token || '');
    const stale = 'That link has been used or has expired. Ask for a new one.';
    if (!store.resetIsGood(hash)) return fail(res, 400, stale);
    if (password.length < 8) return fail(res, 400, 'Password must be at least 8 characters.');
    const made = await hashPassword(password);
    const id = store.useReset(hash, made.hash, made.salt);
    if (!id) return fail(res, 400, stale);
    const token = crypto.randomBytes(32).toString('hex');
    store.createSession(token, id, SESSION_TTL);
    setSession(res, token);
    send(res, 200, { user: publicUser(store.userById(id), store) });
  });

  // ---- emails about what is waiting ----
  // From the link in one (JSON), or a mail app's own unsubscribe button, which
  // posts a form to the address in the header. The token can do only this.
  route('POST', /^\/api\/unsubscribe$/, async (req, res) => {
    const t = new URL(req.url, 'http://x').searchParams.get('t') || (await readJson(req)).token;
    if (!store.stopNotify(t)) return fail(res, 400, 'That link does not work. You can turn these emails off on You.');
    send(res, 200, { ok: true });
  });

  let sweeping = false;
  /** Write to everyone with something waiting that they have not seen. By
   *  looking, not by reacting: ten messages in a row are one email, and a
   *  restart loses nothing. */
  async function sweepWaiting() {
    if (sweeping) return 0;
    sweeping = true;
    let sent = 0, failed = 0;
    try {
      for (const u of store.toNotify(W.after, W.again)) {
        if (failed >= 3 || store.countSince('all', 'waiting', DAY) >= L.waitingEmailsPerDay) break;
        if (store.countSince('u:' + u.id, 'waiting-failed', DAY) >= 3) continue;
        const rows = store.waitingFor(u.id, u.last_seen);
        const ripe = Date.now() - W.after;
        if (!rows.some((r) => r.at > u.notified_at && r.at <= ripe)) continue;
        const counts = {};
        rows.forEach((r) => { counts[r.kind] = (counts[r.kind] || 0) + 1; });
        const base = baseUrl || `http://localhost:${(server.address() || {}).port || 4000}`;
        store.note('all', 'waiting');
        // Marked first: a crash in between must not write to them twice.
        store.setNotifiedAt(u.id, Date.now());
        try {
          await mail.sendWaiting({
            to: u.email, display: u.display, counts, open: base + '/',
            stop: `${base}/unsubscribe#${u.mail_token}`, oneClick: `${base}/api/unsubscribe?t=${u.mail_token}`
          });
          sent++;
        } catch (e) {
          failed++;
          store.setNotifiedAt(u.id, u.notified_at);
          store.note('u:' + u.id, 'waiting-failed');
          mailFailed(e);
        }
      }
    } catch (e) { mailFailed(e); } finally { sweeping = false; }
    return sent;
  }
  setInterval(sweepWaiting, W.every).unref?.();

  // ---- a listing that has closed or changed ----
  // No account needed: the finder needs none, and the person who notices is
  // usually only passing. It goes to the operator's inbox and is not kept.
  route('POST', /^\/api\/listing-reports$/, async (req, res) => {
    if (!reportTo) return fail(res, 404, 'This server does not take reports.');
    const ip = 'ip:' + clientIp(req);
    if (store.countSince(ip, 'listing', DAY) >= L.listingReportsPerIpPerDay ||
        store.countSince('all', 'inbox', DAY) >= L.inboxPerDay) {
      return fail(res, 429, 'That is enough reports for today. Try again tomorrow.');
    }
    const body = await readJson(req);
    const listing = LISTINGS.get(String(body.listing || ''));
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!listing) return fail(res, 400, 'No such listing.');
    if (!text) return fail(res, 400, 'Say what is wrong with it.');
    if (text.length > 500) return fail(res, 400, 'Keep it under 500 characters.');
    store.note(ip, 'listing');
    store.note('all', 'inbox');
    try {
      await mail.sendListingReport({ to: reportTo, listing: listing.label, url: listing.url, text });
    } catch (e) {
      if (log) log(`${new Date().toISOString()} MAIL ${mail.transport} ${e && e.stack || e}`);
      return fail(res, 502, 'Could not send that just now. Try again in a few minutes.');
    }
    send(res, 202, { sent: true });
  });

  // ---- feedback ----
  // The panel used to say "Thank you" and keep the note in the browser of
  // the person who wrote it, where nobody else would ever read it.
  route('POST', /^\/api\/feedback$/, async (req, res) => {
    if (!reportTo) return fail(res, 404, 'This server does not take feedback.');
    const ip = 'ip:' + clientIp(req);
    if (store.countSince(ip, 'feedback', DAY) >= L.feedbackPerIpPerDay ||
        store.countSince('all', 'inbox', DAY) >= L.inboxPerDay) {
      return fail(res, 429, 'That is enough feedback for today. Try again tomorrow.');
    }
    const body = await readJson(req);
    const rating = [1, 2, 3, 4, 5].indexOf(body.rating) !== -1 ? body.rating : 0;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!rating && !text) return fail(res, 400, 'Pick a star or write a word.');
    if (text.length > 1000) return fail(res, 400, 'Keep it under 1,000 characters.');
    store.note(ip, 'feedback');
    store.note('all', 'inbox');
    try {
      await mail.sendFeedback({ to: reportTo, rating, text });
    } catch (e) {
      if (log) log(`${new Date().toISOString()} MAIL ${mail.transport} ${e && e.stack || e}`);
      return fail(res, 502, 'Could not send that just now. Try again in a few minutes.');
    }
    send(res, 202, { sent: true });
  });

  /** Tell the operator a person was reported. Never awaited and never able
   *  to fail the report: that is already saved. */
  async function alertOperator() {
    try {
      if (!reportTo || store.countSince('all', 'report-alert', DAY) >= L.reportAlertsPerDay) return;
      store.note('all', 'report-alert');
      await mail.sendPersonReport({ to: reportTo, open: store.reportCounts().open });
    } catch (e) {
      if (log) log(`${new Date().toISOString()} MAIL ${mail.transport} ${e && e.stack || e}`);
    }
  }

  route('GET', /^\/api\/verify$/, async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const id = store.useVerification(url.searchParams.get('token'));
    if (!id) return fail(res, 400, 'That link is invalid, already used, or expired.');
    send(res, 200, { verified: true });
  });

  // ---- the alignment graph ----
  // Bipartite on purpose: you → your visible interests → people who share them.
  // It shows why someone is recommended without exposing anything that is not
  // already visible through discovery.
  route('GET', /^\/api\/graph$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const people = store.discover(u.id, { membersOnly });
    const mineVisible = store.interestsOf(u.id).filter((r) => r.visible).map((r) => r.interest);

    const used = new Set();
    const links = [];
    people.forEach((p) => {
      p.interests.forEach((i) => {
        if (mineVisible.indexOf(i) === -1) return;
        used.add(i);
        links.push({ source: 'i:' + i, target: 'p:' + p.id, value: 1 });
      });
    });

    const nodes = [{ id: 'me', kind: 'me', label: u.display }]
      .concat(Array.from(used).map((i) => ({ id: 'i:' + i, kind: 'interest', label: i })))
      .concat(people.map((p) => {
        const d = directAllowed(u, { open_to_direct: p.openToDirect, email_verified: p.verified, city: p.city }, p.shared);
        const c = store.connectionBetween(u.id, p.id);
        return {
          id: 'p:' + p.id, kind: 'person', label: p.display, userId: p.id,
          city: p.city, shared: p.shared, interests: p.interests,
          canDirect: d.ok, why: d.why || null,
          connection: c ? { id: c.id, status: c.status, mine: c.from_id === u.id } : null
        };
      }));

    Array.from(used).forEach((i) => links.push({ source: 'me', target: 'i:' + i, value: 2 }));
    send(res, 200, { nodes, links, rule: DIRECT_RULE, meVerified: !!u.email_verified });
  });

  // ---- messaging someone directly, when alignment allows it ----
  route('POST', /^\/api\/direct$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const other = store.userById(Number(body.toUserId));
    if (!reachable(other) || other.id === u.id) return fail(res, 400, 'No such person.');
    if (store.isBlocked(u.id, other.id)) return fail(res, 403, 'You cannot contact this person.');

    // Asked of the pair, not of the discovery list. discover() returns the 40
    // best rows, ordered by overlap and then by who logged in most recently —
    // so somebody genuinely sharing three visible interests fell off the end
    // once a city filled up, and was told "3 shared interests needed; you have
    // 0", which the server knew to be false. sharedInterests() asks about the
    // two people and is visible-only on both sides, which is the same rule.
    const shared = store.sharedInterests(u.id, other.id).length;
    const verdict = directAllowed(u, other, shared);
    if (!verdict.ok) return fail(res, 403, verdict.why);

    // The hourly message cap belongs here too. This route checked the
    // introduction budget and recorded against it only when it created the
    // connection — so once a thread existed, every further message through
    // this door was free: a hundred and twenty of them went in with no limit
    // reached and no row in `actions` for anyone to see afterwards. The length
    // ceiling was missing for the same reason; addMessage truncates at 2000,
    // so an oversized body was accepted rather than refused.
    if (store.countSince('u:' + u.id, 'message', HOUR) >= L.messagesPerHour) {
      return fail(res, 429, 'Slow down a little.');
    }
    const text = String(body.body || '').trim();
    if (text.length < 10) return fail(res, 400, 'Write at least a sentence.');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'That message is too long.');

    let conn = store.connectionBetween(u.id, other.id);
    if (store.canIntroduce(conn)) {
      // Same limits as an introduction; alignment removes the wait, not them.
      const no = introProblem(u, other, text, body.about) || roomProblem(u, other);
      if (no) return fail(res, no[0], no[1]);
      const id = store.createAccepted(u.id, other.id, text, body.about);
      conn = { id };
      store.note('u:' + u.id, 'request');
    } else if (conn.status === 'pending') {
      return fail(res, 409, 'There is already a pending request with this person.');
    } else if (conn.status !== 'accepted') {
      return fail(res, 409, overText(conn));
    }
    store.addMessage(conn.id, u.id, text);
    store.note('u:' + u.id, 'message');
    send(res, 201, { threadId: conn.id });
  });

  // ---- discovery ----
  route('GET', /^\/api\/people$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const url = new URL(req.url, 'http://x');
    const people = store.discover(u.id, {
      city: url.searchParams.get('city') || '',
      interest: url.searchParams.get('interest') || '', membersOnly
    });
    // Annotate with any existing connection so the UI knows what to offer.
    send(res, 200, {
      people: people.map((p) => {
        const c = store.connectionBetween(u.id, p.id);
        const d = directAllowed(u, { open_to_direct: p.openToDirect, email_verified: p.verified, city: p.city }, p.shared);
        return Object.assign({}, p, {
          answers: answersOf(p.id), canIntroduce: store.canIntroduce(c),
          connection: c ? { id: c.id, status: c.status, mine: c.from_id === u.id } : null,
          canDirect: d.ok, directBlockedBecause: d.why || null
        });
      }),
      meVerified: !!u.email_verified,
      talking: store.talking(u.id), maxTalking: L.openConversations,
      introsLeft: Math.max(0, L.introsPerWeek - store.countSince('u:' + u.id, 'request', 7 * DAY)),
      introMin: L.introMin
    });
  });

  // ---- what an introduction has to be ----
  const ABOUT = JOIN.QUESTIONS.map((x) => x.id);

  /** Somebody there is to write to: a member, and not suspended. */
  const reachable = (x) => !!x && !x.suspended && (!membersOnly || store.isMember(x.id));

  /** What someone wrote when they joined, for other members to read. */
  function answersOf(userId) {
    const j = store.joiningOf(userId);
    if (!j.hoping) return null;
    const ids = j.free.split(',');
    return {
      hoping: j.hoping, bring: j.bring,
      free: JOIN.FREE_TIMES.filter((t) => ids.indexOf(t.id) !== -1).map((t) => t.label)
    };
  }

  /** Why this cannot be sent as a first message to them, as [status, words]. */
  function introProblem(u, other, text, about) {
    if (store.countSince('u:' + u.id, 'request', 7 * DAY) >= L.introsPerWeek) {
      return [429, `You can introduce yourself to ${L.introsPerWeek} people a week, so each one counts. Give these a few days.`];
    }
    if (store.joiningOf(other.id).hoping && ABOUT.indexOf(about) === -1) {
      return [400, 'Pick something they wrote, and reply to that.'];
    }
    if (text.length < L.introMin) {
      return [400, `Write ${L.introMin} characters or more. Say what caught your eye, and something about you.`];
    }
    if (store.introsBy(u.id).some((was) => JOIN.sameText(was, text.slice(0, 300)))) {
      return [400, 'You have sent this same introduction to someone else. Write this one for them.'];
    }
    return null;
  }

  /** Nobody can hold a dozen conversations well. Asked of whoever is about to
   *  have one more, and of the other person when they are not asked first. */
  function roomProblem(u, other) {
    if (store.talking(u.id) >= L.openConversations) {
      return [409, `You have ${L.openConversations} conversations open, counting introductions you are waiting on. Close one to make room.`];
    }
    if (other && store.talking(other.id) >= L.openConversations) {
      return [409, `${other.display} has as many conversations open as they can. Send an introduction, and they can answer when there is room.`];
    }
    return null;
  }

  const overText = (conn) => conn.status === 'closed' ? 'That conversation was closed. You can start again a month after it closed.'
    : conn.status === 'expired' ? 'An introduction between you closed without an answer. You can try again a month later.'
    : 'That introduction was already answered.';

  /** A member's face, for other members: LinkedIn's photo, or the live selfie
   *  when LinkedIn has none. 204 when there is nothing to show. */
  route('GET', /^\/api\/people\/(\d+)\/photo$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const id = Number(m[1]);
    const none = () => send(res, 204, '');
    if (id !== u.id && (!reachable(store.userById(id)) || store.isBlocked(u.id, id) || !store.canSee(u.id, id))) return none();
    const li = store.linkedinOf(id);
    if (!li) return none();
    if (li.photo) return sendImage(res, li.photo, li.photo_type);
    const s = store.selfieOf(id);
    return s ? sendImage(res, s.image, 'image/jpeg') : none();
  });

  // ---- connection requests ----
  route('POST', /^\/api\/requests$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const toId = Number(body.toUserId);
    const other = store.userById(toId);
    if (!reachable(other) || other.id === u.id) return fail(res, 400, 'No such person.');
    if (store.isBlocked(u.id, other.id)) return fail(res, 403, 'You cannot contact this person.');
    store.lapseIntros();
    const conn = store.connectionBetween(u.id, other.id);
    if (!store.canIntroduce(conn)) {
      return fail(res, 409, conn.status === 'closed' || conn.status === 'expired' ? overText(conn)
        : 'There is already a conversation or request with this person.');
    }
    if (!u.email_verified) return fail(res, 403, 'Verify your email before contacting people.');
    const intro = String(body.intro || '').trim();
    const no = introProblem(u, other, intro, body.about) || roomProblem(u);
    if (no) return fail(res, no[0], no[1]);

    const id = store.createRequest(u.id, other.id, intro, ABOUT.indexOf(body.about) === -1 ? '' : body.about);
    store.note('u:' + u.id, 'request');
    send(res, 201, { id });
  });

  route('GET', /^\/api\/requests$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, Object.assign(store.requestsFor(u.id), {
      talking: store.talking(u.id), maxTalking: L.openConversations
    }));
  });

  route('POST', /^\/api\/requests\/(\d+)\/(accept|decline)$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const asked = store.requestById(Number(m[1]), u.id);
    if (asked && m[2] === 'accept') {
      const no = roomProblem(u);
      if (no) return fail(res, no[0], no[1]);
    }
    const updated = store.decideRequest(Number(m[1]), u.id, m[2] === 'accept' ? 'accepted' : 'declined');
    if (!updated) return fail(res, 404, 'No pending request with that id.');
    // What they wrote is how the conversation opens: without it the two met
    // on an empty page, and the words that earned the yes were gone.
    if (updated.status === 'accepted' && asked.intro) store.addMessage(updated.id, asked.from_id, asked.intro);
    send(res, 200, { status: updated.status, id: updated.id });
  });

  // ---- threads & messages ----
  route('GET', /^\/api\/threads$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, { threads: store.threadsFor(u.id) });
  });

  route('GET', /^\/api\/threads\/(\d+)\/messages$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const conn = store.threadFor(Number(m[1]), u.id);
    if (!conn) return fail(res, 404, 'No such conversation.');
    const url = new URL(req.url, 'http://x');
    send(res, 200, { messages: store.messages(conn.id, Number(url.searchParams.get('since') || 0)) });
  });

  route('POST', /^\/api\/threads\/(\d+)\/messages$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const conn = store.threadFor(Number(m[1]), u.id);
    if (!conn) return fail(res, 404, 'No such conversation.');
    if (conn.status === 'closed') return fail(res, 409, 'This conversation has closed.');
    const otherId = conn.from_id === u.id ? conn.to_id : conn.from_id;
    if (store.isBlocked(u.id, otherId)) return fail(res, 403, 'This conversation is closed.');
    if (store.countSince('u:' + u.id, 'message', HOUR) >= L.messagesPerHour) {
      return fail(res, 429, 'Slow down a little.');
    }
    const body = await readJson(req);
    const text = String(body.body || '').trim();
    if (!text) return fail(res, 400, 'Empty message.');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'That message is too long.');
    const id = store.addMessage(conn.id, u.id, text);
    store.note('u:' + u.id, 'message');
    send(res, 201, { id });
  });

  /** Making room. The other person sees that it closed, kindly and with no
   *  reason asked for or given. */
  route('POST', /^\/api\/threads\/(\d+)\/close$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const conn = store.connectionForUser(Number(m[1]), u.id);
    if (!conn) return fail(res, 404, 'No such conversation.');
    if (store.activePairBetween(conn.from_id, conn.to_id)) {
      return fail(res, 409, 'You two are buddies, and this is how you reach each other. End that first.');
    }
    store.closeConnection(conn.id, u.id);
    send(res, 200, { ok: true, talking: store.talking(u.id) });
  });

  // ---- safety ----
  route('POST', /^\/api\/blocks$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const other = store.userById(Number(body.userId));
    if (!other || other.id === u.id) return fail(res, 400, 'No such person.');
    store.block(u.id, other.id);
    send(res, 200, { ok: true });
  });

  route('DELETE', /^\/api\/blocks\/(\d+)$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    store.unblock(u.id, Number(m[1]));
    send(res, 200, { ok: true });
  });

  route('GET', /^\/api\/blocks$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, { blocked: store.blockedBy(u.id) });
  });

  route('POST', /^\/api\/reports$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (store.countSince('u:' + u.id, 'report', DAY) >= L.reportsPerDay) return fail(res, 429, 'Too many reports today.');
    const body = await readJson(req);
    const other = store.userById(Number(body.userId));
    if (!other) return fail(res, 400, 'No such person.');
    // A buddy concern only comes from the question after a pact's day, which
    // checks there was a pact. Here it would let anyone pause anyone.
    const reason = String(body.reason || 'unspecified');
    if (reason === 'buddy-concern') return fail(res, 400, 'That kind of report comes from a buddy card.');
    store.report(u.id, other.id, reason, String(body.detail || ''));
    store.note('u:' + u.id, 'report');
    alertOperator();
    // Reporting also blocks: nobody should have to report and then keep hearing from them.
    store.block(u.id, other.id);
    send(res, 201, { ok: true, blocked: true });
  });

  // ------------------------------------------------------------------ circles
  const norm = (x) => String(x || '').trim().toLowerCase();

  /** Close the books on any confirmed meetup whose time has come and gone:
   *  file it in the ledger, then either roll a recurring one on to its next
   *  date or mark a one-off done. Lazy — it runs when a circle is looked at. */
  function rollCircle(circleId) {
    store.dueMeetups(circleId).forEach((m) => {
      store.recordOccurrence(m);
      const days = (CADENCES[m.cadence] || CADENCES['']).days;
      if (!days) return store.rollMeetup(m.id, null);
      let next = m.starts_at;
      while (next <= Date.now()) next += days * DAY;
      store.rollMeetup(m.id, next);
    });
  }

  /** How long this circle has been able to meet without doing so. */
  function driftOf(c, isReady) {
    const lastMet = store.lastMetAt(c.id);
    const next = store.nextPlanned(c.id);
    const from = Math.max(c.ready_at || 0, lastMet || 0);
    const base = { lastMet, next, metBefore: !!lastMet, nudgeDays: D.nudgeDays, driftDays: D.driftDays };

    if (!isReady || !from) return Object.assign({ stage: 'none', days: 0 }, base);
    if (next) return Object.assign({ stage: 'planned', days: 0 }, base);
    const days = Math.floor((Date.now() - from) / DAY);
    const stage = days >= D.driftDays ? 'drifting' : days >= D.nudgeDays ? 'nudge' : 'ok';
    return Object.assign({ stage, days }, base);
  }

  /** Whether this person can open a one-to-one thread with that one, and if
   *  not, the reason in the words the UI shows. Narrow on purpose: nobody
   *  gets a private message from someone who has not spoken in the circle,
   *  in either direction, so it can never be a cold approach. */
  function sideThread(circleId, me, them) {
    const no = (why) => ({ canMessage: false, whyNot: why, threadId: null });
    if (them.id === me.id) return no(null);
    if (store.isBlocked(me.id, them.id)) return no(null);
    const conn = store.connectionBetween(me.id, them.id);
    if (conn && conn.status === 'accepted') {
      return { canMessage: true, whyNot: null, threadId: conn.id };
    }
    if (conn && conn.status === 'pending') {
      return no('There is already an introduction waiting with them.');
    }
    // A declined connection used to fall through to `canMessage: true`, and
    // the route then inserted a second row for the same pair. One direction
    // hit UNIQUE(from_id, to_id) and surfaced as a 500; the other succeeded
    // and left the pair holding `declined` and `accepted` at once, which
    // connectionBetween then resolved by whichever SQLite reached first. The
    // real answer is neither: somebody said no, and a side door is not the
    // place to overturn it. block() also writes `declined`, so this covers
    // "they blocked me and then unblocked me" the same way.
    if (conn && conn.status === 'declined') {
      return no('That introduction was already answered.');
    }
    if (!store.canIntroduce(conn)) return no(overText(conn));
    const full = roomProblem(me, them);
    if (full) return no(full[1]);
    if (!them.open_to_direct) return no(them.display + ' only takes introductions.');
    if (BOND.bothSpoken && !store.saidIn(circleId, me.id)) {
      return no('Say something to the circle first.');
    }
    if (BOND.bothSpoken && !them.said) return no('Once they have said something here.');
    return { canMessage: true, whyNot: null, threadId: null };
  }

  /** Everything the UI needs about one circle, from this person's angle.
   *  `deep` adds what only the circle's own page shows, and costs a query per
   *  question the circle has asked — so the list of sixty does without it. */
  function viewCircle(c, u, trust, deep, mineVisible) {
    const stats = store.circleStats(c.id);
    const interests = c.interests !== undefined && c.interests !== null
      ? String(c.interests).split(',').filter(Boolean)
      : store.circleInterests(c.id);
    const mem = store.memberOf(c.id, u.id);
    const app = mem ? null : store.myApplication(c.id, u.id);
    // The caller can pass this in when it is looping: it is the same person's
    // interests for every circle in the list, and asking the database sixty
    // times for one answer is sixty queries to learn it once.
    const mine = mineVisible
      || store.interestsOf(u.id).filter((r) => r.visible).map((r) => r.interest);
    const overlap = interests.filter((i) => mine.indexOf(i) !== -1);
    const sameCity = !!norm(c.city) && norm(c.city) === norm(u.city);
    const full = stats.members >= c.cap;

    let apply = { ok: true, waitlist: false, why: null };
    if (c.status !== 'open') apply = { ok: false, waitlist: false, why: 'This circle is closed.' };
    else if (mem || app) apply = { ok: false, waitlist: false, why: null };
    else if (!sameCity) {
      apply = { ok: false, waitlist: false, why: norm(u.city)
        ? `This circle is in ${c.city}. Yours says ${u.city}.`
        : 'Add your city on the You tab first — circles are local.' };
    } else if (trust.tier < c.min_trust) {
      apply = { ok: false, waitlist: false, why: `Needs the "${TRUST_LABELS[c.min_trust]}" tier. ${trust.missing[0] || ''}`.trim() };
    } else if (full) {
      apply = { ok: true, waitlist: true, why: 'Full right now — you would join the waiting list.' };
    }

    // The first time a circle could have met, note when that was: the drift
    // clock runs from here.
    const rd = readiness(stats, R);
    if (rd.ready && !c.ready_at) {
      store.markReady(c.id);
      c.ready_at = Date.now();
    }

    // How deep the questions have earned the right to go, and whether anyone
    // is currently hanging. Members only: neither is any of a stranger's
    // business. The nudge is cheap enough to carry on a card in the list; the
    // ladder is not, and only the circle's own page draws it.
    const disc = mem && deep ? disclosureOf(store.promptRuns(c.id), DI) : null;
    let respond = null;
    if (mem) {
      const un = store.lastUnanswered(c.id);
      // Never shown to the person who is waiting. "Nobody replied to you" is
      // not something to tell the one it happened to.
      if (un && un.userId !== u.id && Date.now() - un.at >= DI.respondAfterHours * HOUR) {
        respond = { display: un.display, at: un.at, hours: DI.respondAfterHours };
      }
    }

    // What the circle *is*, as against what it is doing this week: how long
     // it has been going, how much of it there has been, and who has turned up
     // to all of it. Entitativity, in Campbell's word — and it is the one
     // thing a group thread cannot show you about itself.
    const story = mem && deep ? (() => {
      const reg = store.regulars(c.id);
      return {
        since: c.created_at, days: stats.days,
        occurrences: reg.total, regulars: reg.names,
        maxChars: WANTS.maxChars, minChars: WANTS.minChars
      };
    })() : null;

    return {
      id: c.id, name: c.name, city: c.city, blurb: c.blurb, question: c.question,
      hostId: c.host_id, hostName: c.host_name || (store.userById(c.host_id) || {}).display || null,
      cap: c.cap, minTrust: c.min_trust, minTrustLabel: TRUST_LABELS[c.min_trust],
      status: c.status, createdAt: c.created_at,
      interests, overlap: overlap.length, overlapIds: overlap, sameCity,
      goal: c.goal || null,
      members: stats.members, room: Math.max(0, c.cap - stats.members),
      live: {
        messages: stats.messages, week: stats.weekMessages,
        speakers: stats.weekSpeakers, lastAt: stats.lastAt
      },
      stale: !!(mem && (!stats.lastAt || Date.now() - stats.lastAt > 6 * DAY)),
      readiness: rd,
      readyAt: c.ready_at || null,
      drift: driftOf(c, rd.ready),
      met: store.metCount(c.id),
      hours: {
        mine: hallLadder(store.hoursOf(u.id, c.id)),
        circle: Math.round(store.circleHours(c.id) * 10) / 10
      },
      disclosure: disc,
      respond,
      story,
      myRole: mem ? mem.role : null,
      myApplication: app ? { id: app.id, status: app.status, at: app.created_at } : null,
      pending: c.pending === undefined ? undefined : c.pending,
      apply
    };
  }

  /**
   * How this person would round out a circle (src/personality.js): one plain
   * line for them, and a number the ranking uses. Null unless they have sent
   * their answers and three or more of the circle's other members have.
   * Nobody's scores leave the server: the line names traits, not people.
   */
  function circleFit(mine, members, userId) {
    if (!mine) return null;
    const others = (members || []).filter((m) => m.userId !== userId);
    return PERSONALITY.fit(mine, others);
  }

  /** Overlap first, then whether it is alive, then whether it has room. How
   *  someone would fit the mix only breaks ties: it never lifts a circle
   *  over one that scores higher on any of those, and it is not in `score`,
   *  so the number sent back cannot be unpicked into a fit. */
  function rankCircles(list, interestOverride) {
    const want = interestOverride && interestOverride.length ? interestOverride : null;
    return list.map((v) => {
      const overlap = want ? v.interests.filter((i) => want.indexOf(i) !== -1).length : v.overlap;
      const alive = v.live.week > 0 ? 1 : 0;
      v.score = overlap * 4 + (v.sameCity ? 3 : 0) + alive * 2
        + Math.min(2, v.live.speakers) + (v.room > 0 ? 1 : 0);
      if (want) v.overlap = overlap;
      return v;
    }).sort((a, b) => b.score - a.score || (b.fitScore || 0) - (a.fitScore || 0)
      || b.live.week - a.live.week || b.id - a.id);
  }

  function requireMember(req, res, id) {
    const u = currentUser(req);
    if (!u) { fail(res, 401, 'Sign in first.'); return null; }
    const c = store.circleById(id);
    if (!c) { fail(res, 404, 'No such circle.'); return null; }
    const mem = store.memberOf(c.id, u.id);
    if (!mem) { fail(res, 403, 'That is a members-only conversation.'); return null; }
    return { u, c, mem };
  }

  route('GET', /^\/api\/circles$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const url = new URL(req.url, 'http://x');
    const trust = trustOf(u, store);
    const override = String(url.searchParams.get('interests') || '').split(',').filter(Boolean);

    // This listed every circle twice and then asked, once per row, a question
    // the row already answered. rollCircle only ever writes to meetups and
    // their occurrences, attendance and RSVPs — never to `circles` — so the
    // second listing came back byte for byte the same as the first; and
    // my_role is already selected, so the memberOf call per row was a query
    // to learn something that was sitting in the result. At seventy circles
    // the route ran 816 statements, and the client polls it.
    const rows = store.listCircles(u.id, {});
    rows.forEach((c) => { if (c.my_role) rollCircle(c.id); });
    // Asked once rather than once per circle: it is the same person every time.
    const mineVisible = store.interestsOf(u.id).filter((r) => r.visible).map((r) => r.interest);
    let views = rows.map((c) => viewCircle(c, u, trust, false, mineVisible));
    const city = url.searchParams.get('city');
    if (city) views = views.filter((v) => norm(v.city) === norm(city) || v.myRole);

    const mine = views.filter((v) => v.myRole);
    // Personality fit, for circles this person is not in. One query for all
    // of them. The number feeds the ranking; only the line is shown.
    const myTraits = store.circleTraitsOf(u.id);
    const others = views.filter((v) => !v.myRole);
    const traits = myTraits ? store.bigFiveInCircles(others.map((v) => v.id)) : {};
    others.forEach((v) => {
      const f = circleFit(myTraits, traits[v.id], u.id);
      v.fitScore = f ? f.score : null;
      v.fit = f && f.line ? f.line : null;
    });
    const open = rankCircles(others, override);
    open.forEach((v) => { delete v.fitScore; });

    send(res, 200, {
      mine, circles: open, trust, rule: R, capRange: CAP_RANGE, turningUp: turningUp(u.id),
      // Whether this person's personality answers are on the server, so the
      // page can offer to send the ones kept in the browser.
      personality: { sent: !!myTraits, takenAt: myTraits ? myTraits.taken_at : null, minMembers: PERSONALITY.MIN_MEMBERS },
      trustLabels: TRUST_LABELS, prompts: PROMPTS.length, promptSets: PROMPT_SETS,
      hall: HALL, cadences: CADENCES, planAsk: PLAN_ASK,
      me: { id: u.id, city: u.city, display: u.display }
    });
  });

  route('POST', /^\/api\/circles$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const trust = trustOf(u, store);
    if (trust.tier < 2) {
      return fail(res, 403, 'Starting a circle needs the "Introduced" tier: ' + trust.missing.slice(0, 2).join(' '));
    }
    if (store.countSince('u:' + u.id, 'circle', 7 * DAY) >= L.circlesPerWeek) {
      return fail(res, 429, `You can start ${L.circlesPerWeek} circles a week. Tend the ones you have.`);
    }
    const body = await readJson(req);
    const name = String(body.name || '').trim();
    const city = String(body.city || u.city || '').trim();
    const blurb = String(body.blurb || '').trim();
    const question = String(body.question || '').trim();
    const interests = cleanInterests(body.interests).map((i) => i.id).slice(0, 4);

    if (name.length < 3 || name.length > 60) return fail(res, 400, 'Give it a name of 3–60 characters.');
    if (!city) return fail(res, 400, 'A circle needs a city.');
    if (blurb.length < 40) return fail(res, 400, 'Say what this circle is for, in 40 characters or more.');
    if (question.length < 10) return fail(res, 400, 'Ask applicants something — that question is the whole vetting step.');
    if (!interests.length) return fail(res, 400, 'Pick at least one interest so people can find it.');

    const cap = capOf(body.cap, CAP_RANGE.default);
    const minTrust = Math.min(3, Math.max(1, Number(body.minTrust) || 1));

    const id = store.createCircle({ name, city, blurb, question, hostId: u.id, cap, minTrust, interests, goal: cleanGoal(body.goal) });
    store.note('u:' + u.id, 'circle');
    store.addCircleMessage(id, null, `${u.display} started this circle. ${PROMPTS[0]}`, 'system');
    send(res, 201, { circle: viewCircle(store.circleById(id), u, trust) });
  });

  route('GET', /^\/api\/circles\/(\d+)$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    let c = store.circleById(Number(m[1]));
    if (!c) return fail(res, 404, 'No such circle.');
    if (store.memberOf(c.id, u.id)) {
      rollCircle(c.id);
      c = store.circleById(c.id);
    }
    const trust = trustOf(u, store);
    const v = viewCircle(c, u, trust, true);
    const mem = !!v.myRole;

    // A non-member sees the shopfront: what it is, how busy, what it will ask
    // them. Never the conversation, and never who is in it.
    if (!mem) {
      return send(res, 200, {
        circle: v, trust, rule: R, members: null, meetups: [], occurrences: [], confirm: [],
        cadences: CADENCES, hall: HALL, promptSets: PROMPT_SETS, planAsk: PLAN_ASK,
        safety: globalThis.FYC.MEETUP_SAFETY
      });
    }

    const members = store.circleMembers(c.id).map((p) => Object.assign({
      id: p.id, display: p.display, city: p.city, answers: answersOf(p.id),
      role: p.role, joinedAt: p.joined_at, said: p.said, vouches: p.vouches,
      verified: !!p.email_verified, hours: Math.round(store.hoursOf(p.id, c.id) * 10) / 10,
      iVouched: store.hasVouched(c.id, u.id, p.id),
      canVouch: p.id !== u.id && p.said > 0 && !store.hasVouched(c.id, u.id, p.id),
      // What the two of you have in common, which the group thread never
      // says out loud. Visible interests only, on both sides.
      shared: p.id === u.id ? [] : store.sharedInterests(u.id, p.id),
      // What they said they came for, in their own words.
      wants: p.wants || ''
    }, sideThread(c.id, u, p)));
    const meetups = store.meetupsFor(c.id).map((k) => {
      const rsvps = store.rsvpsFor(k.id);
      const mineR = store.myRsvp(k.id, u.id);
      return {
        id: k.id, title: k.title, place: k.place, startsAt: k.starts_at, details: k.details,
        org: k.org_name ? { id: k.org_id, name: k.org_name, url: k.org_url } : null,
        quorum: k.quorum, yes: k.yes, maybe: k.maybe, status: k.status,
        cadence: k.cadence || '', cadenceLabel: (CADENCES[k.cadence] || CADENCES['']).label,
        hours: k.hours, recurring: !!k.cadence,
        proposer: k.proposer_name, proposerId: k.proposer_id,
        myRsvp: mineR ? mineR.answer : null,
        // Your own if-then plan, returned to nobody but you.
        myPlan: mineR ? mineR.plan || '' : '',
        going: rsvps.filter((r) => r.answer === 'yes').map((r) => r.display)
      };
    });

    // Asked once for the circle, not once per application.
    const memberTraits = store.bigFiveInCircles([c.id])[c.id];
    send(res, 200, {
      circle: v, trust, rule: R, members, meetups,
      cadences: CADENCES, hall: HALL, promptSets: PROMPT_SETS, planAsk: PLAN_ASK,
      wants: WANTS,
      // What has already happened, and anything this person has not yet said
      // whether they turned up to. Hours are only banked on a yes here.
      occurrences: store.occurrencesFor(c.id, 10).map((o) => ({
        id: o.id, title: o.title, startsAt: o.starts_at, hours: o.hours, attended: o.attended
      })),
      confirm: store.unconfirmedFor(c.id, u.id).map((o) => ({
        id: o.id, title: o.title, startsAt: o.starts_at, hours: o.hours,
        // The others who said yes and have not said they were there.
        others: store.expectedAt(o.id).filter((p) => p.user_id !== u.id && p.attended === null)
          .map((p) => ({ id: p.user_id, display: p.display }))
      })),
      meetNeeds: meetNeeds(u), turningUp: turningUp(u.id),
      safety: globalThis.FYC.MEETUP_SAFETY,
      applications: v.myRole === 'host' || members.length > 2 ? store.applicationsFor(c.id).map((a) => ({
        id: a.id, userId: a.user_id, answers: answersOf(a.user_id),
        display: a.display, city: a.city, answer: a.answer,
        // How they would round out the members' mix, as one line. Never
        // their answers or scores.
        fit: (() => {
          const f = circleFit(store.circleTraitsOf(a.user_id), memberTraits, a.user_id);
          return f && f.line ? f.line : null;
        })(),
        status: a.status, at: a.created_at, vouches: a.vouches, verified: !!a.email_verified,
        seconds: a.seconds, iSeconded: store.hasSeconded(a.id, u.id),
        interests: String(a.interests || '').split(',').filter(Boolean)
      })) : []
    });
  });

  route('PATCH', /^\/api\/circles\/(\d+)$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    if (got.mem.role !== 'host') return fail(res, 403, 'Only the host can change this.');
    const body = await readJson(req);
    const blurb = String(body.blurb || got.c.blurb).trim();
    const question = String(body.question || got.c.question).trim();
    if (blurb.length < 40) return fail(res, 400, 'Keep the description at 40 characters or more.');
    if (question.length < 10) return fail(res, 400, 'Keep a real joining question.');
    const cap = capOf(body.cap, got.c.cap, store.memberCount(got.c.id));
    const minTrust = Math.min(3, Math.max(1, Number(body.minTrust) || got.c.min_trust));
    store.updateCircle(got.c.id, { blurb, question, cap, minTrust });
    send(res, 200, { circle: viewCircle(store.circleById(got.c.id), got.u, trustOf(got.u, store)) });
  });

  route('POST', /^\/api\/circles\/(\d+)\/close$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    if (got.mem.role !== 'host') return fail(res, 403, 'Only the host can close a circle.');
    store.closeCircle(got.c.id);
    store.addCircleMessage(got.c.id, null, 'The host closed this circle to new people.', 'system');
    send(res, 200, { ok: true });
  });

  // ---- applying: a written answer, then the circle's own say-so ----
  route('POST', /^\/api\/circles\/(\d+)\/apply$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const c = store.circleById(Number(m[1]));
    if (!c) return fail(res, 404, 'No such circle.');
    const trust = trustOf(u, store);
    const v = viewCircle(c, u, trust);
    if (v.myRole) return fail(res, 409, 'You are already in this circle.');
    if (v.myApplication) return fail(res, 409, 'You have already applied.');
    if (!v.apply.ok) return fail(res, 403, v.apply.why || 'You cannot apply to this circle.');
    if (store.countSince('u:' + u.id, 'apply', DAY) >= L.applicationsPerDay) {
      return fail(res, 429, `${L.applicationsPerDay} applications a day is the limit. Wait for a reply.`);
    }
    const body = await readJson(req);
    const answer = String(body.answer || '').trim();
    if (answer.length < 40) {
      return fail(res, 400, 'Answer the question in 40 characters or more. This is what the circle reads.');
    }
    const id = store.applyToCircle(c.id, u.id, answer, v.apply.waitlist ? 'waitlisted' : 'pending');
    store.note('u:' + u.id, 'apply');
    send(res, 201, { id, status: v.apply.waitlist ? 'waitlisted' : 'pending' });
  });

  route('DELETE', /^\/api\/circles\/(\d+)\/apply$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    store.withdrawApplication(Number(m[1]), u.id);
    send(res, 200, { ok: true });
  });

  route('POST', /^\/api\/circles\/(\d+)\/applications\/(\d+)\/(approve|decline|second)$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const app = store.applicationById(Number(m[2]));
    if (!app || app.circle_id !== got.c.id) return fail(res, 404, 'No such application.');
    if (app.status === 'approved' || app.status === 'declined') return fail(res, 409, 'Already decided.');
    const host = got.mem.role === 'host';
    const action = m[3];

    if (action === 'second') {
      if (host) return fail(res, 400, 'As host you can approve it outright.');
      if (store.hasSeconded(app.id, got.u.id)) return fail(res, 409, 'You have already seconded this.');
      store.secondApplication(app.id, got.u.id);
      // Two members carry it without the host: vetting belongs to the circle.
      if (store.secondsFor(app.id) >= 2) return admit(res, got, app);
      return send(res, 200, { seconds: store.secondsFor(app.id), status: app.status });
    }
    if (!host) return fail(res, 403, 'Only the host decides outright — you can second it instead.');
    if (action === 'decline') {
      store.decideApplication(app.id, 'declined');
      return send(res, 200, { status: 'declined' });
    }
    return admit(res, got, app);
  });

  /** Approve an application, respecting the cap by shunting overflow to the list. */
  function admit(res, got, app) {
    if (store.memberCount(got.c.id) >= got.c.cap) {
      store.decideApplication(app.id, 'waitlisted');
      return send(res, 200, { status: 'waitlisted', why: 'The circle is at its cap.' });
    }
    store.decideApplication(app.id, 'approved');
    store.addMember(got.c.id, app.user_id, 'member');
    const who = store.userById(app.user_id);
    store.addCircleMessage(got.c.id, null,
      `${who ? who.display : 'Someone'} joined. ${PROMPTS[store.memberCount(got.c.id) % PROMPTS.length]}`, 'system');
    send(res, 201, { status: 'approved' });
  }

  route('POST', /^\/api\/circles\/(\d+)\/leave$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    if (got.mem.role === 'host' && store.memberCount(got.c.id) > 1) {
      return fail(res, 409, 'Hand the circle on or close it before leaving — people are relying on it.');
    }
    rollCircle(got.c.id);
    store.yesesIn(got.c.id, got.u.id).forEach((k) => dropOut(got.u, k));
    store.removeMember(got.c.id, got.u.id);
    if (store.memberCount(got.c.id) === 0) store.closeCircle(got.c.id);
    else store.addCircleMessage(got.c.id, null, `${got.u.display} left the circle.`, 'system');
    send(res, 200, { ok: true });
  });

  route('DELETE', /^\/api\/circles\/(\d+)\/members\/(\d+)$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    if (got.mem.role !== 'host') return fail(res, 403, 'Only the host can remove someone.');
    const target = Number(m[2]);
    if (target === got.u.id) return fail(res, 400, 'Use leave for yourself.');
    if (!store.memberOf(got.c.id, target)) return fail(res, 404, 'They are not in this circle.');
    store.removeMember(got.c.id, target);
    store.addCircleMessage(got.c.id, null, 'The host removed someone from this circle.', 'system');
    send(res, 200, { ok: true });
  });

  // ---- the conversation ----
  route('GET', /^\/api\/circles\/(\d+)\/messages$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const url = new URL(req.url, 'http://x');
    const since = Number(url.searchParams.get('since') || 0);
    const rows = store.circleMessages(got.c.id, since);
    // A question handed to particular people travels with their names, so the
    // conversation never has to guess who it was for.
    const names = {};
    if (rows.some((r) => r.invites)) {
      store.circleMembers(got.c.id).forEach((p) => { names[p.id] = p.display; });
    }
    send(res, 200, { messages: rows.map((r) => {
      const ids = String(r.invites || '').split(',').map(Number).filter(Boolean);
      delete r.invites;
      r.invited = ids.map((i) => ({ id: i, display: names[i] || 'someone who left' }));
      return r;
    }) });
  });

  route('POST', /^\/api\/circles\/(\d+)\/messages$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    if (store.countSince('u:' + got.u.id, 'cmessage', HOUR) >= L.circleMessagesPerHour) {
      return fail(res, 429, 'Slow down a little.');
    }
    const body = await readJson(req);
    const text = String(body.body || '').trim();
    if (!text) return fail(res, 400, 'Empty message.');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'That message is too long.');
    const id = store.addCircleMessage(got.c.id, got.u.id, text, 'chat');
    store.note('u:' + got.u.id, 'cmessage');
    store.markCircleRead(got.c.id, got.u.id, id);
    send(res, 201, { id, readiness: readiness(store.circleStats(got.c.id), R) });
  });

  route('POST', /^\/api\/circles\/(\d+)\/read$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const body = await readJson(req);
    store.markCircleRead(got.c.id, got.u.id, Number(body.lastId) || 0);
    send(res, 200, { ok: true });
  });

  /** Post the next unused question. A dead group chat is the default state of
   *  every group chat; this is the cheapest thing that fixes it. The question
   *  comes from whichever set the circle has earned: three sets, each more
   *  personal than the last, and a set opens only once the one below it has
   *  been answered by more than one person. */
  route('POST', /^\/api\/circles\/(\d+)\/prompt$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    // Posting another question to a circle that has been able to meet for a
    // month is the avoidance, not the cure. This is the one place the app
    // refuses to help you keep talking — and it is checked before the rate
    // limit, because "wait twelve hours" is the wrong thing to be told here.
    const dr = driftOf(got.c, readiness(store.circleStats(got.c.id), R).ready);
    if (dr.stage === 'drifting') {
      return fail(res, 409, `This circle has been ready to meet for ${dr.days} days. Another question is not what it needs — propose something.`);
    }
    if (Date.now() - store.lastPromptAt(got.c.id) < 12 * HOUR) {
      return fail(res, 429, 'One prompt every twelve hours. Let the last one breathe.');
    }
    const disc = disclosureOf(store.promptRuns(got.c.id), DI);
    const used = store.promptsUsed(got.c.id);
    const unused = (list) => list.filter((t) => used.indexOf(t) === -1);
    // The earned set first; if it is used up, anything still unasked rather
    // than nothing — a circle that has worked through fifteen questions does
    // not need to be told to wait.
    const next = unused(PROMPT_SETS[disc.depth - 1].prompts)[0]
      || unused(PROMPTS)[0]
      || PROMPTS[used.length % PROMPTS.length];
    // And it is handed to whoever has not spoken lately. Preece et al.: the
    // usual reason somebody reads a group for weeks without posting is not
    // indifference, it is that nobody ever asked them anything. Never the
    // person who pressed the button, and never the same people as last time.
    const invited = store.quietMembers(got.c.id, {
      quietMs: Q.quietHours * HOUR,
      graceMs: Q.graceHours * HOUR,
      skip: store.lastInvites(got.c.id).concat([got.u.id]),
      limit: Q.invite
    });
    const id = store.addCircleMessage(got.c.id, null, next, 'prompt', invited.map((p) => p.id));
    send(res, 201, {
      id, body: next, disclosure: disc, invited: invited.map((p) => p.display)
    });
  });

  /** Your one line on what you want out of this circle.
   *
   *  Lickel et al. (2000): shared goals are among the features that make a
   *  set of people read as a group rather than an aggregate. Postmes et al.
   *  (2005): an identity induced from what the members themselves say is held
   *  harder than one deduced from a label handed down. The host already wrote
   *  what the circle is; this is what the people in it came for, and it is
   *  theirs. An empty string clears it, because changing your mind in public
   *  should not need an apology. */
  route('POST', /^\/api\/circles\/(\d+)\/wants$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const body = await readJson(req);
    const text = String(body.wants || '').trim().slice(0, WANTS.maxChars);
    if (text && text.length < WANTS.minChars) {
      return fail(res, 400, `A few more words than that — ${WANTS.minChars} characters or more.`);
    }
    store.setWants(got.c.id, got.u.id, text);
    send(res, 200, { wants: text });
  });

  /** A thread with one person from the circle.
   *
   *  Ren, Kraut & Kiesler (2007): attachment to a group is either to the group
   *  and its subject, or to the particular people in it. A single group thread
   *  can only ever build the first kind, and the second is what survives the
   *  group going quiet. So: a door to one person — but a narrow one. You have
   *  both already spoken here, which is what stops it being a cold DM, and the
   *  thread lands in Messages like any other conversation, under the same
   *  blocking, reporting and rate limits. */
  route('POST', /^\/api\/circles\/(\d+)\/threads$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const body = await readJson(req);
    const them = store.circleMembers(got.c.id).filter((p) => p.id === Number(body.userId))[0];
    if (!them) return fail(res, 404, 'They are not in this circle.');

    const gate = sideThread(got.c.id, got.u, them);
    if (!gate.canMessage) return fail(res, 403, gate.whyNot || 'You cannot message this person.');
    // The hourly message cap, which this route never applied: it charged the
    // introduction budget and only on the first message, so every message
    // after that through this door was uncapped and unrecorded.
    if (store.countSince('u:' + got.u.id, 'message', HOUR) >= L.messagesPerHour) {
      return fail(res, 429, 'Slow down a little.');
    }
    const text = String(body.body || '').trim();
    if (text.length < 10) return fail(res, 400, 'Write at least a sentence.');
    if (text.length > MAX_MESSAGE) return fail(res, 400, 'That message is too long.');

    let threadId = gate.threadId;
    if (!threadId) {
      threadId = store.createAccepted(got.u.id, them.id);
    }
    store.addMessage(threadId, got.u.id, text);
    store.note('u:' + got.u.id, 'message');
    send(res, 201, { threadId });
  });

  route('POST', /^\/api\/circles\/(\d+)\/vouch$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const body = await readJson(req);
    const target = Number(body.userId);
    if (target === got.u.id) return fail(res, 400, 'You cannot vouch for yourself.');
    if (!store.memberOf(got.c.id, target)) return fail(res, 404, 'They are not in this circle.');
    // A vouch has to mean "we have talked", or it is just a follow button.
    const said = store.circleMembers(got.c.id).filter((p) => p.id === target)[0];
    if (!said || said.said < 1) return fail(res, 400, 'Vouch for someone once they have said something here.');
    store.vouch(got.c.id, got.u.id, target);
    send(res, 201, { vouches: store.vouchCount(target) });
  });

  // ---- turning up ----
  /** Someone's own misses, and until when they rest, if they do. */
  function turningUp(userId) {
    const list = store.noShows(userId, Date.now() - TURNING_UP.windowDays * DAY);
    const until = list.length >= TURNING_UP.misses ? list[0].at + TURNING_UP.restDays * DAY : 0;
    return {
      misses: list.map((n) => ({ meetupId: n.meetup_id, title: n.title, circle: n.circle, startsAt: n.starts_at,
        late: n.kind === 'late', occurrenceId: n.occurrence_id || null })),
      restUntil: until > Date.now() ? until : null
    };
  }
  const resting = (userId) => turningUp(userId).restUntil;
  const restText = (until) => 'You said yes twice and it did not happen, so new meetups and buddies are resting until ' +
    new Date(until).toISOString().slice(0, 10) + '. Only you can see this. If you were there, say so under People.';

  /** What meeting in person still takes, on top of being a member. */
  function meetNeeds(u) {
    if (!membersOnly) return [];
    const out = [];
    if (u.selfie_at < Date.now() - VET.selfieKeptDays * DAY) out.push('selfie');
    if (!store.bigFiveOf(u.id)) out.push('bigFive');
    return out;
  }
  /** Answers the request and returns true if they cannot promise to come. */
  function meetBlocks(res, u) {
    const until = resting(u.id);
    if (until) { send(res, 403, { error: restText(until), restUntil: until }); return true; }
    const need = meetNeeds(u);
    if (!need.length) return false;
    send(res, 403, { error: 'Before you meet: ' + need.map((k) => NEED_TEXT[k]).join(', and ') + '. Once, in about four minutes.',
      needs: need, stage: 'meet' });
    return true;
  }
  const isLate = (k) => k.status === 'on' && !!k.starts_at && k.starts_at - Date.now() < TURNING_UP.noticeMs;
  /** Taking back a yes. Late, it is a miss of theirs, and the circle is told
   *  they are not coming, since people are about to set off. */
  function dropOut(u, k) {
    if (!isLate(k)) return;
    store.addNoShow(u.id, k.id, k.starts_at, 'late');
    // Said once for each date: back in and out again is not news to anyone.
    const said = `late-${k.id}-${k.starts_at}`;
    if (store.countSince('u:' + u.id, said, 7 * DAY)) return;
    store.note('u:' + u.id, said);
    store.addCircleMessage(k.circle_id, null, `${u.display} can’t make ${k.title} after all.`, 'system');
  }

  // ---- meetups: only after the circle has actually talked ----
  route('POST', /^\/api\/circles\/(\d+)\/meetups$/, async (req, res, m) => {
    const got = requireMember(req, res, Number(m[1]));
    if (!got) return;
    const stats = store.circleStats(got.c.id);
    const rd = readiness(stats, R);
    if (!rd.ready) {
      const short = rd.checks.filter((c) => c.have < c.need)
        .map((c) => `${c.need - c.have} more ${c.label}`).join(', ');
      return fail(res, 409, 'Not yet — this circle still needs ' + short + '. Talk first.');
    }
    if (meetBlocks(res, got.u)) return;
    if (store.countSince('u:' + got.u.id, 'meetup', DAY) >= L.meetupsPerDay) {
      return fail(res, 429, 'That is enough proposals for one day.');
    }
    const body = await readJson(req);
    const title = String(body.title || '').trim();
    const place = String(body.place || '').trim();
    const startsAt = Number(body.startsAt) || null;
    const cadence = Object.prototype.hasOwnProperty.call(CADENCES, body.cadence || '') ? (body.cadence || '') : '';
    const hours = Math.min(12, Math.max(0.5, Number(body.hours) || 2));
    const plan = String(body.plan || '').trim();
    if (title.length < 4) return fail(res, 400, 'Say what you would do.');
    if (place.length < 3) return fail(res, 400, 'Name a public place to meet.');
    if (!startsAt) return fail(res, 400, 'Pick a date and time — a plan without one is a wish.');
    if (startsAt < Date.now() - HOUR) return fail(res, 400, 'Pick a time that has not happened yet.');
    // Proposing something counts as your yes, so it carries a plan like one.
    if (plan.length < INTENTION.minChars) return fail(res, 400, PLAN_ASK);

    // The one piece of a meetup that becomes an href for everybody else in
    // the circle. It arrived in a request body, was truncated to 300
    // characters and stored, and nothing anywhere asked what scheme it was —
    // so a member could anchor a meetup to `javascript:…` and have it run in
    // the app's origin, with their session, for every other member who
    // clicked the place's name. The page's CSP does not stop that: a
    // javascript: URL is governed by script-src, and this one says
    // 'unsafe-inline'. Through the UI it is always one of the app's own
    // listings; a request body is not the UI. The client refuses to render a
    // non-http(s) href as well — this is the half that stops it being stored.
    const orgUrl = String(body.orgUrl || '');
    if (orgUrl && !/^https?:\/\//i.test(orgUrl)) {
      return fail(res, 400, 'A link has to be an ordinary web address.');
    }

    const id = store.createMeetup({
      circleId: got.c.id, proposerId: got.u.id, title, place, startsAt,
      details: String(body.details || ''),
      orgId: body.orgId, orgName: body.orgName, orgUrl,
      quorum: quorumFor(stats.members), cadence, hours, plan
    });
    store.note('u:' + got.u.id, 'meetup');
    const repeats = cadence ? ` ${CADENCES[cadence].label.toLowerCase()}` : '';
    store.addCircleMessage(got.c.id, null,
      `${got.u.display} proposed: ${title} — ${place}${repeats}. It is on once ${quorumFor(stats.members)} of you say yes.`, 'system');
    send(res, 201, { id, quorum: quorumFor(stats.members), cadence, hours });
  });

  route('POST', /^\/api\/meetups\/(\d+)\/rsvp$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const k = store.meetupById(Number(m[1]));
    if (!k) return fail(res, 404, 'No such meetup.');
    if (!store.memberOf(k.circle_id, u.id)) return fail(res, 403, 'Members only.');
    if (k.status === 'cancelled') return fail(res, 409, 'That was cancelled.');
    const body = await readJson(req);
    const answer = ['yes', 'maybe', 'no'].indexOf(body.answer) === -1 ? null : body.answer;
    if (!answer) return fail(res, 400, 'Answer yes, maybe or no.');
    // Only a yes needs a plan: a maybe promises nothing and a no costs nobody
    // anything. A yes counts towards the quorum other people are relying on,
    // which is exactly the intention an if-then plan is for.
    const plan = String(body.plan || '').trim();
    if (answer === 'yes' && plan.length < INTENTION.minChars) return fail(res, 400, PLAN_ASK);
    const was = store.myRsvp(k.id, u.id);
    const wasYes = !!was && was.answer === 'yes';
    // One that has been and gone is settled by who was there, not by this.
    if (k.status === 'done' || (k.starts_at && k.starts_at < Date.now())) {
      // A late yes must not switch on one that never reached its number.
      return fail(res, 409, k.status === 'proposed' ? 'That time has passed, and not enough people had said yes. Propose another.'
        : 'This has already started. Say whether you were there once it is over.');
    }
    if (answer === 'yes' && !wasYes) {
      if (meetBlocks(res, u)) return;
      // Back in after dropping out late: nothing was missed after all.
      if (k.starts_at) store.clearNoShow(u.id, k.id, k.starts_at);
    }
    if (answer !== 'yes' && wasYes) dropOut(u, k);
    store.rsvp(k.id, u.id, answer, answer === 'yes' ? plan : '');
    const yes = store.yesCount(k.id);
    if (yes >= k.quorum && k.status === 'proposed') {
      store.confirmMeetup(k.id);
      store.addCircleMessage(k.circle_id, null, `It is on: ${k.title} — ${k.place}.`, 'system');
    }
    send(res, 200, { yes, quorum: k.quorum, status: store.meetupById(k.id).status });
  });

  route('POST', /^\/api\/meetups\/(\d+)\/cancel$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const k = store.meetupById(Number(m[1]));
    if (!k) return fail(res, 404, 'No such meetup.');
    const mem = store.memberOf(k.circle_id, u.id);
    if (!mem) return fail(res, 403, 'Members only.');
    if (k.proposer_id !== u.id && mem.role !== 'host') {
      return fail(res, 403, 'Only whoever proposed it, or the host, can call it off.');
    }
    store.cancelMeetup(k.id);
    store.addCircleMessage(k.circle_id, null, `${k.title} is off.`, 'system');
    send(res, 200, { ok: true });
  });

  /** Hours only count when someone says they were actually there. An RSVP is
   *  an intention; this is the record. */
  route('POST', /^\/api\/occurrences\/(\d+)\/attended$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const o = store.occurrenceById(Number(m[1]));
    if (!o) return fail(res, 404, 'No such meetup.');
    // Someone marked as missing can always answer, even having left since.
    const marked = store.noShows(u.id, 0).some((n) => n.occurrence_id === o.id);
    if (!marked && !store.memberOf(o.circle_id, u.id)) return fail(res, 403, 'Members only.');
    if (!marked && Date.now() - o.starts_at > 30 * DAY) return fail(res, 409, 'Too long ago to log.');
    const body = await readJson(req);
    const there = body.attended !== false;
    const expected = store.expectedAt(o.id);
    const before = expected.filter((p) => p.user_id === u.id)[0];
    store.setAttendance(o.id, u.id, there);
    if (there) {
      // Their word settles it, over anyone else's.
      store.clearNoShow(u.id, o.meetup_id, o.starts_at);
      // And who else said they would be, and was not. Only someone who was
      // there can say, only of people who had promised, and never over
      // somebody who has said they were.
      (Array.isArray(body.missing) ? body.missing : []).map(Number).forEach((id) => {
        const p = expected.filter((x) => x.user_id === id)[0];
        if (before && p && id !== u.id && p.attended !== 1) store.addNoShow(id, o.meetup_id, o.starts_at, 'absent');
      });
    } else if (before) {
      store.addNoShow(u.id, o.meetup_id, o.starts_at, 'absent');
    }
    send(res, 200, {
      hours: hallLadder(store.hoursOf(u.id, o.circle_id)),
      circleHours: Math.round(store.circleHours(o.circle_id) * 10) / 10
    });
  });

  // ------------------------------------------------------------------ buddies
  const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

  // ------------------------------------------------------------------ joining
  const JOIN_TEXT = {
    email: 'confirm your email', linkedin: 'link your LinkedIn', city: 'add your city',
    answers: 'answer three questions', rules: 'agree to the ground rules'
  };
  /** What is left of joining, in the order the screens ask for it. */
  function joinNeeds(u) {
    if (!membersOnly) return [];
    const j = store.joiningOf(u.id), out = [];
    if (!u.email_verified) out.push('email');
    if (!store.linkedinOf(u.id)) out.push('linkedin');
    if (!String(u.city || '').trim()) out.push('city');
    if (!j.hoping || !j.bring || !j.free) out.push('answers');
    if (!j.agreed_at) out.push('rules');
    return out;
  }

  function joinState(u) {
    const j = store.joiningOf(u.id), li = store.linkedinOf(u.id);
    return {
      needs: joinNeeds(u), meetNeeds: meetNeeds(u),
      email: u.email || '', emailVerified: !!u.email_verified,
      linkedin: li ? { first: u.display, photo: !!li.photo } : null, linkedinReady: liReady,
      city: u.city || '', hoping: j.hoping, bring: j.bring, free: j.free.split(',').filter(Boolean),
      agreed: !!j.agreed_at,
      questions: JOIN.QUESTIONS, freeTimes: JOIN.FREE_TIMES, rules: JOIN.GROUND_RULES,
      answerMin: JOIN.ANSWER.min, answerMax: JOIN.ANSWER.max, turningUp: turningUp(u.id)
    };
  }

  route('GET', /^\/api\/join$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, joinState(u));
  });

  /** One screen at a time: whatever is sent is checked and kept, so stopping
   *  half way loses nothing. The city goes through PATCH /api/me. */
  route('POST', /^\/api\/join$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (store.countSince('u:' + u.id, 'join', DAY) >= L.joinTriesPerDay) {
      return fail(res, 429, 'That is a lot of tries in one day. What you have saved is kept; carry on tomorrow.');
    }
    const body = await readJson(req);
    store.note('u:' + u.id, 'join');
    const was = store.joiningOf(u.id), next = {};
    const others = store.otherAnswers(u.id);
    for (const { id } of JOIN.QUESTIONS) {
      if (body[id] === undefined) continue;
      const text = String(body[id] || '').trim();
      const otherId = id === 'hoping' ? 'bring' : 'hoping';
      const problem = JOIN.answerProblem(text, {
        other: body[otherId] === undefined ? was[otherId] : String(body[otherId] || ''),
        others: others.map((o) => o[id])
      });
      if (problem) return send(res, 400, { error: problem, field: id });
      next[id] = text;
    }
    if (body.free !== undefined) {
      const picked = Array.isArray(body.free) ? body.free : [];
      const ids = JOIN.FREE_TIMES.map((t) => t.id).filter((id) => picked.indexOf(id) !== -1);
      if (!ids.length) return send(res, 400, { error: 'Pick at least one time you are usually free.', field: 'free' });
      next.free = ids.join(',');
    }
    next.agreed = body.agree === true;
    store.saveJoining(u.id, next);
    send(res, 200, joinState(store.userById(u.id)));
  });

  // ------------------------------------------------------------------ vetting
  const poseText = (id) => (POSES.filter((p) => p.id === id)[0] || { text: '' }).text;
  const redirect = (res, to) => send(res, 302, '', { Location: to });
  // Back to wherever they set off from: the joining screens, or the checks.
  const back = (what, u) => (membersOnly && u && !store.isMember(u.id) ? '/#joining=' : '/?tab=plan#vetting=') + what;
  const paused = (userId) => store.openBuddyConcerns(userId) >= VET.concernPause;
  /** LinkedIn linked and a selfie young enough to start a pact with: asked
   *  of the person on the other side too, at the moment of pairing. */
  const vetted = (userId) => {
    const s = store.selfieOf(userId);
    return !!(store.linkedinOf(userId) && s && s.taken_at > Date.now() - VET.selfieFreshDays * DAY &&
      store.bigFiveOf(userId) && (!membersOnly || store.isMember(userId)));
  };

  /** What this person has done towards having a buddy, and what each way
   *  of getting one still needs from them. */
  function vetStatus(u) {
    const li = store.linkedinOf(u.id);
    const s = store.selfieOf(u.id);
    const bf = store.bigFiveOf(u.id);
    const st = {
      email: !!u.email_verified,
      linkedin: li ? { name: li.name, linkedAt: li.linked_at, photo: !!li.photo } : null,
      linkedinReady: liReady,
      selfie: s ? {
        takenAt: s.taken_at, pose: poseText(s.pose),
        fresh: s.taken_at > Date.now() - VET.selfieFreshDays * DAY
      } : null,
      bigFive: bf ? { takenAt: bf.taken_at, scores: { e: bf.e, a: bf.a, c: bf.c, n: bf.n, o: bf.o } } : null,
      paused: paused(u.id),
      turningUp: turningUp(u.id),
      meetNeeds: meetNeeds(u),
      needs: {}
    };
    ['match', 'invite', 'circle', 'local', 'welcome', 'join', 'accept'].forEach((via) => {
      const out = [];
      if (!st.email) out.push('email');
      // Asking to be matched needs only an email (Dec 15, "one outing"):
      // the checks are asked for once you are waiting, and nobody is paired
      // until they are done, so no one does them for a match that never
      // comes and no one is shown to someone unchecked.
      if (via !== 'match') {
        if (!st.selfie || !st.selfie.fresh) out.push('selfie');
        if (!st.linkedin) out.push('linkedin');
        if (!st.bigFive) out.push('bigFive');
      }
      st.needs[via] = out;
    });
    // What still stands between a waiting match and being paired.
    st.needs.pair = [];
    if (!st.selfie || !st.selfie.fresh) st.needs.pair.push('selfie');
    if (!st.linkedin) st.needs.pair.push('linkedin');
    if (!st.bigFive) st.needs.pair.push('bigFive');
    return st;
  }

  const NEED_TEXT = {
    email: 'confirm an email address on the You tab',
    selfie: 'take a live selfie',
    linkedin: 'link your LinkedIn account',
    bigFive: 'answer the twenty personality questions'
  };

  /** Answers the request and returns true if this person cannot go on. */
  function vetBlocks(res, u, via) {
    const st = vetStatus(u);
    if (st.paused) {
      send(res, 403, { error: 'Buddies are paused on this account until a moderator has looked at ' +
        'something raised after a meeting. Who raised it is not shared.', paused: true });
      return true;
    }
    if (st.turningUp.restUntil) {
      send(res, 403, { error: restText(st.turningUp.restUntil), restUntil: st.turningUp.restUntil });
      return true;
    }
    const need = st.needs[via];
    if (need.length) {
      send(res, 403, { error: 'Before a buddy: ' + need.map((k) => NEED_TEXT[k]).join(', ') + '.', needs: need });
      return true;
    }
    return false;
  }

  /** Both people's photos, in the clear, only ever to each other. */
  function sendImage(res, blob, type) {
    const bytes = blob ? sealer.open(blob) : null;
    if (!bytes) return fail(res, 404, 'No photo.');
    send(res, 200, bytes, { 'Content-Type': type || 'image/jpeg', 'Content-Disposition': 'inline' });
  }

  route('GET', /^\/api\/vetting$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, Object.assign(vetStatus(u), {
      bigFiveItems: BIG_FIVE.map((i) => i[1]),
      selfieFreshDays: VET.selfieFreshDays
    }));
  });

  route('GET', /^\/api\/vetting\/photo\/(selfie|linkedin)$/, async (req, res, m) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (m[1] === 'selfie') {
      const s = store.selfieOf(u.id);
      return sendImage(res, s && s.image, 'image/jpeg');
    }
    const li = store.linkedinOf(u.id);
    sendImage(res, li && li.photo, li && li.photo_type);
  });

  /** A pose for the next selfie, chosen here. */
  route('POST', /^\/api\/vetting\/pose$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (store.countSince('u:' + u.id, 'selfie', DAY) >= VET.selfiesPerDay) {
      return fail(res, 429, 'That is enough selfies for one day.');
    }
    store.note('u:' + u.id, 'selfie');
    const p = POSES[crypto.randomInt(POSES.length)];
    store.issuePose(u.id, p.id);
    send(res, 200, { pose: p, minutes: VET.poseMinutes });
  });

  route('POST', /^\/api\/vetting\/selfie$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req, 320 * 1024);
    const p = store.poseOf(u.id);
    if (!p || p.issued_at < Date.now() - VET.poseMinutes * 60000) {
      return fail(res, 409, 'Ask for a pose first. Each one is good for one photo, for ten minutes.');
    }
    if (body.pose !== p.pose) return fail(res, 409, 'That photo was for a different pose. Take it again.');
    const mm = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(body.image || ''));
    if (!mm) return fail(res, 400, 'Take the photo with the camera here.');
    const buf = Buffer.from(mm[1], 'base64');
    if (buf.length < VET.selfieMinBytes || buf.length > VET.selfieMaxBytes) {
      return fail(res, 400, 'That photo is not one the camera here would have taken.');
    }
    // A JPEG starts FF D8 FF and ends FF D9. Anything else is not a photo.
    if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff ||
        buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) {
      return fail(res, 400, 'That photo is not one the camera here would have taken.');
    }
    store.saveSelfie(u.id, sealer.seal(buf), p.pose);
    pairWaiting(u);
    send(res, 200, vetStatus(u));
  });

  route('POST', /^\/api\/vetting\/selfie\/delete$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    store.deleteSelfie(u.id);
    send(res, 200, vetStatus(u));
  });

  // Taking the answers back: the matcher and the circles list stop using
  // them at once. The copy in the browser is the person's own to clear.
  route('DELETE', /^\/api\/vetting\/bigfive$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    if (store.countSince('u:' + u.id, 'bigfive', DAY) >= L.bigFivePerDay) {
      return fail(res, 429, `You can send or remove these ${L.bigFivePerDay} times a day.`);
    }
    store.deleteBigFive(u.id);
    store.note('u:' + u.id, 'bigfive');
    send(res, 200, vetStatus(u));
  });

  route('POST', /^\/api\/vetting\/bigfive$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const answers = Array.isArray(body.answers) ? body.answers : [];
    const scores = scoreBigFive(answers);
    if (!scores) return fail(res, 400, 'Answer all twenty, each from 1 to 5.');
    if (store.countSince('u:' + u.id, 'bigfive', DAY) >= L.bigFivePerDay) {
      return fail(res, 429, `You can send or remove these ${L.bigFivePerDay} times a day.`);
    }
    store.saveBigFive(u.id, answers, scores);
    store.note('u:' + u.id, 'bigfive');
    pairWaiting(u);
    send(res, 200, vetStatus(u));
  });

  route('POST', /^\/api\/vetting\/linkedin\/unlink$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    store.unlinkLinkedin(u.id, paused(u.id));
    send(res, 200, vetStatus(u));
  });

  // LinkedIn sign-in (OpenID Connect, authorization code). LinkedIn documents
  // PKCE only for native apps, so this is the confidential-client flow: the
  // code is exchanged here, with the client secret, and never reaches the
  // browser. What binds the return trip to the browser that set off is a
  // cookie of its own. The session cookie is SameSite=Strict, so it is not
  // sent on LinkedIn's redirect back; without this cookie, someone could
  // start a link on their own account, send the LinkedIn page to somebody
  // else, and have that person's LinkedIn attached to their account.
  const FLOW_COOKIE = 'li_flow';
  function flowCookie(value, maxAge) {
    const bits = [`${FLOW_COOKIE}=${value}`, 'Path=/api/vetting/linkedin', 'HttpOnly', 'SameSite=Lax',
      `Max-Age=${maxAge}`];
    if (secure) bits.push('Secure');
    return bits.join('; ');
  }
  const redirectUriFor = (req) => LI.fake ? origin(req) + '/api/vetting/linkedin/callback' : LI.redirectUri;

  route('GET', /^\/api\/vetting\/linkedin\/start$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return redirect(res, back('signin'));
    if (!liReady) return redirect(res, back('linkedin-off', u));
    if (store.countSince('u:' + u.id, 'linkedin', HOUR) >= 10) return redirect(res, back('linkedin-slow', u));
    store.note('u:' + u.id, 'linkedin');
    const state = crypto.randomBytes(24).toString('base64url');
    const browser = crypto.randomBytes(24).toString('base64url');
    store.saveOauthState(sha(state), sha(browser), u.id, Date.now() + VET.oauthMinutes * 60000);
    res.setHeader('Set-Cookie', flowCookie(browser, VET.oauthMinutes * 60));
    const q = new URLSearchParams({
      response_type: 'code', client_id: LI.clientId || 'fake', redirect_uri: redirectUriFor(req),
      state, scope: 'openid profile'
    });
    redirect(res, (LI.fake ? '/api/vetting/linkedin/fake' : LI.authorizeUrl) + '?' + q.toString());
  });

  /** Development only: LinkedIn's part, played by this server. */
  route('GET', /^\/api\/vetting\/linkedin\/fake$/, async (req, res) => {
    if (!LI || !LI.fake) return fail(res, 404, 'No such endpoint.');
    const qs = new URL(req.url, 'http://x').searchParams;
    const out = new URLSearchParams({
      code: 'fake-' + crypto.randomBytes(9).toString('base64url'), state: qs.get('state') || ''
    });
    redirect(res, '/api/vetting/linkedin/callback?' + out.toString());
  });

  /** The code for a name, a stable id and a photo URL. Throws on anything odd. */
  async function linkedinIdentity(code, redirectUri) {
    if (LI.fake) {
      if (!/^fake-[A-Za-z0-9_-]{8,}$/.test(code)) throw new Error('not a fake code');
      return { sub: code, name: 'Test Person ' + code.slice(5, 9).toUpperCase(), first: 'Test', picture: null };
    }
    const tok = await LI.fetch(LI.tokenUrl, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: redirectUri,
        client_id: LI.clientId, client_secret: LI.clientSecret
      }).toString()
    });
    if (!tok.ok) throw new Error('token endpoint answered ' + tok.status);
    const t = await tok.json();
    if (!t || typeof t.access_token !== 'string') throw new Error('no access token');
    const info = await LI.fetch(LI.userinfoUrl, {
      redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + t.access_token, Accept: 'application/json' }
    });
    if (!info.ok) throw new Error('userinfo answered ' + info.status);
    const p = await info.json();
    const name = String((p && p.name) || [p && p.given_name, p && p.family_name].filter(Boolean).join(' ')).trim();
    if (!p || !p.sub || !name) throw new Error('no identity in userinfo');
    // "Mary Ann" stays whole when LinkedIn says so; without given_name, the
    // first word of the name is the best there is.
    const first = String(p.given_name || name.split(/\s+/)[0]).trim();
    return { sub: String(p.sub), name, first, picture: typeof p.picture === 'string' ? p.picture : null };
  }

  /** LinkedIn's photo of them, fetched once. Only from LinkedIn's own image
   *  host, over https, with no redirects followed, and small. */
  async function linkedinPhoto(url) {
    if (!url) return null;
    try {
      const where = new URL(url);
      if (where.protocol !== 'https:' || !/(^|\.)licdn\.com$/.test(where.hostname)) return null;
      const r = await LI.fetch(where.href, { redirect: 'error', signal: AbortSignal.timeout(8000) });
      const type = String(r.headers.get('content-type') || '').split(';')[0].trim();
      if (!r.ok || (type !== 'image/jpeg' && type !== 'image/png')) return null;
      if (Number(r.headers.get('content-length') || 0) > VET.photoMaxBytes) return null;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (!bytes.length || bytes.length > VET.photoMaxBytes) return null;
      return { bytes, type };
    } catch (e) { return null; }
  }

  route('GET', /^\/api\/vetting\/linkedin\/callback$/, async (req, res) => {
    const qs = new URL(req.url, 'http://x').searchParams;
    res.setHeader('Set-Cookie', flowCookie('', 0));
    if (!liReady) return redirect(res, back('linkedin-off'));
    const row = store.takeOauthState(sha(qs.get('state') || ''));
    const browser = cookies(req)[FLOW_COOKIE];
    if (!row || row.expires_at < Date.now() || !browser || sha(browser) !== row.browser) {
      return redirect(res, back('linkedin-expired', row && store.userById(row.user_id)));
    }
    const u = store.userById(row.user_id);
    if (!u || u.suspended) return redirect(res, back('linkedin-expired'));
    // Worked out now, while they have not been joined by this.
    const home = back('', u);
    if (qs.get('error') || !qs.get('code')) return redirect(res, home + 'linkedin-cancelled');
    let who;
    try {
      who = await linkedinIdentity(qs.get('code'), redirectUriFor(req));
    } catch (e) {
      if (log) log(`${new Date().toISOString()} linkedin sign-in failed: ${e && e.message}`);
      return redirect(res, home + 'linkedin-failed');
    }
    const subHash = sha('linkedin:' + who.sub);
    const taken = () => {
      const t = store.linkedinBySub(subHash);
      return (t && t.user_id !== u.id) || store.linkedinHeld(subHash, u.id);
    };
    if (taken()) return redirect(res, home + 'linkedin-taken');
    const photo = await linkedinPhoto(who.picture);
    // Asked again after the fetch: another account may have linked the same
    // LinkedIn while it ran. The UNIQUE index is the last word either way.
    if (taken()) return redirect(res, home + 'linkedin-taken');
    try {
      store.linkLinkedin(u.id, {
        subHash, name: who.name,
        photo: photo ? sealer.seal(photo.bytes) : null, photoType: photo ? photo.type : ''
      });
    } catch (e) {
      if (/UNIQUE/.test(String(e && e.message))) return redirect(res, home + 'linkedin-taken');
      throw e;
    }
    // The name other members see. One somebody typed is what made this place
    // feel anonymous, so it is LinkedIn's first name and cannot be edited.
    store.setDisplay(u.id, who.first);
    pairWaiting(u);
    redirect(res, home + 'linkedin-linked');
  });

  /** One side of a pact, read from a request body: the place, the day, the
   *  plan. Returns { side } or { error }. Nothing here becomes a link: the
   *  client finds the place's page from its own dataset by id. */
  function readSide(body) {
    const orgId = String(body.orgId || '').trim().slice(0, 80);
    const orgName = String(body.orgName || '').trim().slice(0, 120);
    const cityName = String(body.cityName || '').trim().slice(0, 60);
    const due = Math.floor(Number(body.due));
    const plan = String(body.plan || '').trim();
    const interests = (Array.isArray(body.interests) ? body.interests : [])
      .filter((id) => typeof id === 'string' && INTERESTS[id]).slice(0, 8);
    if (!orgId || orgName.length < 2) return { error: 'Pick a place you have saved.' };
    if (!Number.isFinite(due) || due <= 0) return { error: 'Pick the day you will have done the first step by.' };
    if (due < Date.now()) return { error: 'Pick a day that has not gone yet.' };
    if (due > Date.now() + BUDDY.maxAheadDays * DAY) {
      return { error: 'Pick a day in the next three months. Further out than that is a wish, not a first step.' };
    }
    if (plan.length < INTENTION.minChars) return { error: PLAN_ASK };
    if (plan.length > BUDDY.planMax) return { error: 'Keep the plan to a sentence or two.' };
    return { side: { orgId, orgName, cityName, due, plan, interests, goal: cleanGoal(body.goal) } };
  }

  /** The things every new pact has to clear, whoever it is with. */
  function canStartBuddy(u, orgId) {
    if (!u.email_verified) {
      return [403, 'Verify your email address first, on the You tab. It is what stands between a buddy and a throwaway account.'];
    }
    if (store.liveBuddyOn(u.id, orgId)) return [409, 'You already have a buddy on this one.'];
    if (store.liveBuddies(u.id) >= BUDDY.maxLive) {
      return [409, `You have ${BUDDY.maxLive} on the go. Finish or end one before starting another.`];
    }
    if (store.countSince('u:' + u.id, 'buddy', DAY) >= L.buddiesPerDay) {
      return [429, 'That is enough new buddies for one day.'];
    }
    return null;
  }

  /** May these two be put together at all? The same answers the circle side
   *  door gives: a block or an answered introduction is not overturned here. */
  function pairable(a, b) {
    if (!a || !b || a.id === b.id || a.suspended || b.suspended) return false;
    if (paused(a.id) || paused(b.id) || resting(a.id) || resting(b.id)) return false;
    if (store.isBlocked(a.id, b.id)) return false;
    const conn = store.connectionBetween(a.id, b.id);
    if (conn && conn.status === 'declined') return false;
    if (store.declinedBetween(a.id, b.id, Date.now() - BUDDY.declineDays * DAY)) return false;
    return !store.livePairBetween(a.id, b.id);
  }

  /** Two buddies need a way to say more than one line. This is the circle
   *  side thread's answer: an ordinary accepted conversation in the inbox,
   *  under the same blocking, reporting and rate limits as every other. A
   *  pending introduction between them has its answer now: they are meeting.
   *  Left pending it would close in a week, and shut their line for a month. */
  function openLine(a, b) {
    const conn = store.connectionBetween(a, b);
    if (conn && conn.status === 'accepted') return conn.id;
    if (conn && conn.status === 'pending') {
      store.decideRequest(conn.id, conn.to_id, 'accepted');
      if (conn.intro) store.addMessage(conn.id, conn.from_id, conn.intro);
      return conn.id;
    }
    if (conn && conn.status !== 'closed' && conn.status !== 'expired') return null;
    return store.createAccepted(a, b);
  }

  /** People from my circles I could ask: both of us have spoken there. */
  function circleOptions(me) {
    const out = [], seen = new Set();
    store.circleIdsOf(me.id).forEach((cid) => {
      if (!store.saidIn(cid, me.id)) return;
      const c = store.circleById(cid);
      store.circleMembers(cid).forEach((p) => {
        if (p.id === me.id || !p.said || seen.has(p.id) || !p.email_verified) return;
        if (!pairable(me, store.userById(p.id))) return;
        seen.add(p.id);
        out.push({ userId: p.id, display: p.display, circleId: cid, circleName: c.name });
      });
    });
    return out;
  }

  function sideView(s) {
    if (!s) return null;
    const stage = s.outcome || (s.due < Date.now() ? 'due' : 'before');
    return {
      orgId: s.org_id, orgName: s.org_name, cityName: s.city_name, due: s.due,
      plan: s.plan, outcome: s.outcome || null, note: s.note || '',
      checkedAt: s.checked_at || null, stage
    };
  }

  /** What a buddy can see of how the other person was vetted: once paired,
   *  and not before. The photos themselves come from /photo/. */
  function vetOf(userId) {
    const li = store.linkedinOf(userId);
    const s = store.selfieOf(userId);
    return {
      selfie: s ? { takenAt: s.taken_at, pose: poseText(s.pose) } : null,
      linkedin: li ? { name: store.userById(userId).display, photo: !!li.photo, linkedAt: li.linked_at } : null
    };
  }

  /** The private question after the day, of pacts that had two people. It
   *  opens once both days have gone, or once both have said how it went —
   *  never on one person's say-so alone, so nobody can pair and complain in
   *  the same minute — and stays open for a month. A pact ended before then
   *  never asks: whoever stepped back early can report, which blocks too. */
  function checkState(b, me) {
    if (!b.b_id || (b.status !== 'active' && b.status !== 'ended')) return null;
    const sides = store.buddySides(b.id);
    const mine = sides.filter((s) => s.user_id === me.id)[0];
    const otherSide = sides.filter((s) => s.user_id !== me.id)[0];
    if (!mine || !otherSide) return null;
    const opens = mine.outcome && otherSide.outcome
      ? Math.max(mine.checked_at || 0, otherSide.checked_at || 0)
      : Math.max(mine.due, otherSide.due);
    const t = Date.now();
    if (opens > t || t - opens > VET.checkDays * DAY) return null;
    if (b.status === 'ended' && (b.ended_at || 0) < opens) return null;
    return { answered: !!store.buddyCheckOf(b.id, me.id) };
  }

  /** Still on, with somebody in it: what a buddy's photos are shown for.
   *  A pact where both went is over, kept on the card or not. */
  function pactOpen(b) {
    if (b.status !== 'active' || !b.b_id) return false;
    return store.buddySides(b.id).filter((s) => s.outcome === 'went').length < 2;
  }

  /** A pact from one person's side. Their buddy's plan is shown to them —
   *  a plan only one person can see is a plan, not a promise. */
  /**
   * Who a waiting match of this person's could be paired with: same city, a
   * shared interest, not blocked or lately declined, and checked. Not the same
   * place: in a new install two people wanting a buddy for one particular
   * farm in the same week is rare, and two wanting to get growing is not.
   * The same goal first, then nearest Big Five when both have one; otherwise whoever has waited
   * longest (the sort is stable). Someone whose LinkedIn or selfie has gone
   * since they started waiting is passed over.
   */
  function partnersFor(u, city, interests, goal) {
    const want = new Set(interests);
    const mine = store.bigFiveOf(u.id);
    return store.waitingIn(city, u.id).filter((w) =>
      w.interests.split(',').some((i) => want.has(i)) && pairable(u, store.userById(w.a_id)) &&
      vetted(w.a_id))
      .map((w) => ({ w, same: goal && w.goal === goal ? 1 : 0, d: traitDistance(mine, store.bigFiveOf(w.a_id)) }))
      .sort((x, y) => y.same - x.same || x.d - y.d)
      .map((x) => x.w);
  }

  /**
   * The local welcomer a newcomer's ask goes to: someone offering in that
   * city, checked, free to be paired with this person, and with room — at
   * most BUDDY.maxWelcomes newcomers at once and their own cap on pacts.
   * Most interests in common with the place first, then whoever has fewest
   * welcomes going, then whoever has offered longest. Never shown as a list:
   * the newcomer learns who once that person says yes.
   */
  function welcomerFor(u, city, interests) {
    const where = cityKey(city);
    if (!where) return null;
    const want = new Set(interests);
    // The cheap tests first, from the one query; the ones that cost a few
    // queries each only for the few left in this city with room.
    return store.welcomers(u.id)
      .filter((w) => w.open_welcomes < BUDDY.maxWelcomes && cityKey(w.city) === where)
      .filter((w) => vetted(w.id) && pairable(u, w) && store.liveBuddies(w.id) < BUDDY.maxLive)
      .map((w) => ({ w, shared: store.interestsOf(w.id).filter((r) => want.has(r.interest)).length }))
      .sort((x, y) => (y.shared - x.shared) || (x.w.open_welcomes - y.w.open_welcomes))
      .map((x) => x.w)[0] || null;
  }

  /** Once someone's checks are done, pair any match of theirs that was
   *  waiting on them. Their waiting pact folds into the other person's, the
   *  same shape a match found at the moment of asking has. */
  function pairWaiting(u) {
    if (!vetted(u.id) || paused(u.id) || resting(u.id)) return;
    store.buddiesFor(u.id).filter((b) => b.status === 'waiting' && b.a_id === u.id).forEach((p) => {
      const s = store.buddySides(p.id).filter((x) => x.user_id === u.id)[0];
      const w = partnersFor(u, p.city, p.interests.split(',').filter(Boolean), s && s.goal)[0];
      if (!w || !s) return;
      // One write: a throw part way must not leave their pact half-paired
      // and this one orphaned.
      store.inTx(() => {
        store.pairBuddy(w.id, u.id);
        store.addBuddySide(w.id, u.id, { orgId: s.org_id, orgName: s.org_name, cityName: s.city_name, due: s.due, plan: s.plan, goal: s.goal });
        store.deleteBuddy(p.id);
        store.markSelfiesUsed([w.a_id, u.id]);
        openLine(w.a_id, u.id);
      });
    });
  }

  function buddyView(b, me) {
    const sides = store.buddySides(b.id);
    const mine = sides.filter((s) => s.user_id === me.id)[0];
    const theirs = sides.filter((s) => s.user_id !== me.id)[0];
    const otherId = b.a_id === me.id ? b.b_id : b.a_id;
    // A welcomer is picked by the server, so who it is stays theirs to
    // share: the newcomer learns the name once they say yes, and never
    // learns who said no or let it lapse.
    const hidden = b.via === 'local' && b.a_id === me.id && !b.paired_at;
    const other = otherId && !hidden ? store.userById(otherId) : null;
    const circle = b.circle_id ? store.circleById(b.circle_id) : null;
    const asksMe = b.status === 'asked' && b.b_id === me.id;
    const m = sideView(mine), t = sideView(theirs);
    return {
      id: b.id, via: b.via, status: b.status,
      startedByMe: b.a_id === me.id,
      asksMe,
      them: other ? { id: other.id, display: other.display } : null,
      // What the local said they are up for, once the newcomer may know who
      // they are: the same moment as their name.
      upFor: b.via === 'local' && b.a_id === me.id && other ? welcomeForOf(other) : undefined,
      circleName: circle ? circle.name : null,
      // Only when both named it: a goal the other does not share is not
      // theirs to read.
      sharedGoal: b.status === 'active' && mine && theirs && mine.goal && mine.goal === theirs.goal ? mine.goal : null,
      mine: m, theirs: b.status === 'active' || asksMe ? t : null,
      expiresAt: b.expires_at || null,
      endedByMe: b.ended_by === me.id,
      bothWent: !!(m && t && m.outcome === 'went' && t.outcome === 'went'),
      needsMe: asksMe || (b.status === 'active' && !!m && m.stage === 'due'),
      // A waiting match: how many checked people it could be paired with now.
      // A number of people, never who: it says the checks are not for nothing.
      // Only whether, never how many: a count read back across made-up
      // cities and interests would say how many people wait where.
      nearby: b.status === 'waiting' && b.a_id === me.id
        ? (partnersFor(me, b.city, b.interests.split(',').filter(Boolean)).length > 0 ? 1 : 0) : undefined,
      vet: other && pactOpen(b) ? vetOf(other.id) : null,
      check: checkState(b, me)
    };
  }

  /** The pact, if this person is in it. Anyone else gets a 404, not a 403:
   *  whether pact 41 exists is not theirs to learn. */
  function requireBuddy(req, res, id) {
    const u = currentUser(req);
    if (!u) { fail(res, 401, 'Sign in first.'); return null; }
    const b = store.buddyById(id);
    if (!b || (b.a_id !== u.id && b.b_id !== u.id)) { fail(res, 404, 'No such buddy.'); return null; }
    return { u, b };
  }

  route('GET', /^\/api\/buddies$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    // A waiting match is retried on every load, not only when its owner
    // finishes the checks: a pause lifted, a block undone, a "no" 30 days
    // old or a pact between the two ended can each make a pair possible
    // later, and nothing else would notice. At most three waiting pacts.
    pairWaiting(u);
    const list = store.buddiesFor(u.id)
      // Something you ended yourself needs no telling about.
      // Unless it still has the private question open: stepping back after
      // a meeting that felt wrong is exactly when someone needs to say so.
      .filter((b) => !(b.ended_by === u.id && (b.status === 'ended' || b.status === 'declined')) ||
        (() => { const c = checkState(b, u); return !!(c && !c.answered); })())
      // A link nobody used, or an ask nobody answered, is the starter's
      // business only. So is one somebody else turned down.
      .filter((b) => b.a_id === u.id || b.status === 'active' || b.status === 'asked' || b.status === 'ended')
      .map((b) => buddyView(b, u));
    send(res, 200, {
      buddies: list,
      needsMe: list.filter((b) => b.needsMe).length,
      verified: !!u.email_verified,
      vetting: vetStatus(u),
      live: store.liveBuddies(u.id), maxLive: BUDDY.maxLive,
      // `findable`: whether an ask could reach them today. Offering stays on
      // when a selfie ages out, but nobody unchecked is sent a newcomer, and
      // the card has to say so rather than go quiet.
      welcomer: {
        on: !!u.welcomer, since: u.welcomer || null, open: store.openWelcomes(u.id), max: BUDDY.maxWelcomes,
        upFor: welcomeForOf(u),
        city: u.city || '', findable: !!u.welcomer && !!cityKey(u.city) && vetted(u.id)
      },
      planAsk: PLAN_ASK, planMin: INTENTION.minChars
    });
  });

  /** Whether anyone could welcome this person in a city right now: yes or
   *  no, never how many or who. Asked by the sheet, to say so before the
   *  newcomer writes a plan for an ask that would go nowhere. */
  route('GET', /^\/api\/buddies\/local$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const city = norm(new URL(req.url, 'http://x').searchParams.get('city'));
    if (!city || !u.email_verified) return send(res, 200, { free: false });
    // A sheet asks once per city per visit. More than that is someone
    // probing towns for whether a welcomer lives there.
    if (store.countSince('u:' + u.id, 'localcheck', HOUR) >= L.localChecksPerHour) {
      return fail(res, 429, 'That is a lot of cities in an hour. Try again later.');
    }
    store.note('u:' + u.id, 'localcheck');
    send(res, 200, { free: !!welcomerFor(u, city, []) });
  });

  route('GET', /^\/api\/buddies\/candidates$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    send(res, 200, { people: circleOptions(u) });
  });

  route('POST', /^\/api\/buddies$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const via = BUDDY_VIA.indexOf(body.via) === -1 ? null : body.via;
    if (!via) return fail(res, 400, 'Say how you want to find a buddy.');
    if (vetBlocks(res, u, via)) return;
    const r = readSide(body);
    if (r.error) return fail(res, 400, r.error);
    const side = r.side;
    const no = canStartBuddy(u, side.orgId);
    if (no) return fail(res, no[0], no[1]);

    if (via === 'match') {
      const city = norm(side.cityName);
      if (!city) return fail(res, 400, 'This place has no city to match on. Invite a friend instead.');
      if (!side.interests.length) return fail(res, 400, 'This place has no interest to match on. Invite a friend instead.');
      // Not checked yet: wait, unpaired and unseen, until the checks are
      // done (pairWaiting runs then). Nobody is shown to anyone before that.
      const found = vetted(u.id) ? partnersFor(u, city, side.interests, side.goal)[0] : null;
      store.note('u:' + u.id, 'buddy');
      // No await between these writes, so no other request can land between
      // finding a waiting pact and taking it.
      if (found) {
        store.pairBuddy(found.id, u.id);
        store.addBuddySide(found.id, u.id, side);
        store.markSelfiesUsed([found.a_id, u.id]);
        openLine(found.a_id, u.id);
        return send(res, 201, { id: found.id, status: 'active' });
      }
      const id = store.createBuddy({
        via, status: 'waiting', aId: u.id, city, interests: side.interests,
        expiresAt: side.due + BUDDY.graceDays * DAY
      });
      store.addBuddySide(id, u.id, side);
      return send(res, 201, { id, status: 'waiting' });
    }

    if (via === 'invite') {
      // The token is shown once, to the person who made it, and only its
      // hash is kept — the same reason a password is not stored. It travels
      // in the link's #fragment, which a browser never sends to a server, so
      // it is in no access log and no Referer header either.
      const token = crypto.randomBytes(24).toString('base64url');
      const id = store.createBuddy({
        via, status: 'invited', aId: u.id, city: norm(side.cityName), interests: side.interests,
        token: sha(token), expiresAt: Date.now() + BUDDY.inviteDays * DAY
      });
      store.addBuddySide(id, u.id, side);
      store.note('u:' + u.id, 'buddy');
      return send(res, 201, { id, status: 'invited', token });
    }

    if (via === 'local') {
      const city = norm(side.cityName);
      if (!city) return fail(res, 400, 'This place has no city to find a local in. Invite a friend instead.');
      const w = welcomerFor(u, city, side.interests);
      if (!w) {
        return send(res, 409, { error: 'Nobody is free to welcome someone in ' + side.cityName +
          ' right now. Someone nearby who is looking too, or a friend, works as well.', noLocal: true });
      }
      const id = store.createBuddy({
        via, status: 'asked', aId: u.id, bId: w.id, city, interests: side.interests,
        expiresAt: Date.now() + BUDDY.inviteDays * DAY
      });
      store.addBuddySide(id, u.id, side);
      store.note('u:' + u.id, 'buddy');
      return send(res, 201, { id, status: 'asked' });
    }

    // via === 'circle'
    const them = store.userById(Number(body.userId));
    const option = circleOptions(u).filter((p) => them && p.userId === them.id)[0];
    if (!option) {
      return fail(res, 403, 'You can ask someone you have both spoken with in one of your circles.');
    }
    const id = store.createBuddy({
      via, status: 'asked', aId: u.id, bId: them.id, city: norm(side.cityName),
      interests: side.interests, circleId: option.circleId,
      expiresAt: Date.now() + BUDDY.inviteDays * DAY
    });
    store.addBuddySide(id, u.id, side);
    store.note('u:' + u.id, 'buddy');
    send(res, 201, { id, status: 'asked' });
  });

  /** What an invite link is for, before anyone signs in to answer it. */
  route('POST', /^\/api\/buddies\/invite$/, async (req, res) => {
    const body = await readJson(req);
    const b = store.buddyByToken(sha(body.token || ''));
    if (!b || (b.expires_at && b.expires_at < Date.now())) {
      return fail(res, 404, 'That invitation has been used, has run out, or was never sent.');
    }
    const from = store.userById(b.a_id);
    const s = store.buddySides(b.id)[0];
    send(res, 200, {
      from: from.display,
      place: { orgId: s.org_id, orgName: s.org_name, cityName: s.city_name, due: s.due },
      expiresAt: b.expires_at
    });
  });

  route('POST', /^\/api\/buddies\/join$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const body = await readJson(req);
    const b = store.buddyByToken(sha(body.token || ''));
    if (!b || (b.expires_at && b.expires_at < Date.now())) {
      return fail(res, 404, 'That invitation has been used, has run out, or was never sent.');
    }
    if (b.a_id === u.id) return fail(res, 400, 'That is your own invitation. Send it to someone.');
    // What is theirs to put right comes first, with its reason.
    // A friend is vetted like anyone else, and joins like anyone else.
    if (vetBlocks(res, u, 'join')) return;
    const from = store.userById(b.a_id);
    if (!pairable(from, u)) return fail(res, 403, 'This invitation cannot be accepted.');
    if (!vetted(b.a_id)) {
      return fail(res, 409, 'Whoever sent this has not finished their own checks yet. Ask them to, then open the link again.');
    }
    const r = readSide(body);
    if (r.error) return fail(res, 400, r.error);
    if (store.liveBuddies(u.id) >= BUDDY.maxLive) {
      return fail(res, 409, `You have ${BUDDY.maxLive} on the go. Finish or end one before starting another.`);
    }
    store.pairBuddy(b.id, u.id);
    store.addBuddySide(b.id, u.id, r.side);
    store.markSelfiesUsed([b.a_id, u.id]);
    openLine(b.a_id, u.id);
    send(res, 200, { id: b.id, status: 'active' });
  });

  route('POST', /^\/api\/buddies\/(\d+)\/accept$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    const { u, b } = got;
    if (b.status !== 'asked' || b.b_id !== u.id) return fail(res, 409, 'There is nothing here to accept.');
    if (vetBlocks(res, u, 'accept')) return;
    // Checked again here, not only when asked: a week is long enough for one
    // of them to have been suspended or for a block to have gone the other way.
    const asker = store.userById(b.a_id);
    if (!asker || asker.suspended || paused(asker.id) || resting(asker.id) || store.isBlocked(asker.id, u.id)) {
      return fail(res, 409, 'This can no longer be accepted.');
    }
    if (!vetted(asker.id)) {
      return fail(res, 409, 'They have not finished their own checks since asking. It can be accepted once they have.');
    }
    if (store.liveBuddies(u.id) >= BUDDY.maxLive) {
      return fail(res, 409, `You have ${BUDDY.maxLive} on the go. Finish or end one before starting another.`);
    }
    const r = readSide(await readJson(req));
    if (r.error) return fail(res, 400, r.error);
    store.pairBuddy(b.id, u.id);
    store.addBuddySide(b.id, u.id, r.side);
    store.markSelfiesUsed([b.a_id, u.id]);
    openLine(b.a_id, u.id);
    send(res, 200, { id: b.id, status: 'active' });
  });

  route('POST', /^\/api\/buddies\/(\d+)\/decline$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    if (got.b.status !== 'asked' || got.b.b_id !== got.u.id) return fail(res, 409, 'There is nothing here to answer.');
    store.setBuddyStatus(got.b.id, 'declined', got.u.id);
    send(res, 200, { ok: true });
  });

  /** Went, or did not. Either is a complete answer and neither is scored. */
  route('POST', /^\/api\/buddies\/(\d+)\/checkin$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    if (got.b.status !== 'active') return fail(res, 409, 'This is not a pact any more.');
    const body = await readJson(req);
    if (typeof body.went !== 'boolean') return fail(res, 400, 'Say whether you went.');
    // Once. A miss is answered with a new day (/again), not by rewriting it.
    const mineNow = store.buddySides(got.b.id).filter((s) => s.user_id === got.u.id)[0];
    if (mineNow && mineNow.outcome) return fail(res, 409, 'You have already said. Pick a new day instead.');
    const note = String(body.note || '').trim();
    if (note.length > BUDDY.noteMax) return fail(res, 400, 'Keep it to a line or two.');
    store.checkIn(got.b.id, got.u.id, body.went ? 'went' : 'missed', note);
    send(res, 200, { buddy: buddyView(store.buddyById(got.b.id), got.u) });
  });

  /** A new day and a new plan, once the last one has come and gone. */
  route('POST', /^\/api\/buddies\/(\d+)\/again$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    if (got.b.status !== 'active') return fail(res, 409, 'This is not a pact any more.');
    const mine = store.buddySides(got.b.id).filter((s) => s.user_id === got.u.id)[0];
    const stage = sideView(mine).stage;
    if (stage !== 'missed' && stage !== 'due') return fail(res, 409, 'Your day has not come yet.');
    const body = await readJson(req);
    const r = readSide(Object.assign({}, body, { orgId: mine.org_id, orgName: mine.org_name }));
    if (r.error) return fail(res, 400, r.error);
    store.recommit(got.b.id, got.u.id, r.side.due, r.side.plan);
    send(res, 200, { buddy: buddyView(store.buddyById(got.b.id), got.u) });
  });

  /** A fresh invite link: the old one stops working. */
  route('POST', /^\/api\/buddies\/(\d+)\/link$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    if (got.b.status !== 'invited' || got.b.a_id !== got.u.id) return fail(res, 409, 'There is no invitation out on this.');
    const token = crypto.randomBytes(24).toString('base64url');
    store.setBuddyToken(got.b.id, sha(token), Date.now() + BUDDY.inviteDays * DAY);
    send(res, 200, { token });
  });

  /** The other person's selfie or LinkedIn photo, to their buddy only, while
   *  the pact is on. */
  route('GET', /^\/api\/buddies\/(\d+)\/photo\/(selfie|linkedin)$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    const otherId = got.b.a_id === got.u.id ? got.b.b_id : got.b.a_id;
    if (!otherId || !pactOpen(got.b)) return fail(res, 404, 'No photo.');
    if (m[2] === 'selfie') {
      const s = store.selfieOf(otherId);
      return sendImage(res, s && s.image, 'image/jpeg');
    }
    const li = store.linkedinOf(otherId);
    sendImage(res, li && li.photo, li && li.photo_type);
  });

  /** Did anything feel off? Asked once; never shown to the other person. */
  route('POST', /^\/api\/buddies\/(\d+)\/check$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    const c = checkState(got.b, got.u);
    if (!c || c.answered) return fail(res, 409, 'There is nothing to answer here.');
    const body = await readJson(req);
    if (typeof body.off !== 'boolean') return fail(res, 400, 'Say whether anything felt off.');
    const note = String(body.note || '').trim();
    if (note.length > VET.noteMax) return fail(res, 400, 'Keep it under a thousand characters.');
    const otherId = got.b.a_id === got.u.id ? got.b.b_id : got.b.a_id;
    store.saveBuddyCheck(got.b.id, got.u.id, body.off);
    if (body.off) {
      store.report(got.u.id, otherId, 'buddy-concern',
        '[buddy pact ' + got.b.id + '] ' + (note || '(no detail given)'));
      alertOperator();
    }
    send(res, 200, { ok: true });
  });

  /** Either side can stop, at any point, with nothing to explain. */
  route('POST', /^\/api\/buddies\/(\d+)\/end$/, async (req, res, m) => {
    const got = requireBuddy(req, res, Number(m[1]));
    if (!got) return;
    // Only something still going can be ended, so a second call cannot
    // rewrite who stepped back, or turn a no into an "ended".
    if (['waiting', 'invited', 'asked', 'active'].indexOf(got.b.status) === -1) {
      return fail(res, 409, 'This has already finished.');
    }
    if (got.b.status === 'asked' && got.b.b_id === got.u.id) {
      store.setBuddyStatus(got.b.id, 'declined', got.u.id);
    } else {
      store.setBuddyStatus(got.b.id, 'ended', got.u.id);
    }
    send(res, 200, { ok: true });
  });

  // One call for every badge in the header.
  route('GET', /^\/api\/unread$/, async (req, res) => {
    const u = currentUser(req);
    if (!u) return fail(res, 401, 'Sign in first.');
    const rows = store.circleUnread(u.id);
    const intros = store.requestsFor(u.id).incoming.length;
    let pending = 0;
    store.listCircles(u.id, {}).forEach((c) => {
      const mem = store.memberOf(c.id, u.id);
      if (mem && mem.role === 'host') pending += c.pending || 0;
    });
    // Only what needs this person: an ask waiting on their answer, or their
    // own day come and gone with no word on it. A buddy checking in is not
    // counted — nothing about it needs doing.
    const buddies = store.buddiesFor(u.id).filter((b) =>
      (b.status === 'asked' && b.b_id === u.id) ||
      (b.status === 'active' && store.buddySides(b.id).some((s) =>
        s.user_id === u.id && !s.outcome && s.due < Date.now()))).length;
    send(res, 200, {
      circles: rows.reduce((n, r) => n + r.unread, 0),
      byCircle: rows, intros, pending, buddies
    });
  });

  // ---- static files ----
  // Only what the browser actually needs. An allowlist rather than a denylist,
  // so adding a file to the repo can never accidentally publish it.
  const SERVE_EXACT = new Set([
    'index.html', 'privacy.html', 'terms.html', 'robots.txt', 'site.webmanifest',
    'sitemap.xml', 'sw.js'
  ]);
  const SERVE_DIRS = ['assets/', 'src/'];

  // Which commit this server runs, for the build line on You. From git when
  // the server runs in a checkout; in an image, which has no .git, from
  // BUILD_COMMIT (deploy/up.sh passes it); otherwise there is no build.json.
  const BUILD = (() => {
    if (process.env.BUILD_COMMIT) {
      return { commit: String(process.env.BUILD_COMMIT).slice(0, 12), branch: process.env.BUILD_BRANCH || '',
        built: process.env.BUILD_DATE || '', dirty: false };
    }
    try {
      const git = (args) => require('node:child_process').execFileSync('git', args,
        { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).toString().trim();
      return { commit: git(['rev-parse', '--short', 'HEAD']), branch: git(['rev-parse', '--abbrev-ref', 'HEAD']),
        built: git(['log', '-1', '--format=%cs']), dirty: git(['status', '--porcelain', '--untracked-files=no']) !== '' };
    } catch (e) { return null; }
  })();

  function serveStatic(req, res, pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
    } catch (e) {
      return fail(res, 404, 'Not found');
    }
    // Normalise first, then check: '..' must not survive into the final path.
    rel = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
    const allowed = SERVE_EXACT.has(rel) || SERVE_DIRS.some((d) => rel.startsWith(d));
    if (!allowed || rel.includes('..')) return fail(res, 404, 'Not found');

    const target = path.join(ROOT, rel);
    if (!target.startsWith(ROOT + path.sep)) return fail(res, 404, 'Not found');

    fs.readFile(target, (err, data) => {
      if (err) return fail(res, 404, 'Not found');
      // The HTML must always be revalidated or a deploy never reaches anyone;
      // the assets it references are safe to cache for a short while.
      //
      // They also need an ETag. Without one "must-revalidate" has nothing to
      // revalidate against, so a changed script stayed invisible for the full
      // five minutes — and because the page itself does revalidate, a deploy
      // handed people new HTML driving old JavaScript.
      //
      // The worker is in with the pages: it decides what every other file
      // gets served from, so a stale copy of it outlives a deploy by
      // whatever it cached. It is the one file that must never be held.
      const isPage = rel.endsWith('.html') || rel === 'sw.js';
      const tag = '"' + crypto.createHash('sha1').update(data).digest('base64url').slice(0, 22) + '"';
      if (req.headers['if-none-match'] === tag) {
        res.writeHead(304, { 'ETag': tag, 'Cache-Control': isPage ? 'no-cache' : 'public, max-age=300, must-revalidate' });
        return res.end();
      }
      send(res, 200, data, {
        'Content-Type': MIME[path.extname(target)] || 'application/octet-stream',
        'ETag': tag,
        'Cache-Control': isPage ? 'no-cache' : 'public, max-age=300, must-revalidate'
      });
    });
  }

  // Uptime checks need something cheap that also proves the database answers.
  route('GET', /^\/api\/health$/, async (req, res) => {
    let db = 'ok';
    try { store.ping(); } catch (e) { db = 'error'; }
    send(res, db === 'ok' ? 200 : 503, {
      status: db === 'ok' ? 'ok' : 'degraded',
      db,
      uptime: Math.round(process.uptime()),
      version: VERSION
    });
  });

  const server = http.createServer(async (req, res) => {
    const started = Date.now();
    res.on('finish', () => {
      if (!log) return;
      // One line per request: method, path, status, ms. No query strings, no
      // bodies, no cookies — none of that should end up in a log file.
      const pathOnly = String(req.url || '').split('?')[0];
      log(`${new Date().toISOString()} ${req.method} ${pathOnly} ${res.statusCode} ${Date.now() - started}ms`);
    });
    try {
      const pathname = new URL(req.url, 'http://x').pathname;
      if (pathname.startsWith('/api/')) {
        // Nothing the API returns should ever be cached, by a browser or a
        // proxy. Set once here rather than per route, where it gets forgotten.
        res.setHeader('Cache-Control', 'no-store');
        if (req.method !== 'GET' && !sameOrigin(req)) return fail(res, 403, 'Cross-origin requests are not allowed.');
        for (const r of routes) {
          const m = pathname.match(r.pattern);
          if (!m || r.method !== req.method) continue;
          if (membersOnly && !OPEN_API.test(pathname)) {
            const u = currentUser(req);
            if (!u) return fail(res, 401, 'Sign in first.');
            const needs = joinNeeds(u);
            if (needs.length) {
              return send(res, 403, { error: 'Finish joining first: ' + needs.map((k) => JOIN_TEXT[k]).join(', ') + '.',
                needs, stage: 'join' });
            }
          }
          return await r.handler(req, res, m);
        }
        return fail(res, 404, 'No such endpoint.');
      }
      if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
      // One address. A page asked for under any other name this server answers
      // to (an older domain, the host's own) moves to PUBLIC_URL, path and
      // query kept. The API above is left alone: health checks come by IP.
      const host = String(req.headers.host || '').toLowerCase();
      if (secure && baseUrl && host && host !== new URL(baseUrl).host) {
        const u = new URL(req.url, 'http://x');
        return send(res, 301, '', { Location: baseUrl + u.pathname + u.search, 'Cache-Control': 'public, max-age=86400' });
      }
      // Links in emails are pages; the front end reads the token from them.
      if (pathname === '/verify' || pathname === '/reset' || pathname === '/unsubscribe') return serveStatic(req, res, '/index.html');
      if (pathname === '/build.json') {
        res.setHeader('Cache-Control', 'no-store');
        if (!BUILD) return fail(res, 404, 'Not found');
        // A public server says which commit, not its branch or whether it
        // runs uncommitted code.
        return send(res, 200, process.env.SECURE === '1' ? { commit: BUILD.commit, built: BUILD.built } : BUILD);
      }
      serveStatic(req, res, pathname);
    } catch (err) {
      // This used to be `fail(res, 400, err.message)` for everything, which
      // got two things wrong at once. A constraint violation or a TypeError
      // is not the caller's fault, and calling it 400 tells them — and any
      // monitoring watching status codes — that it was. And err.message on
      // an internal fault is our own text: a column name, a file path, the
      // SQL that failed. Only the errors we raise deliberately say anything.
      if (err instanceof BadRequest) return fail(res, 400, err.message);
      if (log) {
        const pathOnly = String(req.url || '').split('?')[0];
        log(`${new Date().toISOString()} ERROR ${req.method} ${pathOnly} ${err && err.stack || err}`);
      }
      fail(res, 500, 'Something went wrong at our end.');
    }
  });

  /** Stop accepting connections, finish what is in flight, close the database. */
  function shutdown(signal) {
    if (log) log(`${new Date().toISOString()} shutting down on ${signal}`);
    server.close(() => {
      try { store.db.close(); } catch (e) { /* already closed */ }
      process.exit(0);
    });
    // Do not hang forever on a stuck connection.
    setTimeout(() => process.exit(0), 8000).unref();
  }

  return { server, store, shutdown, sweepWaiting, routes };
}

module.exports = { createApp, hashPassword, verifyPassword, DEFAULT_LIMITS };

if (require.main === module) {
  // A PORT that is not a number reaches listen() as NaN, where it throws a
  // RangeError — twelve lines of stack trace about `options.port`, from a
  // process that will not start because of one environment variable. The
  // other two reasons it cannot start each get a sentence; so does this one.
  const port = process.env.PORT === undefined ? 4000 : Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`\nPORT=${JSON.stringify(process.env.PORT)} is not a port number. ` +
                  'Give it a whole number up to 65535, or leave it unset for 4000.\n');
    process.exit(1);
  }
  // LinkedIn sign-in for buddy vetting: the app registered at
  // developer.linkedin.com with "Sign In with LinkedIn using OpenID Connect".
  // LINKEDIN_FAKE=1 plays LinkedIn's part on a developer's own machine.
  const env = process.env;
  const { checkProduction, serverOptions } = require('./preflight.js');
  // Every setting createApp takes from the environment, in one tested place.
  const options = serverOptions(env);
  const linkedin = options.linkedin;
  if (env.LINKEDIN_FAKE === '1' && env.SECURE === '1') {
    console.error('\nLINKEDIN_FAKE=1 is for local development and cannot run with SECURE=1.\n');
    process.exit(1);
  }
  if (linkedin && !linkedin.fake && !(linkedin.clientSecret && linkedin.redirectUri)) {
    console.error('\nLINKEDIN_CLIENT_ID is set, so LINKEDIN_CLIENT_SECRET and LINKEDIN_REDIRECT_URI (or PUBLIC_URL) must be too.\n');
    process.exit(1);
  }
  // SECURE=1 is the one sign this is a real deployment, so that is when the
  // production settings are checked: an error stops it here, with every
  // problem listed at once, rather than one at a time in front of the people
  // it was meant for. `npm run preflight` prints the same list on demand.
  if (env.SECURE === '1') {
    const { errors, warnings } = checkProduction(env);
    warnings.forEach((w) => console.warn('preflight warning: ' + w));
    if (errors.length) {
      console.error('\nNot starting: this is SECURE=1, and the production settings are not right yet.\n' +
        errors.map((e) => '  ✗ ' + e).join('\n') + '\n');
      process.exit(1);
    }
  }
  const { server, shutdown } = createApp(Object.assign(options, { log: (line) => console.log(line) }));
  ['SIGTERM', 'SIGINT'].forEach((sig) => process.on(sig, () => shutdown(sig)));

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `\nPort ${port} is already in use — community_finder is probably already running.\n` +
        `  Open it:        http://localhost:${port}\n` +
        `  Use another:    PORT=4001 npm start\n` +
        `  Stop the other: lsof -ti :${port} | xargs kill\n`
      );
    } else if (err.code === 'EACCES') {
      console.error(`\nNot allowed to listen on port ${port}. Try PORT=4000 npm start.\n`);
    } else {
      console.error('\nCould not start: ' + err.message + '\n');
    }
    process.exit(1);
  });

  server.listen(port, () => {
    console.log('community_finder running at http://localhost:' + port);
  });
}
