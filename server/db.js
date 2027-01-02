/* community_finder — data layer.
 * SQLite via node:sqlite (built in since Node 22). No dependencies.
 */
'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
-- Without this a writer that finds the database locked fails immediately
-- rather than waiting. WAL lets readers and one writer work at once, but
-- tools/backup.js runs VACUUM INTO against the live file on a schedule, and
-- that is exactly the window where a write would have been refused outright
-- instead of waiting the moment out.
PRAGMA busy_timeout = 5000;
-- FULL is the default and costs an fsync per write: measured at 346µs an
-- insert against 105µs here, so better than three times the write cost. In
-- WAL mode NORMAL is still safe against the application crashing — SQLite
-- recommends it as the pairing — and the exposure it adds is losing the
-- last transactions to a power cut or an OS crash, not to a bug or a
-- restart. Worth knowing before changing it back: that means a message
-- somebody saw send.
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  username    TEXT NOT NULL UNIQUE,      -- stored lowercase
  display     TEXT NOT NULL,             -- as typed
  pass        TEXT NOT NULL,             -- scrypt hash
  salt        TEXT NOT NULL,
  city        TEXT NOT NULL DEFAULT '',
  bio         TEXT NOT NULL DEFAULT '',
  age_ok      INTEGER NOT NULL DEFAULT 0,
  discoverable INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL
);

-- An interest is only usable for discovery when visible = 1. Someone can look
-- for hiking partners without their support or LGBTQ+ interests being exposed.
CREATE TABLE IF NOT EXISTS user_interests (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  interest  TEXT NOT NULL,
  visible   INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, interest)
);

