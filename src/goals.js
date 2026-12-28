/* community_finder — what someone is working towards (2026-12-28).
 *
 * A short fixed list, four to a group, each tied to one interest. Fixed so
 * two people can be seen to want the same thing without either typing
 * anything, and so nothing here needs moderating. Shared with the server,
 * which stores only these ids. None is about health, faith or identity:
 * those are not things to be matched on by default.
 *
 *   forGroups(ids)       the few worth offering someone who picked these
 *   fit(org, profile)    0..1, how well a place suits their goal
 *   line(org, profile)   one line saying so, or null
 *
 * Pure functions, no DOM, so it is testable in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  // The likeliest first: someone who picked three groups is offered two of each.
  var LIST = [
    ['run5k', 'running', 'Run a first 5K'],
    ['fitter', 'fitness', 'Get fitter'],
    ['trails', 'outdoors', 'Get out hiking regularly'],
    ['dance', 'dance', 'Learn to dance'],
    ['draw', 'art', 'Get better at drawing'],
    ['play', 'music', 'Play or sing with other people'],
    ['write', 'writing', 'Finish a piece of writing'],
    ['fix', 'making', 'Learn to make and fix things'],
    ['language', 'language', 'Hold a conversation in a new language'],
    ['read', 'books', 'Read more books'],
    ['build', 'tech', 'Build something with code'],
    ['boardgames', 'games', 'Play games with a regular group'],
    ['growfood', 'gardening', 'Grow my own food'],
    ['cook', 'food', 'Learn to cook new things'],
    ['wildlife', 'nature', 'Learn the local birds and plants'],
    ['climate', 'environment', 'Do something about the climate'],
    ['volunteer', 'volunteering', 'Volunteer regularly'],
    ['neighbours', 'civic', 'Get involved in my neighbourhood'],
    ['teach', 'mentoring', 'Help someone learn'],
    ['animals', 'animals', 'Help look after animals'],
    ['friends', 'social', 'Make a few close friends'],
    ['settle', 'newcomer', 'Settle into a new city'],
    ['parents', 'parents', 'Meet other parents']
  ].map(function (x) { return { id: x[0], interest: x[1], label: x[2] }; });

  var BY_ID = {};
  LIST.forEach(function (x) { BY_ID[x.id] = x; });
  // own properties only: an id comes off the wire
  function get(id) { return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null; }

  /** Lower-cased to sit inside a sentence. */
  function text(id) {
    var x = get(id);
    return x ? x.label.charAt(0).toLowerCase() + x.label.slice(1) : '';
  }

  var MAX = 6;
  function forGroups(ids) {
    var groups = FYC.GROUPS.filter(function (grp) { return ids.indexOf(grp.id) !== -1; });
    var each = groups.length > 1 ? Math.floor(MAX / groups.length) : MAX;
    return groups.reduce(function (out, grp) {
      return out.concat(LIST.filter(function (x) {
        return FYC.INTERESTS[x.interest].group === grp.id;
      }).slice(0, each));
    }, []).slice(0, MAX);
  }

  function covers(org, p) {
    var x = p && get(p.goal);
    return !!x && (p.interests || []).indexOf(x.interest) !== -1 && org.interests.indexOf(x.interest) !== -1;
  }

  /** On the subject, and in a shape you make progress in: a class, or
   *  something that comes round again. Not pushed on someone after one-offs. */
  function fit(org, p) {
    if (!covers(org, p)) return 0;
    var known = !org.universal && org.structure !== 'search';
    var steady = org.structure === 'course' || org.commitment === 'weekly' || org.commitment === 'seasonal';
    return 0.6 + (known && steady && p.commitment !== 'one-off' ? 0.4 : 0);
  }

  function line(org, p) {
    return org && covers(org, p) ? 'It suits your goal: ' + text(p.goal) + '.' : null;
  }

  FYC.goals = { LIST: LIST, MAX: MAX, get: get, text: text, forGroups: forGroups, fit: fit, line: line };
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
