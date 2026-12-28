/* community_finder — the personality questions, their scores, and how a
 * person would fit into a group.
 *
 * One set of questions, asked once: the Mini-IPIP (Donnellan, Oswald, Baird
 * & Lucas, 2006), twenty items, four per Big Five trait, from the
 * International Personality Item Pool. The items are public domain
 * (ipip.ori.org). They are asked at the start, after the four questions, and
 * can be skipped. The answers stay in the browser until the person chooses to
 * send them (for circles, or for a buddy match).
 *
 * Three things come out of them:
 *   - score(): five trait means, 1 to 5;
 *   - read(): what the answers add up to, said in words, with the answer
 *     that drove each trait and how sure the score is;
 *   - letters(): a four-letter type in the style of the Myers–Briggs, worked
 *     out from four of the five traits. McCrae & Costa (1989) found the
 *     MBTI's four scales measure four Big Five dimensions (E–I extraversion,
 *     S–N openness, T–F agreeableness, J–P conscientiousness) and found no
 *     support for real types, so this is labelled an approximation and never
 *     used to match anyone.
 *
 * And one for groups: fit(), how a person would round out a circle. Members
 * stay close on the traits where a team does better when everyone is high
 * (agreeableness, conscientiousness, openness), and mix on the two where it
 * does better with a spread (extraversion, emotional stability): Neuman,
 * Wagner & Christiansen (1999), on work teams. That is evidence about teams
 * doing a job, not about friendship, which is why fit only ever reorders
 * circles that already match on city and interest.
 *
 * Pure functions, no DOM: the server requires this file too, so both halves
 * score the same answers the same way.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || (g.FYC = {});

  // Answered 1 (very inaccurate) to 5 (very accurate). r = reverse-keyed.
  var ITEMS = [
    ['e', 'Am the life of the party.'],
    ['a', 'Sympathize with others’ feelings.'],
    ['c', 'Get chores done right away.'],
    ['n', 'Have frequent mood swings.'],
    ['o', 'Have a vivid imagination.'],
    ['e', 'Don’t talk a lot.', 'r'],
    ['a', 'Am not interested in other people’s problems.', 'r'],
    ['c', 'Often forget to put things back in their proper place.', 'r'],
    ['n', 'Am relaxed most of the time.', 'r'],
    ['o', 'Am not interested in abstract ideas.', 'r'],
    ['e', 'Talk to a lot of different people at parties.'],
    ['a', 'Feel others’ emotions.'],
    ['c', 'Like order.'],
    ['n', 'Get upset easily.'],
    ['o', 'Have difficulty understanding abstract ideas.', 'r'],
    ['e', 'Keep in the background.', 'r'],
    ['a', 'Am not really interested in others.', 'r'],
    ['c', 'Make a mess of things.', 'r'],
    ['n', 'Seldom feel blue.', 'r'],
    ['o', 'Do not have a good imagination.', 'r']
  ];

  var SCALE = ['Very inaccurate', 'Moderately inaccurate', 'Neither', 'Moderately accurate', 'Very accurate'];

  var ORDER = ['e', 'a', 'c', 'n', 'o'];

  // What each trait is, in the words a person would use, and what its two
  // ends look like. Neuroticism is shown the other way up, as how steady
  // someone is, because "high neuroticism" reads as a diagnosis.
  var TRAITS = {
    e: { name: 'Extraversion', plain: 'how outgoing you are', low: 'quieter, recharges alone', high: 'outgoing, energised by people' },
    a: { name: 'Agreeableness', plain: 'how warm you are towards others', low: 'direct, sceptical', high: 'warm, quick to help' },
    c: { name: 'Conscientiousness', plain: 'how organised you are', low: 'easygoing, spontaneous', high: 'organised, follows through' },
    n: { name: 'Emotional stability', plain: 'how steady you stay under stress', low: 'feels things strongly', high: 'calm, hard to rattle', flip: true },
    o: { name: 'Openness', plain: 'how curious you are about ideas', low: 'practical, down to earth', high: 'imaginative, curious' }
  };

  // Which traits a group should share and which it should mix.
  var SHARE = ['a', 'c', 'o'];
  var VARY = ['e', 'n'];

  // Invented parameters, chosen by judgement, not fitted to data:
  //   FAR: a gap of 2 on the 1-5 scale counts as fully different;
  //   SPREAD: a group whose scores on a trait have a standard deviation of
  //     0.8 or more counts as fully mixed (roughly one point either side of
  //     the middle, a typical gap between two people);
  //   MIN_MEMBERS: fewer answered members than this and the mix is not
  //     worth reading, and what a fit line says would be close to one
  //     person's own scores.
  var FAR = 2;
  var SPREAD = 0.8;
  var MIN_MEMBERS = 3;

  function valid(answers) {
    if (!Array.isArray(answers) || answers.length !== ITEMS.length) return false;
    for (var i = 0; i < answers.length; i++) {
      var v = answers[i];
      if (typeof v !== 'number' || v !== Math.floor(v) || v < 1 || v > 5) return false;
    }
    return true;
  }

  /** An answer as it counts towards its trait: reverse-keyed items flipped. */
  function keyed(i, v) { return ITEMS[i][2] ? 6 - v : v; }

  /** Five trait means, 1 to 5, from twenty answers. Null if any is missing. */
  function score(answers) {
    if (!valid(answers)) return null;
    var sum = { e: 0, a: 0, c: 0, n: 0, o: 0 };
    for (var i = 0; i < ITEMS.length; i++) sum[ITEMS[i][0]] += keyed(i, answers[i]);
    var out = {};
    ORDER.forEach(function (k) { out[k] = sum[k] / 4; });
    return out;
  }

  /** A trait's score the way it is shown: neuroticism turned into steadiness. */
  function shown(k, x) { return TRAITS[k].flip ? 6 - x : x; }

  /**
   * How sure a trait's score is, from two things: how far it is from the
   * middle (3 is no lean either way) and whether its four answers agree. Four
   * items per trait is short (the Mini-IPIP's reliabilities are around .6 to
   * .8), so the words stay modest.
   */
  function sureOf(x, keyedAnswers) {
    var lean = Math.abs(x - 3);
    var range = Math.max.apply(null, keyedAnswers) - Math.min.apply(null, keyedAnswers);
    var level = lean >= 1 ? 'clear' : lean >= 0.5 ? 'leaning' : 'middle';
    // Answers 3 or more apart on one trait pulled both ways: say so, and
    // claim one step less.
    var mixed = range >= 3;
    if (mixed && level === 'clear') level = 'leaning';
    else if (mixed && level === 'leaning') level = 'middle';
    return { level: level, mixed: mixed };
  }

  /**
   * What the answers add up to, trait by trait: the score as shown, which end
   * it leans to, the one answer that pushed it furthest, and how sure it is.
   */
  function read(answers) {
    var s = score(answers);
    if (!s) return null;
    return ORDER.map(function (k) {
      var idx = [];
      ITEMS.forEach(function (it, i) { if (it[0] === k) idx.push(i); });
      var ks = idx.map(function (i) { return keyed(i, answers[i]); });
      var x = s[k];
      var up = x >= 3;
      // The answer furthest from the middle in the direction the trait went.
      var drove = idx.slice().sort(function (i, j) {
        var di = (keyed(i, answers[i]) - 3) * (up ? 1 : -1);
        var dj = (keyed(j, answers[j]) - 3) * (up ? 1 : -1);
        return dj - di || i - j;
      })[0];
      var show = shown(k, x);
      return {
        trait: k, name: TRAITS[k].name, plain: TRAITS[k].plain,
        score: x, shown: show,
        leans: show > 3 ? TRAITS[k].high : show < 3 ? TRAITS[k].low : 'in the middle',
        sure: sureOf(x, ks),
        drove: { item: ITEMS[drove][1], answer: SCALE[answers[drove] - 1], reversed: !!ITEMS[drove][2] }
      };
    });
  }

  /**
   * Four letters in the style of the Myers–Briggs, from four traits. Not the
   * MBTI: its items are proprietary and nobody here answered them. A trait
   * within half a point of the middle is marked, since one answer either way
   * would flip its letter.
   */
  function letters(scores) {
    if (!scores) return null;
    var pairs = [['e', 'E', 'I'], ['o', 'N', 'S'], ['a', 'F', 'T'], ['c', 'J', 'P']];
    var near = [];
    var code = pairs.map(function (p) {
      var x = scores[p[0]];
      if (Math.abs(x - 3) < 0.5) near.push(p[1] + '/' + p[2]);
      return x >= 3 ? p[1] : p[2];
    }).join('');
    return { code: code, near: near };
  }

  function mean(xs) { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; }
  function sd(xs) {
    var m = mean(xs);
    return Math.sqrt(mean(xs.map(function (x) { return (x - m) * (x - m); })));
  }

  /**
   * How someone would round out a group. `me` is their five scores,
   * `members` the scores of the members who have answered. Null when either
   * is missing or fewer than MIN_MEMBERS have answered.
   *
   *   close (per SHARE trait): 1 when you sit on the group's average,
   *     0 at FAR or more from it.
   *   mixed (per VARY trait): how spread the group would be with you in it,
   *     1 at SPREAD or more.
   *   fit = half the average of `close`, half the average of `mixed`, 0 to 1.
   *
   * `mixed` is about the group with you in it, not you alone: someone in the
   * middle of a group that is already a mix keeps it one.
   */
  function fit(me, members) {
    if (!me || !Array.isArray(members)) return null;
    var them = members.filter(Boolean);
    if (them.length < MIN_MEMBERS) return null;
    var close = {}, mixed = {};
    SHARE.forEach(function (k) {
      var m = mean(them.map(function (s) { return s[k]; }));
      close[k] = 1 - Math.min(1, Math.abs(me[k] - m) / FAR);
    });
    VARY.forEach(function (k) {
      var all = them.map(function (s) { return s[k]; }).concat([me[k]]);
      mixed[k] = Math.min(1, sd(all) / SPREAD);
    });
    var c = mean(SHARE.map(function (k) { return close[k]; }));
    var v = mean(VARY.map(function (k) { return mixed[k]; }));
    var score = Math.round((0.5 * c + 0.5 * v) * 100) / 100;

    // One line, in plain words, from the parts that scored well. It names
    // traits, never anyone's scores or which way anyone leans.
    var sharedOn = SHARE.filter(function (k) { return close[k] >= 0.75; });
    var mixOn = VARY.filter(function (k) { return mixed[k] >= 0.75; });
    var NOUN = { a: 'warmth', c: 'organisation', o: 'curiosity' };
    var MIX = { e: 'talkers and listeners', n: 'temperaments' };
    function list(ks) {
      var w = ks.map(function (k) { return NOUN[k]; });
      return w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0];
    }
    var parts = [];
    if (sharedOn.length) parts.push('close on ' + list(sharedOn));
    if (mixOn.length) parts.push('a mix of ' + mixOn.map(function (k) { return MIX[k]; }).join(', and of '));
    return {
      score: score, close: close, mixed: mixed, answered: them.length,
      line: parts.length ? cap(parts.join(', with ')) + '.' : null
    };
  }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  var personality = {
    ITEMS: ITEMS, SCALE: SCALE, TRAITS: TRAITS, ORDER: ORDER,
    SHARE: SHARE, VARY: VARY, FAR: FAR, SPREAD: SPREAD, MIN_MEMBERS: MIN_MEMBERS,
    valid: valid, score: score, read: read, letters: letters, fit: fit
  };

  FYC.personality = personality;
  if (typeof module !== 'undefined' && module.exports) module.exports = personality;
})(typeof globalThis !== 'undefined' ? globalThis : this);