-- A verification token is single-use and short-lived.
CREATE TABLE IF NOT EXISTS verifications (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

-- A link to set a new password. Only a hash of its token is kept, so a copy
-- of this file is not a set of keys to everyone who forgot theirs.
CREATE TABLE IF NOT EXISTS password_resets (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- One intro, then silence until the recipient accepts.
CREATE TABLE IF NOT EXISTS connections (
  id         INTEGER PRIMARY KEY,
  from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending',   -- pending | accepted | declined | closed | expired
  intro      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  UNIQUE (from_id, to_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id            INTEGER PRIMARY KEY,
  connection_id INTEGER NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  sender_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body          TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL
);

-- Used for rate limiting; pruned as it is read.
CREATE TABLE IF NOT EXISTS actions (
  id      INTEGER PRIMARY KEY,
  who     TEXT NOT NULL,     -- "u:<id>" or "ip:<addr>"
  kind    TEXT NOT NULL,
  at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_actions ON actions(who, kind, at);
CREATE INDEX IF NOT EXISTS idx_msg_conn ON messages(connection_id, id);
CREATE INDEX IF NOT EXISTS idx_ui_interest ON user_interests(interest, visible);

-- ---------------------------------------------------------------- circles
-- A circle is a small, vetted, local group that talks first and only decides
-- to meet once it has actually been a conversation. Everything below exists
-- to make that order the only possible one.
CREATE TABLE IF NOT EXISTS circles (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  city        TEXT NOT NULL,
  blurb       TEXT NOT NULL DEFAULT '',
  question    TEXT NOT NULL DEFAULT '',   -- what applicants have to answer
  host_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cap         INTEGER NOT NULL DEFAULT 5, -- small by design; see CAP_RANGE
  min_trust   INTEGER NOT NULL DEFAULT 1, -- the trust tier needed to apply
  status      TEXT NOT NULL DEFAULT 'open',   -- open | closed
  created_at  INTEGER NOT NULL,
  -- Stamped the first time the circle passes the readiness gate. The drift
  -- clock runs from here: a circle that has been able to meet for weeks and
  -- has not is avoiding, not getting to know each other.
  ready_at    INTEGER
);

CREATE TABLE IF NOT EXISTS circle_interests (
  circle_id INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  interest  TEXT NOT NULL,
  PRIMARY KEY (circle_id, interest)
);

-- last_read_id is what makes the unread badge honest without a read receipt
-- table: one integer per person per circle.
CREATE TABLE IF NOT EXISTS circle_members (
  circle_id    INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         TEXT NOT NULL DEFAULT 'member',   -- host | member
  joined_at    INTEGER NOT NULL,
  last_read_id INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (circle_id, user_id)
);

-- Joining is an application with a written answer, never a click.
CREATE TABLE IF NOT EXISTS circle_applications (
  id         INTEGER PRIMARY KEY,
  circle_id  INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer     TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | declined | waitlisted
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  UNIQUE (circle_id, user_id)
);

CREATE TABLE IF NOT EXISTS circle_messages (
  id         INTEGER PRIMARY KEY,
  circle_id  INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  sender_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'chat',   -- chat | prompt | system
  created_at INTEGER NOT NULL
);

-- A vouch is only possible between people who have talked in the same circle,
-- so it means something that a follow or a like does not.
CREATE TABLE IF NOT EXISTS vouches (
  circle_id  INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (circle_id, from_id, to_id)
);

-- A meetup is a proposal until enough people say yes. org_* anchors it to a
-- real listing from the finder, so "do something" means something specific.
CREATE TABLE IF NOT EXISTS meetups (
  id           INTEGER PRIMARY KEY,
  circle_id    INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  proposer_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  place        TEXT NOT NULL DEFAULT '',
  starts_at    INTEGER,
  details      TEXT NOT NULL DEFAULT '',
  org_id       TEXT NOT NULL DEFAULT '',
  org_name     TEXT NOT NULL DEFAULT '',
  org_url      TEXT NOT NULL DEFAULT '',
  quorum       INTEGER NOT NULL DEFAULT 3,
  status       TEXT NOT NULL DEFAULT 'proposed',  -- proposed | on | done | cancelled
  created_at   INTEGER NOT NULL,
  confirmed_at INTEGER,
  -- A recurring row is the *next* occurrence: once one passes, it rolls
  -- forward and the RSVPs reset. One-offs become 'done' instead.
  cadence      TEXT NOT NULL DEFAULT '',   -- '' | weekly | fortnightly | monthly
  hours        REAL NOT NULL DEFAULT 2
);

-- plan is the if-then plan behind a yes: where you are setting off from, when,
-- and how. Gollwitzer & Sheeran (2006) is the reason it is asked for at all,
-- and it is shown back only to the person who wrote it.
CREATE TABLE IF NOT EXISTS meetup_rsvps (
  meetup_id INTEGER NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer    TEXT NOT NULL,            -- yes | maybe | no
  at        INTEGER NOT NULL,
  plan      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (meetup_id, user_id)
);

-- A member can second an application. Two seconds carry it without the host,
-- so vetting is the circle's, not one person's.
CREATE TABLE IF NOT EXISTS application_votes (
  app_id  INTEGER NOT NULL REFERENCES circle_applications(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at      INTEGER NOT NULL,
  PRIMARY KEY (app_id, user_id)
);

-- One row per occurrence that has actually come and gone. This is the ledger
-- the hours are counted from: messages are not hours, and only hours predict
-- friendship (Hall 2018).
CREATE TABLE IF NOT EXISTS meetup_occurrences (
  id         INTEGER PRIMARY KEY,
  meetup_id  INTEGER NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  circle_id  INTEGER NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  title      TEXT NOT NULL DEFAULT '',
  starts_at  INTEGER NOT NULL,
  hours      REAL NOT NULL DEFAULT 2,
  created_at INTEGER NOT NULL
);

-- attended is NULL until the person says. Nobody is counted as present on the
-- strength of an RSVP alone.
CREATE TABLE IF NOT EXISTS attendance (
  occurrence_id INTEGER NOT NULL REFERENCES meetup_occurrences(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attended      INTEGER,
  at            INTEGER NOT NULL,
  PRIMARY KEY (occurrence_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_occ ON meetup_occurrences(circle_id, starts_at);
CREATE INDEX IF NOT EXISTS idx_att ON attendance(user_id, attended);
CREATE INDEX IF NOT EXISTS idx_cmsg ON circle_messages(circle_id, id);
CREATE INDEX IF NOT EXISTS idx_cmem ON circle_members(user_id);
CREATE INDEX IF NOT EXISTS idx_cint ON circle_interests(interest);

-- Three queries had nothing to search and scanned the whole table instead.
-- The UNIQUE(from_id, to_id) on connections covers from_id, so asking "who
-- has written to me" — which every signed-in client asks every thirty
-- seconds — was the one that scanned. The other two are read per member row
-- when a circle is opened.
CREATE INDEX IF NOT EXISTS idx_conn_to ON connections(to_id, status);
CREATE INDEX IF NOT EXISTS idx_capp_user ON circle_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_vouch_to ON vouches(to_id);

-- meetups had no index at all, so dueMeetups() and meetupsFor() both showed
-- SCAN meetups in EXPLAIN QUERY PLAN. dueMeetups runs once per circle you are
-- in on every GET /api/circles, which the client polls — one whole-table scan
-- per member circle per request.
CREATE INDEX IF NOT EXISTS idx_meetup_circle ON meetups(circle_id, status);

-- idx_cmsg is (circle_id, id), which answers "the messages in this circle" but
-- not "has this person said anything here", "when did they last", or "how many
-- of these are prompts" — all of which narrow by sender or kind, and all of
-- which are asked per member row when a circle is opened. quietMembers asks
-- three of them for every member.
CREATE INDEX IF NOT EXISTS idx_cmsg_sender ON circle_messages(circle_id, sender_id, kind);

-- prune() runs hourly and scanned every table it cleaned. idx_actions is
-- (who, kind, at), which cannot answer "everything older than X" — and
-- actions is the largest table here, one row per rate-limited action.
CREATE INDEX IF NOT EXISTS idx_actions_at ON actions(at);
CREATE INDEX IF NOT EXISTS idx_sess_exp ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_reset_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_verif_exp ON verifications(expires_at);
CREATE INDEX IF NOT EXISTS idx_verif_used ON verifications(used_at);

-- ---------------------------------------------------------------- buddies
-- Two people who each hold the other to one first step: a place from their
-- own Saved list, a day, and an if-then plan. The pair is the row; what each
-- of them promised is a row in buddy_sides.
--
-- status: waiting  (asked to be matched; nobody yet)
--         invited  (a link is out; nobody has used it yet)
--         asked    (put to someone from a circle; their answer is due)
--         active   (two people, each with a side)
--         declined | lapsed | ended
CREATE TABLE IF NOT EXISTS buddies (
  id          INTEGER PRIMARY KEY,
  via         TEXT NOT NULL,                       -- match | invite | circle | local
  status      TEXT NOT NULL,
  a_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- who started it
  b_id        INTEGER REFERENCES users(id) ON DELETE CASCADE,            -- NULL until there is one
  city        TEXT NOT NULL DEFAULT '',            -- lowercased, what a match is found on
  interests   TEXT NOT NULL DEFAULT '',            -- comma-separated ids of the starter's place
  circle_id   INTEGER REFERENCES circles(id) ON DELETE SET NULL,
  token       TEXT,                                -- sha256 of an invite link's token, never the token
  expires_at  INTEGER,                             -- for waiting and invited
  created_at  INTEGER NOT NULL,
  paired_at   INTEGER,
  ended_at    INTEGER,
  ended_by    INTEGER
);

CREATE TABLE IF NOT EXISTS buddy_sides (
  buddy_id   INTEGER NOT NULL REFERENCES buddies(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  org_id     TEXT NOT NULL,
  org_name   TEXT NOT NULL,
  city_name  TEXT NOT NULL DEFAULT '',
  due        INTEGER NOT NULL,                     -- the end of the day you said you would go by
  plan       TEXT NOT NULL,                        -- shown to your buddy: that is the point of it
  outcome    TEXT,                                 -- NULL | went | missed
  note       TEXT NOT NULL DEFAULT '',
  checked_at INTEGER,
  PRIMARY KEY (buddy_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_buddy_a ON buddies(a_id, status);
CREATE INDEX IF NOT EXISTS idx_buddy_b ON buddies(b_id, status);
CREATE INDEX IF NOT EXISTS idx_buddy_wait ON buddies(status, city);
CREATE INDEX IF NOT EXISTS idx_buddy_token ON buddies(token);

-- Vetting a buddy. Everyone starting or joining a pact has linked a LinkedIn
-- account through LinkedIn's own sign-in and taken a live selfie in a pose
-- the server picked. Being matched with a stranger also takes the Big Five.
--
-- One LinkedIn account per person here: only a hash of LinkedIn's id for it
-- is kept, which is enough to refuse a second link and no use to anyone else.
-- The photo is LinkedIn's own, kept so a buddy can set it beside the selfie.
-- Both images are encrypted before they reach this file (server/app.js).
CREATE TABLE IF NOT EXISTS linkedin_links (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sub_hash   TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  photo      BLOB,
  photo_type TEXT NOT NULL DEFAULT '',
  linked_at  INTEGER NOT NULL
);

-- A LinkedIn account let go of, by unlinking it or by deleting the account it
-- vetted. Kept a while so one LinkedIn cannot vet account after account, nor
-- carry someone past a pause: 30 days, or a year if they were paused. Only the
-- hash, and no reference to the account, which may be gone.
CREATE TABLE IF NOT EXISTS linkedin_released (
  sub_hash    TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL,
  held        INTEGER NOT NULL DEFAULT 0,
  released_at INTEGER NOT NULL
);

-- A LinkedIn sign-in in progress. Both values are hashes: the state goes out
-- in the URL, the browser value in a cookie, and the return trip has to bring
-- both back to the browser that set off.
CREATE TABLE IF NOT EXISTS oauth_states (
  state      TEXT PRIMARY KEY,
  browser    TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- One selfie per person, and only while it is needed: it is deleted when the
-- last pact it was shown in ends, or once it is too old to start one with.
-- used = it has been shown to a buddy.
CREATE TABLE IF NOT EXISTS selfies (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  image    BLOB NOT NULL,
  pose     TEXT NOT NULL,
  taken_at INTEGER NOT NULL,
  used     INTEGER NOT NULL DEFAULT 0
);

-- The pose handed out for the next selfie. Picked here, not by the camera
-- page, so a photo taken earlier cannot be made to fit.
CREATE TABLE IF NOT EXISTS selfie_poses (
  user_id   INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  pose      TEXT NOT NULL,
  issued_at INTEGER NOT NULL
);

-- The twenty Mini-IPIP answers (1-5, in item order) and the five trait means
-- worked out from them, sent by the person from the start or the buddy
-- checks. Used to pick who a match goes to and to order circles by how they
-- would fit; neither the answers nor the scores are shown to anyone else.
CREATE TABLE IF NOT EXISTS big_five (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  answers  TEXT NOT NULL,
  e REAL NOT NULL, a REAL NOT NULL, c REAL NOT NULL, n REAL NOT NULL, o REAL NOT NULL,
  taken_at INTEGER NOT NULL
);

-- The private question after a buddy's day: did anything feel off? Only
-- whether it was answered is kept here. A yes is a report (reason
-- 'buddy-concern'), so it reaches moderators by the road every report takes.
CREATE TABLE IF NOT EXISTS buddy_checks (
  buddy_id   INTEGER NOT NULL REFERENCES buddies(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  off        INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (buddy_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reports_about ON reports(reported_id, reason);

-- What someone writes to join: the three answers other members read, and when
-- they agreed to the ground rules. Being a member is worked out from this, a
-- confirmed email, a city and a linked LinkedIn each time it is asked
-- (MEMBER below), so unlinking LinkedIn ends it and linking again restores it.
CREATE TABLE IF NOT EXISTS joining (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hoping     TEXT NOT NULL DEFAULT '',
  bring      TEXT NOT NULL DEFAULT '',
  free       TEXT NOT NULL DEFAULT '',   -- ids from FREE_TIMES in app.js, comma-separated
  agreed_at  INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- A yes to a meetup that was on, and did not come to anything: they were not
-- there, or called it off later than the day before. Shown to that person and
-- nobody else. Saying "I was there" removes the row.
CREATE TABLE IF NOT EXISTS no_shows (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  meetup_id INTEGER NOT NULL REFERENCES meetups(id) ON DELETE CASCADE,
  starts_at INTEGER NOT NULL,
  kind      TEXT NOT NULL,              -- absent | late
  at        INTEGER NOT NULL,
  PRIMARY KEY (user_id, meetup_id, starts_at)
);
CREATE INDEX IF NOT EXISTS idx_conn_pending ON connections(status, created_at);
`;

// Someone who has finished joining, as a condition on a users row called u.
const MEMBER = `(u.email_verified = 1 AND TRIM(u.city) != ''
  AND EXISTS (SELECT 1 FROM linkedin_links l WHERE l.user_id = u.id)
  AND EXISTS (SELECT 1 FROM joining j WHERE j.user_id = u.id
    AND j.hoping != '' AND j.bring != '' AND j.free != '' AND j.agreed_at > 0))`;

// How long an introduction waits for an answer, and how long after one has
// closed, or a conversation has, before the same two can start again.
const INTRO_MS = 7 * 86400000, AGAIN_MS = 30 * 86400000;
// How long a conversation or introduction that closed stays on the page.
const CLOSED_SHOWN_MS = 14 * 86400000;

// A pact where both sides went is finished, whether or not anyone ended it.
const BOTH_WENT_NOT = `NOT (b.status = 'active' AND
  (SELECT COUNT(*) FROM buddy_sides x WHERE x.buddy_id = b.id AND x.outcome = 'went') = 2)`;

// Columns added after the first release. Existing databases are migrated in
// place rather than rebuilt, so nobody loses their messages to an upgrade.
const ADDED_COLUMNS = [
  // Had said yes before it happened (2027-01-01).
  ['attendance', 'promised', 'INTEGER NOT NULL DEFAULT 0'],
  // A local welcomer (2026-12-15): when they offered to welcome people new to
  // their city, 0 when they are not offering. Self-declared a year or more.
  ['users', 'welcomer', 'INTEGER NOT NULL DEFAULT 0'],
  // What they are up for, comma-separated ids from FYC.WELCOME_FOR; empty is
  // anything (2026-12-19).
  ['users', 'welcome_for', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'email', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0'],
  // Emails about what is waiting (2027-01-01). Off until asked for. mail_token
  // is what the link that stops them carries: it can do that and nothing else.
  ['users', 'notify', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'notified_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'mail_token', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'open_to_direct', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'suspended', 'INTEGER NOT NULL DEFAULT 0'],
  ['reports', 'resolved_at', 'INTEGER'],
  ['reports', 'note', "TEXT NOT NULL DEFAULT ''"],
  ['circles', 'ready_at', 'INTEGER'],
  ['meetups', 'cadence', "TEXT NOT NULL DEFAULT ''"],
  ['meetups', 'hours', 'REAL NOT NULL DEFAULT 2'],
  // The if-then plan attached to a yes. Private to the person who wrote it.
  ['meetup_rsvps', 'plan', "TEXT NOT NULL DEFAULT ''"],
  // Who a question was addressed to, as a comma-separated list of user ids.
  // The question itself still comes from the fixed list; this is only who it
  // was handed to.
  ['circle_messages', 'invites', "TEXT NOT NULL DEFAULT ''"],
  // One line from each member on what they want out of the circle. Together
  // they are what the circle says it is for, written by the people in it.
  ['circle_members', 'wants', "TEXT NOT NULL DEFAULT ''"],
  // Whether the answers were sent knowing they would also order circles
  // (2026-12-20). Answers sent before that were sent for buddy matching only,
  // and are not put to the new use until the person sends them again.
  ['big_five', 'for_circles', 'INTEGER NOT NULL DEFAULT 0'],
  // What a circle is working towards, and what someone asking for a buddy is
  // (2026-12-28): an id from src/goals.js, or empty. A buddy's is shown to
  // the other person only when it is their goal too.
  ['circles', 'goal', "TEXT NOT NULL DEFAULT ''"],
  // Which of someone's answers an introduction is replying to, and who closed
  // a conversation (2027-01-01).
  ['connections', 'about', "TEXT NOT NULL DEFAULT ''"],
  ['connections', 'closed_by', 'INTEGER'],
  // When they last took a live selfie. Outlives the photo, which is deleted
  // sooner: a circle needs to know the check was done, not to keep the face.
  ['users', 'selfie_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['buddy_sides', 'goal', "TEXT NOT NULL DEFAULT ''"]
];

function migrate(db) {
  ADDED_COLUMNS.forEach(([table, column, decl]) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`);
    }
  });
}

function open(file) {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Everything the API needs, bound to one database handle. */
function createStore(db) {
  /**
   * Prepared statements, kept.
   *
   * This was `db.prepare(sql)` on every call, so every query in the file
   * recompiled its SQL each time it ran — and a single request runs several
   * (the session, the user, their interests, then whatever it was actually
   * asked for). Measured on the people-discovery query, preparing each time
   * costs about 92µs more per call than reusing the statement, which is
   * most of a millisecond on a request that does ten.
   *
   * The SQL strings here are literals and a handful of templates whose only
   * variable is the number of placeholders, so the map is bounded by the
   * code rather than by traffic.
   */
  const statements = new Map();
  const q = (sql) => {
    let stmt = statements.get(sql);
    if (!stmt) { stmt = db.prepare(sql); statements.set(sql, stmt); }
    return stmt;
  };
  const now = () => Date.now();

  /**
   * Run several writes as one.
   *
   * Nothing in here was atomic. Most of these functions write once and are
   * fine, but the ones that do not are the dangerous kind: setInterests and
   * setCircleInterests DELETE every row and then INSERT the replacements, so
   * a failure between the two does not leave the old value — it leaves
   * nothing. createCircle writes the circle, its interests and its host as
   * three separate statements, and losing either of the last two leaves a
   * circle nobody hosts and nobody can find.
   *
   * Depth-counted because these call each other: createCircle calls
   * setCircleInterests, and SQLite has no nested BEGIN.
   */
  let depth = 0;
  const tx = (fn) => {
    if (depth > 0) return fn();          // already inside one
    depth++;
    // BEGIN was outside the try, so if it threw — which it does when a
    // transaction is somehow still open, after a COMMIT and its ROLLBACK both
    // failed — `depth` was never given back. From that moment every tx() in
    // the process takes the shortcut above and runs with no transaction at
    // all, which is exactly the DELETE-then-INSERT-leaves-nothing failure the
    // comment above describes, silently, for the rest of the process's life.
    try {
      db.exec('BEGIN');
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (_) { /* already unwound */ }
      throw e;
    } finally {
      depth--;
    }
  };

  const S = {
    db,

    // ---- users ----
    createUser({ username, display, pass, salt, city, ageOk }) {
      const t = now();
      const info = q(`INSERT INTO users (username, display, pass, salt, city, age_ok, created_at, last_seen)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(username, display, pass, salt, city || '', ageOk ? 1 : 0, t, t);
      return Number(info.lastInsertRowid);
    },
    userByName(username) {
      return q('SELECT * FROM users WHERE username = ?').get(String(username).toLowerCase());
    },
    userById(id) {
      return q('SELECT * FROM users WHERE id = ?').get(id);
    },
    setDisplay(id, display) {
      q('UPDATE users SET display = ? WHERE id = ?').run(String(display).slice(0, 30), id);
    },

    // ---- joining ----
    isMember(userId) {
      return !!q(`SELECT 1 FROM users u WHERE u.id = ? AND ${MEMBER}`).get(userId);
    },
    joiningOf(userId) {
      return q('SELECT * FROM joining WHERE user_id = ?').get(userId) ||
        { hoping: '', bring: '', free: '', agreed_at: 0 };
    },
    saveJoining(userId, { hoping, bring, free, agreed }) {
      const was = S.joiningOf(userId);
      q(`INSERT INTO joining (user_id, hoping, bring, free, agreed_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET hoping = excluded.hoping, bring = excluded.bring,
           free = excluded.free, agreed_at = excluded.agreed_at, updated_at = excluded.updated_at`)
        .run(userId, hoping === undefined ? was.hoping : hoping, bring === undefined ? was.bring : bring,
          free === undefined ? was.free : free, was.agreed_at || (agreed ? now() : 0), now());
    },
    /** Everyone else's written answers: what a new one is checked against. */
    otherAnswers(userId) {
      return q(`SELECT hoping, bring FROM joining WHERE user_id != ? ORDER BY updated_at DESC LIMIT 5000`).all(userId);
    },
    /** Whether one member has a reason to see another's face: findable by
     *  everyone, or already in a circle, a conversation or a pact together.
     *  A local who has not said yes yet is still nobody to the newcomer. */
    canSee(viewerId, otherId) {
      return !!q(`SELECT 1 FROM users u WHERE u.id = ?2 AND u.suspended = 0 AND (u.discoverable = 1
          OR EXISTS (SELECT 1 FROM circle_members a JOIN circle_members b ON b.circle_id = a.circle_id
                     WHERE a.user_id = ?1 AND b.user_id = ?2)
          OR EXISTS (SELECT 1 FROM connections c WHERE c.status IN ('pending', 'accepted', 'closed')
                     AND ((c.from_id = ?1 AND c.to_id = ?2) OR (c.from_id = ?2 AND c.to_id = ?1)))
          OR EXISTS (SELECT 1 FROM buddies b WHERE b.status IN ('asked', 'active')
                     AND ((b.b_id = ?1 AND b.a_id = ?2) OR (b.a_id = ?1 AND b.b_id = ?2 AND b.paired_at IS NOT NULL)))
          OR EXISTS (SELECT 1 FROM circle_applications ap JOIN circle_members m ON m.circle_id = ap.circle_id
                     WHERE ap.user_id = ?2 AND m.user_id = ?1 AND ap.status IN ('pending', 'waitlisted')))`)
        .get(viewerId, otherId);
    },
    touch(id) {
      q('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), id);
    },
    setWelcomer(id, on) {
      q('UPDATE users SET welcomer = ? WHERE id = ?').run(on ? now() : 0, id);
    },
    setWelcomeFor(id, list) {
      q('UPDATE users SET welcome_for = ? WHERE id = ?').run(list.join(','), id);
    },
    /** Everyone offering to welcome newcomers, longest-offering first, each
     *  with how many welcomes they have open (`open_welcomes`). Which city
     *  they are in is the caller's to decide: a profile city is typed freely,
     *  and app.js reads it against the curated cities. One sweep of lapsed
     *  asks, then one query, however many there are. */
    welcomers(exceptUserId) {
      S.lapseBuddies();
      return q(`SELECT u.*, (SELECT COUNT(*) FROM buddies b
                             WHERE b.via = 'local' AND b.b_id = u.id AND b.status IN ('asked', 'active')
                               AND ${BOTH_WENT_NOT}) AS open_welcomes
                FROM users u WHERE u.welcomer > 0 AND u.email_verified = 1 AND u.id != ?
                ORDER BY u.welcomer ASC LIMIT 5000`).all(exceptUserId);
    },
    /** Newcomers a welcomer has said yes to, or is being asked by, that are
     *  still going: what the cap on welcomes counts. */
    openWelcomes(userId) {
      S.lapseBuddies();
      return q(`SELECT COUNT(*) AS n FROM buddies b
                WHERE b.via = 'local' AND b.b_id = ? AND b.status IN ('asked', 'active')
                  AND ${BOTH_WENT_NOT}`).get(userId).n;
    },
    updateProfile(id, { city, bio, discoverable }) {
      q('UPDATE users SET city = ?, bio = ?, discoverable = ? WHERE id = ?')
        .run(city || '', (bio || '').slice(0, 280), discoverable ? 1 : 0, id);
    },

    // ---- interests ----
    setInterests(userId, list) {
      // Clear-then-replace: without the transaction a failure part way
      // through does not leave the old interests, it leaves none.
      tx(() => {
        q('DELETE FROM user_interests WHERE user_id = ?').run(userId);
        const ins = q('INSERT INTO user_interests (user_id, interest, visible) VALUES (?, ?, ?)');
        (list || []).slice(0, 12).forEach((it) => {
          ins.run(userId, String(it.id), it.visible === false ? 0 : 1);
        });
      });
    },
    interestsOf(userId) {
      return q('SELECT interest, visible FROM user_interests WHERE user_id = ?').all(userId);
    },

    // ---- discovery ----
    /**
     * People sharing at least one *visible* interest, ranked by overlap.
     * Blocks apply in both directions, and only visible interests are returned.
     */
    discover(userId, { city, interest, limit = 40, membersOnly = false } = {}) {
      const mine = q('SELECT interest FROM user_interests WHERE user_id = ? AND visible = 1')
        .all(userId).map((r) => r.interest);
      if (!mine.length) return [];
      const wanted = interest ? mine.filter((i) => i === interest) : mine;
      if (!wanted.length) return [];

      const marks = wanted.map(() => '?').join(',');
      const rows = q(`
        SELECT u.id, u.display, u.city, u.last_seen,
               u.email_verified, u.open_to_direct,
               COUNT(*) AS shared,
               GROUP_CONCAT(ui.interest) AS interests
        FROM user_interests ui
        JOIN users u ON u.id = ui.user_id
        WHERE ui.interest IN (${marks})
          AND ui.visible = 1
          AND u.id != ?
          AND u.discoverable = 1
          AND u.suspended = 0
          ${membersOnly ? 'AND ' + MEMBER : ''}
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = ? AND b.blocked_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = u.id AND b.blocked_id = ?)
          ${city ? 'AND LOWER(u.city) = LOWER(?)' : ''}
        GROUP BY u.id
        ORDER BY shared DESC, u.last_seen DESC
        LIMIT ?
      `).all(...wanted, userId, userId, userId, ...(city ? [city] : []), limit);

      return rows.map((r) => ({
        id: r.id, display: r.display, city: r.city,
        shared: r.shared, lastSeen: r.last_seen,
        verified: !!r.email_verified, openToDirect: !!r.open_to_direct,
        interests: String(r.interests || '').split(',').filter(Boolean)
      }));
    },

    // ---- connections ----
    connectionBetween(a, b) {
      return q(`SELECT * FROM connections
                WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)`)
        .get(a, b, b, a);
    },
    /** Whether these two may be introduced: never connected, or something
     *  between them closed long enough ago. A no is for good. */
    canIntroduce(conn) {
      return !conn || ((conn.status === 'closed' || conn.status === 'expired') &&
        conn.decided_at < now() - AGAIN_MS);
    },
    /** One row per pair, so starting again reuses the old one. */
    connect(fromId, toId, { status, intro = '', about = '' }) {
      const t = now(), old = S.connectionBetween(fromId, toId);
      const at = status === 'accepted' ? t : null;
      if (old) {
        q(`UPDATE connections SET from_id = ?, to_id = ?, status = ?, intro = ?, about = ?,
             created_at = ?, decided_at = ?, closed_by = NULL WHERE id = ?`)
          .run(fromId, toId, status, intro, about, t, at, old.id);
        return old.id;
      }
      return Number(q(`INSERT INTO connections (from_id, to_id, status, intro, about, created_at, decided_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(fromId, toId, status, intro, about, t, at).lastInsertRowid);
    },
    createRequest(fromId, toId, intro, about = '') {
      return S.connect(fromId, toId, { status: 'pending', intro: String(intro || '').slice(0, 300), about });
    },
    /** An introduction nobody answered in a week closes by itself. Done on
     *  read, like a lapsed buddy, and hourly by prune(). */
    lapseIntros() {
      const t = now();
      q(`UPDATE connections SET status = 'expired', decided_at = ? WHERE status = 'pending' AND created_at < ?`)
        .run(t, t - INTRO_MS);
    },
    introsBy(userId) {
      return q(`SELECT intro FROM connections WHERE from_id = ? AND intro != ''`).all(userId).map((r) => r.intro);
    },
    /** Conversations this person is holding: open ones, and introductions of
     *  theirs still waiting, each of which may become one. A buddy's line is
     *  not counted while the pact is on. */
    talking(userId) {
      S.lapseIntros();
      return q(`SELECT COUNT(*) AS n FROM connections c
                WHERE ((c.status = 'accepted' AND (c.from_id = ?1 OR c.to_id = ?1))
                    OR (c.status = 'pending' AND c.from_id = ?1))
                  AND NOT EXISTS (SELECT 1 FROM buddies b WHERE b.status = 'active' AND ${BOTH_WENT_NOT}
                    AND ((b.a_id = c.from_id AND b.b_id = c.to_id) OR (b.a_id = c.to_id AND b.b_id = c.from_id)))`)
        .get(userId).n;
    },
    closeConnection(id, userId) {
      return q(`UPDATE connections SET status = 'closed', closed_by = ?, decided_at = ? WHERE id = ? AND status = 'accepted'`)
        .run(userId, now(), id).changes > 0;
    },
    requestById(id, userId) {
      S.lapseIntros();
      return q(`SELECT * FROM connections WHERE id = ? AND to_id = ? AND status = 'pending'`).get(id, userId) || null;
    },
    decideRequest(id, userId, status) {
      if (!S.requestById(id, userId)) return null;
      q('UPDATE connections SET status = ?, decided_at = ? WHERE id = ?').run(status, now(), id);
      return q('SELECT * FROM connections WHERE id = ?').get(id);
    },
    requestsFor(userId) {
      S.lapseIntros();
      const list = (mine, other, where, ...args) => q(`
        SELECT c.*, c.created_at + ${INTRO_MS} AS answer_by, u.display AS other_name, u.city AS other_city,
               CASE c.about WHEN 'hoping' THEN j.hoping WHEN 'bring' THEN j.bring ELSE NULL END AS about_text
        FROM connections c JOIN users u ON u.id = c.${other} LEFT JOIN joining j ON j.user_id = c.to_id
        WHERE c.${mine} = ? AND ${where} ORDER BY c.created_at DESC`).all(userId, ...args);
      return {
        incoming: list('to_id', 'from_id', `c.status = 'pending'`),
        outgoing: list('from_id', 'to_id', `c.status = 'pending'`),
        // Ones of yours that ran out, for a fortnight, so silence has an end.
        unanswered: list('from_id', 'to_id', `c.status = 'expired' AND c.decided_at > ?`, now() - CLOSED_SHOWN_MS)
      };
    },
    threadsFor(userId) {
      return q(`
        SELECT c.id, c.from_id, c.to_id, c.status = 'closed' AS closed, c.closed_by = ?1 AS closed_by_me,
               u.id AS other_id, u.display AS other_name, u.city AS other_city,
               (SELECT body FROM messages m WHERE m.connection_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_body,
               (SELECT created_at FROM messages m WHERE m.connection_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_at
        FROM connections c
        JOIN users u ON u.id = CASE WHEN c.from_id = ?1 THEN c.to_id ELSE c.from_id END
        WHERE (c.from_id = ?1 OR c.to_id = ?1)
          AND (c.status = 'accepted' OR (c.status = 'closed' AND c.decided_at > ?2))
        ORDER BY closed, COALESCE(last_at, c.decided_at) DESC
      `).all(userId, now() - CLOSED_SHOWN_MS);
    },
    /** Readable while open, and for a while after it closes. */
    threadFor(id, userId) {
      return q(`SELECT * FROM connections WHERE id = ?1 AND (from_id = ?2 OR to_id = ?2)
                AND (status = 'accepted' OR (status = 'closed' AND decided_at > ?3))`)
        .get(id, userId, now() - CLOSED_SHOWN_MS);
    },
    connectionForUser(id, userId) {
      return q(`SELECT * FROM connections
                WHERE id = ? AND status = 'accepted' AND (from_id = ? OR to_id = ?)`)
        .get(id, userId, userId);
    },

    // ---- messages ----
    addMessage(connectionId, senderId, body) {
      const info = q('INSERT INTO messages (connection_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)')
        .run(connectionId, senderId, String(body).slice(0, 2000), now());
      return Number(info.lastInsertRowid);
    },
    /**
     * A page of a conversation.
     *
     * The cap was always here, but with `id > 0 ORDER BY id ASC LIMIT 300`
     * the first load of a long thread returned the three hundred *oldest*
     * messages. The client polls every five seconds and appends, so opening
     * a thread with a thousand messages in it put you at the beginning of
     * last year and walked you forward three hundred at a time, taking
     * fifteen seconds to reach today.
     *
     * Opening a conversation means opening it at the end. Catching up
     * (sinceId > 0) still reads forwards, which is what the poll wants.
     */
    messages(connectionId, sinceId = 0) {
      if (sinceId > 0) {
        return q(`SELECT id, sender_id, body, created_at FROM messages
                  WHERE connection_id = ? AND id > ? ORDER BY id ASC LIMIT 300`)
          .all(connectionId, sinceId);
      }
      return q(`SELECT id, sender_id, body, created_at FROM messages
                WHERE connection_id = ? ORDER BY id DESC LIMIT 300`)
        .all(connectionId).reverse();
    },

    // ---- safety ----
    block(blockerId, blockedId) {
      q('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)')
        .run(blockerId, blockedId, now());
      // A block ends any existing connection in both directions.
      q(`UPDATE connections SET status = 'declined', decided_at = ?
         WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)`)
        .run(now(), blockerId, blockedId, blockedId, blockerId);
      // And any buddy pact between them, or one still waiting on an answer.
      q(`UPDATE buddies SET status = 'ended', ended_at = ?, ended_by = ?
         WHERE status IN ('asked', 'active')
           AND ((a_id = ? AND b_id = ?) OR (a_id = ? AND b_id = ?))`)
        .run(now(), blockerId, blockerId, blockedId, blockedId, blockerId);
      S.tidySelfies([blockerId, blockedId]);
    },
    unblock(blockerId, blockedId) {
      q('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(blockerId, blockedId);
    },
    isBlocked(a, b) {
      return !!q(`SELECT 1 FROM blocks
                  WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
        .get(a, b, b, a);
    },
    blockedBy(userId) {
      return q(`SELECT u.id, u.display FROM blocks b JOIN users u ON u.id = b.blocked_id
                WHERE b.blocker_id = ?`).all(userId);
    },
    report(reporterId, reportedId, reason, detail) {
      q('INSERT INTO reports (reporter_id, reported_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(reporterId, reportedId, String(reason).slice(0, 60), String(detail || '').slice(0, 1000), now());
    },

    // ---- email verification ----
    setEmail(userId, email) {
      q('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?')
        .run(String(email).toLowerCase().slice(0, 190), userId);
    },
    emailInUse(email, exceptUserId) {
      const row = q('SELECT id FROM users WHERE email = ? AND email != \'\' AND id != ?')
        .get(String(email).toLowerCase(), exceptUserId || 0);
      return !!row;
    },
    createVerification(token, userId, email, ttlMs) {
      const t = now();
      q('DELETE FROM verifications WHERE user_id = ? AND used_at IS NULL').run(userId);
      q('INSERT INTO verifications (token, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
        .run(token, userId, String(email).toLowerCase(), t, t + ttlMs);
    },
    /** Consume a token. Returns the user id, or null if unknown/expired/used. */
    useVerification(token) {
      const v = q('SELECT * FROM verifications WHERE token = ?').get(String(token || ''));
      if (!v || v.used_at || v.expires_at < now()) return null;
      q('UPDATE verifications SET used_at = ? WHERE token = ?').run(now(), token);
      // Two people can have asked for one address while neither had confirmed
      // it. A reset link finds the account by address, so only one may hold it.
      if (q('SELECT 1 FROM users WHERE email = ? AND email_verified = 1 AND id != ?').get(v.email, v.user_id)) return null;
      q('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?').run(v.email, v.user_id);
      // A reset link sent to the address this replaces stops working.
      q('DELETE FROM password_resets WHERE user_id = ?').run(v.user_id);
      return v.user_id;
    },

    // ---- a forgotten password ----
    userByConfirmedEmail(email) {
      return q('SELECT * FROM users WHERE email = ? AND email_verified = 1 AND suspended = 0')
        .get(String(email).toLowerCase());
    },
    createReset(hash, userId, ttlMs) {
      q('DELETE FROM password_resets WHERE user_id = ?').run(userId);
      q('INSERT INTO password_resets (token, user_id, expires_at) VALUES (?, ?, ?)').run(hash, userId, now() + ttlMs);
    },
    resetIsGood(hash) {
      return !!q(`SELECT 1 FROM password_resets r JOIN users u ON u.id = r.user_id
                  WHERE r.token = ? AND r.expires_at > ? AND u.suspended = 0`).get(hash, now());
    },
    /** Spend a reset: the new password, every session ended, and nothing
     *  half-finished left that could move the account to another address.
     *  Returns the user id, or null if the link is no longer good. */
    useReset(hash, pass, salt) {
      return tx(() => {
        if (!S.resetIsGood(hash)) return null;
        const id = q('SELECT user_id FROM password_resets WHERE token = ?').get(hash).user_id;
        q('UPDATE users SET pass = ?, salt = ? WHERE id = ?').run(pass, salt, id);
        q('DELETE FROM sessions WHERE user_id = ?').run(id);
        q('DELETE FROM password_resets WHERE user_id = ?').run(id);
        q('DELETE FROM verifications WHERE user_id = ? AND used_at IS NULL').run(id);
        return id;
      });
    },

    // ---- emails about what is waiting ----
    setNotify(userId, on, token) {
      q(`UPDATE users SET notify = ?, mail_token = CASE WHEN mail_token = '' THEN ? ELSE mail_token END
         WHERE id = ?`).run(on ? 1 : 0, token || '', userId);
    },
    stopNotify(token) {
      if (!token) return false;
      return q('UPDATE users SET notify = 0 WHERE mail_token = ?').run(String(token)).changes > 0;
    },
    setNotifiedAt(userId, at) {
      q('UPDATE users SET notified_at = ? WHERE id = ?').run(at, userId);
    },
    /** Who could be written to now: away for a while, and not written to since
     *  they were last here unless that was long enough ago. */
    toNotify(awayMs, againMs) {
      const t = now();
      return q(`SELECT * FROM users WHERE notify = 1 AND email_verified = 1 AND suspended = 0
                  AND last_seen < ? AND (notified_at <= last_seen OR notified_at < ?)
                ORDER BY notified_at ASC LIMIT 500`).all(t - awayMs, t - againMs);
    },
    /**
     * What has happened for one person since `since`, as [{ kind, at }], and
     * never who did it or what was said. Their own doings are left out. A few
     * of these are stamped by whoever completed them, which can be this
     * person in the very request that last marked them as here: those count
     * only from a little later.
     */
    waitingFor(userId, since) {
      const u = userId, later = since + 15000;
      const clear = (who) => `NOT EXISTS (SELECT 1 FROM blocks k
        WHERE (k.blocker_id = ${Number(u)} AND k.blocked_id = ${who}) OR (k.blocked_id = ${Number(u)} AND k.blocker_id = ${who}))`;
      return q(`
        SELECT 'message' AS kind, m.created_at AS at FROM messages m JOIN connections c ON c.id = m.connection_id
          WHERE (c.from_id = ?1 OR c.to_id = ?1) AND c.status = 'accepted' AND m.sender_id != ?1
            AND m.created_at > ?2 AND ${clear('m.sender_id')}
        UNION ALL SELECT 'intro', c.created_at FROM connections c
          WHERE c.to_id = ?1 AND c.status = 'pending' AND c.created_at > ?2 AND ${clear('c.from_id')}
        UNION ALL SELECT 'accepted', c.decided_at FROM connections c
          WHERE c.from_id = ?1 AND c.status = 'accepted' AND c.intro != '' AND c.decided_at > ?2 AND ${clear('c.to_id')}
        UNION ALL SELECT 'circle', m.created_at FROM circle_messages m
          JOIN circle_members me ON me.circle_id = m.circle_id AND me.user_id = ?1
          JOIN circles c ON c.id = m.circle_id AND c.status = 'open'
          WHERE m.kind != 'system' AND m.sender_id IS NOT ?1 AND m.created_at > ?2 AND m.created_at > me.joined_at
            AND m.id > me.last_read_id AND ${clear('COALESCE(m.sender_id, 0)')}
        UNION ALL SELECT 'application', a.created_at FROM circle_applications a
          JOIN circle_members me ON me.circle_id = a.circle_id AND me.user_id = ?1 AND me.role = 'host'
          JOIN circles c ON c.id = a.circle_id AND c.status = 'open'
          WHERE a.status = 'pending' AND a.created_at > ?2 AND ${clear('a.user_id')}
        UNION ALL SELECT 'answer', a.decided_at FROM circle_applications a
          JOIN circles c ON c.id = a.circle_id AND c.status = 'open'
          WHERE a.user_id = ?1 AND a.status IN ('approved', 'declined') AND a.decided_at > ?2
        UNION ALL SELECT 'meetup', CASE WHEN m.confirmed_at > ?3 THEN m.confirmed_at ELSE m.created_at END FROM meetups m
          JOIN circle_members me ON me.circle_id = m.circle_id AND me.user_id = ?1
          JOIN circles c ON c.id = m.circle_id AND c.status = 'open'
          WHERE m.status IN ('proposed', 'on')
            AND ((m.proposer_id != ?1 AND m.created_at > ?2 AND m.created_at > me.joined_at) OR m.confirmed_at > ?3)
        UNION ALL SELECT 'buddy', b.created_at FROM buddies b
          WHERE b.b_id = ?1 AND b.status = 'asked' AND b.expires_at > ?4 AND b.created_at > ?2 AND ${clear('b.a_id')}
        UNION ALL SELECT 'buddy', b.paired_at FROM buddies b
          WHERE (b.a_id = ?1 OR b.b_id = ?1) AND b.status = 'active' AND b.paired_at > ?3
        UNION ALL SELECT 'checkin', s.due FROM buddy_sides s JOIN buddies b ON b.id = s.buddy_id
          WHERE s.user_id = ?1 AND b.status = 'active' AND s.outcome IS NULL AND s.due > ?2 AND s.due <= ?4
        LIMIT 1000`).all(u, since, later, now());
    },
    setOpenToDirect(userId, on) {
      q('UPDATE users SET open_to_direct = ? WHERE id = ?').run(on ? 1 : 0, userId);
    },

    // ---- connections created without a request ----
    createAccepted(fromId, toId, intro = '', about = '') {
      return S.connect(fromId, toId, { status: 'accepted', intro: String(intro).slice(0, 300), about: about || '' });
    },

    // ---- moderation ----
    openReports() {
      return q(`SELECT r.*, a.username AS reporter, b.username AS reported, b.suspended
                FROM reports r
                JOIN users a ON a.id = r.reporter_id
                JOIN users b ON b.id = r.reported_id
                WHERE r.resolved_at IS NULL
                ORDER BY r.created_at ASC`).all();
    },
    resolveReport(id, note) {
      q('UPDATE reports SET resolved_at = ?, note = ? WHERE id = ?')
        .run(now(), String(note || '').slice(0, 500), id);
    },
    /** Suspending ends sessions as well as access: a live cookie is access. */
    setSuspended(userId, on) {
      q('UPDATE users SET suspended = ?, discoverable = ? WHERE id = ?')
        .run(on ? 1 : 0, on ? 0 : 1, userId);
      if (on) q('DELETE FROM sessions WHERE user_id = ?').run(userId);
    },
    reportCounts() {
      return {
        open: q('SELECT COUNT(*) AS n FROM reports WHERE resolved_at IS NULL').get().n,
        total: q('SELECT COUNT(*) AS n FROM reports').get().n,
        suspended: q('SELECT COUNT(*) AS n FROM users WHERE suspended = 1').get().n
      };
    },

    // ---------------------------------------------------------- circles
    createCircle({ name, city, blurb, question, hostId, cap, minTrust, interests, goal = '' }) {
      // The circle, what it is about and who hosts it are three statements.
      // Lose either of the last two and there is a circle nobody hosts and
      // nobody can find, which no later request can repair.
      return tx(() => {
        const t = now();
        const info = q(`INSERT INTO circles (name, city, blurb, question, host_id, cap, min_trust, created_at, goal)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(String(name).slice(0, 60), String(city || '').slice(0, 60),
               String(blurb || '').slice(0, 400), String(question || '').slice(0, 200),
               hostId, cap, minTrust, t, goal);
        const id = Number(info.lastInsertRowid);
        S.setCircleInterests(id, interests);
        q(`INSERT INTO circle_members (circle_id, user_id, role, joined_at) VALUES (?, ?, 'host', ?)`)
          .run(id, hostId, t);
        return id;
      });
    },
    circleById(id) {
      return q('SELECT * FROM circles WHERE id = ?').get(Number(id));
    },
    setCircleInterests(circleId, list) {
      tx(() => {
        q('DELETE FROM circle_interests WHERE circle_id = ?').run(circleId);
        const ins = q('INSERT OR IGNORE INTO circle_interests (circle_id, interest) VALUES (?, ?)');
        (list || []).slice(0, 6).forEach((i) => ins.run(circleId, String(i)));
      });
    },
    circleInterests(circleId) {
      return q('SELECT interest FROM circle_interests WHERE circle_id = ?').all(circleId)
        .map((r) => r.interest);
    },
    updateCircle(id, { blurb, question, cap, minTrust }) {
      q('UPDATE circles SET blurb = ?, question = ?, cap = ?, min_trust = ? WHERE id = ?')
        .run(String(blurb || '').slice(0, 400), String(question || '').slice(0, 200), cap, minTrust, id);
    },
    /** Bring every circle under a new ceiling, without throwing anyone out:
     *  a circle that already has ten people keeps room for ten. */
    lowerCaps(max) {
      q(`UPDATE circles SET cap = MAX(?, (SELECT COUNT(*) FROM circle_members cm
                                          WHERE cm.circle_id = circles.id))
         WHERE cap > ?`).run(max, max);
    },
    closeCircle(id) {
      q(`UPDATE circles SET status = 'closed' WHERE id = ?`).run(id);
    },

    // ---- membership ----
    memberOf(circleId, userId) {
      return q('SELECT * FROM circle_members WHERE circle_id = ? AND user_id = ?').get(circleId, userId);
    },
    memberCount(circleId) {
      return q('SELECT COUNT(*) AS n FROM circle_members WHERE circle_id = ?').get(circleId).n;
    },
    circleMembers(circleId) {
      return q(`SELECT cm.role, cm.joined_at, cm.wants, u.id, u.display, u.username, u.city, u.bio,
                       u.email_verified, u.suspended, u.open_to_direct,
                       (SELECT COUNT(*) FROM circle_messages m
                         WHERE m.circle_id = cm.circle_id AND m.sender_id = u.id AND m.kind = 'chat') AS said,
                       (SELECT COUNT(*) FROM vouches v WHERE v.to_id = u.id) AS vouches
                FROM circle_members cm JOIN users u ON u.id = cm.user_id
                WHERE cm.circle_id = ?
                ORDER BY cm.role = 'host' DESC, cm.joined_at ASC`).all(circleId);
    },
    /** One member's line on what they want out of this circle. Lickel et al.
     *  (2000) found shared goals to be one of the features that make a
     *  collection of people read as a real group; Postmes et al. (2005) found
     *  an identity built out of what members themselves say binds harder than
     *  one handed down. So this is written by them, not by the host. */
    setWants(circleId, userId, wants) {
      q('UPDATE circle_members SET wants = ? WHERE circle_id = ? AND user_id = ?')
        .run(String(wants || '').slice(0, 140), circleId, userId);
    },
    addMember(circleId, userId, role = 'member') {
      q(`INSERT OR IGNORE INTO circle_members (circle_id, user_id, role, joined_at)
         VALUES (?, ?, ?, ?)`).run(circleId, userId, role, now());
    },
    removeMember(circleId, userId) {
      // Leaving the circle and the vouches that only made sense inside it go
      // together: half of this leaves vouches pointing at a non-member, which
      // the trust tiers then count.
      tx(() => {
        q('DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?').run(circleId, userId);
        // Nor are they expected at anything still to come.
        q(`DELETE FROM meetup_rsvps WHERE user_id = ? AND meetup_id IN
             (SELECT id FROM meetups WHERE circle_id = ? AND (starts_at IS NULL OR starts_at > ?))`)
          .run(userId, circleId, now());
        q('DELETE FROM vouches WHERE circle_id = ? AND (from_id = ? OR to_id = ?)')
          .run(circleId, userId, userId);
      });
    },
    circleIdsOf(userId) {
      return q('SELECT circle_id FROM circle_members WHERE user_id = ?').all(userId)
        .map((r) => r.circle_id);
    },

    /** What the readiness gate and the liveliness line are both computed from. */
    circleStats(circleId) {
      const r = q(`SELECT COUNT(*) AS messages,
                          COUNT(DISTINCT sender_id) AS speakers,
                          COUNT(DISTINCT CAST(created_at / 86400000 AS INTEGER)) AS days,
                          MAX(created_at) AS last_at
                   FROM circle_messages WHERE circle_id = ? AND kind = 'chat'`).get(circleId);
      // The biggest single share of the talking. Woolley et al.: groups where
      // the turns are spread do better than groups with one dominant voice,
      // so the gate needs to know whether this is a conversation or a
      // broadcast with an audience.
      const loud = q(`SELECT COUNT(*) AS n FROM circle_messages
                      WHERE circle_id = ? AND kind = 'chat' AND sender_id IS NOT NULL
                      GROUP BY sender_id ORDER BY n DESC LIMIT 1`).get(circleId);
      const wk = q(`SELECT COUNT(*) AS messages, COUNT(DISTINCT sender_id) AS speakers
                    FROM circle_messages
                    WHERE circle_id = ? AND kind = 'chat' AND created_at > ?`)
        .get(circleId, now() - 7 * 86400000);
      return {
        messages: r.messages || 0, speakers: r.speakers || 0, days: r.days || 0,
        loudest: loud ? loud.n : 0,
        lastAt: r.last_at || null,
        weekMessages: wk.messages || 0, weekSpeakers: wk.speakers || 0,
        members: S.memberCount(circleId)
      };
    },

    /** Every open circle, annotated with this person's standing in it. */
    listCircles(userId, { includeClosed = false, limit = 60 } = {}) {
      return q(`
        SELECT c.*, u.display AS host_name,
               (SELECT COUNT(*) FROM circle_members cm WHERE cm.circle_id = c.id) AS members,
               (SELECT GROUP_CONCAT(interest) FROM circle_interests ci WHERE ci.circle_id = c.id) AS interests,
               (SELECT role FROM circle_members cm WHERE cm.circle_id = c.id AND cm.user_id = ?) AS my_role,
               (SELECT status FROM circle_applications a WHERE a.circle_id = c.id AND a.user_id = ?) AS my_app,
               -- Waitlisted applications are still in the host's queue: they
               -- are what applicationsFor shows, so they are what we count.
               (SELECT COUNT(*) FROM circle_applications a
                 WHERE a.circle_id = c.id AND a.status IN ('pending', 'waitlisted')) AS pending
        FROM circles c JOIN users u ON u.id = c.host_id
        ${includeClosed ? '' : "WHERE c.status = 'open'"}
        -- Your own circles first, then the newest. The limit is a cap on how
        -- much of the city to show you, and it was quietly a cap on how many
        -- of your own circles you had: past sixty open circles, the oldest
        -- ones you belong to fell off the end of your own list — while
        -- /api/unread, which is membership-driven and uncapped, carried on
        -- counting them, so the badge pointed at a circle you could no longer
        -- open. Ordering by membership keeps the truncation on the half it
        -- was meant for.
        ORDER BY (my_role IS NOT NULL) DESC, c.created_at DESC
        LIMIT ?
      `).all(userId, userId, limit);
    },

    // ---- applications ----
    applyToCircle(circleId, userId, answer, status) {
      const info = q(`INSERT INTO circle_applications (circle_id, user_id, answer, status, created_at)
                      VALUES (?, ?, ?, ?, ?)`)
        .run(circleId, userId, String(answer || '').slice(0, 1000), status, now());
      return Number(info.lastInsertRowid);
    },
    myApplication(circleId, userId) {
      return q('SELECT * FROM circle_applications WHERE circle_id = ? AND user_id = ?')
        .get(circleId, userId);
    },
    applicationById(id) {
      return q('SELECT * FROM circle_applications WHERE id = ?').get(Number(id));
    },
    applicationsFor(circleId) {
      return q(`SELECT a.*, u.display, u.username, u.city, u.bio, u.email_verified,
                       (SELECT COUNT(*) FROM vouches v WHERE v.to_id = u.id) AS vouches,
                       (SELECT GROUP_CONCAT(interest) FROM user_interests ui
                         WHERE ui.user_id = u.id AND ui.visible = 1) AS interests,
                       (SELECT COUNT(*) FROM application_votes v WHERE v.app_id = a.id) AS seconds
                FROM circle_applications a JOIN users u ON u.id = a.user_id
                WHERE a.circle_id = ? AND a.status IN ('pending', 'waitlisted')
                ORDER BY a.created_at ASC`).all(circleId);
    },
    secondApplication(appId, userId) {
      q('INSERT OR IGNORE INTO application_votes (app_id, user_id, at) VALUES (?, ?, ?)')
        .run(appId, userId, now());
    },
    secondsFor(appId) {
      return q('SELECT COUNT(*) AS n FROM application_votes WHERE app_id = ?').get(appId).n;
    },
    hasSeconded(appId, userId) {
      return !!q('SELECT 1 FROM application_votes WHERE app_id = ? AND user_id = ?').get(appId, userId);
    },
    decideApplication(id, status) {
      q('UPDATE circle_applications SET status = ?, decided_at = ? WHERE id = ?')
        .run(status, now(), id);
    },
    withdrawApplication(circleId, userId) {
      q('DELETE FROM circle_applications WHERE circle_id = ? AND user_id = ?').run(circleId, userId);
    },

    // ---- circle chat ----
    addCircleMessage(circleId, senderId, body, kind = 'chat', invites = []) {
      const info = q(`INSERT INTO circle_messages
                        (circle_id, sender_id, body, kind, created_at, invites)
                      VALUES (?, ?, ?, ?, ?, ?)`)
        .run(circleId, senderId, String(body).slice(0, 2000), kind, now(),
             (invites || []).map(Number).join(','));
      return Number(info.lastInsertRowid);
    },
    /** Same as messages(): a circle opens at the end, not at its beginning. */
    circleMessages(circleId, sinceId = 0) {
      const COLS = `m.id, m.sender_id, m.body, m.kind, m.created_at, m.invites,
                    COALESCE(u.display, 'someone who left') AS sender_name`;
      if (sinceId > 0) {
        return q(`SELECT ${COLS}
                  FROM circle_messages m LEFT JOIN users u ON u.id = m.sender_id
                  WHERE m.circle_id = ? AND m.id > ?
                  ORDER BY m.id ASC LIMIT 300`).all(circleId, sinceId);
      }
      return q(`SELECT ${COLS}
                FROM circle_messages m LEFT JOIN users u ON u.id = m.sender_id
                WHERE m.circle_id = ?
                ORDER BY m.id DESC LIMIT 300`).all(circleId).reverse();
    },
    promptsUsed(circleId) {
      return q(`SELECT body FROM circle_messages WHERE circle_id = ? AND kind = 'prompt'`)
        .all(circleId).map((r) => r.body);
    },
    /** Every prompt this circle has had, and how many different people replied
     *  to it before the next one went up. An unanswered question is what the
     *  escalating sets refuse to climb past. */
    promptRuns(circleId) {
      const ps = q(`SELECT id, body FROM circle_messages
                    WHERE circle_id = ? AND kind = 'prompt' ORDER BY id ASC`).all(circleId);
      const count = q(`SELECT COUNT(DISTINCT sender_id) AS n FROM circle_messages
                       WHERE circle_id = ? AND kind = 'chat' AND id > ? AND id < ?`);
      return ps.map((p, i) => ({
        id: p.id,
        body: p.body,
        answeredBy: count.get(circleId, p.id, ps[i + 1] ? ps[i + 1].id : Number.MAX_SAFE_INTEGER).n
      }));
    },
    /** Someone answered the last question and nobody has said anything since.
     *  Reis & Shaver: disclosure without a response does not build closeness,
     *  it just leaves someone hanging. */
    lastUnanswered(circleId) {
      const p = q(`SELECT id FROM circle_messages WHERE circle_id = ? AND kind = 'prompt'
                   ORDER BY id DESC LIMIT 1`).get(circleId);
      if (!p) return null;
      const first = q(`SELECT m.id, m.sender_id, m.created_at,
                              COALESCE(u.display, 'someone who left') AS display
                       FROM circle_messages m LEFT JOIN users u ON u.id = m.sender_id
                       WHERE m.circle_id = ? AND m.kind = 'chat' AND m.id > ?
                       ORDER BY m.id ASC LIMIT 1`).get(circleId, p.id);
      if (!first) return null;
      const reply = q(`SELECT 1 FROM circle_messages
                       WHERE circle_id = ? AND kind = 'chat' AND id > ? AND sender_id IS NOT ?
                       LIMIT 1`).get(circleId, first.id, first.sender_id);
      if (reply) return null;
      return { userId: first.sender_id, display: first.display, at: first.created_at };
    },
    /** Who the next question should be handed to: members who have not said
     *  anything lately, quietest first. `graceMs` keeps somebody who joined
     *  this morning out of it, and the ids from the last question are left out
     *  so the same person is never asked twice running. */
    quietMembers(circleId, { quietMs, graceMs, skip = [], limit = 2 } = {}) {
      const cut = now() - quietMs;
      return q(`SELECT u.id, u.display,
                       (SELECT COUNT(*) FROM circle_messages m
                         WHERE m.circle_id = cm.circle_id AND m.sender_id = u.id
                           AND m.kind = 'chat') AS said,
                       (SELECT MAX(m.created_at) FROM circle_messages m
                         WHERE m.circle_id = cm.circle_id AND m.sender_id = u.id
                           AND m.kind = 'chat') AS last_at
                FROM circle_members cm JOIN users u ON u.id = cm.user_id
                WHERE cm.circle_id = ? AND cm.joined_at <= ?
                  AND COALESCE((SELECT MAX(m.created_at) FROM circle_messages m
                                WHERE m.circle_id = cm.circle_id AND m.sender_id = u.id
                                  AND m.kind = 'chat'), 0) < ?
                ORDER BY said ASC, cm.joined_at ASC`)
        .all(circleId, now() - graceMs, cut)
        .filter((r) => skip.indexOf(r.id) === -1)
        .slice(0, limit);
    },
    /** Who the last question was handed to. */
    lastInvites(circleId) {
      const r = q(`SELECT invites FROM circle_messages
                   WHERE circle_id = ? AND kind = 'prompt'
                   ORDER BY id DESC LIMIT 1`).get(circleId);
      return r && r.invites ? r.invites.split(',').map(Number).filter(Boolean) : [];
    },
    /** Has this person actually said anything here? The side-thread gate. */
    saidIn(circleId, userId) {
      return q(`SELECT COUNT(*) AS n FROM circle_messages
                WHERE circle_id = ? AND sender_id = ? AND kind = 'chat'`).get(circleId, userId).n;
    },
    /** What two people both picked, and both show. Individuating information
     *  that a single group thread never surfaces on its own. */
    sharedInterests(a, b) {
      return q(`SELECT x.interest FROM user_interests x
                JOIN user_interests y ON y.interest = x.interest AND y.user_id = ?
                WHERE x.user_id = ? AND x.visible = 1 AND y.visible = 1`)
        .all(b, a).map((r) => r.interest);
    },
    lastPromptAt(circleId) {
      const r = q(`SELECT MAX(created_at) AS at FROM circle_messages
                   WHERE circle_id = ? AND kind = 'prompt'`).get(circleId);
      return r.at || 0;
    },
    markCircleRead(circleId, userId, lastId) {
      // Clamped to a message that exists. The id arrives from the client, and
      // MAX() only ever moves the marker forward — so one wrong number put it
      // past every id the circle will have for a long time, and the person
      // stopped being told about anything said in it. Nothing malicious is
      // needed for that; a stale tab posting an id from a different circle
      // would do.
      const top = q('SELECT COALESCE(MAX(id), 0) AS id FROM circle_messages WHERE circle_id = ?')
        .get(circleId).id;
      const at = Math.min(Math.max(0, Number(lastId) || 0), top);
      q(`UPDATE circle_members SET last_read_id = MAX(last_read_id, ?)
         WHERE circle_id = ? AND user_id = ?`).run(at, circleId, userId);
    },
    /** Unread per circle, for the tab badge. Membership rows only. */
    circleUnread(userId) {
      // Only circles the person can actually open. listCircles() hides a
      // closed one, and nothing in the interface opens a circle except that
      // list — so a circle closed by a moderator left every member with a
      // number in the header for a conversation they could no longer reach,
      // and no way to clear it.
      return q(`SELECT cm.circle_id, c.name,
                       (SELECT COUNT(*) FROM circle_messages m
                         WHERE m.circle_id = cm.circle_id AND m.id > cm.last_read_id
                           AND m.sender_id IS NOT ?) AS unread
                FROM circle_members cm JOIN circles c ON c.id = cm.circle_id
                WHERE cm.user_id = ? AND c.status = 'open'`).all(userId, userId);
    },

    // ---- vouches ----
    vouch(circleId, fromId, toId) {
      q('INSERT OR IGNORE INTO vouches (circle_id, from_id, to_id, created_at) VALUES (?, ?, ?, ?)')
        .run(circleId, fromId, toId, now());
    },
    hasVouched(circleId, fromId, toId) {
      return !!q('SELECT 1 FROM vouches WHERE circle_id = ? AND from_id = ? AND to_id = ?')
        .get(circleId, fromId, toId);
    },
    vouchCount(userId) {
      return q('SELECT COUNT(DISTINCT from_id) AS n FROM vouches WHERE to_id = ?').get(userId).n;
    },

    // ---- meetups ----
    createMeetup(m) {
      const info = q(`INSERT INTO meetups
          (circle_id, proposer_id, title, place, starts_at, details, org_id, org_name, org_url,
           quorum, created_at, cadence, hours)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(m.circleId, m.proposerId, String(m.title).slice(0, 120),
             String(m.place || '').slice(0, 160), m.startsAt || null,
             String(m.details || '').slice(0, 600),
             String(m.orgId || '').slice(0, 60), String(m.orgName || '').slice(0, 120),
             String(m.orgUrl || '').slice(0, 300), m.quorum, now(),
             String(m.cadence || ''), Number(m.hours) || 2);
      const id = Number(info.lastInsertRowid);
      // Proposing is a yes, and a yes carries its plan like any other.
      S.rsvp(id, m.proposerId, 'yes', m.plan);
      return id;
    },
    meetupById(id) {
      return q('SELECT * FROM meetups WHERE id = ?').get(Number(id));
    },
    meetupsFor(circleId) {
      return q(`SELECT m.*, u.display AS proposer_name,
                       (SELECT COUNT(*) FROM meetup_rsvps r WHERE r.meetup_id = m.id AND r.answer = 'yes') AS yes,
                       (SELECT COUNT(*) FROM meetup_rsvps r WHERE r.meetup_id = m.id AND r.answer = 'maybe') AS maybe
                FROM meetups m JOIN users u ON u.id = m.proposer_id
                WHERE m.circle_id = ? AND (m.status = 'on' OR (m.status = 'proposed' AND (m.starts_at IS NULL OR m.starts_at > ?)))
                ORDER BY COALESCE(m.starts_at, m.created_at) ASC`).all(circleId, now());
    },
    rsvp(meetupId, userId, answer, plan) {
      q(`INSERT INTO meetup_rsvps (meetup_id, user_id, answer, at, plan) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (meetup_id, user_id)
         DO UPDATE SET answer = excluded.answer, at = excluded.at, plan = excluded.plan`)
        .run(meetupId, userId, answer, now(), String(plan || '').slice(0, 200));
    },
    rsvpsFor(meetupId) {
      return q(`SELECT r.answer, r.user_id, u.display FROM meetup_rsvps r
                JOIN users u ON u.id = r.user_id WHERE r.meetup_id = ?`).all(meetupId);
    },
    /** Your own row, which is the only place your plan is ever read from. */
    myRsvp(meetupId, userId) {
      return q('SELECT * FROM meetup_rsvps WHERE meetup_id = ? AND user_id = ?')
        .get(meetupId, userId);
    },
    yesCount(meetupId) {
      return q(`SELECT COUNT(*) AS n FROM meetup_rsvps WHERE meetup_id = ? AND answer = 'yes'`)
        .get(meetupId).n;
    },
    confirmMeetup(id) {
      q(`UPDATE meetups SET status = 'on', confirmed_at = ? WHERE id = ? AND status = 'proposed'`)
        .run(now(), id);
    },
    cancelMeetup(id) {
      // Called off: whoever had dropped out late missed nothing.
      q(`DELETE FROM no_shows WHERE meetup_id = ?1
           AND starts_at = (SELECT starts_at FROM meetups WHERE id = ?1)`).run(id);
      q(`UPDATE meetups SET status = 'cancelled' WHERE id = ?`).run(id);
    },

    // ---- the drift clock ----
    /** Stamped once, the first time the circle could have met. */
    markReady(circleId) {
      q('UPDATE circles SET ready_at = ? WHERE id = ? AND ready_at IS NULL').run(now(), circleId);
    },
    /** When this circle last actually did something, planned or not. */
    lastMetAt(circleId) {
      const r = q('SELECT MAX(starts_at) AS at FROM meetup_occurrences WHERE circle_id = ?')
        .get(circleId);
      return r.at || null;
    },
    /** A confirmed thing still in the future. Having one means not drifting. */
    nextPlanned(circleId) {
      const r = q(`SELECT MIN(starts_at) AS at FROM meetups
                   WHERE circle_id = ? AND status = 'on' AND starts_at > ?`)
        .get(circleId, now());
      return r.at || null;
    },

    // ---- occurrences ----
    /** Confirmed meetups whose end time has passed and that need rolling. */
    dueMeetups(circleId) {
      return q(`SELECT * FROM meetups
                WHERE circle_id = ? AND status = 'on' AND starts_at IS NOT NULL
                  AND starts_at + (hours * 3600000) < ?`).all(circleId, now());
    },
    /** File an occurrence, and pencil in everyone who had said yes. */
    recordOccurrence(m) {
      const t = now();
      const info = q(`INSERT INTO meetup_occurrences
                        (meetup_id, circle_id, title, starts_at, hours, created_at)
                      VALUES (?, ?, ?, ?, ?, ?)`)
        .run(m.id, m.circle_id, m.title, m.starts_at, m.hours, t);
      const id = Number(info.lastInsertRowid);
      const ins = q('INSERT OR IGNORE INTO attendance (occurrence_id, user_id, attended, at, promised) VALUES (?, ?, NULL, ?, 1)');
      q(`SELECT user_id FROM meetup_rsvps WHERE meetup_id = ? AND answer = 'yes'`)
        .all(m.id).forEach((r) => ins.run(id, r.user_id, t));
      return id;
    },
    /** Move a recurring meetup on to its next date; RSVPs start again. */
    rollMeetup(id, nextStartsAt) {
      if (nextStartsAt) {
        q('UPDATE meetups SET starts_at = ? WHERE id = ?').run(nextStartsAt, id);
        q('DELETE FROM meetup_rsvps WHERE meetup_id = ?').run(id);
      } else {
        q(`UPDATE meetups SET status = 'done' WHERE id = ?`).run(id);
      }
    },
    occurrenceById(id) {
      return q('SELECT * FROM meetup_occurrences WHERE id = ?').get(Number(id));
    },
    occurrencesFor(circleId, limit = 20) {
      return q(`SELECT o.*,
                       (SELECT COUNT(*) FROM attendance a
                         WHERE a.occurrence_id = o.id AND a.attended = 1) AS attended
                FROM meetup_occurrences o WHERE o.circle_id = ?
                ORDER BY o.starts_at DESC LIMIT ?`).all(circleId, limit);
    },
    /** Occurrences this person has not said yes or no to yet. */
    unconfirmedFor(circleId, userId, windowMs = 14 * 86400000) {
      return q(`SELECT o.* FROM meetup_occurrences o
                LEFT JOIN attendance a ON a.occurrence_id = o.id AND a.user_id = ?
                WHERE o.circle_id = ? AND o.starts_at > ?
                  AND (a.attended IS NULL)
                ORDER BY o.starts_at DESC`)
        .all(userId, circleId, now() - windowMs);
    },
    setAttendance(occurrenceId, userId, attended) {
      q(`INSERT INTO attendance (occurrence_id, user_id, attended, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (occurrence_id, user_id)
         DO UPDATE SET attended = excluded.attended, at = excluded.at`)
        .run(occurrenceId, userId, attended ? 1 : 0, now());
    },

    /** Who had said yes to one that has happened, and what they said since.
     *  Anyone in the circle may say they were there; only these promised. */
    expectedAt(occurrenceId) {
      return q(`SELECT a.user_id, a.attended, u.display FROM attendance a JOIN users u ON u.id = a.user_id
                WHERE a.occurrence_id = ? AND a.promised = 1`).all(occurrenceId);
    },
    /** Meetups this person has on in a circle: leaving drops them. */
    yesesIn(circleId, userId) {
      return q(`SELECT m.* FROM meetups m JOIN meetup_rsvps r ON r.meetup_id = m.id
                WHERE m.circle_id = ? AND r.user_id = ? AND r.answer = 'yes' AND m.status = 'on'`).all(circleId, userId);
    },
    addNoShow(userId, meetupId, startsAt, kind) {
      q('INSERT OR IGNORE INTO no_shows (user_id, meetup_id, starts_at, kind, at) VALUES (?, ?, ?, ?, ?)')
        .run(userId, meetupId, startsAt, kind, now());
    },
    clearNoShow(userId, meetupId, startsAt) {
      return q('DELETE FROM no_shows WHERE user_id = ? AND meetup_id = ? AND starts_at = ?')
        .run(userId, meetupId, startsAt).changes > 0;
    },
    noShows(userId, since) {
      return q(`SELECT n.meetup_id, n.starts_at, n.kind, n.at, m.title, c.name AS circle,
                       (SELECT o.id FROM meetup_occurrences o
                         WHERE o.meetup_id = n.meetup_id AND o.starts_at = n.starts_at) AS occurrence_id
                FROM no_shows n JOIN meetups m ON m.id = n.meetup_id JOIN circles c ON c.id = m.circle_id
                WHERE n.user_id = ? AND n.at > ? ORDER BY n.at DESC`).all(userId, since);
    },

    // ---- hours (Hall 2018: hours together, not messages, make a friend) ----
    /** Hours this person has banked in this circle, confirmed by them. */
    hoursOf(userId, circleId) {
      const r = q(`SELECT COALESCE(SUM(o.hours), 0) AS h
                   FROM attendance a JOIN meetup_occurrences o ON o.id = a.occurrence_id
                   WHERE a.user_id = ? AND a.attended = 1 AND o.circle_id = ?`)
        .get(userId, circleId);
      return r.h || 0;
    },
    /** Hours the circle has spent together: occurrences two or more turned up to. */
    circleHours(circleId) {
      const r = q(`SELECT COALESCE(SUM(o.hours), 0) AS h FROM meetup_occurrences o
                   WHERE o.circle_id = ?
                     AND (SELECT COUNT(*) FROM attendance a
                           WHERE a.occurrence_id = o.id AND a.attended = 1) >= 2`)
        .get(circleId);
      return r.h || 0;
    },
    metCount(circleId) {
      return q('SELECT COUNT(*) AS n FROM meetup_occurrences WHERE circle_id = ?').get(circleId).n;
    },

    // ---- moderation over circles ----
    /** Who has been at every single one. A shared history with names in it is
     *  one of the things that makes a group feel like a group rather than a
     *  list of people — and unlike a message count, it cannot be faked. */
    regulars(circleId) {
      const total = q('SELECT COUNT(*) AS n FROM meetup_occurrences WHERE circle_id = ?')
        .get(circleId).n;
      if (total < 2) return { total, names: [] };
      const names = q(`SELECT u.display, COUNT(*) AS n
                       FROM attendance a
                       JOIN meetup_occurrences o ON o.id = a.occurrence_id
                       JOIN users u ON u.id = a.user_id
                       WHERE o.circle_id = ? AND a.attended = 1
                       GROUP BY a.user_id HAVING n = ?
                       ORDER BY u.display ASC`).all(circleId, total).map((r) => r.display);
      return { total, names };
    },
    circleOverview() {
      return q(`SELECT c.id, c.name, c.city, c.status, u.username AS host,
                       (SELECT COUNT(*) FROM circle_members cm WHERE cm.circle_id = c.id) AS members,
                       (SELECT COUNT(*) FROM circle_messages m WHERE m.circle_id = c.id AND m.kind = 'chat') AS messages,
                       (SELECT MAX(created_at) FROM circle_messages m WHERE m.circle_id = c.id) AS last_at,
                       (SELECT COUNT(*) FROM circle_applications a WHERE a.circle_id = c.id AND a.status = 'pending') AS pending,
                       c.ready_at,
                       (SELECT MAX(starts_at) FROM meetup_occurrences o WHERE o.circle_id = c.id) AS met_at,
                       (SELECT COUNT(*) FROM meetup_occurrences o WHERE o.circle_id = c.id) AS met_count
                FROM circles c JOIN users u ON u.id = c.host_id
                ORDER BY c.created_at ASC`).all();
    },

    // ---------------------------------------------------------- buddies
    createBuddy({ via, status, aId, bId = null, city = '', interests = [], circleId = null,
                  token = null, expiresAt = null }) {
      const info = q(`INSERT INTO buddies (via, status, a_id, b_id, city, interests, circle_id,
                                           token, expires_at, created_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(via, status, aId, bId, String(city).toLowerCase(), interests.join(','),
             circleId, token, expiresAt, now());
      return Number(info.lastInsertRowid);
    },
    addBuddySide(buddyId, userId, s) {
      q(`INSERT INTO buddy_sides (buddy_id, user_id, org_id, org_name, city_name, due, plan, goal)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(buddyId, userId, s.orgId, s.orgName, s.cityName || '', s.due, s.plan, s.goal || '');
    },
    buddyById(id) {
      return q('SELECT * FROM buddies WHERE id = ?').get(id);
    },
    buddyByToken(hash) {
      return q(`SELECT * FROM buddies WHERE token = ? AND status = 'invited'`).get(String(hash || ''));
    },
    buddySides(buddyId) {
      return q('SELECT * FROM buddy_sides WHERE buddy_id = ?').all(buddyId);
    },
    /** A waiting, invited or asked pact past its date has lapsed. Done
     *  lazily, on read, the way circles roll their meetups: nothing runs on
     *  a timer. An ask nobody answers must not hold a slot for ever. */
    lapseBuddies() {
      q(`UPDATE buddies SET status = 'lapsed', token = NULL
         WHERE status IN ('waiting', 'invited', 'asked') AND expires_at < ?`).run(now());
    },
    /**
     * Every pact this person is in that is still going, plus the ones that
     * ended, lapsed or were declined in the last fortnight — so a card can
     * say what happened rather than quietly going blank.
     */
    buddiesFor(userId, recentMs = 14 * 86400000) {
      S.lapseBuddies();
      const since = now() - recentMs;
      return q(`SELECT * FROM buddies
                WHERE (a_id = ? OR b_id = ?)
                  AND (status IN ('waiting', 'invited', 'asked', 'active')
                       OR COALESCE(ended_at, expires_at, paired_at, created_at) >= ?)
                ORDER BY created_at DESC LIMIT 40`).all(userId, userId, since);
    },
    /** How many this person has going at once: started, asked, or paired.
     *  A pact where both of you went is finished, kept or not, and does not
     *  hold a slot — "end it when you are ready" has to be true. */
    liveBuddies(userId) {
      S.lapseBuddies();
      return q(`SELECT COUNT(*) AS n FROM buddies b
                WHERE b.status IN ('waiting', 'invited', 'asked', 'active')
                  AND (b.a_id = ? OR (b.b_id = ? AND b.status = 'active'))
                  AND ${BOTH_WENT_NOT}`).get(userId, userId).n;
    },
    /** A live pact of mine already on this place. */
    liveBuddyOn(userId, orgId) {
      return q(`SELECT b.* FROM buddies b JOIN buddy_sides s ON s.buddy_id = b.id
                WHERE s.user_id = ? AND s.org_id = ?
                  AND b.status IN ('waiting', 'invited', 'asked', 'active')
                  AND ${BOTH_WENT_NOT}`).get(userId, orgId);
    },
    /** Two people already holding each other to something. */
    /** Only once both have said yes: an ask is the asked person's to tell. */
    activePairBetween(a, b) {
      return !!q(`SELECT 1 FROM buddies b WHERE b.status = 'active' AND ${BOTH_WENT_NOT}
                    AND ((b.a_id = ?1 AND b.b_id = ?2) OR (b.a_id = ?2 AND b.b_id = ?1))`).get(a, b);
    },
    livePairBetween(a, b) {
      return q(`SELECT id FROM buddies b
                WHERE b.status IN ('asked', 'active')
                  AND ((b.a_id = ? AND b.b_id = ?) OR (b.a_id = ? AND b.b_id = ?))
                  AND ${BOTH_WENT_NOT}`).get(a, b, b, a);
    },
    /** Did one of these two turn the other down lately? A no is not asked
     *  again the same afternoon. */
    declinedBetween(a, b, sinceMs) {
      return !!q(`SELECT 1 FROM buddies
                  WHERE status = 'declined' AND ended_at >= ?
                    AND ((a_id = ? AND b_id = ?) OR (a_id = ? AND b_id = ?))`)
        .get(sinceMs, a, b, b, a);
    },
    /** Everyone waiting to be matched in a city, oldest first. */
    waitingIn(city, exceptUserId) {
      S.lapseBuddies();
      return q(`SELECT b.*, (SELECT goal FROM buddy_sides s
                             WHERE s.buddy_id = b.id AND s.user_id = b.a_id) AS goal
                FROM buddies b
                WHERE status = 'waiting' AND city = ? AND a_id != ?
                ORDER BY created_at ASC LIMIT 200`).all(String(city).toLowerCase(), exceptUserId);
    },
    pairBuddy(id, bId) {
      q(`UPDATE buddies SET b_id = ?, status = 'active', paired_at = ?, token = NULL, expires_at = NULL
         WHERE id = ?`).run(bId, now(), id);
    },
    setBuddyStatus(id, status, byUserId = null) {
      const ending = status === 'ended' || status === 'declined';
      q(`UPDATE buddies SET status = ?, ended_at = ?, ended_by = ?, token = NULL WHERE id = ?`)
        .run(status, ending ? now() : null, ending ? byUserId : null, id);
      const b = S.buddyById(id);
      if (b) S.tidySelfies([b.a_id, b.b_id]);
    },
    /** A waiting match folded into the one it was paired with. Nothing else
     *  points at a pact before it is paired. */
    deleteBuddy(id) {
      q('DELETE FROM buddy_sides WHERE buddy_id = ?').run(id);
      q('DELETE FROM buddies WHERE id = ?').run(id);
    },
    /** Several writes as one, for the app (pairing a waiting pact). */
    inTx(fn) { return tx(fn); },
    setBuddyToken(id, hash, expiresAt) {
      q('UPDATE buddies SET token = ?, expires_at = ? WHERE id = ?').run(hash, expiresAt, id);
    },
    checkIn(buddyId, userId, outcome, note) {
      q(`UPDATE buddy_sides SET outcome = ?, note = ?, checked_at = ?
         WHERE buddy_id = ? AND user_id = ?`)
        .run(outcome, String(note || '').slice(0, 280), now(), buddyId, userId);
      // Both went: the pact is finished, and so is any need for its photos.
      const b = S.buddyById(buddyId);
      if (b) S.tidySelfies([b.a_id, b.b_id]);
    },
    /** Another go: a new day and a new plan, and the last outcome cleared. */
    recommit(buddyId, userId, due, plan) {
      q(`UPDATE buddy_sides SET due = ?, plan = ?, outcome = NULL, note = '', checked_at = NULL
         WHERE buddy_id = ? AND user_id = ?`).run(due, plan, buddyId, userId);
    },

    // ---------------------------------------------------------- vetting
    linkedinOf(userId) {
      return q('SELECT * FROM linkedin_links WHERE user_id = ?').get(userId) || null;
    },
    linkedinBySub(subHash) {
      return q('SELECT user_id FROM linkedin_links WHERE sub_hash = ?').get(subHash) || null;
    },
    /** Let go of within the window by somebody else, or by someone who was
     *  paused at the time: not linkable to this account. */
    linkedinHeld(subHash, userId, windowMs = 30 * 86400000) {
      const r = q('SELECT * FROM linkedin_released WHERE sub_hash = ?').get(subHash);
      if (!r || r.user_id === userId) return false;
      return !!r.held || r.released_at > now() - windowMs;
    },
    /** Throws on a sub already linked elsewhere (the UNIQUE index). */
    linkLinkedin(userId, { subHash, name, photo = null, photoType = '' }) {
      tx(() => {
        const old = S.linkedinOf(userId);
        if (old && old.sub_hash !== subHash) S.releaseLinkedin(old.sub_hash, userId, false);
        q('DELETE FROM linkedin_released WHERE sub_hash = ? AND user_id = ?').run(subHash, userId);
        q('DELETE FROM linkedin_links WHERE user_id = ?').run(userId);
        q(`INSERT INTO linkedin_links (user_id, sub_hash, name, photo, photo_type, linked_at)
           VALUES (?, ?, ?, ?, ?, ?)`).run(userId, subHash, String(name).slice(0, 120), photo, photoType, now());
      });
    },
    /** held: they were paused when they let it go. */
    unlinkLinkedin(userId, held = false) {
      const li = S.linkedinOf(userId);
      if (li) S.releaseLinkedin(li.sub_hash, userId, held);
      q('DELETE FROM linkedin_links WHERE user_id = ?').run(userId);
    },
    releaseLinkedin(subHash, userId, held) {
      q(`INSERT INTO linkedin_released (sub_hash, user_id, held, released_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(sub_hash) DO UPDATE SET user_id = excluded.user_id,
           held = MAX(linkedin_released.held, excluded.held), released_at = excluded.released_at`)
        .run(subHash, userId, held ? 1 : 0, now());
    },
    /** A sign-in started and not finished, dropped on sign-out. */
    dropOauthStates(userId) {
      q('DELETE FROM oauth_states WHERE user_id = ?').run(userId);
    },
    saveOauthState(stateHash, browserHash, userId, expiresAt) {
      q('DELETE FROM oauth_states WHERE user_id = ?').run(userId);   // one at a time
      q('INSERT INTO oauth_states (state, browser, user_id, expires_at) VALUES (?, ?, ?, ?)')
        .run(stateHash, browserHash, userId, expiresAt);
    },
    /** Single use: the row is gone whether or not what follows works. */
    takeOauthState(stateHash) {
      const row = q('SELECT * FROM oauth_states WHERE state = ?').get(String(stateHash || ''));
      if (row) q('DELETE FROM oauth_states WHERE state = ?').run(row.state);
      return row || null;
    },
    issuePose(userId, pose) {
      q(`INSERT INTO selfie_poses (user_id, pose, issued_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET pose = excluded.pose, issued_at = excluded.issued_at`)
        .run(userId, pose, now());
    },
    poseOf(userId) {
      return q('SELECT * FROM selfie_poses WHERE user_id = ?').get(userId) || null;
    },
    /** A selfie taken while paired is seen by that buddy at once, so it is
     *  "used" from the start and goes when that pact does. */
    saveSelfie(userId, image, pose) {
      tx(() => {
        const used = S.pairedBuddies(userId) > 0 ? 1 : 0;
        q('DELETE FROM selfie_poses WHERE user_id = ?').run(userId);
        q(`INSERT INTO selfies (user_id, image, pose, taken_at, used) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET image = excluded.image, pose = excluded.pose,
             taken_at = excluded.taken_at, used = excluded.used`).run(userId, image, pose, now(), used);
        q('UPDATE users SET selfie_at = ? WHERE id = ?').run(now(), userId);
      });
    },
    /** Pacts with somebody else in them and still on: what a selfie is
     *  being shown in. A pact where both went is over. */
    pairedBuddies(userId) {
      return q(`SELECT COUNT(*) AS n FROM buddies b
                WHERE b.status = 'active' AND b.b_id IS NOT NULL AND (b.a_id = ? OR b.b_id = ?)
                  AND ${BOTH_WENT_NOT}`).get(userId, userId).n;
    },
    selfieOf(userId) {
      return q('SELECT * FROM selfies WHERE user_id = ?').get(userId) || null;
    },
    deleteSelfie(userId) {
      q('DELETE FROM selfies WHERE user_id = ?').run(userId);
    },
    markSelfiesUsed(userIds) {
      userIds.filter(Boolean).forEach((id) => q('UPDATE selfies SET used = 1 WHERE user_id = ?').run(id));
    },
    /**
     * A selfie is kept while a buddy is looking at it: a pact with someone
     * in it, still on. Past maxMs it goes even so, since a pact nobody ends
     * would otherwise keep it for ever. Otherwise it goes once it is older
     * than freshMs (too old to start a pact with, waiting or not), or once a
     * buddy has seen it and nothing of this person's is live. Someone whose
     * LinkedIn has no photo keeps theirs to maxMs: it is their member photo.
     */
    tidySelfies(userIds, freshMs = 30 * 86400000, maxMs = 180 * 86400000) {
      userIds.filter(Boolean).forEach((id) => {
        const s = S.selfieOf(id);
        if (!s) return;
        const age = now() - s.taken_at;
        if (age > maxMs) return S.deleteSelfie(id);
        if (S.pairedBuddies(id) > 0) return;
        // Without a LinkedIn photo this is the face other members see.
        const li = S.linkedinOf(id);
        if (li && !li.photo) return;
        if (age > freshMs || (s.used && S.liveBuddies(id) === 0)) S.deleteSelfie(id);
      });
    },
    saveBigFive(userId, answers, t) {
      q(`INSERT INTO big_five (user_id, answers, e, a, c, n, o, taken_at, for_circles) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
         ON CONFLICT(user_id) DO UPDATE SET answers = excluded.answers, e = excluded.e, a = excluded.a,
           c = excluded.c, n = excluded.n, o = excluded.o, taken_at = excluded.taken_at, for_circles = 1`)
        .run(userId, answers.join(','), t.e, t.a, t.c, t.n, t.o, now());
    },
    bigFiveOf(userId) {
      return q('SELECT * FROM big_five WHERE user_id = ?').get(userId) || null;
    },
    /** Someone's scores if they were sent for circles too, else null. */
    circleTraitsOf(userId) {
      return q('SELECT * FROM big_five WHERE user_id = ? AND for_circles = 1').get(userId) || null;
    },
    deleteBigFive(userId) {
      q('DELETE FROM big_five WHERE user_id = ?').run(userId);
    },
    /** The five scores of every member of these circles who has answered,
     *  as { circleId: [{ userId, e, a, c, n, o }] }. One query for a whole
     *  list of circles, not one per circle. */
    bigFiveInCircles(circleIds) {
      const out = {};
      const ids = (circleIds || []).filter((x) => Number.isInteger(x));
      if (!ids.length) return out;
      q(`SELECT cm.circle_id, b.user_id, b.e, b.a, b.c, b.n, b.o
           FROM circle_members cm JOIN big_five b ON b.user_id = cm.user_id
          WHERE b.for_circles = 1 AND cm.circle_id IN (${ids.map(() => '?').join(',')})`).all(...ids)
        .forEach((r) => {
          (out[r.circle_id] = out[r.circle_id] || []).push({
            userId: r.user_id, e: r.e, a: r.a, c: r.c, n: r.n, o: r.o
          });
        });
      return out;
    },
    buddyCheckOf(buddyId, userId) {
      return q('SELECT * FROM buddy_checks WHERE buddy_id = ? AND user_id = ?').get(buddyId, userId) || null;
    },
    saveBuddyCheck(buddyId, userId, off) {
      q('INSERT INTO buddy_checks (buddy_id, user_id, off, created_at) VALUES (?, ?, ?, ?)')
        .run(buddyId, userId, off ? 1 : 0, now());
    },
    /** How many different people have said a pact with this person felt
     *  off, with no moderator having looked yet. Only a concern that came
     *  through the question after a real pact counts: a report that merely
     *  carries the same reason, from anybody, does not. */
    openBuddyConcerns(userId) {
      return q(`SELECT COUNT(DISTINCT r.reporter_id) AS n FROM reports r
                WHERE r.reported_id = ? AND r.reason = 'buddy-concern' AND r.resolved_at IS NULL
                  AND EXISTS (SELECT 1 FROM buddy_checks c JOIN buddies b ON b.id = c.buddy_id
                              WHERE c.user_id = r.reporter_id AND c.off = 1
                                AND (b.a_id = r.reported_id OR b.b_id = r.reported_id))`).get(userId).n;
    },

    // ---- sessions ----
    createSession(token, userId, ttlMs) {
      const t = now();
      q('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
        .run(token, userId, t, t + ttlMs);
    },
    sessionUser(token) {
      if (!token) return null;
      const row = q(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = ? AND s.expires_at > ?`).get(token, now());
      if (!row || row.suspended) return null;
      return row;
    },
    destroySession(token) {
      q('DELETE FROM sessions WHERE token = ?').run(token);
    },

    // ---- rate limiting ----
    note(who, kind) {
      q('INSERT INTO actions (who, kind, at) VALUES (?, ?, ?)').run(who, kind, now());
    },
    countSince(who, kind, sinceMs) {
      return q('SELECT COUNT(*) AS n FROM actions WHERE who = ? AND kind = ? AND at > ?')
        .get(who, kind, now() - sinceMs).n;
    },
    /** The cheapest question that proves the database is still answering.
     *  Uptime checks ask it every few seconds, so it goes through the
     *  statement cache like everything else instead of being prepared again
     *  on each one. */
    ping() {
      return q('SELECT 1 AS ok').get().ok === 1;
    },

    // ---- taking your account with you ----
    //
    // The privacy page has always said what the server holds about someone
    // and then told them to ask whoever runs it to get rid of it. That is an
    // answer on a page, not a thing the app does, and the two below are what
    // make it true: everything held about you, and the end of it.

    /** Everything this server holds about one person, as plain data. */
    exportOf(userId) {
      const u = q('SELECT * FROM users WHERE id = ?').get(userId);
      if (!u) return null;
      const all = (sql, ...args) => q(sql).all(...args);
      return {
        exportedAt: new Date(now()).toISOString(),
        note: 'Everything this server holds about this account. Your answers to '
          + 'the finder, your saved list and what you have clicked are not here: '
          + 'they never leave your browser.',
        account: {
          username: u.username, display: u.display, city: u.city, bio: u.bio,
          email: u.email || null, emailVerified: !!u.email_verified,
          emailsAboutWaiting: !!u.notify,
          discoverable: !!u.discoverable, openToDirect: !!u.open_to_direct,
          lastSelfie: u.selfie_at ? new Date(u.selfie_at).toISOString() : null,
          welcomer: u.welcomer ? new Date(u.welcomer).toISOString() : null,
          welcomeFor: (u.welcome_for || '').split(',').filter(Boolean),
          createdAt: new Date(u.created_at).toISOString(),
          lastSeen: new Date(u.last_seen).toISOString()
        },
        joining: all('SELECT hoping, bring, free, agreed_at, updated_at FROM joining WHERE user_id = ?', userId),
        missedMeetups: all('SELECT meetup_id, starts_at, kind, at FROM no_shows WHERE user_id = ?', userId),
        interests: all('SELECT interest, visible FROM user_interests WHERE user_id = ?', userId),
        connections: all(`SELECT c.id, c.status, c.intro, c.created_at,
                                 c.about, c.from_id = ? AS sentByMe, u.display AS other
                          FROM connections c
                          JOIN users u ON u.id = CASE WHEN c.from_id = ? THEN c.to_id ELSE c.from_id END
                          WHERE c.from_id = ? OR c.to_id = ?`, userId, userId, userId, userId),
        messages: all(`SELECT m.id, m.connection_id, m.body, m.created_at
                       FROM messages m WHERE m.sender_id = ?`, userId),
        circles: all(`SELECT c.id, c.name, c.city, cm.role, cm.joined_at
                      FROM circle_members cm JOIN circles c ON c.id = cm.circle_id
                      WHERE cm.user_id = ?`, userId),
        circleMessages: all(`SELECT id, circle_id, body, kind, created_at
                             FROM circle_messages WHERE sender_id = ?`, userId),
        applications: all(`SELECT circle_id, answer, status, created_at
                           FROM circle_applications WHERE user_id = ?`, userId),
        wants: all('SELECT circle_id, wants FROM circle_members WHERE user_id = ? AND wants != \'\'', userId),
        vouchesGiven: all('SELECT circle_id, to_id, created_at FROM vouches WHERE from_id = ?', userId),
        vouchesReceived: all('SELECT circle_id, from_id, created_at FROM vouches WHERE to_id = ?', userId),
        rsvps: all('SELECT meetup_id, answer, plan, at FROM meetup_rsvps WHERE user_id = ?', userId),
        attendance: all('SELECT occurrence_id, attended, at FROM attendance WHERE user_id = ?', userId),
        buddies: all(`SELECT b.id, b.via, b.status, b.created_at, b.paired_at, b.ended_at,
                             b.a_id = ? AS startedByMe,
                             -- A local you asked is not named until they say yes,
                             -- here any more than on the card.
                             CASE WHEN b.via = 'local' AND b.a_id = ? AND b.paired_at IS NULL
                                  THEN NULL ELSE u.display END AS other
                      FROM buddies b
                      LEFT JOIN users u ON u.id = CASE WHEN b.a_id = ? THEN b.b_id ELSE b.a_id END
                      WHERE b.a_id = ? OR b.b_id = ?`, userId, userId, userId, userId, userId),
        buddyPromises: all(`SELECT buddy_id, org_id, org_name, city_name, due, plan, goal, outcome, note, checked_at
                            FROM buddy_sides WHERE user_id = ?`, userId),
        // The images themselves are encrypted here; the API's own routes
        // show them to you. What is listed is what is held.
        linkedin: all(`SELECT name, linked_at, photo IS NOT NULL AS hasPhoto
                       FROM linkedin_links WHERE user_id = ?`, userId),
        selfie: all('SELECT pose, taken_at, used FROM selfies WHERE user_id = ?', userId),
        bigFive: all('SELECT answers, e, a, c, n, o, taken_at FROM big_five WHERE user_id = ?', userId),
        buddyChecks: all('SELECT buddy_id, off, created_at FROM buddy_checks WHERE user_id = ?', userId),
        blocks: all('SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ?', userId),
        reportsMade: all('SELECT reported_id, reason, detail, created_at FROM reports WHERE reporter_id = ?', userId)
      };
    },

    /**
     * Delete an account and everything attached to it.
     *
     * Nearly all of it is cascades that were already declared — and
     * circle_messages.sender_id is ON DELETE SET NULL, which is the right
     * answer and not an accident: a circle's conversation belongs to the
     * circle, so what you said stays where other people replied to it, with
     * your name gone from it.
     *
     * circles.host_id is the exception, and it cascades. Deleting the host
     * would take the whole circle with it — the other members, everything
     * they ever said, the meetups they turned up to — which is not something
     * one person leaving should be able to do to seven others. So a circle
     * with anyone else in it is handed to its longest-standing member, and
     * only a circle that is just you is removed with you.
     *
     * @returns {{handedOver: number, circlesRemoved: number}}
     */
    deleteUser(userId, { held = false } = {}) {
      return tx(() => {
        let handedOver = 0, circlesRemoved = 0;
        // Their LinkedIn stays spoken for a while, and their buddies' selfies
        // are tidied once the pacts they were shown in have gone with them.
        const li = S.linkedinOf(userId);
        if (li) S.releaseLinkedin(li.sub_hash, userId, held);
        const partners = q('SELECT a_id, b_id FROM buddies WHERE a_id = ? OR b_id = ?').all(userId, userId)
          .map((b) => (b.a_id === userId ? b.b_id : b.a_id)).filter(Boolean);
        q('SELECT id FROM circles WHERE host_id = ?').all(userId).forEach((c) => {
          const heir = q(`SELECT user_id FROM circle_members
                          WHERE circle_id = ? AND user_id != ?
                          ORDER BY joined_at ASC LIMIT 1`).get(c.id, userId);
          if (!heir) { circlesRemoved++; return; }      // cascades with the user
          q('UPDATE circles SET host_id = ? WHERE id = ?').run(heir.user_id, c.id);
          q(`UPDATE circle_members SET role = 'host' WHERE circle_id = ? AND user_id = ?`)
            .run(c.id, heir.user_id);
          S.addCircleMessage(c.id, null,
            'The host left. This circle is now hosted by whoever has been here longest.', 'system');
          handedOver++;
        });
        q('DELETE FROM users WHERE id = ?').run(userId);
        S.tidySelfies(partners);
        return { handedOver, circlesRemoved };
      });
    },

    prune() {
      const t = now();
      q('DELETE FROM actions WHERE at < ?').run(t - 7 * 86400000);
      q('DELETE FROM sessions WHERE expires_at < ?').run(t);
      q('DELETE FROM password_resets WHERE expires_at < ?').run(t);
      // Verification rows were never cleared. One is written per address
      // confirmed, it is single-use and short-lived, and it holds the email
      // — so a table of addresses grew for the life of the install, every
      // row of it long dead. The address is already on the user; this copy
      // exists to carry a token that has been spent or has expired.
      // Two statements rather than one OR: an OR across two columns cannot
      // use either index, and this is the shape that lets both be used.
      q('DELETE FROM verifications WHERE used_at IS NOT NULL').run();
      q('DELETE FROM verifications WHERE expires_at < ?').run(t);
      // A pact that ended, lapsed or was turned down stays visible for a
      // fortnight so its card can say what happened. A year on, nobody needs
      // a record of who once meant to go to a farm with whom.
      q(`DELETE FROM buddies WHERE status IN ('ended', 'declined', 'lapsed')
           AND COALESCE(ended_at, expires_at, created_at) < ?`).run(t - 365 * 86400000);
      S.lapseIntros();
      q('DELETE FROM no_shows WHERE at < ?').run(t - 90 * 86400000);
      q('DELETE FROM oauth_states WHERE expires_at < ?').run(t);
      q('DELETE FROM selfie_poses WHERE issued_at < ?').run(t - 86400000);
      q('DELETE FROM linkedin_released WHERE held = 0 AND released_at < ?').run(t - 30 * 86400000);
      q('DELETE FROM linkedin_released WHERE released_at < ?').run(t - 365 * 86400000);
      // Pacts lapse on read, so a selfie can outlive its last pact without
      // anything ending it by hand. This is what catches those.
      S.tidySelfies(q('SELECT user_id FROM selfies').all().map((r) => r.user_id));
    }
  };
  return S;
}

module.exports = { open, createStore, SCHEMA };
