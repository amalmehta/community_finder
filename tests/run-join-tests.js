/* community_finder — joining, and what makes contact between members weigh
 * something: the door, introductions, conversations, turning up. Every rule is
 * at its real value here. Plain Node, no dependencies.
 * Run: node tests/run-join-tests.js
 */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createApp } = require(path.join(__dirname, '..', 'server', 'app.js'));
const JOIN = require(path.join(__dirname, '..', 'server', 'joining.js'));

let pass = 0;
const failures = [];
let done = false;
const ok = (c, name) => { if (c) pass++; else failures.push(name); };
const eq = (a, b, name) => ok(a === b, `${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const group = (n, fn) => { console.log('— ' + n); return fn(); };
process.on('exit', (code) => { if (code && !done) failures.forEach((f) => console.log('   ✗ ' + f)); });

const DAY = 86400000;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fyc-join-'));
const sent = [];
const mailer = { transport: 'capture', async sendVerification({ to, link }) { sent.push({ to, link }); return { ok: true }; } };
function jpeg(fill) {
  const b = Buffer.alloc(3000, fill);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0; b[2998] = 0xff; b[2999] = 0xd9;
  return b;
}
const LI_PHOTO = jpeg(0x4c), SELFIE = jpeg(0x53);
// LinkedIn, played by a stub. 'li-mary' is "Mary Ann Example"; a name ending
// in -plain has no photo and no given_name.
const linkedin = {
  clientId: 'c', clientSecret: 's', redirectUri: 'http://127.0.0.1/api/vetting/linkedin/callback',
  async fetch(url, init) {
    const json = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });
    if (/accessToken$/.test(url)) return json({ access_token: new URLSearchParams(init.body).get('code').slice(3) });
    if (/userinfo$/.test(url)) {
      const n = init.headers.Authorization.slice(7), cap = n.charAt(0).toUpperCase() + n.slice(1);
      if (/-plain$/.test(n)) return json({ sub: n, name: cap.replace('-plain', '') + ' Surname' });
      const first = n === 'mary' ? 'Mary Ann' : cap;
      return json({ sub: n, name: first + ' Surname', given_name: first, picture: 'https://media.licdn.com/x.jpg' });
    }
    return new Response(LI_PHOTO, { headers: { 'content-type': 'image/jpeg' } });
  }
};
const { server, store, routes } = createApp({
  file: path.join(tmp, 'j.db'), mailer, linkedin, ready: { minDays: 1 }, limits: { signupsPerIpPerHour: 200 }
});
let base;

function client() {
  const jar = new Map();
  async function raw(method, url, body) {
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { 'Content-Type': 'application/json', Connection: 'close', Cookie: Array.from(jar).map((e) => e.join('=')).join('; ') },
      body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body)
    });
    res.headers.getSetCookie().forEach((c) => {
      const [k, v] = c.split(';')[0].split('=');
      if (v) jar.set(k, v); else jar.delete(k);
    });
    return { status: res.status, location: res.headers.get('location'), bytes: Buffer.from(await res.arrayBuffer()) };
  }
  const call = async (method, url, body) => {
    const r = await raw(method, url, body);
    let data = null;
    try { data = JSON.parse(r.bytes.toString()); } catch (e) { /* an image, or nothing */ }
    return { status: r.status, data, bytes: r.bytes };
  };
  call.raw = raw;
  return call;
}

const ANSWERS = [
  ['A few walking friends near home, since I moved here in the spring.', 'I turn up on time, and I always bring enough snacks for everybody.'],
  ['People to cook with on weeknights who do not mind a messy kitchen.', 'Patience with beginners, and a van that fits eight folding chairs.'],
  ['A book group that actually reads the book before talking about it.', 'I ask the second question, and I remember what you told me before.'],
  ['Someone to practise Spanish with over coffee rather than an app.', 'Fluent Portuguese, a good ear, and a long list of quiet cafes.'],
  ['Neighbours who garden and would swap seedlings and bad advice.', 'Tools, compost, and a willingness to dig holes in the rain.'],
  ['A regular chess night with players who lose cheerfully, like me.', 'Three boards, two clocks, and a habit of texting the day before.'],
  ['Parents of small children who still want to talk about other things.', 'A big garden, low expectations, and a great deal of squash.'],
  ['Company for early swims in cold water, at least through to March.', 'Flasks of tea, spare towels, and local knowledge of the tides.'],
  ['Somebody else who restores old radios and has run out of shelves.', 'A steady soldering hand, spare valves, and plenty of spare time.']
];
const INTRO = [
  'I moved here in spring as well, and I walk the river path most Sundays. Would you like to come along this week?',
  'Your van made me laugh: we carry a whole kitchen on two bicycles. What do you usually cook on a Tuesday night?',
  'I have been looking for a group that finishes the book. Which one did you enjoy arguing about most last year?',
  'My Spanish is stuck at ordering breakfast. Could we meet near the library, half an hour in each language?',
  'I have forty tomato seedlings and room for ten. Do you want some, and can you tell me why mine go yellow?'
];

let n = 0;
async function account(name, city = 'Boston') {
  const c = client();
  const r = await c('POST', '/api/signup', { username: name, password: 'longenough1', ageOk: true,
    interests: [{ id: 'outdoors' }, { id: 'games' }, { id: 'books' }] });
  c.id = r.data.user.id; c.who = name; c.city = city; c.words = ANSWERS[n++ % ANSWERS.length];
  return c;
}
async function confirmEmail(c) {
  await c('POST', '/api/email', { email: c.who + '@example.com' });
  return c('GET', '/api/verify?token=' + new URL(sent[sent.length - 1].link).searchParams.get('token'));
}
async function link(c, as = c.who) {
  const s = await c.raw('GET', '/api/vetting/linkedin/start');
  const state = new URL(s.location).searchParams.get('state');
  return (await c.raw('GET', `/api/vetting/linkedin/callback?code=li-${as}&state=${state}`)).location;
}
async function join(c, as) {
  await confirmEmail(c);
  await link(c, as);
  await c('PATCH', '/api/me', { city: c.city });
  return c('POST', '/api/join', { hoping: c.words[0], bring: c.words[1], free: ['saturdays'], agree: true });
}
async function selfie(c) {
  const p = await c('POST', '/api/vetting/pose');
  return c('POST', '/api/vetting/selfie', { pose: p.data.pose.id, image: 'data:image/jpeg;base64,' + SELFIE.toString('base64') });
}
async function meetChecks(c) {
  await selfie(c);
  return c('POST', '/api/vetting/bigfive', { answers: new Array(20).fill(3) });
}
async function member(name, as) { const c = await account(name); await join(c, as); return c; }
const db = (sql, ...a) => store.db.prepare(sql).run(...a);

(async function main() {
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;

  await group('the words of an answer', async () => {
    const bad = (t, o) => JOIN.answerProblem(t, o);
    eq(bad(ANSWERS[0][0]), null, 'a real answer passes');
    ok(/more than that/.test(bad('friends')), 'a word is too short');
    ok(/repeats/.test(bad('friends friends friends friends friends friends friends')), 'one word over and over is refused');
    ok(/repeats/.test(bad('a'.repeat(60))), 'so is one long letter');
    ok(/links/.test(bad('Find me at https://example.com and we can talk about everything there')), 'so is a link');
    ok(/links/.test(bad('Call me on 617 555 0188 any evening and we can plan something good')), 'or a phone number');
    ok(/other answer/.test(bad(ANSWERS[0][0], { other: ANSWERS[0][0].toUpperCase() })), 'the same answer twice is refused');
    ok(/another member/.test(bad('Well, ' + ANSWERS[1][0], { others: [ANSWERS[1][0]] })), 'and one copied with a word added');
    eq(bad(ANSWERS[1][0], { others: ANSWERS.slice(2).map((a) => a[0]) }), null, 'but not one that is only on the same subject');
    eq(bad('私は春にこの街に引っ越してきました。週末に一緒に山を歩いたり、静かな喫茶店で本の話をしたりできる友達を探しています。'), null,
      'a language without spaces is read as words too');
  });

  const ana = await account('ana'), look = await account('looker');

  await group('the door', async () => {
    const open = /^\/api\/(signup|login|logout|me|me\/export|email|verify|reset|reset\/finish|unsubscribe|join|health|feedback|listing-reports|vetting.*|blocks.*|reports|buddies\/invite|buddies\/1\/(end|decline|check)|circles\/1\/leave|threads\/1\/close|requests\/1\/decline)$/;
    let closed = 0;
    for (const r of routes) {
      // The pattern, made into a path: numbers for ids, each choice in turn.
      let urls = [r.pattern.source.replace(/^\^|\$$/g, '').replace(/\\\//g, '/').replace(/\(\\d\+\)/g, '1')];
      for (let m; (m = /\(([a-z|]+)\)/.exec(urls[0]));) {
        urls = urls.flatMap((u) => m[1].split('|').map((x) => u.replace(m[0], x)));
      }
      for (const url of urls) {
        if (open.test(url)) continue;
        closed++;
        const a = await ana(r.method, url, {});
        ok(a.status === 403 && a.data.stage === 'join', `${r.method} ${url} is refused before joining (got ${a.status})`);
        eq((await client()(r.method, url, {})).status, 401, `${r.method} ${url} needs an account at all`);
      }
    }
    ok(closed >= 35, 'every people route was tried (' + closed + ')');
    eq((await ana('GET', '/api/join')).data.needs.join(), 'email,linkedin,city,answers,rules', 'joining says what is left');
  });

  await group('joining, one step at a time', async () => {
    eq((await client()('GET', '/api/join')).status, 401, 'it needs an account');
    await confirmEmail(ana);
    eq((await ana('GET', '/api/join')).data.needs[0], 'linkedin', 'the email is ticked off');
    eq(await link(ana, 'mary'), '/#joining=linkedin-linked', 'LinkedIn comes back to the joining screens');
    let j = (await ana('GET', '/api/join')).data;
    eq(j.linkedin.first, 'Mary Ann', 'with the whole first name');
    eq((await ana('GET', '/api/me')).data.user.display, 'Mary Ann', 'which becomes the name people see');
    await ana('PATCH', '/api/me', { city: 'Boston' });

    let r = await ana('POST', '/api/join', { hoping: 'friends' });
    ok(r.status === 400 && r.data.field === 'hoping', 'a thin answer is sent back, saying which');
    r = await ana('POST', '/api/join', { hoping: ana.words[0] });
    eq(r.data.needs.join(), 'answers,rules', 'one answer is kept without the others');
    r = await ana('POST', '/api/join', { bring: ana.words[0] });
    eq(r.status, 400, 'the same words do not answer both');
    eq((await ana('POST', '/api/join', { bring: ana.words[1], free: ['mondays'] })).data.field, 'free', 'a time has to be one on offer');
    r = await ana('POST', '/api/join', { bring: ana.words[1], free: ['sundays', 'saturdays'] });
    eq(r.data.needs.join(), 'rules', 'then the rules');
    eq((await ana('GET', '/api/people')).status, 403, 'and until then the door stays shut');
    r = await ana('POST', '/api/join', { agree: true });
    eq(r.data.needs.length, 0, 'agreeing finishes it');
    eq((await ana('GET', '/api/people')).status, 200, 'and the door opens');
    eq((await ana('GET', '/api/me')).data.user.joined, true, 'and the page is told so');

    await confirmEmail(look); await link(look); await look('PATCH', '/api/me', { city: 'Boston' });
    r = await look('POST', '/api/join', { hoping: 'Hello! ' + ana.words[0], bring: look.words[1], free: ['sundays'], agree: true });
    ok(r.status === 400 && /another member/.test(r.data.error), 'an answer copied from a member is refused');
    eq((await ana('GET', '/api/people')).data.people.length, 0, 'nobody half way is shown to members');
    await look('POST', '/api/join', { hoping: look.words[0], bring: look.words[1], free: ['sundays'], agree: true });
    eq((await ana('GET', '/api/people')).data.people.length, 1, 'and someone finished is');
  });

  await group('what members see', async () => {
    const p = (await ana('GET', '/api/people')).data.people[0];
    eq(p.display, 'Looker', 'a first name');
    eq(p.answers.hoping, look.words[0], 'what they wrote');
    eq(p.answers.free.join(), 'Sundays', 'when they are free');
    const all = JSON.stringify([(await ana('GET', '/api/people')).data, (await ana('GET', '/api/graph')).data]);
    ok(!/Surname|looker/.test(all), 'never a last name or a username');
    eq((await ana.raw('GET', `/api/people/${look.id}/photo`)).bytes.equals(LI_PHOTO), true, 'their LinkedIn photo');
    eq((await ana.raw('GET', '/api/people/99999/photo')).status, 204, 'nobody has no photo');

    const plain = await member('plain', 'pat-plain');
    eq((await plain('GET', '/api/me')).data.user.display, 'Pat', 'without a given name, the first word of the name');
    eq((await ana.raw('GET', `/api/people/${plain.id}/photo`)).status, 204, 'no LinkedIn photo and no selfie: nothing');
    await selfie(plain);
    ok((await ana.raw('GET', `/api/people/${plain.id}/photo`)).bytes.equals(SELFIE), 'then the live selfie');
    db('UPDATE selfies SET taken_at = ? WHERE user_id = ?', Date.now() - 40 * DAY, plain.id);
    store.prune();
    ok(store.selfieOf(plain.id), 'which is kept while it is their only face');
    db('UPDATE selfies SET taken_at = ? WHERE user_id = ?', Date.now() - 200 * DAY, plain.id);
    store.prune();
    ok(!store.selfieOf(plain.id), 'though not for ever');

    await look('PATCH', '/api/me', { discoverable: false });
    eq((await ana.raw('GET', `/api/people/${look.id}/photo`)).status, 204, 'someone hidden has no photo for a stranger');
    await look('PATCH', '/api/me', { discoverable: true });
    await plain('POST', '/api/blocks', { userId: ana.id });
    eq((await ana.raw('GET', `/api/people/${plain.id}/photo`)).status, 204, 'nor does someone who has blocked you');

    await look('POST', '/api/vetting/linkedin/unlink');
    eq((await look('GET', '/api/people')).status, 403, 'unlinking LinkedIn ends membership');
    eq((await ana('GET', '/api/people')).data.people.length, 0, 'and takes them out of view');
    eq((await ana('POST', '/api/requests', { toUserId: look.id, about: 'hoping', intro: INTRO[0] })).status, 400, 'and out of reach');
    await link(look);
    eq((await look('GET', '/api/people')).status, 200, 'linking it again restores it');
  });

  const crowd = [];
  for (const nm of ['bea', 'cal', 'dov', 'eve', 'fay', 'gus']) crowd.push(await member(nm));
  const [bea, cal, dov, eve, fay, gus] = crowd;

  await group('introductions', async () => {
    const ask = (c, to, i, about = 'hoping') => c('POST', '/api/requests', { toUserId: to.id, about, intro: INTRO[i] });
    eq((await ana('POST', '/api/requests', { toUserId: bea.id, about: 'hoping', intro: 'Hello there, nice to meet you!' })).status, 400, 'a hello is too short');
    eq((await ana('POST', '/api/requests', { toUserId: bea.id, intro: INTRO[0] })).status, 400, 'it has to be about something they wrote');
    eq((await ask(ana, bea, 0)).status, 201, 'a real one is sent');
    eq((await ask(ana, cal, 0)).status, 400, 'the same one cannot go to two people');
    eq((await ask(ana, cal, 1, 'bring')).status, 201, 'a second');
    eq((await ask(ana, dov, 2)).status, 201, 'a third');
    eq((await ask(ana, eve, 3)).status, 429, 'and that is the week');
    db('UPDATE actions SET at = at - ? WHERE who = ?', 8 * DAY, 'u:' + ana.id);
    eq((await ask(ana, eve, 3)).status, 201, 'a week later there is room again');

    let r = (await cal('GET', '/api/requests')).data;
    eq(r.incoming[0].about_text, cal.words[1], 'it arrives with the line it is about');
    ok(r.incoming[0].answer_by > Date.now() + 6 * DAY, 'and the day it closes');

    db('UPDATE connections SET created_at = ? WHERE to_id = ?', Date.now() - 8 * DAY, dov.id);
    eq((await dov('GET', '/api/requests')).data.incoming.length, 0, 'after a week it has closed');
    eq((await ana('GET', '/api/requests')).data.unanswered[0].other_name, 'Dov', 'and the sender is told so');
    eq((await ana('POST', '/api/requests', { toUserId: dov.id, about: 'bring', intro: INTRO[4] })).status, 409, 'it is not reopened the same day');
    db('UPDATE connections SET decided_at = ? WHERE to_id = ?', Date.now() - 31 * DAY, dov.id);
    eq((await ana('POST', '/api/requests', { toUserId: dov.id, about: 'bring', intro: INTRO[4] })).status, 201, 'but can be a month later');

    const direct = (body) => fay('POST', '/api/direct', Object.assign({ toUserId: gus.id }, body));
    eq((await direct({ body: 'Hello, fancy a game?' })).status, 400, 'writing directly asks as much of the first message');
    eq((await direct({ body: INTRO[2] })).status, 400, 'including what it is about');
    const d = await direct({ body: INTRO[2], about: 'bring' });
    eq(d.status, 201, 'and then goes straight through');
    eq((await direct({ body: 'And another thing.' })).status, 201, 'later messages are just messages');
  });

  await group('five conversations', async () => {
    // Ana waits on bea, cal, dov and eve; one more fills her up.
    eq((await ana('GET', '/api/people')).data.talking, 4, 'introductions waiting count');
    for (const c of [bea, cal, dov, eve]) {
      const q = (await c('GET', '/api/requests')).data.incoming[0];
      eq((await c('POST', `/api/requests/${q.id}/accept`)).status, 200, c.who + ' says yes');
    }
    const q5 = (await fay('POST', '/api/requests', { toUserId: ana.id, about: 'hoping', intro: INTRO[0] }));
    eq(q5.status, 201, 'someone else writes to her');
    eq((await ana('POST', `/api/requests/${q5.data.id}/accept`)).status, 200, 'the fifth fits');
    const q6 = await gus('POST', '/api/requests', { toUserId: ana.id, about: 'hoping', intro: INTRO[1] });
    let r = await ana('POST', `/api/requests/${q6.data.id}/accept`);
    ok(r.status === 409 && /Close one/.test(r.data.error), 'the sixth has to wait');

    const t = (await ana('GET', '/api/threads')).data.threads.filter((x) => x.other_name === 'Bea')[0];
    await ana('POST', `/api/threads/${t.id}/messages`, { body: 'Thank you for the walk.' });
    eq((await cal('POST', `/api/threads/${t.id}/close`)).status, 404, 'only the two in it can close it');
    eq((await ana('POST', `/api/threads/${t.id}/close`)).status, 200, 'she closes one');
    const seen = (await bea('GET', '/api/threads')).data.threads[0];
    ok(seen.closed === 1 && !seen.closed_by_me, 'the other person is shown that it closed');
    const kept = (await bea('GET', `/api/threads/${t.id}/messages`)).data.messages;
    eq(kept.length, 2, 'and can still read it');
    ok(kept[0].body.length >= 80 && kept[1].body === 'Thank you for the walk.', 'which opens with the introduction that was accepted');
    eq((await bea('POST', `/api/threads/${t.id}/messages`, { body: 'Wait' })).status, 409, 'but not add to it');
    eq((await ana('POST', `/api/requests/${q6.data.id}/accept`)).status, 200, 'and now there is room');
    db('UPDATE connections SET decided_at = ? WHERE id = ?', Date.now() - 15 * DAY, t.id);
    eq((await bea('GET', '/api/threads')).data.threads.length, 0, 'a closed one leaves the page after a fortnight');
  });

  await group('meeting, and turning up', async () => {
    const cid = store.createCircle({ name: 'Boston walkers', city: 'Boston', blurb: 'We walk, slowly, and talk on the way.',
      question: 'Where do you walk?', hostId: bea.id, cap: 6, minTrust: 1, interests: ['outdoors'] });
    for (const c of [cal, dov, eve]) store.addMember(cid, c.id);
    for (let i = 0; i < 30; i++) store.addCircleMessage(cid, [bea, cal, dov, eve][i % 4].id, 'Message number ' + i, 'chat');
    const propose = (c, title, at) => c('POST', `/api/circles/${cid}/meetups`, { title, place: 'The Fens gate', startsAt: at,
      plan: 'After breakfast I will take the 39 bus from home.' });
    const yes = (c, id) => c('POST', `/api/meetups/${id}/rsvp`, { answer: 'yes', plan: 'Straight from work, on foot, at six.' });

    let r = await propose(bea, 'A river walk', Date.now() + 5 * DAY);
    ok(r.status === 403 && r.data.stage === 'meet' && r.data.needs.join() === 'selfie,bigFive', 'proposing waits for the meeting checks');
    for (const c of [bea, cal, dov]) await meetChecks(c);
    r = await propose(bea, 'A river walk', Date.now() + 5 * DAY);
    eq(r.status, 201, 'and then goes ahead');
    const walk = r.data.id;
    eq((await yes(eve, walk)).data.stage, 'meet', 'so does a yes');
    eq((await eve('POST', `/api/meetups/${walk}/rsvp`, { answer: 'maybe' })).status, 200, 'a maybe promises nothing');
    await yes(cal, walk); await yes(dov, walk);
    await dov('POST', `/api/meetups/${walk}/rsvp`, { answer: 'no' });
    eq(store.noShows(dov.id, 0).length, 0, 'taking a yes back in good time is free');
    await yes(dov, walk);

    db('UPDATE meetups SET starts_at = ? WHERE id = ?', Date.now() + 5 * 3600000, walk);
    await dov('POST', `/api/meetups/${walk}/rsvp`, { answer: 'no' });
    eq(store.noShows(dov.id, 0)[0].kind, 'late', 'on the day it is a miss');
    await yes(dov, walk);
    eq(store.noShows(dov.id, 0).length, 0, 'undone by coming after all');

    const over = (id) => db('UPDATE meetups SET starts_at = ? WHERE id = ?', Date.now() - 4 * 3600000, id);
    over(walk);
    eq((await dov('POST', `/api/meetups/${walk}/rsvp`, { answer: 'no' })).status, 409, 'once it has started it is too late to change');
    let c1 = (await bea('GET', `/api/circles/${cid}`)).data.confirm[0];
    eq(c1.others.map((o) => o.display).sort().join(), 'Cal,Dov', 'whoever was there is asked about the others who said yes');
    await eve('POST', `/api/occurrences/${c1.id}/attended`, { attended: true, missing: [dov.id] });
    eq(store.noShows(dov.id, 0).length, 0, 'someone who never said yes cannot mark anyone');
    await bea('POST', `/api/occurrences/${c1.id}/attended`, { attended: true, missing: [dov.id, eve.id] });
    eq(store.noShows(dov.id, 0).length, 1, 'bea says dov was not there');
    eq(store.noShows(eve.id, 0).length, 0, 'but nobody can be missing who never said yes');
    let mine = (await dov('GET', '/api/circles')).data.turningUp;
    ok(mine.misses.length === 1 && !mine.restUntil, 'dov can see it, and one rests nobody');
    ok(!/misses":\[\{/.test(JSON.stringify((await cal('GET', `/api/circles/${cid}`)).data)), 'and nobody else can');

    r = await propose(bea, 'A second walk', Date.now() + 5 * DAY);
    await yes(dov, r.data.id);
    over(r.data.id);
    c1 = (await bea('GET', `/api/circles/${cid}`)).data.confirm.filter((o) => o.title === 'A second walk')[0];
    await dov('POST', `/api/occurrences/${c1.id}/attended`, { attended: false });
    mine = (await dov('GET', '/api/join')).data.turningUp;
    ok(mine.restUntil > Date.now() + 29 * DAY, 'two in ninety days rest someone for thirty');
    r = await propose(bea, 'A third walk', Date.now() + 5 * DAY);
    const third = await yes(dov, r.data.id);
    ok(third.status === 403 && /Only you can see this/.test(third.data.error), 'no new meetups');
    eq((await dov('POST', '/api/buddies', { via: 'invite', orgId: 'x', orgName: 'A farm', cityName: 'Boston', interests: ['outdoors'],
      due: Date.now() + DAY, plan: 'Saturday morning by bus from home.' })).data.restUntil, mine.restUntil, 'and no new buddies');
    eq((await dov('GET', '/api/people')).status, 200, 'while everything else stays open');

    const first = mine.misses.filter((m) => m.title === 'A river walk')[0];
    eq((await dov('POST', `/api/occurrences/${first.occurrenceId}/attended`, { attended: true })).status, 200, 'saying "I was there"');
    eq((await yes(dov, r.data.id)).status, 200, 'settles it at once');
    await cal('POST', `/api/occurrences/${first.occurrenceId}/attended`, { attended: true, missing: [dov.id] });
    eq(store.noShows(dov.id, 0).length, 1, 'and cannot be overruled');

    db('UPDATE meetups SET starts_at = ?, status = ? WHERE id = ?', Date.now() + 3600000, 'on', r.data.id);
    await dov('POST', `/api/circles/${cid}/leave`);
    eq(store.noShows(dov.id, 0).length, 2, 'leaving an hour before is a late no');
    await bea('POST', `/api/meetups/${r.data.id}/cancel`);
    eq(store.noShows(dov.id, 0).length, 1, 'unless it is called off');
  });

  await group('what the fresh review found (2027-01-01)', async () => {
    const cid = store.createCircle({ name: 'Boston cooks', city: 'Boston', blurb: 'We cook together and eat what we made.',
      question: 'What do you cook?', hostId: bea.id, cap: 6, minTrust: 1, interests: ['outdoors'] });
    for (const c of [cal, eve]) store.addMember(cid, c.id);
    for (let i = 0; i < 30; i++) store.addCircleMessage(cid, [bea, cal, eve][i % 3].id, 'Kitchen message ' + i, 'chat');
    const yes = (c, id) => c('POST', `/api/meetups/${id}/rsvp`, { answer: 'yes', plan: 'Straight from work, on foot, at six.' });
    const propose = async (title) => { const r = await bea('POST', `/api/circles/${cid}/meetups`, { title, place: 'The long kitchen',
      startsAt: Date.now() + 5 * DAY, plan: 'After breakfast I will take the 39 bus from home.' }); return r.data.id; };
    db('DELETE FROM actions WHERE who = ?', 'u:' + bea.id);   // today's proposals, used up above
    const move = (id, ms, status) => db('UPDATE meetups SET starts_at = ?, status = ? WHERE id = ?', Date.now() + ms, status, id);

    const stale = await propose('Dumplings');
    move(stale, -5 * 3600000, 'proposed');
    eq((await yes(cal, stale)).status, 409, 'a late yes cannot switch on a meetup whose time has passed');
    ok(!(await bea('GET', `/api/circles/${cid}`)).data.meetups.some((m) => m.id === stale), 'which is no longer offered');

    const soup = await propose('Soup night');
    await yes(cal, soup);
    move(soup, -5 * 3600000, 'on');
    const o = (await bea('GET', `/api/circles/${cid}`)).data.confirm.filter((x) => x.title === 'Soup night')[0];
    const before = store.noShows(cal.id, 0).length;
    for (let i = 0; i < 2; i++) await eve('POST', `/api/occurrences/${o.id}/attended`, { attended: true, missing: [cal.id] });
    eq(store.noShows(cal.id, 0).length, before, 'asking twice does not turn a bystander into a witness');
    await eve('POST', `/api/occurrences/${o.id}/attended`, { attended: false });
    await bea('POST', `/api/occurrences/${o.id}/attended`, { attended: true, missing: [eve.id] });
    eq(store.noShows(eve.id, 0).length, 0, 'nor "I missed it" into a broken promise');

    const stew = await propose('Stew night');
    await yes(cal, stew);
    move(stew, 5 * 3600000, 'on');
    for (let i = 0; i < 4; i++) { await cal('POST', `/api/meetups/${stew}/rsvp`, { answer: 'no' }); await yes(cal, stew); }
    eq(store.db.prepare("SELECT COUNT(*) AS n FROM circle_messages WHERE circle_id = ? AND body LIKE '%Stew night after all%'").get(cid).n, 1,
      'changing your mind over and over is announced once');

    const people = JSON.stringify([(await eve('GET', '/api/people')).data, (await eve('GET', `/api/circles/${cid}`)).data]);
    ok(!/"bio"/.test(people), 'no reply about other people carries the old bio');

    const s = await bea.raw('GET', '/api/vetting/linkedin/start');
    const fresh = await account('ned');
    const s2 = await fresh.raw('GET', '/api/vetting/linkedin/start');
    db('UPDATE oauth_states SET expires_at = 1');
    const ret = (c, x) => c.raw('GET', '/api/vetting/linkedin/callback?code=li-x&state=' + new URL(x.location).searchParams.get('state'));
    eq((await ret(fresh, s2)).location, '/#joining=linkedin-expired', 'a sign-in that took too long comes back to joining');
    eq((await ret(bea, s)).location, '/?tab=plan#vetting=linkedin-expired', 'or to the checks, for a member');

    const own = [['Hands for a repair stall, mending lamps and toasters once a month.', 'Every screwdriver there is, and no fear of a dead kettle.'],
      ['Evening company for stargazing out past the last street lamps.', 'A decent telescope, two blankets, and the patience for clouds.'],
      ['Folk who sew their own clothes and laugh about crooked seams.', 'An overlocker, piles of fabric, and honest opinions on collars.'],
      ['Partners for doubles who care more about the rally than the score.', 'A spare racket, a strong serve, and oranges for half time.'],
      ['Anybody restoring an old boat who could use another pair of arms.', 'Varnish, sandpaper, and a tolerance for very slow progress.']];
    const five = [];
    for (let i = 0; i < 5; i++) { const c = await account('p' + 'abcde'[i] + 'x'); c.words = own[i]; eq((await join(c)).status, 200, 'another joins'); await meetChecks(c); five.push(c); }
    const [pa, pb, pc, pd, pe] = five;
    const hi = (i) => INTRO[i];
    eq((await pa('POST', '/api/requests', { toUserId: pb.id, intro: hi(0), about: 'hoping' })).status, 201, 'one introduces themself');
    const side = { orgId: 'x', orgName: 'A farm', cityName: 'Boston', interests: ['outdoors'], due: Date.now() + DAY, plan: 'Saturday morning by bus from home.' };
    const inv = await pa('POST', '/api/buddies', Object.assign({ via: 'invite' }, side));
    const token = inv.data.token || String(inv.data.link || '').split(/[=/#]/).pop();
    eq((await pb('POST', '/api/buddies/join', Object.assign({ token }, side))).status, 200, 'and the other answers their buddy link first');
    const line = (await pb('GET', '/api/threads')).data.threads[0];
    ok(line && !line.closed, 'so the introduction is answered, and they can talk');
    eq(line && (await pb('GET', `/api/threads/${line.id}/messages`)).data.messages[0].body, hi(0), 'starting from what was written');

    const d1 = await pc('POST', '/api/direct', { toUserId: pd.id, body: hi(1), about: 'bring' });
    eq(d1.status, 201, 'a direct introduction');
    eq((await pc('POST', '/api/direct', { toUserId: pe.id, body: hi(1), about: 'bring' })).status, 400, 'cannot be sent again word for word');

    const ask = store.createBuddy({ via: 'circle', status: 'asked', aId: pc.id, bId: pe.id, city: 'Boston', interests: ['outdoors'], expiresAt: Date.now() + 5 * DAY });
    store.addBuddySide(ask, pc.id, { orgId: 'x', orgName: 'A farm', due: Date.now() + DAY, plan: 'Saturday morning by bus from home.', cityName: 'Boston', interests: ['outdoors'] });
    store.addNoShow(pc.id, stew, Date.now() - DAY, 'absent'); store.addNoShow(pc.id, soup, Date.now() - 2 * DAY, 'absent');
    const acc = await pe('POST', `/api/buddies/${ask}/accept`, side);
    ok(acc.status === 409 && !/rest|miss/i.test(acc.data.error), 'someone resting cannot be accepted, and the other is not told why');

    const long = Array.from({ length: 5000 }, (x, i) => ANSWERS[i % 9][0] + ' Number ' + i + ' of the people who said so, more or less.');
    const t = Date.now();
    ok(!JOIN.answerProblem('Singers who can hold a low harmony and laugh when it falls apart.', { others: long }) && Date.now() - t < 1500,
      'an answer is held against five thousand others without stopping the server');
  });

  await group('your own copy', async () => {
    const x = (await ana('GET', '/api/me/export')).data;
    eq(x.joining[0].hoping, ana.words[0], 'the export has what you wrote');
    ok(Array.isArray(x.missedMeetups), 'and anything missed');
    ok(!/"(bea|cal|gus)"/.test(JSON.stringify(x)), 'and no one else’s username');
    await ana('DELETE', '/api/me', { password: 'longenough1' });
    ok(!store.db.prepare('SELECT 1 FROM joining WHERE user_id = ?').get(ana.id), 'deleting the account deletes it');
  });

  done = true;
  console.log(`\n${failures.length ? '✗' : '✓'} ${pass} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('   ✗ ' + f));
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failures.length ? 1 : 0);
})();
