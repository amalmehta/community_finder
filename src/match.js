/* community_finder — matching engine.
 * Pure functions: profile in, ranked+explained results out. No DOM, no I/O,
 * so it can be unit-tested in Node.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');
  if (!FYC.connect && typeof require === 'function') require('./connect.js');
  if (!FYC.goals && typeof require === 'function') require('./goals.js');
  if (!FYC.wish && typeof require === 'function') require('./wish.js');

  // Ceiling on how much the learned profile may move a score.
  var LEARNED_MAX = 0.18;

  var WEIGHTS = {
    interest: 0.44,
    gentleness: 0.20,
    commitment: 0.10,
    cost: 0.08,
    schedule: 0.10,
    goals: 0.08
  };

  // Rank decay: the first interest someone picks matters most.
  function rankWeight(i) {
    return [1, 0.88, 0.78, 0.7, 0.64, 0.6][i] || 0.55;
  }

  function clamp01(n) {
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }

  function interestScore(org, interests) {
    if (!interests.length) return 0.5;
    var got = 0, max = 0;
    interests.forEach(function (id, i) {
      var w = rankWeight(i);
      max += w;
      if (org.interests.indexOf(id) !== -1) got += w;
    });
    // `max` is a sum of rankWeight()s over a non-empty list, every one of
    // them positive, so the zero branch this used to carry could not be
    // reached. Reward depth of overlap, but do not require a perfect match.
    return clamp01(Math.pow(got / max, 0.65));
  }

  // comfort: 1 = "this feels hard", 2 = "a bit nervous", 3 = "throw me in"
  // Normalised to the full 0..1 range so this dimension can actually move the
  // ranking rather than nudging it by a rounding error.
  function gentlenessScore(org, comfort) {
    var gentle = ((org.gentleness || 3) - 1) / 4;
    var solo = ((org.solo || 3) - 1) / 4;
    if (comfort === 1) return clamp01(gentle * 0.7 + solo * 0.3);
    if (comfort === 2) return clamp01(0.3 + gentle * 0.45 + solo * 0.25);
    // Ready to dive in: a bit of intensity is a feature, not a cost.
    return clamp01(0.35 + (1 - gentle) * 0.35 + solo * 0.3);
  }

  var COMMIT_ORDER = ['one-off', 'weekly', 'seasonal'];
  function commitmentScore(org, want) {
    if (!want || want === 'any') return 0.8;
    var a = COMMIT_ORDER.indexOf(org.commitment);
    var b = COMMIT_ORDER.indexOf(want);
    if (a === -1 || b === -1) return 0.6;
    var d = Math.abs(a - b);
    return d === 0 ? 1 : d === 1 ? 0.6 : 0.3;
  }

  function costScore(org, budget) {
    if (budget == null) return 0.8;
    if (org.cost <= budget) return 1;
    return org.cost - budget === 1 ? 0.35 : 0.15;
  }

  function scheduleScore(org, when) {
    if (!when || !when.length || when.indexOf('flexible') !== -1) return 0.9;
    if (!org.when || !org.when.length) return 0.7;
    if (org.when.indexOf('flexible') !== -1) return 1;
    var hit = org.when.some(function (w) {
      return when.indexOf(w) !== -1;
    });
    return hit ? 1 : 0.3;
  }

  function goalScore(org, goals) {
    if (!goals || !goals.length) return 0.7;
    var hits = (org.goals || []).filter(function (x) {
      return goals.indexOf(x) !== -1;
    }).length;
    return clamp01(hits / Math.min(goals.length, 2));
  }

  var WHEN_LABEL = {
    'weekday-day': 'weekday daytimes',
    'weekday-eve': 'weekday evenings',
    'weekend': 'weekends',
    'flexible': 'a flexible schedule'
  };

  /** Human-readable reasons this org surfaced, for the "why" line on the card. */
  function explain(org, p, parts) {
    var reasons = [];
    var matched = (p.interests || []).filter(function (id) {
      return org.interests.indexOf(id) !== -1;
    });
    if (matched.length) {
      reasons.push(
        'Matches ' +
          matched
            .slice(0, 3)
            .map(function (id) {
              return (FYC.INTERESTS[id] || {}).label || id;
            })
            .join(' + ')
      );
    }
    // Ease, cost and commitment all have badges. Repeating them here printed
    // the same three lines under every card and buried the one that differed.
    if (parts.schedule === 1 && p.when && p.when.length && p.when.indexOf('flexible') === -1) {
      var labels = (org.when || [])
        .filter(function (w) { return p.when.indexOf(w) !== -1; })
        .map(function (w) { return WHEN_LABEL[w]; })
        .filter(Boolean);
      if (labels.length) reasons.push('Runs on ' + labels.slice(0, 2).join(' and '));
    }
    return reasons.slice(0, 3);
  }

  /**
   * The things on the card that are not reasons to go. Kept apart from the
   * reasons because the card ticks every line in that list, and a green tick
   * next to "Over your budget" reads as a recommendation.
   */
  function caveatsFor(org, p) {
    var caveats = [];
    if (org.cost > (p.budget == null ? 2 : p.budget)) caveats.push('Over your budget');
    return caveats;
  }

  /** 1–3 "how hard is this to walk into" rating, used for the ease badge. */
  function ease(org) {
    var e = ((org.gentleness || 3) + (org.solo || 3)) / 2;
    if (e >= 4.5) return { level: 3, label: 'Walk in' };
    if (e >= 3.5) return { level: 2, label: 'Low-key' };
    return { level: 1, label: 'Full-on' };
  }

  /** How many of the person's chosen interests this listing actually covers. */
  function overlapCount(org, interests) {
    return (interests || []).filter(function (id) {
      return org.interests.indexOf(id) !== -1;
    }).length;
  }

  /**
   * The first triage (2026-12-15): how well a place suits someone new to the
   * city, 0–1. A place made for newcomers, or for meeting people at all, and
   * one easy to walk into alone. It is added to the score as a bounded
   * bonus, never folded into the interests, so what someone said they miss
   * still decides and a move only tips close calls.
   */
  var NEWCOMER_MAX = 0.08;
  function newcomerFit(org, n) {
    if (!n) return 0;
    var early = n.arrived === 'notyet' || n.arrived === 'month' || n.arrived === 'months';
    var alone = (n.who || []).indexOf('alone') !== -1;
    if (!early && !alone) return 0;
    var fit = 0;
    if (org.interests.indexOf('newcomer') !== -1) fit += 0.6;
    else if (org.interests.indexOf('social') !== -1) fit += 0.35;
    if ((org.solo || 3) >= 4 && (org.gentleness || 3) >= 4) fit += 0.4;
    return clamp01(fit);
  }

  /**
   * How much a place gives someone who wants to meet people: the same faces
   * again, something to do together, a small group (connect.js, 2026-12-28).
   * Bounded below the newcomer bonus, and only for a place that covers the
   * first interest: without that it moved the top pick off what someone
   * asked for in 85 of 2,496 profiles tried.
   */
  var CONNECT_MAX = 0.06;
  // How well a place suits the one goal they named (goals.js), held to the
  // same rule: only a place that covers the first interest gets it.
  var GOAL_MAX = 0.05;

  function scoreOrg(org, p) {
    var parts = {
      interest: interestScore(org, p.interests || []),
      gentleness: gentlenessScore(org, p.comfort || 2),
      commitment: commitmentScore(org, p.commitment),
      cost: costScore(org, p.budget),
      schedule: scheduleScore(org, p.when),
      goals: goalScore(org, p.goals)
    };
    var total = 0;
    Object.keys(WEIGHTS).forEach(function (k) {
      total += WEIGHTS[k] * parts[k];
    });
    var fresh = newcomerFit(org, p.newcomer);
    total += NEWCOMER_MAX * fresh;
    var lead = (p.interests || [])[0];
    var leads = !lead || org.interests.indexOf(lead) !== -1;
    var bond = leads ? FYC.connect.fit(org, p) : 0;
    total += CONNECT_MAX * bond;
    var aim = leads ? FYC.goals.fit(org, p) : 0;
    total += GOAL_MAX * aim;

    // What someone has actually done nudges the ranking, but never drives it:
    // the stated interests, budget and comfort still decide. The pull scales
    // with how much evidence there is, up to a hard ceiling.
    var learned = null;
    if (p.learned && p.learned.ready && FYC.prefs) {
      var fit = FYC.prefs.fit(org, p.learned);
      var pull = LEARNED_MAX * p.learned.confidence;
      total = total * (1 - pull) + fit * pull;
      learned = { fit: fit, pull: pull };
    }
    var r = {
      org: org, score: total, parts: parts,
      reasons: explain(org, p, parts), caveats: caveatsFor(org, p), ease: ease(org),
      overlap: overlapCount(org, p.interests),
      newcomer: fresh,
      connect: bond,
      goal: aim,
      learned: learned
    };
    // Say so when the learned profile is why something rose.
    if (learned && learned.fit > 0.72 && r.reasons.length < 4) {
      r.reasons.push('Matches your pattern');
    }
    return r;
  }

  /**
   * Re-rank so the top of the list isn't five versions of the same thing.
   * Each time an interest is re-used by a higher-ranked result, later results
   * leaning on that same interest are nudged down.
   */
  function diversify(results, interests) {
    var used = {};
    var out = [];
    var pool = results.slice();
    while (pool.length) {
      var bestIdx = 0, bestVal = -1;
      for (var i = 0; i < pool.length; i++) {
        var r = pool[i];
        var primary = (interests || []).filter(function (id) {
          return r.org.interests.indexOf(id) !== -1;
        });
        var penalty = primary.reduce(function (acc, id) {
          return acc + (used[id] || 0);
        }, 0);
        var adj = r.score * Math.pow(0.93, penalty);
        if (adj > bestVal) { bestVal = adj; bestIdx = i; }
      }
      var chosen = pool.splice(bestIdx, 1)[0];
      (interests || []).forEach(function (id) {
        if (chosen.org.interests.indexOf(id) !== -1) used[id] = (used[id] || 0) + 1;
      });
      out.push(chosen);
    }
    return out;
  }

  /** Places that fit what was typed first, closest leading; the rest keep their order. */
  function wishFirst(list) {
    function tier(r) { return r.wish ? Math.round(r.wish.score * 10) : 0; }
    return list.slice().sort(function (a, b) { return tier(b) - tier(a); });
  }

  /**
   * @param {Object} p profile: {location, interests[], comfort 1-3, commitment,
   *                             budget 0-2, when[], goals[], name, wish}
   * @returns {{city, cityMatched, results, universal, wish}}
   */
  FYC.match = function (p) {
    p = p || {};
    p.interests = p.interests || [];
    var city = FYC.findCity(p.location);
    var pool = city ? city.orgs : [];

    var scored = pool.map(function (o) { return scoreOrg(o, p); });

    // Something specific, typed on Explore (wish.js). It is read after the
    // score and never folded into it: a place either says so or it does not.
    var wish = FYC.wish.read(p.wish, pool);
    if (wish) scored.forEach(function (r) { r.wish = wish.fit(r.org); });

    // Which of the chosen interests this city actually has listings for. An
    // interest nobody covers is reported, not quietly padded out with
    // unrelated groups that happen to score well on cost and gentleness.
    var uncovered = (p.interests || []).filter(function (id) {
      return !pool.some(function (o) { return o.interests.indexOf(id) !== -1; });
    });

    // A listing that matches none of the chosen interests is not a match,
    // unless it is about what they typed: that is them saying so.
    if ((p.interests || []).length) {
      scored = scored.filter(function (r) { return r.overlap > 0 || (r.wish && r.wish.about && r.wish.score >= 0.25); });
    }

    // Budget is a stated constraint: filter, but relax if it empties the list.
    var affordable = scored.filter(function (r) { return r.org.cost <= (p.budget == null ? 2 : p.budget); });
    var results = affordable.length >= 4 ? affordable : scored;

    results.sort(function (a, b) { return b.score - a.score; });
    results = diversify(results, p.interests);

    // Someone who named a goal is shown the best place for it first. The
    // score alone did not do that: an easier, freer place on something else
    // they picked could still lead. Only the first; the rest keep their order.
    if (p.goal) {
      for (var gi = 1; gi < results.length && !(results[0].goal > 0); gi++) {
        if (results[gi].goal > 0) { results.unshift(results.splice(gi, 1)[0]); break; }
      }
    }

    // What they typed leads, and the order above settles the rest.
    results = wishFirst(results);

    // The directories are searched by interest, so a wish that names one
    // (pottery is art) searches for that first.
    var asked = !wish ? p.interests : wish.interests.concat(p.interests.filter(function (id) {
      return wish.interests.indexOf(id) === -1;
    }));
    var uni = FYC.buildUniversal(city ? city.name : p.location, asked)
      .map(function (o) { return scoreOrg(o, p); });
    var uniWish = FYC.wish.read(p.wish, uni.map(function (r) { return r.org; }));
    if (uniWish) uni.forEach(function (r) { r.wish = uniWish.fit(r.org); });
    uni.sort(function (a, b) { return b.score - a.score; });
    uni = wishFirst(diversify(uni, p.interests));

    // Counted over the list that is shown, for the line that says so.
    var read = results.length ? wish : uniWish;
    var shown = results.length ? results : uni;
    function tally(list, k) { return list.filter(function (r) { return r.wish[k]; }).length; }

    return {
      city: city,
      learned: p.learned && p.learned.ready ? p.learned : null,
      cityMatched: !!city,
      locationText: p.location || '',
      results: results,
      universal: uni,
      wish: read && {
        words: read.words,
        all: tally(shown, 'all'),
        part: tally(shown, 'part'),
        near: shown.some(function (r) { return r.wish.score > 0; }),
        overBudget: results.length ? tally(scored, 'part') - tally(results, 'part') : 0
      },
      // Interests this city has no hand-picked listing for, so the UI can say so.
      uncovered: uncovered,
      covered: (p.interests || []).filter(function (id) { return uncovered.indexOf(id) === -1; })
    };
  };

  FYC._internals = { scoreOrg: scoreOrg, interestScore: interestScore, diversify: diversify, ease: ease, newcomerFit: newcomerFit };

  if (typeof module !== 'undefined' && module.exports) module.exports = FYC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
