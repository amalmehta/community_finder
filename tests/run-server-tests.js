/* community_finder — server tests. Plain Node, no dependencies.
 * Run: node tests/run-server-tests.js
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createApp } = require(path.join(__dirname, '..', 'server', 'app.js'));

let pass = 0, fail = 0, failures = [];
const ok = (c, name) => { if (c) pass++; else { fail++; failures.push(name); } };
const eq = (a, b, name) => ok(a === b, `${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const group = (n, fn) => { console.log('\n— ' + n); return fn(); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fyc-test-'));
// A mailer that captures instead of sending, so verification links can be used.
const sentMail = [];
const captureMailer = {
  transport: 'capture',
  async sendVerification({ to, link }) { sentMail.push({ to, link }); return { ok: true }; }
};

// LinkedIn, played by a stub: its token endpoint, its userinfo endpoint and
// its image host. A code of 'li-<name>' signs in as <name>; anything else is
// refused the way LinkedIn refuses a code it did not issue.
const LI_URLS = {
  authorizeUrl: 'https://www.linkedin.com/oauth/v2/authorization',
  tokenUrl: 'https://www.linkedin.com/oauth/v2/accessToken',
  userinfoUrl: 'https://api.linkedin.com/v2/userinfo'
};
const liCalls = [];
/** A JPEG as far as the server can tell: the right first and last bytes. */
function jpeg(size, fill) {
  const b = Buffer.alloc(size, fill || 0x41);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0;
  b[size - 2] = 0xff; b[size - 1] = 0xd9;
  return b;
}
const LI_PHOTO = jpeg(4096, 0x4c);
const linkedinStub = Object.assign({
  clientId: 'test-client', clientSecret: 'test-secret',
  redirectUri: 'http://127.0.0.1/api/vetting/linkedin/callback',
  async fetch(url, init) {
    liCalls.push(String(url));
    const json = (o, status) => new Response(JSON.stringify(o), {
      status: status || 200, headers: { 'content-type': 'application/json' } });
    if (url === LI_URLS.tokenUrl) {
      const f = new URLSearchParams(init.body);
      if (f.get('client_secret') !== 'test-secret' || !/^li-/.test(f.get('code') || '')) {
        return json({ error: 'invalid_grant' }, 400);
      }
      if (f.get('code') === 'li-broken') return json({ error: 'server_error' }, 500);
      return json({ access_token: 'tok-' + f.get('code').slice(3), expires_in: 3600 });
    }
    if (url === LI_URLS.userinfoUrl) {
      const name = String(init.headers.Authorization || '').replace(/^Bearer tok-/, '');
      return json({
        sub: 'sub-' + name.replace(/-elsewhere$/, ''),
        name: name.charAt(0).toUpperCase() + name.slice(1) + ' Example',
        picture: /-elsewhere$/.test(name) ? 'https://evil.example/face.jpg'
          : 'https://media.licdn.com/dms/image/' + name + '.jpg'
      });
    }
    if (/^https:\/\/media\.licdn\.com\//.test(url)) {
      return new Response(LI_PHOTO, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    return new Response('no', { status: 404 });
  }
}, LI_URLS);

// Signup-per-IP is the one limit that gets in the test's way (every request
// here comes from one address); the limits under test keep their real values.
const { server, store } = createApp({
  linkedin: linkedinStub,
  file: path.join(tmp, 'test.db'),
  limits: { signupsPerIpPerHour: 200 },
  mailer: captureMailer,
  // A circle's whole life happens in milliseconds here, so the "separate days
  // of conversation" rung is the one thing relaxed. The other three are real.
  ready: { minDays: 1 },
  // Likewise the grace period before anyone is told that somebody answered a
  // question and got nothing back: four hours of real time, none here.
  disclosure: { respondAfterHours: 0 }
});

// fetch() pools its sockets and keeps them alive between requests. Closing
// the server at the end of the run then resets whichever ones are still idle,
// and because no request is pending it arrives as an unhandled
// `read ECONNRESET` with a bare TCP stack and no test attached — about one
// run in five once this file had enough clients in it. Asking for the
// connection to close after each response leaves nothing pooled to reset. A
// suite talking to a server on loopback does not need keep-alive.
//
// Wrapped once here rather than in the client, because half the requests in
// this file are bare fetch() calls and a socket left open by any of them is
// enough to bring the flake back.
const rawFetch = globalThis.fetch;
globalThis.fetch = function (input, init) {
  const o = Object.assign({}, init);
  const h = new Headers(o.headers || {});
  h.set('Connection', 'close');
  o.headers = h;
  return rawFetch(input, o);
};

/** Minimal cookie-aware client. Keeps every cookie by name, the way a
 *  browser does: the LinkedIn sign-in sets one of its own beside the session. */
function client() {
  const jar = new Map();
  const header = () => Array.from(jar).map(([k, v]) => k + '=' + v).join('; ');
  const take = (res) => {
    (res.headers.getSetCookie ? res.headers.getSetCookie() : []).forEach((c) => {
      const first = c.split(';')[0];
      const i = first.indexOf('=');
      const k = first.slice(0, i), v = first.slice(i + 1);
      if (/Max-Age=0\b/i.test(c) || v === '') jar.delete(k); else jar.set(k, v);
    });
  };
  async function call(method, url, body) {
    // fetch refuses a body on GET or HEAD outright, so a stray `{}` or `null`
    // there would throw instead of making the request.
    if (method === 'GET' || method === 'HEAD') body = undefined;
    const res = await fetch(base + url, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, jar.size ? { Cookie: header() } : {}),
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    take(res);
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data };
  }
  /** A GET that does not follow a redirect: for the sign-in round trip. */
  call.go = async function (url) {
    const res = await fetch(base + url, { redirect: 'manual', headers: jar.size ? { Cookie: header() } : {} });
    take(res);
    await res.arrayBuffer();
    return { status: res.status, location: res.headers.get('location') || '' };
  };
  /** The raw response, for images. */
  call.raw = async function (url) {
    const res = await fetch(base + url, { headers: jar.size ? { Cookie: header() } : {} });
    take(res);
    const bytes = Buffer.from(await res.arrayBuffer());
    return { status: res.status, type: res.headers.get('content-type') || '', bytes };
  };
  call.jar = jar;
  return call;
}

let base;

/* A fetch whose body is always read, for checks that only look at the status
   or the headers. Node 22's fetch (undici) can crash the whole process with
   assert(!this.paused) when a keep-alive socket closes under a body nobody
   consumed. It took CI down intermittently while passing every time on Node
   24, and a bigger stylesheet made it likelier. */
async function got(p) {
  const res = await fetch(base + p);
  await res.arrayBuffer();
  return res;
}

/** Add an address and click the link, the way a person would. */
async function verifyEmail(call, email) {
  const r = await call('POST', '/api/email', { email });
  if (r.status !== 202) return r;
  const link = sentMail[sentMail.length - 1].link;
  const token = new URL(link).searchParams.get('token');
  return call('GET', '/api/verify?token=' + token);
}

/** LinkedIn's round trip, the way a browser makes it: start, LinkedIn sends
 *  you back with a code and the state, the callback links the account. */
async function linkLinkedIn(call, name) {
  const s = await call.go('/api/vetting/linkedin/start');
  const state = new URL(s.location, 'http://x').searchParams.get('state');
  const r = await call.go('/api/vetting/linkedin/callback?code=li-' + name + '&state=' + state);
  return r.location;
}
async function takeSelfie(call) {
  const p = await call('POST', '/api/vetting/pose');
  return call('POST', '/api/vetting/selfie', {
    pose: p.data.pose.id, image: 'data:image/jpeg;base64,' + jpeg(3000).toString('base64')
  });
}
/** Everything a buddy asks of someone: LinkedIn, a selfie, the Big Five. */
async function vet(call, name, answers) {
  await linkLinkedIn(call, name);
  await takeSelfie(call);
  await call('POST', '/api/vetting/bigfive', { answers: answers || new Array(20).fill(3) });
}

(async function main() {
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;

  const ava = client(), ben = client(), mal = client();

  await group('signup and sign in', async () => {
    let r = await ava('POST', '/api/signup', { username: 'AVA', password: 'hunter2hunter', display: 'Ava', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }, { id: 'support', visible: false }] });
    eq(r.status, 201, 'signup succeeds');
    eq(r.data.user.username, 'ava', 'username is normalised to lowercase');
    eq(r.data.user.display, 'Ava', 'display name keeps its capitals');

    r = await ava('GET', '/api/me');
    eq(r.data.user.username, 'ava', 'session cookie keeps you signed in');

    const anon = client();
    eq((await anon('GET', '/api/me')).data.user, null, 'a stranger is nobody');
    eq((await anon('GET', '/api/people')).status, 401, 'discovery requires a session');
    eq((await anon('POST', '/api/requests', { toUserId: 1, intro: 'hello there friend' })).status, 401,
       'sending a request requires a session');

    eq((await client()('POST', '/api/signup', { username: 'ava', password: 'anotherpassword', ageOk: true })).status, 409,
       'usernames are unique');
    eq((await client()('POST', '/api/signup', { username: 'x', password: 'longenoughpw', ageOk: true })).status, 400,
       'usernames must be at least 3 characters');
    eq((await client()('POST', '/api/signup', { username: 'shorty', password: 'short', ageOk: true })).status, 400,
       'passwords must be at least 8 characters');
    eq((await client()('POST', '/api/signup', { username: 'nokid', password: 'longenoughpw' })).status, 400,
       'signup requires the 18+ confirmation');

    eq((await client()('POST', '/api/login', { username: 'ava', password: 'wrongpassword' })).status, 401,
       'a wrong password is rejected');
    const fresh = client();
    eq((await fresh('POST', '/api/login', { username: 'ava', password: 'hunter2hunter' })).status, 200,
       'the right password signs you in');
  });

  await group('profiles and visibility', async () => {
    await ben('POST', '/api/signup', { username: 'ben', password: 'hunter2hunter', display: 'Ben', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }, { id: 'support' }, { id: 'games' }] });

    const r = await ava('GET', '/api/people');
    eq(r.status, 200, 'discovery works once signed in');
    eq(r.data.people.length, 1, 'finds the other person');
    eq(r.data.people[0].display, 'Ben', 'and it is Ben');
    eq(r.data.people[0].shared, 1, 'only the visible shared interest counts');
    ok(r.data.people[0].interests.indexOf('support') === -1 ||
       r.data.people[0].interests.indexOf('outdoors') !== -1,
       'discovery is driven by the viewer\'s visible interests');

    // Ava hid 'support', so it must not be the reason they were matched.
    const sup = await ava('GET', '/api/people?interest=support');
    eq(sup.data.people.length, 0, 'a hidden interest cannot be used to find people');

    // Turning discoverability off removes you from other people's results.
    await ben('PATCH', '/api/me', { city: 'Boston', discoverable: false });
    eq((await ava('GET', '/api/people')).data.people.length, 0, 'opting out of discovery hides you');
    await ben('PATCH', '/api/me', { city: 'Boston', discoverable: true });
    eq((await ava('GET', '/api/people')).data.people.length, 1, 'and opting back in restores you');

    const bad = await ava('PATCH', '/api/me', { city: 'Boston', interests: [{ id: 'not_a_real_interest' }] });
    eq(bad.data.user.interests.length, 0, 'unknown interest ids are discarded');
    await ava('PATCH', '/api/me', { city: 'Boston', interests: [{ id: 'outdoors' }, { id: 'support', visible: false }] });
  });

  await group('email verification', async () => {
    eq((await ava('POST', '/api/requests', { toUserId: 2, intro: 'hello there, nice to meet you' })).status, 403,
       'contacting people is blocked until an email is verified');

    eq((await ava('POST', '/api/email', { email: 'not-an-email' })).status, 400, 'a malformed address is refused');

    const r = await ava('POST', '/api/email', { email: 'ava@example.com' });
    eq(r.status, 202, 'a verification email is accepted for sending');
    eq(sentMail[sentMail.length - 1].to, 'ava@example.com', 'and addressed correctly');

    let me = (await ava('GET', '/api/me')).data.user;
    eq(me.emailVerified, false, 'the address is not verified just by being added');

    const link = sentMail[sentMail.length - 1].link;
    const token = new URL(link).searchParams.get('token');
    eq((await ava('GET', '/api/verify?token=' + token)).status, 200, 'the link verifies the address');
    me = (await ava('GET', '/api/me')).data.user;
    eq(me.emailVerified, true, 'and the account is now verified');

    eq((await ava('GET', '/api/verify?token=' + token)).status, 400, 'a verification link cannot be reused');
    eq((await ava('GET', '/api/verify?token=deadbeef')).status, 400, 'an unknown token is refused');

    await verifyEmail(ben, 'ben@example.com');
    eq((await client()('POST', '/api/email', { email: 'x@example.com' })).status, 401,
       'adding an email requires a session');

    const dupe = await ben('POST', '/api/email', { email: 'ava@example.com' });
    eq(dupe.status, 409, 'an address already in use is refused');
    await verifyEmail(ben, 'ben@example.com');
  });

  await group('request, accept, message', async () => {
    const benId = (await ava('GET', '/api/people')).data.people[0].id;

    eq((await ava('POST', '/api/requests', { toUserId: benId, intro: 'hi' })).status, 400,
       'a one-word introduction is refused');

    const r = await ava('POST', '/api/requests', { toUserId: benId, intro: 'Hello! I saw we both like hiking — fancy a walk sometime?' });
    eq(r.status, 201, 'an introduction can be sent');
    eq((await ava('POST', '/api/requests', { toUserId: benId, intro: 'Hello again, another message here' })).status, 409,
       'you cannot send a second request to the same person');

    // Nothing is a conversation until it is accepted.
    eq((await ava('GET', '/api/threads')).data.threads.length, 0, 'no thread exists before acceptance');
    eq((await ben('GET', '/api/threads')).data.threads.length, 0, 'not for the recipient either');

    const inbox = await ben('GET', '/api/requests');
    eq(inbox.data.incoming.length, 1, 'the request shows up in the inbox');
    eq(inbox.data.incoming[0].other_name, 'Ava', 'with the sender\'s name');

    const id = inbox.data.incoming[0].id;
    eq((await ava('POST', `/api/requests/${id}/accept`)).status, 404,
       'the sender cannot accept their own request');

    eq((await ben('POST', `/api/requests/${id}/accept`)).status, 200, 'the recipient can accept');
    eq((await ben('POST', `/api/requests/${id}/accept`)).status, 404, 'and cannot accept twice');

    const threads = await ava('GET', '/api/threads');
    eq(threads.data.threads.length, 1, 'acceptance creates the thread');
    const tid = threads.data.threads[0].id;

    eq((await ava('POST', `/api/threads/${tid}/messages`, { body: 'Hello!' })).status, 201, 'a message can be sent');
    eq((await ben('GET', `/api/threads/${tid}/messages`)).data.messages.length, 1, 'and the other side sees it');
    eq((await ava('POST', `/api/threads/${tid}/messages`, { body: '   ' })).status, 400, 'empty messages are refused');
    // Capped at the same length as a circle message, and for the same
    // reason: this was the other body the server stored without a limit.
    eq((await ava('POST', `/api/threads/${tid}/messages`, { body: 'x'.repeat(2001) })).status, 400,
       'and so is one past the length cap');
    eq((await ava('POST', `/api/threads/${tid}/messages`, { body: 'x'.repeat(2000) })).status, 201,
       'while one exactly at it is sent');

    // A third party must not be able to read or write the conversation.
    await mal('POST', '/api/signup', { username: 'mal', password: 'hunter2hunter', display: 'Mal', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }] });
    await verifyEmail(mal, 'mal@example.com');
    eq((await mal('GET', `/api/threads/${tid}/messages`)).status, 404, 'an outsider cannot read the thread');
    eq((await mal('POST', `/api/threads/${tid}/messages`, { body: 'butting in' })).status, 404,
       'an outsider cannot post to the thread');
  });

  await group('blocking and reporting', async () => {
    const people = (await ava('GET', '/api/people')).data.people;
    const malId = people.filter((p) => p.display === 'Mal')[0].id;

    await ava('POST', '/api/blocks', { userId: malId });
    const after = (await ava('GET', '/api/people')).data.people.map((p) => p.display);
    eq(after.indexOf('Mal'), -1, 'a blocked person disappears from your results');
    const malSees = (await mal('GET', '/api/people')).data.people.map((p) => p.display);
    eq(malSees.indexOf('Ava'), -1, 'and you disappear from theirs');
    eq((await mal('POST', '/api/requests', { toUserId: 1, intro: 'let me in please now' })).status, 403,
       'a blocked person cannot send you an introduction');

    eq((await ava('GET', '/api/blocks')).data.blocked.length, 1, 'your block list is visible to you');
    await ava('DELETE', `/api/blocks/${malId}`);
    eq((await ava('GET', '/api/blocks')).data.blocked.length, 0, 'and you can undo a block');

    const rep = await ava('POST', '/api/reports', { userId: malId, reason: 'harassment', detail: 'test' });
    eq(rep.status, 201, 'a report can be filed');
    eq(rep.data.blocked, true, 'reporting also blocks, so you stop hearing from them');
  });

  await group('rate limits', async () => {
    // Enough people to exercise the cap rather than just run out of targets.
    for (const name of ['filler1', 'filler2', 'filler3']) {
      await client()('POST', '/api/signup', { username: name, password: 'hunter2hunter', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }] });
    }
    const spammer = client();
    await spammer('POST', '/api/signup', { username: 'spammer', password: 'hunter2hunter', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }] });
    await verifyEmail(spammer, 'spammer@example.com');
    const targets = (await spammer('GET', '/api/people')).data.people;
    ok(targets.length >= 5, 'there are enough people to attempt a spam run (' + targets.length + ')');

    let sent = 0, blocked = 0;
    for (const t of targets.slice(0, 5)) {
      const r = await spammer('POST', '/api/requests', { toUserId: t.id, intro: 'Hello there, nice to meet you.' });
      if (r.status === 201) sent++;
      if (r.status === 429) blocked++;
    }
    eq(sent, 3, 'a brand new account gets exactly three introductions');
    ok(blocked > 0, 'further attempts are refused');
  });

  await group('alignment, direct messages and the graph', async () => {
    // Two people who align strongly: same city, four shared interests, both verified.
    const dana = client(), eli = client();
    const shared = [{ id: 'books' }, { id: 'games' }, { id: 'stillness' }, { id: 'music' }];
    await dana('POST', '/api/signup', { username: 'dana', password: 'hunter2hunter', display: 'Dana', city: 'Portland', ageOk: true, interests: shared });
    await eli('POST', '/api/signup', { username: 'eli', password: 'hunter2hunter', display: 'Eli', city: 'Portland', ageOk: true, interests: shared });
    await verifyEmail(dana, 'dana@example.com');
    await verifyEmail(eli, 'eli@example.com');

    const seen = (await dana('GET', '/api/people')).data.people.filter((p) => p.display === 'Eli')[0];
    eq(seen.shared, 4, 'four shared interests are counted');
    eq(seen.canDirect, true, 'strong alignment unlocks a direct message');

    const sent = await dana('POST', '/api/direct', { toUserId: seen.id, body: 'Hello! Four things in common — fancy a board game night?' });
    eq(sent.status, 201, 'the direct message is delivered');
    const threads = (await eli('GET', '/api/threads')).data.threads;
    eq(threads.length, 1, 'and it appears as a conversation for the recipient');
    eq((await eli('GET', `/api/threads/${threads[0].id}/messages`)).data.messages.length, 1,
       'with the message already in it');
    eq((await eli('GET', '/api/requests')).data.incoming.length, 0,
       'no pending request is created — that is the point');

    // Every leg of the rule has to hold.
    const far = client();
    await far('POST', '/api/signup', { username: 'far', password: 'hunter2hunter', display: 'Far', city: 'Seattle', ageOk: true, interests: shared });
    await verifyEmail(far, 'faraway@example.com');
    const farSees = (await far('GET', '/api/people')).data.people.filter((p) => p.display === 'Dana')[0];
    eq(farSees.canDirect, false, 'a different city blocks direct messaging');
    eq((await far('POST', '/api/direct', { toUserId: farSees.id, body: 'Hello from another city entirely' })).status, 403,
       'and the server refuses it, not just the UI');

    const thin = client();
    await thin('POST', '/api/signup', { username: 'thin', password: 'hunter2hunter', display: 'Thin', city: 'Portland', ageOk: true, interests: [{ id: 'books' }, { id: 'games' }] });
    await verifyEmail(thin, 'thin@example.com');
    const thinSees = (await thin('GET', '/api/people')).data.people.filter((p) => p.display === 'Dana')[0];
    eq(thinSees.canDirect, false, 'two shared interests is not enough');
    eq((await thin('POST', '/api/direct', { toUserId: thinSees.id, body: 'Only two things in common here' })).status, 403,
       'the server enforces the minimum');

    const unverified = client();
    await unverified('POST', '/api/signup', { username: 'unver', password: 'hunter2hunter', display: 'Unver', city: 'Portland', ageOk: true, interests: shared });
    const unvSees = (await unverified('GET', '/api/people')).data.people.filter((p) => p.display === 'Dana')[0];
    eq(unvSees.canDirect, false, 'an unverified sender cannot message directly');
    eq((await unverified('POST', '/api/direct', { toUserId: unvSees.id, body: 'Let me straight into your inbox' })).status, 403,
       'and the server refuses that too');

    // The recipient can switch it off for themselves.
    await eli('PATCH', '/api/me', { city: 'Portland', openToDirect: false });
    const after = (await dana('GET', '/api/people')).data.people.filter((p) => p.display === 'Eli')[0];
    eq(after.canDirect, false, 'opting out of direct messages is respected');
    await eli('PATCH', '/api/me', { city: 'Portland', openToDirect: true });

    // Blocking still wins over alignment.
    await eli('POST', '/api/blocks', { userId: (await eli('GET', '/api/people')).data.people.filter((p) => p.display === 'Dana')[0].id });
    eq((await dana('POST', '/api/direct', { toUserId: seen.id, body: 'Trying again after being blocked' })).status, 403,
       'a block beats alignment');

    // The graph.
    const g = (await thin('GET', '/api/graph')).data;
    ok(g.nodes.some((n) => n.kind === 'me'), 'the graph has you in it');
    ok(g.nodes.some((n) => n.kind === 'interest'), 'and interest nodes');
    ok(g.nodes.some((n) => n.kind === 'person'), 'and people');
    ok(g.links.length > 0, 'with links between them');
    eq(g.rule.minShared, 3, 'the graph states the rule it is applying');

    // It must not leak anything discovery would not show.
    const interestIds = g.nodes.filter((n) => n.kind === 'interest').map((n) => n.id.slice(2));
    const mine = (await thin('GET', '/api/me')).data.user.interests.filter((i) => i.visible).map((i) => i.id);
    ok(interestIds.every((i) => mine.indexOf(i) !== -1),
       'every interest node is one of your own visible interests');
    const personIds = g.nodes.filter((n) => n.kind === 'person').map((n) => n.userId);
    const discoverable = (await thin('GET', '/api/people')).data.people.map((p) => p.id);
    ok(personIds.every((id) => discoverable.indexOf(id) !== -1),
       'the graph shows only people discovery already shows');
    eq((await client()('GET', '/api/graph')).status, 401, 'the graph requires a session');
  });

  await group('circles: vetting and the chat-first gate', async () => {
    const BIO = 'Moved here in the spring and would rather know a few people properly than meet forty once.';
    const INT = [{ id: 'books' }, { id: 'games' }, { id: 'food' }];
    const people = {};
    const CREW = { fay: 'fayc', gus: 'gusc', hal: 'halc', ivy: 'ivyc', jo: 'joec' };
    for (const [short, username] of Object.entries(CREW)) {
      const c = client();
      await c('POST', '/api/signup', {
        username, password: 'hunter2hunter', display: short[0].toUpperCase() + short.slice(1),
        city: 'Denver', bio: BIO, ageOk: true, interests: INT
      });
      await verifyEmail(c, username + '@example.com');
      people[short] = c;
    }
    const { fay, gus, hal, ivy, jo } = people;

    // ---- trust tiers ----
    let r = await fay('GET', '/api/circles');
    eq(r.data.trust.tier, 2, 'a verified, filled-in profile reaches the "Introduced" tier');
    ok(r.data.trust.missing.some((m) => /vouched/i.test(m)), 'and is told that vouches are what is left');

    const blank = client();
    await blank('POST', '/api/signup', { username: 'blankslate', password: 'hunter2hunter', city: 'Denver', ageOk: true });
    eq((await blank('GET', '/api/circles')).data.trust.tier, 0, 'a bare account is tier 0');
    eq((await blank('POST', '/api/circles', { name: 'Anything', city: 'Denver', blurb: BIO, question: 'Why are you here, in a sentence?', interests: ['books'] })).status,
       403, 'tier 0 cannot start a circle');

    // ---- starting one, and the vetting question being mandatory ----
    eq((await fay('POST', '/api/circles', { name: 'Books and dice', city: 'Denver', blurb: 'Too short', question: 'Why are you here, in a sentence?', interests: ['books'] })).status,
       400, 'a circle needs a real description');
    eq((await fay('POST', '/api/circles', { name: 'Books and dice', city: 'Denver', blurb: BIO, question: 'hi', interests: ['books'] })).status,
       400, 'and a real joining question — that is the vetting');

    r = await fay('POST', '/api/circles', {
      name: 'Books and dice', city: 'Denver', blurb: BIO,
      question: 'What are you reading or playing at the moment, and what are you after here?',
      interests: ['books', 'games'], cap: 4
    });
    eq(r.status, 201, 'a filled-in host can start a circle');
    const cid = r.data.circle.id;
    eq(r.data.circle.myRole, 'host', 'the founder is the host');
    eq(r.data.circle.cap, 4, 'the cap is kept small');

    // ---- the shopfront: a non-member sees the circle, never the conversation ----
    r = await gus('GET', '/api/circles/' + cid);
    eq(r.data.members, null, 'a non-member cannot see who is in a circle');
    eq((await gus('GET', '/api/circles/' + cid + '/messages')).status, 403,
       'nor read a word of the conversation');

    // ---- applying is a written answer, not a click ----
    eq((await gus('POST', '/api/circles/' + cid + '/apply', { answer: 'sounds fun' })).status, 400,
       'a one-liner is not an application');
    eq((await gus('POST', '/api/circles/' + cid + '/apply', { answer: 'Reading Piranesi, playing too much Wingspan, and I would like three or four people I can text about either.' })).status,
       201, 'a real answer applies');
    eq((await gus('POST', '/api/circles/' + cid + '/apply', { answer: 'Reading Piranesi, playing too much Wingspan, and I would like three or four people I can text about either.' })).status,
       409, 'and cannot be sent twice');

    // ---- circles are local ----
    const far = client();
    await far('POST', '/api/signup', { username: 'faraway', password: 'hunter2hunter', display: 'Faraway', city: 'Miami', bio: BIO, ageOk: true, interests: INT });
    await verifyEmail(far, 'far@example.com');
    const seenFar = (await far('GET', '/api/circles')).data.circles.filter((c) => c.id === cid)[0];
    eq(seenFar.apply.ok, false, 'someone in another city cannot apply');
    ok(/Denver/.test(seenFar.apply.why), 'and is told which city it is in');

    // ---- the host decides, and the answer is what they read ----
    r = await fay('GET', '/api/circles/' + cid);
    eq(r.data.applications.length, 1, 'the host sees the application');
    ok(/Piranesi/.test(r.data.applications[0].answer), 'with the answer attached');
    const gusApp = r.data.applications[0].id;
    eq((await gus('POST', `/api/circles/${cid}/applications/${gusApp}/approve`)).status, 403,
       'an applicant cannot approve themselves');
    eq((await fay('POST', `/api/circles/${cid}/applications/${gusApp}/approve`)).status, 201,
       'the host can let them in');
    eq((await gus('GET', '/api/circles/' + cid + '/messages')).status, 200,
       'and then the conversation opens up');

    // Every other stored field is cut to a length — a display name to 30, a
    // city to 60 — and the two message bodies were the exception, taking
    // whatever fitted inside the 64KB body limit. Not a way in to anything,
    // but a 60,000-character message is one nobody in the circle can scroll
    // past, kept forever, and the composer gave no sign it would be taken.
    const huge = 'x'.repeat(2001);
    eq((await gus('POST', '/api/circles/' + cid + '/messages', { body: huge })).status, 400,
       'a message past the cap is refused');
    eq((await gus('POST', '/api/circles/' + cid + '/messages', { body: 'y'.repeat(2000) })).status, 201,
       'and one exactly at it is not');

    await hal('POST', '/api/circles/' + cid + '/apply', { answer: 'Mostly non-fiction and a long-running D&D game. Looking for people to actually talk to rather than a weekly event.' });
    const halApp = (await fay('GET', '/api/circles/' + cid)).data.applications[0].id;
    await fay('POST', `/api/circles/${cid}/applications/${halApp}/approve`);
    eq(store.memberCount(cid), 3, 'three in the circle');

    // ---- two members carry an application without the host ----
    await ivy('POST', '/api/circles/' + cid + '/apply', { answer: 'I run a tiny book swap at work and want something less work-shaped. Happy to be the one who organises.' });
    const ivyApp = (await gus('GET', '/api/circles/' + cid)).data.applications.filter((a) => a.display === 'Ivy')[0].id;
    eq((await fay('POST', `/api/circles/${cid}/applications/${ivyApp}/second`)).status, 400,
       'the host approves outright rather than seconding');
    r = await gus('POST', `/api/circles/${cid}/applications/${ivyApp}/second`);
    eq(r.status, 200, 'a member can second an application');
    eq(r.data.seconds, 1, 'one second so far');
    eq((await gus('POST', `/api/circles/${cid}/applications/${ivyApp}/second`)).status, 409,
       'and cannot second twice');
    eq((await hal('POST', `/api/circles/${cid}/applications/${ivyApp}/second`)).status, 201,
       'two seconds let someone in without the host');
    eq(store.memberCount(cid), 4, 'four in the circle');

    // ---- the cap holds, and overflow waits ----
    r = await jo('POST', '/api/circles/' + cid + '/apply', { answer: 'Would happily be the fifth. I am around most evenings and I bring the snacks nobody asked for.' });
    eq(r.data.status, 'waitlisted', 'past the cap, an application joins the waiting list');

    // ---- meetups are locked until the circle has actually talked ----
    r = await fay('POST', '/api/circles/' + cid + '/meetups', { title: 'Coffee on Sunday', place: 'Union Station' });
    eq(r.status, 409, 'nobody can propose a meetup before the circle has talked');
    ok(/Talk first/.test(r.data.error), 'and is told why, in those words');

    // Twenty messages, three different people, which is the gate.
    for (let i = 0; i < 7; i++) {
      await fay('POST', '/api/circles/' + cid + '/messages', { body: 'Fay message ' + i });
      await gus('POST', '/api/circles/' + cid + '/messages', { body: 'Gus message ' + i });
      await hal('POST', '/api/circles/' + cid + '/messages', { body: 'Hal message ' + i });
    }
    r = await fay('GET', '/api/circles/' + cid);
    eq(r.data.circle.readiness.ready, true, 'twenty messages from three people opens the gate');
    eq(r.data.circle.live.speakers, 3, 'and the liveliness line counts the speakers');

    // ---- a proposal is a proposal until enough people say yes ----
    r = await gus('POST', '/api/circles/' + cid + '/meetups', {
      title: 'Sunday morning coffee and a game', place: 'Union Station, main hall',
      startsAt: Date.now() + 5 * 86400000, orgId: 'den-x', orgName: 'Tattered Cover', orgUrl: 'https://www.tatteredcover.com/',
      plan: 'Light rail from Alameda at half nine'
    });
    eq(r.status, 201, 'once ready, any member can propose something');
    const mid = (await fay('GET', '/api/circles/' + cid)).data.meetups[0].id;
    let k = (await fay('GET', '/api/circles/' + cid)).data.meetups[0];
    eq(k.status, 'proposed', 'it starts as a proposal');
    eq(k.yes, 1, 'with the proposer already in');
    eq(k.org.name, 'Tattered Cover', 'anchored to a real local listing');

    eq((await far('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'yes', plan: 'Flying in specially' })).status, 403,
       'a non-member cannot vote on it');
    r = await fay('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'yes', plan: 'Walking down from Curtis Park at nine' });
    eq(r.status, 200, 'a member can say yes');
    eq(r.data.status, 'on', `and at quorum (${k.quorum}) it becomes a plan`);

    // ---- vouching has to mean "we have talked" ----
    eq((await fay('POST', '/api/circles/' + cid + '/vouch', { userId: r.data.id || 0 })).status, 404,
       'you cannot vouch for a stranger');
    const ivyId = (await fay('GET', '/api/circles/' + cid)).data.members.filter((m) => m.display === 'Ivy')[0].id;
    eq((await fay('POST', '/api/circles/' + cid + '/vouch', { userId: ivyId })).status, 400,
       'nor for someone who has not said anything yet');
    const gusId = (await fay('GET', '/api/circles/' + cid)).data.members.filter((m) => m.display === 'Gus')[0].id;
    r = await fay('POST', '/api/circles/' + cid + '/vouch', { userId: gusId });
    eq(r.status, 201, 'you can vouch for someone you have talked to');
    await hal('POST', '/api/circles/' + cid + '/vouch', { userId: gusId });
    eq((await gus('GET', '/api/circles')).data.trust.tier, 3, 'two vouches reach the "Vouched for" tier');

    // ---- icebreakers, and not too many of them ----
    r = await fay('POST', '/api/circles/' + cid + '/prompt');
    eq(r.status, 201, 'a member can post a question for the whole circle');
    ok(globalThis.FYC.PROMPTS.indexOf(r.data.body) !== -1, 'drawn from the shared list, never invented');
    eq((await gus('POST', '/api/circles/' + cid + '/prompt')).status, 429, 'one prompt at a time');

    // ---- unread, and the host's queue ----
    r = await fay('GET', '/api/unread');
    ok(r.data.circles > 0, 'unread counts what other people said');
    eq(r.data.pending, 1, 'and the host sees the application still waiting');

    // ---- the host cannot walk out on people ----
    eq((await fay('POST', '/api/circles/' + cid + '/leave')).status, 409,
       'the host cannot leave a circle with people in it');
    eq((await hal('POST', '/api/circles/' + cid + '/leave')).status, 200, 'a member can leave');
    eq(store.memberCount(cid), 3, 'and is gone');

    // ---- host tools ----
    eq((await gus('DELETE', `/api/circles/${cid}/members/${ivyId}`)).status, 403,
       'only the host removes someone');
    eq((await fay('DELETE', `/api/circles/${cid}/members/${ivyId}`)).status, 200, 'the host can');
    eq((await fay('POST', '/api/circles/' + cid + '/close')).status, 200, 'and can close it to new people');
    const closed = (await jo('GET', '/api/circles')).data.circles.filter((c) => c.id === cid)[0];
    eq(closed, undefined, 'a closed circle leaves discovery');
  });

  await group('circles: the ceiling, the hours and repeating', async () => {
    const BIO = 'Here for a handful of people I actually know rather than a long list of ones I have met once.';
    const INT = [{ id: 'outdoors' }, { id: 'food' }, { id: 'music' }];
    const crew = {};
    for (const [short, username] of Object.entries({ kit: 'kitc', lou: 'louc', max: 'maxc' })) {
      const c = client();
      await c('POST', '/api/signup', {
        username, password: 'hunter2hunter', display: short[0].toUpperCase() + short.slice(1),
        city: 'Austin', bio: BIO, ageOk: true, interests: INT
      });
      await verifyEmail(c, username + '@example.com');
      crew[short] = c;
    }
    const { kit, lou, max } = crew;

    let r = await kit('POST', '/api/circles', {
      name: 'Walks and a coffee', city: 'Austin', blurb: BIO,
      question: 'What does a good Sunday morning look like for you?',
      interests: ['outdoors', 'food'], cap: 6
    });
    const cid = r.data.circle.id;
    eq(r.data.circle.readyAt, null, 'a new circle has no clock running yet');
    eq(r.data.circle.drift.stage, 'none', 'and is not drifting, because it could not meet anyway');

    for (const [who, answer] of [[lou, 'Long walks and then sitting down somewhere with a coffee for an hour. That is the whole ambition.'],
                                 [max, 'I walk most weekends alone and would rather not. Also I know every coffee place in this city.']]) {
      await who('POST', '/api/circles/' + cid + '/apply', { answer });
      const app = (await kit('GET', '/api/circles/' + cid)).data.applications[0];
      await kit('POST', `/api/circles/${cid}/applications/${app.id}/approve`);
    }
    for (let i = 0; i < 7; i++) {
      await kit('POST', '/api/circles/' + cid + '/messages', { body: 'Kit ' + i });
      await lou('POST', '/api/circles/' + cid + '/messages', { body: 'Lou ' + i });
      await max('POST', '/api/circles/' + cid + '/messages', { body: 'Max ' + i });
    }

    // ---- the clock starts the moment the circle could have met ----
    r = await kit('GET', '/api/circles/' + cid);
    ok(r.data.circle.readyAt > 0, 'becoming ready stamps the clock');
    eq(r.data.circle.drift.stage, 'ok', 'and a circle that just became ready is not drifting');
    eq(r.data.circle.hours.mine.hours, 0, 'no hours yet — messages do not count as hours');
    eq(r.data.circle.hours.mine.next.hours, 50, 'the next rung is Hall’s fifty hours');
    eq(r.data.circle.hours.mine.next.label, 'casual friends', 'which is where casual friendship starts');

    const back = (d) => store.db.prepare('UPDATE circles SET ready_at = ? WHERE id = ?')
      .run(Date.now() - d * 86400000, cid);

    // ---- the ceiling: Ramirez & Zhang, late switches go worse ----
    back(15);
    r = await kit('GET', '/api/circles/' + cid);
    eq(r.data.circle.drift.stage, 'nudge', 'a fortnight ready and unmet is a nudge');
    eq(r.data.circle.drift.days, 15, 'and it says how long it has been');
    eq(r.data.circle.drift.metBefore, false, 'this circle has never met');

    back(30);
    r = await kit('GET', '/api/circles/' + cid);
    eq(r.data.circle.drift.stage, 'drifting', 'a month ready and unmet is drifting');

    // The one place the app refuses to help you keep talking.
    r = await kit('POST', '/api/circles/' + cid + '/prompt');
    eq(r.status, 409, 'a drifting circle cannot post another icebreaker');
    ok(/propose something/.test(r.data.error), 'it says what to do instead');

    // ---- a date in the diary stops the clock ----
    eq((await kit('POST', '/api/circles/' + cid + '/meetups',
      { title: 'Sunday walk', place: 'Barton Springs gate' })).status, 400,
      'a plan without a time is refused');

    r = await kit('POST', '/api/circles/' + cid + '/meetups', {
      title: 'Sunday walk and a coffee', place: 'Barton Springs gate',
      startsAt: Date.now() + 3 * 86400000, cadence: 'weekly', hours: 2,
      plan: 'Cycling from home at half eight'
    });
    eq(r.status, 201, 'a dated proposal is accepted');
    eq(r.data.cadence, 'weekly', 'and can repeat');
    const mid = (await kit('GET', '/api/circles/' + cid)).data.meetups[0].id;
    await lou('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'yes', plan: 'Bus down South Lamar at nine' });

    r = await kit('GET', '/api/circles/' + cid);
    eq(r.data.meetups[0].status, 'on', 'quorum confirms it');
    eq(r.data.circle.drift.stage, 'planned', 'and the clock stops while something is in the diary');
    eq((await lou('POST', '/api/circles/' + cid + '/prompt')).status, 201,
       'with a plan booked, prompts are fine again');

    // ---- a recurring meetup rolls itself forward ----
    const was = store.meetupById(mid).starts_at;
    store.db.prepare('UPDATE meetups SET starts_at = ? WHERE id = ?')
      .run(Date.now() - 2 * 86400000, mid);
    r = await kit('GET', '/api/circles/' + cid);
    eq(r.data.occurrences.length, 1, 'once its time passes it is filed in the ledger');
    eq(r.data.meetups.length, 1, 'and the series is still live');
    ok(r.data.meetups[0].startsAt > Date.now(), 'rolled on to its next date');
    eq(r.data.meetups[0].yes, 0, 'with the RSVPs cleared — you say yes to each one');
    eq(r.data.circle.met, 1, 'the circle has met once');
    ok(r.data.circle.drift.metBefore, 'which the clock now measures from');
    ok(was > 0, 'the original date was real');

    // ---- hours are banked by turning up, not by saying you would ----
    eq(r.data.circle.hours.mine.hours, 0, 'an RSVP alone banks nothing');
    eq(r.data.confirm.length, 1, 'everyone is asked whether they were actually there');
    const occ = r.data.confirm[0].id;

    eq((await client()('POST', '/api/occurrences/' + occ + '/attended', { attended: true })).status, 401,
       'a stranger cannot log attendance');
    r = await kit('POST', '/api/occurrences/' + occ + '/attended', { attended: true });
    eq(r.status, 200, 'a member can say they were there');
    eq(r.data.hours.hours, 2, 'which banks the hours');
    eq(r.data.circleHours, 0, 'but one person turning up is not the circle meeting');

    await lou('POST', '/api/occurrences/' + occ + '/attended', { attended: true });
    await max('POST', '/api/occurrences/' + occ + '/attended', { attended: false });
    r = await kit('GET', '/api/circles/' + cid);
    eq(r.data.circle.hours.circle, 2, 'two people confirming makes it the circle’s hours');
    eq(r.data.confirm.length, 0, 'and the question stops being asked');
    eq(r.data.members.filter((m) => m.display === 'Max')[0].hours, 0,
       'someone who missed it banks nothing');
    eq(r.data.circle.hours.mine.next.hours, 50, 'two hours of fifty');

    // ---- a one-off finishes rather than repeating ----
    r = await lou('POST', '/api/circles/' + cid + '/meetups', {
      title: 'One-off gallery thing', place: 'Blanton steps',
      startsAt: Date.now() + 86400000, cadence: '', hours: 1,
      plan: 'Straight there after work'
    });
    const oneOff = r.data.id;
    await kit('POST', '/api/meetups/' + oneOff + '/rsvp', { answer: 'yes', plan: 'Walking over from campus' });
    store.db.prepare('UPDATE meetups SET starts_at = ? WHERE id = ?')
      .run(Date.now() - 86400000, oneOff);
    r = await kit('GET', '/api/circles/' + cid);
    eq(store.meetupById(oneOff).status, 'done', 'a one-off is done once it has happened');
    ok(!r.data.meetups.some((k) => k.id === oneOff), 'and drops out of the live list');
    eq(r.data.occurrences.length, 2, 'while staying in the history');
  });

  await group('circles: bonds, escalating questions and if-then plans', async () => {
    const BIO = 'I have lived in four cities and learned that the second year is the one where you either know people or do not.';
    const INT = [{ id: 'books' }, { id: 'music' }, { id: 'tech' }];
    const crew = {};
    for (const [short, username] of Object.entries({ nia: 'niac', oli: 'olic', pip: 'pipc', qui: 'quic' })) {
      const c = client();
      await c('POST', '/api/signup', {
        username, password: 'hunter2hunter', display: short[0].toUpperCase() + short.slice(1),
        city: 'Seattle', bio: BIO, ageOk: true, interests: INT
      });
      await verifyEmail(c, username + '@example.com');
      crew[short] = c;
    }
    const { nia, oli, pip, qui } = crew;

    // Somebody in another city, to check the doors from outside.
    const outsider = client();
    await outsider('POST', '/api/signup', {
      username: 'outsidr', password: 'hunter2hunter', display: 'Outsidr',
      city: 'Tucson', bio: BIO, ageOk: true, interests: INT
    });
    await verifyEmail(outsider, 'outsidr@example.com');

    let r = await nia('POST', '/api/circles', {
      name: 'Records and reading', city: 'Seattle', blurb: BIO,
      question: 'What is on your turntable or your bedside table at the moment?',
      interests: ['books', 'music'], cap: 6
    });
    const cid = r.data.circle.id;

    for (const [who, answer] of [[oli, 'Mostly secondhand jazz records and a pile of library books I renew instead of reading. Would like people to go rummaging with.'],
                                 [pip, 'I run out of things to say at parties but could talk about a record sleeve for an hour. Looking for the second kind of evening.'],
                                 [qui, 'New to the city in August, know precisely two people, and both of them are colleagues. That is the whole situation.']]) {
      await who('POST', '/api/circles/' + cid + '/apply', { answer });
      const app = (await nia('GET', '/api/circles/' + cid)).data.applications[0];
      await nia('POST', `/api/circles/${cid}/applications/${app.id}/approve`);
    }
    // Three of the four talk. Qui joins and says nothing, which is what makes
    // them the test case for the side-thread gate.
    for (let i = 0; i < 7; i++) {
      await nia('POST', '/api/circles/' + cid + '/messages', { body: 'Nia ' + i });
      await oli('POST', '/api/circles/' + cid + '/messages', { body: 'Oli ' + i });
      await pip('POST', '/api/circles/' + cid + '/messages', { body: 'Pip ' + i });
    }

    // ---- questions that get harder as the circle earns them ----
    // Aron et al. (1997): the escalation is the mechanism. Reis & Shaver: an
    // unanswered question is not disclosure, so it buys nothing.
    const SETS = globalThis.FYC.PROMPT_SETS;
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.circle.disclosure.depth, 1, 'a circle starts on the easy questions');
    eq(r.data.circle.disclosure.label, 'Easy', 'and is told which set that is');
    eq(r.data.circle.disclosure.needed, 2, 'two answered questions open the next one');
    eq(r.data.circle.disclosure.answeredBy, 2, 'answered meaning two or more people replied');

    // Twelve hours between prompts is real, so the clock is wound back rather
    // than switched off.
    const agePrompts = () => store.db.prepare(
      `UPDATE circle_messages SET created_at = created_at - ? WHERE circle_id = ? AND kind = 'prompt'`
    ).run(13 * 3600000, cid);

    async function ask(repliers) {
      const p = await nia('POST', '/api/circles/' + cid + '/prompt');
      agePrompts();
      for (const who of repliers) {
        await who('POST', '/api/circles/' + cid + '/messages', { body: 'My answer to that one, at some length.' });
      }
      return p;
    }

    let p = await ask([oli, pip]);
    eq(p.status, 201, 'anyone can put a question to the circle');
    ok(SETS[0].prompts.indexOf(p.data.body) !== -1, 'drawn from the set the circle is on');
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.circle.disclosure.answered, 1, 'an answered question counts towards the next set');
    eq(r.data.circle.disclosure.depth, 1, 'but one is not two');

    p = await ask([oli]);
    ok(SETS[0].prompts.indexOf(p.data.body) !== -1, 'still the easy set');
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.circle.disclosure.answered, 1, 'a question only one person answered does not count');

    p = await ask([oli, pip]);
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.circle.disclosure.depth, 2, 'two answered questions open the personal set');
    eq(r.data.circle.disclosure.label, 'Personal', 'which is what it is called');

    p = await nia('POST', '/api/circles/' + cid + '/prompt');
    agePrompts();
    ok(SETS[1].prompts.indexOf(p.data.body) !== -1, 'and the next question comes from it');
    eq(p.data.disclosure.depth, 2, 'the answer says which set it came from');
    eq((await outsider('GET', '/api/circles/' + cid)).data.circle.disclosure, null,
       'a stranger is not shown how far in the circle has got');

    // ---- somebody answered and nobody replied ----
    await pip('POST', '/api/circles/' + cid + '/messages', { body: 'Honestly? The thing I am worst at is asking people twice.' });
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.circle.respond.display, 'Pip', 'the rest of the circle is told that somebody is hanging');
    eq((await pip('GET', '/api/circles/' + cid)).data.circle.respond, null,
       'and the person who answered is never told that nobody replied');
    await oli('POST', '/api/circles/' + cid + '/messages', { body: 'Same, and it is the only thing that has ever worked for me.' });
    eq((await nia('GET', '/api/circles/' + cid)).data.circle.respond, null, 'a reply clears it');

    // ---- what any two of you have in common, and a door to one person ----
    // Ren, Kraut & Kiesler (2007): bond-based attachment needs individuals,
    // not just a shared subject.
    r = await nia('GET', '/api/circles/' + cid);
    const row = (name) => r.data.members.filter((p2) => p2.display === name)[0];
    eq(row('Oli').shared.length, 3, 'the member list says what the two of you both picked');
    eq(row('Nia').shared.length, 0, 'and does not do it for you and yourself');
    eq(row('Oli').canMessage, true, 'two people who have both spoken here can talk one to one');
    eq(row('Qui').canMessage, false, 'not with someone who has said nothing yet');
    ok(/said something/.test(row('Qui').whyNot), 'and it says why');

    const oliId = row('Oli').id, quiId = row('Qui').id, niaId = row('Nia').id;
    eq((await nia('POST', '/api/circles/' + cid + '/threads',
      { userId: quiId, body: 'You have not said anything but hello, so this is a cold approach.' })).status, 403,
      'the server enforces that, not just the UI');
    eq((await outsider('POST', '/api/circles/' + cid + '/threads',
      { userId: oliId, body: 'Butting in from another city entirely, hello there.' })).status, 403,
      'and an outsider cannot use the door at all');
    eq((await nia('POST', '/api/circles/' + cid + '/threads', { userId: oliId, body: 'hi' })).status, 400,
       'a one-word opener is refused, same as everywhere else');

    r = await nia('POST', '/api/circles/' + cid + '/threads',
      { userId: oliId, body: 'That record shop you mentioned — which one was it? I am out that way on Saturday.' });
    eq(r.status, 201, 'you can start a thread with someone you have actually talked to here');
    const inbox = (await oli('GET', '/api/threads')).data.threads;
    ok(inbox.some((t) => t.other_name === 'Nia'), 'it lands in Messages like any other conversation');
    eq((await oli('GET', '/api/requests')).data.incoming.length, 0,
       'with nothing to accept — you are already in a circle together');

    // A hidden interest stays hidden, even from people in your own circle.
    await pip('PATCH', '/api/me', {
      city: 'Seattle', bio: BIO,
      interests: [{ id: 'books' }, { id: 'music', visible: false }, { id: 'tech' }]
    });
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.members.filter((p2) => p2.display === 'Pip')[0].shared.length, 2,
       'a hidden interest is not exposed by the overlap line');

    // Blocking closes the door again, as it does everywhere.
    await oli('POST', '/api/blocks', { userId: niaId });
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.members.filter((p2) => p2.display === 'Oli')[0].canMessage, false,
       'a block beats being in the same circle');
    await oli('DELETE', '/api/blocks/' + niaId);

    // ---- the plan behind a yes ----
    // Gollwitzer & Sheeran (2006): naming when, where and how is most of the
    // difference between intending and doing.
    const proposal = {
      title: 'Record shop crawl and a coffee', place: 'Easy Street Records, Queen Anne',
      startsAt: Date.now() + 4 * 86400000, cadence: 'fortnightly', hours: 3
    };
    r = await nia('POST', '/api/circles/' + cid + '/meetups', proposal);
    eq(r.status, 400, 'a proposal with no plan for getting there is refused');
    ok(/setting off from/.test(r.data.error), 'and is told what is wanted');

    r = await nia('POST', '/api/circles/' + cid + '/meetups',
      Object.assign({ plan: 'Walking down from Capitol Hill at eleven' }, proposal));
    eq(r.status, 201, 'with a plan it goes up — proposing is a yes, and a yes carries one');
    const mid = r.data.id;

    eq((await oli('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'yes' })).status, 400,
       'a yes with no plan is refused too');
    eq((await oli('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'yes', plan: 'soon' })).status, 400,
       'and so is a one-word one');
    eq((await oli('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'maybe' })).status, 200,
       'a maybe promises nothing, so it is asked for nothing');
    eq((await oli('POST', '/api/meetups/' + mid + '/rsvp', { answer: 'no' })).status, 200,
       'nor is a no');
    r = await oli('POST', '/api/meetups/' + mid + '/rsvp',
      { answer: 'yes', plan: 'The 13 bus from Broadway, quarter to eleven' });
    eq(r.status, 200, 'a yes with a real plan counts');
    eq(r.data.status, 'on', 'and at quorum it becomes a plan for everyone');

    r = await oli('GET', '/api/circles/' + cid);
    eq(r.data.meetups[0].myPlan, 'The 13 bus from Broadway, quarter to eleven',
       'your own plan is shown back to you, which is the half that makes it work');
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.meetups[0].myPlan, 'Walking down from Capitol Hill at eleven',
       'everyone sees their own');
    ok(JSON.stringify(r.data.meetups[0]).indexOf('13 bus') === -1, 'and nobody else\'s');

    // Each occasion needs its own cue, so a roll takes the plan with the RSVP.
    store.db.prepare('UPDATE meetups SET starts_at = ? WHERE id = ?')
      .run(Date.now() - 4 * 3600000, mid);
    r = await nia('GET', '/api/circles/' + cid);
    eq(r.data.meetups[0].myPlan, '', 'when the series rolls on, the plan rolls off with the RSVP');
    eq(r.data.meetups[0].yes, 0, 'so the next date is planned for on its own terms');
  });

  await group('circles: turn-taking, the quiet, and what a circle is for', async () => {
    const BIO = 'Moved here for a job and stayed for the hills. Good at starting things, historically bad at keeping them going.';
    const INT = [{ id: 'outdoors' }, { id: 'food' }, { id: 'games' }];
    const crew = {};
    for (const [short, username] of Object.entries({
      ada: 'adad', ben: 'bend', cal: 'cald', dee: 'deed', eve: 'eved', fay: 'fayd'
    })) {
      const c = client();
      await c('POST', '/api/signup', {
        username, password: 'hunter2hunter', display: short[0].toUpperCase() + short.slice(1),
        city: 'Portland', bio: BIO, ageOk: true, interests: INT
      });
      await verifyEmail(c, username + '@example.com');
      crew[short] = c;
    }
    const { ada, ben, cal, dee, eve, fay } = crew;

    // ---- the cap came down ----
    // Fay, Garrod & Carletta (2000): a discussion in a group of five stays a
    // dialogue; the same discussion in a group of ten becomes serial
    // monologue. Six is the ceiling, and asking for twelve gets six.
    let r = await ada('POST', '/api/circles', {
      name: 'Hills and dinner, Southeast', city: 'Portland', blurb: BIO,
      question: 'What is the last walk you did that you would do again?',
      interests: ['outdoors', 'food'], cap: 12
    });
    const cid = r.data.circle.id;
    eq(r.data.circle.cap, 6, 'a circle cannot be built for twelve people');
    eq((await ada('GET', '/api/circles')).data.capRange.max, 6, 'and the ceiling is published');
    eq((await ada('GET', '/api/circles')).data.capRange.min, 3, 'three is the smallest circle');
    eq((await ada('GET', '/api/circles')).data.capRange.default, 5, 'with five the default');

    for (const who of [ben, cal, dee, eve, fay]) {
      await who('POST', '/api/circles/' + cid + '/apply', {
        answer: 'The Wildwood from the zoo end, in the rain, which is the only way I have ever done it. Would like company next time.'
      });
      const app = (await ada('GET', '/api/circles/' + cid)).data.applications[0];
      await ada('POST', `/api/circles/${cid}/applications/${app.id}/approve`);
    }
    eq((await ada('GET', '/api/circles/' + cid)).data.circle.members, 6, 'six people in it');

    // ---- turn-taking equality ----
    // Woolley et al. (2010): collective intelligence tracked the equality of
    // conversational turn-taking, not the brilliance of the members. One
    // person writing the whole thing is a broadcast, and the old gate let it
    // through.
    const gate = async (who) => (await who('GET', '/api/circles/' + cid)).data.circle.readiness;
    const check = (rd, id) => rd.checks.filter((c) => c.id === id)[0];

    for (let i = 0; i < 22; i++) {
      await ada('POST', '/api/circles/' + cid + '/messages', { body: 'Ada again, message ' + i });
    }
    let rd = await gate(ada);
    eq(rd.of, 5, 'the gate has five parts now');
    eq(check(rd, 'messages').have >= 20, true, 'twenty messages are there');
    eq(check(rd, 'speakers').need, 4, 'and four of six people have to be talking');
    eq(check(rd, 'balance').have, 100, 'one voice is all of it');
    eq(check(rd, 'balance').max, 50, 'where half is the most anyone may be');
    eq(rd.ready, false, 'so twenty-two messages from one person is not a conversation');

    // Three people talking is still not four of six.
    for (const who of [ben, cal]) {
      await who('POST', '/api/circles/' + cid + '/messages', { body: 'Agreed, broadly.' });
    }
    rd = await gate(ada);
    eq(check(rd, 'speakers').have, 3, 'three of them have spoken');
    eq(rd.ready, false, 'which in a circle of six is still an audience');

    await dee('POST', '/api/circles/' + cid + '/messages', { body: 'Me too, for what it is worth.' });
    rd = await gate(ada);
    ok(check(rd, 'speakers').have >= check(rd, 'speakers').need, 'four of six are talking');
    eq(rd.ready, false, 'and it is the share, on its own, still holding the gate shut');
    eq(rd.done, 4, 'four of the five parts met');
    eq(check(rd, 'balance').have > 50, true, 'because one person is still most of it');

    // Now everyone else talks enough that nobody is more than half.
    for (let i = 0; i < 6; i++) {
      for (const who of [ben, cal, dee, eve]) {
        await who('POST', '/api/circles/' + cid + '/messages', { body: 'Something of my own to add, number ' + i });
      }
    }
    rd = await gate(ada);
    ok(check(rd, 'balance').have <= 50, 'nobody is more than half the conversation');
    eq(rd.ready, true, 'and now the circle can plan something');

    // ---- the question gets handed to whoever has gone quiet ----
    // Preece, Nonnecke & Andrews (2004): people who read without posting
    // mostly have not been asked anything. Fay is in this circle and has
    // never said a word, which is exactly the case.
    const backdate = (hours) => {
      store.db.prepare('UPDATE circle_members SET joined_at = joined_at - ? WHERE circle_id = ?')
        .run(hours * 3600000, cid);
      store.db.prepare(`UPDATE circle_messages SET created_at = created_at - ? WHERE circle_id = ?`)
        .run(hours * 3600000, cid);
    };
    const agePrompts = () => store.db.prepare(
      `UPDATE circle_messages SET created_at = created_at - ? WHERE circle_id = ? AND kind = 'prompt'`
    ).run(13 * 3600000, cid);

    backdate(72);
    // Eve speaks now, so she is not quiet; Fay has still never spoken.
    await eve('POST', '/api/circles/' + cid + '/messages', { body: 'Still here, still reading.' });

    let p = await ada('POST', '/api/circles/' + cid + '/prompt');
    eq(p.status, 201, 'a question goes up');
    ok(p.data.invited.indexOf('Fay') !== -1, 'and it is handed to the person who has never spoken');
    eq(p.data.invited.indexOf('Eve'), -1, 'not to someone who spoke a minute ago');
    eq(p.data.invited.indexOf('Ada'), -1, 'and never to whoever pressed the button');
    ok(p.data.invited.length <= 2, 'two at the most: a spotlight on everyone is a roll call');
    const firstInvited = p.data.invited.slice();

    r = await fay('GET', '/api/circles/' + cid + '/messages');
    const asked = r.data.messages.filter((m) => m.kind === 'prompt').slice(-1)[0];
    ok(Array.isArray(asked.invited), 'the question carries who it was for');
    ok(asked.invited.some((x) => x.display === 'Fay'), 'by name, so the UI never has to guess');
    ok(asked.invites === undefined, 'and the raw id list does not leave the server');

    agePrompts();
    p = await ada('POST', '/api/circles/' + cid + '/prompt');
    firstInvited.forEach((name) => {
      eq(p.data.invited.indexOf(name), -1, name + ' is not asked twice running');
    });

    // ---- what the circle says it is ----
    // Lickel et al. (2000): shared goals are part of what makes a set of
    // people read as a group. Postmes et al. (2005): the members have to have
    // written it themselves.
    const LINE = 'Somebody to walk with on a Sunday who does not mind the rain.';
    eq((await ada('POST', '/api/circles/' + cid + '/wants', { wants: 'eh' })).status, 400,
       'a line has to be a line');
    eq((await ada('POST', '/api/circles/' + cid + '/wants', { wants: LINE })).status, 200,
       'and then it is yours');
    r = await ben('GET', '/api/circles/' + cid);
    eq(r.data.members.filter((m) => m.display === 'Ada')[0].wants, LINE,
       'the rest of the circle can read it');
    eq(r.data.wants.maxChars, 140, 'one line, and the limit says so');

    await ben('POST', '/api/circles/' + cid + '/wants', { wants: 'x'.repeat(300) });
    eq((await ben('GET', '/api/circles/' + cid)).data.members
      .filter((m) => m.display === 'Ben')[0].wants.length, 140, 'anything longer is cut to length');
    await ben('POST', '/api/circles/' + cid + '/wants', { wants: '' });
    eq((await ben('GET', '/api/circles/' + cid)).data.members
      .filter((m) => m.display === 'Ben')[0].wants, '', 'and taking it down needs no explanation');

    const outsider = client();
    await outsider('POST', '/api/signup', {
      username: 'nonmembr', password: 'hunter2hunter', display: 'Nonmembr',
      city: 'Portland', bio: BIO, ageOk: true, interests: INT
    });
    await verifyEmail(outsider, 'nonmembr@example.com');
    eq((await outsider('POST', '/api/circles/' + cid + '/wants', { wants: LINE })).status, 403,
       'somebody outside the circle cannot write what it is for');
    eq((await outsider('GET', '/api/circles/' + cid)).data.circle.story, null,
       'and cannot read it either');

    r = await ada('GET', '/api/circles/' + cid);
    ok(r.data.circle.story.since > 0, 'the circle knows how long it has been going');
    ok(r.data.circle.story.days >= 1, 'and across how many days it has talked');
    eq(r.data.circle.story.occurrences, 0, 'nothing has happened in person yet');
    eq(r.data.circle.story.regulars.length, 0, 'so nobody is a regular');
    const listed = await ada('GET', '/api/circles');
    eq(listed.data.mine.concat(listed.data.circles).filter((x) => x.id === cid)[0].story, null,
       'and a list of sixty circles does not pay for any of it');

    // Who has been at every single one, which is the half of a shared history
    // that cannot be faced out of.
    const ids = {};
    r.data.members.forEach((m) => { ids[m.display] = m.id; });
    const prop = await ada('POST', '/api/circles/' + cid + '/meetups', {
      title: 'Wildwood from the zoo end', place: 'Washington Park, by the station',
      startsAt: Date.now() + 5 * 86400000, details: 'Three hours, out and back, rain regardless.',
      hours: 3, plan: 'Taking the MAX to Washington Park for half nine'
    });
    eq(prop.status, 201, 'a ready circle can propose something');
    const occ = store.db.prepare(`INSERT INTO meetup_occurrences
      (meetup_id, circle_id, title, starts_at, hours, created_at) VALUES (?, ?, ?, ?, 2, ?)`);
    const bind = (title, at) => occ.run(prop.data.id, cid, title, at, Date.now());
    const o1 = Number(bind('A walk', Date.now() - 86400000).lastInsertRowid);
    eq(store.regulars(cid).names.length, 0, 'one occasion is not a habit');
    const o2 = Number(bind('Another walk', Date.now() - 3600000).lastInsertRowid);
    [o1, o2].forEach((o) => {
      store.setAttendance(o, ids.Ada, true);
      store.setAttendance(o, ids.Ben, true);
    });
    store.setAttendance(o2, ids.Cal, true);
    const reg = store.regulars(cid);
    eq(reg.total, 2, 'two occasions on the record');
    eq(reg.names.join(','), 'Ada,Ben', 'and the two who were at both of them');
    ok(reg.names.indexOf('Cal') === -1, 'turning up once is not turning up every time');

    // ---- the old ceiling comes down without throwing anyone out ----
    store.db.prepare('UPDATE circles SET cap = 12 WHERE id = ?').run(cid);
    store.lowerCaps(8);
    eq(store.circleById(cid).cap, 8, 'a circle built for twelve comes down to eight');
    store.lowerCaps(4);
    eq(store.circleById(cid).cap, 6, 'but never below the people already in it');

    // ---- a host picking a size ----
    const resize = async (cap) => (await ada('PATCH', '/api/circles/' + cid, { cap })).data.circle.cap;
    eq(await resize(3), 6, 'six people cannot be squeezed into a circle of three');
    eq(await resize(9), 6, 'nor can it grow past six');
    // One from before the ceiling, with eight people in it, keeps them all.
    const extra = ['gus', 'hal'].map((n) => Number(store.db.prepare(
      "INSERT INTO users (username, display, pass, salt, created_at, last_seen) VALUES (?, ?, 'x', 'x', 0, 0)").run('cap_' + n, n).lastInsertRowid));
    extra.forEach((id) => store.db.prepare(
      "INSERT INTO circle_members (circle_id, user_id, role, joined_at) VALUES (?, ?, 'member', 0)").run(cid, id));
    eq(await resize(6), 8, 'a circle of eight is not shown as eight of six');
    extra.forEach((id) => store.db.prepare('DELETE FROM circle_members WHERE circle_id = ? AND user_id = ?').run(cid, id));
    eq(await resize(6), 6, 'and comes down once people leave');
  });

  await group('production readiness', async () => {
    const r = await fetch(base + '/api/health');
    eq(r.status, 200, 'health check answers');
    const h = await r.json();
    eq(h.status, 'ok', 'and reports healthy');
    eq(h.db, 'ok', 'having actually queried the database');
    ok(typeof h.uptime === 'number', 'with an uptime');

    // Security headers on every response, page and API alike.
    for (const p of ['/', '/api/health']) {
      const res = await got(p);
      eq(res.headers.get('x-content-type-options'), 'nosniff', `nosniff on ${p}`);
      eq(res.headers.get('x-frame-options'), 'DENY', `framing denied on ${p}`);
      ok((res.headers.get('content-security-policy') || '').includes("default-src 'self'"),
         `content security policy on ${p}`);
      ok((res.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"),
         `frame-ancestors on ${p}`);
      // The tile host comes from src/data/tiles.js; the header says the same.
      const TILES = require(path.join(__dirname, '..', 'src', 'data', 'tiles.js'));
      ok((res.headers.get('content-security-policy') || '').includes("img-src 'self' data: " + TILES.host + ';'),
        'the header lets in the map\'s tile host from tiles.js, and nothing else for images');
    }
    // HSTS only over TLS; sending it on plain http would be wrong.
    eq((await got('/')).headers.get('strict-transport-security'), null,
       'no HSTS when not running behind TLS');

    // Caching: the page must revalidate or a deploy never lands; assets may cache.
    eq((await got('/')).headers.get('cache-control'), 'no-cache', 'the page revalidates');
    ok((await got('/assets/styles.css')).headers.get('cache-control').includes('max-age'),
       'assets are cacheable');
    eq((await got('/api/me')).headers.get('cache-control'), 'no-store', 'API responses are never cached');

    // The public, non-app files a deployment needs.
    for (const p of ['/privacy.html', '/terms.html', '/robots.txt', '/site.webmanifest',
                     '/sitemap.xml', '/sw.js']) {
      eq((await got(p)).status, 200, `serves ${p}`);
    }
    ok((await (await fetch(base + '/robots.txt')).text()).includes('Disallow: /api/'),
       'robots keeps crawlers out of the API');

    // The worker decides where every other file comes from, so a stale copy
    // of it outlives a deploy by whatever it had cached. It is the one asset
    // that must be revalidated every time, like the page itself.
    const sw = await fetch(base + '/sw.js');
    eq(sw.headers.get('cache-control'), 'no-cache', 'the worker is never held');
    ok(sw.headers.get('content-type').includes('javascript'), 'and is served as a script');
    ok((await sw.text()).includes('fyc-shell-'), 'and is the worker, not a stray file');

    // Suspension has to end access, not just hide the profile.
    const victim = client();
    await victim('POST', '/api/signup', { username: 'badactor', password: 'hunter2hunter', city: 'Boston', ageOk: true, interests: [{ id: 'outdoors' }] });
    eq((await victim('GET', '/api/me')).data.user.username, 'badactor', 'signed in before suspension');
    const row = store.userByName('badactor');
    store.setSuspended(row.id, true);
    eq((await victim('GET', '/api/me')).data.user, null, 'a suspended account is signed out immediately');
    eq((await victim('GET', '/api/people')).status, 401, 'and cannot use the API');
    const seenBy = (await ava('GET', '/api/people')).data.people.map((p) => p.display);
    ok(seenBy.indexOf('badactor') === -1, 'and disappears from discovery');
    store.setSuspended(row.id, false);
  });

  await group('static files and safety of the server itself', async () => {
    const r = await fetch(base + '/');
    eq(r.status, 200, 'the app itself is served');
    ok((await r.text()).indexOf('<title>Community Finder</title>') !== -1, 'and it is the right page');

    eq((await got('/assets/styles.css')).status, 200, 'the stylesheet is served');
    eq((await got('/src/match.js')).status, 200, 'front-end scripts are served');

    // Assets are cached for five minutes with must-revalidate, which needs a
    // validator to revalidate against. Without one a deploy handed people the
    // new page driving the old scripts.
    const asset = await fetch(base + '/src/match.js');
    await asset.arrayBuffer();
    const tag = asset.headers.get('etag');
    ok(!!tag, 'a static asset carries an ETag (' + tag + ')');
    const again = await fetch(base + '/src/match.js', { headers: { 'If-None-Match': tag } });
    eq(again.status, 304, 'and a conditional GET is answered with a 304');
    eq(again.headers.get('etag'), tag, 'the 304 repeats the tag');
    const changed = await fetch(base + '/src/match.js', { headers: { 'If-None-Match': '"nonsense"' } });
    await changed.arrayBuffer();
    eq(changed.status, 200, 'a stale tag gets the file');

    // Only the front end is public. Everything else in the repo stays private,
    // whether or not it exists today.
    for (const p of ['/server/db.js', '/server/app.js', '/package.json', '/.gitignore',
                     '/tests/run-server-tests.js', '/tools/check-links.js', '/mac/build.sh',
                     '/README.md', '/server/data/community.db']) {
      eq((await got(p)).status, 404, 'not served: ' + p);
    }

    // fetch() normalises '/../' away, so traversal has to be tested encoded
    // and over a raw socket.
    eq((await got('/%2e%2e/package.json')).status, 404, 'encoded traversal is refused');
    const raw = await new Promise((resolve) => {
      const net = require('node:net');
      const s = net.connect(server.address().port, '127.0.0.1', () => {
        s.write('GET /../package.json HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      });
      let buf = '';
      s.on('data', (d) => { buf += d; });
      s.on('end', () => resolve(buf.split('\r\n')[0]));
    });
    ok(/ 404 /.test(raw), 'raw-socket path traversal is refused (' + raw.trim() + ')');
    eq((await got('/api/nope')).status, 404, 'unknown endpoints 404');

    const cross = await fetch(base + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ username: 'ava', password: 'hunter2hunter' })
    });
    await cross.arrayBuffer();
    eq(cross.status, 403, 'cross-origin writes are refused');
  });

  await group('the data layer: atomic writes, real indexes, and what gets kept', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const { open, createStore, SCHEMA } = require(path.join(__dirname, '..', 'server', 'db.js'));

    // --- the pragmas every connection gets ---------------------------------
    // WAL lets a reader and a writer work at once, but tools/backup.js runs
    // VACUUM INTO against the live file: without a busy timeout a write in
    // that window failed outright rather than waiting it out.
    eq(store.db.prepare('PRAGMA busy_timeout').get().timeout, 5000, 'a writer waits for the lock');
    eq(store.db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal', 'still WAL');
    eq(store.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1, 'with foreign keys on');
    // FULL costs an fsync per write (measured 346µs an insert against 105µs).
    // NORMAL is what SQLite recommends with WAL and is still safe against the
    // application crashing; the exposure is a power cut, not a bug.
    eq(store.db.prepare('PRAGMA synchronous').get().synchronous, 1, 'and NORMAL, as WAL wants');

    // --- writes that touch more than one table -----------------------------
    // setInterests clears every row then inserts the replacements. Without a
    // transaction a failure between the two does not leave the old value, it
    // leaves nothing — and a duplicate in the list is enough to cause one.
    const solo = createStore(open(':memory:'));
    const uid = Number(solo.createUser({ username: 'tess', display: 'Tess', pass: 'x', salt: 'y', city: 'Denver', ageOk: 1 }));
    solo.setInterests(uid, [{ id: 'outdoors' }, { id: 'books' }]);
    const before = solo.interestsOf(uid).map((r) => r.interest).sort().join(',');
    eq(before, 'books,outdoors', 'interests are set');
    let threw = false;
    try { solo.setInterests(uid, [{ id: 'music' }, { id: 'music' }]); } catch (e) { threw = true; }
    ok(threw, 'a duplicate in the replacement list fails the write');
    eq(solo.interestsOf(uid).map((r) => r.interest).sort().join(','), before,
       'and the interests that were there are still there');

    // createCircle writes the circle, its interests and its host separately.
    const host = Number(solo.createUser({ username: 'hugo', display: 'Hugo', pass: 'x', salt: 'y', city: 'Denver', ageOk: 1 }));
    const cid = solo.createCircle({ name: 'Walks', city: 'Denver', blurb: 'b', question: 'q',
                                    hostId: host, cap: 6, minTrust: 'introduced', interests: ['outdoors'] });
    eq(solo.circleMembers(cid).length, 1, 'a new circle has its host in it');
    eq(solo.circleInterests(cid).join(','), 'outdoors', 'and what it is about');

    // --- the indexes ------------------------------------------------------
    // Asking "who has written to me" is what every signed-in client asks
    // every thirty seconds, and the UNIQUE(from_id, to_id) covers from_id
    // only, so that one scanned the whole table.
    const probe = new DatabaseSync(':memory:');
    probe.exec(SCHEMA);
    const plan = (sql) => probe.prepare('EXPLAIN QUERY PLAN ' + sql).all().map((r) => r.detail).join(' ; ');
    const indexed = (sql, name) => ok(!/SCAN (?!.*USING (COVERING )?INDEX)/.test(plan(sql)) && /USING .*INDEX/.test(plan(sql)), name);
    indexed("SELECT * FROM connections WHERE to_id = ? AND status = 'pending'", 'incoming requests use an index');
    indexed('SELECT * FROM circle_applications WHERE user_id = ?', 'and a member’s own applications');
    indexed('SELECT COUNT(*) FROM vouches WHERE to_id = ?', 'and the vouches counted per member');
    // prune() runs hourly and scanned every table it cleaned; actions is the
    // largest of them, one row per rate-limited action.
    indexed('DELETE FROM actions WHERE at < ?', 'pruning actions uses an index');
    indexed('DELETE FROM sessions WHERE expires_at < ?', 'and expired sessions');
    indexed('DELETE FROM verifications WHERE expires_at < ?', 'and expired verifications');
    indexed('DELETE FROM verifications WHERE used_at IS NOT NULL', 'and spent ones, split out of the OR');
    probe.close();

    // --- what prune() clears ----------------------------------------------
    // One verification row per address confirmed, single-use, short-lived,
    // and holding the email. They were never deleted.
    const keeper = createStore(open(':memory:'));
    const vu = Number(keeper.createUser({ username: 'vera', display: 'Vera', pass: 'x', salt: 'y', city: 'Denver', ageOk: 1 }));
    const tok = 'tok-' + vu;
    keeper.createVerification(tok, vu, 'vera@example.com', 24 * 3600 * 1000);
    eq(keeper.db.prepare('SELECT COUNT(*) AS n FROM verifications').get().n, 1, 'and stored with the address');
    keeper.useVerification(tok);
    keeper.prune();
    eq(keeper.db.prepare('SELECT COUNT(*) AS n FROM verifications').get().n, 0,
       'a spent token, and the address with it, does not outlive its use');

    // --- a conversation opens at its end ----------------------------------
    // The 300 cap was always here, but `id > 0 ORDER BY id ASC` meant the
    // first load of a long thread returned the three hundred oldest, and the
    // five-second poll then walked forwards to today.
    const chat = createStore(open(':memory:'));
    const a = Number(chat.createUser({ username: 'ann', display: 'Ann', pass: 'x', salt: 'y', city: 'X', ageOk: 1 }));
    const b = Number(chat.createUser({ username: 'bo', display: 'Bo', pass: 'x', salt: 'y', city: 'X', ageOk: 1 }));
    const conn = chat.createRequest(a, b, 'hello there, this is an introduction');
    chat.decideRequest(conn, b, 'accepted');
    for (let i = 1; i <= 350; i++) chat.addMessage(conn, a, 'message ' + i);
    const first = chat.messages(conn, 0);
    eq(first.length, 300, 'a long thread still answers with at most 300');
    eq(first[first.length - 1].body, 'message 350', 'and the last of them is the newest');
    eq(first[0].body, 'message 51', 'so the window sits at the end, not the start');
    ok(first[0].id < first[1].id, 'still oldest-first within the page');
    const rest = chat.messages(conn, first[first.length - 1].id);
    eq(rest.length, 0, 'and catching up from there has nothing to add');
  });

  await group('an error at our end is not the caller’s fault', async () => {
    // This used to be fail(res, 400, err.message) for everything thrown,
    // which got two things wrong: a fault here is not a bad request, and
    // err.message on an internal error is our own text — a column name, a
    // path, the SQL that failed.
    // Signed in, so the request reaches the handler rather than stopping at
    // the auth check.
    const who = client();
    await who('POST', '/api/signup', { username: 'erra', password: 'hunter2hunter', city: 'Denver',
                                       ageOk: true, interests: [{ id: 'outdoors' }] });
    const real = store.circleById;
    store.circleById = () => { throw new Error('SQLITE_ERROR: no such column: secret_internal_detail'); };
    const r = await who('GET', '/api/circles/1');
    store.circleById = real;

    eq(r.status, 500, 'an internal fault answers 500, not 400');
    ok(!/secret_internal_detail/.test(JSON.stringify(r.data)), 'and does not hand the caller our error text');
    ok(/wrong at our end/i.test((r.data && r.data.error) || ''), 'it says whose fault it is');

    // The ones we raise deliberately still say what is wrong.
    const bad = await fetch(base + '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json'
    });
    eq(bad.status, 400, 'malformed JSON is still the caller’s problem');
    ok(/invalid JSON/.test((await bad.json()).error || ''), 'and still says so');
  });

  await group('the body on the wire, and who sent it', async () => {
    const net = require('node:net');

    /** Send a request as raw bytes, cut wherever asked — the way TCP, a TLS
     *  record boundary or a proxy cuts one.
     *
     *  The pause between the pieces is the whole point. Written back to back
     *  they go out in one segment and arrive as one chunk, which is how the
     *  first version of this test passed against the bug it was written for. */
    function raw(method, url, bytes, cuts, cookie) {
      return new Promise((resolve, reject) => {
        const port = server.address().port;
        const sock = net.connect(port, '127.0.0.1', async () => {
          sock.write(
            `${method} ${url} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n` +
            (cookie ? `Cookie: ${cookie}\r\n` : '') +
            `Content-Type: application/json\r\nContent-Length: ${bytes.length}\r\n` +
            'Connection: close\r\n\r\n'
          );
          let at = 0;
          for (const cut of cuts.concat([bytes.length])) {
            if (cut <= at) continue;
            await new Promise((r) => setTimeout(r, 2));
            sock.write(bytes.subarray(at, cut));
            at = cut;
          }
        });
        let buf = '';
        sock.setEncoding('utf8');
        sock.on('data', (d) => { buf += d; });
        // A write error here can be the test working. The oversized body
        // below is refused part-way through on purpose, and the server
        // answers and hangs up while this end is still writing — so the last
        // kilobytes land on a socket that has gone, as EPIPE or ECONNRESET.
        // Once the whole response is in, that is nothing; before it, it is
        // the request failing and has to be said out loud.
        //
        // The first attempt at this ignored every error once any byte had
        // arrived, which swapped an unhandled rejection for something worse:
        // a half-read response parsed to a NaN status, counted as a failed
        // write, and two assertions failing about one run in thirty with
        // nothing to say why.
        const whole = () => buf.indexOf('\r\n\r\n') !== -1 &&
          /^HTTP\/1\.\d \d+/.test(buf);
        sock.on('error', (e) => { if (!whole()) reject(e); });
        sock.on('close', () => {
          if (!whole()) return reject(new Error('no complete response: ' + JSON.stringify(buf.slice(0, 80))));
          const status = Number((buf.match(/^HTTP\/1\.\d (\d+)/) || [])[1]);
          let data = null;
          const body = buf.slice(buf.indexOf('\r\n\r\n') + 4);
          try { data = JSON.parse(body.slice(body.indexOf('{'), body.lastIndexOf('}') + 1)); } catch (e) {}
          resolve({ status, data });
        });
      });
    }

    // One account, written to over and over, so nothing here is near a limit.
    const wire = client();
    const made = await wire('POST', '/api/signup', {
      username: 'onthewire', password: 'hunter2hunter', city: 'Denver', ageOk: true
    });
    eq(made.status, 201, 'an account to write to');
    const jar = (await (async () => {
      const r = await fetch(base + '/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'onthewire', password: 'hunter2hunter' })
      });
      return (r.headers.getSetCookie ? r.headers.getSetCookie() : [])[0].split(';')[0];
    })());

    // A bio whose characters are mostly multi-byte. Cut one byte into the
    // first of them and `buf += chunk` decoded each half on its own, which
    // turned the character into replacement characters — and then stored it.
    const bio = 'José runs a café ☕, 田中 comes too 🏳️‍🌈 — every week without fail.';
    const bytes = Buffer.from(JSON.stringify({ bio, city: 'Denver' }), 'utf8');
    const firstMulti = bytes.indexOf(Buffer.from('é', 'utf8'));
    ok(firstMulti > 0, 'the test body really does contain a multi-byte character');

    const one = await raw('PATCH', '/api/me', bytes, [firstMulti + 1], jar);
    eq(one.status, 200, 'a body cut mid-character is still accepted');
    eq(one.data && one.data.user && one.data.user.bio, bio,
      'and arrives exactly as it was sent');
    ok(!/�/.test(JSON.stringify(one.data)), 'with nothing replaced');

    // Then every other place it could have been cut.
    let broke = 0;
    for (let i = 1; i < bytes.length; i++) {
      const got = await raw('PATCH', '/api/me', bytes, [i], jar);
      if (got.status !== 200 || !got.data || !got.data.user || got.data.user.bio !== bio) broke++;
    }
    eq(broke, 0, 'as is a body cut at each of its other ' + (bytes.length - 2) + ' byte offsets');

    // And in more than two pieces, one byte at a time.
    const slow = await raw('PATCH', '/api/me', bytes,
      Array.from({ length: bytes.length }, (_, i) => i + 1), jar);
    eq(slow.data && slow.data.user && slow.data.user.bio, bio, 'or a byte at a time');

    // The size limit is in bytes. A flag emoji is six UTF-16 units and
    // fourteen bytes, so counting the string's length let a body through at
    // more than twice the limit.
    const flag = '🏳️‍🌈'.repeat(8000);
    ok(JSON.stringify({ bio: flag }).length < 64 * 1024, 'this body is under the limit as a string');
    const fat = Buffer.from(JSON.stringify({ bio: flag }), 'utf8');
    ok(fat.length > 64 * 1024, 'and over it in bytes, which is how it used to get in');
    const big = await raw('PATCH', '/api/me', fat, [1 << 14, 1 << 15], jar);
    eq(big.status, 400, 'measured in bytes, it is refused');
    const after = await wire('GET', '/api/me');
    eq(after.data && after.data.user && after.data.user.bio, bio, 'and the refusal changed nothing');

    // ---- which address the limits count against ----
    // Behind the reverse proxy DEPLOY.md recommends, every visitor arrives
    // from 127.0.0.1, so one bucket held the whole internet.
    const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fyc-proxy-'));
    let n = 0;
    const signupAt = (at, xff) => fetch(at + '/api/signup', {
      method: 'POST',
      headers: Object.assign({ 'Content-Type': 'application/json' },
        xff ? { 'X-Forwarded-For': xff } : {}),
      body: JSON.stringify({ username: 'proxy' + (++n), password: 'hunter2hunter', ageOk: true })
    }).then((x) => x.status);

    const behind = createApp({
      file: path.join(tmp2, 'proxy.db'), trustProxy: 1,
      limits: { signupsPerIpPerHour: 2 }, mailer: captureMailer
    });
    await new Promise((r) => behind.server.listen(0, r));
    const at = 'http://127.0.0.1:' + behind.server.address().port;

    eq(await signupAt(at, '203.0.113.7'), 201, 'one visitor signs up');
    eq(await signupAt(at, '203.0.113.7'), 201, 'and again, up to the limit');
    eq(await signupAt(at, '203.0.113.7'), 429, 'then they are held');
    eq(await signupAt(at, '198.51.100.4'), 201, 'while a different visitor is not');

    // A client that writes its own X-Forwarded-For only pads the left of the
    // chain; the proxy appends what it actually saw. Reading from the right
    // is what makes trusting the header safe at all.
    eq(await signupAt(at, '198.51.100.4'), 201, 'the second visitor has one left');
    eq(await signupAt(at, '10.9.9.9, 198.51.100.4'), 429,
      'a forged entry in front of the real one wins nothing');
    eq(await signupAt(at, '198.51.100.9'), 201, 'and the right-hand entry is what counts');
    eq(await signupAt(at, ''), 201, 'no header at all falls back to the socket');

    // Unset, the header is ignored: on a server nothing sits in front of, it
    // is whatever the caller typed.
    const exposed = createApp({
      file: path.join(tmp2, 'exposed.db'), limits: { signupsPerIpPerHour: 1 }, mailer: captureMailer
    });
    await new Promise((r) => exposed.server.listen(0, r));
    const at2 = 'http://127.0.0.1:' + exposed.server.address().port;
    eq(await signupAt(at2, '1.1.1.1'), 201, 'with no proxies declared, one signup');
    eq(await signupAt(at2, '2.2.2.2'), 429, 'and a new header does not buy another');

    behind.server.close(); behind.store.db.close();
    exposed.server.close(); exposed.store.db.close();
    fs.rmSync(tmp2, { recursive: true, force: true });

    const src = fs.readFileSync(path.join(__dirname, '..', 'server', 'app.js'), 'utf8');
    ok(/Math\.max\(0, Math\.min\(8, Math\.floor\(Number\(hops\) \|\| 0\)\)\)/.test(src),
      'a nonsense hop count cannot mean "trust the header"');
    ok(/chain\[chain\.length - trustProxy\]/.test(src), 'and the chain is read from the right');
    ok(/Buffer\.concat\(chunks\)\.toString\('utf8'\)/.test(src), 'the body is decoded once, at the end');
    // Comments stripped first: the one above this change describes the old
    // `buf += chunk` by name, and an unanchored search for it matched that.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    ok(!/\bbuf \+=/.test(code), 'and never built up as a string');
  });

  await group('a failed send, and a start that cannot happen', async () => {
    // A transport that fails says why in our words, not the caller's. This
    // was `'Could not send the email: ' + e.message`, and the message names a
    // file in this repository when no transport is configured — a host, a
    // port and a provider's rejection text once one is.
    const tmp3 = fs.mkdtempSync(path.join(os.tmpdir(), 'fyc-mail-'));
    const logged = [];
    const broken = createApp({
      file: path.join(tmp3, 'mail.db'),
      log: (line) => logged.push(line),
      mailer: {
        transport: 'smtp',
        async sendVerification() {
          throw new Error('535 auth failed for postmaster@mail.internal:587 (key AKIA…)');
        }
      }
    });
    await new Promise((r) => broken.server.listen(0, r));
    const at = 'http://127.0.0.1:' + broken.server.address().port;
    const made = await fetch(at + '/api/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'mailer', password: 'hunter2hunter', ageOk: true })
    });
    const jar = (made.headers.getSetCookie ? made.headers.getSetCookie() : [])[0].split(';')[0];
    const r = await fetch(at + '/api/email', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: jar },
      body: JSON.stringify({ email: 'someone@example.com' })
    });
    const body = await r.json();
    eq(r.status, 502, 'a transport that fails is still our fault, not a 400');
    ok(!/mail\.internal|AKIA|535/.test(JSON.stringify(body)),
      'and the caller is told none of the host, the port or the key');
    ok(/try again/i.test(body.error || ''), 'only what they can do about it');
    ok(logged.some((l) => /MAIL smtp/.test(l) && /mail\.internal/.test(l)),
      'while the operator gets the whole thing in the log');
    broken.server.close(); broken.store.db.close();
    fs.rmSync(tmp3, { recursive: true, force: true });

    // A PORT that is not a port reached listen() as NaN and came out as a
    // RangeError stack trace. The other two reasons the server cannot start
    // each get a sentence.
    const { execFileSync } = require('node:child_process');
    const tryPort = (v) => {
      try {
        execFileSync(process.execPath, [path.join(__dirname, '..', 'server', 'app.js')],
          { env: Object.assign({}, process.env, { PORT: v, DB: undefined }), timeout: 10000,
            encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        return { code: 0, out: '' };
      } catch (e) {
        return { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') };
      }
    };
    for (const bad of ['abc', '70000', '4000.5', '-1']) {
      const got = tryPort(bad);
      eq(got.code, 1, `PORT=${bad} stops the server with a failure`);
      ok(/is not a port number/.test(got.out), `PORT=${bad}: and says so in a sentence`);
      ok(!/RangeError|at Server\.listen/.test(got.out), `PORT=${bad}: with no stack trace`);
    }
  });

  await group('a badge you can clear, and a marker you can trust', async () => {
    // Two people and a circle with a conversation in it.
    const host = client(), guest = client();
    await host('POST', '/api/signup', { username: 'badgehost', password: 'hunter2hunter',
      city: 'Denver', ageOk: true, bio: 'A long enough bio to count as a filled-in profile here.',
      interests: [{ id: 'games' }, { id: 'books' }, { id: 'food' }] });
    await verifyEmail(host, 'badgehost@example.com');
    await guest('POST', '/api/signup', { username: 'badgeguest', password: 'hunter2hunter',
      city: 'Denver', ageOk: true, bio: 'A long enough bio to count as a filled-in profile here.',
      interests: [{ id: 'games' }, { id: 'books' }, { id: 'food' }] });
    await verifyEmail(guest, 'badgeguest@example.com');

    const made = await host('POST', '/api/circles', { name: 'Badge circle', city: 'Denver',
      blurb: 'A circle that exists to be closed, which is the point of this test.',
      question: 'What brings you here?', interests: ['games'], cap: 6, minTrust: 0 });
    eq(made.status, 201, 'a circle to close');
    const cid = made.data.circle.id;
    const app = await guest('POST', `/api/circles/${cid}/apply`, { answer: 'Board games are how I meet people, and I am new enough here to need to.' });
    eq(app.status, 201, 'the guest applies');
    const seen = await host('GET', '/api/circles/' + cid);
    ok(seen.data.applications && seen.data.applications.length,
       'the host sees it (' + JSON.stringify(seen.data.applications) + ')');
    const apps = seen.data.applications[0];
    await host('POST', `/api/circles/${cid}/applications/${apps.id}/approve`);

    await host('POST', `/api/circles/${cid}/messages`, { body: 'Something for the guest to not have read.' });
    // Counted for this circle rather than as a total across every circle the
    // guest is in, so another test joining them to something else later
    // cannot quietly change what this one means.
    const mine = async () => {
      const r = await guest('GET', '/api/unread');
      const row = r.data.byCircle.filter((x) => x.circle_id === cid)[0];
      return { here: row ? row.unread : 0, listed: !!row, total: r.data.circles };
    };
    let unread = await mine();
    ok(unread.here > 0, 'the guest has something unread in it');

    // A moderator closes it. listCircles stops showing it, and nothing in the
    // interface opens a circle except that list. (A circle you are in comes
    // back under `mine`, not among the open ones.)
    const seenIn = (r) => r.data.mine.concat(r.data.circles).some((c) => c.id === cid);
    ok(seenIn(await guest('GET', '/api/circles')), 'and can see it while it is open');
    store.closeCircle(cid);
    ok(!seenIn(await guest('GET', '/api/circles')), 'a closed circle leaves the list');
    unread = await mine();
    eq(unread.here, 0, 'and takes its unread count with it');
    ok(!unread.listed, 'it is not in the breakdown either');

    // The read marker is clamped to a message that exists.
    const open = await host('POST', '/api/circles', { name: 'Marker circle', city: 'Denver',
      blurb: 'A circle for checking what happens to a read marker from a client.',
      question: 'What brings you here?', interests: ['books'], cap: 6, minTrust: 0 });
    const mid = open.data.circle.id;
    const a2 = await guest('POST', `/api/circles/${mid}/apply`, { answer: 'Books, mostly, and I would like somewhere to talk about them out loud.' });
    eq(a2.status, 201, 'the guest applies to the second circle');
    const apps2 = (await host('GET', '/api/circles/' + mid)).data.applications[0];
    await host('POST', `/api/circles/${mid}/applications/${apps2.id}/approve`);

    // A number from nowhere. MAX() only moves forward, so before this was
    // clamped it put the marker past every id the circle would have for a
    // long time and the guest stopped being told about anything said in it.
    await guest('POST', `/api/circles/${mid}/read`, { lastId: 9999999 });
    await host('POST', `/api/circles/${mid}/messages`, { body: 'Said after the marker was thrown forward.' });
    const u2 = await guest('GET', '/api/unread');
    const row = u2.data.byCircle.filter((r) => r.circle_id === mid)[0];
    ok(row && row.unread > 0, 'a message after a silly read marker is still unread');

    // And an honest one still works.
    const msgs = await guest('GET', `/api/circles/${mid}/messages?since=0`);
    const top = msgs.data.messages[msgs.data.messages.length - 1].id;
    await guest('POST', `/api/circles/${mid}/read`, { lastId: top });
    const u3 = await guest('GET', '/api/unread');
    const row3 = u3.data.byCircle.filter((r) => r.circle_id === mid)[0];
    eq(row3 ? row3.unread : 0, 0, 'reading up to the newest message clears it');
    await guest('POST', `/api/circles/${mid}/read`, { lastId: -5 });
    const u4 = await guest('GET', '/api/unread');
    const row4 = u4.data.byCircle.filter((r) => r.circle_id === mid)[0];
    eq(row4 ? row4.unread : 0, 0, 'and a negative one moves nothing backwards');
  });

  // ---------------------------------------------------------------------
  // Each of these is a defect that was reproduced against a running server
  // before it was fixed. They are pinned here so the fix cannot quietly come
  // undone — every one of them was invisible from the outside until somebody
  // sent the request that triggers it.
  // ---------------------------------------------------------------------

  await group('what a malformed request should not be able to do', async () => {
    // A lone '%' is not valid percent-encoding, so decodeURIComponent threw —
    // from currentUser, which every API route calls. The whole API answered
    // 500, logout included, and logout is the one route that would have
    // cleared the cookie. There was no way out of it from inside the app.
    const broken = await fetch(base + '/api/me', { headers: { Cookie: 'sid=%' } });
    eq(broken.status, 200, 'a cookie that cannot be decoded is not a 500');
    const bye = await fetch(base + '/api/logout', { method: 'POST', headers: { Cookie: 'sid=%E0%A4%A' } });
    ok(bye.status < 500, 'and logout still answers, so the cookie can be cleared');

    // `null` is valid JSON and not an object. Every route read a property off
    // the parsed body, so any POST in the app could be made to answer 500 by
    // anyone who could send four characters.
    const nul = await fetch(base + '/api/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null'
    });
    ok(nul.status < 500, 'a JSON body of null is a bad request, not a crash (' + nul.status + ')');
    const scalar = await fetch(base + '/api/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '3'
    });
    ok(scalar.status < 500, 'and so is a number');
    const arr = await fetch(base + '/api/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[1,2]'
    });
    ok(arr.status < 500, 'and so is an array');
  });

  await group('a PATCH changes what it names, and nothing else', async () => {
    const pat = client();
    await pat('POST', '/api/signup', {
      username: 'patch_user', password: 'longenough1', ageOk: true, city: 'Denver',
      bio: 'Moved here in the spring and I am trying to find people to be outside with.'
    });
    const before = (await pat('GET', '/api/me')).data.user;
    eq(before.city, 'Denver', 'the city is set at signup');
    ok(before.bio.length >= 40, 'and so is a bio long enough for the Introduced tier');

    // This blanked both. trustOf asks for a city and a 40-character bio, so
    // one PATCH that mentioned neither dropped the person a trust tier and
    // took circle hosting with it.
    await pat('PATCH', '/api/me', { discoverable: true });
    const after = (await pat('GET', '/api/me')).data.user;
    eq(after.city, 'Denver', 'a PATCH that does not mention the city keeps it');
    eq(after.bio, before.bio, 'and keeps the bio');

    // An empty string is still a value, and still means "clear it".
    await pat('PATCH', '/api/me', { city: '' });
    eq((await pat('GET', '/api/me')).data.user.city, '', 'an empty string does clear it');
  });

  await group('every door into a conversation counts the messages', async () => {
    // /api/direct and the circle side-thread both checked the *introduction*
    // budget, and recorded against it only when they created the connection.
    // Once a thread existed, every further message through either door was
    // uncapped and left no row in `actions` for a moderator to see.
    const one = client(), two = client();
    await one('POST', '/api/signup', { username: 'flood_a', password: 'longenough1', ageOk: true, city: 'Austin' });
    await two('POST', '/api/signup', { username: 'flood_b', password: 'longenough1', ageOk: true, city: 'Austin' });
    const ids = ['books', 'games', 'tech'].map((i) => ({ id: i, visible: true }));
    await one('PATCH', '/api/me', { interests: ids });
    await two('PATCH', '/api/me', { interests: ids, openToDirect: true });
    await verifyEmail(one, 'flood_a@example.com');
    await verifyEmail(two, 'flood_b@example.com');

    const toId = store.userByName('flood_b').id;
    const first = await one('POST', '/api/direct', {
      toUserId: toId, body: 'We both picked books, games and tech — fancy a coffee about any of them?'
    });
    eq(first.status, 201, 'strong alignment opens a direct conversation');

    // Long enough to pass the floor, far over the ceiling. addMessage
    // truncates at 2000, so this used to be accepted and silently cut.
    const huge = await one('POST', '/api/direct', { toUserId: toId, body: 'x'.repeat(50000) });
    eq(huge.status, 400, 'an oversized body is refused rather than truncated');

    let capped = 0, sent = 0;
    for (let i = 0; i < 70; i++) {
      const r = await one('POST', '/api/direct', { toUserId: toId, body: 'Another thought about books, number ' + i });
      if (r.status === 429) capped++; else sent++;
    }
    ok(capped > 0, 'the hourly message cap applies to /api/direct too (' + sent + ' sent, ' + capped + ' refused)');
    ok(store.countSince('u:' + store.userByName('flood_a').id, 'message', 3600000) > 0,
       'and each one leaves a row a moderator can see');
  });

  await group('a no is not reopened by a side door', async () => {
    // sideThread handled accepted and pending and fell through for declined,
    // so the route inserted a second row for a pair that already had one. One
    // direction hit UNIQUE(from_id, to_id) and surfaced as a 500; the other
    // succeeded and left the pair holding `declined` and `accepted` at once.
    const asker = client(), decliner = client();
    await asker('POST', '/api/signup', { username: 'ask_side', password: 'longenough1', ageOk: true, city: 'Boston' });
    await decliner('POST', '/api/signup', {
      username: 'decline_side', password: 'longenough1', ageOk: true, city: 'Boston',
      bio: 'Here for the board games and the walking, and happy to be asked about either of them.'
    });
    await decliner('PATCH', '/api/me', { interests: [{ id: 'games', visible: true }] });
    await asker('PATCH', '/api/me', { interests: [{ id: 'games', visible: true }] });
    await verifyEmail(asker, 'ask_side@example.com');
    await verifyEmail(decliner, 'decline_side@example.com');

    const them = store.userByName('decline_side').id;
    const req = await asker('POST', '/api/requests', {
      toUserId: them, intro: 'We both picked board games — is there one you would recommend to a beginner?'
    });
    eq(req.status, 201, 'the introduction is sent');
    const pending = (await decliner('GET', '/api/requests')).data.incoming[0];
    await decliner('POST', `/api/requests/${pending.id}/decline`);

    // Put them in a circle together, which is the only route to a side thread.
    const cid = store.createCircle({
      name: 'Board games after a no', city: 'Boston',
      blurb: 'A circle that exists so two people who have already answered an introduction can be in one.',
      question: 'What are you playing?', hostId: them, cap: 6, minTrust: 0, interests: ['games']
    });
    store.addMember(cid, store.userByName('ask_side').id);
    store.addCircleMessage(cid, them, 'Opening the room so that both of us have said something.', 'chat');
    store.addCircleMessage(cid, store.userByName('ask_side').id, 'And here is mine, so the side-thread gate is open.', 'chat');

    const side = await asker('POST', `/api/circles/${cid}/threads`, {
      userId: them, body: 'Trying the side door after the introduction was declined.'
    });
    ok(side.status !== 500, 'a declined connection does not crash the side thread (' + side.status + ')');
    eq(side.status, 403, 'it is refused');
    const conn = store.connectionBetween(store.userByName('ask_side').id, them);
    eq(conn.status, 'declined', 'and the decline still stands');

    // The other direction: the person who declined tries the side door.
    const back = await decliner('POST', `/api/circles/${cid}/threads`, {
      userId: store.userByName('ask_side').id, body: 'And the same from the other side of the same decline.'
    });
    ok(back.status !== 500, 'in either direction (' + back.status + ')');
    eq(back.status, 403, 'and is refused there too');
  });

  await group('a meetup link has to be a web address', async () => {
    // orgUrl went from a request body to an href in every other member's
    // Plan pane with nothing asking what scheme it was. The page's CSP does
    // not stop a javascript: URL — script-src says 'unsafe-inline'.
    const host2 = client();
    await host2('POST', '/api/signup', {
      username: 'anchor_host', password: 'longenough1', ageOk: true, city: 'Chicago',
      bio: 'Hosting a circle so that there is somewhere to propose a meetup with a link on it.'
    });
    await host2('PATCH', '/api/me', { interests: [{ id: 'books', visible: true }] });
    const hid = store.userByName('anchor_host').id;
    const cid = store.createCircle({
      name: 'Anchored meetups', city: 'Chicago',
      blurb: 'A circle used to check what a meetup will accept as the address of the place it names.',
      question: 'What are you reading?', hostId: hid, cap: 6, minTrust: 0, interests: ['books']
    });
    // Talk enough to open the gate: three speakers, twenty messages, nobody
    // over half, across the one day this suite allows.
    const extras = [];
    for (let i = 0; i < 2; i++) {
      const uid = store.createUser({
        username: 'anchor_m' + i, display: 'Anchor ' + i, pass: 'x', salt: 'y', city: 'Chicago', ageOk: true
      });
      store.addMember(cid, uid);
      extras.push(uid);
    }
    for (let i = 0; i < 21; i++) {
      const who = i % 3 === 0 ? hid : extras[i % 2];
      store.addCircleMessage(cid, who, 'A sentence in the circle, number ' + i + '.', 'chat');
    }

    const when = Date.now() + 7 * 86400000;
    const bad = await host2('POST', `/api/circles/${cid}/meetups`, {
      title: 'Reading at the park', place: 'The big park bandstand', startsAt: when,
      orgName: 'Somewhere', orgUrl: 'javascript:alert(document.cookie)',
      plan: 'Walking from home at ten past six, straight there.'
    });
    eq(bad.status, 400, 'a javascript: URL is refused');
    const good = await host2('POST', `/api/circles/${cid}/meetups`, {
      title: 'Reading at the park', place: 'The big park bandstand', startsAt: when,
      orgName: 'Somewhere', orgUrl: 'https://example.org/park',
      plan: 'Walking from home at ten past six, straight there.'
    });
    eq(good.status, 201, 'and an ordinary https one is not');
  });

  await group('your own circles survive the cap on the list', async () => {
    // listCircles caps at sixty, and both halves of /api/circles were built
    // from the same sixty newest rows — so past that, the oldest circles you
    // belong to fell off your own list, while /api/unread (membership-driven,
    // uncapped) carried on counting them.
    const far = client();
    await far('POST', '/api/signup', { username: 'many_circles', password: 'longenough1', ageOk: true, city: 'Seattle' });
    const me = store.userByName('many_circles').id;
    const owner = store.createUser({
      username: 'circle_owner', display: 'Owner', pass: 'x', salt: 'y', city: 'Seattle', ageOk: true
    });
    // The oldest one is mine; seventy newer ones are not.
    const oldest = store.createCircle({
      name: 'My oldest circle', city: 'Seattle',
      blurb: 'The circle created first, which is the one that used to fall off the end of my own list.',
      question: 'What brings you?', hostId: owner, cap: 8, minTrust: 0, interests: ['books']
    });
    store.addMember(oldest, me);
    for (let i = 0; i < 70; i++) {
      store.createCircle({
        name: 'Filler circle ' + i, city: 'Seattle',
        blurb: 'One of the circles created after mine, to push the list past the limit it truncates at.',
        question: 'What brings you?', hostId: owner, cap: 8, minTrust: 0, interests: ['books']
      });
    }
    const list = await far('GET', '/api/circles');
    eq(list.status, 200, 'the list answers');
    ok(list.data.mine.some((c) => c.id === oldest),
       'the circle I am in is in my list even though seventy newer ones exist');
  });

  await group('permission is asked of the pair, not of the leaderboard', async () => {
    // directAllowed was handed the overlap count from discover(), which
    // returns the forty best rows ordered by overlap and then by who logged
    // in most recently. Someone genuinely sharing three visible interests
    // fell off the end as a city filled up and was told "you have 0" — a
    // number the server could have asked for directly and knew to be wrong.
    const seeker = client();
    await seeker('POST', '/api/signup', { username: 'window_seeker', password: 'longenough1', ageOk: true, city: 'Portland' });
    const sid = store.userByName('window_seeker').id;
    const three = ['outdoors', 'nature', 'gardening'];
    store.setInterests(sid, three.map((i) => ({ id: i, visible: true })));
    await verifyEmail(seeker, 'window_seeker@example.com');

    // The person we want to reach, pushed to the back by last_seen.
    const target = store.createUser({
      username: 'window_target', display: 'Target', pass: 'x', salt: 'y', city: 'Portland', ageOk: true
    });
    store.setInterests(target, three.map((i) => ({ id: i, visible: true })));
    store.setOpenToDirect(target, true);
    store.setEmail(target, 'window_target@example.com');
    store.createVerification('tok_window', target, 'window_target@example.com', 60000);
    store.useVerification('tok_window');

    // discover() orders by `shared DESC, u.last_seen DESC`, and last_seen is
    // Date.now() at creation — so fifty-one accounts made inside the same
    // millisecond tie, and which one falls off the end of the window is
    // whatever SQLite happens to return. That is the kind of test that passes
    // on a laptop and fails in CI, which is what it did. A few milliseconds
    // puts the target genuinely last, which is the state being tested.
    await new Promise((r) => setTimeout(r, 8));

    // Fifty others sharing the same three, all seen more recently.
    for (let i = 0; i < 50; i++) {
      const uid = store.createUser({
        username: 'window_filler' + i, display: 'Filler ' + i, pass: 'x', salt: 'y', city: 'Portland', ageOk: true
      });
      store.setInterests(uid, three.map((x) => ({ id: x, visible: true })));
    }

    const inWindow = store.discover(sid, {}).some((p) => p.id === target);
    ok(!inWindow, 'the person we want is outside the forty-row discovery window');
    eq(store.sharedInterests(sid, target).length, 3, 'while the pair genuinely shares three');

    const r = await seeker('POST', '/api/direct', {
      toUserId: target, body: 'We both picked hiking, nature and gardening — any walk you would recommend?'
    });
    eq(r.status, 201, 'and the message is allowed on the strength of the pair');
  });

  await group('accountability buddies', async () => {
    // Four people in Portland and one in Denver. Each saves a place and asks
    // for somebody to hold them to its first step.
    const mk = async (name, city) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city });
      return c;
    };
    const pia = await mk('pia', 'Portland'), raf = await mk('raf', 'Portland');
    const sol = await mk('sol', 'Portland'), tam = await mk('tam', 'Portland');
    const den = await mk('den', 'Denver');
    const soon = Date.now() + 5 * 86400000;
    const place = (orgId, orgName, interests, cityName) => ({
      orgId, orgName, cityName: cityName || 'Portland', interests, due: soon,
      plan: 'Saturday morning, the 14 bus from home, straight after breakfast.'
    });
    const farm = place('pdx-farm', 'Zenger Farm', ['gardening', 'food']);
    const garden = place('pdx-garden', 'Learning Gardens', ['gardening', 'environment']);

    // Nobody signed out, and nobody unverified, gets one.
    eq((await client()('GET', '/api/buddies')).status, 401, 'the list needs a session');
    let r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm));
    eq(r.status, 403, 'a buddy needs a verified email first');
    for (const [c, n] of [[pia, 'pia'], [raf, 'raf'], [sol, 'sol'], [tam, 'tam'], [den, 'den']]) {
      await verifyEmail(c, n + '@example.com');
    }
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'invite' }, farm));
    eq(r.status, 403, 'and then, to invite someone, vetting: LinkedIn and a selfie');
    ok(r.data.needs && r.data.needs.indexOf('linkedin') !== -1 && r.data.needs.indexOf('selfie') !== -1 &&
       r.data.needs.indexOf('bigfive') === -1 && r.data.needs.indexOf('email') === -1,
       'the refusal says what is still needed, and the email is no longer on it');
    for (const [c, n] of [[pia, 'pia'], [raf, 'raf'], [sol, 'sol'], [tam, 'tam'], [den, 'den']]) {
      await vet(c, n);
    }

    // The ask has to be a real first step.
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm, { plan: 'soon' }));
    eq(r.status, 400, 'a plan has to say when, where and how');
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm, { due: Date.now() - 86400000 }));
    eq(r.status, 400, 'a day that has gone is refused');
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm, { due: Date.now() + 200 * 86400000 }));
    eq(r.status, 400, 'and so is one too far out to be a first step');
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'teleport' }, farm));
    eq(r.status, 400, 'an unknown way of finding one is refused');

    // Matching: same city, a shared interest, the longest waiter first.
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm));
    eq(r.status, 201, 'asking to be matched works');
    eq(r.data.status, 'waiting', 'and with nobody else looking, it waits');
    const piaPact = r.data.id;
    r = await pia('POST', '/api/buddies', Object.assign({ via: 'match' }, farm));
    eq(r.status, 409, 'one pact per place');

    r = await den('POST', '/api/buddies', Object.assign({ via: 'match' },
      place('den-farm', 'Denver Urban Gardens', ['gardening'], 'Denver')));
    eq(r.data.status, 'waiting', 'somebody in another city is not a match');

    r = await raf('POST', '/api/buddies', Object.assign({ via: 'match' },
      place('pdx-choir', 'Portland Gay Men’s Chorus', ['music'])));
    eq(r.data.status, 'waiting', 'nor is someone in the same city with nothing in common');

    r = await sol('POST', '/api/buddies', Object.assign({ via: 'match' }, garden));
    eq(r.status, 201, 'a second gardener in Portland');
    eq(r.data.status, 'active', 'is paired at once');
    eq(r.data.id, piaPact, 'with the person who had been waiting');

    let list = (await pia('GET', '/api/buddies')).data;
    const pact = list.buddies.filter((b) => b.id === piaPact)[0];
    eq(pact.status, 'active', 'the waiter sees the pact go live');
    eq(pact.them.display, 'sol', 'with who it is');
    eq(pact.theirs.orgName, 'Learning Gardens', 'their place');
    ok(/14 bus/.test(pact.theirs.plan), 'and their plan: a promise one person can see is the point');
    eq(pact.mine.stage, 'before', 'nothing is due yet');
    const piaId = store.userByName('pia').id, solId = store.userByName('sol').id;
    eq((store.connectionBetween(piaId, solId) || {}).status, 'accepted',
       'and the two can talk in the inbox');

    // Outsiders see nothing, and cannot act on it.
    eq((await tam('POST', '/api/buddies/' + piaPact + '/checkin', { went: true })).status, 404,
       'someone outside the pact cannot check in on it');
    ok(!(await tam('GET', '/api/buddies')).data.buddies.some((b) => b.id === piaPact),
       'or see it in their list');

    // Checking in: went, or did not, with one line.
    r = await pia('POST', '/api/buddies/' + piaPact + '/again', { due: soon, plan: 'Sunday instead, by bike from home.' });
    eq(r.status, 409, 'a new date before the old one is due is refused');
    r = await pia('POST', '/api/buddies/' + piaPact + '/checkin', { went: 'yes' });
    eq(r.status, 400, 'a check-in says yes or no, not something else');
    // Wind sol's day back so it has come and gone.
    store.db.prepare('UPDATE buddy_sides SET due = ? WHERE buddy_id = ? AND user_id = ?')
      .run(Date.now() - 3600000, piaPact, solId);
    const unread = (await sol('GET', '/api/unread')).data;
    eq(unread.buddies, 1, 'a day gone with no word on it is the one thing counted');
    r = await sol('POST', '/api/buddies/' + piaPact + '/checkin', { went: false, note: 'Rained off. Trying again.' });
    eq(r.status, 200, 'saying you did not go is allowed, and is an answer');
    eq(r.data.buddy.mine.stage, 'missed', 'and it is recorded as such');
    eq((await sol('GET', '/api/unread')).data.buddies, 0, 'and nothing is owed any more');
    r = await sol('POST', '/api/buddies/' + piaPact + '/again', { due: soon, plan: 'Next Saturday, 14 bus, umbrella this time.' });
    eq(r.status, 200, 'a missed day can be given a new one');
    eq(r.data.buddy.mine.stage, 'before', 'which clears the last answer');
    eq(r.data.buddy.mine.orgName, 'Learning Gardens', 'and keeps the place');
    r = await pia('POST', '/api/buddies/' + piaPact + '/checkin', { went: true, note: 'x'.repeat(400) });
    eq(r.status, 400, 'a note is a line, not a letter');
    await pia('POST', '/api/buddies/' + piaPact + '/checkin', { went: true, note: 'Planted garlic.' });
    await sol('POST', '/api/buddies/' + piaPact + '/checkin', { went: true });
    list = (await sol('GET', '/api/buddies')).data;
    eq(list.buddies.filter((b) => b.id === piaPact)[0].theirs.note, 'Planted garlic.', 'a buddy sees the line');
    ok(list.buddies.filter((b) => b.id === piaPact)[0].bothWent, 'and that you both went');

    // An invite link, for a friend you already know.
    r = await tam('POST', '/api/buddies', Object.assign({ via: 'invite' }, place('pdx-run', 'Portland Running Co', ['running'])));
    eq(r.status, 201, 'an invite link can be made');
    ok(typeof r.data.token === 'string' && r.data.token.length >= 30, 'with a long random token');
    const token = r.data.token, invitePact = r.data.id;
    ok(!store.db.prepare('SELECT 1 FROM buddies WHERE token = ?').get(token),
       'which is never stored as itself');
    const peek = await client()('POST', '/api/buddies/invite', { token });
    eq(peek.status, 200, 'the link says what it is before anyone signs in');
    eq(peek.data.from, 'tam', 'who sent it');
    eq(peek.data.place.orgName, 'Portland Running Co', 'and for what');
    ok(!('plan' in peek.data.place), 'but not the sender’s plan, which is for their buddy');
    eq((await client()('POST', '/api/buddies/invite', { token: 'not-a-token' })).status, 404,
       'a made-up token finds nothing');
    eq((await tam('POST', '/api/buddies/join', Object.assign({ token }, farm))).status, 400,
       'you cannot accept your own invitation');
    const friend = await mk('friend', 'Portland');
    r = await friend('POST', '/api/buddies/join', Object.assign({ token }, place('pdx-run', 'Portland Running Co', ['running'])));
    eq(r.status, 403, 'a friend is vetted like anyone else');
    ok(r.data.needs && r.data.needs.join(',') === 'selfie,linkedin',
       'LinkedIn and a selfie, but not a confirmed email or the Big Five');
    await linkLinkedIn(friend, 'friend');
    await takeSelfie(friend);
    r = await friend('POST', '/api/buddies/join', Object.assign({ token }, place('pdx-run', 'Portland Running Co', ['running'])));
    eq(r.status, 200, 'and once vetted, can accept it without confirming an email');
    eq(r.data.id, invitePact, 'joining the pact it was made for');
    eq((await raf('POST', '/api/buddies/join', Object.assign({ token }, farm))).status, 404,
       'and the link is single-use');

    // Asking someone from a circle.
    const tamId = store.userByName('tam').id, rafId = store.userByName('raf').id;
    const cid = store.createCircle({ name: 'Portland growers', city: 'Portland',
      blurb: 'People who grow things in Portland and like to talk about it.',
      question: 'What are you growing?', hostId: tamId, cap: 6, minTrust: 0, interests: ['gardening'] });
    store.addMember(cid, rafId);
    store.addMember(cid, piaId);
    store.addCircleMessage(cid, tamId, 'Tomatoes, badly. Anyone else?', 'chat');
    let cands = (await tam('GET', '/api/buddies/candidates')).data.people;
    eq(cands.length, 0, 'nobody to ask until they have spoken too');
    store.addCircleMessage(cid, rafId, 'Beans, which are forgiving.', 'chat');
    cands = (await tam('GET', '/api/buddies/candidates')).data.people;
    eq(cands.map((p) => p.userId).join(), String(rafId), 'someone who has spoken can be asked');
    eq(cands[0].circleName, 'Portland growers', 'and the list says where you know them from');
    r = await tam('POST', '/api/buddies', Object.assign({ via: 'circle', userId: piaId }, garden));
    eq(r.status, 403, 'someone in the circle who has never spoken cannot be asked');
    r = await tam('POST', '/api/buddies', Object.assign({ via: 'circle', userId: rafId }, garden));
    eq(r.status, 201, 'someone who has can');
    eq(r.data.status, 'asked', 'and it waits on their answer');
    const askPact = r.data.id;
    const rafView = (await raf('GET', '/api/buddies')).data;
    const ask = rafView.buddies.filter((b) => b.id === askPact)[0];
    ok(ask && ask.asksMe, 'the person asked sees it');
    eq(ask.theirs.orgName, 'Learning Gardens', 'with what they are being asked to hold the asker to');
    eq(rafView.needsMe, 1, 'and it is counted as waiting on them');
    eq((await tam('POST', '/api/buddies/' + askPact + '/accept', garden)).status, 409,
       'the asker cannot accept on their behalf');
    r = await raf('POST', '/api/buddies/' + askPact + '/decline');
    eq(r.status, 200, 'saying no is one tap');
    const tamView = (await tam('GET', '/api/buddies')).data.buddies.filter((b) => b.id === askPact)[0];
    eq(tamView.status, 'declined', 'and the asker is told, plainly');
    ok(!(await raf('GET', '/api/buddies')).data.buddies.some((b) => b.id === askPact),
       'while the person who said no is not reminded of it');

    // Ending, blocking, and the ceiling on how many at once.
    r = await raf('POST', '/api/buddies', Object.assign({ via: 'circle', userId: tamId },
      place('pdx-beans', 'Growing Gardens', ['gardening'])));
    eq(r.status, 403, 'a no holds for a while in both directions');
    store.db.prepare("UPDATE buddies SET ended_at = ? WHERE id = ?").run(Date.now() - 31 * 86400000, askPact);
    r = await raf('POST', '/api/buddies', Object.assign({ via: 'circle', userId: tamId },
      place('pdx-beans', 'Growing Gardens', ['gardening'])));
    eq(r.status, 201, 'a second ask the other way, a month on');
    await tam('POST', '/api/blocks', { userId: rafId });
    eq(store.buddyById(r.data.id).status, 'ended', 'a block ends any pact between the two');
    ok(!(await tam('GET', '/api/buddies/candidates')).data.people.some((p) => p.userId === rafId),
       'and takes them off the list of people to ask');

    const den2 = await mk('den2', 'Denver');
    await verifyEmail(den2, 'den2@example.com'); await vet(den2, 'den2');
    for (let i = 0; i < 3; i++) {
      r = await den2('POST', '/api/buddies', Object.assign({ via: 'invite' },
        place('den-' + i, 'Denver place ' + i, ['books'], 'Denver')));
    }
    eq(r.status, 201, 'three on the go is fine');
    r = await den2('POST', '/api/buddies', Object.assign({ via: 'invite' }, place('den-x', 'One more', ['books'], 'Denver')));
    eq(r.status, 409, 'a fourth is refused: finish or end one first');
    const first = (await den2('GET', '/api/buddies')).data.buddies.filter((b) => b.status === 'invited')[0];
    r = await den2('POST', '/api/buddies/' + first.id + '/link');
    eq(r.status, 200, 'an invite link can be remade');
    eq((await client()('POST', '/api/buddies/invite', { token: r.data.token })).status, 200, 'and the new one works');
    await den2('POST', '/api/buddies/' + first.id + '/end');
    ok(!(await den2('GET', '/api/buddies')).data.buddies.some((b) => b.id === first.id),
       'ending your own leaves nothing to tell you about');
    r = await den2('POST', '/api/buddies', Object.assign({ via: 'invite' }, place('den-x', 'One more', ['books'], 'Denver')));
    eq(r.status, 201, 'and frees a place for another');

    // Ending a live pact: the other person is told, once, quietly.
    await sol('POST', '/api/buddies/' + piaPact + '/end');
    const told = (await pia('GET', '/api/buddies')).data.buddies.filter((b) => b.id === piaPact)[0];
    eq(told.status, 'ended', 'when your buddy steps back you see it');
    ok(!told.endedByMe, 'and that it was them');
    const kept = (await sol('GET', '/api/buddies')).data.buddies.filter((b) => b.id === piaPact)[0];
    ok(kept && kept.check && !kept.check.answered,
       'the one who ended it after the day still gets the private question');
    await sol('POST', '/api/buddies/' + piaPact + '/check', { off: false });
    ok(!(await sol('GET', '/api/buddies')).data.buddies.some((b) => b.id === piaPact),
       'and once it is answered, it is simply gone for them');

    // A match request past its day lapses rather than waiting forever.
    store.db.prepare('UPDATE buddies SET expires_at = ? WHERE status = ? AND a_id = ?')
      .run(Date.now() - 1000, 'waiting', store.userByName('den').id);
    const lapsed = (await den('GET', '/api/buddies')).data.buddies.filter((b) => b.via === 'match')[0];
    eq(lapsed.status, 'lapsed', 'a match nobody answered before the day lapses');
    const den3 = await mk('den3', 'Denver');
    await verifyEmail(den3, 'den3@example.com'); await vet(den3, 'den3');
    r = await den3('POST', '/api/buddies', Object.assign({ via: 'match' },
      place('den-farm2', 'Another garden', ['gardening'], 'Denver')));
    eq(r.status, 201, 'a new gardener in Denver can ask');
    eq(r.data.status, 'waiting', 'and a lapsed request is never paired with anyone');

    // From the review, each reproduced before it was fixed.
    const xa = await mk('xan', 'Austin'), xb = await mk('xbo', 'Austin');
    await verifyEmail(xa, 'xan@example.com'); await verifyEmail(xb, 'xbo@example.com');
    await vet(xa, 'xan'); await vet(xb, 'xbo');
    const xaId = store.userByName('xan').id, xbId = store.userByName('xbo').id;
    const aus = (id) => place(id, 'Austin place ' + id, ['books'], 'Austin');
    r = await xa('POST', '/api/buddies', Object.assign({ via: 'invite' }, aus('a1')));
    await xb('POST', '/api/buddies/join', Object.assign({ token: r.data.token }, aus('b1')));
    const doneId = r.data.id;
    await xa('POST', '/api/buddies/' + doneId + '/checkin', { went: true });
    r = await xa('POST', '/api/buddies/' + doneId + '/checkin', { went: false });
    eq(r.status, 409, 'a check-in is said once; a miss gets a new day, not a rewrite');
    await xb('POST', '/api/buddies/' + doneId + '/checkin', { went: true });
    eq(store.liveBuddies(xaId), 0, 'a pact where both went no longer holds one of your three');

    r = await xa('POST', '/api/buddies/' + doneId + '/end');
    eq(r.status, 200, 'ending a finished pact works');
    r = await xb('POST', '/api/buddies/' + doneId + '/end');
    eq(r.status, 409, 'and a second end cannot rewrite who stepped back');
    eq(store.buddyById(doneId).ended_by, xaId, 'so it still says who did');
    ok(!store.selfieOf(xaId) && !store.selfieOf(xbId),
       'both went, so the selfies they showed each other are deleted');
    r = await xa('POST', '/api/buddies', Object.assign({ via: 'invite' }, aus('a9')));
    ok(r.status === 403 && r.data.needs.join() === 'selfie', 'and the next pact asks for a fresh one');
    await takeSelfie(xa); await takeSelfie(xb);

    const cid2 = store.createCircle({ name: 'Austin readers', city: 'Austin',
      blurb: 'People in Austin who read and want to talk about it.',
      question: 'What are you reading?', hostId: xaId, cap: 6, minTrust: 0, interests: ['books'] });
    store.addMember(cid2, xbId);
    store.addCircleMessage(cid2, xaId, 'Middlemarch, slowly.', 'chat');
    store.addCircleMessage(cid2, xbId, 'Something with dragons.', 'chat');
    r = await xa('POST', '/api/buddies', Object.assign({ via: 'circle', userId: xbId }, aus('a2')));
    eq(r.status, 201, 'an ask');
    ok(store.buddyById(r.data.id).expires_at > Date.now(), 'has a date it lapses on');
    await xb('POST', '/api/buddies/' + r.data.id + '/decline');
    r = await xa('POST', '/api/buddies', Object.assign({ via: 'circle', userId: xbId }, aus('a3')));
    eq(r.status, 403, 'and after a no, the same person cannot be asked again straight away');
    ok(!(await xa('GET', '/api/buddies/candidates')).data.people.some((p) => p.userId === xbId),
       'or offered as someone to ask');
    store.db.prepare("UPDATE buddies SET ended_at = ? WHERE status = 'declined' AND a_id = ?")
      .run(Date.now() - 31 * 86400000, xaId);
    r = await xa('POST', '/api/buddies', Object.assign({ via: 'circle', userId: xbId }, aus('a3')));
    eq(r.status, 201, 'a month later they can');
    store.db.prepare('UPDATE buddies SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, r.data.id);
    eq(store.liveBuddies(xaId), 0, 'an ask nobody answers lapses rather than holding a slot');
    eq(store.buddyById(r.data.id).status, 'lapsed', 'and says so');

    // What is held about you goes with you.
    const dump = (await pia('GET', '/api/me/export')).data;
    ok(Array.isArray(dump.buddies) && dump.buddies.length >= 1, 'pacts are in the export');
    ok(dump.buddyPromises.some((p) => p.org_name === 'Zenger Farm'), 'and what you promised');
  });

  await group('vetting a buddy (2026-12-14)', async () => {
    const mk = async (name, city) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city });
      await verifyEmail(c, name + '@example.com');
      return c;
    };
    const vic = await mk('vic', 'Tucson'), wes = await mk('wes', 'Tucson');
    const id = (n) => store.userByName(n).id;

    let r = await vic('GET', '/api/vetting');
    eq(r.status, 200, 'what vetting still needs can be read');
    eq(r.data.needs.match.join(), '', 'asking for a match needs nothing more once the email is confirmed');
    eq(r.data.needs.pair.join(), 'selfie,linkedin', 'being paired needs the two that prove a person');
    eq(r.data.needs.invite.join(), 'selfie,linkedin', 'an invite needs the two that prove a person');
    eq(r.data.bigFiveItems.length, 20, 'and the twenty questions come with it');
    eq(r.data.linkedinReady, true, 'LinkedIn sign-in is set up on this server');
    const headers = (await got('/api/health')).headers;
    ok(/camera=\(self\)/.test(headers.get('permissions-policy') || ''),
       'the camera is allowed on this origin, and only this one');

    // ---- LinkedIn ----
    r = await client().go('/api/vetting/linkedin/start');
    ok(/#vetting=signin$/.test(r.location), 'signed out, the start sends you to sign in');
    const s1 = await vic.go('/api/vetting/linkedin/start');
    eq(s1.status, 302, 'the start is a redirect');
    const to = new URL(s1.location);
    eq(to.origin + to.pathname, LI_URLS.authorizeUrl, 'to LinkedIn');
    eq(to.searchParams.get('scope'), 'openid profile', 'asking only for a name and a photo, not an email');
    eq(to.searchParams.get('client_id'), 'test-client', 'as this app');
    ok(vic.jar.has('li_flow'), 'and the browser gets a cookie of its own for the trip');
    const state = to.searchParams.get('state');
    ok(state && state.length >= 30, 'with a long random state');
    ok(!store.db.prepare('SELECT 1 FROM oauth_states WHERE state = ?').get(state),
       'kept only as a hash');

    // Someone else's browser bringing that state back is refused: this is
    // the attack the cookie is for.
    const mallory = await mk('mallory', 'Tucson');
    r = await mallory.go('/api/vetting/linkedin/callback?code=li-mallory&state=' + state);
    ok(/#vetting=linkedin-expired$/.test(r.location), 'a state from another browser links nothing');
    ok(!store.linkedinOf(id('mallory')) && !store.linkedinOf(id('vic')), 'on either account');
    r = await vic.go('/api/vetting/linkedin/callback?code=li-vic&state=' + state);
    ok(/linkedin-expired$/.test(r.location), 'and the state was spent by the attempt: single use');

    let s2 = await vic.go('/api/vetting/linkedin/start');
    let st = new URL(s2.location).searchParams.get('state');
    r = await vic.go('/api/vetting/linkedin/callback?error=user_cancelled_login&state=' + st);
    ok(/linkedin-cancelled$/.test(r.location), 'saying no on LinkedIn is a cancel, not an error');
    s2 = await vic.go('/api/vetting/linkedin/start');
    st = new URL(s2.location).searchParams.get('state');
    r = await vic.go('/api/vetting/linkedin/callback?code=li-broken&state=' + st);
    ok(/linkedin-failed$/.test(r.location), 'LinkedIn failing is said as a failure');
    r = await vic.go('/api/vetting/linkedin/callback?code=li-vic&state=made-up');
    ok(/linkedin-expired$/.test(r.location), 'a made-up state links nothing');

    const before = liCalls.length;
    ok(/linkedin-linked$/.test(await linkLinkedIn(vic, 'vic')), 'the round trip links the account');
    ok(liCalls.slice(before).some((u) => u === LI_URLS.tokenUrl) &&
       liCalls.slice(before).some((u) => u === LI_URLS.userinfoUrl), 'by exchanging the code on the server');
    const li = store.linkedinOf(id('vic'));
    eq(li.name, 'Vic Example', 'with the name LinkedIn has');
    ok(li.sub_hash.length === 64 && !/sub-vic/.test(li.sub_hash), 'and only a hash of its id');
    ok(li.photo && !Buffer.from(li.photo).includes(LI_PHOTO.subarray(0, 64)), 'its photo is encrypted at rest');
    let img = await vic.raw('/api/vetting/photo/linkedin');
    ok(img.status === 200 && img.bytes.equals(LI_PHOTO) && img.type === 'image/jpeg', 'and comes back whole to its owner');
    eq((await client().raw('/api/vetting/photo/linkedin')).status, 401, 'to nobody signed out');

    r = await linkLinkedIn(wes, 'vic');
    ok(/linkedin-taken$/.test(r), 'one LinkedIn account cannot vet two people here');
    ok(/linkedin-linked$/.test(await linkLinkedIn(wes, 'wes-elsewhere')), 'a photo from anywhere but LinkedIn');
    ok(!store.linkedinOf(id('wes')).photo, 'is not fetched or kept');
    r = await wes('POST', '/api/vetting/linkedin/unlink');
    ok(r.status === 200 && !r.data.linkedin, 'a link can be undone');
    await linkLinkedIn(wes, 'wes');

    // ---- the selfie ----
    const shot = (size) => 'data:image/jpeg;base64,' + jpeg(size || 3000).toString('base64');
    r = await vic('POST', '/api/vetting/selfie', { pose: 'three', image: shot() });
    eq(r.status, 409, 'no selfie without a pose asked for first');
    let pose = (await vic('POST', '/api/vetting/pose')).data.pose;
    ok(pose && pose.id && pose.text, 'a pose is picked by the server');
    const wrong = pose.id === 'three' ? 'thumb' : 'three';
    eq((await vic('POST', '/api/vetting/selfie', { pose: wrong, image: shot() })).status, 409,
       'a photo for some other pose is refused');
    eq((await vic('POST', '/api/vetting/selfie', { pose: pose.id, image: 'data:image/png;base64,iVBORw0KGgo=' })).status, 400,
       'so is anything but a JPEG');
    eq((await vic('POST', '/api/vetting/selfie', { pose: pose.id, image: shot(500) })).status, 400,
       'or something too small to be a photo');
    const notJpeg = Buffer.alloc(3000, 0x41);
    eq((await vic('POST', '/api/vetting/selfie', { pose: pose.id,
      image: 'data:image/jpeg;base64,' + notJpeg.toString('base64') })).status, 400,
       'or bytes that only claim to be one');
    r = await vic('POST', '/api/vetting/selfie', { pose: pose.id, image: shot() });
    eq(r.status, 200, 'the photo for the pose asked for is kept');
    eq(r.data.selfie.pose, pose.text, 'with the pose it was taken in');
    eq((await vic('POST', '/api/vetting/selfie', { pose: pose.id, image: shot() })).status, 409,
       'and the pose is spent: one photo each');
    const raw = store.selfieOf(id('vic')).image;
    ok(Buffer.from(raw)[0] !== 0xff || Buffer.from(raw)[1] !== 0xd8, 'the selfie is encrypted at rest');
    img = await vic.raw('/api/vetting/photo/selfie');
    ok(img.status === 200 && img.bytes.length === 3000 && img.bytes[0] === 0xff, 'and its owner can see it');
    store.db.prepare('UPDATE selfie_poses SET issued_at = ? WHERE user_id = ?').run(Date.now(), id('wes'));
    pose = (await wes('POST', '/api/vetting/pose')).data.pose;
    store.db.prepare('UPDATE selfie_poses SET issued_at = ? WHERE user_id = ?').run(Date.now() - 11 * 60000, id('wes'));
    eq((await wes('POST', '/api/vetting/selfie', { pose: pose.id, image: shot() })).status, 409,
       'a pose is only good for ten minutes');
    await takeSelfie(wes);

    // ---- the Big Five ----
    eq((await vic('POST', '/api/vetting/bigfive', { answers: [3, 3] })).status, 400, 'all twenty, or none');
    eq((await vic('POST', '/api/vetting/bigfive', { answers: new Array(20).fill(6) })).status, 400,
       'each from 1 to 5');
    eq((await vic('POST', '/api/vetting/bigfive', { answers: new Array(20).fill('3') })).status, 400,
       'as numbers');
    r = await vic('POST', '/api/vetting/bigfive', { answers: new Array(20).fill(5) });
    eq(r.status, 200, 'answered');
    const sc = r.data.bigFive.scores;
    // All fives: two positive and two reverse-keyed items per trait, except
    // imagination, which has one positive and three reversed.
    ok(sc.e === 3 && sc.a === 3 && sc.c === 3 && sc.n === 3 && sc.o === 2,
       'reverse-keyed items are scored the other way (' + JSON.stringify(sc) + ')');

    // ---- matching on it ----
    // Three people already waiting in Boise, all vetted, with different
    // answers, and nothing in common with each other. The newcomer shares
    // an interest with all three and answers like the middle one, who is
    // matched ahead of the one who has waited longest.
    const ans = (v) => new Array(20).fill(v);
    const boise = [];
    const likes = { bo1: 'gardening', bo2: 'books', bo3: 'music' };
    for (const [n, v] of [['bo1', 1], ['bo2', 4], ['bo3', 2]]) {
      const c = await mk(n, 'Boise');
      await vet(c, n, ans(v));
      boise.push(c);
      r = await c('POST', '/api/buddies', { via: 'match', orgId: 'boi-' + n, orgName: 'Boise garden ' + n,
        cityName: 'Boise', interests: [likes[n]], due: Date.now() + 5 * 86400000,
        plan: 'Saturday at ten, cycling over from home after breakfast.' });
      eq(r.data.status, 'waiting', n + ' waits');
    }
    const bo4 = await mk('bo4', 'Boise');
    await vet(bo4, 'bo4', ans(4));
    r = await bo4('POST', '/api/buddies', { via: 'match', orgId: 'boi-4', orgName: 'Boise garden four',
      cityName: 'Boise', interests: ['gardening', 'books', 'music'], due: Date.now() + 5 * 86400000,
      plan: 'Saturday at ten, cycling over from home after breakfast.' });
    eq(r.data.status, 'active', 'the newcomer is paired');
    const pact = store.buddyById(r.data.id);
    eq(pact.a_id, id('bo2'), 'with the waiter whose Big Five is nearest, not the longest waiting');

    // ---- what a buddy sees ----
    const v4 = (await bo4('GET', '/api/buddies')).data.buddies.filter((b) => b.id === pact.id)[0];
    eq(v4.vet.linkedin.name, 'Bo2 Example', 'a buddy sees the LinkedIn name');
    ok(v4.vet.selfie && v4.vet.selfie.pose, 'and that there is a selfie, and the pose it was asked for');
    ok(!('scores' in v4.vet) && !JSON.stringify(v4).includes('"e":'), 'but nothing of the Big Five');
    img = await bo4.raw('/api/buddies/' + pact.id + '/photo/selfie');
    ok(img.status === 200 && img.bytes[0] === 0xff, 'the selfie, to the buddy');
    img = await bo4.raw('/api/buddies/' + pact.id + '/photo/linkedin');
    ok(img.status === 200 && img.bytes.equals(LI_PHOTO), 'and the LinkedIn photo beside it');
    eq((await boise[0].raw('/api/buddies/' + pact.id + '/photo/selfie')).status, 404, 'to nobody else');
    ok(store.selfieOf(id('bo2')).used === 1, 'a selfie a buddy has seen is marked as seen');
    eq((await boise[0].raw('/api/buddies/' + store.buddiesFor(id('bo1'))[0].id + '/photo/selfie')).status, 404,
       'and while nobody is paired, there is nobody to see one');

    // An ask: the person asked sees nothing of the asker's photos until yes.
    const cid = store.createCircle({ name: 'Tucson walkers', city: 'Tucson',
      blurb: 'People in Tucson who walk and want company for it.',
      question: 'Where do you walk?', hostId: id('vic'), cap: 6, minTrust: 0, interests: ['hiking'] });
    store.addMember(cid, id('wes'));
    store.addCircleMessage(cid, id('vic'), 'Sabino Canyon, early.', 'chat');
    store.addCircleMessage(cid, id('wes'), 'Tumamoc Hill.', 'chat');
    const tuc = (o) => ({ orgId: 'tuc-' + o, orgName: 'Tucson walk ' + o, cityName: 'Tucson',
      interests: ['hiking'], due: Date.now() + 3 * 86400000,
      plan: 'Sunday at seven, driving to the trailhead with water.' });
    r = await vic('POST', '/api/buddies', Object.assign({ via: 'circle', userId: id('wes') }, tuc('v')));
    eq(r.status, 201, 'a vetted person can ask');
    const ask = r.data.id;
    eq((await wes.raw('/api/buddies/' + ask + '/photo/selfie')).status, 404, 'an ask shows no photo before yes');
    await wes('POST', '/api/vetting/linkedin/unlink');
    r = await wes('POST', '/api/buddies/' + ask + '/accept', tuc('w'));
    ok(r.status === 403 && r.data.needs.join() === 'linkedin', 'saying yes needs vetting too');
    await linkLinkedIn(wes, 'wes');
    eq((await wes('POST', '/api/buddies/' + ask + '/accept', tuc('w'))).status, 200, 'and then it is a pact');
    eq((await wes.raw('/api/buddies/' + ask + '/photo/selfie')).status, 200, 'with the photos shown both ways');

    // ---- after the day: the private question ----
    let mine = (await vic('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0];
    eq(mine.check, null, 'nothing is asked before the day');
    eq((await vic('POST', '/api/buddies/' + ask + '/check', { off: true })).status, 409, 'and cannot be answered');
    store.db.prepare('UPDATE buddy_sides SET due = ? WHERE buddy_id = ?').run(Date.now() - 3600000, ask);
    mine = (await vic('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0];
    ok(mine.check && !mine.check.answered, 'once the day has gone, it is asked');
    eq((await vic('POST', '/api/buddies/' + ask + '/check', {})).status, 400, 'an answer is yes or no');
    r = await vic('POST', '/api/buddies/' + ask + '/check', { off: true, note: 'Asked for my address.' });
    eq(r.status, 200, 'saying something felt off');
    const rep = store.openReports().filter((x) => x.reason === 'buddy-concern' && x.reported_id === id('wes'))[0];
    ok(rep && /Asked for my address/.test(rep.detail) && rep.detail.indexOf('[buddy pact ' + ask + ']') !== -1,
       'reaches moderators as a report, with the pact it was about');
    eq((await vic('POST', '/api/buddies/' + ask + '/check', { off: false })).status, 409, 'once only');
    const theirs = JSON.stringify((await wes('GET', '/api/buddies')).data);
    ok(!/address|concern|"off"/.test(theirs), 'and the other person is never shown it');
    eq((await wes('GET', '/api/vetting')).data.paused, false, 'one person saying so does not pause anyone');

    // A second person, from a different pact, says the same: paused.
    const yan = await mk('yan', 'Tucson');
    await vet(yan, 'yan');
    r = await yan('POST', '/api/buddies', Object.assign({ via: 'invite' }, tuc('y')));
    await wes('POST', '/api/buddies/join', Object.assign({ token: r.data.token }, tuc('w2')));
    store.db.prepare('UPDATE buddy_sides SET due = ? WHERE buddy_id = ?').run(Date.now() - 3600000, r.data.id);
    await yan('POST', '/api/buddies/' + r.data.id + '/check', { off: true });
    eq((await wes('GET', '/api/vetting')).data.paused, true, 'two people from two pacts pause buddies');
    r = await wes('POST', '/api/buddies', Object.assign({ via: 'invite' }, tuc('w3')));
    ok(r.status === 403 && r.data.paused && !/vic|yan/.test(r.data.error), 'without saying who raised it');
    ok(!store.isBlocked(id('wes'), id('vic')), 'and without blocking anybody on their behalf');
    store.openReports().filter((x) => x.reason === 'buddy-concern' && x.reported_id === id('wes'))
      .forEach((x) => store.resolveReport(x.id, 'Talked to both. Fine.'));
    eq((await wes('GET', '/api/vetting')).data.paused, false, 'a moderator looking lifts it');

    // ---- the selfie's life ----
    await vic('POST', '/api/buddies', Object.assign({ via: 'invite' }, tuc('v2')));
    await vic('POST', '/api/buddies/' + ask + '/end');
    ok(store.selfieOf(id('vic')), 'a selfie is kept while another pact of yours is live');
    const cfree = await mk('cfree', 'Tucson');
    await vet(cfree, 'cfree');
    r = await cfree('POST', '/api/buddies', Object.assign({ via: 'invite' }, tuc('c')));
    await cfree('POST', '/api/buddies/' + r.data.id + '/end');
    ok(store.selfieOf(id('cfree')), 'one nobody was shown stays, to start another with');
    store.db.prepare('UPDATE selfies SET taken_at = ? WHERE user_id = ?').run(Date.now() - 31 * 86400000, id('cfree'));
    r = await cfree('POST', '/api/buddies', Object.assign({ via: 'invite' }, tuc('c2')));
    ok(r.status === 403 && r.data.needs.join() === 'selfie', 'a selfie over thirty days old is not current');
    store.prune();
    ok(!store.selfieOf(id('cfree')), 'and is deleted');
    eq((await cfree('POST', '/api/vetting/selfie/delete')).status, 200, 'deleting your own is always allowed');

    // ---- the development stand-in ----
    let threw = false;
    try { createApp({ file: path.join(tmp, 'fake.db'), secure: true, linkedin: { fake: true } }); }
    catch (e) { threw = /development/.test(e.message); }
    ok(threw, 'the LinkedIn stand-in refuses to run over TLS');

    // ---- export and deletion ----
    const dump = (await vic('GET', '/api/me/export')).data;
    ok(dump.linkedin.length === 1 && dump.linkedin[0].name === 'Vic Example', 'the export lists the LinkedIn link');
    ok(dump.selfie.length === 1 && dump.bigFive.length === 1, 'the selfie and the Big Five answers');
    ok(dump.buddyChecks.length === 1 && dump.buddyChecks[0].off === 1, 'and the private answers you gave');
    await vic('DELETE', '/api/me', { password: 'longenough1' });
    const vicGone = !store.db.prepare(`SELECT 1 FROM linkedin_links l JOIN selfies s USING (user_id)
      JOIN big_five b USING (user_id) WHERE l.name = 'Vic Example'`).get();
    ok(vicGone, 'deleting the account deletes all of it');
  });

  // A fresh reviewer read the vetting change and reproduced each of these
  // against the code as it was. Each is pinned here so it stays fixed.
  await group('vetting: what a fresh review found (2026-12-14)', async () => {
    const mk = async (name) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city: 'Reno' });
      await verifyEmail(c, name + '@example.com');
      return c;
    };
    const id = (n) => store.userByName(n).id;
    const reno = (o, days) => ({ orgId: 'reno-' + o, orgName: 'Reno walk ' + o, cityName: 'Reno',
      interests: ['hiking'], due: Date.now() + (days || 3) * 86400000,
      plan: 'Sunday at seven, driving to the trailhead with water.' });
    const pair = async (from, to, tag, days) => {
      const r = await from('POST', '/api/buddies', Object.assign({ via: 'invite' }, reno(tag, days)));
      const j = await to('POST', '/api/buddies/join', Object.assign({ token: r.data.token }, reno(tag + 'j', days)));
      return { id: r.data.id, status: j.status, data: j.data };
    };
    const daysGone = (pact) => store.db.prepare('UPDATE buddy_sides SET due = ? WHERE buddy_id = ?')
      .run(Date.now() - 3600000, pact);
    const view = async (c, pact) => (await c('GET', '/api/buddies')).data.buddies.filter((b) => b.id === pact)[0];

    const ra = await mk('rna'), rb = await mk('rnb'), rc = await mk('rnc'), rd = await mk('rnd');
    for (const [c, n] of [[ra, 'rna'], [rb, 'rnb'], [rc, 'rnc'], [rd, 'rnd']]) await vet(c, n);

    // ---- 1. a pause comes only from the question after a real pact ----
    let r = await rc('POST', '/api/reports', { userId: id('rna'), reason: 'buddy-concern' });
    eq(r.status, 400, 'the ordinary report route cannot file a buddy concern');
    store.report(id('rnc'), id('rna'), 'buddy-concern', 'filed some other way');
    store.report(id('rnd'), id('rna'), 'buddy-concern', 'and again');
    eq((await ra('GET', '/api/vetting')).data.paused, false,
       'two concerns with no pact behind them pause nobody');
    store.openReports().filter((x) => x.reported_id === id('rna')).forEach((x) => store.resolveReport(x.id, 'test'));

    // ---- 4. the question does not open on one person's say-so ----
    let p = await pair(rb, ra, 'q', 20);
    eq(p.status, 200, 'paired, with the days three weeks out');
    await rb('POST', '/api/buddies/' + p.id + '/checkin', { went: true });
    eq((await view(rb, p.id)).check, null, 'saying you went, alone, does not open the question');
    eq((await rb('POST', '/api/buddies/' + p.id + '/check', { off: true })).status, 409, 'nor can it be answered');
    await ra('POST', '/api/buddies/' + p.id + '/checkin', { went: true });
    ok((await view(rb, p.id)).check, 'once both have said, it is asked');

    // ---- 2. a finished pact stops showing the other person's photos ----
    eq((await rb.raw('/api/buddies/' + p.id + '/photo/selfie')).status, 404, 'both went: no selfie any more');
    eq((await rb.raw('/api/buddies/' + p.id + '/photo/linkedin')).status, 404, 'nor the LinkedIn photo');
    eq((await view(rb, p.id)).vet, null, 'nor who they are');
    await takeSelfie(ra);
    eq((await rb.raw('/api/buddies/' + p.id + '/photo/selfie')).status, 404,
       'so a new selfie, taken for somebody else, is not seen through the old pact');

    // ---- 4b. a pact stepped back from before the days never asks ----
    p = await pair(rc, rd, 'e', 10);
    await rc('POST', '/api/buddies/' + p.id + '/end');
    daysGone(p.id);      // the days pass, and the step back was before them
    store.db.prepare('UPDATE buddies SET ended_at = ? WHERE id = ?').run(Date.now() - 2 * 3600000, p.id);
    eq((await rc('POST', '/api/buddies/' + p.id + '/check', { off: true })).status, 409,
       'ended before the days: no question to answer later');
    ok(!store.selfieOf(id('rnc')), 'and the selfie that pact showed is gone with it');
    await takeSelfie(rc); await takeSelfie(rd);

    // ---- 6. a selfie retaken during a pact goes when that pact does ----
    p = await pair(rc, rd, 'r');
    await takeSelfie(rd);
    eq(store.selfieOf(id('rnd')).used, 1, 'a selfie taken while paired counts as seen');
    await rd('POST', '/api/buddies/' + p.id + '/end');
    ok(!store.selfieOf(id('rnd')), 'and is deleted when the pact ends');
    await takeSelfie(rd); await takeSelfie(rc);

    // ---- 5. the person on the other side is checked when pairing ----
    r = await rc('POST', '/api/buddies', Object.assign({ via: 'invite' }, reno('u')));
    await rc('POST', '/api/vetting/selfie/delete');
    r = await rd('POST', '/api/buddies/join', Object.assign({ token: r.data.token }, reno('uj')));
    eq(r.status, 409, 'an invite from someone who has since deleted their selfie cannot be joined');
    await takeSelfie(rc);

    // ---- 7. a waiter's selfie has to be fresh to be matched ----
    const re = await mk('rne'), rf = await mk('rnf');
    await vet(re, 'rne'); await vet(rf, 'rnf');
    r = await re('POST', '/api/buddies', Object.assign({ via: 'match' }, reno('m'), { interests: ['gardening'] }));
    eq(r.data.status, 'waiting', 'a waiter');
    store.db.prepare('UPDATE selfies SET taken_at = ? WHERE user_id = ?').run(Date.now() - 31 * 86400000, id('rne'));
    r = await rf('POST', '/api/buddies', Object.assign({ via: 'match' }, reno('m2'), { interests: ['gardening'] }));
    eq(r.data.status, 'waiting', 'whose selfie has gone stale is not matched');

    // ---- 3. a LinkedIn cannot hop between accounts, or out of a pause ----
    eq((await ra('POST', '/api/vetting/linkedin/unlink')).status, 200, 'unlinking');
    const rg = await mk('rng');
    ok(/linkedin-taken$/.test(await linkLinkedIn(rg, 'rna')), 'that LinkedIn cannot vet another account for a month');
    ok(/linkedin-linked$/.test(await linkLinkedIn(ra, 'rna')), 'though its own account can link it again');
    // Paused, through two real pacts, then let go of it.
    await takeSelfie(rb);
    for (const [c, tag] of [[rb, 'p1'], [rc, 'p2']]) {
      p = await pair(c, ra, tag);
      daysGone(p.id);
      await c('POST', '/api/buddies/' + p.id + '/check', { off: true, note: 'x'.repeat(1000) });
    }
    eq((await ra('GET', '/api/vetting')).data.paused, true, 'two concerns from real pacts pause');
    const rep = store.openReports().filter((x) => x.reported_id === id('rna') && x.reason === 'buddy-concern')[0];
    ok(rep.detail.indexOf('[buddy pact') === 0, 'a long note still carries the pact it was about');
    await ra('POST', '/api/vetting/linkedin/unlink');
    store.db.prepare('UPDATE linkedin_released SET released_at = ?').run(Date.now() - 40 * 86400000);
    ok(/linkedin-taken$/.test(await linkLinkedIn(rg, 'rna')), 'a paused person\'s LinkedIn stays held past the month');
    await ra('DELETE', '/api/me', { password: 'longenough1' });
    ok(/linkedin-taken$/.test(await linkLinkedIn(rg, 'rna')), 'deleting the account does not free it either');
    ok(/linkedin-linked$/.test(await linkLinkedIn(rg, 'rng')), 'while their own links as usual');

    // ---- 10. signing out drops a sign-in in progress ----
    await rb.go('/api/vetting/linkedin/start');
    ok(store.db.prepare('SELECT 1 FROM oauth_states WHERE user_id = ?').get(id('rnb')), 'a sign-in under way');
    await rb('POST', '/api/logout');
    ok(!store.db.prepare('SELECT 1 FROM oauth_states WHERE user_id = ?').get(id('rnb')),
       'is dropped on signing out, so the next person on this browser cannot finish it');
  });

  await group('one outing: checks asked for once you are waiting (2026-12-15)', async () => {
    const mk = async (name) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city: 'Fresno' });
      await verifyEmail(c, name + '@example.com');
      return c;
    };
    const una = await mk('una'), vik = await mk('vik'), xan = await mk('oxo');
    const soon = Date.now() + 4 * 86400000;
    const side = (orgId, interests) => ({ orgId, orgName: 'Place ' + orgId, cityName: 'Fresno', interests, due: soon,
      plan: 'Saturday 9am, cycling over straight after breakfast.' });

    // Una asks before doing any checks: accepted, and waiting.
    let r = await una('POST', '/api/buddies', Object.assign({ via: 'match' }, side('fr-farm', ['gardening'])));
    eq(r.status, 201, 'asking to be matched no longer waits on the checks');
    eq(r.data.status, 'waiting', 'it waits');
    const unaPact = r.data.id;

    // Vik is checked and asks for the same kind of thing: not paired with
    // someone unchecked, however long they have waited.
    await vet(vik, 'vik');
    r = await vik('POST', '/api/buddies', Object.assign({ via: 'match' }, side('fr-garden', ['gardening'])));
    eq(r.data.status, 'waiting', 'nobody is paired with someone who has not done the checks');
    const vikPact = r.data.id;
    let mine = (await una('GET', '/api/buddies')).data;
    eq(mine.buddies.filter((b) => b.id === unaPact)[0].nearby, 1, 'the one waiting is told somebody checked fits');
    ok(!mine.buddies.filter((b) => b.id === unaPact)[0].them, 'but not who');
    eq(mine.vetting.needs.pair.join(), 'selfie,linkedin', 'and what stands between them');
    eq((await vik('GET', '/api/buddies')).data.buddies.filter((b) => b.id === vikPact)[0].nearby, 0,
       'the checked one is not told about the unchecked one');

    // Una links LinkedIn: still one to go.
    await linkLinkedIn(una, 'una');
    eq((await vik('GET', '/api/buddies')).data.buddies.filter((b) => b.id === vikPact)[0].status, 'waiting',
       'half the checks pair nobody');
    // The selfie finishes them, and pairs them on the spot.
    await takeSelfie(una);
    mine = (await una('GET', '/api/buddies')).data;
    const live = mine.buddies.filter((b) => b.status === 'active');
    eq(live.length, 1, 'finishing the checks pairs the match that was waiting');
    eq(live[0].id, vikPact, 'into the pact of the person who was waiting for one');
    eq(live[0].them.display, 'vik', 'and now says who');
    eq(live[0].mine.orgName, 'Place fr-farm', 'keeping her own place');
    ok(!mine.buddies.some((b) => b.id === unaPact), 'her own waiting pact is folded away');
    ok(!store.buddyById(unaPact), 'not left behind in the database');
    const vikSees = (await vik('GET', '/api/buddies')).data.buddies.filter((b) => b.id === vikPact)[0];
    eq(vikSees.them.display, 'una', 'vik sees her too');
    eq(vikSees.theirs.plan, 'Saturday 9am, cycling over straight after breakfast.', 'with her plan');

    // Xan, checked but with no Big Five, is still matched: it only ranks.
    await linkLinkedIn(xan, 'oxo'); await takeSelfie(xan);
    r = await xan('POST', '/api/buddies', Object.assign({ via: 'match' }, side('fr-run', ['running'])));
    eq(r.status, 201, 'the twenty questions are optional for a match');
    // Inviting still needs the checks first, because a friend sees you at once.
    const yan = await mk('oyo');
    r = await yan('POST', '/api/buddies', Object.assign({ via: 'invite' }, side('fr-x', ['running'])));
    eq(r.status, 403, 'an invite link still waits on the checks');

    // Two checked people kept apart by a block, both waiting. Lifting the
    // block is not an event pairing listens for, so a load has to notice.
    const ada = await mk('oza'), ben = await mk('ozb');
    await vet(ada, 'oza'); await vet(ben, 'ozb');
    const benId = store.userByName('ozb').id;
    await ada('POST', '/api/blocks', { userId: benId });
    const adaPact = (await ada('POST', '/api/buddies', Object.assign({ via: 'match' }, side('fr-pot', ['books'])))).data.id;
    r = await ben('POST', '/api/buddies', Object.assign({ via: 'match' }, side('fr-read', ['books'])));
    eq(r.data.status, 'waiting', 'a block keeps two checked people apart');
    eq((await ada('GET', '/api/buddies')).data.buddies.filter((b) => b.id === adaPact)[0].nearby, 0,
       'and nobody is said to be nearby');
    await ada('DELETE', '/api/blocks/' + benId);
    const after = (await ben('GET', '/api/buddies')).data.buddies.filter((b) => b.status === 'active');
    eq(after.length, 1, 'once the block is lifted, the next load pairs them');
    eq(after[0].them.display, 'oza', 'with each other');
    eq((await ada('GET', '/api/buddies')).data.buddies.filter((b) => b.status === 'waiting').length, 0,
       'and nothing is left waiting');
    ok(store.buddySides(after[0].id).length === 2, 'one pact, two sides');
  });

  await group('a local welcomer: offered on You, asked from the sheet (2026-12-15)', async () => {
    const mk = async (name, city) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city: city || 'Tulsa' });
      await verifyEmail(c, name + '@example.com');
      return c;
    };
    const soon = Date.now() + 4 * 86400000;
    const side = (orgId, interests, city) => ({ orgId, orgName: 'Place ' + orgId, cityName: city || 'Tulsa', interests,
      due: soon, plan: 'Saturday 10am, walking over after a late breakfast.' });

    // Offering: your word on the year, and the same checks as any buddy.
    const wen = await mk('owen');
    let r = await wen('PATCH', '/api/me', { welcomer: true });
    eq(r.status, 400, 'offering needs you to say you have lived there a year or more');
    r = await wen('PATCH', '/api/me', { welcomer: true, yearHere: true });
    eq(r.status, 403, 'and the checks first, since a stranger is meeting you');
    await vet(wen, 'owen');
    r = await wen('PATCH', '/api/me', { welcomer: true, yearHere: true });
    eq(r.status, 200, 'then it is on');
    eq(r.data.user.welcomer, true, 'and says so');
    const homeless = await mk('ohno', ' ');
    await vet(homeless, 'ohno');
    r = await homeless('PATCH', '/api/me', { welcomer: true, yearHere: true });
    eq(r.status, 400, 'nobody can welcome people to nowhere');
    eq((await wen('GET', '/api/buddies')).data.welcomer.on, true, 'the buddy list knows it too');
    eq((await wen('GET', '/api/me/export')).data.account.welcomer !== null, true, 'and the export lists it');

    // A newcomer is told whether, never who or how many.
    const nia = await mk('onia');
    eq((await nia('GET', '/api/buddies/local?city=Tulsa')).data.free, true, 'someone is free in Tulsa');
    eq((await nia('GET', '/api/buddies/local?city=Fargo')).data.free, false, 'nobody in Fargo');
    eq((await nia('GET', '/api/buddies/local?city=' + encodeURIComponent('tulsa, OK'))).data.free, true,
       'a state after a comma is the same city');
    ok(!('count' in (await nia('GET', '/api/buddies/local?city=Tulsa')).data), 'and nothing about how many');
    eq((await client()('GET', '/api/buddies/local?city=Tulsa')).status, 401, 'nor to anyone signed out');

    // Asking needs the checks, like asking anyone you have not met.
    r = await nia('POST', '/api/buddies', Object.assign({ via: 'local' }, side('tu-walk', ['outdoors'])));
    eq(r.status, 403, 'a newcomer does the checks before asking a stranger along');
    await vet(nia, 'onia');
    r = await nia('POST', '/api/buddies', Object.assign({ via: 'local' }, side('tu-walk', ['outdoors'])));
    eq(r.status, 201, 'then the ask goes out');
    eq(r.data.status, 'asked', 'and waits on the welcomer');
    const ask = r.data.id;
    let seen = (await nia('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0];
    eq(seen.via, 'local', 'as a local welcome');
    ok(!seen.them, 'without saying who it went to');
    const wenSees = (await wen('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0];
    ok(wenSees && wenSees.asksMe, 'the welcomer is asked');
    eq(wenSees.them.display, 'onia', 'and sees who is asking');
    eq(wenSees.theirs.plan, 'Saturday 10am, walking over after a late breakfast.', 'and their plan');

    // A yes pairs them, as a circle ask does, and only then the name.
    r = await wen('POST', '/api/buddies/' + ask + '/accept', { orgId: 'tu-walk', orgName: 'Place tu-walk', cityName: 'Tulsa',
      due: soon, plan: 'Meeting her at the trailhead, coffee in hand, at ten.' });
    eq(r.status, 200, 'the welcomer says yes');
    seen = (await nia('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0];
    eq(seen.status, 'active', 'and they are paired');
    eq(seen.them.display, 'owen', 'and now the newcomer knows who');

    // Two at once at most; a third newcomer is told nobody is free.
    const ola = await mk('oola'), oma = await mk('ooma');
    await vet(ola, 'oola'); await vet(oma, 'ooma');
    r = await ola('POST', '/api/buddies', Object.assign({ via: 'local' }, side('tu-a', ['books'])));
    eq(r.status, 201, 'a second newcomer can ask');
    const olaLocal = () => ola('GET', '/api/me/export').then((x) => x.data.buddies.filter((b) => b.via === 'local')[0]);
    eq((await olaLocal()).other, null, 'their export does not name the local before a yes either');
    eq((await oma('GET', '/api/buddies/local?city=Tulsa')).data.free, false, 'two is the most one welcomer takes on');
    r = await oma('POST', '/api/buddies', Object.assign({ via: 'local' }, side('tu-b', ['books'])));
    eq(r.status, 409, 'so a third is turned away');
    ok(r.data.noLocal, 'with a reason the sheet can show');
    ok(/Someone nearby/.test(r.data.error), 'and the other ways named');

    // A no frees the slot, and the same two are not put together again.
    const second = (await wen('GET', '/api/buddies')).data.buddies.filter((b) => b.asksMe)[0];
    await wen('POST', '/api/buddies/' + second.id + '/decline');
    eq((await oma('GET', '/api/buddies/local?city=Tulsa')).data.free, true, 'a no frees a place');
    eq((await ola('GET', '/api/buddies/local?city=Tulsa')).data.free, false, 'but not for the one just turned down');
    eq((await olaLocal()).other, null, 'nor after a no');
    eq((await nia('GET', '/api/me/export')).data.buddies.filter((b) => b.via === 'local')[0].other, 'owen',
       'while the newcomer who was said yes to sees the name there too');

    // Stopping is one tap, and nobody new is sent.
    await wen('PATCH', '/api/me', { welcomer: false });
    eq((await oma('GET', '/api/buddies/local?city=Tulsa')).data.free, false, 'someone who stopped is asked no more');
    eq((await wen('GET', '/api/buddies')).data.buddies.filter((b) => b.id === ask)[0].status, 'active',
       'and the newcomer already going with them keeps them');

    // Cities are typed freely: a welcomer in Oakland is in the Bay Area.
    const bay = await mk('obay', 'Oakland');
    await vet(bay, 'obay');
    eq((await bay('PATCH', '/api/me', { welcomer: true, yearHere: true })).status, 200, 'someone in Oakland offers');
    eq((await oma('GET', '/api/buddies/local?city=' + encodeURIComponent('San Francisco Bay Area'))).data.free, true,
       'and is free for a place in the San Francisco Bay Area');
    eq((await oma('GET', '/api/buddies/local?city=Seattle')).data.free, false, 'but not in Seattle');
    let wl = (await bay('GET', '/api/buddies')).data.welcomer;
    eq(wl.findable, true, 'their card knows they can be asked');
    eq(wl.city, 'Oakland', 'and where');
    store.deleteSelfie(store.userByName('obay').id);
    wl = (await bay('GET', '/api/buddies')).data.welcomer;
    eq(wl.on, true, 'a selfie ageing out leaves the offer on');
    eq(wl.findable, false, 'but says nobody can be sent, so the card can say why');
    eq((await oma('GET', '/api/buddies/local?city=Oakland')).data.free, false, 'and nobody is');
    await vet(bay, 'obay');
    eq((await bay('PATCH', '/api/me', { city: 'Berkeley' })).data.user.welcomer, true, 'a move within the city keeps it');
    eq((await bay('PATCH', '/api/me', { city: 'Fargo' })).data.user.welcomer, false,
       'a move to another city ends it: a year there is not a year here');
    eq((await bay('PATCH', '/api/me', { city: 'Fargo', welcomer: true })).status, 400, 'and it takes the year again');
    eq((await bay('PATCH', '/api/me', { welcomer: true, yearHere: true })).data.user.welcomer, true, 'which can be given');
    eq((await bay('PATCH', '/api/me', { city: '' })).data.user.welcomer, false, 'and blanking the city ends it too');

    // Whether anyone is free is asked once per sheet, not round every town.
    const probe = await mk('oprobe');
    let last;
    for (let i = 0; i < 31; i++) last = await probe('GET', '/api/buddies/local?city=Town' + i);
    eq(last.status, 429, 'thirty cities an hour is the most');
  });

  await group('taking your account with you, and ending it', async () => {
    // privacy.html has always listed what this server holds and then told
    // people to ask whoever runs it to delete the account. That was the one
    // promise on the page the code did not keep.
    const leaver = client(), stays = client();
    await leaver('POST', '/api/signup', {
      username: 'leaver', password: 'longenough1', ageOk: true, city: 'Austin',
      bio: 'Here for a while and now leaving, which is the thing being tested.'
    });
    await stays('POST', '/api/signup', { username: 'stays', password: 'longenough1', ageOk: true, city: 'Austin' });
    await leaver('PATCH', '/api/me', { interests: [{ id: 'books', visible: true }] });
    await verifyEmail(leaver, 'leaver@example.com');

    const dump = await leaver('GET', '/api/me/export');
    eq(dump.status, 200, 'everything held about you can be downloaded');
    eq(dump.data.account.username, 'leaver', 'and it is about you');
    eq(dump.data.account.email, 'leaver@example.com', 'with the address you added');
    ok(Array.isArray(dump.data.interests) && dump.data.interests.length === 1,
       'and the interests you picked');
    ['connections', 'messages', 'circles', 'circleMessages', 'applications',
     'vouchesGiven', 'rsvps', 'buddies', 'buddyPromises', 'linkedin', 'selfie', 'bigFive', 'buddyChecks',
     'blocks', 'reportsMade'].forEach((k) => {
      ok(Array.isArray(dump.data[k]), 'the export has a ' + k + ' section');
    });
    const out = await fetch(base + '/api/me/export');
    eq(out.status, 401, 'and it is not public');

    // A hosted circle with other people in it is not the host's to delete.
    const lid = store.userByName('leaver').id;
    const sid2 = store.userByName('stays').id;
    const kept = store.createCircle({
      name: 'Outliving its host', city: 'Austin',
      blurb: 'A circle whose host is about to delete their account, with somebody else still in it.',
      question: 'What brings you?', hostId: lid, cap: 6, minTrust: 0, interests: ['books']
    });
    store.addMember(kept, sid2);
    store.addCircleMessage(kept, lid, 'Something the host said, which other people replied to.', 'chat');
    const alone = store.createCircle({
      name: 'Just me', city: 'Austin',
      blurb: 'A circle with nobody in it but the host, which goes when the host goes.',
      question: 'What brings you?', hostId: lid, cap: 6, minTrust: 0, interests: ['books']
    });

    const wrongPw = await leaver('DELETE', '/api/me', { password: 'not the password' });
    eq(wrongPw.status, 403, 'deleting takes the password, not just the cookie');
    ok(!!store.userByName('leaver'), 'and the account is still there');

    const gone = await leaver('DELETE', '/api/me', { password: 'longenough1' });
    eq(gone.status, 200, 'with the password, the account goes');
    eq(gone.data.handedOver, 1, 'a circle with other people in it is handed on');
    eq(gone.data.circlesRemoved, 1, 'and one that was only you goes with you');
    ok(!store.userByName('leaver'), 'the user row is gone');
    ok(!!store.circleById(kept), 'the circle other people were in survives');
    eq(store.circleById(kept).host_id, sid2, 'hosted by whoever had been there longest');
    ok(!store.circleById(alone), 'and the empty one does not');

    // The conversation stays where other people replied to it, with the name
    // off it: circle_messages.sender_id is ON DELETE SET NULL, deliberately.
    const left = store.circleMessages(kept, 0).filter((m) => m.kind === 'chat');
    ok(left.length >= 1, 'what was said in the circle is still there');
    ok(left.every((m) => m.sender_id === null || m.sender_id !== lid),
       'with the departed account no longer attached to it');

    const after = await leaver('GET', '/api/me');
    ok(!after.data.user, 'and the session does not outlive the account');
  });

  await group('reporting a listing, privately (2026-12-31)', async () => {
    const got = [], lines = [];
    let broken = false;
    const start = (opts) => new Promise((resolve) => {
      const a = createApp(Object.assign({ file: path.join(tmp, `reports-${got.length}-${Math.random()}.db`),
        log: (l) => lines.push(l),
        mailer: { transport: 'capture', async sendVerification() {},
          async sendListingReport(m) { if (broken) throw new Error('secret detail'); got.push(m); } } }, opts));
      a.server.listen(0, '127.0.0.1', () => resolve({ a, at: `http://127.0.0.1:${a.server.address().port}` }));
    });
    const say = async (at, body, headers) => {
      const r = await fetch(at + '/api/listing-reports', { method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body) });
      return { status: r.status, text: await r.text() };
    };
    const org = globalThis.FYC.allOrgs()[0];
    const on = await start({ reportTo: 'owner@example.org', limits: { listingReportsPerIpPerDay: 3 } });
    const me = await (await fetch(on.at + '/api/me')).text();
    ok(/"listingReports":true/.test(me) && !/owner@/.test(me), 'the page learns reports are on, not whose inbox it is');
    const first = await say(on.at, { listing: org.id, text: ' It closed. ' });
    eq(first.status, 202, 'no account is needed');
    ok(!/owner@/.test(first.text), 'and the answer does not name the inbox');
    eq(got[0].to, 'owner@example.org', 'it goes to the operator');
    eq(got[0].text, 'It closed.', 'with what was typed');
    ok(got[0].listing.indexOf(org.name) !== -1 && got[0].url === org.url, 'and the listing, from our own data');
    eq((await say(on.at, { listing: 'made-up', text: 'x' })).status, 400, 'a listing that does not exist is refused');
    eq((await say(on.at, { listing: org.id, text: '  ' })).status, 400, 'so is an empty report');
    eq((await say(on.at, { listing: org.id, text: 'x'.repeat(501) })).status, 400, 'and a very long one');
    eq((await say(on.at, { listing: org.id, text: 'x' }, { Origin: 'https://evil.example' })).status, 403, 'and one from another site');
    const u = globalThis.FYC.buildUniversal('Zzyzxville', Object.keys(globalThis.FYC.INTERESTS))[0];
    eq((await say(on.at, { listing: u.id, text: 'dead link' })).status, 202, 'a national directory can be reported');
    eq(got[1].listing, u.id, 'by id alone');
    broken = true;
    const bad = await say(on.at, { listing: org.id, text: 'x' });
    ok(bad.status === 502 && !/secret/.test(bad.text), 'a failed send says so without the reason');
    broken = false;
    eq((await say(on.at, { listing: org.id, text: 'x' })).status, 429, 'one address gets a few a day');
    ok(!/It closed|owner@/.test(lines.join()), 'the log has neither the words nor the inbox');
    on.a.server.close();
    const all = await start({ reportTo: 'owner@example.org', limits: { inboxPerDay: 1 } });
    await say(all.at, { listing: org.id, text: 'x' });
    eq((await say(all.at, { listing: org.id, text: 'x' })).status, 429, 'and everybody together has a ceiling');
    all.a.server.close();
    const off = await start({});
    eq((await say(off.at, { listing: org.id, text: 'x' })).status, 404, 'with no inbox set there is nothing to send to');
    ok(/"listingReports":false/.test(await (await fetch(off.at + '/api/me')).text()), 'and the page is told');
    off.a.server.close();
  });

  await group('feedback, and word of a reported person, reach the operator (2027-01-01)', async () => {
    const notes = [], alerts = [], lines = [];
    let broken = false;
    const start = (opts) => new Promise((resolve) => {
      const a = createApp(Object.assign({ file: path.join(tmp, `inbox-${Math.random()}.db`), log: (l) => lines.push(l),
        mailer: { transport: 'capture', async sendVerification() {}, async sendListingReport() {},
          async sendFeedback(m) { if (broken) throw new Error('secret detail'); notes.push(m); },
          async sendPersonReport(m) { if (broken) throw new Error('secret detail'); alerts.push(m); } } }, opts));
      a.server.listen(0, '127.0.0.1', () => resolve({ a, at: `http://127.0.0.1:${a.server.address().port}` }));
    });
    const post = async (at, p, body, cookie) => {
      const r = await fetch(at + p, { method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}), body: JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, text, cookie: String(r.headers.get('set-cookie') || '').split(';')[0] };
    };
    const on = await start({ reportTo: 'owner@example.org', limits: { feedbackPerIpPerDay: 4 } });
    eq((await post(on.at, '/api/feedback', { rating: 4, text: ' More parks. ' })).status, 202, 'feedback needs no account');
    eq(JSON.stringify(notes[0]), JSON.stringify({ to: 'owner@example.org', rating: 4, text: 'More parks.' }), 'and arrives as it was written');
    eq((await post(on.at, '/api/feedback', { rating: 5 })).status, 202, 'stars alone are enough');
    eq((await post(on.at, '/api/feedback', { text: 'ok', rating: '5\nBcc: x' })).status, 202, 'a rating that is not a number');
    eq(notes[2].rating, 0, 'is no rating');
    eq((await post(on.at, '/api/feedback', { text: ' ' })).status, 400, 'nothing at all is refused');
    eq((await post(on.at, '/api/feedback', { text: 'x'.repeat(1001) })).status, 400, 'so is an essay');
    broken = true;
    const bad = await post(on.at, '/api/feedback', { rating: 1 });
    ok(bad.status === 502 && !/secret/.test(bad.text), 'a failed send says so, without the reason');
    broken = false;
    eq((await post(on.at, '/api/feedback', { rating: 1 })).status, 429, 'one address gets a few a day');

    const join = async (at, username) => (await post(at, '/api/signup', { username, password: 'hunter2hunter', ageOk: true }));
    const ann = await join(on.at, 'ann_r'), bob = await join(on.at, 'bob_r');
    const bobId = JSON.parse(bob.text).user.id;
    eq((await post(on.at, '/api/reports', { userId: bobId, reason: 'harassment', detail: 'private words' }, ann.cookie)).status, 201, 'a person is reported');
    eq(JSON.stringify(alerts), JSON.stringify([{ to: 'owner@example.org', open: 1 }]), 'the operator hears how many are waiting, and no names or words');
    broken = true;
    eq((await post(on.at, '/api/reports', { userId: bobId, reason: 'spam' }, ann.cookie)).status, 201, 'a report is taken even when the email fails');
    broken = false;
    eq(on.a.store.reportCounts().open, 2, 'and kept');
    ok(!/owner@|private words|More parks/.test(lines.join()), 'the log has none of it');
    on.a.server.close();

    const few = await start({ reportTo: 'owner@example.org', limits: { reportAlertsPerDay: 1 } });
    const cat = await join(few.at, 'cat_r'), dan = JSON.parse((await join(few.at, 'dan_r')).text).user.id;
    alerts.length = 0;
    for (const reason of ['spam', 'rude']) await post(few.at, '/api/reports', { userId: dan, reason }, cat.cookie);
    ok(alerts.length === 1 && few.a.store.reportCounts().open === 2, 'past the ceiling reports are kept without another email');
    few.a.server.close();

    const off = await start({});
    eq((await post(off.at, '/api/feedback', { rating: 5 })).status, 404, 'with no inbox set there is nothing to send to');
    off.a.server.close();

    const out = [];
    const real = require(path.join(__dirname, '..', 'server', 'mail.js')).createMailer({
      env: { MAIL_TRANSPORT: 'resend', RESEND_API_KEY: 're_k', MAIL_FROM: 'a@b.org' },
      fetch: async (u, init) => { out.push(JSON.parse(init.body)); return new Response('{"id":"1"}', { status: 200 }); } });
    await real.sendFeedback({ to: 'o@b.org', rating: 3, text: 'Hm.' });
    await real.sendPersonReport({ to: 'o@b.org', open: 2 });
    eq(out[0].subject, 'Feedback: 3 out of 5', 'the feedback email leads with the stars');
    ok(/are 2 reports waiting/.test(out[1].text) && /moderate reports/.test(out[1].text), 'the alert says how many and where to look');
  });

  await group('a forgotten password, and emails about what is waiting (2027-01-01)', async () => {
    const http = require('node:http');
    const verifies = [], resets = [], waits = [], lines = [];
    let broken = false;
    const mailer = { transport: 'capture',
      async sendVerification(m) { verifies.push(m); }, async sendPersonReport() {}, async sendFeedback() {}, async sendListingReport() {},
      async sendReset(m) { resets.push(m); },
      async sendWaiting(m) { if (broken) throw new Error('down'); waits.push(m); } };
    const start = (opts) => new Promise((resolve) => {
      const a = createApp(Object.assign({ file: path.join(tmp, `reset-${Math.random()}.db`), log: (l) => lines.push(l), mailer }, opts));
      a.server.listen(0, '127.0.0.1', () => resolve(Object.assign(a, { port: a.server.address().port })));
    });
    const on = await start({ limits: { resetsPerIpPerHour: 20, signupsPerIpPerHour: 50 } });
    const who = (app) => {
      let cookie = '';
      return async (method, p, body, headers) => {
        const r = await fetch(`http://127.0.0.1:${app.port}${p}`, { method,
          headers: Object.assign({ 'Content-Type': 'application/json' }, cookie ? { Cookie: cookie } : {}, headers), body: body && JSON.stringify(body) });
        const text = await r.text();
        const set = r.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        return { status: r.status, text, data: JSON.parse(text) };
      };
    };
    const beat = () => new Promise((d) => setTimeout(d, 30));
    const OLD = 'hunter2hunter', NEW = 'a-better-one-9';
    const join = async (app, username, email) => {
      const c = who(app);
      const id = (await c('POST', '/api/signup', { username, password: OLD, ageOk: true })).data.user.id;
      if (email) {
        await c('POST', '/api/email', { email });
        await c('GET', '/api/verify?token=' + new URL(verifies[verifies.length - 1].link).searchParams.get('token'));
      }
      return { c, id };
    };

    // ---- the reset
    const ann = await join(on, 'ann_p', 'ann@example.com');
    const guest = who(on);
    const yes = await guest('POST', '/api/reset', { email: ' Ann@Example.com ' });
    const no = await guest('POST', '/api/reset', { email: 'nobody@example.com' });
    await beat();
    ok(yes.status === 202 && no.status === 202 && yes.text === no.text, 'the answer never says who has an account');
    eq(resets.length, 1, 'only a confirmed address is written to');
    ok(resets[0].to === 'ann@example.com' && resets[0].username === 'ann_p', 'with the username, which may be forgotten too');
    const link = new URL(resets[0].link), token = link.hash.slice(1);
    ok(link.pathname === '/reset' && !link.search && token.length === 64, 'the token is after the #, out of every log');
    ok(!JSON.stringify(on.store.db.prepare('SELECT * FROM password_resets').all()).includes(token), 'and only its hash is stored');

    await join(on, 'una_p');
    const una = who(on); await una('POST', '/api/login', { username: 'una_p', password: OLD });
    await una('POST', '/api/email', { email: 'una@example.com' });
    await guest('POST', '/api/reset', { email: 'una@example.com' }); await beat();
    eq(resets.length, 1, 'an address nobody confirmed gets nothing');

    eq((await guest('POST', '/api/reset/finish', { token, password: 'short' })).status, 400, 'a short password is refused');
    eq((await guest('POST', '/api/reset/finish', { token: 'f'.repeat(64), password: NEW })).status, 400, 'so is a made-up link');
    const done = await guest('POST', '/api/reset/finish', { token, password: NEW });
    ok(done.status === 200 && done.data.user.username === 'ann_p', 'the link sets a new password and signs in');
    eq((await ann.c('GET', '/api/me')).data.user, null, 'everywhere else is signed out');
    eq((await who(on)('POST', '/api/login', { username: 'ann_p', password: OLD })).status, 401, 'the old password is gone');
    eq((await who(on)('POST', '/api/login', { username: 'ann_p', password: NEW })).status, 200, 'and the new one works');
    eq((await guest('POST', '/api/reset/finish', { token, password: OLD })).status, 400, 'a link works once');

    await guest('POST', '/api/reset', { email: 'ann@example.com' }); await beat();
    const second = resets[1].link.split('#')[1];
    on.store.db.prepare('UPDATE password_resets SET expires_at = ?').run(Date.now() - 1);
    eq((await guest('POST', '/api/reset/finish', { token: second, password: OLD })).status, 400, 'and not after it expires');
    for (let i = 0; i < 4; i++) await guest('POST', '/api/reset', { email: 'ann@example.com' });
    await beat();
    eq(resets.length, 3, 'one person gets three a day at most');

    // A forged Host must not choose where the link points.
    const forged = await new Promise((resolve, reject) => {
      const q = http.request({ port: on.port, host: '127.0.0.1', method: 'POST', path: '/api/reset',
        headers: { Host: 'evil.example', 'Content-Type': 'application/json' } }, (r) => { r.resume(); r.on('end', () => resolve(r.statusCode)); });
      q.on('error', reject); q.end(JSON.stringify({ email: 'ann@example.com' }));
    });
    eq(forged, 503, 'with no PUBLIC_URL a link is never built from someone else\'s Host');

    // ---- moving the address
    eq((await guest('POST', '/api/email', { email: 'new@example.com' })).status, 403, 'moving a confirmed address takes the password');
    eq((await guest('POST', '/api/email', { email: 'new@example.com', password: NEW })).status, 202, 'and goes ahead with it');
    eq((await guest('GET', '/api/me')).data.user.email, 'ann@example.com', 'the old address stays until the new one is confirmed');
    await guest('GET', '/api/verify?token=' + new URL(verifies[verifies.length - 1].link).searchParams.get('token'));
    eq((await guest('GET', '/api/me')).data.user.email, 'new@example.com', 'then it moves');

    // ---- what is waiting
    const db = on.store.db, MIN = 60000, HR = 3600000;
    const bob = await join(on, 'bob_p', 'bob@example.com'), cat = await join(on, 'cat_p', 'cat@example.com');
    eq((await una('PATCH', '/api/me', { notify: true })).status, 400, 'emails need a confirmed address');
    const away = (ms) => db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(Date.now() - ms, bob.id);
    const conn = on.store.createAccepted(cat.id, bob.id) || db.prepare('SELECT MAX(id) AS id FROM connections').get().id;
    const say = (ms, from = cat.id) => db.prepare('INSERT INTO messages (connection_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)')
      .run(Number(conn), from, 'private words', Date.now() - ms);
    db.prepare('UPDATE connections SET decided_at = ?').run(Date.now() - 90 * HR);
    say(20 * MIN); away(HR);
    eq(await on.sweepWaiting(), 0, 'nobody is written to until they ask');
    eq((await bob.c('PATCH', '/api/me', { notify: true })).data.user.notify, true, 'someone asks');
    say(5 * MIN); db.prepare('DELETE FROM messages WHERE created_at < ?').run(Date.now() - 10 * MIN); away(HR);
    eq(await on.sweepWaiting(), 0, 'something new is given ten minutes to be seen');
    say(20 * MIN); away(5 * MIN);
    eq(await on.sweepWaiting(), 0, 'nobody is written to just after being here');
    away(HR);
    eq(await on.sweepWaiting(), 1, 'then one email goes');
    ok(waits[0].to === 'bob@example.com' && waits[0].counts.message === 2, 'counting everything since they were here');
    ok(!/private words|cat_p/.test(JSON.stringify(waits[0])), 'with nothing said, and nobody named');
    say(15 * MIN);
    eq(await on.sweepWaiting(), 0, 'more messages the same day are not more emails');
    db.prepare('UPDATE users SET notified_at = ? WHERE id = ?').run(Date.now() - 25 * HR, bob.id); away(50 * HR);
    eq(await on.sweepWaiting(), 1, 'a day later, something newer is');
    db.prepare('UPDATE users SET notified_at = ? WHERE id = ?').run(Date.now() - 25 * HR, bob.id);
    db.prepare('UPDATE messages SET created_at = ?').run(Date.now() - 30 * HR);
    eq(await on.sweepWaiting(), 0, 'the same things are never sent twice');
    db.prepare('DELETE FROM messages').run(); say(20 * MIN, bob.id); away(HR);
    db.prepare('UPDATE users SET notified_at = 0').run();
    eq(await on.sweepWaiting(), 0, 'nor is anything of your own');
    say(20 * MIN); broken = true;
    eq(await on.sweepWaiting(), 0, 'when the mail is down nothing is sent');
    broken = false;
    eq(await on.sweepWaiting(), 1, 'and it goes once it is back');
    db.prepare('UPDATE users SET notified_at = 0').run(); on.store.block(bob.id, cat.id);
    eq(await on.sweepWaiting(), 0, 'nobody you blocked can cause one');
    db.prepare('DELETE FROM blocks').run();

    // Every kind, through the tables they live in.
    const t = Date.now() - 20 * MIN, put = (sql, ...a) => Number(db.prepare(sql).run(...a).lastInsertRowid);
    db.prepare('DELETE FROM messages').run(); db.prepare('DELETE FROM connections').run();
    put("INSERT INTO connections (from_id, to_id, status, intro, created_at) VALUES (?, ?, 'pending', 'hi', ?)", cat.id, bob.id, t);
    put("INSERT INTO connections (from_id, to_id, status, intro, created_at, decided_at) VALUES (?, ?, 'accepted', 'hi', ?, ?)", bob.id, cat.id, t, t);
    const mk = (host) => on.store.createCircle({ name: 'C', city: 'Boston', blurb: '', question: '', cap: 6, minTrust: 0, hostId: host, interests: [] });
    const mine = mk(bob.id), theirs = mk(cat.id);
    ok(Number(mine) > 0 && Number(theirs) > 0, 'two circles to test with');
    db.prepare('UPDATE circle_members SET joined_at = ?').run(t - HR);
    put('INSERT OR IGNORE INTO circle_members (circle_id, user_id, joined_at) VALUES (?, ?, ?)', theirs, bob.id, t - HR);
    put("INSERT INTO circle_messages (circle_id, sender_id, body, kind, created_at) VALUES (?, ?, 'x', 'chat', ?)", theirs, cat.id, t);
    put("INSERT INTO circle_messages (circle_id, sender_id, body, kind, created_at) VALUES (?, NULL, 'x', 'system', ?)", theirs, t);
    put("INSERT INTO circle_applications (circle_id, user_id, status, created_at) VALUES (?, ?, 'pending', ?)", mine, cat.id, t);
    put("INSERT INTO circle_applications (circle_id, user_id, status, created_at, decided_at) VALUES (?, ?, 'approved', ?, ?)", theirs, bob.id, t, t);
    put("INSERT INTO meetups (circle_id, proposer_id, title, created_at) VALUES (?, ?, 'x', ?)", theirs, cat.id, t);
    put("INSERT INTO buddies (via, status, a_id, b_id, expires_at, created_at) VALUES ('circle', 'asked', ?, ?, ?, ?)", cat.id, bob.id, Date.now() + HR, t);
    const pact = put("INSERT INTO buddies (via, status, a_id, b_id, created_at, paired_at) VALUES ('circle', 'active', ?, ?, ?, ?)", cat.id, bob.id, t, t);
    put("INSERT INTO buddy_sides (buddy_id, user_id, org_id, org_name, due, plan) VALUES (?, ?, 'o', 'O', ?, 'p')", pact, bob.id, t);
    db.prepare('UPDATE users SET notified_at = 0').run(); away(HR);
    eq(await on.sweepWaiting(), 1, 'circles, meetups, requests and buddies count too');
    eq(JSON.stringify(Object.entries(waits[waits.length - 1].counts).sort()),
      JSON.stringify([['accepted', 1], ['answer', 1], ['application', 1], ['buddy', 2], ['checkin', 1], ['circle', 1], ['intro', 1], ['meetup', 1]]),
      'each once, and the app\'s own notices not at all');

    // ---- stopping them
    const w = waits[waits.length - 1], key = w.stop.split('#')[1];
    ok(/\/unsubscribe#\w{48}$/.test(w.stop), 'every one has a link to stop them');
    eq((await who(on)('POST', '/api/unsubscribe', { token: '' })).status, 400, 'an empty token stops nobody\'s');
    const press = await fetch(`http://127.0.0.1:${on.port}/api/unsubscribe?t=${key}`, { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
    await press.text();
    ok(press.status === 200 && !on.store.userById(bob.id).notify, 'a mail app\'s own button works, signed out');
    db.prepare('UPDATE users SET notified_at = 0').run();
    eq(await on.sweepWaiting(), 0, 'and they stop');
    for (const p of ['/reset', '/unsubscribe']) {
      const pg = await fetch(`http://127.0.0.1:${on.port}${p}`);
      ok(/<html/.test(await pg.text()) && pg.status === 200, p + ' opens the app');
    }
    ok(!/@example|private words/.test(lines.join()) && !lines.join().includes(token) && !lines.join().includes(key), 'the log has no address, token or message');
    on.server.close();

    const few = await start({ limits: { waitingEmailsPerDay: 0 } });
    const dee = await join(few, 'dee_p', 'dee@example.com');
    await dee.c('PATCH', '/api/me', { notify: true });
    const eve = await join(few, 'eve_p');
    few.store.createRequest(eve.id, dee.id, 'hello');
    few.store.db.prepare('UPDATE connections SET created_at = ?').run(Date.now() - 20 * MIN);
    few.store.db.prepare('UPDATE users SET last_seen = ?').run(Date.now() - HR);
    eq(await few.sweepWaiting(), 0, 'past the day\'s ceiling nothing is sent');
    eq(few.store.userById(dee.id).notified_at, 0, 'and it is still owed, not lost');
    few.server.close();

    const out = [];
    const real = require(path.join(__dirname, '..', 'server', 'mail.js')).createMailer({
      env: { MAIL_TRANSPORT: 'resend', RESEND_API_KEY: 're_k', MAIL_FROM: 'a@b.org' },
      fetch: async (u, init) => { out.push(JSON.parse(init.body)); return new Response('{"id":"1"}', { status: 200 }); } });
    await real.sendReset({ to: 'o@b.org', link: 'https://x/reset#k', display: 'Sam', username: 'sam' });
    await real.sendWaiting({ to: 'o@b.org', display: 'Sam', counts: { message: 1, circle: 3 }, open: 'https://x/', stop: 'https://x/unsubscribe#k', oneClick: 'https://x/api/unsubscribe?t=k' });
    ok(/https:\/\/x\/reset#k/.test(out[0].text) && /username is sam/.test(out[0].text), 'the reset email has the link and the username');
    ok(/- A new message\n- 3 new messages in your circles\n\nhttps/.test(out[1].text), 'the other says only what there is');
    eq(out[1].headers['List-Unsubscribe'], '<https://x/api/unsubscribe?t=k>', 'and carries the header mail apps read');
  });

  await group('an older address moves to the real one (2026-12-31)', async () => {
    const ask = (port, p, host) => new Promise((resolve, reject) => {
      require('node:http').get({ host: '127.0.0.1', port, path: p, agent: false, headers: { Host: host } }, (r) => {
        r.resume(); r.on('end', () => resolve({ status: r.statusCode, to: r.headers.location }));
      }).on('error', reject);
    });
    const start = (name, opts) => new Promise((resolve) => {
      const a = createApp(Object.assign({ file: path.join(tmp, name), mailer: captureMailer }, opts));
      a.server.listen(0, '127.0.0.1', () => resolve({ a, port: a.server.address().port }));
    });
    const live = await start('moved.db', { secure: true, baseUrl: 'https://new.example' });
    const moved = await ask(live.port, '/?org=den-tattered', 'old.example');
    eq(moved.status, 301, 'a page at the old name redirects');
    eq(moved.to, 'https://new.example/?org=den-tattered', 'to the same place on the new one');
    eq((await ask(live.port, '/verify?token=abc', 'old.example')).to, 'https://new.example/verify?token=abc', 'an emailed link still works');
    ok((await ask(live.port, '//evil.example/x', 'old.example')).to.indexOf('https://new.example/') === 0, 'nothing in the path can send it elsewhere');
    eq((await ask(live.port, '/', 'NEW.example')).status, 200, 'the real name is served, in any case');
    eq((await ask(live.port, '/api/health', '10.0.0.1')).status, 200, 'a health check by address still answers');
    live.a.server.close();
    // createApp keeps one process-wide flag for the headers; put it back.
    const local = await start('unmoved.db', {});
    eq((await ask(local.port, '/', 'localhost')).status, 200, 'with no PUBLIC_URL nothing redirects');
    local.a.server.close();
  });

  await group('production: PUBLIC_URL, Resend and the preflight (2026-12-15)', async () => {
    const http = require('node:http');
    const { execFileSync } = require('node:child_process');
    const { checkProduction, publicUrlOf, linkedinRedirectOf } = require(path.join(__dirname, '..', 'server', 'preflight.js'));
    const { createMailer, resendTransport } = require(path.join(__dirname, '..', 'server', 'mail.js'));

    // ---- the preflight, as a pure function ----
    const good = {
      SECURE: '1', TRUST_PROXY: '1', PUBLIC_URL: 'https://community.example.org',
      MAIL_TRANSPORT: 'resend', RESEND_API_KEY: 're_test_123', MAIL_FROM: 'Community Finder <hello@mail.example.org>',
      DATA_KEY: Buffer.alloc(32, 7).toString('base64'), REPORT_TO: 'me@example.org',
      LINKEDIN_CLIENT_ID: 'id', LINKEDIN_CLIENT_SECRET: 'secret'
    };
    const check = (over) => checkProduction(Object.assign({}, good, over));
    const has = (r, re) => r.errors.some((e) => re.test(e));
    eq(check({}).errors.length, 0, 'a complete production environment has nothing to fix');
    // Besides the map's tiles, while src/data/tiles.js names OpenStreetMap's
    // own servers: those are for light use, which the warning says.
    const tileWarn = (r) => r.warnings.filter((w) => /tile/i.test(w));
    const onOsm = require(path.join(__dirname, '..', 'src', 'data', 'tiles.js')).host === 'https://tile.openstreetmap.org';
    eq(check({}).warnings.length - tileWarn(check({})).length, 0, 'and nothing to know about');
    eq(tileWarn(check({})).length, onOsm ? 1 : 0, 'except the map\'s tiles, while they are OpenStreetMap\'s own');
    ok(!onOsm || /src\/data\/tiles\.js/.test(tileWarn(check({}))[0]), 'and that says which file to change');
    ok(has(check({ SECURE: undefined }), /SECURE/), 'SECURE unset is an error');
    ok(has(check({ PUBLIC_URL: undefined }), /PUBLIC_URL is not set/), 'PUBLIC_URL unset is an error');
    ok(has(check({ PUBLIC_URL: 'http://community.example.org' }), /https/), 'an http:// PUBLIC_URL is an error');
    ok(has(check({ PUBLIC_URL: 'https://example.org/community_finder/' }), /bare origin/),
       'so is one with a path: the routes are absolute');
    ok(has(check({ PUBLIC_URL: 'not a url' }), /bare origin/), 'and one that is not a URL');
    eq(publicUrlOf({ PUBLIC_URL: 'https://Community.Example.org/' }), 'https://community.example.org',
       'a trailing slash and capitals come out as the plain origin');
    ok(has(check({ MAIL_TRANSPORT: undefined }), /"file"/), 'the folder transport is an error in production');
    ok(has(check({ MAIL_TRANSPORT: 'smtp' }), /not a transport/), 'so is a transport that does not exist');
    ok(has(check({ RESEND_API_KEY: '' }), /RESEND_API_KEY/), 'resend without a key is an error');
    ok(has(check({ MAIL_FROM: '' }), /MAIL_FROM/), 'resend without a sender is an error');
    ok(has(check({ MAIL_FROM: 'Community Finder' }), /no email address/), 'a sender with no address in it is an error');
    ok(check({ RESEND_API_KEY: 'sk_live_x' }).warnings.some((w) => /re_/.test(w)),
       'a key that does not look like Resend\'s is a warning');
    ok(check({ REPORT_TO: '' }).warnings.some((w) => /REPORT_TO/.test(w)), 'no REPORT_TO is a warning: no reports');
    const badInbox = check({ REPORT_TO: 'me@example.org, you@example.org' });
    ok(has(badInbox, /REPORT_TO/) && !/me@example/.test(badInbox.errors.join()), 'two addresses is an error, and the log does not repeat them');
    ok(has(check({ DATA_KEY: 'c2hvcnQ=' }), /32 bytes/), 'a short DATA_KEY is an error');
    ok(check({ DATA_KEY: undefined }).warnings.some((w) => /DATA_KEY/.test(w)), 'no DATA_KEY is a warning');
    ok(has(check({ LINKEDIN_FAKE: '1' }), /LINKEDIN_FAKE/), 'LINKEDIN_FAKE is an error');
    ok(has(check({ LINKEDIN_CLIENT_SECRET: '' }), /LINKEDIN_CLIENT_SECRET/), 'a LinkedIn id without its secret is an error');
    eq(linkedinRedirectOf(good), 'https://community.example.org/api/vetting/linkedin/callback',
       'the LinkedIn redirect is derived from PUBLIC_URL when unset');
    ok(has(check({ LINKEDIN_REDIRECT_URI: 'https://elsewhere.example/api/vetting/linkedin/callback' }), /LINKEDIN_REDIRECT_URI/),
       'a redirect to anywhere but PUBLIC_URL is an error');
    eq(check({ LINKEDIN_REDIRECT_URI: 'https://community.example.org/api/vetting/linkedin/callback' }).errors.length, 0,
       'and the right one, written out, is fine');
    ok(check({ LINKEDIN_CLIENT_ID: '' }).warnings.some((w) => /buddy/.test(w)), 'no LinkedIn is a warning: buddies off');
    ok(check({ TRUST_PROXY: '0' }).warnings.some((w) => /TRUST_PROXY/.test(w)), 'TRUST_PROXY=0 is a warning');

    // ---- what the server is started with ----
    const { serverOptions } = require(path.join(__dirname, '..', 'server', 'preflight.js'));
    const so = serverOptions(good);
    eq(so.baseUrl, 'https://community.example.org', 'the server is given PUBLIC_URL to build links from');
    eq(so.linkedin && so.linkedin.redirectUri, 'https://community.example.org/api/vetting/linkedin/callback',
       'and LinkedIn\'s redirect from it');
    eq(so.secure, true, 'SECURE=1 is secure');
    eq(so.trustProxy, 1, 'TRUST_PROXY is counted');
    eq(serverOptions({}).baseUrl, null, 'with no PUBLIC_URL, nothing (a laptop: the Host header)');
    eq(serverOptions({ TRUST_PROXY: '99' }).trustProxy, 8, 'a nonsense proxy count is capped');
    ok(/createApp\(Object\.assign\(options/.test(fs.readFileSync(path.join(__dirname, '..', 'server', 'app.js'), 'utf8')),
       'and server/app.js starts with exactly those options');

    // ---- the server refuses to start with SECURE=1 and a bad environment ----
    const env = {};
    Object.keys(process.env).forEach((k) => {
      if (!/^(SECURE|PUBLIC_URL|MAIL_|RESEND_|DATA_KEY|LINKEDIN_|TRUST_PROXY|PORT)/.test(k)) env[k] = process.env[k];
    });
    let refused = { code: 0, out: '' };
    try {
      execFileSync(process.execPath, [path.join(__dirname, '..', 'server', 'app.js')],
        { env: Object.assign(env, { SECURE: '1', PORT: '0', PUBLIC_URL: 'http://community.example.org' }),
          timeout: 10000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { refused = { code: e.status, out: String(e.stdout || '') + String(e.stderr || '') }; }
    eq(refused.code, 1, 'SECURE=1 with an http:// PUBLIC_URL and no mail does not start');
    ok(/https/.test(refused.out) && /MAIL_TRANSPORT/.test(refused.out),
       'and lists every problem at once, not the first one');

    // ---- Resend ----
    const calls = [];
    const stub = (status, body) => async (url, init) => {
      calls.push({ url, init });
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    };
    const resend = resendTransport({ apiKey: 're_abc', from: 'CF <hello@mail.example.org>', fetch: stub(200, { id: 'em_1' }) });
    const sent = await resend.send({ to: 'pat@example.com', subject: 'Hi', text: 'Body' });
    eq(sent.id, 'em_1', 'Resend\'s id comes back');
    eq(calls[0].url, 'https://api.resend.com/emails', 'one POST to Resend\'s emails endpoint');
    eq(calls[0].init.headers.Authorization, 'Bearer re_abc', 'the key as a bearer token');
    const payload = JSON.parse(calls[0].init.body);
    eq(JSON.stringify(payload.to), '["pat@example.com"]', 'to the one address');
    eq(payload.from, 'CF <hello@mail.example.org>', 'from MAIL_FROM');
    eq(payload.text, 'Body', 'as plain text');

    const refusedBy = resendTransport({ apiKey: 're_abc', from: 'x@y.org',
      fetch: stub(422, { message: 'Invalid `to` field: pat@example.com' }) });
    let err = null;
    try { await refusedBy.send({ to: 'pat@example.com', subject: 's', text: 't' }); } catch (e) { err = e; }
    ok(err && /422/.test(err.message), 'a refusal throws, with Resend\'s status, for the log');
    ok(err && !/pat@example\.com/.test(err.message), 'without the person\'s address in it');
    const longReply = resendTransport({ apiKey: 're_abc', from: 'x@y.org',
      fetch: stub(422, 'x'.repeat(280) + 'PAT@Example.com is not allowed') });
    err = null;
    try { await longReply.send({ to: 'pat@example.com', subject: 's', text: 't' }); } catch (e) { err = e; }
    ok(err && !/pat@|example\.com/i.test(err.message) && /<recipient>/.test(err.message),
       'not even part of it, where a cut would split it, nor in other capitals');

    const offline = resendTransport({ apiKey: 're_abc', from: 'x@y.org',
      fetch: async () => { throw new TypeError('fetch failed'); } });
    err = null;
    try { await offline.send({ to: 'pat@example.com', subject: 's', text: 't' }); } catch (e) { err = e; }
    ok(err && /could not be reached/.test(err.message), 'and so does Resend being unreachable');

    const half = createMailer({ env: { MAIL_TRANSPORT: 'resend' } });
    eq(half.transport, 'resend', 'MAIL_TRANSPORT=resend picks Resend');
    err = null;
    try { await half.sendVerification({ to: 'a@b.org', link: 'https://x/verify?token=t' }); } catch (e) { err = e; }
    ok(err && /RESEND_API_KEY and MAIL_FROM/.test(err.message), 'without its key it says what is missing, instead of sending');

    const wired = createMailer({ env: { MAIL_TRANSPORT: 'resend', RESEND_API_KEY: 're_k', MAIL_FROM: 'a@b.org' },
      fetch: stub(200, { id: 'em_2' }) });
    calls.length = 0;
    await wired.sendVerification({ to: 'sam@example.com', link: 'https://community.example.org/verify?token=abc', display: 'Sam' });
    const mail = JSON.parse(calls[0].init.body);
    ok(/Community Finder/.test(mail.subject), 'the subject names the app the way a person would');
    ok(mail.text.indexOf('https://community.example.org/verify?token=abc') !== -1, 'and the link is in the body');

    // ---- the link comes from PUBLIC_URL, not the Host header ----
    const tmp4 = fs.mkdtempSync(path.join(os.tmpdir(), 'fyc-public-'));
    const links = [];
    const pub = createApp({ file: path.join(tmp4, 'p.db'), baseUrl: 'https://community.example.org',
      mailer: { transport: 'capture', async sendVerification({ link }) { links.push(link); return { ok: true }; } } });
    await new Promise((r) => pub.server.listen(0, '127.0.0.1', r));
    const port = pub.server.address().port;
    // fetch will not let a caller set Host; http.request will, which is
    // exactly what makes it a header nobody should build a link from.
    const raw = (method, p, body, headers) => new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : '';
      const rq = http.request({ host: '127.0.0.1', port, method, path: p,
        headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data),
          Host: 'evil.example' }, headers) }, (rs) => {
        let text = ''; rs.on('data', (c) => { text += c; });
        rs.on('end', () => resolve({ status: rs.statusCode, cookie: (rs.headers['set-cookie'] || [])[0] || '', text }));
      });
      rq.on('error', reject); rq.end(data);
    });
    const made = await raw('POST', '/api/signup', { username: 'hostcheck', password: 'hunter2hunter', ageOk: true });
    eq(made.status, 201, 'a signup to ask for a link with');
    const asked = await raw('POST', '/api/email', { email: 'hostcheck@example.com' },
      { Cookie: made.cookie.split(';')[0] });
    eq(asked.status, 202, 'a verification email, asked for with a forged Host header');
    ok(links[0] && links[0].indexOf('https://community.example.org/verify?token=') === 0,
       'links to PUBLIC_URL, over https (' + links[0] + ')');
    ok(links[0] && links[0].indexOf('evil.example') === -1, 'and never to the host the caller named');
    pub.server.closeAllConnections(); pub.server.close(); pub.store.db.close();
    fs.rmSync(tmp4, { recursive: true, force: true });
  });

  await group('what a welcomer is up for, and which build this is (2026-12-19)', async () => {
    const mk = async (name) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city: 'Omaha' });
      await verifyEmail(c, name + '@example.com');
      await vet(c, name);
      return c;
    };
    const wel = await mk('upwel'), neu = await mk('upneu');
    eq((await wel('PATCH', '/api/me', { welcomer: true, yearHere: true })).status, 200, 'a welcomer in Omaha');
    eq((await wel('GET', '/api/buddies')).data.welcomer.upFor.length, 0, 'up for anything until they say');
    let r = await wel('PATCH', '/api/me', { welcomeFor: ['weekend', 'coffee', 'skydiving', 'coffee'] });
    eq(r.status, 200, 'saying what they are up for');
    eq((await wel('GET', '/api/buddies')).data.welcomer.upFor.join(','), 'coffee,weekend',
       'kept in the list\'s order, once each, and nothing the list does not have');
    eq((await wel('PATCH', '/api/me', { welcomeFor: 'coffee', city: 'Lincoln' })).status, 400, 'a list, not a string');
    eq((await wel('GET', '/api/me')).data.user.city, 'Omaha', 'and a refused one changes nothing else in the request');
    eq((await wel('GET', '/api/me/export')).data.account.welcomeFor.join(','), 'coffee,weekend', 'and the export has it');

    const soon = Date.now() + 4 * 86400000;
    r = await neu('POST', '/api/buddies', { via: 'local', orgId: 'om-a', orgName: 'Place', cityName: 'Omaha',
      interests: ['books'], due: soon, plan: 'Saturday at ten, the bus from the station.' });
    eq(r.status, 201, 'a newcomer asks');
    let seen = (await neu('GET', '/api/buddies')).data.buddies.filter((b) => b.id === r.data.id)[0];
    ok(!seen.upFor, 'and learns nothing about the local before a yes, this included');
    await wel('POST', '/api/buddies/' + r.data.id + '/accept', { orgId: 'om-a', orgName: 'Place', cityName: 'Omaha',
      due: soon, plan: 'I will be at the door at ten with a coffee.' });
    seen = (await neu('GET', '/api/buddies')).data.buddies.filter((b) => b.id === r.data.id)[0];
    eq((seen.upFor || []).join(','), 'coffee,weekend', 'after it, with their name');
    const welSees = (await wel('GET', '/api/buddies')).data.buddies.filter((b) => b.id === r.data.id)[0];
    ok(welSees.upFor === undefined, 'the welcomer is not shown their own choices back on the pact');

    // The build line on You: this server runs in a git checkout.
    const b = await client()('GET', '/build.json');
    eq(b.status, 200, 'build.json answers from the checkout');
    ok(/^[0-9a-f]{7,12}$/.test(b.data.commit || ''), 'with a short commit (' + b.data.commit + ')');
    ok(typeof b.data.dirty === 'boolean', 'and whether it had uncommitted changes');
  });

  await group('personality: circles ordered by how you would round them out', async () => {
    const BIO = 'New in town and keen to find a handful of people to read and argue about books with.';
    const INT = [{ id: 'books' }, { id: 'games' }, { id: 'food' }];
    const mk = async (username, verify) => {
      const c = client();
      await c('POST', '/api/signup', { username, password: 'hunter2hunter', display: username, city: 'Tulsa', bio: BIO, ageOk: true, interests: INT });
      if (verify) await verifyEmail(c, username + '@example.com');
      c.id = store.userByName(username).id;
      return c;
    };
    const hostA = await mk('pqhosta', true), hostB = await mk('pqhostb', true), hostC = await mk('pqhostc', true);
    const joiner = await mk('pqjoiner', true);
    const others = [];
    for (let i = 0; i < 5; i++) others.push(await mk('pqmember' + i, false));
    const Q = 'What are you reading at the moment, and what would you like from a circle?';
    const make = async (host, name) => { const r = await host('POST', '/api/circles', {
      name, city: 'Tulsa', blurb: BIO, question: Q, interests: ['books']
    }); return r.data.circle.id; };
    const a = await make(hostA, 'Tulsa readers A');
    const b = await make(hostB, 'Tulsa readers B');
    const cc = await make(hostC, 'Tulsa readers C');
    store.addMember(a, others[0].id); store.addMember(a, others[1].id);
    store.addMember(b, others[2].id); store.addMember(b, others[3].id);
    store.addMember(cc, others[4].id);
    const save = (who, t) => store.saveBigFive(who.id, new Array(20).fill(3), t);
    // A: quieter people close to the joiner on warmth, organisation and
    // curiosity. B: outgoing like the joiner, and far from them on the rest.
    save(hostA, { e: 2, a: 4, c: 4, n: 2, o: 4 });
    save(others[0], { e: 1.5, a: 4.25, c: 3.75, n: 3.5, o: 4 });
    save(others[1], { e: 2.5, a: 4, c: 4, n: 2.5, o: 4.25 });
    [hostB, others[2], others[3]].forEach((w) => save(w, { e: 5, a: 2, c: 2, n: 2, o: 2 }));
    // C: only two have answered, too few to read a mix from.
    save(hostC, { e: 2, a: 4, c: 4, n: 2, o: 4 }); save(others[4], { e: 3, a: 4, c: 4, n: 3, o: 4 });

    const order = (r) => r.data.circles.filter((c) => [a, b, cc].indexOf(c.id) !== -1).map((c) => c.id);
    let r = await joiner('GET', '/api/circles?city=Tulsa');
    eq(r.data.personality.sent, false, 'before sending, the server says it has no answers');
    eq(r.data.personality.minMembers, 3, 'and how many members a circle needs to have answered');
    ok(r.data.circles.every((c) => c.fit === null), 'and no circle has a fit line');
    eq(order(r)[0], cc, 'unanswered, newest first among equals (as before)');

    const ANSWERS = [5, 4, 4, 2, 4, 1, 2, 2, 4, 2, 5, 4, 4, 2, 2, 1, 1, 2, 4, 1];
    eq((await joiner('POST', '/api/vetting/bigfive', { answers: ANSWERS })).status, 200, 'sending the answers from the start');
    r = await joiner('GET', '/api/circles?city=Tulsa');
    eq(r.data.personality.sent, true, 'and now it has them');
    ok(r.data.personality.takenAt > 0, 'and when they were sent, so a newer copy in the browser can be offered');
    const seen = {}; r.data.circles.forEach((c) => { seen[c.id] = c; });
    ok(order(r).indexOf(a) < order(r).indexOf(b), 'the circle the joiner would round out comes before the one they would not');
    ok(/^Close on warmth, organisation and curiosity, with a mix of talkers and listeners/.test(seen[a].fit || ''),
       'with a line saying why (' + seen[a].fit + ')');
    eq(seen[cc].fit, null, 'two answered members are too few for a line');
    ok(!/"[eacno]":/.test(JSON.stringify(r.data)), 'no one\'s trait scores are in the response');
    ok(r.data.circles.every((c) => c.fitScore === undefined), 'nor the fit number');
    eq(seen[a].score, seen[b].score, 'fit only breaks ties: it is not in the score sent back, which could be unpicked into it');

    // Answers sent before circles used them were sent for buddy matching
    // only, and do not count for circles until sent again.
    store.db.prepare('UPDATE big_five SET for_circles = 0 WHERE user_id = ?').run(hostA.id);
    r = await joiner('GET', '/api/circles?city=Tulsa');
    eq(r.data.circles.filter((c) => c.id === a)[0].fit, null, 'a member\'s answers sent for matching only do not count towards a circle\'s three');
    store.db.prepare('UPDATE big_five SET for_circles = 1 WHERE user_id = ?').run(hostA.id);

    // A host reads one line on how an applicant would fit, never the scores.
    eq((await joiner('POST', '/api/circles/' + a + '/apply', { answer: 'Reading Middlemarch slowly and would love a few people to keep me honest about it.' })).status,
       201, 'the joiner applies to A');
    r = await hostA('GET', '/api/circles/' + a);
    const app = r.data.applications.filter((x) => x.display === 'pqjoiner')[0];
    ok(app && /^Close on/.test(app.fit || ''), 'the host sees how they would fit (' + (app && app.fit) + ')');
    ok(!/"[eacno]":/.test(JSON.stringify(r.data.applications)), 'and no scores');

    // Taking them back.
    eq((await joiner('DELETE', '/api/vetting/bigfive')).status, 200, 'the answers can be removed');
    eq(store.bigFiveOf(joiner.id), null, 'and are gone from the database');
    r = await joiner('GET', '/api/circles?city=Tulsa');
    ok(r.data.personality.sent === false && r.data.circles.every((c) => c.fit === null), 'and stop counting at once');
    eq((await client()('DELETE', '/api/vetting/bigfive')).status, 401, 'a stranger cannot remove anyone\'s');
    // Sending made-up answers over and over and reading the list back would
    // work out a circle's averages: five sends or removals a day.
    for (let i = 0; i < 3; i++) await joiner('POST', '/api/vetting/bigfive', { answers: ANSWERS });
    eq((await joiner('POST', '/api/vetting/bigfive', { answers: ANSWERS })).status, 429, 'a sixth send in a day is refused');
    eq((await joiner('DELETE', '/api/vetting/bigfive')).status, 429, 'and so is a sixth removal');
  });

  await group('shared goals: circles name one, and a match puts the same goal first (2026-12-28)', async () => {
    const mk = async (name) => {
      const c = client();
      await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true, city: 'Boise',
        bio: 'New in town and keen to find a handful of people to run and hike with.',
        interests: [{ id: 'running' }, { id: 'outdoors' }, { id: 'food' }] });
      await verifyEmail(c, name + '@example.com');
      return c;
    };
    const near = await mk('goalnear'), same = await mk('goalsame'), asker = await mk('goalasker'), last = await mk('goallast');
    const A = [5, 4, 4, 2, 4, 1, 2, 2, 4, 2, 5, 4, 4, 2, 2, 1, 1, 2, 4, 1];
    await vet(near, 'goalnear', A); await vet(asker, 'goalasker', A);
    await vet(same, 'goalsame', A.map((x) => 6 - x)); await vet(last, 'goallast', A);
    const side = (goal) => ({ via: 'match', orgId: 'boi-run', orgName: 'Boise Runners', cityName: 'Boise', interests: ['running'],
      due: Date.now() + 5 * 86400000, plan: 'Saturday morning, on foot from home after breakfast.', goal });

    // Waiting: someone with the asker's own personality and another goal, who
    // has waited longest, and someone unlike them with the same goal.
    eq((await near('POST', '/api/buddies', side('trails'))).data.status, 'waiting', 'the first waits');
    // Directly, since the two waiting would otherwise be paired with each other.
    const sameId = store.userByName('goalsame').id;
    const wid = store.createBuddy({ via: 'match', status: 'waiting', aId: sameId, city: 'boise', interests: ['running'], expiresAt: Date.now() + 9 * 86400000 });
    store.addBuddySide(wid, sameId, { orgId: 'boi-run', orgName: 'Boise Runners', cityName: 'Boise', due: Date.now() + 5 * 86400000, plan: 'Saturday, by bike from home.', goal: 'run5k' });
    let r = await asker('POST', '/api/buddies', side('run5k'));
    eq(r.data.id, wid, 'the same goal comes before a nearer personality and a longer wait');
    let b = (await asker('GET', '/api/buddies')).data.buddies.filter((x) => x.id === wid)[0];
    eq(b.sharedGoal, 'run5k', 'and both are told it is what they share');

    // Different goals still pair, and neither learns the other's.
    r = await last('POST', '/api/buddies', side('fitter'));
    eq(r.data.status, 'active', 'a different goal is no bar');
    const body = (await last('GET', '/api/buddies')).data;
    eq(body.buddies.filter((x) => x.id === r.data.id)[0].sharedGoal, null, 'nothing is shared');
    ok(!/trails/.test(JSON.stringify(body)), 'and the other goal is nowhere in the answer');
    ok(/"goal":"fitter"/.test(JSON.stringify((await last('GET', '/api/me/export')).data)), 'your own is in your download');

    // Circles.
    const make = (goal) => same('POST', '/api/circles', { name: 'Boise beginners', city: 'Boise', goal, interests: ['running'],
      blurb: 'Slow runners building up to a first race together this spring.', question: 'How far do you run at the moment?' });
    r = await make('run5k');
    eq(r.data.circle.goal, 'run5k', 'a circle can name a goal');
    const cid = r.data.circle.id;
    eq((await asker('GET', '/api/circles')).data.circles.filter((c) => c.id === cid)[0].goal, 'run5k', 'and others see it');
    eq((await make('<script>')).data.circle.goal, null, 'a goal not on the list is dropped');
  });

  // fetch() keeps its sockets alive between requests, and closing the server
  // out from under an idle one surfaces as an unhandled `read ECONNRESET`
  // with a bare TCP stack and no test attached — which is exactly as much
  // help as it sounds. It showed up about one run in five once this file had
  // enough clients in it. Hang them up first, then close.
  server.closeAllConnections();
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });

  console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' passed, ' + fail + ' failed');
  if (fail) {
    failures.forEach((f) => console.log('   ✗ ' + f));
    process.exit(1);
  }
})();
