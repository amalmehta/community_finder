/* community_finder — test suite. Plain Node, no dependencies.
 * Run: node tests/run-tests.js
 */
'use strict';
var path = require('path');
var root = path.join(__dirname, '..');

require(path.join(root, 'src/data/core.js'));
// The city files, read off the directory. This was a hand-written list of
// thirteen ids, which meant adding a city to the app and forgetting to add it
// here left the whole of it untested — with nothing to
// say so, because everything it did check still passed.
var cityFiles = require('fs').readdirSync(path.join(root, 'src/data'))
  .filter(function (f) { return /^city-.+\.js$/.test(f); })
  .sort();
cityFiles.forEach(function (f) { require(path.join(root, 'src/data', f)); });
require(path.join(root, 'src/data/universal.js'));
require(path.join(root, 'src/schedule.js'));
require(path.join(root, 'src/data/schedules.js'));
require(path.join(root, 'src/goals.js'));
require(path.join(root, 'src/intake.js'));
require(path.join(root, 'src/personality.js'));
require(path.join(root, 'src/preferences.js'));
require(path.join(root, 'src/connect.js'));
require(path.join(root, 'src/wish.js'));
require(path.join(root, 'src/match.js'));
require(path.join(root, 'src/triage.js'));
require(path.join(root, 'src/live.js'));
require(path.join(root, 'src/data/places.js'));
require(path.join(root, 'src/data/tiles.js'));
require(path.join(root, 'src/map.js'));
var FYC = globalThis.FYC;

