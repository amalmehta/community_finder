/* community_finder — what turns a place into people you know (2026-12-28).
 *
 * Three things a listing can offer that the research on connection keeps
 * coming back to: seeing the same people again, doing something together,
 * and a group small enough to talk in. This file reads them off fields every
 * listing already has, so match.js can lean towards them and the app can say
 * how to use them. The sources, and how strong each one is, are in
 * docs/SYSTEM-DESIGN.md under "What makes a connection": the interface says
 * what to do, never why.
 *
 *   wants(profile)        whether this person is here to meet people
 *   fit(org, profile)     0..1, how much the place gives them to work with
 *   tips(org)             what to do there, true of this place
 *   again(org)            the line for "Go again"
 *
 * Pure functions, no DOM, so it is testable in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  // Repeat contact has the best evidence, so it is worth the most.
  var PARTS = { repeat: 0.5, together: 0.3, small: 0.2 };
  var EARLY = { notyet: 1, month: 1, months: 1 };

  /** They said friends, that they know nobody, or that they are new. */
  function wants(p) {
    if (!p) return false;
    var n = p.newcomer || {};
    return (p.goals || []).indexOf('friends') !== -1 ||
      (n.who || []).indexOf('alone') !== -1 || !!EARLY[n.arrived];
  }

  // A national directory is a search, not a group: nothing is known about
  // who is there, so nothing is claimed.
  function known(org) { return !!org && !org.universal && org.structure !== 'search'; }

  function repeats(org) { return org.commitment === 'weekly' || org.commitment === 'seasonal'; }
  /** A class with a term: the one shape where the group itself is fixed. */
  function cohort(org) { return org.structure === 'course' && org.commitment === 'seasonal'; }
  function together(org) { return org.structure === 'shift' || org.structure === 'course'; }

  function fit(org, p) {
    if (!known(org) || !wants(p)) return 0;
    var f = 0;
    // Someone who asked for one-offs is not pushed towards a commitment.
    if (repeats(org) && p.commitment !== 'one-off') f += PARTS.repeat;
    if (together(org)) f += PARTS.together;
    if (org.size === 'small') f += PARTS.small;
    else if (org.size === 'medium') f += PARTS.small / 2;
    return f;
  }

  function tips(org) {
    if (!known(org)) return [];
    var out = [];
    if (org.structure === 'shift') out.push('If there is a job for two people, take it.');
    if (cohort(org)) out.push('You are with the same group all term. Go to the first few sessions, even if one is dull.');
    else if (org.commitment === 'weekly') out.push('Pick one session and keep to it: the same day and time is how you meet the same people.');
    else if (org.commitment === 'one-off') out.push('Before you leave, ask someone what they are going to next.');
    return out;
  }

  function again(org) {
    var when = known(org) && org.commitment === 'weekly' ? 'Same day and time as before. ' : '';
    return when + 'Ask someone about a thing they told you last time.';
  }

  FYC.connect = { wants: wants, fit: fit, tips: tips, again: again, PARTS: PARTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
