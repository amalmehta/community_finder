/* community_finder — circles.
 *
 * The chat-first half of the product. A circle is a small, vetted, local group
 * that talks in a group thread for as long as it takes, and only once it has
 * actually been a conversation can anyone propose doing something in person.
 *
 * Like social.js, this whole file is inert without a backend: served
 * statically the Circles tab never appears and no network call is made.
 */
(function () {
  'use strict';
  var FYC = window.FYC;

  var S = {
    user: null,
    poll: null,
    openId: null,
    pane: 'chat',          // which pane of an open circle is showing
    trust: null,
    capRange: { min: 3, max: 6, default: 5 },
    size: null,            // 'small' or 'full' once picked: which circles the list shows
    wantsRule: { maxChars: 140, minChars: 8 },
    safety: [],
    onReadiness: null,     // set while a circle is open; keeps the Plan tab's count live
    planAsk: 'Say how you will get there: where you are setting off from, when, and how.'
  };

  // ---------- helpers ----------
  // el/$/api/label/ago come from dom.js now. They were a local copy on
  // purpose — so this file depended on no other feature file — and it still
  // does not; the copies had simply drifted, ago() most visibly.
  var D = window.FYC_DOM;
  // Which view is current. See FYC_DOM.turnstile.
  var views = D.turnstile();
  var el = D.el, $ = D.$, api = D.api, label = D.label, ago = D.ago;

  /** Whether a URL from the server is safe to put in an href. Only http(s):
   *  every other scheme either does nothing useful here or does something
   *  nobody asked for — `javascript:` runs in this origin, with this session. */
  function webLink(url) { return /^https?:\/\//i.test(String(url || '')); }

  function icon(id) { return (FYC.INTERESTS[id] || {}).icon || ''; }
  /* The drawn half, guarded: a missing drawing is null and el() drops it. */
  function art() { return window.FYC_ART || null; }
  function faceFor(id) { return D.face(String(id).replace('person-', '')); }
  function joined() { return !!(S.user && S.user.joined); }
  /* The emoji stays as the fallback, so a chip is never label-only. */
  function pic(id) {
    var A = art();
    return (A && A.pictogram(id)) || el('span', { 'aria-hidden': 'true', text: icon(id) });
  }

  function whenText(ms) {
    if (!ms) return 'time to be decided';
    var d = new Date(ms);
    return d.toLocaleString(undefined, {
      weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
  }

  function hoursText(n) {
    var h = Math.round(n * 10) / 10;
    return (h === Math.round(h) ? String(h) : h.toFixed(1)) + (h === 1 ? ' hour' : ' hours');
  }

  function days(n) { return n + (n === 1 ? ' day' : ' days'); }

  function dateText(ms) {
    if (!ms) return 'a while back';
    return new Date(ms).toLocaleDateString(undefined,
      { month: 'long', day: 'numeric', year: 'numeric' });
  }

  function names(list) {
    if (!list.length) return '';
    if (list.length === 1) return list[0];
    return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
  }

  /* The ceiling on the chat phase.
   *
   * Ramirez & Zhang (2007) found that partners who moved from online to
   * face-to-face early did better, and that those who left it late did worse
   * than partners who never met at all. A circle that has been able to meet
   * for weeks and has not is not getting to know each other — it is avoiding,
   * and this is the one place the app says so. */
  function driftBlock(c) {
    var d = c.drift;
    if (!d || d.stage === 'none' || d.stage === 'ok') return null;

    if (d.stage === 'planned') {
      return el('div', { class: 'notice' }, [
        el('b', { text: 'Something is in the diary. ' }),
        whenText(d.next) + '.' + (d.metBefore ? '' : ' First time for this circle.')
      ]);
    }
    var drifting = d.stage === 'drifting';
    return el('div', { class: 'notice drift' + (drifting ? ' bad' : '') }, [
      el('b', { text: drifting ? 'This circle is avoiding it. ' : 'Time to meet. ' }),
      d.metBefore
        ? 'It has been ' + days(d.days) + ' since you last did anything together.'
        : 'You have been able to meet for ' + days(d.days) + ' and have not.',
      el('p', { class: 'hint', text: 'Propose something small.' })
    ]);
  }

  /* Hours, not messages.
   *
   * Hall (2018): about 50 hours together to a casual friend, 90 to a friend,
   * 200+ to a close friend. Only time people confirm they actually spent
   * together counts — a circle with four hundred messages and no hours should
   * be able to see that about itself. */
  function hoursBlock(c) {
    var mine = c.hours.mine;
    var next = mine.next;
    var done = next ? pct(mine.hours, next.hours) : 100;
    return el('div', { class: 'hours' }, [
      el('div', { class: 'ready-head' }, [
        el('b', { text: 'Hours together' }),
        el('span', { class: 'badge', text: 'you: ' + hoursText(mine.hours) })
      ]),
      el('div', { class: 'quorum' }, [
        el('div', { class: 'quorum-fill', style: 'width:' + done + '%' })
      ]),
      el('p', { class: 'hint', text: next
        ? hoursText(next.hours) + ' is roughly where people become ' + next.label + '.'
          + (mine.reached ? ' You are past ' + mine.reached.label + '.' : '')
        : 'Past 200 hours — close friends, by the numbers.' }),
      el('p', { class: 'hint', text: c.met
        ? hoursText(c.hours.circle) + ' across ' + c.met + (c.met === 1 ? ' meetup' : ' meetups') + '.'
        : 'Only time together counts, not messages.' })
    ]);
  }

  /* Questions that get harder as the circle earns them.
   *
   * Aron et al. (1997) walked strangers up three sets of escalating questions
   * and got more closeness in forty-five minutes than small talk ever
   * produces; the escalation is the mechanism. Reis & Shaver add the
   * condition — disclosure only builds closeness if someone responds to it —
   * so a set opens only once the one below it has actually been answered, by
   * more than one person. A circle cannot skip to the deep end by waiting. */
  function disclosureBlock(c, sets) {
    var d = c.disclosure;
    if (!d) return null;
    var list = sets && sets.length ? sets : FYC.PROMPT_SETS;
    return el('details', { class: 'fold ladder-box' }, [
      el('summary', {}, [
        el('span', { text: 'How deep the questions go' }),
        el('span', { class: 'badge', text: d.label.toLowerCase() + ' \u00b7 ' + d.depth + ' of ' + d.of })
      ]),
      el('ol', { class: 'ladder' }, list.map(function (s) {
        return el('li', { class: s.depth < d.depth ? 'done' : s.depth === d.depth ? 'now' : '' }, [
          el('b', { text: s.label }),
          el('span', { text: ' — ' + s.note })
        ]);
      })),
      el('p', { class: 'hint', text: d.needed
        ? d.answered + ' of ' + d.needed + ' answered by ' + d.answeredBy
          + ' or more of you opens the next set.'
        : 'Every set is open.' })
    ]);
  }

  /* Somebody answered and nobody said anything back.
   *
   * This is the failure mode Reis & Shaver's model predicts: the disclosure
   * happened, the response did not, and the person who went first is worse off
   * than if they had said nothing. Never shown to the person it happened to.
   *
   * "Ask about it" first, because a follow-up question is what reads as
   * listening (West et al. 2025), and answering your own question instead
   * reads as not having heard (Brooks & Yeomans 2025). */
  function respondBlock(c) {
    var r = c.respond;
    if (!r) return null;
    return el('div', { class: 'notice drift' }, [
      el('b', { text: r.display + ' answered and nobody replied. ' }),
      'That was ' + ago(r.at) + '. Ask about it before you give your own answer.'
    ]);
  }

  /* Entitativity: whether a set of people reads as a unit or as an aggregate.
   *
   * Campbell (1958) named the thing; Lickel, Hamilton et al. (2000) worked out
   * what drives the perception — interaction, shared goals, duration, and how
   * much the group matters to its members. Postmes et al. (2005) add that an
   * identity built out of what the members themselves say is held harder than
   * one deduced from a label handed to them. A circle had interaction and
   * duration and nowhere to show either, and the only person who had ever
   * said what it was for was the host. */
  function storyCard(host, c, members) {
    var st = c.story;
    if (!st) return;
    var all = members || [];
    var said = all.filter(function (p) { return p.wants; });
    var me = all.filter(function (p) { return p.id === (S.user && S.user.id); })[0];
    var err = errLine();

    var line = ['Talking since ' + dateText(st.since)];
    if (st.days) line.push(days(st.days) + ' of it');
    if (c.met) line.push(c.met === 1 ? 'one time together' : c.met + ' times together');
    if (c.hours.circle) line.push(hoursText(c.hours.circle) + ' between you');

    // S.wantsRule is what the server sent and nothing read; this read
    // st.maxChars instead, so if the server ever stopped sending it the
    // attribute became the string "undefined" and the cap quietly vanished.
    // One of the two had to go, and the one with a default is the one to keep.
    var rule = S.wantsRule || {};
    var want = el('textarea', { rows: '2', maxlength: String(st.maxChars || rule.maxChars || 140),
      placeholder: 'One line — what you want out of this circle' });
    want.value = me ? me.wants : '';

    var floor = st.minChars || rule.minChars || 8;
    async function save(text, btn) {
      err.hidden = true;
      // The floor was only ever enforced on the server, so a line that was
      // too short made a round trip to come back refused. Saying so here is
      // immediate, and an empty box still means "take mine down".
      if (text && text.length < floor) {
        return showErr(err, new Error('A few more words — ' + floor + ' characters at least.'));
      }
      if (btn) btn.disabled = true;
      try {
        await api('POST', '/api/circles/' + c.id + '/wants', { wants: text });
        openCircle(c.id);
      } catch (e) { showErr(err, e); if (btn) btn.disabled = false; }
    }

    host.appendChild(el('article', { class: 'card story' }, [
      el('h3', { text: 'What this circle is' }),
      c.goal ? goalLine(c) : null,
      el('p', { class: 'where', text: line.join(' · ') }),
      st.regulars.length
        ? el('p', { class: 'hint', text: names(st.regulars)
            + (st.regulars.length === 1 ? ' has' : ' have') + ' been at '
            + (st.occurrences === 2 ? 'both of them.' : 'all ' + st.occurrences + ' of them.') })
        : null,
      said.length
        ? el('ul', { class: 'wants' }, said.map(function (p) {
            return el('li', {}, [
              el('b', { text: p.display + ' — ' }),
              el('span', { text: p.wants })
            ]);
          }))
        : null,
      el('p', { class: 'hint', text: said.length
        ? said.length + ' of ' + all.length + ' have said what they came for.'
        : 'Nobody has said what they came for yet.' }),
      err,
      el('label', { class: 'field' }, [
        el('span', { text: me && me.wants ? 'Your line' : 'Add yours' }), want
      ]),
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: function (ev) {
          save(want.value, ev.currentTarget);
        } }, [me && me.wants ? 'Save' : 'Add it']),
        me && me.wants
          ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function (ev) {
              save('', ev.currentTarget);
            } }, ['Take mine down'])
          : null
      ])
    ]));
  }

  function loading(text) {
    // Swapping a panel for a spinner said nothing at all to a screen
    // reader; role=status reads the line out as the panel changes.
    return el('div', { class: 'card loading', role: 'status' }, [
      el('span', { class: 'spinner', 'aria-hidden': 'true' }),
      el('span', { text: text })
    ]);
  }

  // These two moved to dom.js, where social.js can reach them: it had been
  // writing the same line out by hand in six places.
  var errLine = D.errLine, showErr = D.showErr, guard = D.guard;

  // ---------- the unread badge ----------
  /** Take the count off the tab. enable() used to skip the refresh when
   *  nobody was signed in, which left the previous person's number on it —
   *  the Circles tab stays visible after signing out, so it carried on
   *  telling a signed-out visitor that three things were waiting for them. */
  function clearBadge() {
    D.flag('people-dot', 'circles', 0);
  }

  /** @param {Object} [given] an /api/unread payload the caller already has. */
  async function refreshBadge(given) {
    if (!joined() || !document.getElementById('people-dot')) return;
    try {
      // renderList has just fetched this to build the list. Asking again is a
      // third request per render, identical to the second.
      var r = given || await api('GET', '/api/unread');
      // A dot on People, shared with the inbox, and said in words by flag().
      D.flag('people-dot', 'circles', r.circles + r.pending);
    } catch (e) { /* offline */ }
  }

  // ---------- trust ----------
  // The vetting ladder, stated plainly. People will only climb it if they can
  // see the rungs.
  function trustCard(t) {
    var steps = [
      { tier: 1, label: 'Verified', note: 'a confirmed email address' },
      { tier: 2, label: 'Introduced', note: 'city, three interests and a couple of sentences about you' },
      { tier: 3, label: 'Vouched for', note: 'two people who have talked with you in a circle' }
    ];
    return el('details', { class: 'fold trust' }, [
      el('summary', { text: 'Your standing: ' + t.label }),
      el('ol', { class: 'ladder' }, steps.map(function (s) {
        return el('li', { class: t.tier >= s.tier ? 'done' : '' }, [
          el('b', { text: s.label }),
          el('span', { text: ' — ' + s.note })
        ]);
      })),
      t.missing.length ? el('p', { class: 'hint nudge', text: 'Next: ' + t.missing[0] }) : null
    ]);
  }

  // ---------- readiness ----------
  var WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  function numberWord(n) { return WORDS[n] || String(n); }

  /** A percentage that is a number. Both of these divided by a figure the
   *  server supplies, and a zero denominator reached the DOM as
   *  style="width:NaN%", which is invalid, so the bar silently drew empty. */
  function pct(have, of) {
    if (!of) return 0;
    return Math.max(0, Math.min(100, Math.round(have / of * 100)));
  }

  /** The gate, as a thing you can look at and see how far along you are. */
  function readinessBlock(r, opts) {
    var o = opts || {};
    return el('div', { class: 'ready' + (r.ready ? ' is-ready' : '') }, [
      el('div', { class: 'ready-head' }, [
        el('b', { text: r.ready ? 'Ready to plan something' : 'Talking first' }),
        // On a card in the list the raw count is noise: the circle's own Plan
        // tab carries it, labelled, where it is the thing you are working on.
        o.quiet ? null : el('span', { class: 'badge', text: r.done + ' of ' + r.of })
      ]),
      o.quiet ? null : el('ul', { class: 'ready-list' }, r.checks.map(function (c) {
        // Four of them are floors. The last one is a ceiling, and it is the
        // only part of the gate a circle can fail by talking more.
        var ceiling = c.max !== undefined;
        var unit = c.unit || '';
        var done = ceiling ? c.have <= c.max : c.have >= c.need;
        return el('li', { class: done ? 'done' : '' }, [
          el('span', { class: 'tick', 'aria-hidden': 'true', text: done ? '✓' : '·' }),
          el('span', { text: ceiling
            ? c.have + unit + ' ' + c.label + ' — ' + c.max + unit + ' or less'
            : Math.min(c.have, c.need) + ' of ' + c.need + ' ' + c.label })
        ]);
      })),
      // "All five" was typed in, two lines under a count that comes from the
      // server. Change the gate and one of them is wrong, and it is the one
      // that reads like the rule.
      o.quiet ? null : el('p', { class: 'hint', text: r.ready
        ? 'Anyone can propose something now.'
        : 'All ' + numberWord(r.of) + ' before anyone can propose a meetup.' })
    ]);
  }

  function liveLine(c) {
    // How many people, and whether it has gone quiet. It used to also print
    // the week's message count and how many of them had spoken · numbers the
    // app had because it could count them, not because anyone wanted them.
    var bits = [c.members + ' of ' + c.cap + ' people'];
    if (c.live.messages === 0) bits.push('no conversation yet');
    else if (c.live.week === 0) bits.push('quiet since ' + ago(c.live.lastAt, 'never'));
    return bits.join(' · ');
  }

  // ---------- circle cards ----------
  function interestBadges(ids, mineIds) {
    return el('div', { class: 'badges' }, ids.map(function (i) {
      var on = (mineIds || []).indexOf(i) !== -1;
      return el('span', { class: 'badge' + (on ? ' hit' : '') }, [
        pic(i), el('span', { text: label(i) })
      ]);
    }));
  }

  function myCircleCard(c, unread) {
    return el('article', {
      // Without a label, a button's accessible name is computed from every
      // word inside it — so this one announced as "Thursday night board
      // games, Somerville, 3 to vet, 5 new, Somerville · 4 of 6 people ·
      // quiet since 2d ago · you host, Talking first, 4 of 5…" in one
      // breath, and the heading inside stopped being reachable as a heading.
      // The button is called the circle; the rest is what is in it.
      class: 'card circle mine', role: 'button', tabindex: '0', 'aria-label': c.name,
      onclick: function () { openCircle(c.id); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCircle(c.id); } }
    }, [
      el('div', { class: 'person-top' }, [
        el('h3', { text: c.name }),
        el('div', { class: 'badges tight' }, [
          c.myRole === 'host' && c.pending
            ? el('span', { class: 'badge unread', text: c.pending + ' to vet' }) : null,
          unread ? el('span', { class: 'badge unread', text: unread + ' new' }) : null
        ])
      ]),
      el('p', { class: 'where', text: c.city + ' · ' + liveLine(c) + (c.myRole === 'host' ? ' · you host' : '') }),
      // No interest chips here. You are in this circle; you know what it is
      // about, and the row of labels repeated its own name back at you.
      readinessBlock(c.readiness, { quiet: true }),
      respondBlock(c),
      driftBlock(c),
      c.stale && (!c.drift || c.drift.stage === 'none' || c.drift.stage === 'ok')
        ? el('p', { class: 'hint nudge', text: 'Quiet for a while. Post a question.' }) : null
    ]);
  }

  function applyBox(c, onDone) {
    var answer = el('textarea', { rows: '3', maxlength: '1000', placeholder: 'Your answer' });
    var err = errLine();
    var count = el('p', { class: 'hint', text: '0 characters — 40 or more' });
    answer.addEventListener('input', function () {
      var n = answer.value.trim().length;
      count.textContent = n + ' character' + (n === 1 ? '' : 's') + (n >= 40 ? ' — that will do' : ' — 40 or more');
    });
    return el('div', { class: 'applybox' }, [
      el('p', { class: 'quoted', text: c.question }),
      el('p', { class: 'hint', text: c.apply.waitlist
        ? 'The circle is full, so this joins the waiting list. The host still reads it.'
        : 'The host reads this, and so do the members. Two of them can wave you in without the host.' }),
      answer, count, err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: async function (ev) {
          err.hidden = true;
          var btn = ev.currentTarget;
          btn.disabled = true;
          try {
            await api('POST', '/api/circles/' + c.id + '/apply', { answer: answer.value });
            onDone();
          } catch (e) { showErr(err, e); btn.disabled = false; }
        } }, ['Send it'])
      ])
    ]);
  }

  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  /**
   * Above the circles open to you: whether they are ordered by how you would
   * fit in, and the way to change that. The answers are on this device until
   * this button sends them; nothing is sent without it.
   */
  function fitCard(data) {
    var me = data.personality;
    if (!me) return null;
    var local = window.FYC_PERSONALITY ? window.FYC_PERSONALITY.answers() : null;
    var err = errLine();
    var kids;
    if (me.sent) {
      // Answered again on You since they were sent: offer the newer ones.
      var newer = local && window.FYC_PERSONALITY.takenAt() > (me.takenAt || 0);
      kids = [
        el('p', { class: 'hint', text: 'Ordered by shared interests first, then by how you would fit in: close to the members ' +
          'on warmth, organisation and curiosity, with a mix of talkers and listeners. Nobody sees your answers or scores.' +
          (newer ? ' You have answered again since you sent them.' : '') }),
        el('div', { class: 'actions' }, [
          newer ? el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
            await api('POST', '/api/vetting/bigfive', { answers: local });
            renderList();
          }) }, ['Send my newer answers']) : null,
          el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
            await api('DELETE', '/api/vetting/bigfive');
            renderList();
          }) }, ['Remove my answers from the server'])
        ])
      ];
    } else if (local) {
      kids = [
        el('p', { class: 'hint', text: 'Order these by how you would fit in? This sends your twenty personality answers to the ' +
          'server. Nobody sees them or your scores; when you apply, the host (and the members, once there are three) see one line ' +
          'on how you would round out the circle. ' +
          'It needs ' + (['', 'one', 'two', 'three', 'four', 'five'][me.minMembers] || me.minMembers) +
          ' members of a circle to have sent theirs.' }),
        el('div', { class: 'actions' }, [el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
          await api('POST', '/api/vetting/bigfive', { answers: local });
          renderList();
        }) }, ['Send my answers'])])
      ];
    } else {
      kids = [
        el('p', { class: 'hint', text: 'Twenty short personality statements would let these be ordered by how you would fit in. ' +
          'They stay on this device until you send them.' }),
        window.FYC_PERSONALITY ? el('div', { class: 'actions' }, [el('button', { class: 'btn ghost sm', type: 'button',
          onclick: function () { window.FYC_PERSONALITY.retake(); } }, ['Answer them'])]) : null
      ];
    }
    return el('div', { class: 'fit-card' }, kids.concat([err]));
  }

  // ---------- goals (2026-12-28) ----------
  /** Your own goal, off this device. It is compared here and never sent:
   *  the list comes down with each circle's goal, and is ordered here. */
  function myGoal() {
    var p = window.FYC_PLAN && window.FYC_PLAN.profile ? window.FYC_PLAN.profile() : null;
    return p && FYC.goals.get(p.goal) ? p.goal : null;
  }
  function goalLine(c) {
    return el('p', { class: 'circle-goal', text: (c.goal === myGoal() ? 'Your goal too: ' : 'Working towards: ') + FYC.goals.text(c.goal) });
  }
  /** Circles near you with your goal first; otherwise the server's order. */
  function goalFirst(list) {
    var g = myGoal();
    if (!g) return list;
    var same = function (c) { return c.sameCity && c.goal === g; };
    return list.filter(same).concat(list.filter(function (c) { return !same(c); }));
  }

  function discoverCard(c, onChange) {
    var body = [];
    body.push(el('div', { class: 'person-top' }, [
      el('h3', { text: c.name }),
      el('span', { class: 'badge', text: c.overlap ? c.overlap + ' shared' : c.city })
    ]));
    body.push(el('p', { class: 'where', text: c.city + ' · ' + liveLine(c) + ' · host ' + (c.hostName || '—') }));
    body.push(el('p', { class: 'blurb', text: c.blurb }));
    if (c.goal) body.push(goalLine(c));
    body.push(interestBadges(c.interests, c.overlapIds));
    // How you would round out the members' mix, from the server, which never
    // sends anyone's scores: one line naming traits, or nothing.
    if (c.fit) body.push(el('p', { class: 'circle-fit', text: 'With you in it: ' + lower(c.fit) }));
    body.push(readinessBlock(c.readiness, { quiet: true }));

    if (c.myApplication) {
      var st = c.myApplication.status;
      body.push(el('p', { class: 'hint', text:
        st === 'pending' ? 'You applied ' + ago(c.myApplication.at) + '. The circle is reading it.'
        : st === 'waitlisted' ? 'On the waiting list.'
        : st === 'declined' ? 'They said no this time.'
        : 'Approved.' }));
      if (st === 'pending' || st === 'waitlisted') {
        var wErr = errLine();
        body.push(wErr);
        body.push(el('div', { class: 'actions' }, [
          el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(wErr, async function () {
            await api('DELETE', '/api/circles/' + c.id + '/apply');
            onChange();
          }) }, ['Withdraw'])
        ]));
      }
    } else if (c.apply.ok) {
      var slot = el('div');
      body.push(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: function (ev) {
          ev.currentTarget.hidden = true;
          slot.appendChild(applyBox(c, onChange));
        } }, [c.apply.waitlist ? 'Ask to join the waiting list' : 'Answer the question to join'])
      ]));
      if (c.apply.why) body.push(el('p', { class: 'hint', text: c.apply.why }));
      body.push(slot);
    } else if (c.apply.why) {
      body.push(el('p', { class: 'hint locked', text: c.apply.why }));
    }

    return el('article', { class: 'card circle' }, body);
  }

  // ---------- how many of you (2026-12-29) ----------
  /** Three ways to do this with other people, by how many. A buddy is a pact
   *  on one place, so it starts from Up next; the other two are circles. */
  var SIZES = {
    small: { name: 'Small circle', sub: '3 or 4 people', start: 4, fits: function (c) { return c.cap <= 4; } },
    full: { name: 'Full circle', sub: '5 or 6 people', start: 6, fits: function (c) { return c.cap > 4; } }
  };

  function modePicker(onPick) {
    var btns = {};
    var buddies = window.FYC_BUDDIES;
    function choice(name, sub, attrs) {
      return el('button', Object.assign({ class: 'choice', type: 'button' }, attrs), [
        el('b', { text: name }), el('span', { text: sub })
      ]);
    }
    var kids = [];
    if (buddies && buddies.on()) {
      kids.push(choice('Accountability buddy', 'Just the two of you', { onclick: function () { buddies.start(); } }));
    }
    Object.keys(SIZES).forEach(function (k) {
      btns[k] = choice(SIZES[k].name, SIZES[k].sub, {
        'aria-pressed': S.size === k ? 'true' : 'false',
        onclick: function () {
          S.size = S.size === k ? null : k;
          Object.keys(btns).forEach(function (n) { btns[n].setAttribute('aria-pressed', S.size === n ? 'true' : 'false'); });
          onPick();
        }
      });
      kids.push(btns[k]);
    });
    return el('div', { class: 'modes', role: 'group', 'aria-label': 'How many of you' }, [
      el('h2', { text: 'How many of you?' }),
      el('div', { class: 'choices' }, kids)
    ]);
  }

  /** How many people a circle holds, as buttons: `from` is the fewest that
   *  can be asked for, which is everyone already in it. */
  function sizePicker(value, from) {
    var lo = Math.max(S.capRange.min, from || 0);
    var hi = Math.max(S.capRange.max, lo);
    var now = Math.min(hi, Math.max(lo, value));
    var row = el('div', { class: 'pills', role: 'group', 'aria-label': 'How many people, you included' });
    for (var n = lo; n <= hi; n++) {
      row.appendChild(el('button', {
        class: 'pill', type: 'button', value: String(n), 'aria-pressed': n === now ? 'true' : 'false',
        onclick: function (ev) {
          now = Number(ev.currentTarget.value);
          Array.prototype.forEach.call(row.children, function (b) {
            b.setAttribute('aria-pressed', Number(b.value) === now ? 'true' : 'false');
          });
        }
      }, [String(n)]));
    }
    return {
      node: el('div', { class: 'field' }, [el('span', { text: 'How many people, you included' }), row]),
      value: function () { return now; }
    };
  }

  // ---------- starting one ----------
  function createForm(prefill, onDone) {
    var pre = prefill || {};
    var picked = {};
    (pre.interests || []).forEach(function (i) { picked[i] = true; });

    var name = el('input', { type: 'text', maxlength: '60', value: pre.name || '', placeholder: 'e.g. Thursday night board games, Somerville' });
    var city = el('input', { type: 'text', maxlength: '60', value: pre.city || '', placeholder: 'Your city' });
    var blurb = el('textarea', { rows: '3', maxlength: '400', placeholder: 'Who is this for, and what would you eventually like to do together?' });
    var question = el('input', { type: 'text', maxlength: '200', value: pre.question || '', placeholder: 'What will you ask people before letting them in?' });
    var cap = sizePicker(S.size ? SIZES[S.size].start : S.capRange.default);
    var minTrust = el('select', {}, [
      el('option', { value: '1', text: 'Verified — a confirmed email' }),
      el('option', { value: '2', text: 'Introduced — a filled-in profile' }),
      el('option', { value: '3', text: 'Vouched for — two people already stand for them' })
    ]);
    if (pre.blurb) blurb.value = pre.blurb;
    var goal = el('select', {}, [el('option', { value: '', text: 'Nothing in particular' })].concat(
      FYC.GROUPS.map(function (grp) {
        return el('optgroup', { label: grp.label }, FYC.goals.LIST.filter(function (x) {
          return FYC.INTERESTS[x.interest].group === grp.id;
        }).map(function (x) { return el('option', { value: x.id, text: x.label }); }));
      })));
    goal.value = myGoal() || '';

    var pills = el('div', { class: 'groups' }, FYC.GROUPS.map(function (grp) {
      return el('div', { class: 'group' }, [
        el('h3', { text: grp.label }),
        el('div', { class: 'pills' }, grp.interests.map(function (i) {
          var btn = el('button', {
            type: 'button', class: 'pill', 'data-pick': i.id,
            'aria-pressed': picked[i.id] ? 'true' : 'false',
            onclick: function () {
              btn.setAttribute('aria-pressed', btn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
            }
          }, [pic(i.id), el('span', { text: i.label })]);
          return btn;
        }))
      ]);
    }));

    var err = errLine();
    var form = el('article', { class: 'card' }, [
      el('h3', { text: 'Start a circle' }),
      el('p', { class: 'hint', text: 'You read the answers and decide who comes in.' }),
      el('label', { class: 'field' }, [el('span', { text: 'Name' }), name]),
      el('label', { class: 'field' }, [el('span', { text: 'City' }), city]),
      el('label', { class: 'field' }, [el('span', { text: 'What it is' }), blurb]),
      el('label', { class: 'field' }, [
        el('span', { text: 'The joining question' }),
        question,
        el('p', { class: 'hint', text: 'Ask something a drive-by cannot answer.' })
      ]),
      el('label', { class: 'field' }, [
        el('span', { text: 'Working towards' }), goal,
        el('p', { class: 'hint', text: 'Shown on the circle. People here with the same goal see it first.' })
      ]),
      el('div', { class: 'field' }, [el('span', { text: 'Interests (up to four)' }), pills]),
      cap.node,
      el('label', { class: 'field' }, [el('span', { text: 'Who may apply' }), minTrust]),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: async function (ev) {
          err.hidden = true;
          var btn = ev.currentTarget;
          var ids = Array.prototype.slice.call(pills.querySelectorAll('[aria-pressed="true"]'))
            .map(function (b) { return b.getAttribute('data-pick'); }).slice(0, 4);
          btn.disabled = true;
          try {
            var out = await api('POST', '/api/circles', {
              name: name.value, city: city.value, blurb: blurb.value, question: question.value,
              interests: ids, goal: goal.value, cap: cap.value(), minTrust: Number(minTrust.value)
            });
            onDone(out.circle.id);
          } catch (e) { showErr(err, e); btn.disabled = false; }
        } }, ['Create it'])
      ])
    ]);
    return form;
  }

  // ---------- the list ----------
  /**
   * What a circle is, and the three fields it takes to join one.
   *
   * One sentence, then the form, then the detail. On a phone the other order
   * put the first field below the fold behind a paragraph and three bullets,
   * which is a lot of reading to do before being allowed to do anything.
   */
  function invitation(host) {
    host.innerHTML = '';
    // Not .screen-head: that is a flex row for a title and the one action a
    // screen is for, so a sentence dropped into it sat beside the title and
    // squeezed it into a column on a phone.
    host.appendChild(el('div', { class: 'intro-head' }, [
      el('h2', { text: 'Circles' }),
      el('p', { class: 'hint', text: 'Small local groups — three to six people — that talk '
        + 'first and only decide to meet once the conversation is real.' })
    ]));

    var social = window.FYC_SOCIAL;
    if (social && S.user) {
      host.appendChild(social.joinCard('Circles are people, so there are a few short steps first. About four minutes.',
        function () { renderList(); }));
    } else if (social && social.authCard) {
      host.appendChild(social.authCard({
        lead: 'Circles need an account, because other people are in them.',
        onDone: function () { renderList(); }
      }));
    }

    host.appendChild(el('article', { class: 'card' }, [
      el('h3', { text: 'How they work' }),
      el('ul', { class: 'plain' }, [
        el('li', { text: 'You apply with a written answer, and a host reads it. Nobody is '
          + 'seated at a table with strangers on day one.' }),
        el('li', { text: 'The group talks first. One question at a time, and it earns the '
          + 'next set by answering the last.' }),
        el('li', { text: 'A meetup is proposed only once the conversation is real — and it '
          + 'is the group that decides, not us.' }),
        el('li', { text: 'Everything on Explore works without any of this.' })
      ])
    ]));
  }

  async function renderList() {
    var mine = views.take();
    stop();
    S.openId = null;
    S.pane = 'chat';
    S.onReadiness = null;
    var host = $('#circles-body');
    // Signed out: say what this is and offer the way in, rather than asking
    // the server a question it will answer with 401.
    if (!joined()) return invitation(host);
    host.innerHTML = '';
    host.appendChild(loading('Looking for circles near you…'));

    var data, unread;
    try {
      // Independent of each other, so they go together rather than one after
      // the other: this is the slowest route in the app and the list waits on
      // the sum of them.
      var both = await Promise.all([
        api('GET', '/api/circles'),
        api('GET', '/api/unread')
      ]);
      data = both[0];
      unread = both[1];
    } catch (e) {
      if (!views.current(mine)) return;
      host.innerHTML = '';
      host.appendChild(el('p', { class: 'err', role: 'alert', text: e.message }));
      return;
    }
    if (!views.current(mine)) return;
    host.innerHTML = '';
    S.trust = data.trust;
    // S.rule was assigned here and read nowhere. The gate's own numbers come
    // down on each circle's `readiness`, which is what the screen draws.
    S.capRange = data.capRange;

    var unreadBy = {};
    (unread.byCircle || []).forEach(function (r) { unreadBy[r.circle_id] = r.unread; });

    // Starting one is the action this screen offers, so it sits in the header
    // rather than under twelve cards at the bottom of the page.
    var slot = el('div');
    var startBtn = data.trust.tier >= 2
      ? el('button', { class: 'btn sm', type: 'button', onclick: function (ev) {
          ev.currentTarget.hidden = true;
          slot.appendChild(createForm({ city: data.me.city || '', question: FYC.PROMPTS[0] },
            function (id) { openCircle(id); }));
          slot.scrollIntoView({ block: 'center' });
        } }, ['Start a circle'])
      : null;

    // People's title and its bar, with this screen's one action beside the
    // title. Without a bar (no account), Circles is the title, as before.
    var bar = window.FYC_PEOPLE_BAR ? window.FYC_PEOPLE_BAR('circles', startBtn) : null;
    host.appendChild(bar || el('div', { class: 'screen-head' }, [
      el('h2', { text: 'Circles' }),
      startBtn
    ]));
    host.appendChild(slot);
    var missed = window.FYC_JOINING.missedNote(data.turningUp, renderList);
    if (missed) host.appendChild(missed);
    host.appendChild(modePicker(function () { drawOpen(); }));

    if (data.mine.length) {
      host.appendChild(el('div', { class: 'results-head sub' }, [el('h2', { text: 'Yours' })]));
      data.mine.forEach(function (c) { host.appendChild(myCircleCard(c, unreadBy[c.id] || 0)); });
    }

    host.appendChild(el('div', { class: 'results-head sub' }, [
      el('h2', { text: data.mine.length ? 'Others near you' : 'Open to you' })
    ]));

    // Drawn again on its own when a size is picked: the list is already here,
    // so there is nothing to ask the server, and the button keeps its focus.
    var openBox = el('div');
    host.appendChild(openBox);
    function drawOpen() {
      openBox.innerHTML = '';
      var size = S.size && SIZES[S.size];
      var list = size ? data.circles.filter(size.fits) : data.circles;
      if (!list.length) {
        openBox.appendChild(el('div', { class: 'card empty' }, [
          (art() && art().scene('circles')) || null,
          el('h2', { text: size && data.circles.length ? 'No ' + lower(size.name) + ' open to you yet.' : 'Nothing open to you yet.' }),
          el('p', { text: data.trust.tier >= 2
            ? 'Start one — they begin at three people.'
            : 'Verify your email on the You tab to start one.' })
        ]));
        return;
      }
      var fc = fitCard(data);
      if (fc) openBox.appendChild(fc);
      goalFirst(list).slice(0, 12).forEach(function (c) {
        openBox.appendChild(discoverCard(c, renderList));
      });
    }
    drawOpen();

    // Reference, not news: folded away under what it currently says about you.
    host.appendChild(trustCard(data.trust));

    refreshBadge(unread);
  }

  // ---------- one circle ----------
  function stop() {
    // D.every returns its own canceller rather than a numeric id.
    if (S.poll) { S.poll(); S.poll = null; }
  }

  async function openCircle(id) {
    var mine = views.take();
    stop();
    S.openId = id;
    var host = $('#circles-body');
    host.innerHTML = '';
    host.appendChild(loading('Opening…'));

    var d;
    try { d = await api('GET', '/api/circles/' + id); }
    catch (e) {
      if (!views.current(mine)) return;
      host.innerHTML = '';
      host.appendChild(el('p', { class: 'err', role: 'alert', text: e.message }));
      return;
    }
    // Another circle, or the list, was opened while this one was loading.
    // Painting now would interleave two circles into one host.
    if (!views.current(mine)) return;
    host.innerHTML = '';
    S.safety = d.safety || [];
    S.meetNeeds = d.meetNeeds || [];
    S.turningUp = d.turningUp || null;
    if (d.planAsk) S.planAsk = d.planAsk;
    if (d.wants) S.wantsRule = d.wants;
    var c = d.circle;

    var faces = null;
    if (art() && d.members && d.members.length) {
      faces = el('span', { class: 'av-stack' }, d.members.slice(0, 6).map(function (m) { return D.face(m.id, 26); }));
    }
    host.appendChild(el('div', { class: 'detail-head' }, [
      el('button', { class: 'back-btn', type: 'button', 'aria-label': 'All circles',
        onclick: function () { renderList(); } }, ['\u2190']),
      el('div', { class: 'detail-title' }, [
        el('h2', { text: c.name }),
        el('p', { text: c.city + ' · ' + liveLine(c) + (c.status === 'closed' ? ' · closed' : '') }),
        // The people, not a count of them. Only ever the real member list —
        // a card with no members behind it gets nothing rather than extras.
        faces
      ])
    ]));

    if (!c.myRole) {
      // The shopfront. No conversation, no member list.
      host.appendChild(el('article', { class: 'card' }, [
        el('p', { class: 'blurb', text: c.blurb }),
        c.goal ? goalLine(c) : null,
        interestBadges(c.interests, c.overlapIds),
        readinessBlock(c.readiness, { quiet: true })
      ]));
      host.appendChild(el('article', { class: 'card' }, [
        el('h3', { text: 'To join' }),
        el('p', { class: 'hint', text: 'Answer the circle’s question.' }),
        c.apply.ok ? applyBox(c, function () { openCircle(id); })
          : el('p', { class: 'hint locked', text: c.apply.why || 'Not open to you right now.' })
      ]));
      return;
    }

    // Three panes instead of one scroll. The conversation is the circle, so
    // it opens there; the gate, the ladder and the hours are things you go
    // and look at, not things you read past on the way to the chat.
    var panes = { chat: el('div'), people: el('div'), plan: el('div') };
    var current = S.pane && panes[S.pane] ? S.pane : 'chat';

    var ready = c.readiness;
    function planLabel(r) { return r.ready ? 'Plan' : 'Plan \u00b7 ' + r.done + '/' + r.of; }
    var planBtn = null;
    var segBtns = {};

    /**
     * Show one pane.
     *
     * This used to be `S.pane = k; openCircle(id)` \u2014 the whole circle fetched
     * again, for three panes that were all built a moment ago and merely
     * hidden. Chat \u2192 People \u2192 Chat downloaded the conversation twice over.
     *
     * Worse, openCircle empties the host synchronously before its await, so
     * the button that was just clicked was detached in the same task and
     * focus fell back to <body>. wireTablist reads document.activeElement to
     * know where it is in the strip, so an arrow key worked exactly once and
     * then did nothing \u2014 on the only two strips wireTablist was written for.
     */
    var chat = null;                    // set once chatCard has been built
    function showPane(k) {
      if (!panes[k]) return;
      S.pane = k;
      Object.keys(panes).forEach(function (name) {
        panes[name].hidden = name !== k;
        if (segBtns[name]) segBtns[name].setAttribute('aria-selected', name === k ? 'true' : 'false');
      });
      // Arriving at the conversation is what marks it read, and what puts you
      // at the end of it. A hidden list has no scroll height to go to.
      if (k === 'chat' && chat && chat.shown) chat.shown();
    }

    var bar = el('div', { class: 'seg', role: 'tablist' }, [
      ['chat', 'Chat'], ['people', 'People'], ['plan', planLabel(ready)]
    ].map(function (pair) {
      var b = el('button', {
        class: 'seg-btn', type: 'button', role: 'tab',
        id: 'circle-tab-' + pair[0],
        'aria-controls': 'circle-pane-' + pair[0],
        'aria-selected': current === pair[0] ? 'true' : 'false',
        onclick: function () { showPane(pair[0]); }
      }, [pair[1]]);
      segBtns[pair[0]] = b;
      if (pair[0] === 'plan') planBtn = b;
      return b;
    }));
    D.wireTablist(bar);
    host.appendChild(bar);
    // The gate can move while you are reading, and only the tab's own label
    // tracked it \u2014 so the Plan pane underneath went on saying "4 of 5" and
    // offering no way to propose anything after the tab had said the gate was
    // passed. That was invisible while every pane switch refetched the
    // circle; now that it does not, the one transition that changes the
    // pane's structure has to ask for the rebuild itself.
    S.onReadiness = function (r) {
      if (planBtn) planBtn.textContent = planLabel(r);
      if (r.ready !== ready.ready) openCircle(id);
    };

    // Anything that needs answering follows you between panes.
    var alerts = el('div', {}, [
      respondBlock(c),
      driftBlock(c)
    ]);
    if (alerts.childNodes.length) host.appendChild(alerts);

    Object.keys(panes).forEach(function (k) {
      // A tablist with nothing it controls is a promise the markup does not
      // keep. Each pane is now the panel its tab names.
      panes[k].setAttribute('role', 'tabpanel');
      panes[k].setAttribute('id', 'circle-pane-' + k);
      panes[k].setAttribute('aria-labelledby', 'circle-tab-' + k);
      panes[k].hidden = k !== current;
      host.appendChild(panes[k]);
    });

    // --- chat ---
    if (d.confirm && d.confirm.length) confirmCard(panes.chat, c, d.confirm);
    chat = chatCard(panes.chat, c, mine, function () { return !panes.chat.hidden; });
    // Which levels exist and what is left to unlock: worth one look, not a
    // standing fixture under every conversation.
    var ladder = disclosureBlock(c, d.promptSets);
    if (ladder) panes.chat.appendChild(ladder);

    // --- people ---
    storyCard(panes.people, c, d.members);
    if (d.applications && d.applications.length) applicationsCard(panes.people, c, d.applications);
    membersCard(panes.people, c, d.members);

    // --- plan ---
    // The chips stay on the cards where they are a comparison \u2014 which of
    // these interests you share with a circle you are deciding about. Here you
    // are already in it, under its own blurb, so they only restated it.
    panes.plan.appendChild(el('article', { class: 'card' }, [
      el('p', { class: 'blurb', text: c.blurb }),
      readinessBlock(ready, {}),
      ready.ready ? hoursBlock(c) : null
    ]));
    meetupCard(panes.plan, c, d.meetups, d.occurrences, d.cadences);
    hostTools(panes.plan, c);
  }

  function confirmCard(host, c, list) {
    host.appendChild(el('article', { class: 'card' }, [
      el('h3', { text: list.length === 1 ? 'Were you there?' : 'Were you at these?' }),
      el('p', { class: 'hint', text: 'Only what you confirm counts towards your hours.' })
    ].concat(list.map(function (o) {
      var err = errLine();
      async function answer(body) {
        await api('POST', '/api/occurrences/' + o.id + '/attended', body);
        openCircle(c.id);
      }
      var acts = el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
          if (!o.others.length) return answer({ attended: true });
          acts.replaceWith(whoElse());
        }) }, ['I was there']),
        el('button', { class: 'btn sm ghost', type: 'button', onclick: guard(err, function () { return answer({ attended: false }); }) }, ['I missed it'])
      ]);
      // Asked of someone who was there, about people who had promised to be.
      function whoElse() {
        var boxes = o.others.map(function (p) { return { id: p.id, cb: el('input', { type: 'checkbox' }), name: p.display }; });
        var box = el('div', { class: 'who-else' }, [
          el('p', { tabindex: '-1' }, [el('b', { text: 'Did anyone who said yes not come?' })]),
          el('p', { class: 'hint', text: 'Leave these empty if everyone was there, or you are not sure. Only they are told, not by whom, and they can say otherwise.' })
        ].concat(boxes.map(function (b) {
          return el('label', { class: 'check' }, [b.cb, el('span', { text: b.name + ' did not come' })]);
        }), [el('div', { class: 'actions' }, [
          el('button', { class: 'btn sm', type: 'button', onclick: guard(err, function () {
            return answer({ attended: true, missing: boxes.filter(function (b) { return b.cb.checked; }).map(function (b) { return b.id; }) });
          }) }, ['Done'])
        ])]));
        setTimeout(function () { box.firstChild.focus(); }, 0);
        return box;
      }
      return el('div', { class: 'meetup' }, [
        el('h4', { text: o.title }),
        el('p', { class: 'where', text: whenText(o.startsAt) + ' · ' + hoursText(o.hours) }),
        err, acts
      ]);
    }))));
  }

  // ---------- chat ----------
  function chatCard(host, c, ticket, visible) {
    // role="log" carries aria-live="polite". Messages arrive on a 5s poll and
    // were appended with nothing to announce them, which in a group chat is
    // the whole conversation going past in silence.
    //
    // It starts off, though. The list is in the document before the first
    // fetch, so a live region meant for arriving messages read out the entire
    // backlog on open — two hundred messages of history, uninterruptibly, as
    // live updates, instead of a conversation to navigate. Switched on after
    // the first pull, when everything after it genuinely is news.
    var list = el('div', { class: 'msg-list circle-chat', role: 'log',
      'aria-live': 'off', 'aria-label': c.name + ' conversation' });
    // Whether this pane is the one on screen. All three panes are built when
    // a circle opens, so without this the chat polled, measured scroll
    // positions on a display:none node and marked the conversation read while
    // the person was looking at People or Plan.
    var onScreen = visible || function () { return true; };
    // 2000 is the server's cap. Without it here the composer accepted a
    // message the server then refused, which reads as the app losing it.
    // The placeholder is not an accessible name; this is.
    var input = el('textarea', { class: 'msg-input', rows: '2', maxlength: '2000',
      'aria-label': 'Say something to ' + c.name,
      placeholder: 'Say something to the circle…' });
    var err = errLine();
    var lastId = 0;
    var seen = Object.create(null);
    var pulling = false;

    // Within a couple of lines of the end counts as being at the end: nobody
    // scrolls to the exact pixel, and a fractional scrollTop is normal.
    function atEnd() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    }
    // Gliding is for a message arriving under one you are already reading.
    // Opening the thread, or asking to be taken to the end, jumps.
    function toEnd(glide) {
      list.scrollTo({ top: list.scrollHeight, behavior: glide ? 'smooth' : 'auto' });
    }
    var toLatest = el('button', {
      class: 'to-latest', type: 'button', hidden: true,
      onclick: function () { toEnd(false); toLatest.hidden = true; }
    }, ['New messages ↓']);
    list.addEventListener('scroll', function () { if (atEnd()) toLatest.hidden = true; });

    // Sending a message can move the gate. The count lives on the Plan tab
    // now, so that is what ticks over rather than a second copy of the gate
    // sitting under the composer.
    function paintReady(r) {
      if (S.onReadiness) S.onReadiness(r);
    }

    async function pull() {
      if (pulling || !views.current(ticket)) return;
      pulling = true;
      // Measured before anything is appended, or the new messages are already
      // part of the height being measured against. A hidden pane has no
      // height at all, so atEnd() on one is true by arithmetic rather than
      // because anybody has read to the end of anything.
      var showing = onScreen();
      var wasAtEnd = showing && atEnd();
      var first = !lastId;
      try {
        var r = await api('GET', '/api/circles/' + c.id + '/messages?since=' + lastId);
        if (!views.current(ticket)) return;
        var added = 0;
        r.messages.forEach(function (m) {
          if (seen[m.id]) return;
          seen[m.id] = true;
          lastId = Math.max(lastId, m.id);
          added++;
          if (m.kind === 'system') {
            list.appendChild(el('div', { class: 'msg system' }, [el('p', { text: m.body })]));
          } else if (m.kind === 'prompt') {
            // The set it came from, so the escalation is visible rather than
            // something the app does quietly behind the conversation.
            var set = FYC.PROMPT_SETS[FYC.promptDepth(m.body) - 1];
            // Who it was handed to. Preece et al. (2004): people who read a
            // group for weeks without posting mostly have not been asked
            // anything. Being asked by name is the cheapest fix there is, and
            // the wording has to stay an invitation rather than a summons.
            var to = (m.invited || []);
            var forMe = to.some(function (p) { return p.id === (S.user && S.user.id); });
            var others = to.filter(function (p) { return !(S.user && p.id === S.user.id); })
              .map(function (p) { return p.display; });
            list.appendChild(el('div', { class: 'msg prompt' + (forMe ? ' for-me' : '') }, [
              el('span', { class: 'prompt-tag', text: set
                ? 'Question for the circle · ' + set.label.toLowerCase()
                : 'Question for the circle' }),
              el('p', { text: m.body }),
              to.length ? el('span', { class: 'prompt-to', text: forMe
                ? (others.length
                    ? 'For you and ' + names(others) + ', if you feel like it.'
                    : 'For you, if you feel like it. No obligation at all.')
                : names(others) + ', this one is yours if you want it.' }) : null
            ]));
          } else {
            var mine = m.sender_id === (S.user && S.user.id);
            list.appendChild(el('div', { class: 'msg ' + (mine ? 'mine' : 'theirs') }, [
              mine ? null : el('span', { class: 'msg-who', text: m.sender_name }),
              el('p', { text: m.body }),
              el('span', { class: 'msg-time', text: ago(m.created_at) })
            ]));
          }
        });
        if (added) {
          // Being yanked to the bottom while reading back through the week is
          // the rudest thing a group chat does. Follow the conversation only
          // if you were already at the end of it; otherwise offer the trip.
          if (wasAtEnd) {
            toEnd(!first);
            toLatest.hidden = true;
          } else if (showing) {
            toLatest.hidden = false;
          }
          // Read means read. This fired whatever had just happened: on a
          // hidden pane, so opening a circle on People or Plan cleared its
          // unread count without showing a word of it; and on a visible one
          // where the person was scrolled up, so the messages the app had
          // just decided *not* to scroll to — the ones behind "New messages
          // ↓" — were marked read on the way past.
          if (showing && wasAtEnd) {
            api('POST', '/api/circles/' + c.id + '/read', { lastId: lastId }).catch(function () {});
          }
        }
        // Everything from here is news, so the region can speak.
        if (first) list.setAttribute('aria-live', 'polite');
      } catch (e) { /* transient */ } finally { pulling = false; }
    }

    async function send() {
      var text = input.value.trim();
      if (!text) return;
      err.hidden = true;
      try {
        var out = await api('POST', '/api/circles/' + c.id + '/messages', { body: text });
        input.value = '';
        if (out.readiness) paintReady(out.readiness);
        // Saying something is always a reason to be shown the end of it.
        await pull();
        toEnd(false);
        toLatest.hidden = true;
      } catch (e) { showErr(err, e); }
    }

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
    });

    paintReady(c.readiness);

    // No heading. The pane is called Chat; a card inside it headed "The
    // conversation" is the page describing itself.
    host.appendChild(el('article', { class: 'card chat-card' }, [
      c.stale ? el('p', { class: 'hint nudge', text: 'Quiet for a while. Post a question.' }) : null,
      el('div', { class: 'chat-wrap' }, [list, toLatest]),
      err,
      el('div', { class: 'composer' }, [
        input,
        el('button', { class: 'btn sm', type: 'button', onclick: send }, ['Send'])
      ]),
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: async function (ev) {
          var btn = ev.currentTarget;
          btn.disabled = true;
          try { await api('POST', '/api/circles/' + c.id + '/prompt'); await pull(); }
          catch (e) { showErr(err, e); }
          btn.disabled = false;
        } }, [c.disclosure && c.disclosure.depth > 1
          ? 'Post a ' + c.disclosure.label.toLowerCase() + ' question'
          : 'Post a question for everyone'])
      ]),
      c.disclosure ? el('p', { class: 'hint', text: 'On "' + c.disclosure.label.toLowerCase() + '".' }) : null
    ]));

    pull();
    // S.poll belongs to whatever is on screen; stop() already ran for the view
    // that built this card, and installing over a newer poller would orphan it.
    if (!views.current(ticket)) return;
    stop();
    S.poll = D.every(5000, pull);

    // Called when the chat pane becomes the one on screen. Reading now starts
    // here rather than on open, since a circle can open on People or Plan —
    // so this is where the conversation gets scrolled to the end and marked
    // read, which is the pair of things that used to happen whether or not
    // anybody was looking at it.
    return {
      shown: function () {
        toEnd(false);
        toLatest.hidden = true;
        if (lastId) api('POST', '/api/circles/' + c.id + '/read', { lastId: lastId }).catch(function () {});
      }
    };
  }

  // ---------- meetups ----------
  /** Real local things in this circle's city that match what it is about.
   *  A proposal anchored to one of these is a plan, not a vague "let's hang". */
  function orgSuggestions(c) {
    var city = FYC.findCity(c.city);
    if (!city) return [];
    return city.orgs.filter(function (o) {
      return o.interests.some(function (i) { return c.interests.indexOf(i) !== -1; });
    }).slice(0, 8);
  }

  function safetyList() {
    return el('details', { class: 'safety' }, [
      el('summary', { text: 'Before a first meetup' }),
      el('ul', {}, (S.safety.length ? S.safety : FYC.MEETUP_SAFETY).map(function (t) {
        return el('li', { text: t });
      }))
    ]);
  }

  /** What stands between this person and promising to come, or null. */
  function meetFirst(c) {
    if (S.turningUp && S.turningUp.restUntil) return window.FYC_JOINING.missedNote(S.turningUp, function () { openCircle(c.id); });
    if (S.meetNeeds && S.meetNeeds.length) return window.FYC_VETTING.inline({ onDone: function () { openCircle(c.id); } });
    return null;
  }

  function meetupCard(host, c, meetups, occurrences, cadences) {
    var body = [el('h3', { text: 'Doing something' })];

    if (!c.readiness.ready) {
      body.push(el('p', { class: 'hint locked', text: 'Locked until the circle has talked. ' + c.readiness.done + ' of ' + c.readiness.of + ' there.' }));
    }

    (meetups || []).forEach(function (k) {
      var err = errLine();
      var bar = el('div', { class: 'quorum' }, [
        el('div', { class: 'quorum-fill', style: 'width:' + pct(k.yes, k.quorum) + '%' })
      ]);
      var planSlot = el('div');

      async function answer(ans, plan) {
        err.hidden = true;
        try {
          await api('POST', '/api/meetups/' + k.id + '/rsvp', { answer: ans, plan: plan || '' });
          openCircle(c.id);
        } catch (e) { showErr(err, e); }
      }

      /* A yes asks one more question: how you will actually get there.
       *
       * Gollwitzer & Sheeran (2006) meta-analysed 94 studies of if-then plans
       * — naming when, where and how you will act moves people from intending
       * to doing, with a medium-to-large effect. A yes here is exactly a bare
       * intention, and the quorum means other people are counting on it. */
      function planForm() {
        // Not yet checked for meeting, or resting: that comes before a plan.
        var first = meetFirst(c);
        if (first && k.myRsvp !== 'yes') return first;
        var field = el('input', {
          type: 'text', maxlength: '200', value: k.myPlan || '',
          placeholder: 'e.g. leaving work at 6:15, the 14 bus, there by 6:40'
        });
        var box = el('div', { class: 'planbox' }, [
          el('p', { class: 'hint', text: S.planAsk }),
          el('label', { class: 'field' }, [el('span', { text: 'How you will get there' }), field]),
          el('p', { class: 'hint', text: 'Only you see this. A yes is a promise: you can take it back until the day before.' }),
          el('div', { class: 'actions' }, [
            el('button', { class: 'btn sm', type: 'button', onclick: function () {
              answer('yes', field.value);
            } }, [k.myRsvp === 'yes' ? 'Save the plan' : 'Yes, and that is my plan'])
          ])
        ]);
        field.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); answer('yes', field.value); }
        });
        return box;
      }

      function rsvpBtn(ans, text) {
        return el('button', {
          class: 'btn sm' + (k.myRsvp === ans ? '' : ' ghost'), type: 'button',
          onclick: function (ev) {
            if (ans !== 'yes') {
              if (k.myRsvp === 'yes' && k.status === 'on' && k.startsAt - Date.now() < 86400000 &&
                  !confirm('It is less than a day away, so this counts as one you missed. The circle is told you can’t make it. Go ahead?')) return;
              return answer(ans);
            }
            // Yes is the only answer that costs a sentence.
            planSlot.innerHTML = '';
            planSlot.appendChild(planForm());
            ev.currentTarget.blur();
          }
        }, [text]);
      }
      body.push(el('div', { class: 'meetup' + (k.status === 'on' ? ' on' : '') }, [
        el('div', { class: 'person-top' }, [
          el('h4', { text: k.title }),
          el('span', { class: 'badge' + (k.status === 'on' ? ' hit' : ''), text: k.status === 'on' ? 'It is on' : k.yes + ' of ' + k.quorum })
        ]),
        el('p', { class: 'where', text: [
          k.place,
          (k.recurring ? 'next ' : '') + whenText(k.startsAt),
          hoursText(k.hours),
          k.recurring ? k.cadenceLabel.toLowerCase() : 'one-off',
          'proposed by ' + k.proposer
        ].join(' · ') }),
        k.details ? el('p', { class: 'blurb', text: k.details }) : null,
        // The one attribute in this file that server data reaches which can
        // execute. el() never takes markup, but an href dispatches on its
        // scheme, so `javascript:…` from whoever proposed the meetup ran in
        // this origin with this session. The server refuses to store one now;
        // this refuses to render one, because a database written before that
        // fix is still a database. Not a link, then — just the name.
        k.org ? el('p', { class: 'hint' }, [
          'Anchored to ',
          webLink(k.org.url)
            ? el('a', { href: k.org.url, target: '_blank', rel: 'noopener noreferrer', text: k.org.name })
            : el('span', { text: k.org.name })
        ]) : null,
        bar,
        el('p', { class: 'hint', text: k.going.length ? 'Going: ' + k.going.join(', ') : 'Nobody has said yes yet.' }),
        k.recurring
          ? el('p', { class: 'hint', text: 'Repeats ' + k.cadenceLabel.toLowerCase() + '. You say yes or no to each one as it comes round.' })
          : el('p', { class: 'hint', text: 'One-off' }),
        k.myRsvp === 'yes' && k.myPlan
          ? el('p', { class: 'hint plan', text: 'Your plan: ' + k.myPlan + ' — only you see this.' }) : null,
        err,
        el('div', { class: 'actions' }, [
          rsvpBtn('yes', k.myRsvp === 'yes' ? 'Yes · change the plan' : 'Yes'),
          rsvpBtn('maybe', 'Maybe'), rsvpBtn('no', 'No'),
          (k.proposerId === (S.user && S.user.id) || c.myRole === 'host')
            ? el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
                if (!confirm('Call off "' + k.title + '"?')) return;
                await api('POST', '/api/meetups/' + k.id + '/cancel');
                openCircle(c.id);
              }) }, ['Call it off']) : null
        ]),
        planSlot,
        safetyList()
      ]));
    });

    if (c.readiness.ready && c.status === 'open') {
      var slot = el('div');
      body.push(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: function (ev) {
          ev.currentTarget.hidden = true;
          slot.appendChild(meetFirst(c) || proposeForm(c, cadences));
        } }, ['Propose something'])
      ]));
      body.push(slot);
    } else if (c.readiness.ready && (!meetups || !meetups.length)) {
      // Only when proposing is actually open. Saying "anyone here can propose
      // something" directly under "locked until the circle has talked" told
      // people two different things about the same button.
      body.push(el('p', { class: 'hint', text: 'Anyone here can propose something. It happens once enough of you say yes.' }));
    }

    if (occurrences && occurrences.length) {
      body.push(el('div', { class: 'results-head sub' }, [el('h2', { text: 'What you have done' })]));
      occurrences.forEach(function (o) {
        body.push(el('div', { class: 'meetup past' }, [
          el('h4', { text: o.title }),
          el('p', { class: 'where', text: [whenText(o.startsAt), hoursText(o.hours),
            o.attended + (o.attended === 1 ? ' person' : ' people') + ' confirmed'].join(' · ') })
        ]));
      });
    }

    host.appendChild(el('article', { class: 'card' }, body));
  }

  function proposeForm(c, cadences) {
    var orgs = orgSuggestions(c);
    var title = el('input', { type: 'text', maxlength: '120', placeholder: 'e.g. Sunday morning walk, then coffee' });
    var place = el('input', { type: 'text', maxlength: '160', placeholder: 'A public place — café, park entrance, the venue' });
    var when = el('input', { type: 'datetime-local', required: true });
    var details = el('textarea', { rows: '2', maxlength: '600', placeholder: 'Anything else worth knowing (optional)' });
    var hours = el('input', { type: 'number', min: '0.5', max: '12', step: '0.5', value: '2' });
    var plan = el('input', { type: 'text', maxlength: '200', placeholder: 'e.g. walking from home at 9:30, there by 10' });
    // Repeating is the default on purpose. One-offs are how you have a nice
    // evening with people you never see again.
    var order = ['fortnightly', 'weekly', 'monthly', ''];
    var cadence = el('select', {}, order.map(function (k) {
      return el('option', { value: k, text: (cadences && cadences[k] ? cadences[k].label : k) || 'Just the once' });
    }));
    var pick = el('select', {}, [el('option', { value: '', text: 'Nothing in particular' })].concat(
      orgs.map(function (o) { return el('option', { value: o.id, text: o.name + ' — ' + (o.neighborhood || c.city) }); })
    ));
    var err = errLine();

    pick.addEventListener('change', function () {
      var o = orgs.filter(function (x) { return x.id === pick.value; })[0];
      if (!o) return;
      if (!title.value) title.value = o.name;
      if (!place.value) place.value = o.neighborhood || o.cityName || c.city;
      if (!details.value && o.firstStep) details.value = o.firstStep.label + (o.firstStep.when ? ' (' + o.firstStep.when + ')' : '');
    });

    return el('div', { class: 'proposal' }, [
      el('p', { class: 'hint', text: 'It becomes real when enough people say yes.' }),
      orgs.length ? el('label', { class: 'field' }, [
        el('span', { text: 'Anchor it to a real local thing' }),
        pick,
        el('p', { class: 'hint', text: 'From the finder’s hand-checked listings for ' + c.city + '. Picking one fills in the rest.' })
      ]) : null,
      el('label', { class: 'field' }, [el('span', { text: 'What you would do' }), title]),
      el('label', { class: 'field' }, [el('span', { text: 'Where' }), place]),
      el('label', { class: 'field' }, [el('span', { text: 'When' }), when]),
      el('div', { class: 'row2' }, [
        el('label', { class: 'field' }, [
          el('span', { text: 'How often' }), cadence,
          el('p', { class: 'hint', text: 'A repeating one is worth more than a single evening.' })
        ]),
        el('label', { class: 'field' }, [
          el('span', { text: 'Roughly how long' }), hours,
          el('p', { class: 'hint', text: 'Hours, and what counts towards the circle\u2019s total.' })
        ])
      ]),
      el('label', { class: 'field' }, [el('span', { text: 'Details' }), details]),
      el('label', { class: 'field' }, [
        el('span', { text: 'How you will get there' }), plan,
        el('p', { class: 'hint', text: 'Proposing it is your yes. ' + S.planAsk + ' Only you see it.' })
      ]),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: async function (ev) {
          err.hidden = true;
          var btn = ev.currentTarget;
          btn.disabled = true;
          var o = orgs.filter(function (x) { return x.id === pick.value; })[0];
          try {
            await api('POST', '/api/circles/' + c.id + '/meetups', {
              title: title.value, place: place.value, details: details.value,
              cadence: cadence.value, hours: Number(hours.value), plan: plan.value,
              startsAt: when.value ? new Date(when.value).getTime() : null,
              orgId: o ? o.id : '', orgName: o ? o.name : '', orgUrl: o ? (o.firstStep && o.firstStep.url) || o.url : ''
            });
            openCircle(c.id);
          } catch (e) { showErr(err, e); btn.disabled = false; }
        } }, ['Put it to the circle'])
      ])
    ]);
  }

  // ---------- vetting ----------
  function applicationsCard(host, c, apps) {
    var isHost = c.myRole === 'host';
    host.appendChild(el('article', { class: 'card' }, [
      el('h3', { text: 'People asking to join' }),
      el('p', { class: 'hint', text: isHost
        ? 'You decide. Two members seconding someone also lets them in, so you are not the only gate.'
        : 'You can second someone. Two seconds let them in without the host.' })
    ].concat(apps.map(function (a) {
      var err = errLine();
      function act(path, text, ghost) {
        return el('button', { class: 'btn sm' + (ghost ? ' ghost' : ''), type: 'button', onclick: async function (ev) {
          err.hidden = true;
          ev.currentTarget.disabled = true;
          try { await api('POST', '/api/circles/' + c.id + '/applications/' + a.id + '/' + path); openCircle(c.id); }
          catch (e) { showErr(err, e); ev.currentTarget.disabled = false; }
        } }, [text]);
      }
      return el('div', { class: 'applicant' }, [
        el('div', { class: 'person-top' }, [
          D.face(a.userId),
          el('h4', { text: a.display }),
          el('span', { class: 'badge', text: (a.status === 'waitlisted' ? 'waiting list · ' : '') + a.seconds + ' seconded' })
        ]),
        el('p', { class: 'where', text: [a.city, a.verified ? 'email verified' : 'not verified',
          a.vouches ? (a.vouches === 1 ? '1 person vouches for them' : a.vouches + ' people vouch for them') : 'nobody vouches yet',
          'applied ' + ago(a.at)].join(' · ') }),
        window.FYC_JOINING.answers(a.answers),
        a.interests.length ? interestBadges(a.interests.slice(0, 6), c.interests) : null,
        a.fit ? el('p', { class: 'circle-fit', text: 'With them in it: ' + lower(a.fit) }) : null,
        el('p', { class: 'quoted', text: c.question }),
        el('p', { class: 'intro-text', text: a.answer }),
        err,
        el('div', { class: 'actions' }, isHost
          ? [act('approve', 'Let them in'), act('decline', 'No', true)]
          : [a.iSeconded ? el('p', { class: 'hint', text: 'You seconded this.' }) : act('second', 'Second them')])
      ]);
    }))));
  }

  /* A thread with one person, not the whole room.
   *
   * Ren, Kraut & Kiesler (2007): you can be attached to a group because of
   * what it is about, or because of the people in it. A single group thread
   * only ever builds the first kind, and the second is the kind that survives
   * the group going quiet. So there is a door to one person — and it is a
   * narrow one, because you have both already spoken here. */
  function sideThreadBox(c, p, err) {
    var text = el('textarea', { rows: '2', maxlength: '2000',
      placeholder: 'Something only worth saying to ' + p.display + '…' });
    var done = el('p', { class: 'hint', hidden: true });
    var box = el('div', { class: 'applybox' }, [
      el('p', { class: 'hint', text: 'Just the two of you, under People, in Chats.' }),
      text, done,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: async function (ev) {
          err.hidden = true;
          var btn = ev.currentTarget;
          btn.disabled = true;
          try {
            await api('POST', '/api/circles/' + c.id + '/threads', { userId: p.id, body: text.value });
            text.hidden = true;
            btn.hidden = true;
            done.textContent = 'Sent. It is in Chats now.';
            done.hidden = false;
          } catch (e) { showErr(err, e); btn.disabled = false; }
        } }, ['Send it']),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { show('messages'); } }, ['Open Chats'])
      ])
    ]);
    return box;
  }

  function membersCard(host, c, members) {
    host.appendChild(el('article', { class: 'card' }, [
      el('h3', { text: 'Who is here' }),
      el('p', { class: 'hint', text: 'Two vouches move someone up a trust tier.' })
    ].concat(members.map(function (p) {
      var err = errLine();
      var slot = el('div');
      return el('div', { class: 'member' }, [
        el('div', { class: 'person-top' }, [
          faceFor('person-' + p.id),
          el('h4', { text: p.display + (p.role === 'host' ? ' · host' : '') }),
          el('span', { class: 'badge', text: p.said === 1 ? '1 message' : p.said + ' messages' })
        ]),
        window.FYC_JOINING.answers(p.answers),
        // Zeroes are not facts worth a slot. A line that always reads
        // "0 vouches · 0 hours together" teaches people to skip the line.
        el('p', { class: 'where', text: [
          p.city,
          p.verified ? 'verified' : 'unverified',
          p.vouches ? (p.vouches === 1 ? '1 vouch' : p.vouches + ' vouches') : null,
          p.hours ? hoursText(p.hours) + ' together' : null,
          'joined ' + ago(p.joinedAt)
        ].filter(Boolean).join(' · ') }),
        p.shared && p.shared.length ? el('p', { class: 'hint', text: 'In common' }) : null,
        p.shared && p.shared.length ? interestBadges(p.shared, p.shared) : null,
        err,
        p.whyNot && !p.canMessage ? el('p', { class: 'hint locked', text: p.whyNot }) : null,
        el('div', { class: 'actions' }, [
          p.threadId ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
            show('messages');
          } }, ['You two are already talking'])
            : p.canMessage ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function (ev) {
                ev.currentTarget.hidden = true;
                slot.appendChild(sideThreadBox(c, p, err));
              } }, ['Message ' + p.display])
            : null,
          p.iVouched ? el('span', { class: 'badge hit', text: 'You vouch for them' })
            : p.canVouch ? el('button', { class: 'btn ghost sm', type: 'button', onclick: async function (ev) {
                err.hidden = true;
                ev.currentTarget.disabled = true;
                try { await api('POST', '/api/circles/' + c.id + '/vouch', { userId: p.id }); openCircle(c.id); }
                catch (e) { showErr(err, e); ev.currentTarget.disabled = false; }
              } }, ['Vouch for them'])
            : null,
          // Behind a confirm, so a silent failure left the host certain the
          // person was gone, with the person still listed underneath.
          (c.myRole === 'host' && p.role !== 'host') ? el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
            if (!confirm('Remove ' + p.display + ' from this circle?')) return;
            await api('DELETE', '/api/circles/' + c.id + '/members/' + p.id);
            openCircle(c.id);
          }) }, ['Remove']) : null
        ]),
        slot
      ]);
    }))));
  }

  function hostTools(host, c) {
    var err = errLine();
    var rows = [];
    if (c.myRole === 'host') {
      var blurb = el('textarea', { rows: '2', maxlength: '400' });
      blurb.value = c.blurb;
      var question = el('input', { type: 'text', maxlength: '200', value: c.question });
      var cap = sizePicker(c.cap, c.members);
      rows.push(el('label', { class: 'field' }, [el('span', { text: 'What it is' }), blurb]));
      rows.push(el('label', { class: 'field' }, [el('span', { text: 'Joining question' }), question]));
      rows.push(cap.node);
      rows.push(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: async function () {
          err.hidden = true;
          try {
            await api('PATCH', '/api/circles/' + c.id, { blurb: blurb.value, question: question.value, cap: cap.value() });
            openCircle(c.id);
          } catch (e) { showErr(err, e); }
        } }, ['Save']),
        c.status === 'open' ? el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
          if (!confirm('Close this circle to new people? The conversation stays.')) return;
          await api('POST', '/api/circles/' + c.id + '/close');
          openCircle(c.id);
        }) }, ['Close to new people']) : null
      ]));
    }
    rows.push(el('div', { class: 'actions' }, [
      el('button', { class: 'btn ghost sm', type: 'button', onclick: async function () {
        if (!confirm('Leave this circle?')) return;
        err.hidden = true;
        try { await api('POST', '/api/circles/' + c.id + '/leave'); renderList(); }
        catch (e) { showErr(err, e); }
      } }, ['Leave the circle'])
    ]));
    host.appendChild(el('article', { class: 'card' }, [
      el('h3', { text: c.myRole === 'host' ? 'Running it' : 'This circle and you' }), err
    ].concat(rows)));
  }

  // ---------- the strip on the Find tab ----------
  /** Finder results are places to go alone. This offers the other door: a
   *  group that is already talking about the same things, in the same city. */
  async function resultsStrip(host, profile) {
    if (!joined()) return;
    var qs = '?city=' + encodeURIComponent(profile.location || '') +
             '&interests=' + encodeURIComponent((profile.interests || []).join(','));
    var data;
    try { data = await api('GET', '/api/circles' + qs); } catch (e) { return; }

    var open = data.circles.filter(function (c) { return c.overlap > 0; }).slice(0, 3);
    var box = el('div', { class: 'strip' });
    box.appendChild(el('div', { class: 'results-head sub' }, [
      el('h2', { text: open.length ? 'Or talk to people first' : 'Nobody is talking about this yet' }),
      el('p', { text: open.length
        ? 'Circles near you on the same interests. You chat in a group thread before anyone suggests meeting.'
        : 'No circle in your area covers what you picked. Starting one takes a name and a question.' })
    ]));
    open.forEach(function (c) { box.appendChild(discoverCard(c, function () { show(); })); });
    if (!open.length) {
      box.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { show(); } }, ['Open Circles'])
      ]));
    }
    host.appendChild(box);
  }

  function show(which) {
    if (window.FYC_SHOW) window.FYC_SHOW(which || 'circles');
  }

  // ---------- wiring ----------
  /** Called by social.js once it knows there is a backend and who you are. */
  function enable(state) {
    S.user = state.user;
    var tab = document.getElementById('tab-people');
    if (!tab) return;
    // Shown to everyone once there is a server behind it. Nobody signed out
    // could previously find out circles existed, because the only mention of
    // them was behind the sign-up that asked them to join one. The tab opens
    // whichever of Circles, Chats and Everyone you had open last.
    tab.hidden = false;
    if (!tab.dataset.wired) {
      tab.dataset.wired = '1';
      tab.addEventListener('click', function () { show('people-tab'); });
    }
    if (joined()) refreshBadge();
    else clearBadge();
  }

  /**
   * Leave the Circles tab.
   *
   * stop() only cancels a poller that is already installed, which is not the
   * same as leaving: an openCircle still waiting on its fetch had not
   * installed one yet, and nothing outside this file could advance its
   * turnstile — so switching to Inbox mid-load let the circle paint into a
   * hidden host and install a five-second poller over the top, which then ran
   * for the rest of the session fetching a conversation nobody was reading.
   * Taking a ticket here is what makes that load superseded, which is exactly
   * what the turnstile was written for; it just could not cross the file
   * boundary. This is what social.js calls, and what signing out calls.
   */
  function leave() {
    views.take();
    stop();
  }

  window.FYC_CIRCLES = {
    enable: enable,
    render: renderList,
    stop: leave,
    clearBadge: clearBadge,
    refreshBadge: refreshBadge,
    resultsStrip: resultsStrip
  };
})();
