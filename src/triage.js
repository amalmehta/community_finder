/* community_finder — a first triage for someone new to a city (2026-12-15).
 *
 * The start asks where someone is, how long they have been there, which
 * kind of newcomer they are, and what they miss. This file turns the middle
 * two (profile.newcomer) into what Up next says about them:
 *
 *   why(profile, org)   one line on why this place first, in their terms
 *   firstWeek(profile)  a short list of practical basics, official pages only
 *   early(profile)      whether they are new enough for either
 *
 * People come first: the step is a place to meet people, and the basics are
 * a short list underneath it, not a setup wizard. Nothing here is curated per
 * city — the links are national, and every one is a government page.
 *
 * Pure functions, no DOM, so it is testable in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  var EARLY = { notyet: 1, month: 1, months: 1 };

  function nc(profile) {
    var n = (profile && profile.newcomer) || {};
    return { arrived: n.arrived || null, who: n.who || [] };
  }
  function has(list, id) { return (list || []).indexOf(id) !== -1; }

  /** New enough that a first week, and a local to show them round, fit. */
  function early(profile) { return !!EARLY[nc(profile).arrived]; }

  /** Where they are in the move, as the start of a sentence. */
  var LEAD = {
    notyet: 'For your first week there',
    month: 'For your first weeks',
    months: 'A few months in'
  };

  /**
   * One line on why this place is the first step. It says only what is true
   * of the place: free if it is free, easy to walk into alone if its ratings
   * say so. Null when there is nothing about the move to say, so the card
   * does not grow a line that only restates the name.
   */
  function why(profile, org) {
    if (!org) return null;
    var n = nc(profile);
    var alone = has(n.who, 'alone');
    var lead = LEAD[n.arrived] || (alone ? 'Since you do not know anyone yet' : null);
    if (!lead) return null;

    var facts = [];
    if (org.cost === 0) facts.push('free');
    if (org.commitment === 'one-off') facts.push('a one-off');
    else if (n.arrived === 'months' && org.commitment === 'weekly') facts.push('the same faces every week');
    if ((org.solo || 3) >= 4 && (org.gentleness || 3) >= 4) facts.push('easy to walk into alone');
    var first = lead + ': ' + (facts.length ? joinAnd(facts.slice(0, 3)) : 'a good place to start') + '.';

    // One line about who they are, when the place answers it.
    var i = org.interests || [];
    var who = null;
    if (has(n.who, 'abroad') && has(i, 'language')) who = 'Language exchanges are full of people who are new here too.';
    else if (has(n.who, 'family') && has(i, 'parents')) who = 'Kids are welcome, and so are other parents.';
    else if (alone && (has(i, 'newcomer') || has(i, 'social'))) who = 'It is for meeting people, not for people who already know each other.';
    else if (has(i, 'newcomer')) who = 'Most people there are new to the city too.';
    else if (has(n.who, 'study') && org.cost === 0) who = 'It costs nothing, on a student budget.';
    return who ? first + ' ' + who : first;
  }

  function joinAnd(list) {
    if (list.length < 2) return list.join('');
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  /**
   * The practical basics of a move, for someone in their first six months:
   * national, official pages only (each checked by hand on 2026-12-15 —
   * see the guide before changing one). The thirteen hand-picked cities are
   * all in the US, so these are too; for anywhere else there is no list.
   * A situation adds the pages it needs: a number and the settling-in
   * guide from abroad, the school finder with kids.
   */
  var BASICS = [
    { id: 'mail', label: 'Forward your mail', sub: 'On the Postal Service’s own site.',
      url: 'https://moversguide.usps.com/' },
    { id: 'library', label: 'Get a library card', sub: 'Free, and full of clubs, talks and classes.',
      url: 'https://www.imls.gov/search-compare/' },
    { id: 'id', label: 'Your state ID or driver’s license', sub: 'Each state sets its own deadline after a move.',
      url: 'https://www.usa.gov/state-motor-vehicle-services' },
    { id: 'vote', label: 'Register to vote at your new address', sub: 'If you are a citizen.',
      url: 'https://vote.gov/' },
    { id: 'health', label: 'Health cover', sub: 'A move can open a window to change plans.',
      url: 'https://www.healthcare.gov/coverage-outside-open-enrollment/special-enrollment-period/' }
  ];
  var BY_WHO = {
    abroad: [
      { id: 'settle', label: 'Settling in the US', sub: 'The immigration service’s own guide.',
        url: 'https://www.uscis.gov/citizenship/civic-assimilation/settling-in-the-us' },
      { id: 'ssn', label: 'A Social Security number', sub: 'Most jobs and leases ask for one.',
        url: 'https://www.ssa.gov/number-card' }
    ],
    family: [
      { id: 'schools', label: 'Schools near you', sub: 'Every public school, from the Department of Education.',
        url: 'https://nces.ed.gov/ccd/schoolsearch/' }
    ]
  };

  /** The list for this person, or null when it is not for them: not new, or
   *  not in a city the app knows (so not knowably in the US). */
  function firstWeek(profile) {
    if (!early(profile)) return null;
    var city = FYC.findCity ? FYC.findCity(profile.location || '') : null;
    if (!city) return null;
    var n = nc(profile);
    var out = BASICS.slice();
    ['abroad', 'family'].forEach(function (w) {
      if (has(n.who, w)) out = out.concat(BY_WHO[w]);
    });
    return out;
  }

  FYC.triage = { early: early, why: why, firstWeek: firstWeek, BASICS: BASICS, BY_WHO: BY_WHO };
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
