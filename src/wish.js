/* community_finder — something specific, in your own words (2026-12-28).
 *
 * One short line on Explore ("a small pottery class for beginners"), at most
 * MAX_WORDS words. It is read here, in the browser, against what each listing
 * says about itself: no model, nothing sent, and nothing claimed that the
 * listing does not say. It puts the places that fit first and never empties
 * the list.
 *
 *   cap(text)            the text cut at the word limit
 *   count(text)          how many words it is
 *   read(text, orgs)     { words, interests, fit(org) } for a set of listings
 *   says(reading, m)     the line under the field: what fitted, what did not
 *
 * Pure functions, no DOM, so it is testable in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  var MAX_WORDS = 20;
  var MAX_CHARS = 160;       // twenty words is a sentence, not twenty URLs

  // Words that say nothing about which place. "Group" is in every wish.
  var STOP = set('a an the and or but if so of to in on at by for from with about into near around my me i im ive id we our us you your he she they them their his her ' +
    'it its is am are be was were been do does did have has had can could would should will just also really very quite too bit lot ' +
    'some something someone somewhere any anything anyone anywhere thing things that this these those there here where who what which when while how ' +
    'want wanting wants need needs like likes looking look find finding love enjoy prefer hope hoping ideally maybe possibly please ' +
    'group groups club clubs community communities place places people person folks others other meet meets meeting meetup meetups join joining ' +
    'get getting go going come coming make making new kind sort type good nice great fun more most less than as up out all one two ' +
    'time times town city local area not no without avoid dont');
  var NOT = set('not no without avoid dont non never');

  // Other words for the same thing as an interest: a place tagged with it is
  // what was asked for, whether or not its own text uses the word.
  var SAME = {
    outdoors: 'hike trail outdoor', running: 'run jog jogging', cycling: 'bike biking bicycle cycle cyclist',
    fitness: 'workout exercise', sports: 'sport', dance: 'dancing', stillness: 'meditate mindfulness',
    art: 'artist draw', crafts: 'craft', music: 'musician sing', theater: 'acting improvisation',
    filmphoto: 'movie cinema photo', writing: 'write writer', making: 'makerspace diy',
    books: 'book read reader', tech: 'code programming programmer software developer',
    games: 'game', language: 'language', food: 'cook', gardening: 'garden gardener',
    animals: 'animal', nature: 'bird birdwatching', environment: 'environmental sustainability',
    volunteering: 'volunteer', civic: 'neighbor politics', mentoring: 'mentor tutor',
    lgbtq: 'lgbt lgbtqia gay queer', newcomer: 'newcomer', parents: 'parent mom mum dad',
    faith: 'religious religion', support: 'support', social: 'hangout'
  };
  // Narrower things, each inside an interest. A place tagged with it is only
  // the nearest there is ("art" is not a promise of pottery), and is said so.
  var NEAR = {
    outdoors: 'camping backpacking climbing bouldering kayaking paddling skiing mountain',
    running: 'marathon 5k 10k', fitness: 'gym crossfit bootcamp calisthenics climbing bouldering swimming swim',
    sports: 'soccer football basketball volleyball tennis pickleball softball baseball kickball frisbee ultimate hockey badminton rugby',
    dance: 'salsa swing tango bachata ballet contra', stillness: 'buddhist zen',
    art: 'painting paint sketching pottery ceramics clay sculpture printmaking',
    crafts: 'knitting crochet sewing quilting weaving embroidery pottery ceramics',
    music: 'choir chorus band orchestra jam guitar piano drumming', theater: 'comedy drama',
    writing: 'poetry memoir novel fiction screenwriting',
    making: 'woodworking woodwork welding electronics robotics', books: 'novel literature library',
    tech: 'python javascript startup ai computer', games: 'chess rpg dungeons dragons dnd cards poker trivia',
    language: 'spanish french german japanese mandarin chinese korean italian portuguese arabic esl conversation',
    food: 'baking supper dinner potluck', gardening: 'farm farming', animals: 'dog cat pet shelter',
    nature: 'wildlife naturalist', environment: 'conservation green cleanup', volunteering: 'charity',
    civic: 'political advocacy activism activist', mentoring: 'teaching teach youth',
    lgbtq: 'lesbian trans transgender bisexual nonbinary pride', newcomer: 'moved relocated expat immigrant',
    parents: 'baby toddler kids', faith: 'church christian jewish muslim buddhist prayer',
    support: 'grief recovery sober anxiety depression', social: 'hang coffee'
  };

  // Words about the shape of a place rather than its subject. Each is a fact
  // the listing already holds.
  function has(k, v) { return function (o) { return (o[k] || []).indexOf(v) !== -1; }; }
  function easy(o) { return (o.gentleness || 3) >= 4; }
  function alone(o) { return (o.solo || 3) >= 4; }
  var SHAPE = {};
  [
    ['free', function (o) { return o.cost === 0; }],
    ['cheap affordable inexpensive', function (o) { return o.cost <= 1; }],
    ['beginner newbie novice easy gentle casual relaxed welcoming friendly', easy],
    ['alone solo myself', alone],
    ['shy introvert introverted nervous anxious', function (o) { return easy(o) && alone(o); }],
    ['small intimate', function (o) { return o.size === 'small'; }],
    ['big large', function (o) { return o.size === 'large'; }],
    ['weekend', has('when', 'weekend')],
    ['evening night weeknight', has('when', 'weekday-eve')],
    ['daytime weekday', has('when', 'weekday-day')],
    ['weekly regular regularly', function (o) { return o.commitment === 'weekly'; }],
    ['class classes course lesson', function (o) { return o.structure === 'course'; }],
    ['friend friends friendship', has('goals', 'friends')]
  ].forEach(function (row) {
    row[0].split(' ').forEach(function (w) { SHAPE['$' + stem(w)] = row[1]; });
  });

  var COST = {};
  'free cheap affordable inexpensive'.split(' ').forEach(function (w) { COST['$' + stem(w)] = true; });

  function set(s) { var o = {}; s.split(' ').forEach(function (w) { o['$' + w] = true; }); return o; }

  /** Lower-case words, accents and apostrophes gone: "don't" is "dont". */
  function tokens(text) {
    return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019]/g, '')
      .match(/[\p{L}\p{N}]+/gu) || [];
  }

  /** Enough of a stem for "hiking", "hikes" and "hike" to be one word. */
  function stem(w) {
    if (w.length > 5) w = w.replace('our', 'or');             // neighbour, neighbor
    if (w === 'evening' || w === 'evenings') return 'evening'; // not "even"
    w = w.replace(/tre$/, 'ter').replace(/ies$/, 'y');         // theatre, centre
    if (/(ss|sh|ch|x)es$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && /[^su]s$/.test(w)) w = w.slice(0, -1);
    if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3).replace(/([bdgmnprt])\1$/, '$1');
    if (w.length > 3) w = w.replace(/e$/, '');
    return w.length > 2 ? w.replace(/y$/, 'i') : w;
  }

  /** stem -> interest ids, from a table of words and, if asked, the labels. */
  function index(table, labels) {
    var out = {};
    Object.keys(FYC.INTERESTS).forEach(function (id) {
      tokens(table[id]).concat(labels ? tokens(FYC.INTERESTS[id].label) : []).forEach(function (w) {
        if (STOP['$' + w] || LABEL_NOISE['$' + w]) return;
        var k = '$' + stem(w);
        out[k] = out[k] || [];
        if (out[k].indexOf(id) === -1) out[k].push(id);
      });
    });
    return out;
  }
  var LABEL_NOISE = set('low key team');
  var SAME_AS = index(SAME, true), NEAR_TO = index(NEAR, false);

  function count(text) { return (String(text || '').match(/\S+/g) || []).length; }

  /** The text up to the limit, as maxlength does it: what is over is not taken. */
  function cap(text) {
    var s = String(text || '').replace(/[\r\n\t]+/g, ' ');
    var m = s.match(new RegExp('^\\s*(?:\\S+\\s+){0,' + (MAX_WORDS - 1) + '}\\S*'));
    return (count(s) > MAX_WORDS || (count(s) === MAX_WORDS && /\s$/.test(s)) ? m[0] : s).slice(0, MAX_CHARS);
  }

  /** The words that carry meaning, each once, and whether it was "not" that. */
  function terms(text) {
    var out = [], seen = {}, not = false;
    tokens(cap(text)).forEach(function (w) {
      if (NOT['$' + w]) { not = true; return; }
      if (STOP['$' + w] || (w.length < 2)) return;
      var s = stem(w);
      if (!seen['$' + s]) {
        seen['$' + s] = true;
        out.push({ word: w, stem: s, not: not, same: SAME_AS['$' + s] || [], near: NEAR_TO['$' + s] || [], shape: SHAPE['$' + s] || null, cost: !!COST['$' + s] });
      }
      not = false;
    });
    return out;
  }

  function stems(text) {
    var o = {};
    tokens(text).forEach(function (w) { o['$' + stem(w)] = o['=' + w] = true; });
    return o;
  }

  function tagged(org, ids) { return ids.some(function (id) { return org.interests.indexOf(id) !== -1; }); }

  // Below this a place is only near what was asked for, not an answer to it.
  var NEAREST = 0.3;
  /**
   * How far one listing answers one word, 0..1. What it is called and what
   * you do there count most, then its description, then the small print.
   */
  function hit(t, org, said) {
    // A climbing wall is not dogs that climb into your lap: a place outside
    // the interests a word belongs to has to use the very word.
    var home = t.same.concat(t.near);
    var k = !home.length || tagged(org, home) ? '$' + t.stem : '=' + t.word;
    // What it costs is a fact on the listing; "free parking" is not.
    if (t.cost) return t.shape(org) ? 1 : 0;
    if (said.name[k] || (t.shape && t.shape(org))) return 1;
    if (said.blurb[k]) return 0.9;
    if (tagged(org, t.same)) return 0.8;
    if (said.expect[k]) return 0.6;
    return tagged(org, t.near) ? NEAREST : 0;
  }

  /**
   * Read a wish against a set of listings. A word few of them answer says
   * more than one most do, so each is weighted by how rare it is here; a word
   * none of them comes near is reported, and not held against any.
   * @returns {null|{words, interests, fit}} null when there is nothing in it.
   *   fit(org) is { score, about, part, all }. score: -1 for something they
   *   said not to, else 0..1. about: the subject fits, not only the size or
   *   the hours. part, all: it answers some, or every, word that anything
   *   here answers.
   */
  function read(text, orgs) {
    var ts = terms(text);
    if (!ts.length) return null;
    var cache = {};
    function saidBy(org) {
      return cache['$' + org.id] || (cache['$' + org.id] = {
        name: stems([org.name, org.neighborhood, (org.firstStep || {}).label].join(' ')),
        blurb: stems(org.blurb), expect: stems((org.expect || []).join(' '))
      });
    }
    function answers(t, org) { return hit(t, org, saidBy(org)) > NEAREST; }
    var want = ts.filter(function (t) { return !t.not; });
    var avoid = ts.filter(function (t) { return t.not; });
    var total = 0;
    ts.forEach(function (t) {
      t.found = orgs.filter(function (o) { return answers(t, o); }).length;
      var any = t.found || orgs.filter(function (o) { return hit(t, o, saidBy(o)) > 0; }).length;
      t.weight = any ? Math.log(1 + orgs.length / any) : 0;
      if (!t.not) total += t.weight;
    });
    var asked = want.filter(function (t) { return t.found; });
    return {
      words: ts,
      interests: want.reduce(function (out, t) {
        return out.concat(t.same.concat(t.near).filter(function (id) { return out.indexOf(id) === -1; }));
      }, []),
      fit: function (org) {
        if (avoid.some(function (t) { return answers(t, org); })) return { score: -1, about: false, part: false, all: false };
        var got = 0, about = false;
        want.forEach(function (t) {
          var h = hit(t, org, saidBy(org));
          got += h * t.weight;
          if (h && !(t.shape && t.shape(org))) about = true;
        });
        var n = asked.filter(function (t) { return answers(t, org); }).length;
        return { score: total ? got / total : 0, about: about, part: n > 0, all: n > 0 && n === asked.length };
      }
    };
  }

  function quote(ts) {
    var q = ts.map(function (t) { return '\u201c' + t.word + '\u201d'; });
    return q.length < 2 ? q[0] || '' : q.slice(0, -1).join(', ') + ' or ' + q[q.length - 1];
  }

  var SHOWN = 8;            // how many of the city's places Explore lists
  function places(n, one, many) { return n + (n === 1 ? ' place ' + one : ' places ' + many); }

  /**
   * What the wish did, in a sentence or two: how many places fit, and which
   * words nothing here answers. `m` is what match.js returned.
   */
  function says(text, m) {
    if (!String(text || '').trim()) return '';
    var w = m.wish;
    if (!w) return 'Try naming an activity, a size or a time, like \u201csmall evening pottery class\u201d.';
    var out = [];
    var want = w.words.filter(function (t) { return !t.not; });
    var missing = want.filter(function (t) { return !t.found; });
    var some = missing.length < want.length;
    if (missing.length) {
      out.push('Nothing here mentions ' + quote(missing) + (some ? '.'
        : w.near ? ', so the nearest things come first.' : ', so this is the list from your answers.'));
    }
    if (some) {
      var rest = missing.length ? ' the rest' : '';
      // Counts are only given for what is on screen to be counted.
      if (w.all > SHOWN) out.push(w.all + ' places fit' + rest + '; the closest ' + SHOWN + ' are here.');
      else if (w.all) out.push(places(w.all, 'fits', 'fit') + rest + ', shown first.');
      else if (w.part) out.push('No one place fits all of' + (rest || ' it') + ', so the closest come first.');
    }
    if (w.overBudget) out.push(w.overBudget + (w.part ? ' more' : '') + (w.overBudget === 1 ? ' is' : ' are') + ' over your budget.');
    var not = w.words.filter(function (t) { return t.not; });
    var last = not.filter(function (t) { return t.found; }), unsaid = not.filter(function (t) { return !t.found; });
    if (last.length) out.push('Anything about ' + quote(last) + ' goes last.');
    if (unsaid.length) out.push('No listing here mentions ' + quote(unsaid) + ' either way.');
    return out.join(' ');
  }

  FYC.wish = { MAX_WORDS: MAX_WORDS, MAX_CHARS: MAX_CHARS, cap: cap, count: count, terms: terms, read: read, says: says, stem: stem };
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