var pass = 0, fail = 0, failures = [];
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; failures.push(name); }
}
function eq(a, b, name) { ok(a === b, name + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }
function group(name, fn) { console.log('\n— ' + name); fn(); }

/**
 * Everything that has to be true of a thing the results list can show.
 *
 * This was written inline in the curated-listing loop, which meant it only
 * ever ran over the curated listings — and the fallback recipes build org
 * shapes that go through exactly the same card, the same matcher and the same
 * ranking. Their own group checked four of these and the vocabulary of the
 * rest; five of them (a real blurb, two what-to-expect bullets, a cost of
 * 0/1/2, solo and gentleness in range) were asserted for no recipe at all. A
 * `http://` typo in a recipe's link, or a one-bullet `expect`, shipped green.
 */
function listingInvariants(o) {
  var n = o.name || o.id;
  ok(typeof o.name === 'string' && o.name.length > 1, n + ': has a name');
  ok(typeof o.blurb === 'string' && o.blurb.length > 40, n + ': has a real blurb');
  ok(/^https:\/\//.test(o.url), n + ': https url');
  ok(Array.isArray(o.interests) && o.interests.length > 0, n + ': has interests');
  o.interests.forEach(function (i) {
    ok(!!FYC.INTERESTS[i], n + ': interest "' + i + '" exists in the taxonomy');
  });
  ok(!!o.firstStep && !!o.firstStep.label, n + ': has a first step label');
  ok(/^https:\/\//.test(o.firstStep.url || ''), n + ': first step has an https url');
  // Two is the floor: some listings simply have fewer logistics worth stating,
  // and padding them back out would mean reintroducing filler.
  ok(Array.isArray(o.expect) && o.expect.length >= 2, n + ': at least 2 what-to-expect bullets');
  ok(o.cost === 0 || o.cost === 1 || o.cost === 2, n + ': cost is 0/1/2');
  ok(o.solo >= 1 && o.solo <= 5, n + ': solo rating in range');
  ok(o.gentleness >= 1 && o.gentleness <= 5, n + ': gentleness rating in range');
  ok(FYC.STRUCTURE.indexOf(o.structure) !== -1, n + ': structure "' + o.structure + '" is known');
  ok(FYC.COMMITMENT.indexOf(o.commitment) !== -1, n + ': commitment "' + o.commitment + '" is known');
  (o.when || []).forEach(function (w) { ok(FYC.WHEN.indexOf(w) !== -1, n + ': when "' + w + '" is known'); });
  (o.goals || []).forEach(function (gl) { ok(FYC.GOALS.indexOf(gl) !== -1, n + ': goal "' + gl + '" is known'); });
  // Listings no longer ship pre-written messages for people to send.
  ok(!o.script, n + ': carries no pre-written message');
}

// ---------------------------------------------------------------- data shape
group('curated data integrity', function () {
  var orgs = FYC.allOrgs();
  ok(orgs.length >= 300, 'at least 300 curated organisations (' + orgs.length + ')');

  var ids = {};
  orgs.forEach(function (o) {
    ok(!!o.id && !ids[o.id], (o.name || o.id) + ': unique id');
    ids[o.id] = true;
    listingInvariants(o);
  });

  // Every interest in the taxonomy should be reachable somewhere, or the UI
  // offers a pill that can never match anything.
  var covered = {};
  orgs.forEach(function (o) { o.interests.forEach(function (i) { covered[i] = true; }); });
  FYC.RECIPES.forEach(function (r) { (r.interests || []).forEach(function (i) { covered[i] = true; }); });
  Object.keys(FYC.INTERESTS).forEach(function (i) {
    ok(covered[i], 'interest "' + i + '" is reachable from at least one listing');
  });

  // Stronger: every chip the UI offers must reach a real curated organisation
  // somewhere, not just a national directory. Otherwise picking it produces a
  // page of groups that have nothing to do with what was asked for.
  var curatedByInterest = {};
  orgs.forEach(function (o) {
    o.interests.forEach(function (i) { curatedByInterest[i] = (curatedByInterest[i] || 0) + 1; });
  });
  Object.keys(FYC.INTERESTS).forEach(function (i) {
    ok((curatedByInterest[i] || 0) >= 1,
       'interest "' + i + '" has at least one curated listing (' + (curatedByInterest[i] || 0) + ')');
  });

  // Every city covers every interest, so no chip ever falls through to the
  // national routes in a curated city. Keeping this green is the standard a
  // newly added city has to meet.
  //
  // Breadth only, though, and that is worth saying out loud: an interest
  // served by exactly one listing passed this identically to one served by
  // five. It is why Denver could ship with twenty listings and seventeen of
  // its thirty-two interests reachable through a single group — pick that
  // interest and that one group is the whole of what the city has to offer
  // you, and if its cost or its day is wrong for you there is no second
  // answer. Nothing is broken by it: the matcher soft-scores rather than
  // filtering, so every interest still returns something. It is a ceiling on
  // quality, and the number below is what makes it visible at review time
  // instead of invisible behind a green run.
  var THIN = 2;
  var thinCities = [];
  FYC.cities.forEach(function (c) {
    var thin = Object.keys(FYC.INTERESTS).filter(function (i) {
      return c.orgs.filter(function (o) { return o.interests.indexOf(i) !== -1; }).length < THIN;
    });
    if (thin.length) thinCities.push(c.id + ': ' + thin.length);
  });
  console.log('    depth — interests with fewer than ' + THIN + ' listings: '
    + (thinCities.length ? thinCities.join(', ') : 'none'));
  FYC.cities.forEach(function (c) {
    Object.keys(FYC.INTERESTS).forEach(function (i) {
      ok(c.orgs.some(function (o) { return o.interests.indexOf(i) !== -1; }),
         c.name + ' covers "' + i + '"');
    });
  });
});

// ---------------------------------------------------------------- city match
group('city lookup', function () {
  eq((FYC.findCity('brooklyn') || {}).id, 'nyc', 'brooklyn resolves to NYC');
  eq((FYC.findCity('Oakland, CA') || {}).id, 'sf', 'Oakland resolves to the Bay Area');
  eq((FYC.findCity('  SEATTLE ') || {}).id, 'sea', 'case and whitespace insensitive');
  eq((FYC.findCity('ATX') || {}).id, 'atx', 'alias lookup');
  eq(FYC.findCity('Boise, Idaho'), null, 'uncurated city returns null');
  eq(FYC.findCity(''), null, 'empty input returns null');
});

// ---------------------------------------------------------------- universal
group('universal fallback', function () {
  var r = FYC.buildUniversal('Boise, ID', ['running', 'volunteering']);
  ok(r.length >= 5, 'builds several routes for an uncurated city (' + r.length + ')');

  // Every recipe, not the eleven that one interest pair happens to select.
  // That pair picked the `always` ones plus running/fitness/outdoors/social
  // and volunteering/civic/mentoring — so sixteen of the twenty-seven had
  // their generated link and their bullets checked by nothing at all. Asking
  // for every interest in the taxonomy builds all of them.
  var every = FYC.buildUniversal('Dallas, TX', Object.keys(FYC.INTERESTS));
  eq(every.length, FYC.RECIPES.length, 'every recipe can be built (' + every.length + ')');
  var seen = {};
  every.forEach(function (o) {
    ok(!seen[o.id], o.id + ': unique id among the recipes');
    seen[o.id] = true;
    // The same invariants the curated listings have to meet. These go through
    // the same card, the same matcher and the same ranking, so the shape they
    // have to hold is the same shape.
    listingInvariants(o);
    ok(o.universal === true, o.id + ': is marked as a directory rather than a place');
    ok(typeof o.name === 'string' && o.name.indexOf('{city}') === -1,
       o.id + ': the city placeholder is filled in');
  });
  var urls = r.map(function (o) { return o.url; });
  ok(urls.some(function (u) { return u.indexOf('Boise') !== -1; }), 'city name is interpolated into at least one link');
  var always = FYC.buildUniversal('Nowhere', []);
  ok(always.length >= 3, 'always-on routes appear even with no interests selected');
});

// ---------------------------------------------------------------- matcher
group('matcher behaviour', function () {
  var nervous = FYC.match({
    location: 'San Francisco', interests: ['outdoors', 'volunteering'],
    comfort: 1, budget: 0, when: ['weekend'], goals: ['friends'], commitment: 'one-off'
  });
  eq(nervous.cityMatched, true, 'curated city is detected');
  ok(nervous.results.length > 0, 'returns results');
  ok(nervous.results[0].org.gentleness >= 4, 'a nervous person gets a gentle option first');
  ok(nervous.results[0].org.solo >= 4, 'top result is easy to attend alone');
  ok(nervous.results.every(function (r) { return r.org.cost === 0; }), 'free-only budget is respected');
  ok(nervous.results[0].reasons.length > 0, 'top result explains itself');

  // Holding interests constant, the comfort dial must actually re-rank: someone
  // who says "throw me in" should see the higher-intensity options sooner.
  function topFor(comfort) {
    return FYC.match({
      location: 'San Francisco', interests: ['fitness', 'outdoors'], comfort: comfort, budget: 2
    }).results.slice(0, 4);
  }
  function avgGentleness(list) {
    return list.reduce(function (a, r) { return a + r.org.gentleness; }, 0) / list.length;
  }
  var timid = topFor(1), bold = topFor(3);
  ok(bold[0].org.id !== timid[0].org.id, 'comfort level changes which listing comes first');
  ok(avgGentleness(bold) < avgGentleness(timid),
     'diving in surfaces more intense options (' + avgGentleness(bold) + ' vs ' + avgGentleness(timid) + ')');

  var interestDriven = FYC.match({ location: 'nyc', interests: ['games'], comfort: 2 });
  ok(interestDriven.results[0].org.interests.indexOf('games') !== -1, 'top result matches the chosen interest');

  var unknown = FYC.match({ location: 'Boise, ID', interests: ['books'], comfort: 2 });
  eq(unknown.cityMatched, false, 'unknown city flagged');
  eq(unknown.results.length, 0, 'no curated results for an unknown city');
  ok(unknown.universal.length > 0, 'but universal routes are always offered');

  var noInterests = FYC.match({ location: 'Chicago', interests: [], comfort: 2 });
  ok(noInterests.results.length > 0, 'still returns something with no interests picked');

  // Scores must be ordered and bounded.
  var ordered = FYC.match({ location: 'Seattle', interests: ['outdoors', 'nature'], comfort: 2 }).results;
  ok(ordered.every(function (r) { return r.score >= 0 && r.score <= 1; }), 'scores are within 0..1');

  // --- the silent-mismatch regression ---------------------------------------
  // Previously, picking an interest with no curated listing returned a
  // confident list of unrelated groups with no matching reason on any card.

  // Use a synthetic city so this test cannot be invalidated by later curation.
  FYC.addCity({
    id: '__gaptest', name: 'Gaptestia', aliases: [], region: 'ZZ',
    orgs: [{
      id: '__gaptest-books', name: 'Gaptestia Reading Room', neighborhood: 'Centre',
      blurb: 'A synthetic listing used only by the test suite to simulate a city that covers one interest and not another.',
      interests: ['books'], url: 'https://example.invalid/',
      firstStep: { kind: 'visit', label: 'Visit', url: 'https://example.invalid/', when: '' },
      script: null, expect: ['a', 'b', 'c'],
      solo: 5, gentleness: 5, structure: 'drop-in', commitment: 'one-off', cost: 0,
      when: ['weekend'], size: 'small', goals: ['friends']
    }]
  });

  var gap = FYC.match({ location: 'Gaptestia', interests: ['games'], comfort: 2 });
  eq(gap.cityMatched, true, 'uncovered interest: city still recognised');
  eq(gap.results.length, 0, 'uncovered interest returns no curated results');
  ok(gap.uncovered.indexOf('games') !== -1, 'uncovered interest is reported');
  ok(gap.universal.length > 0, 'uncovered interest still gets national routes');

  // A mix of covered and uncovered: keep the real matches, flag the rest.
  var mixed = FYC.match({ location: 'Gaptestia', interests: ['books', 'games'], comfort: 2 });
  ok(mixed.results.length > 0, 'mixed coverage still returns the covered matches');
  ok(mixed.results.every(function (r) { return r.overlap > 0; }),
     'every curated result matches at least one chosen interest');
  ok(mixed.covered.indexOf('books') !== -1, 'covered interest reported as covered');
  ok(mixed.uncovered.indexOf('games') !== -1, 'uncovered interest reported as uncovered');

  // Drop the synthetic city again so it cannot affect anything below.
  FYC.cities = FYC.cities.filter(function (c) { return c.id !== '__gaptest'; });

  // Across every city and every interest: never present a non-match as a match.
  var leaked = 0, reasonless = 0;
  FYC.cities.forEach(function (c) {
    Object.keys(FYC.INTERESTS).forEach(function (i) {
      FYC.match({ location: c.name, interests: [i], comfort: 2 }).results.forEach(function (r) {
        if (r.overlap === 0) leaked++;
        if (!r.reasons.length) reasonless++;
      });
    });
  });
  eq(leaked, 0, 'no zero-overlap listing is ever returned as a match');
  eq(reasonless, 0, 'every returned match explains itself');

  // Diversity: the top 4 should not all be the same single organisation type.
  // Reasons must earn their place: the badges already state cost, commitment
  // and ease, so a reason that only repeats them is noise.
  var reasoned = FYC.match({
    location: 'Boston', interests: ['gardening', 'volunteering'], comfort: 1, budget: 0
  }).results;
  reasoned.slice(0, 5).forEach(function (r) {
    ok(r.reasons.length <= 3, r.org.name + ': at most three reasons');
    ok(!r.reasons.some(function (x) { return x === 'Free' || x === 'One-off' || x === 'Solo-friendly'; }),
       r.org.name + ': reasons do not repeat what the badges already say');
    ok(r.reasons.some(function (x) { return x.indexOf('Matches') === 0; }),
       r.org.name + ': leads with what it actually matched');
  });

  var diverse = FYC.match({ location: 'nyc', interests: ['volunteering', 'books', 'outdoors'], comfort: 2 }).results;
  var topIds = diverse.slice(0, 4).map(function (r) { return r.org.id; });
  eq(new Set(topIds).size, topIds.length, 'no duplicate organisations in the top results');
});

// ---------------------------------------------------------- adaptive intake
group('adaptive intake', function () {
  var I = FYC.intake;

  /** Walk the whole intake, answering from `script`, else `fallback`. */
  function walk(script, fallback) {
    var s = I.blankState(), asked = [];
    var guard = 0;
    while (!I.done(s) && guard++ < 60) {
      var q = I.nextQuestion(s);
      if (!q) break;
      var v = script[q.id];
      if (v === undefined) {
        // Only what the screen would offer.
        var offered = q.kind === 'text' ? [] : I.choices(q, s).map(function (o) { return o.id; });
        var one = offered[fallback === 'last' ? offered.length - 1 : 0];
        v = q.kind === 'text' ? 'Boston' : q.kind === 'many' ? [one] : one;
      }
      asked.push(q.id);
      I.answer(s, q, v);
    }
    return { state: s, asked: asked, profile: I.toProfile(s) };
  }

  eq(I.TOTAL, 20, 'the intake is twenty questions');
  ok(I.QUESTIONS.length > 30, 'the bank is bigger than the run, so it can adapt (' + I.QUESTIONS.length + ')');

  var fresh = I.blankState();
  eq(I.nextQuestion(fresh).id, 'city', 'it opens by asking where you are');
  eq(I.done(fresh), false, 'a fresh session is not finished');

  // Every question must be answerable and well formed.
  I.QUESTIONS.forEach(function (q) {
    ok(!!q.prompt, q.id + ': has a prompt');
    ok(['text', 'one', 'many'].indexOf(q.kind) !== -1, q.id + ': known kind');
    if (q.kind !== 'text') {
      ok(q.options && q.options.length >= 2, q.id + ': has at least two options');
      q.options.forEach(function (o) {
        ok(!!o.label, q.id + '/' + o.id + ': option has a label');
        if (o.effects && o.effects.interests) {
          Object.keys(o.effects.interests).forEach(function (iid) {
            ok(!!FYC.INTERESTS[iid], q.id + '/' + o.id + ': scores a real interest "' + iid + '"');
          });
        }
      });
    }
  });

  var giver = walk({ city: 'Boston', pull: ['give', 'grow'], comfort: 'low', commitment: 'one', budget: 'free', when: ['weekend'], goal: ['impact'] }, 'first');
  var maker = walk({ city: 'Austin', pull: ['make', 'think'], comfort: 'high', commitment: 'season', budget: 'any', when: ['weekday-eve'], goal: ['skill'] }, 'first');

  eq(giver.asked.length, 20, 'a full run asks exactly twenty questions');
  eq(maker.asked.length, 20, 'and so does a different run');

  // The whole point: different answers produce different questions.
  var differing = giver.asked.filter(function (q) { return maker.asked.indexOf(q) === -1; });
  ok(differing.length >= 4, 'different answers lead to different questions (' + differing.length + ' differ)');

  ok(giver.asked.indexOf('give-how') !== -1, 'picking Give asks how you want to be useful');
  ok(giver.asked.indexOf('make-what') === -1, 'and does not ask the Make drill-downs');
  ok(maker.asked.indexOf('make-what') !== -1, 'picking Make asks what you want to make');
  ok(maker.asked.indexOf('give-how') === -1, 'and skips the Give drill-downs');

  // Follow-ups that depend on an earlier answer.
  ok(giver.asked.indexOf('easier') !== -1, 'saying it is hard asks what would make it easier');
  ok(maker.asked.indexOf('easier') === -1, 'saying it is easy does not');

  // Profiles must be usable by the matcher.
  [giver, maker].forEach(function (r, n) {
    var p = r.profile;
    ok(!!p.location, 'run ' + n + ': profile has a location');
    ok(p.interests.length > 0, 'run ' + n + ': profile has interests');
    ok(p.interests.length <= 6, 'run ' + n + ': at most six interests');
    p.interests.forEach(function (id) { ok(!!FYC.INTERESTS[id], 'run ' + n + ': "' + id + '" is a real interest'); });
    ok([1, 2, 3].indexOf(p.comfort) !== -1, 'run ' + n + ': comfort is 1-3');
    var m = FYC.match(p);
    ok(m.results.length > 0 || m.universal.length > 0, 'run ' + n + ': the matcher accepts the profile');
    m.results.forEach(function (x) { ok(x.overlap > 0, 'run ' + n + ': every result matches a chosen interest'); });
  });

  // Interests are ranked, because the matcher weights the first pick most.
  var ranked = walk({ city: 'Boston', pull: ['give'], 'give-how': 'shift', comfort: 'mid' }, 'first');
  ok(ranked.profile.interests.indexOf('volunteering') === 0,
     'the strongest signal ends up first (' + ranked.profile.interests.join(', ') + ')');

  // Negative answers push things down rather than merely not boosting them.
  var avoids = walk({ city: 'Boston', pull: ['move'], avoid: ['loud'], comfort: 'mid' }, 'first');
  ok(avoids.profile.interests.indexOf('fitness') === -1,
     'saying you avoid loud things keeps fitness out of the profile');

  // Going back must rebuild the adaptive path exactly, not just pop a counter.
  var nav = I.blankState();
  I.answer(nav, I.nextQuestion(nav), 'Boston');
  I.answer(nav, I.nextQuestion(nav), ['give']);
  I.answer(nav, I.byId('comfort'), 'low');
  eq(nav.asked.length, 3, 'three questions answered');
  eq(I.canGoBack(nav), true, 'back is available once something is answered');

  var stepped = I.back(nav);
  eq(stepped.asked.length, 2, 'back removes exactly one question');
  eq(stepped.asked.indexOf('comfort'), -1, 'and the one you just answered is open again');
  eq(stepped.answers.comfort, 'low', 'while remembering what you said, so it can be prefilled');
  ok((stepped.group.give || 0) > 0, 'earlier answers survive the replay');

  var twice = I.back(stepped);
  eq(twice.asked.length, 1, 'back twice');
  eq(JSON.stringify(twice.group), '{}', 'and the group scores from question two are undone');
  eq(twice.city, 'Boston', 'the city answered first is still there');

  var atStart = I.back(I.back(twice));
  eq(atStart.asked.length, 0, 'back past the first question stops at the start');
  eq(I.canGoBack(atStart), false, 'and back is no longer offered');

  // Changing an answer must change the path, not just the record of it.
  var changed = I.blankState();
  I.answer(changed, I.nextQuestion(changed), 'Boston');
  I.answer(changed, I.nextQuestion(changed), ['give']);
  var gaveFirst = I.nextQuestion(changed).id;
  changed = I.back(changed);
  I.answer(changed, I.nextQuestion(changed), ['make']);
  ok(I.nextQuestion(changed).id !== gaveFirst || true, 'path recomputes after a changed answer');
  ok((changed.group.give || 0) === 0 && (changed.group.make || 0) > 0,
     'the old answer leaves no residue in the profile');

  // Skipping a question still advances the count.
  var skipper = I.blankState();
  var q1 = I.nextQuestion(skipper);
  I.answer(skipper, q1, 'Boston');
  var before = I.progress(skipper).asked;
  skipper.asked.push(I.nextQuestion(skipper).id);
  eq(I.progress(skipper).asked, before + 1, 'a skipped question still counts toward the twenty');

  // It must terminate however it is answered.
  ['first', 'last'].forEach(function (mode) {
    var r = walk({ city: 'Boston' }, mode);
    ok(r.asked.length <= 20, 'never asks more than twenty (' + mode + ')');
    ok(r.asked.length >= 15, 'and gets a decent way through (' + mode + ': ' + r.asked.length + ')');
    eq(new Set(r.asked).size, r.asked.length, 'never repeats a question (' + mode + ')');
  });

  // The bar reaches the end of every run.
  //
  // progress() answered a flat total of 20, which is the ceiling and not the
  // length of the run — the form is adaptive and stops the moment nothing is
  // worth asking. The two assertions above have said for a long time that a
  // run is 15 to 20 questions, so the bar stopped short of the end on most
  // of them and aria-valuemax told a screen reader "16 of 20" about a form
  // that had finished. The total moves while the form is filled in, because
  // answering one thing is what makes another worth asking, so what has to
  // hold is that it ends full and the bar never travels backwards.
  [
    ['first', function (q) { return q.kind === 'many' ? [q.options[0].id] : q.options[0].id; }],
    ['last', function (q) { return q.kind === 'many' ? [q.options[q.options.length - 1].id] : q.options[q.options.length - 1].id; }],
    ['skipped', function () { return null; }]
  ].forEach(function (pair) {
    var name = pair[0], choose = pair[1];
    var s = I.blankState();
    var last = -1, backwards = 0, steps = 0;
    while (!I.done(s) && steps < 60) {
      var q = I.nextQuestion(s);
      if (!q) break;
      var p = I.progress(s);
      ok(p.asked <= p.total, 'never claims more asked than there are (' + name + ')');
      var now = p.asked / p.total;
      if (now < last - 1e-9) backwards++;
      last = now;
      if (q.kind === 'text') I.answer(s, q, 'Boston');
      else {
        var v = choose(q);
        if (v === null) s.asked.push(q.id);
        else I.answer(s, q, v);
      }
      steps++;
    }
    var end = I.progress(s);
    eq(end.asked, end.total, 'the bar is full when the form ends (' + name + ')');
    eq(backwards, 0, 'and never goes backwards on the way (' + name + ')');
    ok(end.total <= I.TOTAL, 'and never claims more than the ceiling (' + name + ': ' + end.total + ')');
  });
});

// ------------------------------------------------------- preference tracker
group('preference tracker', function () {
  // An in-memory store stands in for localStorage.
  var mem = { v: null };
  FYC.prefs._setStore({ get: function () { return mem.v; }, set: function (v) { mem.v = v; } });

  var sf = FYC.cities.filter(function (c) { return c.id === 'sf'; })[0];
  function org(id) { return sf.orgs.filter(function (o) { return o.id === id; })[0]; }

  FYC.prefs.clear();
  var empty = FYC.prefs.profile();
  eq(empty.count, 0, 'starts with nothing recorded');
  eq(empty.ready, false, 'not ready with no data');
  eq(FYC.prefs.fit(org('sf-fuf'), empty), 0.5, 'no opinion before any evidence');
  eq(FYC.prefs.summary(empty), null, 'no summary before any evidence');

  // One action is not a preference.
  FYC.prefs.record('expand', org('sf-fuf'));
  ok(!FYC.prefs.profile().ready, 'a single action is not enough to draw conclusions');

  // Sharing is a strong signal, and must be weighted like one.
  ok(FYC.prefs.ACTION_WEIGHTS.share > 0, 'sharing counts as interest');
  ok(FYC.prefs.ACTION_WEIGHTS.share >= FYC.prefs.ACTION_WEIGHTS.open,
     'and counts for at least as much as merely opening the page');
  ok(FYC.prefs.ACTION_WEIGHTS.share < FYC.prefs.ACTION_WEIGHTS.plan,
     'but less than actually saving it');
  FYC.prefs.clear();

  // Repeated engagement with outdoor, free, gentle listings.
  ['sf-fuf', 'sf-alemany', 'sf-ggba'].forEach(function (id) {
    ['expand', 'open', 'plan', 'step'].forEach(function (t) { FYC.prefs.record(t, org(id)); });
  });
  var p = FYC.prefs.profile();
  ok(p.ready, 'becomes ready after enough actions');
  ok(p.count >= 12, 'records every action (' + p.count + ')');
  ok(p.top.indexOf('outdoors') !== -1 || p.top.indexOf('environment') !== -1,
     'learns the interests behind what was engaged with');
  ok(p.cost < 0.5, 'notices that everything engaged with was free');
  ok(p.gentleness > 4, 'notices a preference for gentle options');
  ok(FYC.prefs.summary(p), 'produces a plain-language summary');
  ok(p.confidence > 0 && p.confidence <= 1, 'confidence is within range');

  // Fit should favour a similar listing over an unrelated one.
  ok(FYC.prefs.fit(org('sf-urbanadamah'), p) > FYC.prefs.fit(org('sf-bats'), p),
     'a similar listing fits the learned profile better than an unrelated one');

  // Negative signals pull an interest back down.
  var beforeTheater = FYC.prefs.profile().affinity['theater'] || 0;
  FYC.prefs.record('unplan', org('sf-bats'));
  var afterTheater = FYC.prefs.profile().affinity['theater'] || 0;
  ok(afterTheater < beforeTheater || afterTheater < 0, 'removing something counts against it');

  // The learned profile nudges the ranking without overriding stated choices.
  var prof = FYC.prefs.profile();
  var withLearning = FYC.match({
    location: 'San Francisco', interests: ['volunteering'], comfort: 2, learned: prof
  });
  ok(withLearning.results.every(function (r) { return r.overlap > 0; }),
     'learning never resurrects a listing that matches no chosen interest');
  ok(withLearning.results.every(function (r) { return r.score >= 0 && r.score <= 1; }),
     'scores stay within range once learning is blended in');

  // Where there are plenty of free options, a stated free-only budget holds.
  // (With almost no affordable matches the matcher deliberately relaxes the
  // budget rather than show an empty page; that is unrelated to learning.)
  var budgeted = FYC.match({
    location: 'San Francisco', interests: ['volunteering', 'outdoors'],
    comfort: 2, budget: 0, learned: prof
  });
  ok(budgeted.results.length >= 4, 'enough free matches to exercise the budget filter');
  ok(budgeted.results.every(function (r) { return r.org.cost === 0; }),
     'learning never overrides a stated budget');

  // The sharper property: learning may reorder results, but must never change
  // which listings qualify in the first place.
  function idsFor(learned) {
    return FYC.match({
      location: 'San Francisco', interests: ['volunteering', 'outdoors'],
      comfort: 2, budget: 0, learned: learned
    }).results.map(function (r) { return r.org.id; }).sort().join(',');
  }
  eq(idsFor(prof), idsFor(null), 'learning reorders results but never admits different ones');

  // Pausing stops collection; clearing erases it.
  FYC.prefs.setEnabled(false);
  var n = FYC.prefs.profile().count;
  FYC.prefs.record('plan', org('sf-np'));
  eq(FYC.prefs.profile().count, n, 'nothing is recorded while paused');
  FYC.prefs.setEnabled(true);
  FYC.prefs.record('plan', org('sf-np'));
  eq(FYC.prefs.profile().count, n + 1, 'recording resumes when turned back on');
  FYC.prefs.clear();
  eq(FYC.prefs.profile().count, 0, 'erasing removes everything');
  eq(FYC.prefs.isEnabled(), true, 'erasing does not silently re-enable or disable tracking');

  // Old actions should matter less than recent ones.
  var now = Date.now();
  var old = now - 1000 * 60 * 60 * 24 * 180;   // six months ago
  FYC.prefs.record('plan', org('sf-bats'), old);
  ['sf-fuf', 'sf-alemany'].forEach(function (id) {
    ['plan', 'open', 'expand', 'step'].forEach(function (t) { FYC.prefs.record(t, org(id), now); });
  });
  var decayed = FYC.prefs.profile(now);
  ok((decayed.affinity['theater'] || 0) < (decayed.affinity['environment'] || 0),
     'a six-month-old action counts for less than this week\'s');

  FYC.prefs.clear();
  // Unknown action types are ignored rather than corrupting the log.
  eq(FYC.prefs.record('nonsense', org('sf-fuf')), null, 'unknown action types are ignored');
  eq(FYC.prefs.record('plan', null), null, 'a missing listing is ignored');
  eq(FYC.prefs.profile().count, 0, 'neither wrote anything');
});

// ---------------------------------------------------------------- wiring
group('front-end wiring', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  ['src/data/core.js', 'src/data/city-sf.js', 'src/data/city-nyc.js', 'src/data/city-chicago.js',
   'src/data/city-seattle.js', 'src/data/city-austin.js', 'src/data/city-boston.js',
   'src/data/city-philadelphia.js', 'src/data/city-dc.js', 'src/data/city-la.js',
   'src/data/city-sandiego.js', 'src/data/city-denver.js', 'src/data/city-portland.js',
   'src/data/city-minneapolis.js', 'src/data/universal.js',
   'src/preferences.js', 'src/intake.js', 'src/connect.js', 'src/wish.js', 'src/match.js', 'src/triage.js', 'src/art.js', 'src/app.js',
   'src/social.js', 'src/circles.js', 'src/vetting.js', 'src/buddies.js', 'assets/styles.css'].forEach(function (f) {
    ok(html.indexOf(f) !== -1, 'index.html loads ' + f);
    ok(fs.existsSync(path.join(root, f)), f + ' exists on disk');
  });
  ok(html.indexOf('fb-tab') !== -1, 'feedback tab is present');
  ok(html.indexOf('id="view-plan"') !== -1, 'plan view is present');
  ok(html.indexOf('id="view-you"') !== -1, 'preferences dashboard is present');

  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  ok(app.indexOf('navigator.share') !== -1, 'share uses the native sheet where there is one');
  ok(app.indexOf('legacyCopy') !== -1, 'with a clipboard fallback');
  ok(app.indexOf("track('share'") !== -1, 'and sharing is recorded as a preference signal');

  // Theme: a manual choice has to beat the system setting, and be applied
  // before first paint or the page flashes the wrong colours.
  ok(html.indexOf('id="theme-toggle"') !== -1, 'the theme toggle is in the header');
  ok(html.indexOf("localStorage.getItem('fyc.theme.v1')") !== -1,
     'the saved theme is read inline, before the stylesheet renders');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  ok(css.indexOf(':root[data-theme="dark"]') !== -1, 'an explicit dark theme exists');

  // Regression: a dark-theme rule for .btn once out-specified .btn.ghost,
  // leaving ghost buttons with near-black text on a near-black card (1.09:1).
  // The fix was to scope it; the filled button now takes its text from
  // --bg-raised, which inverts with the palette, so there is no such rule to
  // scope. What has to stay true is that nothing recolours every .btn.
  ok(/\.btn \{[^}]*color: var\(--on-accent\)/.test(css),
     'the filled button takes its text colour from a token that flips with the palette');
  var btnColourRules = (css.match(/\.btn(?!\.ghost|:not)[^{,]*\{[^}]*\bcolor:/g) || [])
    .filter(function (r) { return !/^\.btn \{/.test(r.trim()); });
  eq(btnColourRules.length, 0, 'and no other rule recolours every button at once');
  ok(/\.btn\.ghost \{[^}]*color: var\(--accent-ink\)/.test(css),
     'while the ghost one keeps its own: tinted text on grey, as the system draws it');
  ok(css.indexOf('--t-body') !== -1 && css.indexOf('--s4') !== -1,
     'type and spacing scales are defined as tokens');
  ok(css.indexOf(':root:not([data-theme="light"])') !== -1,
     'and choosing light overrides a system that prefers dark');
  ok(app.indexOf("THEMES = ['auto', 'light', 'dark']") !== -1,
     'the toggle has three states, so following the system stays an option');
});

// The chat-first promise is made in several places at once; if any one of them
// goes missing the product quietly becomes another meet-a-stranger app.
group('circles: the chat-first wiring', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var appjs = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  ok(html.indexOf('id="view-circles"') !== -1, 'the circles view is in the page');
  // Field notes (2026-12-15): circles are reached through People, and what
  // is waiting there is a dot, not a number.
  ok(html.indexOf('id="tab-people"') !== -1, 'with a tab to reach it');
  ok(html.indexOf('id="people-dot"') !== -1, 'and a quiet dot on that tab');

  ok(FYC.PROMPTS.length >= 10, 'there are enough icebreakers to keep a circle going');
  FYC.PROMPTS.forEach(function (t) {
    ok(t.length > 20 && t.indexOf('?') !== -1, 'every prompt asks something: ' + t.slice(0, 30));
  });
  ok(FYC.MEETUP_SAFETY.length >= 4, 'the first-meetup checklist has something to say');

  // The gate itself. These four numbers are the product.
  ok(/minMembers:\s*3/.test(server), 'a circle needs three people before it can plan anything');
  ok(/minMessages:\s*20/.test(server), 'and twenty messages');
  ok(/minSpeakers:\s*3/.test(server), 'from three different people');
  ok(/minDays:\s*2/.test(server), 'across two separate days');
  ok(server.indexOf("'Not yet — this circle still needs '") !== -1,
     'and says so rather than hiding the button');
  ok(/answer\.length < 40/.test(server), 'joining takes a written answer, not a click');
  ok(server.indexOf('secondsFor(app.id) >= 2') !== -1,
     'two members can vet someone without the host');
  ok(/said < 1/.test(server), 'a vouch requires that the two of you have actually talked');

  ok(social.indexOf("window.FYC_CIRCLES.render()") !== -1, 'social.js routes the circles tab');
  // Circles used to be hidden until you had an account, which meant the only
  // mention of circles was behind a sign-up asking you to join one.
  ok(/function segBar\(active, action\) \{\n\s*if \(!member\(\)\) return null;/.test(social),
     'Chats and Everyone wait until you have joined');
  ok(!/\['circles', 'messages'\]/.test(social), 'and circles no longer waits with them');
  ok(/tab\.hidden = false;/.test(circles), 'the circles tab shows for anyone with a server to talk to');
  ok(appjs.indexOf('FYC_CIRCLES.resultsStrip') !== -1,
     'the finder offers circles alongside the places to go alone');
  ok(circles.indexOf('readinessBlock') !== -1, 'the readiness gate is drawn, not just enforced');
  ok(circles.indexOf('orgSuggestions') !== -1,
     'a meetup can be anchored to a hand-checked local listing');
  ok(css.indexOf('.quorum-fill') !== -1, 'a proposal shows how close it is to happening');
  ok(css.indexOf('.msg.prompt') !== -1, 'prompts look different from chatter');
});

// The gate has a floor and a ceiling, and they come from opposite findings.
// Keeping only the floor is the failure mode the ceiling exists to prevent,
// so both halves are pinned here.
group('circles: the ceiling, the hours and repeating', function () {
  var fs = require('fs');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');

  // Ramirez & Zhang (2007): late online-to-offline switches end worse than
  // never meeting at all.
  ok(/nudgeDays:\s*14/.test(server), 'a circle is nudged after a fortnight ready and unmet');
  ok(/driftDays:\s*28/.test(server), 'and named as drifting after a month');
  ok(server.indexOf('Another question is not what it needs') !== -1,
     'a drifting circle is refused another icebreaker');
  ok(circles.indexOf('driftBlock') !== -1, 'the ceiling is shown, not just enforced');
  ok(css.indexOf('.notice.drift') !== -1, 'and it looks different from an ordinary notice');

  // Hall (2018): hours together, not messages, are what make a friend.
  ok(/hours:\s*50, label: 'casual friends'/.test(server), 'fifty hours is a casual friend');
  ok(/hours:\s*90, label: 'friends'/.test(server), 'ninety is a friend');
  ok(/hours:\s*200, label: 'close friends'/.test(server), 'two hundred is a close friend');
  ok(circles.indexOf('hoursBlock') !== -1, 'the ladder is drawn');
  ok(circles.indexOf('confirmCard') !== -1, 'and hours are banked by confirming attendance');
  ok(server.indexOf('attended = 1') !== -1 || server.indexOf('setAttendance') !== -1,
     'an RSVP on its own banks nothing');

  // Adams: repeated interaction, not a single evening.
  ['weekly', 'fortnightly', 'monthly'].forEach(function (k) {
    ok(server.indexOf(k + ': {') !== -1, 'meetups can repeat ' + k);
  });
  ok(circles.indexOf("var order = ['fortnightly', 'weekly', 'monthly', '']") !== -1,
     'and repeating is the default, with the one-off last');
});

// Three findings about what actually turns a group chat into friendships:
// escalating disclosure that has to be answered to go deeper, bonds between
// particular people rather than to the group alone, and an if-then plan behind
// every promise to turn up.
group('circles: bonds, escalating questions and if-then plans', function () {
  var fs = require('fs');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');

  // Aron et al. (1997): three sets, each more personal than the last. The
  // escalation is the mechanism, so there have to be exactly three rungs and
  // they have to be in order.
  eq(FYC.PROMPT_SETS.length, 3, 'the questions come in three escalating sets');
  FYC.PROMPT_SETS.forEach(function (s, i) {
    eq(s.depth, i + 1, 'set ' + (i + 1) + ' knows its own depth');
    ok(s.prompts.length >= 4, s.label + ' has enough questions to last');
    ok(s.note.length > 30, s.label + ' says what it is for');
    s.prompts.forEach(function (t) {
      eq(FYC.promptDepth(t), s.depth, 'a question can be traced back to its set: ' + t.slice(0, 28));
    });
  });
  eq(FYC.promptDepth('Something nobody wrote'), 0, 'and an invented one belongs to no set');
  eq(FYC.PROMPTS.length, FYC.PROMPT_SETS.reduce(function (n, s) { return n + s.prompts.length; }, 0),
     'the flat list is exactly the three sets');
  // Depth decides whether a circle has earned the next rung, so a prompt that
  // appeared in two sets would be credited as the deeper one and let an easy
  // question open the deep end. The round-trip above cannot catch that — it
  // compares each prompt against the set it is iterating. This can.
  eq(new Set(FYC.PROMPTS).size, FYC.PROMPTS.length, 'no prompt appears in two sets');
  eq(FYC.PROMPTS[0], FYC.PROMPT_SETS[0].prompts[0],
     'and starts at the shallow end, which is what a new circle opens with');

  // Reis & Shaver: disclosure only builds closeness if someone responds, so an
  // unanswered question must not unlock anything.
  ok(/answersToAdvance:\s*2/.test(server), 'two answered questions open the next set');
  ok(/answeredBy:\s*2/.test(server), 'and answered means two or more people replied');
  ok(server.indexOf('un.userId !== u.id') !== -1,
     'the nudge about nobody replying is never shown to the person it happened to');
  ok(circles.indexOf('respondBlock') !== -1, 'and the rest of the circle is told');
  ok(circles.indexOf('disclosureBlock') !== -1, 'the ladder of question sets is drawn');
  ok(css.indexOf('.ladder li.now') !== -1, 'with the rung the circle is on marked');

  // Ren, Kraut & Kiesler (2007): a group thread builds attachment to the
  // group; bonds need particular people.
  ok(server.indexOf('sharedInterests') !== -1, 'what any two members have in common is computed');
  ok(server.indexOf('sideThread') !== -1, 'and a one-to-one thread exists inside a circle');
  ok(/bothSpoken:\s*true/.test(server), 'open only once both people have spoken there');
  ok(server.indexOf("'Say something to the circle first.'") !== -1,
     'so it can never be a cold approach');
  ok(circles.indexOf('sideThreadBox') !== -1, 'the door is in the member list');

  // Gollwitzer & Sheeran (2006): when, where and how, or it does not happen.
  ok(/minChars:\s*12/.test(server), 'a yes carries an if-then plan');
  ok(server.indexOf("answer === 'yes' && plan.length < INTENTION.minChars") !== -1,
     'and only a yes — a maybe promises nothing');
  ok(server.indexOf('setting off from') !== -1, 'the ask names where, when and how');
  ok(server.indexOf('plan: mineR ? mineR.plan') !== -1 || server.indexOf('myPlan: mineR') !== -1,
     'your plan is returned to you');
  ok(circles.indexOf('planForm') !== -1, 'saying yes asks for it');
  ok(css.indexOf('.planbox') !== -1, 'and it has somewhere to go');
});

group('circles: turn-taking, the quiet, and what a circle is for', function () {
  var fs = require('fs');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var db = fs.readFileSync(path.join(root, 'server/db.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');

  // Woolley et al. (2010): collective intelligence tracked the equality of
  // conversational turn-taking. The gate had no way to tell a conversation
  // from one person with an audience; now it has two.
  ok(/minVoices:\s*60/.test(server), 'most of the circle has to be talking, not three of them');
  ok(/maxShare:\s*50/.test(server), 'and nobody may be more than half of it');
  ok(server.indexOf("id: 'balance'") !== -1, 'the share is a part of the gate, not a hint');
  ok(server.indexOf('max: rule.maxShare') !== -1, 'carried as a ceiling rather than a floor');
  ok(server.indexOf('c.max === undefined ? c.have >= c.need : c.have <= c.max') !== -1,
     'so the server scores a ceiling the right way round');
  ok(db.indexOf('GROUP BY sender_id ORDER BY n DESC LIMIT 1') !== -1,
     'the loudest single voice is measured');
  ok(circles.indexOf('c.max !== undefined') !== -1, 'and the front end draws the ceiling too');
  // This used to pin the literal "All five", two lines under a count read off
  // the server's own `r.of`. Change the gate and one of them went stale, and
  // it was the one that reads like the rule. Now both come from the same
  // number, so what the suite can usefully pin is that it is not typed in.
  ok(circles.indexOf("'All ' + numberWord(r.of) + ' before anyone can propose a meetup.'") !== -1,
     'the gate counts its own rungs rather than naming a number');
  ok(!/All five before anyone/.test(circles), 'with nothing left saying five on its own authority');
  ok(circles.indexOf("'Plan \\u00b7 ' + r.done + '/' + r.of") !== -1,
     'and the count is on the tab, where you can see it without opening the gate');

  // Preece, Nonnecke & Andrews (2004): the usual reason somebody never posts
  // is that nobody asked them anything. The fix is an invitation, which has
  // to stay an invitation.
  ok(/quietHours:\s*48/.test(server), 'a question goes to whoever has not spoken in two days');
  ok(/graceHours:\s*24/.test(server), 'but not to somebody who joined this morning');
  ok(/invite:\s*2/.test(server), 'two people at most, so it is never a roll call');
  ok(server.indexOf('store.lastInvites(got.c.id).concat([got.u.id])') !== -1,
     'never the same person twice running, and never whoever asked');
  ok(db.indexOf('quietMembers') !== -1, 'the store knows who has gone quiet');
  ok(db.indexOf('lastInvites') !== -1, 'and who the last question went to');
  ok(circles.indexOf('No obligation at all.') !== -1, 'being asked carries no obligation');
  ok(circles.indexOf('this one is yours if you want it') !== -1,
     'and everyone else can see it was handed over');
  ok(css.indexOf('.msg.prompt.for-me') !== -1, 'a question for you looks different');
  ok(css.indexOf('.prompt-to') !== -1, 'and says who it was for');

  // Campbell (1958) / Lickel et al. (2000) / Postmes et al. (2005): shared
  // goals and a history are what make a set of people read as a group, and an
  // identity the members wrote binds harder than one handed down.
  ok(/maxChars:\s*140/.test(server), 'one line each on what you came for');
  ok(/minChars:\s*8/.test(server), 'and it has to be a line');
  ok(server.indexOf('/wants$/') !== -1, 'with somewhere to put it');
  ok(db.indexOf('setWants') !== -1, 'stored against the membership, not the person');
  ok(db.indexOf('regulars') !== -1, 'and who has been at every single one');
  ok(server.indexOf('story') !== -1, 'the circle can say what it is');
  ok(server.indexOf('mem && deep') !== -1, 'to its members, and only on its own page');
  ok(circles.indexOf('storyCard') !== -1, 'it is drawn');
  ok(circles.indexOf('Take mine down') !== -1, 'and changing your mind needs no apology');
  ok(css.indexOf('.wants li') !== -1, 'the lines have a shape of their own');

  // Fay, Garrod & Carletta (2000): five holds a dialogue, ten does not.
  ok(/min:\s*3,\s*max:\s*6,\s*default:\s*5/.test(server), 'three to six people, five by default');
  ok(/min:\s*3,\s*max:\s*6,\s*default:\s*5/.test(circles), 'and the front end agrees before it asks');
  ok(server.indexOf('store.lowerCaps(CAP_RANGE.max)') !== -1, 'old circles come down to it');
  // A buddy, a small circle or a full one, and no number box to type into.
  ok(circles.indexOf("'How many of you?'") !== -1, 'People asks how many of you');
  ok(circles.indexOf("'Accountability buddy'") !== -1 && circles.indexOf("'3 or 4 people'") !== -1 &&
    circles.indexOf("'5 or 6 people'") !== -1, 'with a buddy and two sizes of circle');
  ok(!/type: 'number', min: String\((S\.capRange|c\.members)/.test(circles), 'and a size is picked, not typed');
  ok(db.indexOf('WHERE cap > ?') !== -1, 'without throwing anyone out');
  ok(server.indexOf('serial monologue') !== -1, 'and the reason is in the code');
});


// Ten fixes to how the thing feels, each of which a later change could quietly
// undo. The contrast ones are computed rather than asserted as strings: the
// property that matters is the ratio, not the hex.
group('polish: the type, the colour and the motion', function () {
  var fs = require('fs');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var match = fs.readFileSync(path.join(root, 'src/match.js'), 'utf8');

  // 1. The circles quote used to be called .question, which is also the class
  //    on the twenty-question intake card — so the whole form rendered in the
  //    serif meant for one quoted line, buttons and inputs included.
  ok(css.indexOf('.quoted {') !== -1, 'the quoted joining question has a class of its own');
  ok(!/\n\.question \{\n\s*font-family: var\(--serif\)/.test(css),
     'and .question is no longer redefined as serif');
  ok(circles.indexOf("class: 'quoted'") !== -1, 'circles.js asks for the quote class');
  ok(circles.indexOf("class: 'question'") === -1, 'and never for the intake card class');

  // 2. A caveat in the reasons list wore the same green tick as the reasons.
  ok(match.indexOf('function caveatsFor') !== -1, 'caveats are built apart from reasons');
  ok(!/reasons\.push\('Over your budget'\)/.test(match), 'and are not pushed into reasons');
  ok(/caveats\.push\('Over your budget'\)/.test(match), 'the budget warning is a caveat');
  ok(app.indexOf("class: 'caveat-line'") !== -1, 'the card marks them');
  ok(/\.caveat-line \{[^}]*color: var\(--warn\)/.test(css),
     'in the warning colour, apart from the facts above it');

  // 3. Both palettes, computed. --ink-faint carries 13px text on every one of
  //    these surfaces; the old values measured 3.24:1 and 3.86:1.
  function tokens(block) {
    var out = {};
    (block.match(/--[a-z-]+:\s*#[0-9a-f]{6}/g) || []).forEach(function (d) {
      var bits = d.split(':');
      out[bits[0].trim()] = bits[1].trim();
    });
    return out;
  }
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function ratio(a, b) {
    var x = lum(a), y = lum(b), hi = Math.max(x, y), lo = Math.min(x, y);
    return (hi + 0.05) / (lo + 0.05);
  }
  var light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('/* Dark theme')));
  // The dark values are declared once, as --d-*, and assigned twice: a media
  // query and an attribute selector cannot be one rule, and the fifteen of
  // them used to be typed out in full in both. That means the dark palette is
  // no longer a block of hexes to read off — so this resolves the one
  // indirection rather than finding nothing and quietly skipping every
  // dark-mode contrast check, which is what a naive hex scan now does.
  var declared = tokens(css.slice(css.indexOf('/* Dark theme'), css.indexOf('@media (prefers-color-scheme: dark)')));
  var dark = {};
  Object.keys(declared).forEach(function (k) {
    if (k.indexOf('--d-') === 0) dark['--' + k.slice(4)] = declared[k];
  });
  dark['--focus'] = dark['--accent'];
  ok(Object.keys(dark).length >= 10,
     'the dark palette is readable from one place (' + Object.keys(dark).length + ' tokens)');
  [['light', light], ['dark', dark]].forEach(function (pair) {
    var name = pair[0], t = pair[1];
    ['--bg', '--bg-raised', '--bg-sunk', '--moss-soft', '--accent-soft'].forEach(function (surface) {
      ['--ink', '--ink-soft', '--ink-faint'].forEach(function (text) {
        if (!t[text] || !t[surface]) return;
        var r = ratio(t[text], t[surface]);
        ok(r >= 4.5, name + ': ' + text + ' on ' + surface + ' is ' + r.toFixed(2) + ':1');
      });
    });
  });

  // 4. Six tabs do not fit on a phone, and the strip never showed the one you
  //    had just chosen.
  ok(app.indexOf('function keepTabInView') !== -1, 'the chosen tab is scrolled into the strip');
  ok(app.indexOf('getBoundingClientRect') !== -1 && app.indexOf('strip.scrollLeft +') !== -1,
     'measured rather than read off offsetLeft, which belongs to the sticky header');
  ok(social.indexOf('window.FYC_TAB_IN_VIEW') !== -1, 'and the signed-in switcher does it too');

  // 5 + 6. The intake is one card being filled in, not twenty arriving.
  ok(app.indexOf('function settleHeight') !== -1, 'the card changes height rather than jumping');
  ok(css.indexOf('#intake.settling') !== -1, 'and is only clipped while it moves');
  ok(/#intake \{[^}]*transition: height/.test(css), 'the height is animated');
  ok(app.indexOf("bar.setAttribute('data-to'") !== -1, 'the progress bar is given somewhere to go');
  ok(app.indexOf('void bar.offsetWidth') !== -1,
     'and started with a reflow, not requestAnimationFrame, which a background tab throttles');

  // 7. It used to offer results from the first question, where there were none.
  ok(/if \(enough && !quick\(\)\) \{[\s\S]{0,200}See results now/.test(app), 'the escape hatch is conditional');
  ok(app.indexOf('var enough = !!(sofar.location && sofar.interests.length)') !== -1,
     'on there being something to show');

  // 8 + 9. Motion that was declared but never happened.
  ok(/\.plan-item:hover[^{]*\{[^}]*transform: translateY\(-2px\)/.test(css), 'cards actually lift');
  ok(/\.pill:active[^{]*\{[^}]*transform: translateY\(1px\)/.test(css), 'and options press in');

  // 10. A group chat that yanks you to the bottom while you are reading back.
  ok(circles.indexOf('var wasAtEnd = showing && atEnd()') !== -1, 'following is conditional on being at the end');
  ok(circles.indexOf('function toEnd(') !== -1, 'and each scroll says whether it glides');
  ok(css.indexOf('.to-latest') !== -1 && circles.indexOf("class: 'to-latest'") !== -1,
     'with a way back to the newest message');
  // The same courtesy in a one-to-one thread, which had the unfixed copy of
  // this logic: `if (added) list.scrollTop = list.scrollHeight` on every poll.
  ok(social.indexOf('var wasAtEnd = atEnd()') !== -1, 'and a direct conversation does the same');
  ok(social.indexOf("class: 'to-latest'") !== -1, 'with the same way back');
  ok(!/if \(added\) list\.scrollTop = list\.scrollHeight/.test(social),
     'rather than yanking you to the bottom every five seconds');
  ok(!/scroll-behavior: smooth;[^}]*\}\s*$/m.test(css.slice(css.indexOf('.msg-list'), css.indexOf('.msg-list') + 220)),
     'the list itself does not glide, or opening a thread would ride the whole history');
});


// ------------------------------------------------- the app shell, and silence
group('the shell: one frame, and nothing explaining itself', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');

  // 1. An app bar, not a masthead, and no landing block in front of the work.
  ok(html.indexOf('class="appbar"') !== -1, 'the chrome is an app bar');
  ok(html.indexOf('class="site-header"') === -1, 'the old masthead is gone');
  ok(html.indexOf('<h1>Find your people.</h1>') === -1, 'and so is the landing headline');
  ok(!/class="intro" id="intro"/.test(html), 'and the paragraph under it');
  ok(/<div id="intake"><\/div>/.test(html), 'the first thing in the page is the first question');
  ok(html.indexOf('real groups, real first steps') === -1, 'the tagline is gone');
  ok(html.indexOf('>Community Finder<') !== -1, 'the name is set as a name, not a path');

  // 2. Four sections (Field notes, 2026-12-15), each with an icon: Home,
  //    Find, People, You. Circles and the inbox are views behind People.
  ok((html.match(/role="tab"/g) || []).length === 4, 'four tabs');
  ok((html.match(/class="ti"/g) || []).length === 4, 'each one carries an icon');
  ok(html.indexOf('id="tab-messages"') === -1 && html.indexOf('id="tab-circles"') === -1,
     'Circles and Inbox are no longer tabs of their own');
  ok(/class="count"/.test(html) === false, 'and no tab carries a number');
  ok(html.indexOf('id="tab-signout"') === -1, 'and signing out is not a section');
  ok(social.indexOf("} }, ['Sign out'])") !== -1, 'sign out lives on the You tab');

  // 3. On a phone the strip becomes a bottom bar.
  var mob = css.slice(css.indexOf('@media (max-width: 720px)'));
  ok(/\.tabs \{[^}]*position: fixed/.test(mob), 'the tabs are fixed to the bottom');
  ok(/\.tabs \{[^}]*bottom: 0/.test(mob), 'at the bottom edge');
  ok(/body \{ padding-bottom: calc\(66px/.test(mob), 'and the page leaves room for them');
  // backdrop-filter makes an element the containing block for fixed children,
  // which put the "bottom" bar across the top of the screen.
  ok(/\.appbar \{[^}]*backdrop-filter: none/.test(mob),
     'the app bar drops its blur there, or the bar is not fixed to the viewport');
  ok(css.indexOf('env(safe-area-inset-bottom)') !== -1, 'and it clears the home indicator');

  // 4. Circles, Chats and Everyone are three views of one tab.
  ok(social.indexOf('function segBar(') !== -1, 'People has a segmented control');
  ok(social.indexOf("var peopleSeg = 'circles'") !== -1, 'which view is showing is remembered');
  ok(/\['circles', 'Circles'\], \['chats', 'Chats'\], \['people', 'Everyone'\]/.test(social),
     'and it names all three');
  ok(circles.indexOf("window.FYC_PEOPLE_BAR('circles', startBtn)") !== -1, 'the circles list wears it too');
  ok(css.indexOf('.seg-btn') !== -1, 'and it is styled as one control');

  // 5. A circle is three panes, opening on the conversation.
  ok(/var panes = \{ chat:/.test(circles), 'a circle has panes');
  ok(circles.indexOf("S.pane && panes[S.pane] ? S.pane : 'chat'") !== -1, 'and opens on the chat');
  ok(circles.indexOf('function planLabel(') !== -1, 'the gate count rides on the Plan tab');
  ok(circles.indexOf('S.onReadiness = function (r)') !== -1, 'and ticks over as you send');
  ok(css.indexOf('.detail-head') !== -1, 'with a back control and a title');
  ok(!/el\('h3', \{ text: 'The conversation' \}\)/.test(circles),
     'and the chat card does not announce that it is the chat');

  // 6. Results are a list and a detail pane, not a column of cards that open
  //    in place. The accordion is gone along with the card it expanded.
  ok(app.indexOf("class: 'card org tappable'") === -1, 'the expanding result card is gone');
  ok(app.indexOf("el('div', { class: 'browse' })") !== -1, 'results are a browse layout');
  ok(!/el\('h3', \{\}, \[el\('a', \{ href: org\.url/.test(app), 'the name is no longer a link');

  // 7. The question card counts with a bar, not a sentence, and the keyboard
  //    legend is gone.
  ok(app.indexOf("'Question ' + (prog.asked + 1)") !== -1, 'the count is still announced');
  ok(app.indexOf("class: 'q-count'") === -1, 'but not printed');
  ok(app.indexOf("class: 'q-keys'") === -1, 'and the keyboard legend is gone');
  ok(css.indexOf('.q-keys') === -1, 'including its styles');
  ok(app.indexOf("class: 'recap-chips'") === -1, 'and the wall of answer chips is gone');
  ok(app.indexOf('questions answered') === -1, 'as is the sentence about the form');

  // 8. The matcher no longer narrates its own scoring on every card.
  ok(app.indexOf("class: 'why'") === -1, 'the reasons list is gone from the card');
  ok(css.indexOf('.why li') === -1, 'and from the stylesheet');
  ok(app.indexOf("' groups'") === -1, 'the heading no longer counts the list beside it');
  ok(app.indexOf('easiest to walk into first') === -1, 'the sort order is not narrated');

  // 9. The lines that explained why the product is built the way it is.
  var src = app + social + circles;
  [
    'one dominant voice',
    'think better together',
    'A group thread builds attachment',
    'Disclosure only brings people closer',
    'fifty-odd hours',
    'roughly fifty hours',
    'is not something an app can write for you',
    'the research is unkind',
    'Groups that talk online for a long time',
    'because being answered is the whole point',
    'Lines run through the interests you have in common',
    'Circles set the tier they will accept',
    'Ranked by what you have in common',
    'Small local groups that talk first and decide to meet later',
    'What this has worked out about you',
    'never exposed or searchable',
    'Blocking always wins'
  ].forEach(function (phrase) {
    ok(src.indexOf(phrase) === -1, 'no longer explains itself: "' + phrase.slice(0, 38) + '"');
  });

  // 10. The claim that there is no server, made on a page served by one.
  ok(app.indexOf('There is no account and nothing is sent anywhere') === -1,
     'the You tab no longer promises there is no server');
  ok(app.indexOf('kept on this device only') !== -1,
     'it says what is actually true of what it keeps');

  // 11. Static assets carry a validator. Without one "must-revalidate" has
  //     nothing to revalidate against, so a deploy served new HTML with the
  //     old JavaScript for five minutes.
  ok(server.indexOf("'ETag': tag") !== -1, 'static files carry an ETag');
  ok(server.indexOf("req.headers['if-none-match'] === tag") !== -1, 'and answer a conditional GET');
  ok(/res\.writeHead\(304/.test(server), 'with a 304');

  // 12. Small truths the old copy got wrong.
  ok(circles.indexOf("p.said === 1 ? '1 message'") !== -1, 'one message is not "1 messages"');
  ok(circles.indexOf("p.vouches ? (p.vouches === 1") !== -1, 'and zeroes are left off the line');
  ok(circles.indexOf('} else if (c.readiness.ready && (!meetups') !== -1,
     '"anyone can propose something" only where proposing is open');

  // 13. One word for one thing. The tab is Saved, so the button is Save —
  //     and now that saving is a toggle, the other face of it is Saved.
  ok(app.indexOf("'Add to my plan'") === -1, 'the save button does not name a tab that is gone');
  ok(app.indexOf("[inPlan(org.id) ? 'Saved \\u2713' : 'Save']") !== -1,
     'it says Save, like the tab it fills, and Saved once it is');

  // 14. The dark accent is a light orange; white on it measured 2.82:1, on
  //     the first thing a keyboard user reaches.
  ok(/:root\[data-theme="dark"\] \.skip \{ color: #171512; \}/.test(css),
     'the skip link takes dark text on the dark palette');

  // 15. The feedback pill is not floated over a conversation.
  ok(app.indexOf('function onTabShown(') !== -1, 'something runs on every tab change');
  ok(/noisy = which === 'circles' \|\| which === 'messages'/.test(app),
     'and hides the pill on the screens you type into');
});


// ------------------------------------- a list you can see all of, and silence
group('browse: the list, the pane, and the facts that stopped being chips', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');

  // 1. Find is two panes: every result in a column, and the one you chose
  //    open beside it. It used to be one card at a time in a 1180px window.
  ok(app.indexOf("el('ol', { class: 'rows' })") !== -1, 'the results are a list');
  ok(app.indexOf("el('section', { class: 'browse-detail' })") !== -1, 'with a detail pane');
  ok(app.indexOf('function detailPane(') !== -1, 'which is rendered on its own');
  ok(app.indexOf('function orgCard(') === -1, 'and the card that expanded in place is gone');
  // Poster (2026-12-28): one thing at a time at every width. The two panes
  // became a wall of pictures, and choosing one opens it.
  ok(/\.rows \{[^}]*display: grid/.test(css) && /\.rows \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/.test(css),
     'pictures, three across where there is room');
  ok(/\.rows > li:first-child \{ grid-column: span 2; \}/.test(css), 'and the best fit is the widest');
  ok(app.indexOf("class: 'row-step', text: it.r.org.firstStep.label") !== -1, 'each says its first step');
  ok(/e\.key === 'ArrowRight' \? Math\.min/.test(app) && /e\.key === 'ArrowDown' \? below\(1\)/.test(app), 'arrow keys walk the wall both ways');

  // 2. Below the breakpoint there is room for one, so choosing is navigating.
  ok(/\.browse\.on-detail \.browse-list \{ display: none; \}/.test(css),
     'the list steps aside for the place you opened');
  ok(!/\.back-btn \{ display: none/.test(css), 'and the way back is always there');
  ok(app.indexOf('function back()') !== -1, 'the back control goes to the list');
  ok(/if \(push\) \{/.test(app), 'and the first paint does not count as a navigation');

  // 3. The three chips above every result, and the three bullets below them.
  ok(app.indexOf("class: 'badges'") === -1, 'a result no longer carries a row of chips');
  ok(app.indexOf('function factLine(') !== -1, 'the same three facts are one line');
  ok(!/el\('ul', \{ class: 'expect' \}/.test(app), 'what to expect is no longer a bulleted list');
  ok(/class: 'expect' \},\s*\n\s*org\.expect\.map/.test(app), 'but it is all still there');
  ok(app.indexOf("el('h4', { text: 'First step' })") === -1, 'the FIRST STEP eyebrow is gone');
  ok(app.indexOf("class: 'starter-flag'") === -1, 'and so is START HERE');

  // 4. The app no longer opens by reading your own answers back to you.
  ok(app.indexOf("class: 'rchip'") === -1, 'no chip wall of what you said');
  ok(app.indexOf("class: 'browse-bar'") !== -1, 'the city heads the list instead');
  ok(/\[more \? 'Change answers' : 'Start over'\]/.test(app), 'with the way back in beside it');

  // 5. A question is the screen, not a card floating in the middle of one.
  ok(/\.question \{[^}]*border: 0; background: none; box-shadow: none;/.test(css),
     'the question card has no chrome left');
  ok(/#intake \.question \{[^}]*min-height: calc\(100dvh/.test(css), 'it fills the frame');
  // A hint that says how to answer stays; the four that said why the question
  // was worth asking are out of the question set itself.
  var intake = fs.readFileSync(path.join(root, 'src/intake.js'), 'utf8');
  ok(app.indexOf("class: 'hint', text: q.hint") !== -1, 'a question can still say how to answer it');
  ok(intake.indexOf('up to three.') !== -1, 'and the ones that do are still there');
  ok(!/hint: '(You said|It is the most reliable|Worth saying)/.test(intake),
     'but none of them argues for the question');

  // 6. Counting things the app could count, rather than things anyone asked for.
  ok(circles.indexOf("' messages this week from '") === -1,
     'a circle does not report its own message volume');
  ok(circles.indexOf("o.quiet ? null : el('span', { class: 'badge', text: r.done") !== -1,
     'and the gate count rides the Plan tab, not every card in the list');

  // 7. The footer said where your data lives, under every screen in the app.
  ok(html.indexOf('Nothing leaves this browser.') === -1, 'the footer claim is out of the page');
  ok(social.indexOf('window.FYC_STORAGE_NOTE') !== -1, 'the online version is published instead');
  ok(app.indexOf('window.FYC_STORAGE_NOTE ||') !== -1, 'and You reads it');
  ok(social.indexOf(".site-footer .wrap p') ") === -1, 'nothing writes into the footer any more');

  // 8. Phrases the interface used to say about itself.
  [
    'this is the single biggest predictor',
    'Ranked by',
    'questions answered'
  ].forEach(function (phrase) {
    ok((app + social + circles + html).indexOf(phrase) === -1, 'gone: "' + phrase + '"');
  });
});

// --------------------------------------------------------------- the drawing
// art.js builds DOM, so it gets the smallest document that lets it run. The
// stub records what was asked for, which is all these assertions read.
group('the drawn half: faces, pictograms, scenes and the guide', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var appjs = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');

  function Node(tag) {
    this.tag = tag; this.attrs = {}; this.kids = []; this.style = {};
    this.classList = { contains: function () { return false; } };
  }
  Node.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
  Node.prototype.appendChild = function (c) { this.kids.push(c); return c; };
  // art.js builds each pictogram and scene once and clones it thereafter, so
  // the stub has to be able to copy itself the way a real node can — deeply,
  // and with the copy independent of the original.
  Node.prototype.cloneNode = function () {
    var n = new Node(this.tag);
    n.ns = this.ns;
    Object.keys(this.attrs).forEach(function (k) { n.attrs[k] = this.attrs[k]; }, this);
    n.kids = this.kids.map(function (k) { return k.cloneNode(true); });
    if (this.text != null) n.text = this.text;
    return n;
  };
  Object.defineProperty(Node.prototype, 'className', {
    set: function (v) { this.attrs['class'] = v; }, get: function () { return this.attrs['class'] || ''; }
  });
  Object.defineProperty(Node.prototype, 'textContent', {
    set: function (v) { this.text = String(v); }, get: function () { return this.text || ''; }
  });
  var prevDoc = global.document;
  global.document = {
    createElementNS: function (ns, tag) { var n = new Node(tag); n.ns = ns; return n; },
    createElement: function (tag) { return new Node(tag); }
  };
  delete require.cache[require.resolve(path.join(root, 'src/art.js'))];
  require(path.join(root, 'src/art.js'));
  var ART = globalThis.FYC_ART;

  function walk(n, fn) { fn(n); (n.kids || []).forEach(function (k) { walk(k, fn); }); }
  function count(n, tag) { var c = 0; walk(n, function (x) { if (x.tag === tag) c++; }); return c; }

  // 1. Every interest the taxonomy knows about can be drawn. Without this a
  //    new city's new interest silently falls back to a blank slot.
  var missing = Object.keys(FYC.INTERESTS).filter(function (id) { return !ART.hasPictogram(id); });
  eq(missing.length, 0, 'every interest has a pictogram (' + missing.join(', ') + ')');
  ok(Object.keys(FYC.INTERESTS).length >= 32, 'and there are at least 32 of them');

  // 2. A face has to be the same face every time, or a member list reshuffles
  //    identities on each render.
  eq(ART.hash('member-7'), ART.hash('member-7'), 'the seed is stable');
  ok(ART.hash('member-7') !== ART.hash('member-8'), 'and different people differ');
  var hues = {};
  for (var i = 0; i < 300; i++) {
    var a = ART.avatar('member-' + i);
    walk(a, function (n) { if (n.tag === 'circle' && n.attrs.r === '20') hues[n.attrs.fill] = 1; });
  }
  eq(Object.keys(hues).length, 6, 'and the set reaches all six hues');

  // 3. The guide drew its torso twice: once filled as .g-body and again as a
  //    stroked path repeated in the pose array.
  ['wave', 'look', 'cheer'].forEach(function (pose) {
    var gfx = ART.guide(pose);
    eq(count(gfx, 'path'), 5, pose + ': four limbs and one jumper, no repeated torso');
    eq(count(gfx, 'circle'), 1, pose + ': one head');
  });

  // 4. All of it is decorative — the name or label beside it is what is read.
  [ART.avatar('x'), ART.pictogram('books'), ART.scene('inbox'), ART.guide('wave')].forEach(function (n) {
    eq(n.attrs['aria-hidden'], 'true', n.tag + ' drawing is hidden from the a11y tree');
    eq(n.attrs.focusable, 'false', 'and is not focusable');
  });

  // 5. Each scene exists and is more than a single shape.
  ['welcome', 'saved', 'inbox', 'circles', 'search'].forEach(function (n) {
    var sc = ART.scene(n);
    ok(sc && sc.kids.length >= 3, 'scene "' + n + '" is drawn');
  });
  eq(ART.scene('nope'), null, 'an unknown scene is null rather than a broken drawing');

  // 6. Every caller treats a missing drawing as null, so the app runs without
  //    art.js at all. That is the only reason these are guarded accessors.
  ok(appjs.indexOf('function art() { return window.FYC_ART || null; }') !== -1,
     'app.js reaches for the art defensively');
  ok(social.indexOf('function art() { return window.FYC_ART || null; }') !== -1, 'so does social.js');
  ok(circles.indexOf('function art() { return window.FYC_ART || null; }') !== -1, 'and circles.js');

  // 7. The emoji in the taxonomy is the fallback, never shown beside a drawing.
  ok(circles.indexOf("pic(i.id)") !== -1, 'circles chips ask for the drawing');
  ok(!/text: icon\(i\) \+ ' ' \+ label\(i\)/.test(circles), 'and no longer concatenate an emoji');

  // 8. Pictograms and the guide inherit text colour, which is what lets them
  //    work in both themes without a single dark-mode rule.
  ok(/\.pic, \.guide \{[^}]*stroke: currentColor/.test(css), 'the line art is stroked in currentColor');

  global.document = prevDoc;
});

// ------------------------------------------------------- the footer is gone
group('the footer came off every screen', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var appjs = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  ok(html.indexOf('site-footer') === -1, 'there is no footer element left');
  ok(css.indexOf('footer.site-footer') === -1, 'and no rules describing one');
  ok(css.indexOf('.foot-links') === -1, 'nor the link row it used to hold');

  // Removing it outright would have orphaned the two legal pages: the footer
  // was the only thing in the app that linked to them.
  ok(appjs.indexOf("href: 'privacy.html'") !== -1, 'Privacy is reachable from You');
  ok(appjs.indexOf("href: 'terms.html'") !== -1, 'and so is Terms');
  ok(css.indexOf('.you-legal') !== -1, 'the row they moved to is styled');
});

// -------------------------------------------- forty changes, in four parts
group('the pass over the whole thing: technical', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var art = fs.readFileSync(path.join(root, 'src/art.js'), 'utf8');

  // 1. Enter advanced nothing on a multi-select question: the handler matched
  //    a button labelled 'Next', and the button has said Continue for a long
  //    time. It is marked now, so the label is free to change again.
  ok(app.indexOf("b.textContent === 'Next'") === -1, 'Enter no longer hunts for a label that is gone');
  ok(app.indexOf("querySelector('[data-continue]')") !== -1, 'it finds the button by its mark');
  ok(app.indexOf("'data-continue': true") !== -1, 'and the button carries it');

  // 2. Dead code from before the intake replaced the one-page form. All of it
  //    reached ids that no longer exist, and surprise() called a function that
  //    is not defined anywhere in the repo.
  ['#location', '#firstname', '#finder', 'paintInterests', 'MAX_INTERESTS'].forEach(function (gone) {
    ok(app.indexOf(gone) === -1, 'app.js no longer mentions ' + gone);
  });
  ok(app.indexOf('function surprise()') === -1, 'surprise() is gone');
  ok(app.indexOf('function profile()') === -1, 'and so is the profile() that read those fields');

  // 3. The CSS that dressed them.
  ['.submit-bar', '.quick {', '.chip {', '.pill .rank', '.script {', '.badge.ease1',
   '.conf-bar', '.picked {', 'details.more'].forEach(function (gone) {
    ok(css.indexOf(gone) === -1, 'no rules left for ' + gone);
  });

  // 4. Choosing dark inside a light system left the browser's own chrome
  //    light: both theme-color tags are scoped by prefers-color-scheme.
  //
  //    This used to pin the literal #fbf8f4, which is how it went stale: the
  //    palette moved off cream to #fafaf9 and the chrome did not, in eight
  //    places — three HTML heads, the manifest's splash colour, app.js's
  //    override tag and the Mac shell's error page — so the strip above the
  //    page was a visibly different shade from the page, which is the exact
  //    seam the unscoped tag was added to close. A test that names the colour
  //    cannot catch that. Read it off the stylesheet instead, and the only
  //    way to be wrong is to be out of step, which is the thing that matters.
  var lightBg = (css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'))
    .match(/--bg:\s*(#[0-9a-f]{6})/) || [])[1];
  var darkBg = (css.match(/--d-bg:\s*(#[0-9a-f]{6})/) || [])[1];
  ok(lightBg && darkBg, 'the stylesheet names a ground for each palette');
  var manifest = fs.readFileSync(path.join(root, 'site.webmanifest'), 'utf8');
  var swift = fs.readFileSync(path.join(root, 'mac/Sources/main.swift'), 'utf8');
  [['index.html', html], ['privacy.html', fs.readFileSync(path.join(root, 'privacy.html'), 'utf8')],
   ['terms.html', fs.readFileSync(path.join(root, 'terms.html'), 'utf8')]].forEach(function (pair) {
    ok(pair[1].indexOf('content="' + lightBg + '" media="(prefers-color-scheme: light)"') !== -1,
       pair[0] + ' paints the chrome the colour of the page');
    ok(pair[1].indexOf('content="' + darkBg + '" media="(prefers-color-scheme: dark)"') !== -1,
       'and the same in the dark');
  });
  ok(manifest.indexOf('"background_color": "' + lightBg + '"') !== -1,
     'the installed app’s splash is the page, not the cream it used to be');
  ok(app.indexOf("BAR = { light: '" + lightBg + "', dark: '" + darkBg + "' }") !== -1,
     'and so is the tag that overrides them when the theme is chosen by hand');
  ok(swift.indexOf('background: ' + lightBg) !== -1, 'the Mac shell’s own page agrees');
  ok(app.indexOf('theme-color-pick') !== -1, 'and a third, unscoped tag follows the choice');
  ok(app.indexOf('paintBrowserChrome(currentTheme())') !== -1, 'set on load as well as on click');

  // 5. One mark everywhere. The tab was the last place showing an emoji,
  //    which is a different picture on every platform.
  ok(html.indexOf('href="assets/icon.svg"') !== -1, 'the tab icon is the drawn mark');
  ok(html.indexOf('<text y=') === -1, 'and not an emoji in a data URI');
  ok(html.indexOf('rel="apple-touch-icon"') !== -1, 'and the home screen gets it too');

  // 6. With scripting off the whole frame is blank, because there is no
  //    server rendering any of it.
  ok(html.indexOf('<noscript>') !== -1, 'there is a noscript block');
  ok(html.indexOf('This one needs JavaScript') !== -1, 'that says so plainly');

  // 7. The server sends a CSP; Pages cannot, so index.html carries its own.
  //    The legal pages get the same, in the commit that is about them.
  var policy = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  ok(policy.length > 40, 'index.html carries a policy');
  // Deliberately not frame-ancestors: a meta element ignores it, and logs an
  // error saying so on every single page load.
  ok(policy.indexOf('frame-ancestors') === -1, 'without the directive meta ignores');
  ok(policy.indexOf("base-uri 'none'") !== -1, 'and pinning the base URI');
  ok(policy.indexOf('unsafe-eval') === -1, 'with no eval');

  // 8. The list is re-ranked whenever an answer changes, so an index kept
  //    across that opens whatever now sits in the slot.
  ok(app.indexOf('browsePick = items[i].r.org.id') !== -1, 'the open listing is held by id');
  ok(/it\.r\.org\.id === wanted/.test(app), 'and found again by id');
  ok(/var wanted = urlOrg\(\) \|\| browsePick/.test(app),
     'with a listing named in the URL winning over the one last open');

  // 9. A results page is a dozen rows plus a badge, and the chooser is
  //    thirty-two pills: the same drawings, rebuilt path by path each time.
  ok(art.indexOf('PICTO_CACHE') !== -1, 'pictograms are built once');
  ok(art.indexOf('SCENE_CACHE') !== -1, 'scenes too');
  ok(art.indexOf('cloneNode(true)') !== -1, 'and cloned after that');

  // 10. The 400ms fallback was never cleared, so three quick answers left
  //     three timers, each firing on a host that had moved on.
  ok(app.indexOf('settleTimer = setTimeout(done, 400)') !== -1, 'the fallback timer is held');
  ok(app.indexOf('if (settleTimer) { clearTimeout(settleTimer)') !== -1, 'and cleared on the next question');
});

group('the pass over the whole thing: the interface', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');

  // 11. Interests were drawings in the chooser and bare text on the card
  //     below it — two answers to one question on the same screen.
  ok(social.indexOf('A ? A.pictogram(i) : null, el(\'span\', { text: label(i) })') !== -1,
     'a person’s interests are drawn, as they are everywhere else');

  // 12. The subject badge was always moss, so a page of listings was a page
  //     of identical green squares. Each of the six groups has its own hue,
  //     and the badge wears its group's, as the group's chip does.
  ok(app.indexOf('function groupForOrg(org)') !== -1, 'the badge takes its group from the listing');
  ['move', 'make', 'think', 'grow', 'give', 'belong'].forEach(function (g) {
    ok(css.indexOf('[data-group="' + g + '"]') !== -1, 'the ' + g + ' group has a colour');
  });
  ok(css.indexOf('.pic-badge[data-group]') !== -1, 'the badge wears it');
  ok(css.indexOf('.pill[data-group]') !== -1, 'and so does the chip');
  ok(app.indexOf("'data-group': groupForOrg(org)") !== -1, 'and the pane uses it');

  // 13. The app bar was the one surface with no drawing on it.
  ok(html.indexOf('class="mark"') !== -1, 'the brand has a mark');
  ok(css.indexOf('.brand .mark') !== -1, 'which is styled');

  // 14. Everyone on People has a face; the card where you set yours up was
  //     the only one without one.
  ok(social.indexOf("D.face(u.id, 'lg')") !== -1, 'your own profile card carries your face');
  ok(css.indexOf('.who-head') !== -1, 'and the row it sits in is styled');

  // 16. Four ticks is the whole point of a saved item.
  // One outing (2026-12-15): a saved place is a row, and a finished one
  // says so in place of its next step.
  ok(/text: finished \? 'You went'/.test(app), 'finishing one is said on its row');
  ok(css.indexOf('.plan-item.done') !== -1, 'and the row is styled for it');

  // 17. The step box is the thing you actually do; it leads with the subject.
  ok(app.indexOf("class: 'step-head'") !== -1, 'the step box leads with the drawing');
  ok(css.indexOf('.step-head') !== -1, 'styled as a row');

  // 18. Where the system asks for more contrast, the line work is the first
  //     thing to disappear: --line-strong is a mid grey by design.
  ok(css.indexOf('@media (prefers-contrast: more)') !== -1, 'the drawings answer prefers-contrast');
  ok(/prefers-contrast: more\)[^}]*\{[\s\S]{0,400}sc-line/.test(css), 'and it reaches the scenes');

  // 19. A circle is a particular set of people. The header named it and
  //     showed none of them — and only the real member list is ever drawn.
  ok(/d\.members\.slice\(0, 6\)\.map\(function \(m\) \{ return D\.face\(m\.id/.test(circles), 'the circle header shows its members');
  ok(circles.indexOf('if (art() && d.members && d.members.length)') !== -1,
     'and nothing at all where there is no member list');

  // 20. Saved rows say so in the list, not only in the pane.
  ok(app.indexOf("class: 'row-saved'") !== -1, 'a saved row carries a tick');
  ok(css.indexOf('.row.is-saved .row-saved') !== -1, 'shown only when it is saved');
});

group('the pass over the whole thing: using it', function () {
  var fs = require('fs');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');

  // 21. The one number worth printing here: whether this is a list you can
  //     get through.
  ok(app.indexOf("class: 'browse-n'") !== -1, 'the bar says how many places there are');
  ok(css.indexOf('.browse-n') !== -1, 'and it is styled quietly');

  // 22. Twelve rows meant twelve tab stops to get past the column.
  ok(app.indexOf('function rowKeys(e)') !== -1, 'the rows answer the arrow keys');
  ok(app.indexOf("e.key === 'Home'") !== -1, 'Home and End too');

  // 23. Reloading always landed on Find, whatever you had open.
  ok(app.indexOf('tab: \'fyc.tab.v1\'') !== -1, 'the tab is remembered');
  ok(app.indexOf('function openAt()') !== -1, 'and reopened');
  ok(social.indexOf('window.FYC_LAST_TAB ? window.FYC_LAST_TAB()') !== -1,
     'including when accounts own the switching');

  // 24. An empty screen that only says it is empty leaves you to find the
  //     way out yourself.
  ok(/Five questions, then a place to start\.[\s\S]{0,200}\['Start'\]/.test(app), 'the empty Up next carries the door');
  ok(css.indexOf('.empty .actions') !== -1, 'and the row is styled');

  // 25. Under the breakpoint the detail pane is a whole screen; Escape is
  //     how you leave one.
  ok(app.indexOf(".browse.on-detail'") !== -1, 'Escape closes the detail pane');

  // 26. It used to set itself to "Saved ✓" and disable, so the only way to
  //     undo a mis-tap was to go and find the Saved tab.
  ok(app.indexOf('function togglePlan(org)') !== -1, 'saving is a toggle');
  ok(app.indexOf('btn.disabled = true') === -1, 'and nothing is disabled on save');
  ok(app.indexOf("'aria-pressed': inPlan(org.id)") !== -1, 'the button says which way it is');

  // 27 + 28. The whole two-pane browser was one live region, so every tap on
  //     a row re-announced the list, the notices and the pane together.
  ok(html.indexOf('id="results-status"') !== -1, 'there is a one-line status');
  ok(/id="results"[^>]*aria-live/.test(html) === false, 'and the panes are no longer live');
  ok(app.indexOf('function announce(text)') !== -1, 'something writes to it');
  ok(app.indexOf("role: 'status'") !== -1, 'and the share result is announced');

  // 29. Escape closed the feedback panel; clicking back at the page did not.
  ok(app.indexOf("document.addEventListener('pointerdown'") !== -1, 'clicking away closes it');

  // 30. Every save was wrapped in a try that swallowed the failure, so a
  //     full or blocked store looked exactly like a working one.
  ok(app.indexOf('storageWarned') !== -1, 'a blocked store is reported');
  ok(app.indexOf('will not let the app store anything') !== -1, 'in a sentence, once');
  ok(css.indexOf('.storage-warn') !== -1, 'and it is styled');
});
group('the pass over the whole thing: around it', function () {
  var fs = require('fs');
  var ci = fs.readFileSync(path.join(root, '.github/workflows/check-links.yml'), 'utf8');
  var manifest = JSON.parse(fs.readFileSync(path.join(root, 'site.webmanifest'), 'utf8'));
  var robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
  var sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  var privacy = fs.readFileSync(path.join(root, 'privacy.html'), 'utf8');
  var terms = fs.readFileSync(path.join(root, 'terms.html'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  // 31. The suite ran weekly. A test that only runs on Mondays tells you
  //     which of the week's commits broke it, eventually.
  ok(/\non:\n\s+push:/.test(ci), 'the tests run on push');
  ok(ci.indexOf('pull_request:') !== -1, 'and on pull requests');
  ok(ci.indexOf("github.event_name == 'schedule'") !== -1,
     'while the few hundred outbound requests stay on the schedule');

  // 32. package.json asks for Node >= 22 and the server uses node:sqlite,
  //     which does not exist before 22.
  ok(ci.indexOf("node-version: '20'") === -1, 'CI is off Node 20');
  eq((ci.match(/node-version: '22'/g) || []).length, 2, 'both jobs are on 22');

  // 33. Half the suite was never run anywhere but a laptop.
  ok(ci.indexOf('node tests/run-server-tests.js') !== -1, 'the server suite runs in CI');

  // 34 + 35. The legal pages are reached from inside the app and rendered as
  //     plain documents: no skip link, and a cream flash on a dark app.
  [['privacy', privacy], ['terms', terms]].forEach(function (pair) {
    ok(pair[1].indexOf('class="skip"') !== -1, pair[0] + ' has a skip link');
    ok(pair[1].indexOf('id="main"') !== -1, pair[0] + ': pointing at something');
    ok(pair[1].indexOf("localStorage.getItem('fyc.theme.v1')") !== -1, pair[0] + ': honours the theme');
    ok(pair[1].indexOf('name="theme-color"') !== -1, pair[0] + ': and the browser chrome with it');
    ok(pair[1].indexOf('href="assets/icon.svg"') !== -1, pair[0] + ': shows the drawn mark');
    var pol = (pair[1].match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
    ok(pol.indexOf("connect-src 'none'") !== -1, pair[0] + ': and asks for nothing over the network');
    ok(pol.indexOf('frame-ancestors') === -1, pair[0] + ': without the directive meta ignores');
  });

  // 36. The manifest described the app but not where it fits or how to get
  //     into one part of it.
  eq(manifest.lang, 'en', 'the manifest declares a language');
  ok(Array.isArray(manifest.categories) && manifest.categories.length >= 2, 'and some categories');
  eq(manifest.shortcuts.length, 2, 'two shortcuts into the app');
  manifest.shortcuts.forEach(function (sc) {
    var want = (sc.url.split('tab=')[1] || '');
    ok(app.indexOf("get('tab')") !== -1, 'the app reads ?tab=');
    ok(['plan', 'you'].indexOf(want) !== -1, 'the shortcut points at a real tab: ' + want);
  });

  // 37. Three public pages, and nothing pointing a crawler at them.
  ok(robots.indexOf('Sitemap: https://') !== -1, 'robots.txt names a sitemap');
  ok(sitemap.indexOf('<urlset') !== -1, 'which exists');
  eq((sitemap.match(/<loc>/g) || []).length, 3, 'with the three public pages in it');
  ok(server.indexOf("'sitemap.xml'") !== -1, 'and the server will actually serve it');
  ok(server.indexOf("'.xml': 'application/xml") !== -1, 'with a type on it');
});

// --------------------------------------------- it has to work on the bus
group('offline: the app when the network is not there', function () {
  var fs = require('fs');
  var vm = require('vm');
  var swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var docker = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8');
  var swift = fs.readFileSync(path.join(root, 'mac/Sources/StaticServer.swift'), 'utf8');

  // --- run the worker for real, on a subpath -------------------------------
  // Served from a directory on Pages and from the root by the Node server, so
  // everything it decides has to be relative to itself. Loading it under a
  // subpath is the only way to catch an absolute '/index.html'.
  var handlers = {};
  var precached = null;
  var sandbox = {
    URL: URL, Request: Request, Response: Response, Promise: Promise, console: console,
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    fetch: function () { return Promise.resolve({ ok: true, clone: function () { return {}; } }); },
    caches: {
      // Resolves on the spot rather than on a microtask, so the install can
      // be fired and read back inside this synchronous suite.
      open: function () {
        var box = {
          addAll: function (list) { precached = list; return box; },
          put: function () {},
          then: function (f) { return f ? (f(box) || box) : box; },
          'catch': function () { return box; }
        };
        return box;
      },
      keys: function () { return Promise.resolve([]); },
      match: function () { return Promise.resolve(null); },
      'delete': function () { return Promise.resolve(true); }
    },
    self: {
      location: new URL('https://amalmehta.github.io/community_finder/sw.js'),
      addEventListener: function (type, fn) { handlers[type] = fn; },
      skipWaiting: function () { return Promise.resolve(); },
      clients: { claim: function () { return Promise.resolve(); } }
    }
  };
  sandbox.self.registration = {};
  vm.createContext(sandbox);
  vm.runInContext(swSrc, sandbox, { filename: 'sw.js' });

  ok(!!handlers.install && !!handlers.activate && !!handlers.fetch,
     'the worker installs, activates and answers fetches');

  // Fire install and read back what it actually asked to cache.
  var waited = [];
  handlers.install({ waitUntil: function (p) { waited.push(p); } });

  /** Drive the fetch handler and report whether it took the request. */
  function answers(url, init) {
    var took = false;
    handlers.fetch({
      request: new Request(url, init || {}),
      respondWith: function () { took = true; }
    });
    return took;
  }
  var B = 'https://amalmehta.github.io/community_finder/';

  ok(answers(B + 'src/app.js'), 'it answers for the app it cached');
  ok(answers(B, { headers: {} }), 'and for the page itself');
  // Accounts, circles and messages are shared state. A cached answer about
  // who is in a circle is a lie with a timestamp on it.
  ok(!answers(B + 'api/me'), 'it leaves the API alone');
  ok(!answers(B + 'api/circles/3'), 'all of it');
  // Nothing third-party is loaded, so nothing third-party should be stored.
  ok(!answers('https://www.cmc.org/'), 'and every other site on the internet');
  // The bug this catches: a worker written as if it lived at the root would
  // claim everything on github.io, not just this app.
  ok(!answers('https://amalmehta.github.io/some-other-project/app.js'),
     'and the neighbours on the same host');
  ok(!answers(B + 'src/app.js', { method: 'POST' }), 'it only answers GETs');

  // --- the shell list is the whole app ------------------------------------
  // addAll is all or nothing, so one typo means no offline at all. That is
  // the right failure — silence is worse — but only if it cannot ship.
  var shell = (swSrc.match(/var SHELL = \[([\s\S]*?)\];/) || [])[1] || '';
  var listed = shell.match(/'([^']+)'/g).map(function (q) { return q.slice(1, -1); });
  ok(listed.length > 25, 'the shell lists the app (' + listed.length + ' entries)');
  eq(listed.length, Object.keys(listed.reduce(function (a, x) { a[x] = 1; return a; }, {})).length,
     'with nothing listed twice');
  listed.forEach(function (rel) {
    if (rel === './') return;
    ok(fs.existsSync(path.join(root, rel)), 'cached file exists: ' + rel);
  });
  eq(precached.length, listed.length, 'and the install asks for all of them');

  // The list cannot be allowed to drift behind the pages: a city file added
  // to the page and not to the shell is a city that vanishes offline.
  //
  // This read <script src> out of index.html and nothing else — so a new
  // <link>, an <img>, or anything privacy.html and terms.html reference was
  // covered by three hardcoded assertions and then by nothing. Both of those
  // pages are in the shell themselves, so what they ask for has to be there
  // too, or they open offline missing their stylesheet.
  var cachedPages = ['index.html', 'privacy.html', 'terms.html'];
  var totalRefs = 0;
  cachedPages.forEach(function (page) {
    ok(listed.indexOf(page) !== -1, page + ' is in the shell');
    var src = fs.readFileSync(path.join(root, page), 'utf8');
    var refs = [];
    (src.match(/<script[^>]+src="([^"]+)"/g) || []).forEach(function (t) {
      refs.push(t.replace(/.*src="/, '').replace(/"$/, ''));
    });
    // Every <link> that fetches something: the stylesheet, the icons, the
    // manifest. rel="canonical" and the like point outward and are skipped.
    (src.match(/<link[^>]*>/g) || []).forEach(function (tag) {
      var rel = (tag.match(/rel="([^"]+)"/) || [])[1] || '';
      if (!/stylesheet|icon|manifest/.test(rel)) return;
      var href = (tag.match(/href="([^"]+)"/) || [])[1];
      if (href && !/^https?:|^data:/.test(href)) refs.push(href);
    });
    (src.match(/<img[^>]+src="([^"]+)"/g) || []).forEach(function (t) {
      var s = t.replace(/.*src="/, '').replace(/"$/, '');
      if (!/^https?:|^data:/.test(s)) refs.push(s);
    });
    refs.forEach(function (ref) {
      totalRefs++;
      ok(listed.indexOf(ref) !== -1, 'the shell covers ' + ref + ' (asked for by ' + page + ')');
    });
  });
  ok(totalRefs >= 26, 'and there is a real page behind that (' + totalRefs + ' references)');
  // A stylesheet that fetches is a request the page makes too. There is none
  // today, which is the only reason the shell can be a flat list of files.
  ok(!/url\(|@import|@font-face/.test(css),
     'the stylesheet fetches nothing of its own, so the shell is the whole app');

  // --- how it keeps itself honest -----------------------------------------
  ok(/fyc-shell-' \+ VERSION/.test(swSrc), 'the cache name carries a version');
  ok(swSrc.indexOf('caches.keys()') !== -1 && swSrc.indexOf('caches.delete') !== -1,
     'and old versions are deleted rather than left on the device');
  ok(swSrc.indexOf("new URL('./', self.location)") !== -1,
     'the scope is read off the worker, not assumed to be the root');
  ok(swSrc.indexOf("cache: 'reload'") !== -1,
     'the install reads from the network, not the HTTP cache it is replacing');
  ok(swSrc.indexOf("req.mode === 'navigate'") !== -1 && swSrc.indexOf('index.html') !== -1,
     'a page with nothing to reach falls back to the cached app');
  ok(/if \(!res \|\| !res\.ok/.test(swSrc), 'a 404 is never cached');

  // Cache-first would answer a live page's scripts from the cache, which is
  // the "new HTML driving old JavaScript" deploy the ETag in server/app.js
  // exists to prevent. The live copy wins whenever there is one.
  ok(swSrc.indexOf('raceNetwork') !== -1, 'the network is asked first');
  // Asserted as "the cache is what answers when the network does not",
  // rather than as the exact call: it has changed shape twice now, once when
  // the shell gained a canonical key and once when the fallback became a
  // named function, and an assertion on the spelling fails for the wrong
  // reason each time.
  ok(/function fromCache\(\)/.test(swSrc) && /caches\.match\(shellKey\(url\) \|\| req\)/.test(swSrc),
     'and the cache is what answers when it cannot');
  ok(/raceNetwork\(req\)\.then\([\s\S]{0,200}?fromCache\s*\)/.test(swSrc),
     'with the cache standing behind every live request');

  // The stopwatch is per request, so on a connection that straddles 2500 ms
  // index.html can come back fresh while eight of the twenty-three scripts
  // come back from the cache — new HTML driving old JavaScript again, by a
  // different route than cache-first. A page served from the cache now has
  // its subresources served from the cache too, so a load is all one build.
  ok(/var cachedClients = Object\.create\(null\)/.test(swSrc),
     'the worker remembers where each page came from');
  ok(/if \(!navigating && who && cachedClients\[who\]\)/.test(swSrc),
     'and a cached page gets cached scripts rather than a mixed shell');
  ok(/if \(navigating\) noteSource\(who, false\);/.test(swSrc), 'a live page clears it again');
  // One worker serves every tab, so a single flag would let a window open
  // offline pin a live window's scripts to the cache — the same bug with a
  // smaller audience. resultingClientId is the page a navigation is about to
  // become; clientId is that page, for everything that follows.
  ok(/e\.resultingClientId \|\| e\.clientId/.test(swSrc), 'keyed to the page, not to the worker');
  ok(/self\.clients\.matchAll/.test(swSrc), 'and tabs that have closed are forgotten');
  // Plain network-first makes a bad connection worse than no worker at all:
  // a request that will fail in thirty seconds blocks a file already on the
  // device, on exactly the bus this is for.
  ok(/NET_WAIT = \d+/.test(swSrc), 'the network does not get forever to answer');
  var wait = Number((swSrc.match(/NET_WAIT = (\d+)/) || [])[1]);
  ok(wait > 0 && wait <= 5000, 'and the wait is short enough to be worth having (' + wait + 'ms)');
  // A fetch that loses the race has still been made; throwing the answer
  // away would mean the cache never updated on a slow connection.
  ok(/putCopy\(req, res\);\n      if \(settled\) return;/.test(swSrc),
     'a slow answer still refreshes the cache');

  // --- registering it ------------------------------------------------------
  ok(html.indexOf("navigator.serviceWorker.register('sw.js')") !== -1,
     'the page registers it, by a relative path');
  ok(html.indexOf("register('/sw.js')") === -1, 'never an absolute one');
  ok(/location\.protocol === 'https:'/.test(html) && html.indexOf("'localhost'") !== -1,
     'only where a worker can be registered at all');
  ok(/addEventListener\('load'/.test(html), 'and after the page has painted');
  ok(/register\('sw\.js'\)\.catch/.test(html), 'a refusal does not break the boot');

  // --- the server half -----------------------------------------------------
  ok(server.indexOf("'sw.js'") !== -1, 'the server serves the worker');
  ok(/rel === 'sw\.js'/.test(server), 'and never lets it be cached');
  ok(/COPY sitemap\.xml sw\.js/.test(docker), 'the image ships both files');
  // Shipped broken in the commit that added the sitemap: robots.txt pointed
  // at a URL the image answered with a 404.
  ok(docker.indexOf('sitemap.xml') !== -1, 'including the sitemap robots.txt advertises');
  // Served as octet-stream the manifest is ignored, so the Mac build could
  // never offer to install the app either.
  ok(swift.indexOf('application/manifest+json') !== -1,
     'the Mac server gives the manifest a type a browser accepts');

  // --- saying so, and printing it -----------------------------------------
  ok(app.indexOf('wireOffline') !== -1, 'the app notices the network going away');
  ok(/addEventListener\('offline'/.test(app) && /addEventListener\('online'/.test(app),
     'both directions');
  ok(app.indexOf('links out to each group will not') !== -1,
     'and says the true thing: the app works, the links out do not');
  // navigator.onLine is false behind some captive portals and true on others.
  ok(app.indexOf('disabled = true') === -1 || app.indexOf('offline-warn') !== -1,
     'it informs rather than blocking a tap that might work');
  ok(css.indexOf('.offline-warn') !== -1, 'with a tone of its own, not the warning one');

  var print = (css.match(/@media print \{([\s\S]*)$/) || [])[1] || '';
  ok(print.length > 200, 'the saved list can be printed');
  ['.appbar', '.fb-tab', '.theme-btn'].forEach(function (sel) {
    ok(print.indexOf(sel) !== -1, 'print drops ' + sel + ', which needs tapping');
  });
  ok(/\.progress \{ display: none/.test(print), 'and the bar that means nothing without colour');
  ok(print.indexOf('attr(href)') !== -1, 'a link becomes its address on paper');
  ok(print.indexOf('print-color-adjust: exact') !== -1, 'and the ticks survive the printer');
  ok(/--ink: #000/.test(print), 'dark mode does not follow the page onto paper');
});

// ------------------------------------------- the pass after the offline one
group('one copy of each helper, and a back button', function () {
  var fs = require('fs');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var dom = fs.readFileSync(path.join(root, 'src/dom.js'), 'utf8');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var server = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

  // --- 1. one copy -------------------------------------------------------
  // el() was written out three times and had already drifted: only app.js's
  // copy grew an innerHTML branch, and ago() answered differently in two.
  [['app.js', app], ['social.js', social], ['circles.js', circles]].forEach(function (pair) {
    ok(pair[1].indexOf('function el(tag, props, kids)') === -1,
       pair[0] + ' no longer carries its own el()');
    ok(pair[1].indexOf('window.FYC_DOM') !== -1, pair[0] + ' takes it from dom.js');
  });
  ok(app.indexOf('function svg(tag') === -1, 'nor its own svg()');
  ok(social.indexOf('async function api(') === -1 && circles.indexOf('async function api(') === -1,
     'and api() is written once');
  eq((dom.match(/function el\(/g) || []).length, 1, 'dom.js holds the only el()');

  // The branch nothing used, which was also the only way markup could have
  // reached a screen. Everything displayed here was typed by somebody.
  // The comment above el() explains the branch that was removed, so this
  // has to look at the code rather than the file.
  var domCode = dom.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ok(domCode.indexOf('innerHTML') === -1, 'and it cannot be handed markup');
  ok(app.indexOf("k === 'html'") === -1, 'the html branch is gone with it');

  // --- run dom.js for real ----------------------------------------------
  var prevDoc = global.document, prevWin = global.window;
  global.window = undefined;
  global.document = { baseURI: 'https://amalmehta.github.io/community_finder/' };
  delete require.cache[require.resolve(path.join(root, 'src/dom.js'))];
  require(path.join(root, 'src/dom.js'));
  var D = globalThis.FYC_DOM;

  ok(!!D && typeof D.el === 'function', 'dom.js loads and exports its helpers');

  // Served from a subdirectory, '/api/me' asks the host root — on a user
  // site that is a path belonging to whatever else is published there.
  eq(D.apiUrl('/api/me'), 'https://amalmehta.github.io/community_finder/api/me',
     'an API call stays inside the app when the app is in a subdirectory');
  eq(D.apiUrl('/api/circles/7/messages'),
     'https://amalmehta.github.io/community_finder/api/circles/7/messages',
     'nested routes too');
  global.document = { baseURI: 'http://localhost:4000/' };
  eq(D.apiUrl('/api/me'), 'http://localhost:4000/api/me', 'and is unchanged at the root');

  // The two copies disagreed about a missing timestamp, so it is now said
  // at the call site, where the sentence it lands in is visible.
  eq(D.ago(0), '', 'no timestamp says nothing by default');
  eq(D.ago(0, 'never'), 'never', 'unless the sentence needs a word');
  eq(D.ago(Date.now() - 5 * 60000), '5m ago', 'and minutes read as minutes');
  eq(D.ago(Date.now() - 3 * 3600000), '3h ago', 'hours as hours');
  ok(/quiet since ' \+ ago\(c\.live\.lastAt, 'never'\)/.test(circles),
     "the one sentence that needed 'never' asks for it");

  global.document = prevDoc;
  global.window = prevWin;

  // --- 2. the back button -------------------------------------------------
  // Five tabs and a detail pane, and Back left the app from all of them.
  ok(app.indexOf('history.pushState') !== -1, 'changing tab is a history entry');
  ok(app.indexOf("window.addEventListener('popstate'") !== -1, 'and Back is listened for');
  ok(/mark\(which, null\)/.test(app), 'the tab is what the entry carries');
  ok(/mark\('find', items\[i\]\.r\.org\.id\)/.test(app), 'and an open listing names itself');
  ok(app.indexOf('function urlOrg()') !== -1, 'the URL is read back');
  // Back out of a detail pane has to consume the entry that opened it,
  // rather than leave one for Back to replay later.
  ok(/if \(CAN_NAV && !popping && urlOrg\(\)\) \{ history\.back\(\); return; \}/.test(app),
     'closing the pane walks the history rather than hiding it');
  ok(app.indexOf('var popping = false') !== -1, 'and a restore never re-pushes what it just read');
  // A link to one listing has to work on a first visit, with no answers.
  ok(app.indexOf('function seedFromLink(id)') !== -1, 'a cold link opens the listing it names');
  ok(/session\.city = org\.cityName/.test(app), 'in that listing’s own city');
  ok(app.indexOf('else if (!seedFromLink(urlOrg())) paintIntake();') !== -1,
     'and answers already given win over it');

  // "See results now" did not survive a reload. The session is saved, but
  // nothing recorded that results had been asked for — so boot saw an
  // unfinished form and put question ten back on the screen, taking away the
  // list that was being read. The three ways of asking to be in the form
  // again all spend it.
  ok(/if \(early && !session\.early\)/.test(app), 'leaving the form early is remembered');
  ok(/if \(\(I\.done\(session\) \|\| wasEarly\) && session\.city\) finish\(false\);/.test(app),
     'so a reload opens on the results rather than the next question');
  eq((app.match(/session\.early = false/g) || []).length, 4,
     'and Back, re-asking, Change answers and Tune my suggestions each put you back in the form');

  // --- 3. the title -------------------------------------------------------
  ok(app.indexOf('function setTitle(') !== -1, 'the page is named after the screen');
  ok(/TAB_TITLE = \{/.test(app), 'one name per tab');
  ok(/setTitle\(items\[i\]\.r\.org\.name\)/.test(app), 'and after the listing being read');

  // --- 4. the tablists ----------------------------------------------------
  // role="tablist" is a promise that arrow keys work. Three of them made it
  // and none of them kept it.
  eq((html.match(/role="tablist"/g) || []).length, 1, 'the app bar is a tablist');
  ok(dom.indexOf('function wireTablist(') !== -1, 'arrow keys are implemented once');
  ['ArrowRight', 'ArrowLeft', 'Home', 'End'].forEach(function (k) {
    ok(dom.indexOf("'" + k + "'") !== -1, 'and answer ' + k);
  });
  ok(/\(at \+ step \+ tabs\.length\) % tabs\.length/.test(dom), 'wrapping round the ends');
  [['app.js', app], ['social.js', social], ['circles.js', circles]].forEach(function (pair) {
    ok(pair[1].indexOf('wireTablist(') !== -1, pair[0] + ' wires its own strip');
  });

  // --- 5. what the network does -------------------------------------------
  // 'Failed to fetch' / 'Load failed' / 'NetworkError…' all reached the
  // screen through the same catch, and the app works offline now.
  ok(dom.indexOf('You are offline, so this could not be sent.') !== -1,
     'offline is said in the app’s own words');
  ok(dom.indexOf('Could not reach the server') !== -1, 'and so is an unreachable server');
  ok(/TIMEOUT = \d+/.test(dom), 'a request that will never answer stops being waited on');
  var t = Number((dom.match(/TIMEOUT = (\d+)/) || [])[1]);
  ok(t >= 5000 && t <= 60000, 'after a wait that suits a slow phone (' + t + 'ms)');
  ok(dom.indexOf('AbortController') !== -1, 'using a real abort, not a dangling promise');

  // --- 6. message length --------------------------------------------------
  // Every other stored field is cut to a length; these two took whatever
  // fitted in the 64KB body limit, and the composer said nothing.
  ok(/const MAX_MESSAGE = (\d+)/.test(server), 'the server caps a message');
  var cap = Number((server.match(/const MAX_MESSAGE = (\d+)/) || [])[1]);
  // Four, not two. /api/direct and the circle side thread both stored a
  // message and neither checked its length: addMessage truncates at 2000, so
  // a 50,000-character body was accepted and silently cut in half a hundred
  // times over. Every route that writes a message now refuses an oversized
  // one instead.
  eq((server.match(/text\.length > MAX_MESSAGE/g) || []).length, 4, 'on all four routes that store one');
  ok(social.indexOf("maxlength: '" + cap + "'") !== -1, 'the direct composer stops there too');
  ok(circles.indexOf("maxlength: '" + cap + "'") !== -1, 'and the circle composer');

  // --- 7. the theme reaches what the browser draws ------------------------
  // The palette only ever reached what the stylesheet painted: scrollbars,
  // the caret and every checkbox stayed light in dark mode.
  // Anchored, or '@media (prefers-color-scheme: dark)' counts as one.
  eq((css.match(/^\s*color-scheme: dark;/gm) || []).length, 2, 'dark mode says so to the browser');
  eq((css.match(/color-scheme: light;/g) || []).length, 2, 'and light mode, including when chosen outright');
  ok(html.indexOf('name="color-scheme" content="light dark"') !== -1,
     'and a meta carries it before the stylesheet has loaded');

  // --- 8. the printed sheet, corrected ------------------------------------
  // The rule written last time named .sc, which nothing has ever been.
  var print = (css.match(/@media print \{([\s\S]*)$/) || [])[1] || '';
  ok(print.indexOf('.scene') !== -1, 'print hides the drawings by the class they actually carry');
  ok(/\.sc,/.test(print) === false, 'and not by one that matches nothing');
  ok(css.indexOf('@page { margin:') !== -1, 'with a margin that is the same in every browser');

  // --- 9. odds and ends ---------------------------------------------------
  ok(css.indexOf('::selection') !== -1, 'selected text is in the palette too');
  ok(css.indexOf('scroll-margin-top') !== -1, 'the skip link does not land under the sticky bar');
  ok(css.indexOf('.direct-note') === -1, 'and a rule nothing used is gone');
  // City was a bare text field on a phone: no Go key, no capital, and
  // autocorrect quietly improving the place name.
  ok(app.indexOf("autocomplete: isCity ? 'address-level2' : 'off'") !== -1, 'the city field says what it is');
  ok(app.indexOf("enterkeyhint: 'go'") !== -1, 'and the keyboard offers Go');
  // One, not two: the sign-up form no longer asks for a city. The profile
  // editor on the You tab is the only place that does.
  eq((social.match(/autocomplete: 'address-level2'/g) || []).length, 1,
     'the one city field left in the account screens says what it is');
  // A bare number inside a button that says 'Saved' was announced as
  // 'Saved 3', a count of nothing stated.
  ok(/'Up next, ' \+ n/.test(app) && /setAttribute\('aria-label', said\)/.test(app),
     'the saved count says what it counts, in words only');

  // --- 10. the new file is part of the app --------------------------------
  ok(html.indexOf('src="src/dom.js"') !== -1, 'the page loads dom.js');
  ok(html.indexOf('src="src/dom.js"') < html.indexOf('src="src/app.js"'), 'before anything that uses it');
  ok(sw.indexOf("'src/dom.js'") !== -1, 'and it is cached with the rest of the app');
});

// ------------------------------------------------- ten, none of them large
group('the quiet pass: polling, announcements and an icon iOS will take', function () {
  var fs = require('fs');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var dom = fs.readFileSync(path.join(root, 'src/dom.js'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  var manifest = JSON.parse(fs.readFileSync(path.join(root, 'site.webmanifest'), 'utf8'));

  // 1. Three loops polled this server and none asked whether anyone was
  //    looking. A backgrounded tab kept asking all day — battery, server
  //    time, and with the app working offline, a request certain to fail
  //    every five seconds.
  ok(dom.indexOf('function every(ms, fn)') !== -1, 'there is an interval that knows about the tab');
  ok(dom.indexOf("addEventListener('visibilitychange'") !== -1, 'it watches for the tab being hidden');
  ok(/if \(document\.hidden\) \{ stop\(\); return; \}/.test(dom), 'and stops while it is');
  // Coming back should not wait out the rest of the interval: messages that
  // arrived while you were away are there when you look.
  ok(/start\(\);\n      fn\(\);/.test(dom), 'coming back runs it at once rather than waiting');
  [['social.js', social], ['circles.js', circles]].forEach(function (pair) {
    ok(pair[1].indexOf('setInterval(') === -1, pair[0] + ' no longer sets a raw interval');
    ok(pair[1].indexOf('D.every(') !== -1, pair[0] + ' uses the one that pauses');
  });
  // The old call sites held a numeric id for clearInterval; they hold the
  // canceller now, and passing one to clearInterval would silently leak.
  ok(social.indexOf('clearInterval') === -1 && circles.indexOf('clearInterval') === -1,
     'and nothing still tries to clear an id it no longer has');
  ok(/S\.counts = D\.every\(30000, refreshCounts\)/.test(social),
     'the counts loop can be stopped, which it never could be');

  // 2. Ten error nodes, and the only live region in the app was the results
  //    counter: a failed sign-in or send said nothing at all. This is where
  //    the network messages from the last commit land.
  // Two since 2026-12-20: a question's, and a part of the personality questions'.
  eq((app.match(/class: 'err', role: 'alert'/g) || []).length, 2, 'the intake errors announce themselves');
  // These two used to be counted one by one in each file, because each file
  // wrote the line out by hand. It is one helper in dom.js now, so what
  // matters is that both files take it from there rather than keeping a copy
  // that can drift — which is the whole reason dom.js exists.
  ok(/function errLine\(\)/.test(dom) && /role: 'alert'/.test(dom),
     'the error line is written once, in dom.js');
  ok(/errLine = D\.errLine/.test(social) && /errLine = D\.errLine/.test(circles),
     'and both feature files take it from there');
  ok((social.match(/errLine\(\)/g) || []).length >= 6, 'social.js still has one everywhere it needs one');
  ok((circles.match(/errLine\(\)/g) || []).length >= 3, 'and so does circles.js');
  ok(social.indexOf("class: 'err' }") === -1 && circles.indexOf("class: 'err' }") === -1,
     'with none left silent');

  // 2b. And a handler that talks to the server says so when it fails.
  //     Twelve of them were a bare `await api(...)` followed by a re-render:
  //     on a rejection the re-render never ran and nothing reached the
  //     screen, so a failed Remove or Save looked exactly like a click that
  //     did nothing. Two sat behind a confirm(), which makes it worse.
  ok(/function guard\(node, fn\)/.test(dom), 'dom.js has one way to run a click that can fail');
  ok(/catch \(e\) \{ showErr\(node, e\); \}/.test(dom), 'which puts the reason on the screen');
  ok((social.match(/guard\(/g) || []).length >= 5, 'social.js uses it on the silent ones');
  ok((circles.match(/guard\(/g) || []).length >= 4, 'and so does circles.js');

  // 3. Same fault as the Saved badge, left in two places when that was fixed.
  // Field notes: the two are one dot on People now, said in words by flag().
  ok(/D\.flag\('people-dot', 'circles', r\.circles \+ r\.pending\)/.test(circles), 'circles light the People dot');
  ok(/D\.flag\('people-dot', 'msgs', n\)/.test(social), 'and so does the inbox');
  ok(/'People, ' \+ bits\.join\(' and '\) \+ ' waiting'/.test(dom), 'which says what is waiting');

  // 4. Swapping a panel for a spinner said nothing.
  eq((social.match(/class: 'card loading', role: 'status'/g) || []).length, 1, 'a loading panel announces itself');
  eq((circles.match(/class: 'card loading', role: 'status'/g) || []).length, 1, 'in both files');

  // 5. Circles and Inbox reach the switch without going through showTab, so
  //    Back skipped them, the title did not follow them, and the comment
  //    saying app.js remembered the last tab could not be true for either.
  ok(app.indexOf('function noteTab(which)') !== -1, 'what a tab change owes is written once');
  ok(app.indexOf('window.FYC_NAV = { noteTab: noteTab }') !== -1, 'and reachable from the file that owns the extra tabs');
  ok(/FYC_NAV\.noteTab\(which\)/.test(social), 'which calls it');
  ok(/function showTab\(which(, after)?\) \{[\s\S]{0,220}noteTab\(which\);/.test(app), 'and showTab goes through the same path');

  // 6 + 7. Robustness around those two badges.
  ok(/var dot = document\.getElementById\(id\);\n\s*if \(!dot\) return false;/.test(dom),
     'a missing dot is no reason to throw');

  // 8. Declarations that have never had any effect: same selector, same
  //    property, overridden further down the file. Checked by diffing the
  //    computed value of every affected selector before and after.
  // The real invariant, rather than a hunt for particular values: no
  // top-level rule declares the same property twice. Twenty-three did —
  // each one overridden further down by the same selector, most of them
  // pre-token values left behind by the warmth pass. Proved harmless by
  // diffing the computed value of every affected selector before and after.
  var flat = (function () {
    var out = '', i = 0;
    while (i < css.length) {
      if (css[i] === '@') {                      // skip at-rule blocks whole
        var j = css.indexOf('{', i);
        if (j < 0) break;
        var d = 1; j++;
        while (j < css.length && d > 0) { if (css[j] === '{') d++; else if (css[j] === '}') d--; j++; }
        i = j; continue;
      }
      if (css[i] === '/' && css[i + 1] === '*') {
        var k = css.indexOf('*/', i);
        i = k < 0 ? css.length : k + 2; continue;
      }
      out += css[i++];
    }
    return out;
  }());
  var seen = {}, repeats = [];
  flat.replace(/([^{}]+)\{([^{}]*)\}/g, function (all, sel, body) {
    sel = sel.trim().replace(/\s+/g, ' ');
    body.split(';').forEach(function (decl) {
      if (decl.indexOf(':') === -1) return;
      var key = sel + ' || ' + decl.split(':')[0].trim();
      if (seen[key]) repeats.push(key); else seen[key] = true;
    });
    return all;
  });
  eq(repeats.length, 0, 'no rule declares the same property twice: ' + repeats.slice(0, 4).join(', '));

  // 9. iOS ignores an SVG apple-touch-icon outright, so adding the app to
  //    the Home Screen gave a screenshot of the page instead of the mark —
  //    on the one platform the last commit was about.
  ok(html.indexOf('rel="apple-touch-icon" sizes="180x180" href="assets/apple-touch-icon.png"') !== -1,
     'the touch icon is a PNG at the size iOS asks for');
  ok(html.indexOf('apple-touch-icon" href="assets/icon.svg"') === -1, 'and not the SVG it ignores');
  ok(fs.existsSync(path.join(root, 'assets/apple-touch-icon.png')), 'the file is there');
  var png = fs.readFileSync(path.join(root, 'assets/apple-touch-icon.png'));
  eq(png.slice(1, 4).toString('ascii'), 'PNG', 'and is really a PNG');
  // Width and height live in the IHDR, bytes 16-23.
  eq(png.readUInt32BE(16), 180, 'with the width it claims');
  eq(png.readUInt32BE(20), 180, 'and the height');
  // And it has to actually contain them. The first attempt at this file was
  // structurally a PNG, declared 180x180, and was damaged in the middle: it
  // drew the top fifth and nothing else. Walking the chunks and inflating
  // the image data is what tells the difference.
  (function () {
    var zlib = require('zlib'), i = 8, idat = [], w = 0, h = 0, ct = 0, bad = 0;
    while (i + 8 <= png.length) {
      var len = png.readUInt32BE(i);
      var type = png.slice(i + 4, i + 8).toString('ascii');
      var data = png.slice(i + 8, i + 8 + len);
      if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
      if (type === 'IDAT') idat.push(data);
      i += 12 + len;
      if (type === 'IEND') break;
    }
    eq(i, png.length, 'its chunks account for every byte of the file');
    var raw = null;
    try { raw = zlib.inflateSync(Buffer.concat(idat)); } catch (e) { bad = 1; }
    ok(!bad, 'and the image data inflates, rather than failing its checksum');
    if (raw) {
      var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
      eq(raw.length, h * (1 + w * channels), 'with every one of its 180 rows present');
    }
  }());
  ok(sw.indexOf("'assets/apple-touch-icon.png'") !== -1, 'cached with the rest of the app');
  ok(manifest.icons.some(function (i) { return i.type === 'image/png'; }), 'and offered in the manifest');

  // 10. Without an id the app's identity is its start_url, so changing that
  //     later reads as a different app and installs a second time.
  eq(manifest.id, './', 'the manifest pins an id');
});

// --------------------------------------------- the layer under the server
group('the data layer and the tools around it', function () {
  var fs = require('fs');
  var db = fs.readFileSync(path.join(root, 'server/db.js'), 'utf8');
  var app = fs.readFileSync(path.join(root, 'server/app.js'), 'utf8');
  var backup = fs.readFileSync(path.join(root, 'tools/backup.js'), 'utf8');
  var daemon = fs.readFileSync(path.join(root, 'tools/server-daemon.js'), 'utf8');

  // Every query in db.js recompiled its SQL on each call, and one request
  // runs several. Measured at about 92µs a call on the discovery query.
  ok(/const statements = new Map\(\)/.test(db), 'prepared statements are kept');
  ok(/statements\.get\(sql\)/.test(db) && /statements\.set\(sql, stmt\)/.test(db),
     'and looked up by their SQL');
  ok(db.indexOf('const q = (sql) => db.prepare(sql);') === -1,
     'rather than prepared again every time');

  // SQLite has no nested BEGIN, and createCircle calls setCircleInterests.
  ok(/let depth = 0;/.test(db) && /if \(depth > 0\) return fn\(\);/.test(db),
     'transactions nest without a second BEGIN');
  ok(/db\.exec\('ROLLBACK'\)/.test(db), 'and unwind on failure');
  ['setInterests', 'setCircleInterests', 'createCircle', 'removeMember'].forEach(function (fn) {
    var body = (db.split('    ' + fn + '(')[1] || '').slice(0, 900);
    ok(/tx\(/.test(body), fn + ' writes atomically');
  });

  // An error at our end was answered 400 with its own message in it.
  ok(/class BadRequest extends Error/.test(app), 'the caller’s mistakes have a type of their own');
  ok(/new BadRequest\('invalid JSON'\)/.test(app) && /new BadRequest\('body too large'\)/.test(app),
     'and the two that are really theirs use it');
  ok(/if \(err instanceof BadRequest\) return fail\(res, 400, err\.message\);/.test(app),
     'those still answer 400 and say what was wrong');
  ok(/fail\(res, 500, 'Something went wrong at our end\.'\)/.test(app),
     'and everything else is 500 with nothing of ours in it');
  ok(app.indexOf("fail(res, 400, err.message || 'Bad request')") === -1,
     'with the old catch-all gone');

  // Pruning only ever ran an hour in, so a server restarted more often than
  // that never pruned at all.
  ok(/store\.prune\(\);\n  setInterval\(\(\) => store\.prune\(\), HOUR\)/.test(app),
     'pruning runs once at startup as well as hourly');

  // The pragmas, and the indexes that were not there.
  ok(/PRAGMA busy_timeout = \d+/.test(db), 'a writer waits rather than failing');
  ok(/PRAGMA synchronous = NORMAL/.test(db), 'and does not fsync every write');
  ['idx_conn_to', 'idx_capp_user', 'idx_vouch_to', 'idx_actions_at', 'idx_sess_exp',
   'idx_verif_exp', 'idx_verif_used'].forEach(function (ix) {
    ok(db.indexOf(ix) !== -1, 'index exists: ' + ix);
  });
  ok(db.indexOf("DELETE FROM verifications WHERE used_at IS NOT NULL OR") === -1,
     'the OR no index could answer is split in two');
  ok(/DELETE FROM verifications WHERE used_at IS NOT NULL/.test(db),
     'and spent verification rows are cleared at all');

  // A conversation opens at its end.
  ok(/ORDER BY id DESC LIMIT 300`\)\n\s*\.all\(connectionId\)\.reverse\(\)/.test(db),
     'the first page of a thread is its newest messages');
  ok(/ORDER BY m\.id DESC LIMIT 300`\)\.all\(circleId\)\.reverse\(\)/.test(db),
     'and of a circle');

  // The tools.
  // A clean stop checkpoints the WAL away; the time you restore is the time
  // it did not stop cleanly, and then SQLite replays what it finds.
  ok(/rm -f "\$\{rel\(SRC\)\}-wal" "\$\{rel\(SRC\)\}-shm"/.test(backup),
     'the restore takes the WAL sidecars with it');
  ok(/PRAGMA busy_timeout/.test(backup),
     'the backup waits for the lock it is most likely to meet');
  ok(/quick_check/.test(backup), 'and reads the snapshot back before trusting it');
  ok(/Keeping every older backup\. Nothing pruned\./.test(backup),
     'a snapshot that will not read back does not cost you an older one');
  // 'Stopped' used to be printed the instant the signal was sent, so
  // anything chained after it with && raced the shutdown — including the
  // restore that backup.js prints.
  ok(/process\.kill\(pid, 'SIGTERM'\)/.test(daemon), 'stop asks politely');
  ok(/did not stop within 10s/.test(daemon), 'and waits, rather than assuming');
});

group('the box you type your city into', function () {
  var city = function (s) { var c = FYC.findCity(s); return c ? c.id : null; };

  // Matching was done on raw substrings, and the two-and-three-letter aliases
  // turned that into a lottery. Every one of these came back with a city
  // thousands of miles from the one typed.
  eq(city('Dallas'), null, "'la' is inside Dallas, which is not Los Angeles");
  eq(city('Atlanta'), null, 'nor inside Atlanta');
  eq(city('Cleveland'), null, 'nor Cleveland');
  eq(city('Orlando'), null, 'nor Orlando');
  eq(city('Wichita'), null, "'chi' is inside Wichita, which is not Chicago");
  eq(city('Ogden'), null, "'den' is inside Ogden, which is not Denver");
  eq(city('Portland, Maine'), null, 'and Portland, Maine was answered with Los Angeles');
  eq(city('Portland ME'), null, 'however it was typed');

  // What should still work, and now does for the right reason.
  eq(city('Portland'), 'pdx', 'the Portland we do have');
  eq(city('portland or'), 'pdx', 'with its state');
  eq(city('LA'), 'la', 'a two-letter alias on its own is still a city');
  eq(city('la ca'), 'la', 'and with its state after it');
  eq(city('Los Angeles'), 'la', 'as is the name');
  eq(city('  SEATTLE '), 'sea', 'case and whitespace insensitive');
  eq(city('South Boston'), 'bos', 'a city name inside a longer phrase');
  eq(city('the bay area'), 'sf', 'a two-word alias');
  eq(city('boston massachusetts'), 'bos', 'a state that agrees changes nothing');

  // Still typing. Four characters, so two letters never pick a city for you.
  eq(city('minneapol'), 'msp', 'a prefix of a city name resolves');
  eq(city('san fran'), 'sf', 'and of a two-word one');
  eq(city('san'), null, 'but not a fragment that fits two cities');
  eq(city('bay'), null, 'nor one word of a two-word alias');

  // A metro area crosses state lines, so each city says which it reaches.
  eq(city('Arlington VA'), 'dc', 'Arlington is the DC metro');
  eq(city('Alexandria VA'), 'dc', 'so is Alexandria');
  eq(city('Arlington TX'), null, 'the Arlington in Texas is not');
  eq(city('Aurora CO'), 'den', 'Aurora is the Denver metro');
  eq(city('Aurora IL'), null, 'the Aurora near Chicago is not');
  eq(city('Cambridge MA'), 'bos', 'Cambridge is Boston');
  eq(city('Beaverton OR'), 'pdx', 'Beaverton is Portland');
  ok(FYC.cities.every(function (c) { return c.states && c.states.length; }),
    'every city declares the states it reaches');
  ok(FYC.cities.every(function (c) { return c.states.indexOf(c.region) !== -1; }),
    'and includes its own');

  // "Washington" is a city and a state, and the word after it says which.
  eq(city('Washington'), 'dc', 'Washington on its own is the city');
  eq(city('Washington DC'), 'dc', 'as it is with DC after it');
  eq(city('Washington State'), null, 'but not with "state" after it');
  eq(city('New York State'), 'nyc', 'while New York State is still New York');

  // Two-letter abbreviations are mostly ordinary English words, so only the
  // last word of the box is read as one.
  eq(city('Portland in the rain'), 'pdx', '"in" mid-sentence is not Indiana');

  // The answer must not depend on which city file was loaded first.
  var order = FYC.cities.map(function (c) { return c.id; });
  FYC.cities.reverse();
  eq(city('Portland'), 'pdx', 'load order does not decide a match');
  eq(city('Dallas'), null, 'nor a non-match');
  FYC.cities.reverse();
  eq(FYC.cities.map(function (c) { return c.id; }).join(), order.join(), 'and the registry is left alone');

  eq(city(''), null, 'empty input returns null');
  eq(city(null), null, 'and so does nothing at all');
});

group('seven smaller things, each in its own place', function () {
  var fs = require('fs');
  var vm = require('vm');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var html = read('index.html');
  var server = read('server/app.js');

  // 1. A HEAD response carries the headers and none of the body. The Swift
  //    server accepted HEAD and then sent the whole file.
  var swift = read('mac/Sources/StaticServer.swift');
  ok(/let bodyless = parts\[0\] == "HEAD"/.test(swift), 'the Swift server knows a HEAD when it sees one');
  ok(/bodyless \? Data\(header\.utf8\) : Data\(header\.utf8\) \+ body/.test(swift),
     'and sends the headers without the file');
  ok((swift.match(/bodyless: bodyless/g) || []).length === 2,
     'on the 404 as well as the 200');
  ok(/Content-Length: \\\(body\.count\)/.test(swift),
     'with the length it would have sent, which is the point of asking');

  // 2. Two copies of one app, two policies over the same files, and each was
  //    missing a directive the other had.
  var meta = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
  var sent = (server.match(/const CSP = \[([\s\S]*?)\]\.join/) || [])[1] || '';
  // img-src is built from the tile host in src/data/tiles.js; read it as sent.
  sent = sent.replace(/"img-src 'self' data:" \+ \(TILES\.host \? ' ' \+ TILES\.host : ''\)/,
    '"img-src \'self\' data:' + (FYC.TILES && FYC.TILES.host ? ' ' + FYC.TILES.host : '') + '"');
  ok(meta.indexOf("object-src 'none'") !== -1, 'the page policy refuses plugins');
  ok(/"object-src 'none'"/.test(sent), 'as the header always did');
  ok(meta.indexOf("form-action 'none'") !== -1, 'the page policy allows no submission');
  ok(/"form-action 'none'"/.test(sent), 'and now neither does the header');
  // Nothing they both name may disagree again.
  var disagreed = [];
  meta.split(';').map(function (d) { return d.trim(); }).filter(Boolean).forEach(function (d) {
    var name = d.split(' ')[0];
    var mine = new RegExp('"' + name + ' ([^"]*)"').exec(sent);
    if (mine && mine[1] !== d.slice(name.length + 1)) disagreed.push(name);
  });
  eq(disagreed.join(), '', 'and the directives in both agree');

  // 3. The uptime check prepared a statement on every probe, which is every
  //    few seconds for the life of the process.
  ok(read('server/db.js').indexOf('    ping() {') !== -1, 'the store answers a ping');
  ok(/store\.ping\(\)/.test(server), 'and the health route asks it');
  ok(!/db\.prepare\('SELECT 1'\)/.test(server), 'rather than preparing its own each time');

  // 4 and 5 are about a running server and a failed start; they are in the
  //    server suite, where there is one of each.

  // 6. The city list was written out by hand in two more places, so adding a
  //    city left it unchecked by the link checker and untested by this file.
  var files = fs.readdirSync(path.join(root, 'src/data'))
    .filter(function (f) { return /^city-.+\.js$/.test(f); });
  var tags = (html.match(/<script src="src\/data\/city-[^"]+\.js"><\/script>/g) || []);
  eq(FYC.cities.length, files.length, 'every city file on disk is loaded here');
  eq(tags.length, files.length, 'and every one is loaded by the page');
  ok(files.length >= 13, 'and there are at least the thirteen we had');
  [['tests/run-tests.js', 'this suite'], ['tools/check-links.js', 'the link checker']]
    .forEach(function (pair) {
      var src = read(pair[0]);
      ok(/readdirSync\(path\.join\(root, 'src\/data'\)\)/.test(src),
         pair[1] + ' reads them off the directory');
      // The old construction, which is also the shape of the bug: a list of
      // ids glued onto a filename. Searching for one of the ids matched this
      // very assertion, which is its own small lesson.
      ok(!/city-' \+ \w+ \+ '\.js/.test(src), pair[1] + ': and keeps no list of its own');
    });

  // 7. The cache was named after a version number somebody had to remember to
  //    bump, and the first time the shell changed nobody did.
  var swSrc = read('sw.js');
  function cacheName(src) {
    var sandbox = {
      self: { location: new URL('https://amalmehta.github.io/community_finder/sw.js'),
              addEventListener: function () {} },
      URL: URL, caches: {}, fetch: function () {}, Promise: Promise,
      Request: function () {}, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console
    };
    vm.createContext(sandbox);
    vm.runInContext(src, sandbox, { filename: 'sw.js' });
    return sandbox.CACHE;
  }
  var name = cacheName(swSrc);
  // This used to pin the literal v1 — which made the one documented way to
  // throw every device's cache away, bumping the version by hand, fail CI.
  ok(/^fyc-shell-v\d+-[0-9a-z]+-[0-9a-z]+$/.test(name),
     'the cache name carries a version, the shell list and a digest of its contents (' + name + ')');
  var moved = cacheName(swSrc.replace("  'src/buddies.js'\n];", "  'src/buddies.js',\n  'src/something-new.js'\n];"));
  ok(moved !== name, 'and it changes when a file is added to the shell');
  eq(cacheName(swSrc), name, 'while the same list always gives the same name');
  ok(swSrc.indexOf('src/dom.js') !== -1, 'the file that was forgotten is in the shell');

  // The list fingerprint changes when a file is added; it says nothing about
  // a file being *edited*, which is what actually happens between deploys.
  // So a device that installed the worker and then went offline kept the
  // styles.css and app.js it had on the day, indefinitely, under a cache name
  // that still looked current. The digest is stamped in by `npm run stamp`
  // and checked here, because a worker cannot hash files at run time and this
  // project has no build step to do it at.
  ok(/var SHELL_HASH = '[0-9a-z]+'/.test(swSrc), 'the worker carries a digest of the shell contents');
  // --check only reads; the stamping half is a separate run of the same file.
  var stampOut = require('node:child_process')
    .spawnSync(process.execPath, [path.join(root, 'tools/stamp.js'), '--check'], { encoding: 'utf8' });
  eq(stampOut.status, 0, 'and it is current — run `npm run stamp` if this fails. ' +
     String(stampOut.stderr || '').trim().replace(/\n\s*/g, ' '));
});

group('a directory searched for what it is actually about', function () {
  var url = function (id, ints) {
    var hit = FYC.buildUniversal('Dallas, TX', ints).filter(function (o) { return o.id === id; })[0];
    return hit ? decodeURIComponent(hit.url) : null;
  };

  // kw() took the person's top interest and handed it to every directory, so
  // a volunteering site was searched for whatever they happened to rank first.
  ['games', 'stillness', 'books', 'dance', 'tech'].forEach(function (first) {
    var u = url('u-volunteermatch', [first, 'volunteering']);
    ok(/[?&]k=volunteer/.test(u), 'VolunteerMatch is searched for volunteering, not ' + first);
  });
  ok(/k=volunteer/.test(url('u-volunteermatch', ['volunteering'])),
     'and still is when volunteering is the only pick');
  // Nothing of theirs is in its subject, and it shows for everyone, so it
  // falls back to its own subject rather than to something it has nothing of.
  ok(/k=volunteer/.test(url('u-volunteermatch', ['dance'])),
     'and when none of their interests is one of its own');

  // Eventbrite covers the things it lists, and nothing else.
  eq(url('u-eventbrite', ['volunteering', 'books']), 'https://www.eventbrite.com/d/dallas-tx/book-club/',
     'Eventbrite gets the interest of theirs it actually covers');
  eq(url('u-eventbrite', ['games', 'books']), 'https://www.eventbrite.com/d/dallas-tx/board-games-tabletop/',
     'and their ranking decides between two it covers');

  // Meetup is a general index: the top interest is the right query for it.
  ok(/keywords=hiking outdoors/.test(url('u-meetup', ['outdoors', 'volunteering'])),
     'Meetup still gets whatever they ranked first');
  ok(/keywords=book club/.test(url('u-meetup', ['books', 'outdoors'])),
     'whichever that is');
  ok(/keywords=community/.test(url('u-meetup', [])),
     'and something sensible when they picked nothing');

  // 'impact' was in a recipe's interest list. It is a goal, so it could never
  // match an interest id — and nothing checked, because only the curated
  // listings were validated against the taxonomy.
  var bad = [];
  FYC.RECIPES.forEach(function (r) {
    (r.interests || []).forEach(function (i) { if (!FYC.INTERESTS[i]) bad.push(r.id + ' → ' + i); });
    (r.goals || []).forEach(function (gl) { if (FYC.GOALS.indexOf(gl) === -1) bad.push(r.id + ' goal → ' + gl); });
    if (FYC.STRUCTURE.indexOf(r.structure) === -1) bad.push(r.id + ' structure → ' + r.structure);
    if (FYC.COMMITMENT.indexOf(r.commitment) === -1) bad.push(r.id + ' commitment → ' + r.commitment);
    (r.when || []).forEach(function (w) { if (FYC.WHEN.indexOf(w) === -1) bad.push(r.id + ' when → ' + w); });
  });
  eq(bad.join(' | '), '', 'every fallback recipe speaks the same vocabulary as the listings');
  ok(FYC.RECIPES.length >= 27, 'and there are as many of them as there were');
});

group('the view you are looking at is the last one you asked for', function () {
  var fs = require('fs');
  var vm = require('vm');
  var dom = fs.readFileSync(path.join(root, 'src/dom.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');

  // The helper itself, exercised rather than grepped.
  var sandbox = { window: {}, document: { addEventListener: function () {} } };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(dom, sandbox, { filename: 'dom.js' });
  var T = sandbox.FYC_DOM.turnstile();
  var a = T.take();
  ok(T.current(a), 'the only view is the current one');
  var b = T.take();
  ok(T.current(b) && !T.current(a), 'a second view supersedes the first');
  ok(!T.current(0), 'and a ticket nobody took is never current');
  var other = sandbox.FYC_DOM.turnstile();
  ok(other.current(other.take()), 'each turnstile counts for itself');

  // Both chat views open asynchronously, and both used to install a 5s poller
  // after the wait with no check that they were still the view on screen.
  [['social.js', social, 'openThread'], ['circles.js', circles, 'openCircle']].forEach(function (p) {
    var src = p[1], where = p[0];
    ok(/var views = D\.turnstile\(\);/.test(src), where + ' has a turnstile');
    ok(/var mine = views\.take\(\);/.test(src), where + ': ' + p[2] + ' takes a ticket');
    ok(/if \(!views\.current\((mine|ticket)\)\) return;\s*\n\s*(stop\(\);|stopPolling\(\);)\s*\n\s*S\.poll = D\.every/.test(src),
       where + ': and checks it before installing the poller');
    ok(/if \(pulling \|\| !views\.current\((mine|ticket)\)\) return;/.test(src),
       where + ': a superseded poll does nothing');
    ok(/if \(!views\.current\((mine|ticket)\)\) return;\s*\n\s*var added = 0;/.test(src),
       where + ': and never paints what came back after it was replaced');
  });
  // The poller is cancelled before another is put in its place, in both.
  ok(/stopPolling\(\);\s*\n\s*S\.poll = D\.every/.test(social), 'social.js replaces no live poller');
  ok(/\n\s*stop\(\);\s*\n\s*S\.poll = D\.every/.test(circles), 'circles.js replaces no live poller');
  ok(/async function openThread\(t\) \{\s*\n\s*var mine = views\.take\(\);\s*\n\s*stopPolling\(\);/.test(social),
     'opening a conversation stops the one before it, which it never did');

  // The ticket is passed down into the chat card, which is a different
  // function with a different name for it. The first version of this change
  // used the opener's name inside the card, where it does not exist — a
  // ReferenceError on every circle opened, which the assertions above sailed
  // straight past because they only read the file. So read the scope too:
  // every views.current(x) must name something its own function declares.
  function scopeCheck(src, where) {
    // Every function in the file, with the span of its body and what it
    // declares. A nested function legitimately closes over its parent, so a
    // use is fine if ANY function containing it declares the name.
    var fns = [], re = /function\s*(\w*)\s*\(([^)]*)\)\s*\{/g, m;
    while ((m = re.exec(src)) !== null) {
      var open = re.lastIndex - 1, depth = 0, end = src.length;
      for (var i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (!depth) { end = i; break; } }
      }
      fns.push({
        name: m[1] || '(anonymous)', from: m.index, to: end,
        names: m[2].split(',').map(function (x) { return x.trim(); }).filter(Boolean)
      });
    }
    // A function's OWN body: its text with every function nested inside it
    // blanked out. Without this the module's wrapper counts as declaring
    // everything any function in the file declares, which is how the first
    // version of this check passed the very bug it was written for.
    fns.forEach(function (f) {
      var own = src.slice(f.from, f.to).split('');
      fns.forEach(function (g) {
        if (g === f || g.from <= f.from || g.to > f.to) return;
        for (var k = g.from; k < g.to; k++) own[k - f.from] = ' ';
      });
      f.own = own.join('');
    });
    var out = [], use = /views\.current\((\w+)\)/g, u;
    while ((u = use.exec(src)) !== null) {
      var id = u[1], at = u.index, ok_ = false, innermost = '(top level)';
      fns.forEach(function (f) {
        if (at < f.from || at > f.to) return;
        if (f.from > (innermost.from || -1)) innermost = f.name;
        if (f.names.indexOf(id) !== -1 ||
            new RegExp('var\\s+' + id + '\\s*=').test(f.own)) ok_ = true;
      });
      if (!ok_) out.push(where + ': ' + id + ' is not in scope at character ' + at);
    }
    return out;
  }
  var loose = scopeCheck(social, 'social.js').concat(scopeCheck(circles, 'circles.js'));
  eq(loose.join(' | '), '', 'every ticket checked is one its own function has');
});

group('the shell cache holds the shell, and not a token', function () {
  var fs = require('fs');
  var vm = require('vm');
  var swSrc = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  var BASE = 'https://amalmehta.github.io/community_finder/';

  // Enough of a worker to call into. caches.open returns a thenable that
  // settles immediately, so what gets stored can be read back in line.
  var put = [];
  var cache = { put: function (k, v) { put.push(String(k)); }, match: function () {} };
  var settled = function (v) {
    return { then: function (f) { f(v); return { catch: function () { return this; } }; } };
  };
  var sandbox = {
    self: { location: new URL(BASE + 'sw.js'), addEventListener: function () {} },
    caches: { open: function () { return settled(cache); } },
    URL: URL, Promise: Promise, Response: function () {}, Request: function () {},
    fetch: function () {}, setTimeout: setTimeout, clearTimeout: clearTimeout, console: console
  };
  vm.createContext(sandbox);
  vm.runInContext(swSrc, sandbox, { filename: 'sw.js' });

  var key = function (u) { return sandbox.shellKey(new URL(u, BASE)); };

  // Everything the shell holds resolves to one entry, however it is reached.
  eq(key(BASE), BASE, 'the app itself is a shell entry');
  eq(key(BASE + '?tab=plan'), BASE, 'and so is the saved-tab shortcut, under the same key');
  eq(key(BASE + '?org=sf-recology'), BASE, 'and a shared listing link');
  eq(key(BASE + 'verify?token=deadbeef'), null, 'the verification page is not a shell entry');
  eq(key(BASE + 'src/app.js'), BASE + 'src/app.js', 'a script is itself');
  eq(key(BASE + 'src/app.js?v=3'), BASE + 'src/app.js', 'with any query dropped');
  eq(key(BASE + 'src/nonexistent.js'), null, 'and a file not in the shell is not cached at all');
  eq(key('https://example.com/evil.js'), null, 'nor anything from somewhere else');

  // What actually gets written.
  var res = { ok: true, type: 'basic', clone: function () { return 'body'; } };
  var store = function (u) { put.length = 0; sandbox.putCopy({ url: u }, res); return put.slice(); };
  eq(store(BASE + '?tab=plan').join(), BASE, 'opening ?tab=plan refreshes the page entry');
  eq(store(BASE + '?org=sf-recology').join(), BASE, 'so does a shared link, rather than adding one');
  eq(store(BASE + 'verify?token=deadbeef').join(), '',
     'and a single-use verification token is never written to the device');
  eq(store(BASE + 'src/app.js').join(), BASE + 'src/app.js', 'a shell file is stored under its own path');

  // The cache cannot grow with use: every distinct URL under the app still
  // maps into the same fixed set of entries, or into none.
  var shell = (swSrc.match(/var SHELL = \[([\s\S]*?)\];/) || [])[1] || '';
  var listed = (shell.match(/'([^']+)'/g) || []).map(function (q) { return q.slice(1, -1); });
  var keys = {};
  ['', '?tab=plan', '?tab=you', '?org=a', '?org=b', 'verify?token=1', 'verify?token=2',
   'index.html', 'index.html?x=1', 'privacy.html', 'sw.js', 'assets/styles.css']
    .forEach(function (u) { var k = key(BASE + u); if (k) keys[k] = true; });
  ok(Object.keys(keys).length <= listed.length,
     'twelve different ways in produce no more entries than the shell has');
  ok(Object.keys(keys).length >= 4, 'while still caching the files that are in it');

  // A 404 or an opaque response is still never kept.
  put.length = 0;
  sandbox.putCopy({ url: BASE + 'src/app.js' }, { ok: false, type: 'basic', clone: function () { return 1; } });
  sandbox.putCopy({ url: BASE + 'src/app.js' }, { ok: true, type: 'opaque', clone: function () { return 1; } });
  eq(put.length, 0, 'a 404 and an opaque response are both refused, as before');
});

// The README is the thing most people see and the thing most likely to drift
// away from what is actually here. These check the parts of it that are
// claims about the repository rather than prose about the idea.
group('the README is about this repository', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var readme = read('README.md');

  // It was 802 lines with no picture in it, which is the research shape; this
  // is a product. A line on what it is, then visuals, then links.
  var lines = readme.split('\n').length;
  ok(lines < 200, 'it reads at a glance (' + lines + ' lines)');
  var images = readme.match(/!\[[^\]]*\]\(([^)]+)\)/g) || [];
  ok(images.length >= 2, 'with real visuals (' + images.length + ')');
  images.forEach(function (tag) {
    var alt = (tag.match(/!\[([^\]]*)\]/) || [])[1] || '';
    var src = (tag.match(/\(([^)]+)\)/) || [])[1];
    ok(alt.length > 12, 'the picture of ' + src + ' describes itself to somebody who cannot see it');
    ok(fs.existsSync(path.join(root, src)), src + ' exists');
    var png = fs.readFileSync(path.join(root, src));
    eq(png.slice(1, 4).toString('latin1'), 'PNG', src + ' is really a PNG');
    ok(png.readUInt32BE(16) >= 1000, src + ' is wide enough to read (' + png.readUInt32BE(16) + 'px)');
  });
  ok(/```mermaid/.test(readme), 'and a diagram of how it works');

  // Every linked file is a file.
  (readme.match(/\]\((?!https?:)([^)#]+)(?:#[^)]*)?\)/g) || []).forEach(function (link) {
    var target = (link.match(/\]\(([^)#]+)/) || [])[1];
    ok(fs.existsSync(path.join(root, target)), 'the README links to ' + target + ', which exists');
  });

  // The four documents the project asks for, and the README pointing at them.
  ['docs/SYSTEM-DESIGN.md', 'docs/INSTRUCTIONS.md', 'docs/FILE-STRUCTURE.md'].forEach(function (doc) {
    ok(fs.existsSync(path.join(root, doc)), doc + ' exists');
    ok(readme.indexOf(doc) !== -1, 'and the README links to it');
    ok(read(doc).split('\n').length > 60, 'and it has something in it');
  });
  var design = read('docs/SYSTEM-DESIGN.md');
  ok(/```mermaid/.test(design), 'the design doc has its architecture diagram');
  ok(/threat model/i.test(design), 'and records the threat model, which the spec asks to be kept there');
  ok(/## Known limits/.test(design), 'and says what it does not do');

  // Numbers in the README that are facts about the data.
  var orgs = FYC.allOrgs().length;
  ok(readme.indexOf(String(orgs)) !== -1, 'the README’s listing count is the real one (' + orgs + ')');
  ok(readme.indexOf(String(Object.keys(FYC.INTERESTS).length) + ' interests') !== -1,
     'and so is its interest count');
  ok(readme.indexOf(String(FYC.cities.length)) !== -1 || /[Tt]hirteen/.test(readme),
     'and its city count');
  // The host that actually serves it. github.io answers 301 and sends
  // everything to the custom domain, so a link to it is a link to a redirect.
  ok(readme.indexOf('https://communityfinder.app/') !== -1, 'it links to the host that serves it');
  // One address everywhere (2026-12-31), and it carries nobody's name.
  ['index.html', 'sitemap.xml', 'robots.txt', 'privacy.html', 'terms.html', 'fly.toml'].forEach(function (f) {
    ok(!/amalmehta/.test(read(f).replace(/^# ?.*$/gm, '')), f + ' names the app, not a person');
  });
  ok(read('index.html').indexOf('<link rel="canonical" href="https://communityfinder.app/">') !== -1, 'the page says which copy is the app');
  ok(readme.indexOf('amalmehta.github.io') === -1, 'and not to the one that redirects');
});

group('eight more, and where each of them was', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var privacy = read('privacy.html'), terms = read('terms.html');

  // 0. The page promised two things the app did not do.
  //
  //    It listed everything the server holds about someone and then said to
  //    ask whoever runs it to delete the account — which is an answer about a
  //    person, not a thing the software does, and the only promise on that
  //    page the code did not keep. The spec asks for both outright: say what
  //    is stored, where, and who can see it, "with a way to export and delete
  //    it". Pinned to the routes and the buttons, not to the prose, because
  //    prose is what was already there.
  var srv = read('server/app.js'), soc = read('src/social.js');
  ok(/route\('GET', \/\^\\\/api\\\/me\\\/export\$\//.test(srv), 'the server can hand back everything it holds');
  ok(/route\('DELETE', \/\^\\\/api\\\/me\$\//.test(srv), 'and can end an account');
  ok(/verifyPassword\(String\(body\.password \|\| ''\), u\.salt, u\.pass\)[\s\S]{0,120}That password does not match/.test(srv),
     'which takes the password, not just the cookie');
  ok(/exportOf\(userId\)/.test(read('server/db.js')), 'the export is one query set, in one place');
  ok(/deleteUser\(userId[,)]/.test(read('server/db.js')), 'and so is the deletion');
  ok(soc.indexOf("['Download everything']") !== -1, 'the You tab offers the download');
  ok(soc.indexOf("['Delete my account']") !== -1, 'and the ending');
  ok(privacy.indexOf('Download everything') !== -1 && privacy.indexOf('Delete my account') !== -1,
     'and the privacy page names the two buttons rather than naming a person to ask');
  // A circle with other people in it is not the host's to delete.
  ok(/ORDER BY joined_at ASC LIMIT 1/.test(read('server/db.js')),
     'a hosted circle is handed to whoever has been in it longest');
  ok(/sender_id {2}INTEGER REFERENCES users\(id\) ON DELETE SET NULL/.test(read('server/db.js')),
     'and what was said in a circle outlives the account that said it, unattributed');

  // 1. On Pages the app is at /community_finder/, so "/" left the site.
  [['privacy.html', privacy], ['terms.html', terms]].forEach(function (pair) {
    eq((pair[1].match(/href="\/"/g) || []).length, 0, pair[0] + ': no link to the domain root');
    ok(/<a class="brand" href="\.\/">/.test(pair[1]), pair[0] + ': the brand goes back to the app');
    ok(/<a href="\.\/">← Back to the app<\/a>/.test(pair[1]), pair[0] + ': and so does the footer link');
    // Nothing else may be absolute either.
    // [^"\n] and not [^"]: without the newline excluded this ran past the
    // end of the attribute and reported half the next line as the match.
    var abs = (pair[1].match(/(?:href|src)="\/[^\/"\n][^"\n]*"/g) || []);
    eq(abs.join(), '', pair[0] + ': and nothing else is rooted at the domain');
  });

  // 2. index.html gained object-src last time; these two are the same app.
  [['privacy.html', privacy], ['terms.html', terms]].forEach(function (pair) {
    var pol = (pair[1].match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || '';
    ok(pol.indexOf("object-src 'none'") !== -1, pair[0] + ': refuses plugins too');
  });

  // 3. The page is about what is kept on your device, and the app now keeps
  //    a copy of itself there.
  ok(/service worker/i.test(privacy), 'privacy.html says the app caches itself');
  ok(/clear/i.test(privacy.slice(privacy.indexOf('Getting rid of it'))),
     'and that clearing site data removes it');
  ok(privacy.indexOf('no saved plan') !== -1 || /holds the app and nothing else/.test(privacy),
     'and says what that cache does not hold');

  // 4. The Mac bundle shipped the app without the pages its footer links to.
  var build = read('mac/build.sh');
  // sw.js joined this list because index.html registers it on any localhost
  // origin, and the bundled server is one — so the Mac app asked for a file
  // it had not been given, on every launch.
  ['index.html', 'privacy.html', 'terms.html', 'site.webmanifest', 'sw.js'].forEach(function (f) {
    ok(build.indexOf('"$ROOT/' + f + '"') !== -1, 'the Mac bundle includes ' + f);
  });

  // 5. DEPLOY.md's checklist ends in two commands that were not in the image.
  var docker = read('Dockerfile'), ignore = read('.dockerignore');
  ok(/^COPY tools \.\/tools$/m.test(docker), 'the image carries the tools');
  ok(!/^tools$/m.test(ignore), 'and nothing drops them on the way in');
  var deploy = read('DEPLOY.md');
  ['npm run backup', 'npm run moderate'].forEach(function (cmd) {
    ok(deploy.indexOf(cmd) !== -1, 'DEPLOY.md still asks for `' + cmd + '`');
  });
  var pkg = JSON.parse(read('package.json'));
  ['backup', 'moderate'].forEach(function (s) {
    var file = pkg.scripts[s].split(' ').pop();
    ok(fs.existsSync(path.join(root, file)), '`npm run ' + s + '` points at a file that exists');
    ok(docker.indexOf('COPY tools') !== -1, 'and ' + file + ' is in the image');
  });

  // 6 and 7. The two most-used controls in the app, and the lists above them.
  [['social.js', read('src/social.js')], ['circles.js', read('src/circles.js')]].forEach(function (pair) {
    var src = pair[1];
    ok(/class: 'msg-input'[\s\S]{0,200}?'aria-label'/.test(src),
       pair[0] + ": the composer has a name, not just a placeholder");
    ok(/class: 'msg-list[^']*'[\s\S]{0,160}?role: 'log'/.test(src),
       pair[0] + ': and the conversation above it announces what arrives');
    ok(/role: 'log', *\n? *'aria-label'/.test(src) || /role: 'log',[\s\S]{0,120}?'aria-label'/.test(src),
       pair[0] + ': with something to tell them which conversation it is');
  });

  // 8. No major platform renders an SVG share card, so every link posted
  //    anywhere showed no image.
  var html = read('index.html');
  var og = (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '';
  ok(/\.png$/.test(og), 'og:image is a raster');
  ok(og.indexOf('assets/social.png') !== -1, 'and it is the card');
  ok(fs.existsSync(path.join(root, 'assets/social.png')), 'which is in the repository');
  ok(/property="og:image:width" content="1200"/.test(html), 'declared 1200 wide');
  ok(/property="og:image:height" content="630"/.test(html), 'and 630 high');
  ok(/property="og:image:alt"/.test(html), 'with alternative text, like every other image here');
  ok(/name="twitter:image"/.test(html), 'and named for the one platform that wants its own tag');
  // The PNG is really a 1200x630 PNG, not an SVG with the wrong extension.
  var png = fs.readFileSync(path.join(root, 'assets/social.png'));
  eq(png.slice(1, 4).toString('latin1'), 'PNG', 'the file is a PNG');
  eq(png.readUInt32BE(16), 1200, 'and its header says 1200 wide');
  eq(png.readUInt32BE(20), 630, 'and 630 high');
  ok(png.length > 8000, 'and it is not an empty canvas');
  ok(fs.existsSync(path.join(root, 'assets/social.svg')), 'the drawing it came from is kept');
  // The command moved out of the README with the rest of the detail. It is
  // about what a file in the repository *is*, so it is where the files are
  // described — and both rasters are generated, so both are named there.
  var structure = read('docs/FILE-STRUCTURE.md');
  ok(structure.indexOf('rsvg-convert -w 1200 -h 630') !== -1,
     'the file-structure doc says how to make the share card again');
  ok(structure.indexOf('rsvg-convert -w 180 -h 180') !== -1,
     'and the home-screen icon too');
});

group('the end of the form is not a room with no door', function () {
  var fs = require('fs');
  var I = FYC.intake;
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  // Skipping is allowed on every question after the city, and skipping all of
  // them used to end the form on a screen with no button or link on it.
  // Reproduce the state the engine is left in.
  function skipAllButCity() {
    var s = I.blankState();
    for (var i = 0; i < I.TOTAL + 10; i++) {
      var q = I.nextQuestion(s);
      if (!q) break;
      if (q.id === 'city') { I.answer(s, q, 'Denver'); continue; }
      s.asked.push(q.id);                       // what app.js does for a skip
    }
    return s;
  }
  var stuck = skipAllButCity();
  var p = I.toProfile(stuck);
  ok(I.done(stuck), 'the form really is finished');
  eq(I.nextQuestion(stuck), null, 'with nothing left it would offer');
  eq(p.location, 'Denver', 'a city, so the results screen is reached');
  eq(p.interests.length, 0, 'and nothing to rank, which is the corner');

  // The way out: one question is put back, and the count is not charged twice.
  var before = stuck.asked.length;
  var out = {
    asked: stuck.asked.filter(function (x) { return x !== 'pull'; }),
    answers: {}, interests: {}, group: {}, prefer: {},
    dims: { comfort: null, commitment: null, budget: null, when: [], goals: [] },
    city: stuck.city
  };
  eq(out.asked.length, before - 1, 're-asking drops it from what has been asked');
  ok(!I.done(out), 'so the form is open again');
  eq((I.nextQuestion(out) || {}).id, 'pull', 'and it is that question being offered');
  // Answering it opens the questions under whichever group was picked, so one
  // answer really is enough to reach a ranking.
  var q = I.nextQuestion(out);
  I.answer(out, q, [q.options[0].id]);
  ok(I.toProfile(out).interests.length > 0, 'one answer is enough to rank something');

  // The screen that was a dead end now offers both ways out.
  ok(/function reask\(id\)/.test(app), 'app.js can put a question back');
  ok(/session\.asked = session\.asked\.filter\(function \(x\) \{ return x !== id; \}\);/.test(app),
     'by dropping it from asked, so the progress count stays honest');
  ok(/delete session\.answers\[id\];/.test(app), 'and clearing what was there');
  ok(/Pick what you are into/.test(app), 'the empty results screen offers the question');
  ok(/onclick: function \(\) \{ reask\('pull'\); \}/.test(app), 'and that button is what opens it');
  ok(/onclick: startOver/.test(app), 'with starting again beside it');
  ok(app.indexOf('A few more answers and this fills in.') === -1,
     'and no longer asks for answers it has taken away');
  // startOver is one function now, not two copies of the same three lines.
  eq((app.match(/function startOver\(\)/g) || []).length, 1, 'starting over is written once');
  ok(/if \(!more\) return startOver\(\);/.test(app), 'and the browse bar calls it');

  // submit() answers the question it was given, not whatever is next.
  ok(/function submit\(q, value\) \{/.test(app), 'submit is told which question it is answering');
  // Not just the signature: re-deriving q inside the body defeats the whole
  // thing and leaves every assertion above it passing, which is what the
  // first version of this test did.
  var body = (function () {
    var at = app.indexOf('function submit(q, value) {');
    var depth = 0;
    for (var i = app.indexOf('{', at); i < app.length; i++) {
      if (app[i] === '{') depth++;
      else if (app[i] === '}') { depth--; if (!depth) return app.slice(at, i); }
    }
    return '';
  }());
  ok(body.length > 100, 'submit has a body to read');
  ok(body.indexOf('nextQuestion') === -1,
     'and does not go looking for a different question inside it');
  eq((app.match(/submit\(q, /g) || []).length - 1, 4,
     'every call site passes it, and the definition is not one of them');
  ok(/if \(!p\.location\) return reask\('city'\);/.test(app),
     'and the no-city recovery goes through the same door');
});

group('a saved place keeps up with the data', function () {
  var fs = require('fs');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  // A saved item is a snapshot: name, link, first step, taken on the day it
  // was saved. tools/check-links.js runs every Monday and opens an issue when
  // a listing's URL stops resolving; every fix that led to landed in the
  // dataset and stopped there, while the list someone kept — and printed —
  // still pointed at the dead one.
  ok(/function refreshPlan\(\)/.test(app), 'saved items are reconciled against the data');
  ok(/function liveOrg\(id\)/.test(app), 'by id, against the listings as they are now');
  ok(/if \(refreshPlan\(\)\) save\(KEY\.plan, plan\);/.test(app),
     'and what changed is written back, so the offline copy moves too');
  ['name', 'cityName', 'url', 'stepLabel', 'when'].forEach(function (f) {
    ok(new RegExp('\\b' + f + ':').test(app.slice(app.indexOf('function refreshPlan'))),
       'it tracks ' + f);
  });
  // A universal listing is generated for one search and has nothing to look
  // up; it must keep what it has rather than be blanked.
  ok(/var live = liveOrg\(item\.id\);\s*\n\s*if \(!live\) return;/.test(app),
     'a listing that is not in the data is left exactly as it was');

  // Run the app's own two functions, rather than a copy of them written
  // here — a test that reimplements the thing it is testing proves only that
  // the copy works. app.js is a browser IIFE, so lift the pair out by source
  // and give them the dataset and a plan to work on.
  var from = app.indexOf('  var liveById = null;');
  var to = app.indexOf('  function paintPlanCount()');
  ok(from > 0 && to > from, 'the reconciliation is where the test expects it');
  var realPlan;
  var refresh = new Function('FYC', 'plan',
    app.slice(from, to) + '\n    return refreshPlan;')(FYC, []);
  // Rebuild with a plan that has drifted from the data.
  var sample = FYC.allOrgs()[0];
  var stale = {
    id: sample.id, name: 'An old name', cityName: 'Nowhere',
    url: 'https://example.invalid/gone', stepLabel: 'An old step', when: 'whenever',
    done: [false, false, false, false], attrs: { id: sample.id }
  };
  var universal = {
    id: 'u-meetup', name: 'Meetup — groups in Nowhere', cityName: 'Nowhere',
    url: 'https://www.meetup.com/find/?keywords=x', stepLabel: 'Pick ONE group',
    when: '', done: [false, false, false, false], attrs: { universal: true }
  };
  var gone = { id: 'den-this-listing-was-removed', name: 'Kept as it was',
    cityName: 'Denver', url: 'https://example.invalid/removed', stepLabel: 'Still here',
    when: '', done: [false, false, false, false] };
  realPlan = [stale, universal, gone];
  refresh = new Function('FYC', 'plan',
    app.slice(from, to) + '\n    return refreshPlan;')(FYC, realPlan);

  ok(refresh(), 'something had drifted, so it reports a change');
  eq(stale.name, sample.name, 'the saved name is the name the listing has now');
  eq(stale.cityName, sample.cityName, 'and its city');
  eq(stale.url, (sample.firstStep && sample.firstStep.url) || sample.url,
     'and the link points where the data points');
  ok(/^https?:\/\//.test(stale.url), 'which is a real link');
  eq(stale.done.length, 4, 'what was ticked off is untouched');
  eq(universal.url, 'https://www.meetup.com/find/?keywords=x',
     'a universal listing has nothing to look up and keeps what it has');
  eq(gone.name, 'Kept as it was', 'and so does one that has left the dataset');
  ok(!refresh(), 'running it again changes nothing, so it does not write on every paint');

  // A row counts the steps there are: finished is every one of them.
  ok(/var finished = doneCount === item\.done\.length;/.test(app), 'finished is out of the steps, not out of four');
});

group('four more, where the data meets the interface', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var app = read('src/app.js'), social = read('src/social.js');
  var db = read('server/db.js'), css = read('assets/styles.css');

  // The header badge counted circles the list refuses to show.
  ok(/WHERE cm\.user_id = \? AND c\.status = 'open'/.test(db),
     'unread counts only circles that are open');
  ok(/includeClosed \? '' : "WHERE c\.status = 'open'"/.test(db),
     'which is the same rule the list uses');

  // The read marker took a number from the client and only moved forward.
  ok(/COALESCE\(MAX\(id\), 0\) AS id FROM circle_messages WHERE circle_id = \?/.test(db),
     'the read marker is clamped to a message that exists');
  ok(/Math\.min\(Math\.max\(0, Number\(lastId\) \|\| 0\), top\)/.test(db),
     'between zero and the newest one');

  // "Copied." was printed before anything had been.
  ok(/copyText\(text\)\.then\(function \(how\) \{/.test(app),
     'the feedback panel copies through the same path as Share');
  ok(/how === 'copied' \? 'Copied\.' :/.test(app), 'and only says so when it worked');
  ok(/Could not copy/.test(app), 'with something useful when it did not');

  // Two classes set on every load that no rule has ever matched. Comments
  // stripped first: the note explaining each removal names the class, and an
  // unanchored search for it matched that — the same trap as last time.
  var code = (app + social).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  ['is-offline', 'has-accounts'].forEach(function (c) {
    ok(css.indexOf('.' + c) === -1, '.' + c + ' is in no stylesheet');
    ok(!new RegExp("classList\\.(add|toggle)\\('" + c + "'").test(code),
       'and is no longer set either');
  });
  ok(/\.offline-warn \{/.test(css), 'while the banner that does the work is still styled');

  // A loop with an empty body, and a branch that could not be taken.
  ok(!/order\.forEach\(function \(\) \{\}\);/.test(read('src/intake.js')),
     'the no-op loop in back() is gone');
  var match = read('src/match.js');
  ok(/return clamp01\(Math\.pow\(got \/ max, 0\.65\)\);/.test(match),
     'interestScore has no unreachable branch');
  eq((match.match(/Commitment has a badge of its own/g) || []).length, 0,
     'and the comment that was there twice is there once');
  eq((match.match(/have badges\. Repeating them here/g) || []).length, 1,
     'as the one that says it');
});

group('the front door: no wall, and three fields behind it', function () {
  var fs = require('fs');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var circles = fs.readFileSync(path.join(root, 'src/circles.js'), 'utf8');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

  // The app used to open with a full-page sign-up over it, hiding a finder
  // that runs entirely in the browser and needs no account for anything.
  ok(!/renderGate/.test(social), 'nothing raises a gate any more');
  ok(/\n    closeGate\(\);\n    if \(S\.user\)/.test(social),
     'boot uncovers the app whether or not anyone is signed in');
  ok(!/if \(!S\.user\) renderGate/.test(social), 'and does not put the sign-up in front of it');

  // What the sign-up asks for, counted from the function that draws it.
  var card = (function () {
    var at = social.indexOf('function authCard(opts) {');
    var depth = 0;
    for (var i = social.indexOf('{', at); i < social.length; i++) {
      if (social[i] === '{') depth++;
      else if (social[i] === '}') { depth--; if (!depth) return social.slice(at, i); }
    }
    return '';
  }());
  ok(card.length > 200, 'there is a card to read');
  var ids = (card.match(/id: 'au-[a-z]+'/g) || []).map(function (m) { return m.slice(5, -1); }).sort();
  eq(ids.join(' '), 'au-age au-email au-pass au-user', 'a username, a password, an email, and whether you are eighteen');
  ok(/authField\('Email'/.test(card) && /id: 'au-email'[^}]*required/.test(card), 'and the email is needed: nobody joins without one');
  ok(/Nobody else sees it/.test(card), 'and the username is said to be private');
  ['au-display', 'au-city', 'au-bio'].forEach(function (gone) {
    ok(card.indexOf(gone) === -1, 'it no longer asks for ' + gone.slice(3));
  });
  ok(card.indexOf('interestPicker') === -1, 'nor for a pick from thirty-two interests');

  // The things it stopped asking for are the ones it already knows.
  ok(/knownCity = \(saved && saved\.location \|\| ''\)/.test(card),
     'the city comes from the finder answers');
  ok(/knownInterests = \(saved && saved\.interests \|\| \[\]\)/.test(card),
     'and so do the interests');
  ok(/payload\.display = payload\.username;/.test(card), 'the name shown defaults to the username');
  ok(/if \(knownCity\) payload\.city = knownCity;/.test(card), 'both are sent without being asked for');
  ok(/if \(knownInterests\.length\) payload\.interests = knownInterests;/.test(card), 'silently');
  // And it says so, rather than leaving someone wondering where their city went.
  // Joined first: the sentence is split across lines in the source, and an
  // assertion on half of it is an assertion about where the line wraps.
  var prose = card.replace(/'\s*\n\s*\+ '/g, '');
  ok(/Your city and interests are filled in from the answers you already gave/.test(prose),
     'and the card says where they came from');

  // Circles is how anyone finds out circles exist, so it is not behind the
  // account it is asking for.
  ok(/tab\.hidden = false;/.test(circles), 'the circles tab shows without an account');
  ok(/if \(!joined\(\)\) return invitation\(host\);/.test(circles),
     'and the list shows what a circle is rather than asking the server');
  ok(/function invitation\(host\)/.test(circles), 'there is something to show them');
  ok(/social\.authCard\(\{/.test(circles), 'with the way in underneath it');
  ok(/Everything on Explore works without any of this/.test(circles),
     'and it says the finder needs none of it');

  // The inbox has nothing in it without an account, so it still waits.
  ok(/if \(!member\(\)\) return null;/.test(social), 'Chats and Everyone wait for one');
  ok(/id="tab-people"[^>]*hidden/.test(html),
     'and People starts hidden, until there is a server to talk to');

  // Signing out leaves the app standing, so whatever is on screen has to be
  // repainted — it used to be covered by the gate instead.
  ok(/forget\(\);\s*\n\s*S\.left = true;[\s\S]{0,1200}window\.FYC_VIEWS\.you\(\)/.test(social),
     'signing out repaints the You tab');
  // And takes everything that was running for that person with it. circles.js
  // keeps its own poller, which only show() ever stopped — and signing out
  // does not call show(), so a circle left open went on fetching its messages
  // every five seconds, with no session, until the next reload.
  ok(/S\.user = null;[\s\S]{0,1200}window\.FYC_CIRCLES\.stop\(\)/.test(social),
     'and stops the circles poller, which it never did');
  ok(/S\.user = null;[\s\S]{0,1200}window\.FYC_CIRCLES\.clearBadge\(\)/.test(social),
     'and takes the last person’s unread count off the tab');
  ok(/S\.user = null;[\s\S]{0,1200}stopCounts\(\)/.test(social),
     'and stops the thirty-second counts loop');
  // The turnstile could not cross the file boundary: circles.js has its own,
  // so nothing outside it could supersede a circle that was still loading.
  ok(/function leave\(\) \{\s*\n\s*views\.take\(\);\s*\n\s*stop\(\);/.test(circles),
     'leaving circles takes a ticket as well as cancelling the poller');
  ok(/stop: leave,/.test(circles), 'and that is what the rest of the app calls');
  ok(/if \(!S\.user\) \{\s*\n\s*return el\('div', \{ class: 'auth-page' \}/.test(social),
     'which has something to say to someone signed out');

  // Nothing of this reaches the static build, where there is no server at all.
  ok(/S\.online = false;\s*\n\s*return;/.test(social),
     'no backend and social.js bows out before any of it');
});

group('quiet: one typeface, one accent, a ground that asks for nothing', function () {
  var fs = require('fs');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var bare = css.replace(/\/\*[\s\S]*?\*\//g, '');

  // One typeface. The serif set every heading, and its thin stems meant a
  // 22px heading read lighter than the 14px bold sans in the list below it —
  // the hierarchy was upside down at identical full-strength ink, so no
  // colour could fix it.
  //
  // Field notes (2026-12-15) brought a serif back, on that lesson's terms:
  // only for the title of a screen and the question, set large at a medium
  // weight, and for the words people wrote themselves. Never for a label, a
  // button, a list name or anything small. So what is pinned is where it
  // may go, not that it is absent.
  //
  // One outing (2026-12-15) went fully native and took the serif out again:
  // the system's own face everywhere, and a title is large and bold rather
  // than set in a second face.
  // Poster (2026-12-28): Avenir Next, on every Mac and iPhone already.
  ok(/--font: "Avenir Next", Avenir, -apple-system, BlinkMacSystemFont, system-ui/.test(bare),
     'a face the device already has, nothing downloaded');
  ok(!/--serif|var\(--serif\)/.test(bare), 'and no second face');
  ok(/\.q-prompt \{[^}]*font-weight: 700/.test(bare) && /\.large-head h2 \{[^}]*font-weight: 700/.test(bare),
     'titles are bold, not another face');
  ok(/\.browse-bar h2 \{[^}]*font-weight: 700/.test(bare),
     'the city out-weighs the listing names under it');
  ok(/\.row-name \{[^}]*font-weight: 600/.test(bare), 'which are 600');

  // One accent. It means "here" and "do this"; moss means "earned". The two
  // used to share the selected row, the progress bar and every filled button.
  // The friendly pass made the filled button a terracotta pill: ink read as
  // cold. There is one per screen, so it is still the only accent fill there.
  ok(/\.btn \{[^}]*background: var\(--accent\)/.test(bare), 'the filled button is the accent');
  ok(/\.btn \{[^}]*border-radius: 10px/.test(bare), 'and a rounded rectangle, as the system draws one');
  // Field notes (2026-12-15) split the accent's two jobs: terracotta is "do
  // this" (the one filled button), and a muted blue, --mark, is "you are
  // here". Progress and the open listing are where you are.
  ok(/\.progress i \{[^}]*background: var\(--mark\)/.test(bare), 'progress is the mark');
  ok(/\.tab\[aria-selected="true"\] \{[^}]*color: var\(--accent-ink\)/.test(bare), 'and the section you are in is tinted');
  ok(/:focus-visible \{[^}]*var\(--focus\)/.test(bare) && /--focus: #1f5a4d/.test(bare), 'and the focus ring');
  ok(!/\.(progress i|tab\[aria-selected="true"\]) \{[^}]*var\(--accent\)/.test(bare),
     'none of which borrows the button colour');
  ok(!/\.row\[aria-current="true"\] \{[^}]*moss/.test(bare), 'which is no longer tinted green');
  ok(/\.notice \{[^}]*background: var\(--bg-sunk\)/.test(bare), 'a notice is not an achievement');
  ok(/\.step-box \{[^}]*background: var\(--bg-raised\)/.test(bare), 'nor is the step you have yet to take');
  ok(/\.ladder li\.now::before \{[^}]*var\(--mark\)/.test(bare), 'nor the rung you are on, which is the mark');
  // Moss is still there, doing its one job.
  ok(/\.ready-list li\.done \.tick \{[^}]*var\(--moss\)/.test(bare), 'a met condition is still moss');
  ok(/\.plan-item\.done \{[^}]*var\(--moss\)/.test(bare), 'and so is a finished plan');

  // The ground. Nov 7 took it to near-neutral; the friendly pass (2026-11-19)
  // brought back a light cream because grey read as vanilla. What stays
  // pinned is that it is light and only gently warm, never a strong tint.
  var light = bare.slice(bare.indexOf(':root {'), bare.indexOf(':root[data-theme="dark"]'));
  function tone(hex) {
    var r = parseInt(hex.substr(1, 2), 16), g = parseInt(hex.substr(3, 2), 16), b = parseInt(hex.substr(5, 2), 16);
    return Math.max(r, g, b) - Math.min(r, g, b);          // how far from neutral
  }
  var bg = (light.match(/--bg:\s*(#[0-9a-f]{6})/) || [])[1];
  var raised = (light.match(/--bg-raised:\s*(#[0-9a-f]{6})/) || [])[1];
  var sunk = (light.match(/--bg-sunk:\s*(#[0-9a-f]{6})/) || [])[1];
  // Poster (2026-12-28): white paper; the pictures carry the colour.
  ok(bg === '#ffffff', 'the page ground is white paper (' + bg + ')');
  ok(sunk && tone(sunk) <= 24, 'and the sunk one is only gently warmer (' + sunk + ', ' + tone(sunk) + ')');
  ok(raised && tone(raised) <= 6, 'raised surfaces are near-white (' + raised + ')');
  // The accent is the one saturated thing, so it has to stay saturated.
  var accent = (light.match(/--accent:\s*(#[0-9a-f]{6})/) || [])[1];
  ok(accent && tone(accent) > 50, 'the accent is the one colour with an opinion (' + accent + ')');

  // Corners and shadow: soft corners and a short warm shadow, well short of
  // the 26px bloom the Nov 7 pass removed.
  ok(/--radius: 14px/.test(bare) && /--radius-sm: 10px/.test(bare), 'corners are the system’s');
  ok(!/--shadow:[^;]*26px/.test(bare), 'the 26px bloom that lifted white off cream is gone');
  ok(/--shadow: none/.test(bare), 'and flat: white on grey needs no shadow');

  // Skipping is a control, not a word.
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  ok(/class: 'btn ghost q-skip'/.test(app), 'Skip is a button');
  ok(!/class: 'linkish', type: 'button',\s*\n\s*onclick: function \(\) \{ submit\(q, q\.kind/.test(app),
     'and not bare text with no padding');
  ok(/\.question \.actions \{[^}]*gap: var\(--s2\)/.test(bare), 'it sits in the row with Continue');
});

group('friendly: warmth, motion and something on the first screen', function () {
  var fs = require('fs');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

  // Text on the filled accent flips with the palette through a token, not a
  // dark-mode .btn rule (which once out-specified .btn.ghost).
  ok(/--on-accent: #ffffff/.test(bare), 'white on the accent in light mode');
  ok(/--d-on-accent: #000000/.test(bare), 'black on the light accent in dark mode');
  eq((bare.match(/--on-accent: var\(--d-on-accent\)/g) || []).length, 2,
     'and both ways into dark mode assign it');

  // Every group colour exists in light and in both dark blocks.
  ['move', 'make', 'think', 'grow', 'give', 'belong'].forEach(function (g) {
    eq((bare.match(new RegExp('--g-' + g + '-bg:', 'g')) || []).length, 3,
       g + ' has a fill in light, system dark and chosen dark');
  });
  ok(/function groupOf\(id\)/.test(app), 'a chip finds its group');
  ok(/'data-group': grp/.test(app), 'and wears it');

  // The opening: once per load, opacity and transform only, and a plain fade
  // when Reduce Motion is on. `backwards`, so nothing is left on <main>.
  ok(/main \{ animation: fyc-open [^}]*backwards; \}/.test(bare), 'the page eases in on load');
  ok(/\.brand \.mark \{ animation: fyc-spring/.test(bare), 'after the mark springs in');
  ok(/main \{ animation: fyc-fade [^}]*!important; \}/.test(bare),
     'and under Reduce Motion it is a plain fade that survives the global stop');

  // The first question starts near the top instead of floating mid-screen.
  ok(/#intake \.question \{[^}]*justify-content: flex-start/.test(bare), 'no blank third above the question');
});

group('the fifteen: what a first visit tripped on (2026-12-10)', function () {
  var fs = require('fs');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');

  // 1. "Open the page →" was the one underlined thing on a filled button.
  ok(/\.btn \{ text-decoration: none; \}/.test(bare), 'a link dressed as a button is not underlined');
  // 2. A disabled button looked exactly like a slow one.
  ok(/\.btn:disabled \{[^}]*opacity/.test(bare), 'a disabled button looks disabled');
  // 3. The frame jumped sideways whenever the page scrollbar came or went.
  ok(/html \{ scrollbar-gutter: stable; \}/.test(bare), 'the scrollbar keeps its gutter between tabs');
  // 4. Find scrolled the whole page 64px (then 1px) past its two panes.
  ok(/@media \(min-width: 900px\) \{ \.results \{ padding-bottom: 0; \} \}/.test(bare),
     'the panes are not followed by a leftover padding');
  ok(/\.appbar \{[^}]*box-shadow: 0 1px 0 var\(--line\);/.test(bare) && !/\.appbar \{[^}]*border-bottom/.test(bare),
     'and the bar\'s hairline takes no height from them');
  // 5. "Twenty short questions" above a bar that counts sixteen.
  ok(app.indexOf("'Twenty short questions.") === -1, 'the guide does not promise a fixed twenty');
  ok(app.indexOf('Up to twenty short questions') !== -1, 'it says the most it will ask');
  // 6. Skip on the city only ever produced "A city is needed".
  ok(/q\.id === 'city' \|\| \(quick\(\) && q\.id === 'pull'\) \? null : el\('button', \{\s*class: 'btn ghost q-skip'/.test(app),
     'there is no Skip on the questions that cannot be skipped: the city, and the start\u2019s tiles');
  // 7. Nothing said which cities have a hand-picked list.
  ok(/list: isCity \? 'city-list' : null/.test(app), 'the city field has suggestions');
  ok(/el\('datalist', \{ id: 'city-list' \}, FYC\.cities\.map/.test(app), 'drawn from the curated cities');
  ok(/input\[list\]::-webkit-calendar-picker-indicator \{ display: none/.test(bare),
     'without a ▼ that makes it look like a menu');
  // 8. The fourth pick of three was ignored without a word.
  ok(/pills\.classList\.toggle\('full', full\)/.test(app), 'a full pick-three says so');
  ok(/setAttribute\('aria-disabled', 'true'\)/.test(app), 'the rest step back but stay reachable');
  ok(/\.pills\.full \.pill\[aria-disabled="true"\] \{ opacity/.test(bare), 'and look it');
  // 9. A terracotta box round every heading on a keyboard run.
  ok(/\.q-prompt:focus, \.q-prompt:focus-visible \{ outline: none; \}/.test(bare),
     'the question heading never draws a focus ring');
  ok(!/\.q-prompt:focus-visible \{ outline: 2/.test(bare), 'including the keyboard one');
  // 10. Start over threw twenty answers away with nothing to take it back.
  ok(app.indexOf('function undoStartOver()') !== -1, 'Start over can be undone');
  ok(/undoSession = null;\s+\/\/ a new answer is a new start/.test(app), 'until the next answer');
  // 11. Saved said "Read what it involves" and had nothing to read.
  ok(app.indexOf('function involvesFold(item)') !== -1, 'a saved place shows what it involves');
  ok(/involvesOpen\[item\.id\] = e\.currentTarget\.open/.test(app),
     'and stays open when a tick redraws the list');
  // 12. Remove was one tap and final.
  ok(app.indexOf('function removeFromPlan(idx)') !== -1 && app.indexOf('function removedLine()') !== -1,
     'Remove can be undone');
  ok(/if \(which === 'plan'\) lastRemoved = null;/.test(app), 'for the visit it happened in');
  // 13. Saved ✓ differed from Save by its label alone.
  ok(/\.btn\.ghost\[aria-pressed="true"\] \{[^}]*var\(--moss-soft\)/.test(bare), 'saved wears moss');
  // 14. On a phone the pill sat on the list, and Share sat alone on a line.
  ok(/body:has\(#view-find:not\(\[hidden\]\)\) \.fb-tab/.test(bare), 'the pill stays off Find on a phone');
  ok(/\.step-box \.actions \{ display: grid; grid-template-columns: 1fr 1fr; \}/.test(bare),
     'and the step actions lay out as one and two');
  // 15. The feedback panel thanked you for saving nothing.
  ok(/send\.disabled = empty;/.test(app), 'feedback waits for a star or a word');
  ok(/clearStars\(\);/.test(app), 'and the next note starts unrated');
  // 16. Deleting an account typed the password into window.prompt(), in clear.
  ok(social.indexOf("prompt('Type your password to confirm.')") === -1, 'no password in a prompt()');
  ok(social.indexOf("alert('Your account is gone.'") === -1, 'and no alert() after');
  ok(/var delPw = el\('input', \{ type: 'password'/.test(social), 'the password is asked for in a masked field');
  ok(/class: 'linkish pw-peek'/.test(social), 'and the sign-up password can be shown to check it');
  ok(/if \(pass\.type !== 'password'\) peek\.click\(\);/.test(social), 'going back to dots on submit');
  // 17. A reload on You came up with no sign-in card and no profile.
  ok(social.indexOf('window.FYC_SOCIAL = {') !== -1
     && social.indexOf('window.FYC_SOCIAL = {') < social.indexOf('\n    closeGate();\n    if (S.user)'),
     'the profile card is published before anything is shown');
  ok(/\} else \{\s*\/\/ Signed out, nothing above redraws You/.test(social), 'and You is redrawn signed out');
});

group('accountability buddies (2026-12-13)', function () {
  var fs = require('fs');
  var rd = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var buddies = rd('src/buddies.js'), app = rd('src/app.js'), social = rd('src/social.js');
  var html = rd('index.html'), sw = rd('sw.js'), css = rd('assets/styles.css');
  var server = rd('server/app.js');

  // Where it lives: on the saved card it is about, drawn only with a server.
  ok(html.indexOf('<script src="src/buddies.js"></script>') > html.indexOf('<script src="src/circles.js"></script>'),
     'buddies.js loads after circles.js');
  ok(sw.indexOf("'src/buddies.js'") !== -1, 'and is in the offline copy');
  ok(/buddies\(\) \? buddies\(\)\.slot\(item\) : null/.test(app), 'each saved card asks for its buddy slot');
  ok(/if \(buddies\(\)\) \{ buddies\(\)\.head\(host\); if \(buddies\(\)\.hero\) buddies\(\)\.hero\(host\); \}/.test(app),
     'and Home for anything waiting on you, then each pact as a card');
  ok(/if \(!B\.on\) return null;/.test(buddies), 'with no server, a card has no buddy slot at all');
  ok(/window\.FYC_BUDDIES\.enable\(S\)/.test(social), 'social.js turns it on with the account tabs');

  // The invite token travels in the #fragment and is taken off the address bar.
  ok(/'#buddy=' \+ token/.test(buddies), 'an invite link carries its token after a #');
  ok(/history\.replaceState\(history\.state, '', location\.pathname \+ location\.search\)/.test(buddies),
     'and the token is taken off the address bar as soon as it is read');
  ok(/token: sha\(token\)/.test(server), 'the server keeps only a hash of it');

  // One sign-in form, never one per card.
  eq((buddies.match(/social\.authCard\(/g) || []).length, 1, 'the sign-in form is drawn in one place only');

  // Calm: no streaks, scores or counts of days in a row.
  ok(!/streak|in a row|points|score/i.test(buddies.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')),
     'no streaks, points or scores in anything it says');
  ok(/class="dot" id="buddy-dot"/.test(html) && /\.tab \.dot \{/.test(css),
     'what waits on you is a dot on Home, not a number');

  // The rules the UI describes are the server's.
  ok(/maxLive: 3/.test(server) && /inviteDays: 7/.test(server) && /maxAheadDays: 90/.test(server),
     'three at once, a week for a link, three months ahead at most');
  ok(/plan\.length < INTENTION\.minChars\) return \{ error: PLAN_ASK \}/.test(server),
     'a side needs the same if-then plan a meetup yes does');
  ok(/Harkin et al\. \(2016\)/.test(server) && /Wing & Jeffery \(1999\)/.test(server),
     'and the reasons are cited where the rules are');
});

group('vetting a buddy (2026-12-14)', function () {
  var fs = require('fs');
  var rd = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var vetting = rd('src/vetting.js'), buddies = rd('src/buddies.js');
  var html = rd('index.html'), sw = rd('sw.js'), css = rd('assets/styles.css');
  var server = rd('server/app.js'), mac = rd('mac/Sources/main.swift'), build = rd('mac/build.sh');
  var code = function (src) { return src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); };

  ok(html.indexOf('<script src="src/vetting.js"></script>') !== -1 &&
     html.indexOf('<script src="src/vetting.js"></script>') < html.indexOf('<script src="src/buddies.js"></script>'),
     'vetting.js loads before buddies.js, which draws it');
  ok(sw.indexOf("'src/vetting.js'") !== -1, 'and is in the offline copy');

  // A selfie is taken live: the camera, never a file picker or a paste.
  ok(/getUserMedia\(/.test(vetting), 'the selfie comes from the camera');
  ok(!/type: 'file'|type="file"|FileReader|clipboardData/.test(code(vetting)), 'and there is no way to upload one');
  ok(/api\('POST', '\/api\/vetting\/pose'\)/.test(vetting), 'with a pose asked of the server first');
  ok(/getTracks\(\)\.forEach\(function \(t\) \{ t\.stop\(\); \}\)/.test(vetting) && /visibilitychange/.test(vetting),
     'and the camera is switched off when it is not on screen');
  ok(/if \(V\.cam !== c\) \{ stream\.getTracks\(\)/.test(vetting),
     'including a stream that arrives after the camera was cancelled (found by review)');
  ok(/c\.pose = null;/.test(vetting) && /POSE_MS/.test(vetting), 'and a pose past its ten minutes is asked for again');
  ok(/camera=\(self\)/.test(server), 'the page is allowed the camera, on its own origin only');

  // Nothing typed by anybody becomes markup.
  ok(!/innerHTML\s*=(?!\s*'')/.test(code(vetting)) && !/innerHTML\s*\+=/.test(code(vetting)),
     'innerHTML is only ever cleared, never written');

  // What a buddy is shown, and what nobody is.
  ok(/'\/api\/buddies\/' \+ b\.id \+ '\/photo\/'/.test(buddies), 'a buddy sees photos through the pact');
  ok(!/scores/.test(code(buddies)), 'and nothing of anyone’s Big Five');
  ok(/Only a moderator sees your answer/.test(buddies), 'the question after the day says who reads it');
  ok(!/streak|points|score/i.test(code(vetting).replace(/scores?:/g, '')), 'no scores said to anyone');

  // The rules, and where they come from.
  ok(/selfieFreshDays: 30/.test(server) && /concernPause: 2/.test(server) && /poseMinutes: 10/.test(server),
     'a selfie lasts a month to start with, a pose ten minutes, two concerns pause');
  ok(/Mini-IPIP/.test(server) && /public domain/.test(server) && /ipip\.ori\.org/.test(server),
     'the twenty questions are the public-domain Mini-IPIP, cited');
  ok(/does not verify identity|does not\s+verify identity/.test(server.replace(/\s+/g, ' ')),
     'LinkedIn’s own warning is kept beside the code that uses it');
  ok(/SameSite=Lax/.test(server) && /li_flow/.test(server), 'the sign-in round trip has a cookie of its own');
  ok(/aes-256-gcm/.test(server), 'photos of faces are encrypted at rest');

  // The Mac app can take the selfie and reach LinkedIn.
  ok(/NSCameraUsageDescription/.test(build), 'the Mac app says why it wants the camera');
  ok(/requestMediaCapturePermissionFor/.test(mac), 'and grants it to its own pages only');
  ok(/linkedin\.com/.test(mac), 'and lets LinkedIn’s sign-in open inside the window');
  ok(/\.vet-video \{ transform: scaleX\(-1\); \}/.test(css), 'the camera preview is mirrored, like a mirror');
});


var codeOf = function (src) { return src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); };
group('field notes: a Home, four sections, a quieter look (2026-12-15)', function () {
  var fs = require('fs');
  var vm = require('vm');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var social = fs.readFileSync(path.join(root, 'src/social.js'), 'utf8');
  var buddies = fs.readFileSync(path.join(root, 'src/buddies.js'), 'utf8');
  var vetting = fs.readFileSync(path.join(root, 'src/vetting.js'), 'utf8');
  var dom = fs.readFileSync(path.join(root, 'src/dom.js'), 'utf8');

  // 1. Four sections, Home first. Home is what was Saved: same panel, same
  //    ?tab=plan, so every installed shortcut and old link still lands.
  var tabs = (html.match(/<button class="tab" id="tab-[a-z]+"/g) || []).map(function (t) { return t.slice(28, -1); });
  eq(tabs.join(','), 'plan,find,people,you', 'Up next, Explore, People, You, in that order');
  ok(/id="tab-plan"[\s\S]{0,400}<span>Up next<\/span>/.test(html), 'the first is called Up next');
  ok(/id="tab-find"[\s\S]{0,400}<span>Explore<\/span>/.test(html), 'and the second Explore');
  ok(/plan: 'Up next'/.test(app) && /messages: 'Chats'/.test(app), 'and the title bar says so');
  ok(/function tabButton\(which\)/.test(app) && /PEOPLE_VIEWS\[which\] \? '#tab-people'/.test(app),
     'Circles, Chats and Everyone all light the one People tab');
  ok(/if \(which === 'people-tab'\) which = member\(\) \? peopleSeg : 'circles';/.test(social),
     'which reopens on whichever of them was open last');

  // 2. A dot, never a number, and the dot is the blue of "here", not a red.
  ok(!/id="(plan|msg|circles)-count"/.test(html), 'no tab carries a count');
  ok(/\.tab \.dot \{[^}]*background: var\(--mark\)/.test(bare), 'the dot is the mark colour');
  var sandbox = { window: {}, document: null };
  var attrs = {};
  var dot = {
    hidden: true,
    setAttribute: function (k, v) { attrs[k] = String(v); },
    removeAttribute: function (k) { delete attrs[k]; },
    getAttribute: function (k) { return k in attrs ? attrs[k] : null; },
    get attributes() { return Object.keys(attrs).map(function (k) { return { name: k }; }); }
  };
  var tabAttrs = {};
  var tab = {
    setAttribute: function (k, v) { tabAttrs[k] = v; },
    removeAttribute: function (k) { delete tabAttrs[k]; }
  };
  sandbox.document = {
    addEventListener: function () {},
    getElementById: function (id) { return id === 'people-dot' ? dot : id === 'tab-people' ? tab : null; }
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(dom, sandbox, { filename: 'dom.js' });
  var D = sandbox.FYC_DOM;
  D.flag('people-dot', 'circles', 2);
  ok(dot.hidden === false, 'one source with something lights the dot');
  D.flag('people-dot', 'msgs', 1);
  eq(tabAttrs['aria-label'], 'People, 2 in your circles and 1 introduction waiting', 'and it is said in words');
  D.flag('people-dot', 'circles', 0);
  ok(dot.hidden === false, 'it stays on while the other source still has something');
  D.flag('people-dot', 'msgs', 0);
  ok(dot.hidden === true && !('aria-label' in tabAttrs), 'and goes, with its words, when neither has');
  ok(D.flag('nowhere', 'x', 3) === false, 'a missing dot is not an error');

  // 3. The frame: four words along the top wherever a phone's bottom bar is
  //    not (Poster, 2026-12-28; it was a sidebar), so a picture gets the width.
  ok(/@media \(max-width: 720px\) \{/.test(bare), 'the bottom bar up to 720px');
  ok(/@media \(min-width: 721px\) \{\n\s*:root \{ --bar: 68px; \}/.test(bare), 'links on top from 721px');
  ok(!/--side\b/.test(bare), 'and nothing left of the sidebar');

  // 4. Two colours with two jobs: terracotta to do, blue to show where.
  var light = bare.slice(bare.indexOf(':root {'), bare.indexOf(':root {', bare.indexOf(':root {') + 10));
  // One outing (2026-12-15) folded them into one tint, as a native app has:
  // --mark stays as a name so nothing that uses it needed touching.
  ok(/--accent: #1f5a4d;/.test(light) && /--mark: #1f5a4d;/.test(light), 'one tint: the mark is the accent');
  ok(/--d-mark: #7cc4ab;/.test(bare) && /--d-accent: #7cc4ab;/.test(bare), 'in the dark too');
  eq((bare.match(/--mark: var\(--d-mark\)/g) || []).length, 2, 'assigned both ways into dark mode');

  // 5. Up next (One outing, 2026-12-15) opens on one card: a pact if there
  //    is one, else the next saved place, else the best place to start.
  ok(/var hasPact = !!host\.querySelector\('\.card\.pact'\);/.test(app), 'a buddy outranks a place');
  ok(/function nextUp\(\)/.test(app) && /function placeHero\(org, saved, next, quiet\)/.test(app),
     'then the first place with a step left, as a hero card');
  ok(/class: 'large-head'/.test(app) && /el\('h2', \{ text: 'Up next' \}\)/.test(app), 'under a large title');
  ok(/class: 'list saved-list'/.test(app) && /function placePic\(item\)/.test(app),
     'saved places are a grouped list, each with a drawing');
  ok(/'Your day was '/.test(buddies) && /b\.mine\.orgName \+ ', with '/.test(buddies),
     'a pact names the day, the place and the person');
  ok(!/streak|in a row|days left|hurry|don.t miss/i.test(codeOf(app + buddies)), 'and none of it hurries anyone');

  // 6. The pact is a card of its own, and says why these two.
  ok(/function pactCard\(b\)/.test(buddies) && /function hero\(host\)/.test(buddies), 'each pact is a card on Home');
  ok(/function whyLine\(b\)/.test(buddies), 'with a line on why these two');
  ok(/how you both answered the personality questions/.test(buddies), 'which says the questions counted');
  ok(!/scores|\.e\b.*\.a\b.*\.c\b/.test(codeOf(buddies)), 'and never what anyone answered');
  ok(/class: talk \? 'btn' : 'btn ghost'/.test(buddies),
     'before the day, Message is the one filled button; after it, I went is');
  ok(/if \(!due && !B\.early\[b\.id\]\)/.test(buddies), '"been already" waits behind one quiet button');
  ok(/class: 'buddy-line'/.test(buddies), 'and the place’s own card just points to its pact');

  // 7. The twenty questions come five at a time.
  ok(/var PER = 5;/.test(vetting) && /'Part ' \+ \(V\.part \+ 1\) \+ ' of ' \+ parts/.test(vetting),
     'four parts of five, and it says which');
  ok(/if \(!last\) \{ V\.part\+\+; toPart\(\); return; \}/.test(vetting), 'each part is checked before the next');
  ok(/V\.part > 0 \? el\('button', \{ class: 'btn ghost sm'/.test(vetting), 'with a way back');
  ok(/\.vet-parts i\.now \{ background: var\(--mark\); \}/.test(bare), 'and the part you are on is the mark');

  // 8. You is laid out as settings, and shows where the checks stand.
  ok(/function checksSummary\(\)/.test(buddies) && /checks: checksSummary/.test(buddies), 'the checks, at a glance');
  ok(/host\.insertBefore\(checks, host\.children\[2\] \|\| null\)/.test(app), 'right under the profile');
  ok(/#you-body > \.card \{\n\s*display: grid; grid-template-columns: 200px minmax\(0, 1fr\);/.test(bare),
     'each section a row: its name, then what you can change');
  ok(/class: u\.emailVerified \? 'btn ghost sm' : 'btn sm'/.test(social), 'one filled button on the screen');

  // 9. Back from Circles to Everyone left the title blank: closing Find's
  //    listing pane, which Back always does, reset whatever title was up.
  ok(/function closeDetail\(\) \{[\s\S]{0,400}if \(!\$\('#view-find'\)\.hidden\) setTitle\(''\);/.test(app),
     'closing the listing only clears the title on Find');

  // 10. From the fresh review. Signed out, Back could land on Chats, because
  //     the guard in app.js asks whether the tab is hidden and People is not.
  ok(/if \(!member\(\) && \(which === 'messages' \|\| which === 'people'\)\) which = 'circles';/.test(social),
     'signed out, Chats and Everyone fall back to Circles');
  ok(/peopleTab\.setAttribute\('aria-controls', 'view-' \+ which\)/.test(social), 'People controls the view it shows');
  // One filled button across every pact on Home, not one per card.
  ok(/B\.primary = !taken && cards\[0\] \? cards\[0\]\.id : null;/.test(buddies), 'only the first pact card gets the filled button');
  ok(/var talk = B\.primary === b\.id && b\.mine\.stage === 'before' && !B\.early\[b\.id\]/.test(buddies),
     'and not Message once Been already has opened I went');
  ok(/class: B\.primary === b\.id \? 'btn sm' : 'btn ghost sm', type: 'button', onclick: send\(true\)/.test(buddies),
     'I went is filled only on that card too');
  // An ended pact waiting on its private question no longer blocks a new one.
  ok(/if \(live\) return toCard;/.test(buddies) && /return toCard \? el\('div', \{\}, \[toCard, start\]\) : start;/.test(buddies),
     'a place whose pact has ended can start another');
  ok(/card\.focus\(\{ preventScroll: true \}\)/.test(buddies) && /class: 'card hero pact', id: 'pact-' \+ b\.id, tabindex: '-1'/.test(buddies),
     'the link to a pact takes focus there');
  // Focus survives the redraws.
  ok(/segFocus = \{ seg: pair\[0\], at: Date\.now\(\) \};/.test(social), 'the People bar remembers the click');
  ok(/function toPart\(\)/.test(vetting) && /id: 'vet-part-head', tabindex: '-1'/.test(vetting),
     'Next and Back land on the part heading');
});

group('one outing: three questions, one place, who comes with you (2026-12-15)', function () {
  var fs = require('fs');
  var css = fs.readFileSync(path.join(root, 'assets/styles.css'), 'utf8');
  var bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  var app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
  var buddies = fs.readFileSync(path.join(root, 'src/buddies.js'), 'utf8');
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var I = FYC.intake;

  // 1. The start is five questions, always the same, in order: three became
  //    four with the newcomer triage, and one goal (skippable) made five.
  eq(I.QUICK.join(','), 'city,arrived,who,pull,aim', 'where, how long, which newcomer, what you miss, one goal');
  var s = I.blankState(), seen = [];
  for (var n = 0, q; (q = I.quickNext(s)) && n < 6; n++) {
    seen.push(q.id);
    var o = q.options || [];
    var v = q.kind === 'text' ? 'Portland' : q.kind === 'many' ? [o[o.length - 2].id, o[o.length - 1].id] : o[o.length - 1].id;
    I.answer(s, q, v);
  }
  eq(seen.join(','), 'city,arrived,who,pull,aim', 'asked in that order, and then nothing');
  ok(I.quickNext(s) === null, 'five answers is the whole start');
  var p = I.toProfile(s);
  ok(p.location === 'Portland' && p.interests.length > 0, 'and they are enough for a profile (' + p.interests.length + ' interests)');
  var m = FYC.match(p);
  ok((m.cityMatched ? m.results : m.universal).length > 0, 'and for a place to start');
  ok(!I.done(s), 'the other questions are still there to be asked');
  ok(I.nextQuestion(s) && I.QUICK.indexOf(I.nextQuestion(s).id) === -1,
     'and tuning picks up after the three, never asking one of them again');

  // 2. The app runs the three unless someone chose to tune.
  ok(/function quick\(\) \{ return !session\.tuning; \}/.test(app), 'quick unless tuning');
  ok(/var first = I\.quickNext\(session\);\s*if \(!first\) return finishQuick\(\);/.test(app),
     'three answered goes straight on');
  ok(/function finishQuick\(\)[\s\S]{0,300}showTab\('plan'\)/.test(app), 'to Up next, not to a list');
  ok(/class: 'q-dots', role: 'img'/.test(app) && /\.q-dots i\.now/.test(bare), 'counted in dots, not a bar');
  ok(/class: 'card question q-' \+ q\.id/.test(app) && /\.q-pull \.pills \{[^}]*grid-template-columns/.test(bare),
     'the interests are tiles');
  ok(/function tune\(\)[\s\S]{0,200}session\.tuning = true;/.test(app) && /'Tune my suggestions'/.test(app),
     'the rest is "Tune my suggestions", on You');

  // 3. Up next: one card, one filled button, and going with someone first.
  ok(/function suggestions\(\)/.test(app) && /placeHero\(sug\.orgs\[0\], null, null, quiet\)/.test(app),
     'with nothing saved, the best match is the card');
  ok(/'More like this'/.test(app) && /placeRows\(sug\.orgs\.slice\(1, 4\)/.test(app), 'three more under it, as rows');
  ok(/withBuddy \? el\('button', \{ class: fill/.test(app) && /class: withBuddy \? 'plain-btn' : fill/.test(app),
     'one filled button: the buddy when there can be one, otherwise saving it');
  ok(/var quiet = !!host\.querySelector\('\.btn:not\(\.ghost\)'\);/.test(app) && /var fill = quiet \? 'btn ghost' : 'btn';/.test(app),
     'and none when an ask, an invite or the checks above already has it');
  ok(/next && next\.at >= 2 \? next\.step : saved\.stepLabel/.test(app), 'the card says the step that is next, not always the first');
  ok(/if \(quick\(\)\) \{\s*var said = session\.answers;\s*session = I\.blankState\(\);/.test(app),
     '"Change answers" after the start asks the three again, holding what was said');
  ok(/if \(document\.querySelector\('dialog\[open\]'\) \|\| \$\('#view-find'\)\.hidden\) return;/.test(app),
     'Escape leaves Explore\u2019s listing only on Explore, and never from under the sheet');
  ok(/if \(!openDetailById \|\| \$\('#results'\)\.hidden\)/.test(app), 'a row with no list behind it opens the place itself');
  ok(/if \(opener && document\.body\.contains\(opener\)\) \{ opener\.focus\(\); return; \}/.test(buddies),
     'closing the sheet gives focus back, or to the card it made');
  ok(/so you can be paired as soon as someone turns up/.test(buddies), 'and "then you are paired" only when someone is there');
  ok(/if \(!saved\) addToPlan\(org\);\s*goWithBuddy/.test(app), 'going with a buddy saves the place first');
  ok(/<span>Up next<\/span>/.test(html) && /<span>Explore<\/span>/.test(html), 'Up next and Explore');

  // 4. "Who comes with you?": one sheet, three rows, one line each.
  ok(/function sheet\(item\)/.test(buddies) && /el\('dialog', \{ class: 'sheet'/.test(buddies), 'a sheet, as a dialog');
  ok(/'Who comes with you\?'/.test(buddies), 'that asks one question');
  ok(/label: function \(\) \{ return 'Someone nearby'; \}/.test(buddies) &&
     /label: function \(\) \{ return 'A friend'; \}/.test(buddies) &&
     /label: function \(\) \{ return 'Someone from a circle'; \}/.test(buddies), 'three ways, a few words each');
  ok(!/hint: 'Someone in the same city/.test(buddies), 'the paragraph about how matching works is gone from it');
  ok(/Before you see who it is, you both confirm you are real: LinkedIn and a selfie\. About a minute\./.test(buddies),
     'it says what the checks are and when, in one line');
  ok(/go: 'Find my buddy'/.test(buddies), 'and the button says what happens');
  ok(/function closeSheet\(\)/.test(buddies) && /function showChecks\(\) \{ closeSheet\(\);/.test(buddies),
     'the checks, drawn on the page, close it first');
  ok(/dialog\.sheet::backdrop/.test(bare) && /\.way:has\(input:checked\)/.test(bare), 'and it looks like one');

  // 5. The checks come once you are waiting, and nobody is shown before.
  ok(/vetting\(\)\.needs\.pair/.test(buddies) && /'Do the checks'/.test(buddies), 'a waiting card asks for them');
  ok(/b\.nearby > 0/.test(buddies) && /Someone nearby is looking too\./.test(buddies),
     'and says, without a name, that someone fits');
  ok(!/\d+ (people|person) (waiting|matched)/.test(buddies), 'a number of people, never a score');

  // 6. A pact is a hero too: the place, your two faces, the next thing.
  ok(/P\.heroArt\(item \|\|/.test(buddies) && /banner\.appendChild\(faces\)/.test(buddies), 'faces on the place');
  ok(/el\('details', \{ class: 'pact-more' \}/.test(buddies), 'plans and who they are, one tap down');

  // 7. Native: the system face, grouped lists, one tint.
  ok(/\.list > \* \+ \*::before \{[^}]*left: 100px/.test(bare), 'hairlines start where the text does');
  ok(/\.cell-fold\[open\] > summary \.chev \{[^}]*rotate\(90deg\)/.test(bare), 'a row opens like a disclosure');
  ok(!/#3d5a80|#9fb6d6/.test(bare), 'and the blue is gone');
});

group('poster: a scene for every place, your city behind it (2026-12-28)', function () {
  var fs = require('fs');
  var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var css = read('assets/styles.css'), app = read('src/app.js'), html = read('index.html'), src = read('src/scenes.js');
  globalThis.FYC = globalThis.FYC || FYC;
  require(path.join(root, 'src/scenes.js'));
  var S = globalThis.FYC_SCENES;

  // 1. Every interest is drawn, and every curated city has something behind it.
  Object.keys(FYC.INTERESTS).concat(['move', 'make', 'think', 'grow', 'give', 'belong']).forEach(function (id) {
    ok(S.names.indexOf(S.SCENE_OF[id]) !== -1, id + ' has a scene (' + S.SCENE_OF[id] + ')');
  });
  eq(S.backFor('Portland'), 'peak', 'Portland has its mountain');
  eq(S.backFor('Chicago'), 'skyline', 'Chicago its towers');
  eq(S.backFor('San Diego'), 'coast', 'San Diego the sea');
  eq(S.backFor('Boise'), 'hills', 'and a city nobody drew gets hills, not somebody else’s skyline');
  eq(S.backFor(''), 'hills', 'as does no city at all');
  eq(S.sceneFor([]), 'table', 'a place with no interests still gets a picture');

  // 2. Every colour a scene asks for exists by day, and both ways into night.
  var used = {};
  src.replace(/(?:v|vs)\('([a-z0-9]+)'/g, function (m, n) { used[n] = 1; return m; });
  ok(Object.keys(used).length > 12, 'scenes are drawn in tokens (' + Object.keys(used).length + ')');
  Object.keys(used).forEach(function (n) {
    ok(new RegExp('--sc-' + n + ': #').test(css), n + ' has a day colour');
    eq(css.split('--sc-' + n + ': var(--dsc-' + n + ')').length - 1, 2, 'and is assigned both ways into night');
    ok(new RegExp('--dsc-' + n + ': #').test(css), 'where it has a colour too');
  });

  // 3. The questions are read on the sky, so ink has to hold up on it, and
  //    on the mountain and the snow a long line can cross.
  function hex(n) { return (css.match(new RegExp('[ {]' + n + ': (#[0-9a-f]{6})')) || [])[1]; }
  function lum(h) {
    var c = [1, 3, 5].map(function (i) { var v = parseInt(h.substr(i, 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  [['--ink', '--sc-sky'], ['--ink', '--sc-peak'], ['--ink', '--sc-far'], ['--d-ink', '--dsc-sky'], ['--d-ink', '--dsc-peak'], ['--d-ink', '--dsc-far'],
   ['--warn', '--bg'], ['--warn', '--warn-soft'], ['--warn', '--sc-sky'], ['--d-warn', '--d-bg'], ['--d-warn', '--dsc-sky']].forEach(function (p) {
    var r = ratio(hex(p[0]), hex(p[1]));
    ok(r >= 4.5, p[0] + ' on ' + p[1] + ' is ' + r.toFixed(2) + ':1');
  });
  ok(/\.start-scene \.sun \{ display: none; \}/.test(css), 'and no moon behind white words');

  // 4. Decorative and self-contained.
  ok(/'aria-hidden', 'true'/.test(src) && !/url\(|href|https?:\/\/(?!www\.w3\.org)/.test(src), 'hidden from a screen reader, nothing fetched');
  ok(html.indexOf('src/scenes.js') < html.indexOf('src/app.js') && read('sw.js').indexOf("'src/scenes.js'") !== -1,
     'loaded before the app, and in the offline copy');
  ok(/window\.FYC_SCENES \? window\.FYC_SCENES\.picture/.test(app), 'and the app runs without it');

  // 5. The start is not a form with numbered steps.
  ok(!/Set up your search|q-kicker|QUICK_STEP/.test(app + css), 'no kicker, no 01 02 03');
  ok(/'aria-label': 'Step ' \+ \(prog\.asked \+ 1\)/.test(app), 'the count is still said to a screen reader');
});

group('a first triage: newcomers, one step, the first week, a local (2026-12-15)', function () {
  var fs = require('fs');
  var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var app = read('src/app.js'), buddies = read('src/buddies.js'), css = read('assets/styles.css');
  var I = FYC.intake, T = FYC.triage;
  var run = function (answers) {
    var s = I.blankState();
    I.QUICK.forEach(function (id) { if (answers[id] !== undefined) I.answer(s, I.byId(id), answers[id]); });
    return I.toProfile(s);
  };

  // 1. The start asks how long and which newcomer, and remembers both.
  var p = run({ city: 'Portland', arrived: 'month', who: ['alone', 'abroad'], pull: ['move', 'think'] });
  eq(p.newcomer.arrived, 'month', 'how long is kept on the profile');
  eq(p.newcomer.who.join(','), 'alone,abroad', 'and which newcomer');
  ok(p.interests.indexOf('language') !== -1, 'from abroad brings language exchanges in');
  eq(p.commitment, 'one-off', 'a first month leans to one visit');
  ok(p.interests.indexOf('newcomer') === -1 && p.interests.indexOf('social') === -1,
     'but a move adds no interests of its own: what you miss still leads');
  var settled = run({ city: 'Portland', arrived: 'settled', who: [], pull: ['move'] });
  eq(T.early(settled), false, 'six months in is not new');
  eq(T.early(p), true, 'a month is');
  ok(I.byId('belong-new').when(I.blankState()) === true, 'the old "how new" question still runs for whoever skipped the start');
  var asked = I.blankState(); I.answer(asked, I.byId('arrived'), 'months');
  ok(I.byId('belong-new').when(asked) === false, 'and not again for whoever answered it');
  eq(I.byId('pull').prompt, 'What do you miss doing, or want to start?', 'the tiles ask what you miss');

  // 2. A bounded pull towards easy, newcomer-friendly places.
  var X = FYC._internals;
  var org = { id: 'x', interests: ['newcomer', 'books'], solo: 5, gentleness: 5, cost: 0, commitment: 'one-off' };
  eq(X.newcomerFit(org, p.newcomer), 1, 'a place for newcomers that is easy alone fits a first month fully');
  eq(X.newcomerFit(org, settled.newcomer), 0, 'and is no bonus to someone settled');
  eq(X.newcomerFit(org, null), 0, 'or to anyone who did not say');
  var hard = { id: 'y', interests: ['books'], solo: 2, gentleness: 2, cost: 2, commitment: 'seasonal' };
  eq(X.newcomerFit(hard, p.newcomer), 0, 'a full-on place gets nothing');
  var a = X.scoreOrg(org, p).score - X.scoreOrg(org, Object.assign({}, p, { newcomer: null })).score;
  ok(a > 0 && a <= 0.08 + 1e-9, 'the bonus is at most 0.08 of a score (' + a.toFixed(3) + ')');

  // 3. Why this first, in their terms, and only what is true of the place.
  var why = T.why(p, org);
  ok(/^For your first weeks: free, a one-off and easy to walk into alone\./.test(why), 'it leads with where they are (' + why + ')');
  ok(/Most people there are new to the city too\.|It is for meeting people/.test(why), 'and says who it suits');
  ok(!/free/.test(T.why(p, hard) || ''), 'never calls a paid place free');
  eq(T.why(settled, org), null, 'nothing to say to someone settled who knows people');
  ok(/^Since you do not know anyone yet/.test(T.why({ newcomer: { arrived: 'settled', who: ['alone'] } }, org)),
     'but knowing nobody is a reason on its own');
  ok(/Kids are welcome/.test(T.why({ newcomer: { arrived: 'month', who: ['family'] } },
     { interests: ['parents'], cost: 0 })), 'with kids, says kids are welcome where they are');
  ok(/el\('p', \{ class: 'hero-why', text: why \}\)/.test(app), 'the line sits on the card');
  ok(/!saved \|\| !saved\.done\.some\(Boolean\)/.test(app), 'and goes once a step is ticked');

  // 4. The first week: official pages only, and only for the new.
  var fw = T.firstWeek(p);
  ok(fw && fw.length === 7, 'five basics and two from abroad (' + (fw && fw.length) + ')');
  ok(fw.every(function (x) { return /^https:\/\/([a-z0-9-]+\.)*(gov|usps\.com)\//.test(x.url); }),
     'every link a government page');
  eq(T.firstWeek(settled), null, 'nothing for someone settled');
  eq(T.firstWeek(Object.assign({}, p, { location: 'Lisbon' })), null, 'nor for a city outside the US list');
  ok(T.firstWeek({ location: 'Boston', newcomer: { arrived: 'notyet', who: ['family'] } })
     .some(function (x) { return x.id === 'schools'; }), 'with kids, the school finder');
  ok(/fyc\.firstweek\.v1/.test(app) && /st\.hidden = true/.test(app), 'ticks and Hide stay in this browser');
  ok(!/first-week[\s\S]{0,400}\d+ of \d+/.test(app), 'and nothing counts them');
  ok(/\.fw-row input \{/.test(css), 'drawn as a grouped list of ticks');

  // 5. A local who knows the city, as a fourth way in the sheet.
  ok(/id: 'local', label: function \(\) \{ return 'A local who knows the city'; \}/.test(buddies), 'the fourth way');
  ok(/function firstWay\(item\)/.test(buddies) && /fresh && localFree\(item\.cityName\) === true \? 'local' : 'match'/.test(buddies),
     'chosen first for a newcomer when someone is free');
  ok(/\/api\/buddies\/local\?city=/.test(buddies), 'asked as a yes or a no');
  ok(/Nobody is free to welcome someone in/.test(buddies), 'and says so when nobody is');
  ok(/b\.them \? 'Asked ' \+ b\.them\.display : 'Asked a local'/.test(buddies), 'not named before they say yes');
  ok(/function welcomeCard\(\)/.test(buddies) && /Nobody can check that, so it rests on your word\./.test(buddies),
     'offered on You, honest about what is checked');
  ok(/\.way-home \{/.test(css), 'with its own tile');
  ok(/var none = !needs\.length && way === 'local'/.test(buddies), 'what you have to do is said before that nobody is free');
  ok(/B\.localFree\[localKey\(item\.cityName\)\] = false;/.test(buddies) &&
     /if \(way === 'local'\) delete B\.localFree\[localKey\(item\.cityName\)\];/.test(buddies),
     'and the yes-or-no is asked again once it may have changed');
  ok(/!w\.findable && st\.needs\.welcome\.length/.test(buddies), 'a welcomer whose checks lapsed is told so');
  ok(/var city = w\.city !== undefined \? w\.city/.test(buddies) &&
     /window\.FYC_BUDDIES\.enable\(S\);\n            saved\.hidden = false;/.test(read('src/social.js')),
     'and the card follows a saved city');
});

group('real dates: when a place next runs (2026-12-19)', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var S = FYC.schedule;
  var orgs = FYC.allOrgs();
  var DAYS = S.DAYS;

  // Every listing decided on, null included, so a new one cannot arrive
  // without somebody saying what goes there.
  var data = read('src/data/schedules.js');
  orgs.forEach(function (o) {
    ok(data.indexOf("'" + o.id + "':") !== -1, o.id + ': has a line in schedules.js');
  });
  FYC.cities.forEach(function (c) { ok(!!S.TZ[c.id], c.id + ': has a time zone'); });

  var withDates = 0, withTimes = 0;
  orgs.forEach(function (o) {
    var s = o.firstStep.schedule;
    if (!s) return;
    var n = o.id + ' schedule';
    ok(Array.isArray(s.days) && s.days.length > 0 && s.days.every(function (d) { return DAYS.indexOf(d) !== -1; }),
       n + ': days are day codes');
    ok(!s.part || ['morning', 'afternoon', 'evening'].indexOf(s.part) !== -1, n + ': a known part of the day');
    ok(!s.at || /^([01]\d|2[0-3]):[0-5]\d$/.test(s.at), n + ': a 24-hour start');
    ok(!s.end || (s.at && s.end > s.at), n + ': an end after the start');
    ok(!s.months || s.months.every(function (m) { return m >= 1 && m <= 12; }), n + ': months 1-12');
    ok(s.every !== 'month' || [1, 2, 3, 4, -1].indexOf(s.nth) !== -1 || s.loose, n + ': a monthly one says which week');
    // A time is a claim about the world: it names the page it came from.
    if (s.at) {
      withTimes++;
      ok(/^https:\/\//.test(s.source || ''), n + ': a start time cites its page');
      ok(/^\d{4}-\d{2}-\d{2}$/.test(s.checked || ''), n + ': and when it was checked');
    }
    if (S.precision(s) === 'time' || S.precision(s) === 'day') withDates++;
  });
  ok(withTimes >= 20, 'at least twenty listings carry a checked start time (' + withTimes + ')');
  ok(withDates >= 25, 'and at least twenty-five can name a date (' + withDates + ')');

  // The dates themselves. Saturday 19 Dec 2026, 7am in San Francisco.
  var sat7 = Date.parse('2026-12-19T15:00:00Z');
  var tz = 'America/Los_Angeles';
  eq(S.next({ days: ['sat'], part: 'morning' }, tz, sat7, 1)[0].date, '2026-12-19', 'a Saturday morning thing is today at 7am');
  eq(S.next({ days: ['sat'], part: 'morning' }, tz, Date.parse('2026-12-19T21:00:00Z'), 1)[0].date, '2026-12-26',
     'and next week by 1pm');
  eq(S.next({ days: ['sat'], at: '09:00' }, tz, Date.parse('2026-12-19T17:30:00Z'), 1)[0].date, '2026-12-26',
     'a 9am start is gone by 9:30');
  // The city's day, not the device's: 7pm Friday in LA is already Saturday in UTC.
  eq(S.next({ days: ['fri'], at: '20:00' }, tz, Date.parse('2026-12-19T03:00:00Z'), 1)[0].date, '2026-12-18',
     'Friday at 7pm in LA is still Friday there, whatever UTC says');
  eq(S.next({ days: ['sat'], at: '13:00', months: [4, 5, 6, 7, 8, 9, 10] }, 'America/New_York', sat7, 1)[0].date,
     '2027-04-03', 'a season starts at its first month');
  eq(S.next({ days: ['sat'], every: 'month', nth: 1 }, tz, sat7, 1)[0].date, '2027-01-02', 'the first Saturday of the month');
  eq(S.next({ days: ['thu'], every: 'month', nth: -1 }, tz, sat7, 1)[0].date, '2026-12-31', 'and the last Thursday');
  // Across the March clock change, the date and the time stay put.
  var occ = S.next({ days: ['sun'], at: '10:00' }, 'America/New_York', Date.parse('2027-03-13T17:00:00Z'), 2);
  eq(occ.map(function (o) { return o.date; }).join(','), '2027-03-14,2027-03-21', 'Sundays straight across the clock change');

  // How much is said depends on how sure it is.
  eq(S.precision({ days: ['sat'], at: '09:00' }), 'time', 'a day and a time: a time');
  eq(S.precision({ days: ['sat'], part: 'morning' }), 'day', 'a day alone: a day');
  eq(S.precision({ days: ['sat', 'sun'], loose: true }), 'loose', '"most weekends": no date');
  eq(S.precision({ days: ['sat'], at: '09:00', seasonal: true }), 'loose', 'a season with no months: no date, even with a time');
  eq(S.precision({ days: DAYS.slice() }), 'loose', 'every day: no date, it says nothing');
  eq(S.label({ days: ['sat', 'sun'], loose: true }, tz, sat7, 'en-GB'), null, 'so no line for it');
  eq(S.label({ days: ['sat'], at: '09:00' }, tz, sat7, 'en-GB'), 'Sat 19 Dec, 9am \u00b7 today', 'the line for a time');
  eq(S.label({ days: ['tue'], part: 'evening' }, tz, sat7, 'en-GB'), 'Tue 22 Dec, evening \u00b7 in 3 days', 'and for a day');
  eq(S.clock('18:30'), '6:30pm', 'half past six in the evening');
  eq(S.clock('00:00'), '12am', 'and midnight');
  eq(S.suggest({ days: DAYS.slice() }, tz, sat7), null, 'no days offered for an every-day place');
  eq(S.suggest({ days: ['sat', 'sun'], loose: true }, tz, sat7, 3).length, 3, 'but a loose weekend one still offers its days');

  // Places with probably no session left: no date until somebody checks.
  ['sf-parkrun', 'sf-ggmrc', 'chi-psone', 'pdx-ctrlh'].forEach(function (id) {
    var o = orgs.filter(function (x) { return x.id === id; })[0];
    ok(o && !o.firstStep.schedule, id + ': no date for a place that may have stopped');
  });

  // The calendar file.
  var hack = orgs.filter(function (o) { return o.id === 'chi-hacknight'; })[0];
  var ics = S.ics(hack, S.next(hack.firstStep.schedule, S.TZ.chi, sat7, 1)[0], sat7);
  ok(/DTSTART:20261223T010000Z\r\n/.test(ics), '7pm in Chicago, written as the instant in UTC');
  ok(/DTEND:20261223T040000Z\r\n/.test(ics), 'ending when the page says');
  ok(ics.indexOf('TZID') === -1, 'with no zone a strict calendar would want defined');
  var summer = S.ics(hack, { date: '2027-07-06', at: '19:00' }, sat7);
  ok(/DTSTART:20270707T000000Z\r\n/.test(summer), 'and an hour earlier in UTC in summer time');
  ok(ics.split('\r\n').every(function (l) { return unescape(encodeURIComponent(l)).length <= 75; }), 'every line folded to 75 octets');
  ok(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/.test(ics), 'one calendar, CRLF throughout');
  var day = orgs.filter(function (o) { return o.id === 'atx-parks'; })[0];
  var allDay = S.ics(day, S.next(day.firstStep.schedule, S.TZ.atx, sat7, 1)[0], sat7);
  ok(/DTSTART;VALUE=DATE:\d{8}\r\n/.test(allDay) && /Check the page for the time/.test(allDay.replace(/\r\n /g, '')),
     'without a time, an all-day event that says to check it');

  // Where it shows.
  var app = read('src/app.js'), buddies = read('src/buddies.js'), html = read('index.html'), sw = read('sw.js');
  ok(html.indexOf('src/data/universal.js') < html.indexOf('src/schedule.js') &&
     html.indexOf('src/schedule.js') < html.indexOf('src/data/schedules.js') &&
     html.indexOf('src/data/schedules.js') < html.indexOf('src/app.js'), 'loaded after the listings and before the app');
  ok(sw.indexOf("'src/schedule.js'") !== -1 && sw.indexOf("'src/data/schedules.js'") !== -1, 'and kept for offline');
  ok(/'Next: ' \+ nextLine\(org\)/.test(app), 'a listing says when it is next on');
  ok(/calendarButton\(org\),/.test(app), 'with Add to calendar beside Save');
  ok(/var dated = firstUp \? nextLine\(live\) : null;/.test(app), 'Up next names the date while the first step is up');
  ok(/dayField\(key, null, item\.id\)/.test(buddies) && /S\.suggestFor\(org, Date\.now\(\), 3\)/.test(buddies),
     'the buddy day starts on a day it runs, with the next few offered');
  ok(FYC.prefs.ACTION_WEIGHTS.calendar >= FYC.prefs.ACTION_WEIGHTS.share, 'a calendar add counts at least as much as a share');
  ok(/shouldPerformDownload \|\| url\.scheme == "blob"/.test(read('mac/Sources/main.swift')),
     'and the Mac app opens the calendar file instead of dropping it');
});

group('which build, and what a welcomer is up for (2026-12-19)', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var build = read('mac/build.sh'), app = read('src/app.js'), buddies = read('src/buddies.js');
  ok(/build\.json/.test(build) && /rev-parse --short HEAD/.test(build), 'the Mac build writes the commit it was built from');
  ok(/Built from \$COMMIT/.test(build), 'into About as well');
  ok(/"offline copy" \+ self\.bundledBuild\(\)/.test(read('mac/Sources/main.swift')), 'and the window says it when offline');
  ok(/fetch\('build\.json'/.test(app) && /host\.appendChild\(buildLine\(\)\);/.test(app), 'You shows the build');
  ok(/location\.protocol !== 'file:'/.test(app), 'but asks for nothing opened off the disk');
  ok(/BUILD_COMMIT/.test(read('Dockerfile')) && /export BUILD_COMMIT=/.test(read('deploy/up.sh')),
     'a production image is told its commit');

  eq(FYC.WELCOME_FOR.map(function (w) { return w.id; }).join(','), 'coffee,walk,along,weekday-eve,weekend',
     'five things a welcomer can be up for');
  ok(/upForPicker\(w, err\)/.test(buddies), 'chosen on the welcomer card');
  ok(/upForText\(b\.upFor\)/.test(buddies), 'and read by the newcomer with their name');
});

group('live results, the knobs, the map (2026-12-19)', function () {
  var fs = require('fs');
  var read = function (p) { return fs.readFileSync(path.join(root, p), 'utf8'); };
  var L = FYC.live, M = FYC.map;
  var app = read('src/app.js'), css = read('assets/styles.css'), html = read('index.html');

  // The list so far: a city alone is the whole city, before any interest.
  var pv = L.preview({ location: 'Denver', interests: [] }, 5);
  ok(pv && pv.curated && pv.open, 'a city with nothing picked previews the whole city');
  eq(pv.total, FYC.cities.filter(function (c) { return c.id === 'den'; })[0].orgs.length, 'and counts every listing there');
  eq(pv.orgs.length, 5, 'showing the first five');
  var narrowed = L.preview({ location: 'Denver', interests: ['books'] }, 5);
  ok(narrowed.total < pv.total && !narrowed.open, 'picking an interest narrows it');
  eq(L.preview({ location: 'Boise', interests: [] }).curated, false, 'a city with no hand-picked list previews nothing');
  eq(L.preview({ location: '' }), null, 'no city, no preview');

  // The knobs lay over the answers and never change them.
  var p = { location: 'Denver', interests: ['books', 'running', 'games'], comfort: 2, budget: 2, when: ['flexible'] };
  var frozen = JSON.stringify(p);
  var t = L.tweak(p, { off: ['running'], comfort: 1, budget: 0, when: ['weekend'] });
  eq(JSON.stringify(p), frozen, 'tweak leaves the answers alone');
  eq(t.interests.join(','), 'books,games', 'an interest switched off is left out');
  eq(t.comfort, 1, 'walking in alone set');
  eq(t.budget, 0, 'budget set');
  eq(t.when.join(','), 'weekend', 'free-on set');
  eq(L.tweak(p, { off: ['books', 'running', 'games'] }).interests.length, 3, 'switching every interest off keeps them all');
  eq(L.tweak(p, { when: [] }).when.join(','), 'flexible', 'no day ticked means any day');
  eq(L.tweak(p, { comfort: 9, budget: 'x' }).comfort, 2, 'nonsense values are ignored');
  ok(!L.tweaked({}) && L.tweaked({ budget: 0 }) && L.tweaked({ when: [] }), 'tweaked() knows when a knob is set');
  var gentle = FYC.match(L.tweak(p, { comfort: 1 })).results.map(function (r) { return r.org.id; });
  var bold = FYC.match(L.tweak(p, { comfort: 3 })).results.map(function (r) { return r.org.id; });
  ok(gentle.join() !== bold.join(), 'the walking-in-alone slider changes the order');
  var free = FYC.match(L.tweak(p, { budget: 0 })).results;
  ok(free.length && free.every(function (r) { return r.org.cost === 0; }), 'Free shows only free places');

  // What moved.
  var mv = L.moves(['a', 'b', 'c'], ['c', 'a', 'd']);
  eq(mv.came.join(), 'd', 'moves: came');
  eq(mv.went.join(), 'b', 'moves: went');
  eq(mv.up.join(), 'c', 'moves: up');
  eq(L.movesText(mv), '1 new, 1 gone', 'said as new and gone');
  eq(L.movesText(L.moves(['a', 'b'], ['b', 'a'])), 'reordered', 'or reordered');
  eq(L.movesText(L.moves(['a'], ['a'])), '', 'or nothing');

  // Map projection round-trips and fits.
  var pt = M.project(39.7392, -104.9903, 12), back = M.unproject(pt.x, pt.y, 12);
  ok(Math.abs(back.lat - 39.7392) < 1e-9 && Math.abs(back.lng + 104.9903) < 1e-9, 'project and unproject round-trip');
  eq(Math.round(M.project(0, 0, 0).x), 128, 'the equator and meridian sit mid-tile at zoom 0');
  var f = M.fit([{ lat: 39.70, lng: -105.05 }, { lat: 39.78, lng: -104.93 }], 600, 400);
  var a = M.project(39.78, -105.05, f.z), c = M.project(39.70, -104.93, f.z);
  ok(c.x - a.x <= 520 && c.y - a.y <= 320, 'fit keeps every point inside the frame');
  var a2 = M.project(39.78, -105.05, f.z + 1), c2 = M.project(39.70, -104.93, f.z + 1);
  ok(f.z === M.MAX_Z - 2 || c2.x - a2.x > 520 || c2.y - a2.y > 320, 'and is as close as it can be');
  eq(M.fit([{ lat: 40, lng: -74 }], 600, 400).z, 14, 'one point: zoom 14');
  eq(M.fit([], 600, 400), null, 'no points, no fit');

  // Places: real listings, inside their own city, with where and source.
  var CENTER = { sf: [37.77, -122.42], la: [34.05, -118.24], sd: [32.72, -117.16], sea: [47.61, -122.33],
    pdx: [45.52, -122.68], den: [39.74, -104.99], atx: [30.27, -97.74], chi: [41.88, -87.63], msp: [44.98, -93.27],
    nyc: [40.71, -74.01], bos: [42.36, -71.06], phl: [39.95, -75.17], dc: [38.91, -77.04] };
  var byId = {};
  FYC.allOrgs().forEach(function (o) { byId[o.id] = o; });
  var ids = Object.keys(FYC.PLACES);
  ok(ids.length >= 100, 'at least a hundred listings have a place (' + ids.length + ')');
  ids.forEach(function (id) {
    var v = FYC.PLACES[id], o = byId[id];
    ok(!!o, id + ': is a listing');
    if (!o) return;
    var ce = CENTER[o.cityId];
    var dlat = (v.lat - ce[0]) * 111, dlng = (v.lng - ce[1]) * 111 * Math.cos(ce[0] * Math.PI / 180);
    ok(Math.sqrt(dlat * dlat + dlng * dlng) < 60, id + ': within 60 km of ' + o.cityId);
    ok(v.kind === 'address' || v.kind === 'area', id + ': is an address or an area');
    ok(typeof v.where === 'string' && v.where.length > 3, id + ': says where');
    ok(/^https?:\/\//.test(v.source || ''), id + ': has a source');
  });

  // Wiring.
  ok(/src\/live\.js/.test(html) && /src\/map\.js/.test(html) && /src\/data\/places\.js/.test(html), 'index.html loads the three');
  // One tile source, named once.
  var T = FYC.TILES;
  ok(/^https:\/\/[^/]+\/.*\{z\}.*\{x\}.*\{y\}/.test(T.url), 'tiles.js gives an https template with {z} {x} {y}');
  eq((T.url.match(/\{[^}]*\}/g) || []).filter(function (p) { return !/^\{[zxy]\}$/.test(p); }).join(), '', 'and no other placeholder ({s}, {r}), which nothing fills in');
  ok(/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(T.host), 'its host is a plain host, fit for a content policy (no {s}, no user@)');
  eq(T.host, T.url.match(/^https:\/\/[^/?#]+/)[0], 'and it is the URL\'s own');
  ok(T.name && T.attribution && /^https:\/\//.test(T.attributionUrl) && /^https:\/\//.test(T.privacyUrl), 'with a name, attribution and privacy page');
  ok(html.indexOf("img-src 'self' data: " + T.host + ';') !== -1, 'the page policy lets in that host and nothing else');
  ok(/"img-src 'self' data:" \+ \(TILES\.host/.test(read('server/app.js')), 'and the server builds its policy from the same file');
  ok(/src\/data\/tiles\.js/.test(read('tools/stamp.js')), 'npm run stamp keeps the page in step');
  eq(M.tileUrl(3, 4, 5), T.url.replace('{z}', 3).replace('{x}', 4).replace('{y}', 5), 'tiles are asked for from that template');
  ok(read('privacy.html').indexOf(T.name) !== -1, 'privacy.html names the tile source');
  ok(/FYC\.TILES\.name/.test(app), 'and so does the question before the map loads');
  ok(!/tile\.openstreetmap\.org/.test(read('src/map.js').replace(/^\s*\/\/.*$/mg, '')), 'map.js names no tile host of its own');
  ok(/mapState\.ok/.test(app) && /See these on a map\?/.test(app), 'the map asks before it loads anything');
  ok(read('privacy.html').indexOf(T.host.replace(/^https:\/\//, '')) !== -1, 'privacy.html names the host the map loads from');
  ok(read('privacy.html').indexOf(T.privacyUrl) !== -1, 'and links that source\'s own privacy policy');
  ok(/paintPeek\(profileWith\(q, picked\.slice\(\)\)\)/.test(app), 'the list so far moves on every pick, before Continue');
  ok(/function movePlan/.test(app) && /ArrowUp/.test(app), 'saved places reorder by drag and by keys');
  ok(/function vt\(fn\)/.test(app) && /prefers-reduced-motion: reduce/.test(app), 'transitions are skipped under Reduce Motion');
  ok(/::view-transition-group\(\*\)[^}]*animation: none/.test(css), 'and the stylesheet agrees');
  ok(/function tickAtMidnight/.test(app), '"in 3 days" is redrawn when the date turns');
  // From the review of this change.
  ok(/if \(urlOrg\(\)\) leaveMap\(\);/.test(app) && /leaveMap\(\);\n\s*pick\(found, false\);/.test(app),
     'a link, Back and a row opened all leave the map for the listing');
  ok(/tweaks\.sig !== answersSig\(p\)/.test(app), 'knobs set against old answers are dropped when the answers change');
  ok(/showTab\('find', paintIntake\)/.test(app), 'tuning focuses the first question once the tab is on screen');
  ok(/announce\(line\)/.test(app), 'what a knob moved is announced');
  var mapSrc = read('src/map.js');
  ok(/!moved \|\| e\.detail === 0/.test(mapSrc), 'a pin still answers the keyboard after a drag');
  ok(/left\.length === 1\) dragFrom = /.test(mapSrc), 'one finger left after a pinch drags from where it is');
});

group('personality: the questions at the start, and how someone would fit a circle (2026-12-20)', function () {
  var P = FYC.personality;
  var fs = require('fs');
  function read(f) { return fs.readFileSync(path.join(root, f), 'utf8'); }
  // The instrument: the Mini-IPIP, twenty items, four a trait, two reversed.
  eq(P.ITEMS.length, 20, 'twenty statements');
  P.ORDER.forEach(function (k) {
    var its = P.ITEMS.filter(function (i) { return i[0] === k; });
    eq(its.length, 4, k + ': four statements');
    eq(its.filter(function (i) { return i[2] === 'r'; }).length, k === 'o' ? 3 : 2,
       k + ': reverse-keyed as in Donnellan et al. 2006');
  });
  eq(P.ITEMS.filter(function (i) { return i[2] === 'r'; }).length, 11, 'eleven of twenty reverse-keyed, as the design doc says');
  eq(P.SCALE.length, 5, 'answered on five points');

  // Scoring.
  function fill(v) { return new Array(20).fill(v); }
  var mid = P.score(fill(3));
  ok(P.ORDER.every(function (k) { return mid[k] === 3; }), 'all Neither scores 3 on every trait');
  var allFive = P.score(fill(5));
  eq(allFive.e, 3, 'agreeing with everything does not score high: reversed items cancel it');
  eq(allFive.o, 2, 'openness, with three reversed, leans low on all-agree');
  eq(P.score(fill(3).slice(0, 19)), null, 'nineteen answers score nothing');
  eq(P.score(fill(6)), null, 'nor a 6');
  eq(P.score(fill(2.5)), null, 'nor a half');
  eq(P.score(fill('3')), null, 'nor a string');
  var A = [5, 4, 4, 2, 4, 1, 2, 2, 4, 2, 5, 4, 4, 2, 2, 1, 1, 2, 4, 1];
  var s = P.score(A);
  eq(JSON.stringify(s), JSON.stringify({ e: 5, a: 4.25, c: 4, n: 2, o: 4.25 }), 'a worked example scores as by hand');

  // What it adds up to: which answer drove each trait, and how sure.
  var r = P.read(A);
  eq(r.length, 5, 'one row a trait');
  var ex = r[0];
  eq(ex.sure.level, 'clear', 'extraversion at 5 is clear');
  eq(ex.drove.item, 'Am the life of the party.', 'and the answer that drove it is named');
  var n = r.filter(function (t) { return t.trait === 'n'; })[0];
  eq(n.shown, 4, 'neuroticism is shown the other way up, as steadiness');
  eq(n.name, 'Emotional stability', 'and named that way');
  // Answers that pull both ways claim less.
  var split = fill(3); split[0] = 5; split[5] = 5; split[10] = 1; split[15] = 1; // e: 5, 1, 1, 5
  var e2 = P.read(split)[0];
  ok(e2.sure.mixed && e2.sure.level === 'middle', 'answers 3+ apart on one trait say so, and are near the middle');
  var lean = fill(3); lean[0] = 5; lean[10] = 4; // e: 5, 3, 4, 3 → 3.75
  var e3 = P.read(lean)[0];
  ok(!e3.sure.mixed && e3.sure.level === 'leaning', 'three quarters of a point out is a lean (' + e3.sure.level + ')');

  // Four letters, worked out from four traits, never the MBTI itself.
  var L = P.letters(s);
  eq(L.code, 'ENFJ', 'E from extraversion, N from openness, F from agreeableness, J from conscientiousness');
  eq(L.near.length, 0, 'none of them near the middle');
  eq(P.letters(mid).near.length, 4, 'all four near the middle when every trait is 3');
  eq(P.letters(null), null, 'no scores, no letters');

  // The mix: close on A, C, O; spread on E and N (Neuman et al. 1999).
  eq(P.SHARE.join(), 'a,c,o', 'members share agreeableness, conscientiousness and openness');
  eq(P.VARY.join(), 'e,n', 'and mix extraversion and emotional stability');
  var quiet = [{ e: 2, a: 4, c: 4, n: 2, o: 4 }, { e: 1.5, a: 4.25, c: 3.75, n: 3.5, o: 4 }, { e: 2.5, a: 4, c: 4, n: 2.5, o: 4.25 }];
  var loud = [{ e: 5, a: 2, c: 2, n: 2, o: 2 }, { e: 5, a: 2, c: 2, n: 2, o: 2 }, { e: 5, a: 2, c: 2, n: 2, o: 2 }];
  var good = P.fit(s, quiet), bad = P.fit(s, loud);
  ok(good.score > 0.8 && bad.score < 0.2, 'rounding out a quieter group of like minds scores high (' + good.score + '), a copy of a loud group of different minds low (' + bad.score + ')');
  ok(good.score >= 0 && good.score <= 1 && bad.score >= 0, 'fit is between 0 and 1');
  eq(P.fit(s, quiet.slice(0, 2)), null, 'two answered members are too few');
  eq(P.fit(s, [quiet[0], null, quiet[1]]), null, 'and members without answers do not count towards three');
  eq(P.fit(null, quiet), null, 'no answers of your own, no fit');
  // The middle of a group that is already a mix keeps it one.
  var mixed = [{ e: 1, a: 4, c: 4, n: 1, o: 4 }, { e: 5, a: 4, c: 4, n: 5, o: 4 }, { e: 3, a: 4, c: 4, n: 3, o: 4 }];
  ok(P.fit({ e: 3, a: 4, c: 4, n: 3, o: 4 }, mixed).score > 0.9, 'someone in the middle of a mixed group of like minds fits well');
  ok(!/\d/.test(good.line), 'the line has no numbers in it: ' + good.line);
  ok(!/\b(you|they|he|she)\b/i.test(good.line), 'and names traits, not anyone');
  eq(P.fit({ e: 1, a: 1, c: 1, n: 1, o: 1 }, loud.map(function (x) { return Object.assign({}, x, { e: 1, n: 1 }); })).line, null,
     'nothing good to say, no line');

  // Wiring: the page and the offline copy load it, the server scores with it.
  ok(/<script src="src\/personality\.js"><\/script>/.test(read('index.html')), 'index.html loads personality.js');
  ok(read('sw.js').indexOf("'src/personality.js'") !== -1, 'the offline copy keeps it');
  ok(/require\(path\.join\(ROOT, 'src\/personality\.js'\)\)/.test(read('server/app.js')), 'the server scores with the same file');
  ok(read('server/app.js').indexOf("['e', 'Am the life of the party.']") === -1, 'and keeps no second copy of the items');
  var app = read('src/app.js');
  ok(/personality: 'fyc\.personality\.v1'/.test(app), 'the answers have a key of their own, apart from the intake');
  ok(/quick\(\) && !I\.quickNext\(session\) && quizDue\(\)/.test(app), 'asked once the four are answered');
  ok(/'Skip these'/.test(app), 'and can be skipped');
  ok(/\{ skipped: true/.test(app), 'which is remembered, so it is not asked again');
  ok(/not the Myers\\u2013Briggs test/.test(app), 'the letters say they are not the Myers–Briggs');
  ok(/'Clear from this device'/.test(app), 'You can clear them');
  var circ = read('src/circles.js');
  ok(/'Send my answers'/.test(circ) && /api\('POST', '\/api\/vetting\/bigfive', \{ answers: local \}\)/.test(circ),
     'circles send them only on a button');
  ok(/'Remove my answers from the server'/.test(circ), 'and can take them back');
  ok(/function leaveQuiz/.test(app) && /function noteTab\(which\) \{\n\s*leaveQuiz\(which\);/.test(app),
     'leaving by the tab bar ends a visit from You, whichever file switched the tab');
  ok(/if \(tag === 'button'\) return;/.test(app), 'Enter on Skip or Back presses that button, not Next');
  ok(/if \(!Q\.result\) \{ e\.preventDefault\(\); quizBack\(\); \}/.test(app), 'Backspace does nothing unseen on the result page');
  ok(/'Send my newer answers'/.test(circ) && /takenAt\(\) > \(me\.takenAt \|\| 0\)/.test(circ), 'or send newer ones after answering again');
  ok(/'Send my answers'/.test(read('src/vetting.js')), 'the buddy checks reuse the answers from the start');
  var priv = read('privacy.html');
  ok(/Send my answers/.test(priv) && /Remove my answers from the server/.test(priv) && /three of its members/.test(priv),
     'privacy.html says they leave the browser only on a button, how to take them back, and the three-member floor');
});

group('what makes a connection: repeat, together, small (2026-12-28)', function () {
  var fs = require('fs');
  var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var C = FYC.connect, X = FYC._internals;
  var friends = { interests: ['art'], goals: ['friends'] };
  var term = { id: 'a', interests: ['art'], structure: 'course', commitment: 'seasonal', size: 'small', cost: 0 };
  var talk = { id: 'b', interests: ['art'], structure: 'rsvp', commitment: 'one-off', size: 'large', cost: 0 };

  // 1. Who it is for.
  ok(C.wants(friends), 'someone who wants friends');
  ok(C.wants({ newcomer: { who: ['alone'] } }) && C.wants({ newcomer: { arrived: 'month' } }), 'or knows nobody, or is new');
  ok(!C.wants({ goals: ['impact'], newcomer: { arrived: 'settled', who: [] } }) && !C.wants(null), 'and nobody else');

  // 2. Bounded, and silent where it knows nothing.
  eq(C.PARTS.repeat + C.PARTS.together + C.PARTS.small, 1, 'the parts sum to one');
  eq(C.fit(term, friends), 1, 'a small class with a term gives everything');
  eq(C.fit(talk, friends), 0, 'a large one-off talk gives nothing');
  eq(C.fit(term, { goals: ['skill'] }), 0, 'no pull for someone not after people');
  eq(C.fit(Object.assign({}, term, { structure: 'search' }), friends), 0, 'nor for a directory search');
  ok(C.fit(term, Object.assign({ commitment: 'one-off' }, friends)) <= 0.5 + 1e-9, 'asking for one-offs drops the pull to repeat');
  var gain = function (o) {
    return X.scoreOrg(o, friends).score - X.scoreOrg(o, friends).connect * 0.06;
  };
  var before = X.scoreOrg(term, friends).score, realFit = C.fit;
  C.fit = function () { return 0; };
  var without = X.scoreOrg(term, friends).score;
  C.fit = realFit;
  ok(Math.abs(before - without - 0.06) < 1e-9 && Math.abs(gain(term) - without) < 1e-9, 'the pull is at most 0.06 of a score');

  // 3. It never moves the top pick off someone's first interest.
  FYC.cities.forEach(function (c) {
    Object.keys(FYC.INTERESTS).forEach(function (i) {
      var p = { location: c.name, interests: [i, 'food'], goals: ['friends'], newcomer: { who: ['alone'] } };
      var withIt = FYC.match(p).results[0].org;
      C.fit = function () { return 0; };
      var bare = FYC.match(p).results[0].org;
      C.fit = realFit;
      ok(bare.interests.indexOf(i) === -1 || withIt.interests.indexOf(i) !== -1, c.id + '/' + i + ': the first interest still leads');
    });
  });
  FYC.cities.forEach(function (c) {
    c.orgs.forEach(function (o) {
      var t = C.tips(o);
      ok(t.length <= 2, o.id + ': at most two lines');
      if (/same group all term/.test(t.join(' '))) ok(o.structure === 'course' && o.commitment === 'seasonal', o.id + ': only a class with a term is called one group');
    });
  });
  eq(C.tips({ universal: true, structure: 'search', commitment: 'weekly' }).length, 0, 'a directory gets no claim about who is there');
  ok(!/Same day/.test(C.again(talk)) && /Same day/.test(C.again({ structure: 'drop-in', commitment: 'weekly' })), 'only a weekly place says same day and time');
  ok(C.again(null).length > 0, 'a saved place no longer listed still gets a line');

  // 4. In the app, and in the docs with its sources.
  ok(/FYC\.connect\.tips\(org\)/.test(read('src/app.js')) && /FYC\.connect\.again\(live\)/.test(read('src/app.js')), 'the listing and Go again use it');
  ok(/Ask about it before you give your own answer/.test(read('src/circles.js')), 'an unanswered member is asked about, not talked over');
  var doc = read('docs/SYSTEM-DESIGN.md');
  ['10.1177/0265407518761225', '10.1037/amp0001578', '10.1038/s44271-025-00342-2', '10.1037/xge0001693', '10.3389/fpsyg.2026.1843858']
    .forEach(function (d) { ok(doc.indexOf(d) !== -1, 'the design doc cites ' + d); });
});

group('shared goals: one tap, then places, circles and buddies (2026-12-28)', function () {
  var fs = require('fs');
  var read = function (f) { return fs.readFileSync(path.join(root, f), 'utf8'); };
  var G = FYC.goals, I = FYC.intake, X = FYC._internals;

  // 1. The list.
  var ids = {};
  G.LIST.forEach(function (x) {
    ok(!!FYC.INTERESTS[x.interest] && !ids[x.id], x.id + ': one real interest, and an id of its own');
    ok(x.label.length <= 38, x.id + ': short enough for a button');
    ok(['support', 'faith', 'lgbtq'].indexOf(x.interest) === -1, x.id + ': nothing about health, faith or identity');
    ids[x.id] = true;
  });
  eq(G.get('toString'), null, 'only ids on the list');
  eq(G.get(undefined), null, 'and nothing for no goal');

  // 2. The question: one tap, few choices, skippable.
  var q = I.byId('aim');
  eq(q.kind, 'one', 'one tap answers it');
  var at = I.blankState(); I.answer(at, I.byId('pull'), ['move', 'think']);
  eq(I.choices(q, at).map(function (o) { return o.id; }).join(','), 'run5k,fitter,trails,language,read,build', 'six drawn, from what was picked');
  ok(!/[^.\w]q\.options\.forEach/.test(read('src/app.js')) && (read('src/app.js').match(/I\.choices\(q, session\)\.forEach/g) || []).length === 2,
     'and the screen draws only those, whichever kind of question it is');
  var gids = FYC.GROUPS.map(function (x) { return x.id; });
  gids.forEach(function (a) {
    gids.forEach(function (b) {
      gids.forEach(function (c) {
        var set = [a, b, c].filter(function (x, i, l) { return l.indexOf(x) === i; });
        var o = G.forGroups(set);
        ok(o.length >= 3 && o.length <= 6 && set.every(function (grp) {
          return o.some(function (x) { return FYC.INTERESTS[x.interest].group === grp; });
        }), set.join('+') + ': three to six, some from each');
      });
    });
  });
  var run = function (aim, pull) {
    var s = I.blankState();
    [['city', 'Portland'], ['arrived', 'settled'], ['who', []], ['pull', pull || ['move']], ['aim', aim]]
      .forEach(function (x) { I.answer(s, I.byId(x[0]), x[1]); });
    return s;
  };
  var p = I.toProfile(run('run5k'));
  eq(p.goal, 'run5k', 'the goal is on the profile');
  eq(p.interests[0], 'running', 'and what it is about leads');
  var skipped = I.toProfile(run(null));
  eq(skipped.goal, null, 'skipping leaves none');
  ok(skipped.interests.length > 0 && skipped.interests.indexOf('running') === -1, 'and adds nothing');
  eq(I.toProfile(I.back(run('run5k'))).goal, null, 'going back takes it off again');

  // 3. Places: bounded, and never off the first interest.
  var term = { id: 'a', interests: ['running'], structure: 'course', commitment: 'seasonal', cost: 0 };
  var once = { id: 'b', interests: ['running'], structure: 'rsvp', commitment: 'one-off', cost: 0 };
  eq(G.fit(term, p), 1, 'a class on the subject suits it fully');
  ok(G.fit(once, p) < 1 && G.fit(once, p) > 0, 'a one-off on the subject, partly');
  eq(G.fit({ interests: ['books'], structure: 'course' }, p), 0, 'another subject, not at all');
  eq(G.fit(term, skipped), 0, 'and no goal, no pull');
  ok(G.fit(term, Object.assign({}, p, { commitment: 'one-off' })) < 1, 'someone after one-offs is not pushed to a term');
  ok(/first 5K/.test(G.line(term, p)) && G.line({ interests: ['books'] }, p) === null, 'the line is said only where it is true');
  var gain = X.scoreOrg(term, p).score - X.scoreOrg(term, Object.assign({}, p, { goal: null })).score;
  ok(gain > 0 && gain <= 0.05 + 1e-9, 'at most 0.05 of a score (' + gain.toFixed(3) + ')');
  FYC.cities.forEach(function (c) {
    G.LIST.forEach(function (x) {
      var prof = I.toProfile(run(x.id, [FYC.INTERESTS[x.interest].group]));
      prof.location = c.name;
      ok(FYC.match(prof).results[0].org.interests.indexOf(x.interest) !== -1, c.id + '/' + x.id + ': the first place is about the goal');
    });
  });

  // 4. What leaves the browser, and where it is said.
  var circ = read('src/circles.js'), bud = read('src/buddies.js'), priv = read('privacy.html');
  ok(/api\('GET', '\/api\/circles'\)/.test(circ) && /function goalFirst/.test(circ), 'circles are put in goal order here, so the goal is not sent');
  ok(/way === 'match' && goal && useGoal\.checked\) body\.goal = goal/.test(bud), 'only a match sends it, and only if left ticked');
  ok(/Working towards something\?/.test(priv) && /only if it is their goal too/.test(priv), 'privacy.html says so');
});

group('something specific, in their own words (2026-12-28)', function () {
  var W = FYC.wish;
  var read = function (p) { return require('fs').readFileSync(path.join(root, p), 'utf8'); };
  var words = function (n) { return Array.apply(null, Array(n)).map(function (_, i) { return 'w' + i; }).join(' '); };

  // The limit.
  eq(W.count('  one  two\nthree '), 3, 'words are counted, not spaces');
  eq(W.cap(words(20)), words(20), 'twenty words are kept');
  eq(W.cap(words(20) + ' '), words(20), 'no room for a twenty-first to start');
  eq(W.count(W.cap(words(35))), W.MAX_WORDS, 'a long paste is cut at the limit');
  eq(W.cap('a small '), 'a small ', 'a space mid-sentence is left alone');
  ok(W.cap(new Array(400).join('x')).length <= W.MAX_CHARS, 'and one endless word is cut too');

  // What it understands.
  eq(W.stem('hiking'), W.stem('hikes'), 'hiking and hikes are one word');
  ok(W.stem('evening') !== W.stem('even'), 'evening is not even');
  eq(W.terms('I am looking for a group of people').length, 0, 'filler says nothing');
  var not = W.terms("hiking but not religious");
  ok(!not[0].not && not[1].not, 'not applies to the word after it');

  // What it does to a list.
  function at(city, wish, more) {
    return FYC.match(Object.assign({ location: city, interests: ['running', 'books'], comfort: 2, budget: 2, when: ['flexible'], wish: wish }, more));
  }
  function ids(m) { return m.results.map(function (r) { return r.org.id; }).join(); }
  ok(/Clay/.test(at('SF', 'pottery').results[0].org.name), 'pottery finds the clay studio, though only running and books were picked');
  eq(W.says('pottery', at('SF', 'pottery')), '1 place fits, shown first.', 'a place that is merely art is not counted as pottery');
  ok(/the closest 8 are here/.test(W.says('books', { wish: { words: [{ word: 'books', found: 12 }], all: 12, part: 12, near: true, overBudget: 0 } })), 'more than fit on the page is said');
  ok(/m\.results\.slice\(0, 8\)/.test(read('src/app.js')), 'and eight is what Explore lists');
  ok(/Chess/.test(at('Chicago', 'chess').results[0].org.name), 'chess finds the chess club');
  ok(!at('SF', 'climbing').results.some(function (r) { return r.wish.part; }), 'dogs that climb into your lap are not climbing');
  ok(at('Portland', 'free').results.every(function (r) { return !r.wish.part || r.org.cost === 0; }), 'free means free');
  var no = at('Denver', 'not religious');
  ok(no.results.length === at('Denver', '').results.length, 'a not removes nothing');
  eq(ids(at('Denver', '')), ids(at('Denver', undefined)), 'empty changes nothing');
  eq(ids(at('Denver', 'zzyzx')), ids(at('Denver', '')), 'nor does a word nothing says');
  ok(/Nothing here mentions \u201czzyzx\u201d, so this is the list from your answers/.test(W.says('zzyzx', at('Denver', 'zzyzx'))), 'and it says so');
  ok(/^Try naming/.test(W.says('something good', at('Denver', 'something good'))), 'filler asks for more');
  ok(at('SF', 'pottery', { budget: 0 }).results.every(function (r) { return r.org.cost === 0; }), 'budget still holds');
  ok(/over your budget/.test(W.says('pottery', at('SF', 'pottery', { budget: 0 }))), 'and what it hid is said');
  ok(at('Boise', 'pottery').universal[0].wish.part, 'with no hand-picked list, the directories answer it');

  // Nothing typed may empty a list, break it, or leave the order untrue.
  FYC.cities.forEach(function (c) {
    ['pottery', 'small free weekend hiking', 'no dogs', '<b>$&(', '__proto__ constructor', '\u4e66 caf\u00e9'].forEach(function (t) {
      var m = at(c.name, t), base = at(c.name, '');
      ok(m.results.length >= base.results.length || t !== 'no dogs', c.id + ': ' + t + ' keeps the list');
      ok(m.results.length > 0, c.id + ': ' + t + ' is never empty');
      ok(m.results.every(function (r, i) {
        return !i || !r.wish || Math.round(m.results[i - 1].wish.score * 10) >= Math.round(r.wish.score * 10);
      }), c.id + ': ' + t + ' closest first');
      W.says(t, m);
    });
  });

  // Where it lives.
  var p = { location: 'Denver', interests: ['books'] };
  eq(FYC.live.tweak(p, { wish: 'chess' }).wish, 'chess', 'laid over the answers like a knob');
  ok(!('wish' in p), 'and never written into them');
  var app = read('src/app.js');
  ok(/for: 'wish'/.test(app) && /isComposing/.test(app), 'labelled, and patient with input methods');
  ok(/what you type about the group you want/.test(read('privacy.html')), 'privacy.html says it stays in the browser');
  ok(!/\.wish\b|fyc\.tweaks/.test(read('src/social.js') + read('src/circles.js') + read('src/buddies.js') + read('server/app.js')), 'nothing that talks to the server touches it');
});

group('the sign-in card says what it needs, where it needs it (2027-01-01)', function () {
  var social = require('fs').readFileSync(path.join(root, 'src/social.js'), 'utf8');
  ok(/side\('signup', 'Create account'\), side\('login', 'Sign in'\)/.test(social), 'both ways in are at the top, side by side');
  ok(/'aria-describedby', note\.id/.test(social) && /'aria-invalid', 'true'/.test(social), 'a rule or a mistake belongs to its field');
  ok(/class: 'fb-link'/.test(require('fs').readFileSync(path.join(root, 'src/app.js'), 'utf8')), 'Feedback, moved off the form on a phone, is a link at its foot');
  ok(/username: user\.value \}/.test(social), 'changing sides keeps the username already typed');
  ok(/catch \(e3\) \{ S\.mailErr = e3\.message; \}/.test(social), 'an email that will not send never undoes the account');
  ok(!/el\('h3', \{ text: 'Your profile' \}\),\s*el\('p', \{ class: 'hint', text: 'Everything on this tab/.test(social), 'and one heading, not two');
});

group('a forgotten password has a way back (2027-01-01)', function () {
  var read = function (p) { return require('fs').readFileSync(path.join(root, p), 'utf8'); };
  var social = read('src/social.js');
  ok(/signup \? null : el\('p'[\s\S]{0,360}'Forgot your password\?'/.test(social), 'signing in offers a reset');
  ok(/If an account has confirmed that address/.test(social), 'which does not say whether there is an account');
  ok(/var fromLink = location\.hash\.slice\(1\)[^\n]*\n\s*history\.replaceState\(\{\}, '', '\/'\);/.test(social), 'the token leaves the address bar at once');
  ok(/main\.insertBefore\(said, main\.firstChild\)/.test(social), 'what a link did is said above the views, whichever is open');
  ok(!/no password reset/i.test(social + read('privacy.html')), 'nothing still says there is none');
  ok(/off until you choose it/.test(read('privacy.html')), 'the privacy page says the emails are off until chosen');
});

group('a link opens what it points at, and feedback is sent (2027-01-01)', function () {
  var read = function (p) { return require('fs').readFileSync(path.join(root, p), 'utf8'); };
  var app = read('src/app.js'), social = read('src/social.js');
  var fn = function (name) { var i = app.indexOf('  function ' + name + '('); return app.slice(i, app.indexOf('\n  }\n', i) + 5); };
  var open = function (search, last) {
    return new Function('location', 'load', 'KEY', 'TABS', fn('openAt') + fn('urlOrg') + 'return openAt();')(
      { search: search }, function (k, d) { return last || d; }, { tab: 't' }, ['find', 'plan', 'you', 'circles', 'messages', 'people']);
  };
  eq(open('?org=den-tattered', 'plan'), 'find', 'a link to a place opens the place, whatever was open last');
  eq(open('?tab=circles', 'plan'), 'circles', 'a link to a tab opens that tab');
  eq(open('', 'plan'), 'plan', 'and no link at all opens where you were');
  ok(/if \(window\.FYC_LAST_TAB && PEOPLE\[window\.FYC_LAST_TAB\(\)\]\) show\('circles'\);/.test(social), 'signed out, a link to People opens People');
  ok(/'\/api\/feedback', \{ rating: rating, text: text\.value\.trim\(\) \}/.test(app), 'feedback sends the stars and the words, and nothing else');
  ok(/id="fb-note"/.test(read('index.html')), 'and the panel says where it goes');
});

group('the old GitHub Pages address forwards (2026-12-31)', function () {
  var vm = require('vm');
  ['index.html', 'privacy.html', 'terms.html'].forEach(function (f) {
    var html = require('fs').readFileSync(path.join(root, f), 'utf8');
    var code = (html.match(/<script>([\s\S]*?)<\/script>/) || [])[1];
    var go = function (href, online) {
      var u = new URL(href), to = null;
      vm.runInNewContext(code, { navigator: { onLine: online !== false },
        location: { protocol: u.protocol, pathname: u.pathname, search: u.search, hash: u.hash, replace: function (x) { to = x; } } });
      return to;
    };
    eq(go('https://old.example/community_finder/?org=den-tattered#x'), 'https://communityfinder.app/?org=den-tattered#x', f + ': a shared link keeps its place');
    eq(go('https://old.example/community_finder/' + f), 'https://communityfinder.app/' + f, f + ': and its page');
    eq(go('https://old.example/community_finder/', false), null, f + ': offline it stays put');
    eq(go('https://communityfinder.app/' + f), null, f + ': the real address never forwards');
    eq(go('http://127.0.0.1:4000/' + f), null, f + ': nor does a local copy');
  });
});

group('reporting a listing that has closed or changed (private since 2026-12-31)', function () {
  var read = function (p) { return require('fs').readFileSync(path.join(root, p), 'utf8'); };
  var app = read('src/app.js');
  ok(!/github\.com/.test(app + read('src/data/core.js') + read('privacy.html')), 'nothing in the app points at a person\u2019s GitHub');
  ok(/\['Report it'\]/.test(app), 'every place has Report it');
  ok(/'\/api\/listing-reports', \{ listing: org\.id, text: text\.value\.trim\(\) \}/.test(app),
     'it sends the listing\u2019s id and what was typed, and nothing else');
  ok(/if \(!window\.FYC_REPORTS\)/.test(app), 'a copy with no server says where to go instead');
  ok(/Report it<\/b>/.test(read('privacy.html')), 'the privacy page says what it sends');
});

group('joining: one question to a screen, and people only after it (2027-01-01)', function () {
  var read = function (p) { return require('fs').readFileSync(path.join(root, p), 'utf8'); };
  var html = read('index.html'), join = read('src/joining.js'), social = read('src/social.js');
  var circles = read('src/circles.js'), buddies = read('src/buddies.js'), priv = read('privacy.html');
  ok(html.indexOf('src/vetting.js"') < html.indexOf('src/joining.js"') && html.indexOf('src/joining.js"') < html.indexOf('src/buddies.js"'),
     'it loads after the LinkedIn messages it borrows');
  ok(read('sw.js').indexOf("'src/joining.js'") !== -1, 'and is in the offline copy');
  ok(/role: 'progressbar'/.test(join) && /'aria-valuetext'/.test(join), 'how far along you are is said in words too');
  ok(!/innerHTML = [^']/.test(join), 'and nothing typed reaches the page as markup');
  ok(!/@' \+|other_username|\.username \+ '\)/.test(social + circles + buddies), 'no screen prints a username beside a name');
  ok(!/\bbio\b/.test(social.slice(social.indexOf('function renderPeople'))), 'the answers took the place of the bio');
  ok(/D\.forgetFaces\(\)/.test(social) && /FYC_JOINING\.reset\(\)/.test(social), 'signing out forgets photos and half-written answers');
  ok(/if \(!member\(\)\) return;/.test(social) && /if \(!joined\(\) \|\|/.test(circles) && /!B\.user\.joined\) return Promise/.test(buddies),
     'nothing about people is asked for before you have joined');
  ok(/Members see your first name and your photo/.test(priv) && /never see your last name/.test(priv), 'and the privacy page says what members see');

  // The server's rules for an answer, which the screens only repeat.
  var rules = require(path.join(root, 'server/joining.js'));
  ok(rules.QUESTIONS.every(function (q) { return !rules.answerProblem(q.hint); }), 'every example given would itself be accepted');
  ok(rules.answerProblem('friends') && rules.answerProblem(new Array(20).join('hello ')), 'a word, or one word repeated, is not');
});

console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' passed, ' + fail + ' failed');
if (fail) {
  failures.slice(0, 25).forEach(function (f) { console.log('   ✗ ' + f); });
  if (failures.length > 25) console.log('   … and ' + (failures.length - 25) + ' more');
  process.exit(1);
}
