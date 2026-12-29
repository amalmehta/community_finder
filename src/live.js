/* community_finder — results that answer as you change things (2026-12-19).
 *
 * Three pieces, used by app.js:
 *   preview(p)        what the questions so far add up to, while they are
 *                     still being answered: the city, how many places, the
 *                     first few. Before any interest is picked, the whole
 *                     city, ranked as a newcomer's first weeks would rank it.
 *   tweak(p, t)       the knobs on Explore (interests on and off, how easy a
 *                     place must be to walk into alone, when you are free,
 *                     budget) laid over the answers, without changing them.
 *   moves(a, b)       what changed between two rankings, for the line that
 *                     says so and for a screen reader.
 * and flip(), which slides rows from where they were to where they are now.
 *
 * Pure apart from flip(). Works as a <script> and as a require() in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  var WHEN = ['weekday-day', 'weekday-eve', 'weekend'];

  /** Every interest id, for a preview made before any were picked. */
  function allInterests() { return Object.keys(FYC.INTERESTS); }

  /**
   * What the answers so far add up to.
   * @param {Object} p a profile, possibly partial (from intake's toProfile)
   * @param {number} n how many to return
   * @returns {null|{city:string, curated:boolean, total:number, orgs:Object[], open:boolean}}
   *   `open` is true while no interest is picked: the list is the whole city.
   */
  function preview(p, n) {
    if (!p || !p.location || !FYC.match) return null;
    var open = !(p.interests && p.interests.length);
    var q = Object.assign({}, p, { interests: open ? allInterests() : p.interests });
    var m = FYC.match(q);
    if (!m.cityMatched) return { city: p.location, curated: false, total: 0, orgs: [], open: open };
    return {
      city: m.city.name, curated: true, total: m.results.length, open: open,
      orgs: m.results.slice(0, n || 4).map(function (r) { return r.org; })
    };
  }

  /**
   * The knobs laid over the answers. Only what a knob has set changes; the
   * rest is the profile as answered.
   * @param {Object} p profile
   * @param {{off?:string[], comfort?:number, budget?:number, when?:string[], wish?:string}} t
   */
  function tweak(p, t) {
    if (!t) return p;
    var out = Object.assign({}, p);
    if (t.off && t.off.length && p.interests) {
      var kept = p.interests.filter(function (i) { return t.off.indexOf(i) === -1; });
      // Every interest switched off leaves nothing to rank: keep them all on.
      if (kept.length) out.interests = kept;
    }
    if (t.comfort === 1 || t.comfort === 2 || t.comfort === 3) out.comfort = t.comfort;
    if (t.budget === 0 || t.budget === 1 || t.budget === 2) out.budget = t.budget;
    if (Array.isArray(t.when)) {
      var w = t.when.filter(function (x) { return WHEN.indexOf(x) !== -1; });
      out.when = w.length ? w : ['flexible'];
    }
    if (typeof t.wish === 'string' && t.wish.trim()) out.wish = t.wish;
    return out;
  }

  /** Whether any knob is set at all. What they typed has its own Clear. */
  function tweaked(t) {
    return !!(t && ((t.off && t.off.length) || t.comfort != null || t.budget != null || Array.isArray(t.when)));
  }

  /**
   * What changed between two rankings of ids.
   * @returns {{came:string[], went:string[], up:string[], down:string[]}}
   */
  function moves(before, after) {
    var out = { came: [], went: [], up: [], down: [] };
    after.forEach(function (id, i) {
      var j = before.indexOf(id);
      if (j === -1) out.came.push(id);
      else if (j > i) out.up.push(id);
      else if (j < i) out.down.push(id);
    });
    before.forEach(function (id) { if (after.indexOf(id) === -1) out.went.push(id); });
    return out;
  }

  /** "3 new, 2 gone" for the line under the knobs; '' when nothing moved. */
  function movesText(m) {
    var parts = [];
    if (m.came.length) parts.push(m.came.length + ' new');
    if (m.went.length) parts.push(m.went.length + ' gone');
    if (!parts.length && (m.up.length || m.down.length)) parts.push('reordered');
    return parts.join(', ');
  }

  /**
   * Slide elements from where they were to where they are now (FLIP).
   * `first` is a map of key -> DOMRect taken before the change; call it after
   * the DOM has changed, with the same `keyOf`. New elements fade in. Nothing
   * moves under Reduce Motion.
   */
  function rects(nodes, keyOf) {
    var m = {};
    Array.prototype.forEach.call(nodes, function (n) { var k = keyOf(n); if (k) m[k] = n.getBoundingClientRect(); });
    return m;
  }
  function flip(nodes, keyOf, first) {
    if (!first || typeof window === 'undefined') return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    Array.prototype.forEach.call(nodes, function (n) {
      var k = keyOf(n);
      var was = k && first[k];
      if (!n.animate) return;
      if (!was) {
        n.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
          { duration: 220, easing: 'cubic-bezier(.2,.7,.3,1)' });
        return;
      }
      var now = n.getBoundingClientRect();
      var dy = was.top - now.top, dx = was.left - now.left;
      if (Math.abs(dy) < 1 && Math.abs(dx) < 1) return;
      n.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
        { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' });
    });
  }

  FYC.live = { preview: preview, tweak: tweak, tweaked: tweaked, moves: moves, movesText: movesText,
    rects: rects, flip: flip, WHEN: WHEN };
  g.FYC = FYC;
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC.live;
})(typeof globalThis !== 'undefined' ? globalThis : this);
