/* community_finder — accountability buddies.
 *
 * A saved place is an intention, and most intentions stay saved. A buddy is
 * one other person who holds you to its first step: you each name a place, a
 * day and an if-then plan, and once the day has gone each of you says, once,
 * whether you went. Harkin et al. (2016) found monitoring progress promotes
 * reaching a goal, more so when the progress is reported to someone; Wing &
 * Jeffery (1999) found people who joined a programme with friends far more
 * likely to finish it. The rules themselves are in server/app.js (BUDDY).
 *
 * Three ways to find one: matched with someone in the same city who wants a
 * place with an interest in common, a link sent to a friend, or someone you
 * have both spoken with in a circle.
 *
 * Everyone in a pact has been vetted first (vetting.js): LinkedIn, a live
 * selfie, and for a match the Big Five. A paired buddy sees the other's
 * selfie and LinkedIn photo, and after the day each is asked, privately,
 * whether anything felt off.
 *
 * Lives on the Saved tab. Only active with a backend: app.js asks for a head
 * and a slot per card, and both come back empty without one.
 */
(function () {
  'use strict';
  var FYC = window.FYC;
  var D = window.FYC_DOM;
  var el = D.el, api = D.api, label = D.label;
  var errLine = D.errLine, showErr = D.showErr, guard = D.guard;

  var B = {
    on: false,            // a server answered /api/me
    user: null,
    data: null,           // the last GET /api/buddies
    sig: '',              // what it said, to tell whether anything changed
    loadedAt: 0,
    loading: null,
    cands: null,          // people from circles you could ask
    links: Object.create(null),   // buddy id → a link made in this visit
    drafts: Object.create(null),  // form key → what has been typed so far
    confirm: Object.create(null), // pact id → asked "are you sure?"
    vetOpen: Object.create(null), // pact id → is "who they are" unfolded
    thanked: Object.create(null), // pact id → just answered the private question
    early: Object.create(null),   // pact id → said "been already" before the day
    invite: null,         // { token, info?, error? } from a #buddy= link
    localFree: Object.create(null) // city → is a local welcomer free there (yes or no only)
  };

  var INVITE_KEY = 'fyc.buddyInvite.v1';
  var DAY = 86400000;

  function plan() { return window.FYC_PLAN || null; }
  function art() { return window.FYC_ART || null; }
  function vet() { return window.FYC_VETTING || null; }
  function vetting() { return (B.data && B.data.vetting) || null; }

  var NEED_WORDS = {
    email: 'a confirmed email',
    selfie: 'a live selfie', linkedin: 'LinkedIn', bigFive: 'twenty personality questions'
  };
  function needText(needs) {
    var w = needs.map(function (k) { return NEED_WORDS[k] || k; });
    return w.length > 1 ? w.slice(0, -1).join(', ') + ' and ' + w[w.length - 1] : w[0];
  }

  /** The checks changed something (st) or only want drawing again (null). */
  function onVetChange(st) {
    if (st && B.data) { B.data.vetting = st; reload(); }
    else { B.sig = ''; redraw(); }
  }
  /** Close the buddy sheet, for a step that is drawn on the page under it. */
  function closeSheet() {
    var d = document.getElementById('buddy-sheet');
    if (d && d.open && d.close) d.close(); else if (d) d.remove();
  }
  function showChecks() { closeSheet(); if (vet()) vet().want(); B.sig = ''; redraw(); }

  // ---------- dates ----------
  function dayText(ms) {
    try {
      return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    } catch (e) { return new Date(ms).toDateString(); }
  }

  function isoDay(ms) {
    var d = new Date(ms);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  /** A date input's value, as the last moment of that day where you are. */
  function endOfDay(value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    if (!m) return NaN;
    return new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59).getTime();
  }

  // ---------- loading ----------
  // The signature is recorded only when the change is actually drawn, so an
  // update that arrives while someone is typing is drawn on the next poll
  // rather than being remembered as seen.
  function changed(data) { return JSON.stringify(data) !== B.sig; }

  /** Is someone typing on the Saved tab right now? A redraw would take the
   *  caret out from under them, so it waits for the next quiet moment. */
  function typing() {
    var a = document.activeElement;
    var host = document.getElementById('plan-body');
    return !!(a && host && host.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }

  function redraw() {
    // An open sheet is drawn from the same data, so it follows it — unless
    // someone is typing in it.
    var sa = document.activeElement;
    if (B.sheet && !(sa && sa.closest && sa.closest('#buddy-sheet') && /^(INPUT|TEXTAREA|SELECT)$/.test(sa.tagName))) {
      // Redrawn under the person's focus: put it back on the same control,
      // by id or by its words, rather than dropping it to the dialog.
      var was = sa && sa.closest && sa.closest('#buddy-sheet') ? { id: sa.id, text: sa.textContent } : null;
      B.sheet.fill();
      if (was) {
        var host = document.getElementById('buddy-sheet');
        var back = (was.id && document.getElementById(was.id)) ||
          [].filter.call(host.querySelectorAll('button'), function (n) { return n.textContent === was.text; })[0];
        if (back) back.focus();
      }
    }
    var view = document.getElementById('view-plan');
    if (view && !view.hidden && window.FYC_VIEWS && window.FYC_VIEWS.plan) window.FYC_VIEWS.plan();
    // You shows where the checks stand, and was drawn before they arrived.
    // Drawn again once, when they first do — not on every poll, which would
    // take a half-typed city out from under someone.
    var you = document.getElementById('view-you');
    var host = document.getElementById('you-body');
    var a = document.activeElement;
    if (you && !you.hidden && vetting() && !document.querySelector('.you-checks') &&
        !(a && host && host.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) &&
        window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
    if (plan()) plan().paintCount();
  }

  function load(force) {
    if (!B.on || !B.user || !B.user.joined) return Promise.resolve(null);
    if (B.loading) return B.loading;
    if (!force && Date.now() - B.loadedAt < 5000) return Promise.resolve(B.data);
    B.loading = api('GET', '/api/buddies').then(function (data) {
      B.loading = null;
      B.loadedAt = Date.now();
      B.failed = null;
      B.data = data;
      if (changed(data) && !typing()) { B.sig = JSON.stringify(data); redraw(); }
      else if (plan()) plan().paintCount();
      return data;
    }, function (e) {
      B.loading = null;
      // Said once, on the card, rather than mistaken for "not verified".
      if (!B.data && !B.failed) { B.failed = e.message; redraw(); }
      return B.data;
    });
    return B.loading;
  }

  /** After something this person did: fetch, then draw, typing or not. A
   *  poll already in flight may have left before the change, so it is
   *  waited out and a fresh one sent. */
  function reload() {
    B.cands = null;
    return Promise.resolve(B.loading).then(function () {
      B.loadedAt = 0;
      return load(true);
    }).then(function () { B.sig = JSON.stringify(B.data); redraw(); });
  }

  // ---------- the invite link ----------
  // The token arrives in the #fragment, which browsers never send to a
  // server. It is moved to sessionStorage straight away and taken off the
  // address bar, so it is not left in history or in a screenshot, and it
  // survives the detour through making an account.
  function readInviteLink() {
    var m = /(?:^#|&)buddy=([A-Za-z0-9_-]{20,})/.exec(location.hash || '');
    if (m) {
      try { sessionStorage.setItem(INVITE_KEY, m[1]); } catch (e) { /* private mode */ }
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* file:// */ }
      B.invite = { token: m[1] };
      return true;
    }
    var kept = null;
    try { kept = sessionStorage.getItem(INVITE_KEY); } catch (e) { kept = null; }
    if (kept) B.invite = { token: kept };
    return false;
  }
  function dropInvite() {
    try { sessionStorage.removeItem(INVITE_KEY); } catch (e) { /* nothing kept */ }
    B.invite = null;
  }
  function peekInvite() {
    if (!B.invite || B.invite.info || B.invite.error || B.invite.peeking) return;
    B.invite.peeking = true;
    api('POST', '/api/buddies/invite', { token: B.invite.token }).then(function (info) {
      if (!B.invite) return;
      B.invite.info = info;
      B.invite.peeking = false;
      redraw();
    }, function (e) {
      if (!B.invite) return;
      B.invite.error = e.message;
      B.invite.peeking = false;
      redraw();
    });
  }

  // ---------- the pieces of a form ----------
  function draft(key, name, fallback) {
    var d = B.drafts[key] || (B.drafts[key] = {});
    return d[name] === undefined ? fallback : d[name];
  }
  function keep(key, name, node) {
    var d = B.drafts[key] || (B.drafts[key] = {});
    node.addEventListener('input', function () { d[name] = node.value; });
    node.addEventListener('change', function () { d[name] = node.value; });
    return node;
  }

  /**
   * The day, as a date input. Given the place (`orgId`), the next few days
   * it usually runs (schedule.js) sit under it as pills and the first is
   * the default, so the day you agree on is one it is on. Without a
   * schedule, a week from now, as before.
   */
  function dayField(key, initial, orgId) {
    var S = window.FYC && window.FYC.schedule;
    var org = orgId && plan() && plan().live ? plan().live(orgId) : null;
    var last = Date.now() + 90 * DAY;
    var days = !initial && S && org ? (S.suggestFor(org, Date.now(), 3) || []).filter(function (o) {
      return o.date >= isoDay(Date.now()) && o.date <= isoDay(last);
    }) : [];
    var fallback = initial ? isoDay(initial) : days.length ? days[0].date : isoDay(Date.now() + 7 * DAY);
    var input = keep(key, 'day', el('input', {
      type: 'date', min: isoDay(Date.now()), max: isoDay(last),
      value: draft(key, 'day', fallback)
    }));
    var pills = null;
    if (days.length) {
      var paint = function () {
        Array.prototype.forEach.call(pills.children, function (b) {
          b.setAttribute('aria-pressed', b.value === input.value ? 'true' : 'false');
        });
      };
      pills = el('div', { class: 'pills day-pills', role: 'group', 'aria-label': 'Days it usually runs' },
        days.map(function (o) {
          return el('button', { class: 'pill', type: 'button', value: o.date, onclick: function () {
            input.value = o.date;
            input.dispatchEvent(new Event('change'));
          } }, [S.dayLabel(o.date) + (o.at ? ', ' + S.clock(o.at) : '')]);
        }));
      input.addEventListener('change', paint);
      input.addEventListener('input', paint);
      paint();
    }
    return {
      node: el('div', { class: 'field day-field' }, [
        el('label', { class: 'field' }, [el('span', { text: 'By when' }), input]),
        pills
      ]),
      input: input
    };
  }

  function planField(key, initial) {
    var input = keep(key, 'plan', el('input', {
      type: 'text', maxlength: '280', value: draft(key, 'plan', initial || ''),
      placeholder: 'e.g. Saturday 10am, the 14 bus from home, straight after breakfast'
    }));
    return {
      node: el('label', { class: 'field' }, [el('span', { text: 'How you will get there' }), input]),
      input: input
    };
  }

  /** The place, the day and the plan a side is made of. */
  function sideFrom(org, day, planText) {
    return {
      orgId: org.id, orgName: org.name, cityName: org.cityName || '',
      interests: (org.attrs && org.attrs.interests) || org.interests || [],
      due: endOfDay(day), plan: (planText || '').trim()
    };
  }

  /** The goal on this device, for matching on (2026-12-28). */
  function myGoal() {
    var p = plan() && plan().profile ? plan().profile() : null;
    return p && FYC.goals.get(p.goal) ? p.goal : null;
  }

  /** Signed out: say so. The sign-in form itself is drawn once, on the
   *  invitation card or the You tab — never once per saved card, where every
   *  copy would carry the same field ids. */
  function needAccount(box, why, inline) {
    var social = window.FYC_SOCIAL;
    if (B.user && B.user.joined) return false;
    if (B.user) {
      box.appendChild(el('p', { class: 'hint', text: why + ' A buddy is a real person, so there are a few short steps first.' }));
      if (inline && social) box.appendChild(social.joinCard('', function () { reload(); }));
      else box.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: function () {
          closeSheet();
          if (plan()) plan().showTab('you');
        } }, ['Finish joining'])
      ]));
      return true;
    }
    box.appendChild(el('p', { class: 'hint', text: why + ' A buddy is a real person, so this needs an account.' }));
    if (inline && social && social.authCard) {
      box.appendChild(social.authCard({ lead: 'You need an account to answer a buddy.', onDone: function () { reload(); } }));
    } else {
      box.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
          closeSheet();
          if (plan()) plan().showTab('you');
        } }, ['Sign in on You'])
      ]));
    }
    return true;
  }
  function needLoaded(box) {
    if (B.data && vetting()) return false;
    box.appendChild(el('p', { class: B.failed ? 'err' : 'hint',
      text: B.failed || 'Checking your buddies\u2026' }));
    return true;
  }
  function pausedLine(box) {
    if (!vetting()) return false;
    if (vetting().turningUp && vetting().turningUp.restUntil) {
      box.appendChild(window.FYC_JOINING.missedNote(vetting().turningUp, reload));
      return true;
    }
    if (!vetting().paused) return false;
    box.appendChild(el('p', { class: 'hint', text: 'Buddies are paused on this account until a moderator has ' +
      'looked at something raised after a meeting. Who raised it is not shared.' }));
    return true;
  }
  /** What a way of answering still needs, as a line and a button. */
  function needsLine(needs) {
    return el('div', { class: 'buddy-needs' }, [
      el('p', { class: 'hint', text: 'Before a buddy this way: ' + needText(needs) + '. Once, for every pact after.' }),
      el('div', { class: 'actions' }, [el('button', { class: 'btn sm', type: 'button', onclick: showChecks }, ['Do the checks'])])
    ]);
  }

  // ---------- starting one ----------
  // One outing (2026-12-15): three rows, a title and one line each. The
  // reasoning that used to sit under each (who is matched with whom, how
  // long a link lasts) is in the guide; here it was a paragraph between
  // someone and a tap.
  var WAYS = [
    { id: 'match', label: function () { return 'Someone nearby'; },
      sub: function (item) {
        var t = interestText((item.attrs && item.attrs.interests || []).slice(0, 1));
        return t ? 'Into ' + t + ' too' : 'Into something like this too';
      },
      icon: 'pin', go: 'Find my buddy' },
    { id: 'invite', label: function () { return 'A friend'; },
      sub: function () { return 'Send them a link'; }, icon: 'link', go: 'Make the link' },
    { id: 'circle', label: function () { return 'Someone from a circle'; },
      sub: function () { return 'Someone you have both talked with'; }, icon: 'people', go: 'Ask them' },
    // A first triage (2026-12-15): someone who has lived in the city a year
    // or more and offered to welcome people new to it. First for a newcomer.
    { id: 'local', label: function () { return 'A local who knows the city'; },
      sub: function () { return 'Lived there a year or more, and offered'; }, icon: 'home', go: 'Ask a local' }
  ];
  var WAY_ICON = {
    pin: 'M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z',
    link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
    home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
    people: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M17 12a2.8 2.8 0 1 0 0-5.6M15.5 14.6c2.8-.2 5.3 1.3 6 4.4'
  };
  function wayIcon(name) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(NS, 'path');
    path.setAttribute('d', WAY_ICON[name]); path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return el('span', { class: 'way-ico way-' + name }, [svg]);
  }
  // What the person is told about the checks, by way. A match asks for them
  // once you are waiting and before anyone sees anyone; a friend or a circle
  // sees you straight away, so those wait on them.
  var TRUST = {
    match: 'Before you see who it is, you both confirm you are real: LinkedIn and a selfie. About a minute.',
    invite: 'Your friend sees your LinkedIn name and photo and a selfie, so those come first.',
    circle: 'They see your LinkedIn name and photo and a selfie, so those come first.',
    local: 'A local checked the same way as you. You see who once they say yes. Somewhere public, the first time.'
  };

  /** Is anyone free to welcome someone in this city? Asked once a visit
   *  per city; the answer is a yes or a no, never who or how many. */
  function localKey(city) { return String(city || '').trim().toLowerCase(); }
  function localFree(city) {
    var k = localKey(city);
    if (!k) return false;
    if (k in B.localFree) return B.localFree[k];
    B.localFree[k] = null;
    api('GET', '/api/buddies/local?city=' + encodeURIComponent(city)).then(function (r) {
      B.localFree[k] = !!r.free;
      B.sig = '';
      redraw();
    }, function () { B.localFree[k] = false; });
    return null;
  }

  /** The way a newcomer starts on: a local, when one is free. Someone
   *  settled, or with nobody free, starts on someone nearby as before. */
  function firstWay(item) {
    var p = plan() && plan().profile ? plan().profile() : null;
    var fresh = !!(window.FYC && window.FYC.triage && window.FYC.triage.early(p));
    return fresh && localFree(item.cityName) === true ? 'local' : 'match';
  }

  function startForm(item, opts) {
    opts = opts || {};
    var key = 'start:' + item.id;
    var box = el('div', { class: 'buddy-form' });
    if (needAccount(box, 'Someone to hold you to this.')) return box;
    if (needLoaded(box)) return box;
    if (pausedLine(box)) return box;
    if (B.data && B.data.live >= B.data.maxLive) {
      box.appendChild(el('p', { class: 'hint', text: 'You have ' + B.data.maxLive +
        ' on the go. Finish or end one first: a few you keep beat many you do not.' }));
      return box;
    }

    var err = errLine();
    var way = draft(key, 'way', firstWay(item));
    var who = el('div', { class: 'buddy-who' });
    var pickSlot = el('div');
    var go = el('button', { class: 'btn sm', type: 'button' }, ['']);
    var fields = el('div');
    var trust = el('p', { class: 'trust' });

    function paintWay() {
      var w = WAYS.filter(function (x) { return x.id === way; })[0];
      var needs = vetting().needs[way] || [];
      go.textContent = w.go;
      go.hidden = !!needs.length;
      fields.hidden = !!needs.length;
      pickSlot.innerHTML = '';
      // What you have to do comes first: someone yet to confirm their email
      // is told that, not that nobody is free.
      var none = !needs.length && way === 'local' && localFree(item.cityName) === false;
      if (needs.length) pickSlot.appendChild(needsLine(needs));
      else if (none) {
        go.hidden = true; fields.hidden = true;
        pickSlot.appendChild(el('p', { class: 'hint', text: 'Nobody is free to welcome someone in ' +
          (item.cityName || 'this city') + ' right now. Someone nearby who is looking too works as well.' }));
      }
      else if (way === 'circle') pickSlot.appendChild(circlePicker(key));
      trust.textContent = TRUST[way];
      if (goalRow) goalRow.hidden = way !== 'match';
      trust.hidden = none;
    }

    WAYS.forEach(function (w) {
      var id = 'bw-' + item.id + '-' + w.id;
      var radio = el('input', { type: 'radio', name: 'bw-' + item.id, id: id, value: w.id });
      radio.checked = way === w.id;
      radio.addEventListener('change', function () {
        way = w.id;
        (B.drafts[key] = B.drafts[key] || {}).way = way;
        paintWay();
      });
      who.appendChild(el('label', { class: 'way', for: id }, [
        wayIcon(w.icon),
        el('span', { class: 'way-text' }, [el('b', { text: w.label(item) }), el('small', { text: w.sub(item) })]),
        radio
      ]));
    });

    // Only a match uses it, so only a match sends it, and it can be left out.
    var goal = myGoal(), useGoal = el('input', { type: 'checkbox' });
    useGoal.checked = draft(key, 'goal', true) !== false;
    useGoal.addEventListener('change', function () { (B.drafts[key] = B.drafts[key] || {}).goal = useGoal.checked; });
    var goalRow = goal ? el('label', { class: 'buddy-goal' }, [useGoal,
      el('span', { text: 'First, someone who also wants to ' + FYC.goals.text(goal) + '. They see this only if they do.' })]) : null;

    var day = dayField(key, null, item.id), pf = planField(key);
    go.addEventListener('click', guard(err, async function () {
      var body = sideFrom(item, day.input.value, pf.input.value);
      body.via = way;
      if (way === 'match' && goal && useGoal.checked) body.goal = goal;
      if (way === 'circle') {
        body.userId = Number(draft(key, 'person', ''));
        if (!body.userId) throw new Error('Pick who to ask.');
      }
      var out;
      try {
        out = await api('POST', '/api/buddies', body);
      } catch (e) {
        // The answer changed since the sheet asked: say so where it was asked.
        if (way === 'local' && /^Nobody is free/.test(e.message)) {
          B.localFree[localKey(item.cityName)] = false;
          paintWay();
          return;
        }
        throw e;
      }
      // This ask has taken a welcomer's slot; ask again next time.
      if (way === 'local') delete B.localFree[localKey(item.cityName)];
      if (out.token) B.links[out.id] = linkFor(out.token);
      delete B.drafts[key];
      await reload();
      if (opts.onDone) opts.onDone();
    }));
    paintWay();

    box.appendChild(who);
    box.appendChild(pickSlot);
    fields.appendChild(el('div', { class: 'row2' }, [day.node, pf.node]));
    if (goalRow) fields.appendChild(goalRow);
    box.appendChild(fields);
    box.appendChild(trust);
    box.appendChild(err);
    box.appendChild(el('div', { class: 'actions' }, [go]));
    return box;
  }

  function circlePicker(key) {
    var wrap = el('div');
    if (!B.cands) {
      wrap.appendChild(el('p', { class: 'hint', text: 'Looking through your circles…' }));
      api('GET', '/api/buddies/candidates').then(function (r) {
        B.cands = r.people;
        B.sig = '';
        redraw();
      }, function (e) { wrap.innerHTML = ''; wrap.appendChild(el('p', { class: 'err', text: e.message })); });
      return wrap;
    }
    if (!B.cands.length) {
      wrap.appendChild(el('p', { class: 'hint', text: 'Nobody yet. Once you and someone else have both ' +
        'said something in a circle, they show up here.' }));
      return wrap;
    }
    var sel = keep(key, 'person', el('select', { 'aria-label': 'Who to ask' }, [
      el('option', { value: '', text: 'Pick someone' })
    ].concat(B.cands.map(function (p) {
      return el('option', { value: String(p.userId), text: p.display + ' (' + p.circleName + ')' });
    }))));
    sel.value = draft(key, 'person', '');
    wrap.appendChild(el('label', { class: 'field' }, [el('span', { text: 'Who' }), sel]));
    return wrap;
  }

  function linkFor(token) {
    return location.origin + location.pathname + '#buddy=' + token;
  }

  // ---------- one pact ----------
  function stageText(side, mine) {
    var when = dayText(side.due);
    if (side.stage === 'went') return mine ? 'You went.' : 'Went.';
    if (side.stage === 'missed') return mine ? 'You did not make it this time.' : 'Did not make it this time.';
    if (side.stage === 'due') return mine ? 'Your day was ' + when + '.' : 'Their day was ' + when + '; no word yet.';
    return 'By ' + when + '.';
  }

  /** One person's half of a pact: whose plan, where, the plan in their own
   *  words, and how it went. The place is named only when the two differ. */
  function sideBlock(side, who, mine, samePlace) {
    return el('div', { class: 'buddy-side' + (side.outcome === 'went' ? ' went' : '') }, [
      el('p', { class: 'buddy-who-line' }, [who + (samePlace ? '' : ' · ' + side.orgName)]),
      side.plan ? el('p', { class: 'plan', text: side.plan }) : null,
      el('p', { class: 'hint', text: stageText(side, mine) }),
      side.note ? el('p', { class: 'buddy-note', text: '“' + side.note + '”' }) : null
    ]);
  }

  /**
   * Why these two, in one line. Matching that will not say why reads as
   * arbitrary (the common complaint about apps that seat strangers), and
   * here there is always a plain answer: the circle you share, the link you
   * sent, or the interest and the questions the match was made on. The
   * answers to those questions stay private; only that they counted is said.
   */
  function whyLine(b) {
    var them = b.them ? b.them.display : 'They';
    if (b.via === 'circle') return 'From ' + (b.circleName || 'a circle') + ', where you have both spoken.';
    if (b.via === 'local') return b.startedByMe ? them + ' has lived here a year or more and offered to welcome people new to it.' +
        upForText(b.upFor)
      : them + ' is new here and asked for someone who knows the city.';
    if (b.via === 'invite') return b.startedByMe ? 'A friend you invited.' : 'You came in on ' + them + '’s link.';
    var mine = plan() && b.mine ? plan().live(b.mine.orgId) : null;
    var theirs = plan() && b.theirs ? plan().live(b.theirs.orgId) : null;
    var a = (mine && mine.interests) || [], c = (theirs && theirs.interests) || [];
    var shared = a.filter(function (id) { return c.indexOf(id) !== -1; });
    var on = shared.slice(0, 2).map(function (id) { return label(id).toLowerCase(); }).join(' and ');
    if (b.sharedGoal) return 'Matched in ' + ((b.mine && b.mine.cityName) || 'your city') + ': you both want to ' + FYC.goals.text(b.sharedGoal) + '.';
    return 'Matched in ' + ((b.mine && b.mine.cityName) || 'your city') + (on ? ' on ' + on : '') +
      ', and on how you both answered the personality questions.';
  }

  function checkInBox(b) {
    var key = 'check:' + b.id;
    var err = errLine();
    var note = keep(key, 'note', el('input', { type: 'text', maxlength: '280',
      value: draft(key, 'note', ''), placeholder: 'A line for ' + b.them.display + ' (optional)' }));
    function send(went) {
      return guard(err, async function () {
        await api('POST', '/api/buddies/' + b.id + '/checkin', { went: went, note: note.value });
        delete B.drafts[key];
        await reload();
      });
    }
    var due = b.mine.stage === 'due';
    // Before the day this is a question nobody needs yet, so it waits
    // behind one quiet button rather than taking half the card.
    if (!due && !B.early[b.id]) {
      return el('p', { class: 'hint' }, [
        el('button', { class: 'linkish', type: 'button', onclick: function () { B.early[b.id] = true; B.sig = ''; redraw(); } },
          ['Been already? Say so'])
      ]);
    }
    return el('div', { class: 'planbox' }, [
      el('p', { class: 'hint', text: due
        ? 'Did you go? Either answer is a whole answer, and only ' + b.them.display + ' sees it.'
        : 'Been already? Say so whenever it happens.' }),
      el('label', { class: 'field' }, [el('span', { text: 'A line, if you like' }), note]),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: B.primary === b.id ? 'btn sm' : 'btn ghost sm', type: 'button', onclick: send(true) }, ['I went']),
        due ? el('button', { class: 'btn ghost sm', type: 'button', onclick: send(false) }, ['I did not go']) : null
      ])
    ]);
  }

  function againBox(b) {
    var key = 'again:' + b.id;
    var err = errLine();
    var day = dayField(key, null, b.mine.orgId), pf = planField(key, b.mine.plan);
    return el('div', { class: 'planbox' }, [
      el('p', { class: 'hint', text: 'Pick another day. The plan from last time is here to change: ' +
        'what got in the way is usually the part to plan around.' }),
      el('div', { class: 'row2' }, [day.node, pf.node]),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
          await api('POST', '/api/buddies/' + b.id + '/again', {
            due: endOfDay(day.input.value), plan: pf.input.value.trim()
          });
          delete B.drafts[key];
          await reload();
        }) }, ['Try again on that day'])
      ])
    ]);
  }

  /** Stepping back is two taps, because the other person will see it. */
  function endButton(b, text, warn) {
    var err = errLine();
    if (!B.confirm[b.id]) {
      return el('span', { class: 'buddy-end' }, [
        el('button', { class: 'linkish', type: 'button', onclick: function (ev) {
          if (!warn) return doEnd(b, err)(ev);
          B.confirm[b.id] = true; B.sig = ''; redraw();
        } }, [text]),
        err
      ]);
    }
    return el('div', { class: 'buddy-confirm' }, [
      el('p', { class: 'hint', text: warn }),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: doEnd(b, err) }, [text]),
        el('button', { class: 'linkish', type: 'button', onclick: function () {
          delete B.confirm[b.id]; B.sig = ''; redraw();
        } }, ['Keep it'])
      ])
    ]);
  }
  function doEnd(b, err) {
    return guard(err, async function () {
      await api('POST', '/api/buddies/' + b.id + '/end');
      delete B.confirm[b.id];
      delete B.links[b.id];
      await reload();
    });
  }

  function linkBox(b) {
    var err = errLine();
    var link = B.links[b.id];
    if (!link) {
      return el('div', { class: 'planbox' }, [
        el('p', { class: 'hint', text: 'The link is shown once, when it is made, and nobody has used it yet. ' +
          'It works until ' + dayText(b.expiresAt) + '.' }),
        err,
        el('div', { class: 'actions' }, [
          el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
            var out = await api('POST', '/api/buddies/' + b.id + '/link');
            B.links[b.id] = linkFor(out.token);
            B.sig = ''; redraw();
          }) }, ['Make a new link']),
          endButton(b, 'Call it off')
        ])
      ]);
    }
    var field = el('input', { type: 'text', readonly: true, value: link, 'aria-label': 'Invite link' });
    var said = el('span', { class: 'copied', role: 'status' });
    return el('div', { class: 'planbox' }, [
      el('p', { class: 'hint', text: 'Send this to the friend you have in mind. It works once, until ' +
        dayText(b.expiresAt) + ', and this is the only time it is shown.' }),
      el('div', { class: 'buddy-link' }, [field,
        el('button', { class: 'btn sm', type: 'button', onclick: function () {
          field.select();
          var done = function () { said.textContent = 'Copied'; };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).then(done, function () {
              said.textContent = document.execCommand && document.execCommand('copy') ? 'Copied' : 'Select it and copy';
            });
          } else {
            said.textContent = document.execCommand && document.execCommand('copy') ? 'Copied' : 'Select it and copy';
          }
        } }, ['Copy']), said]),
      el('div', { class: 'actions' }, [endButton(b, 'Call it off')])
    ]);
  }

  function hideImg(e) { e.currentTarget.hidden = true; }

  /** Who the other person is: their selfie, the pose it was asked for, and
   *  their LinkedIn name and photo, side by side. Open until looked at. */
  function vetBlock(b) {
    var v = b.vet;
    if (!v) return null;
    var base = D.apiUrl('/api/buddies/' + b.id + '/photo/');
    var who = b.them.display;
    var pics = el('div', { class: 'buddy-vet-pics' }, [
      v.selfie ? el('figure', {}, [
        el('img', { src: base + 'selfie?v=' + v.selfie.takenAt, alt: who + '\u2019s selfie', onerror: hideImg }),
        el('figcaption', { text: 'Selfie, asked to: ' + v.selfie.pose.toLowerCase() })
      ]) : el('p', { class: 'hint', text: 'No selfie to show.' }),
      v.linkedin && v.linkedin.photo ? el('figure', {}, [
        el('img', { src: base + 'linkedin?v=' + v.linkedin.linkedAt, alt: who + '\u2019s LinkedIn photo', onerror: hideImg }),
        el('figcaption', { text: 'LinkedIn: ' + v.linkedin.name })
      ]) : el('p', { class: 'hint', text: v.linkedin ? 'LinkedIn: ' + v.linkedin.name + ' (no photo there)'
        : 'No LinkedIn linked.' })
    ]);
    var open = B.vetOpen[b.id] !== undefined ? B.vetOpen[b.id] : b.mine && b.mine.stage === 'before';
    return el('details', { class: 'buddy-vet', open: open, ontoggle: function (e) {
      B.vetOpen[b.id] = e.currentTarget.open;
    } }, [
      el('summary', { text: 'Who ' + who + ' is' }),
      pics,
      el('p', { class: 'hint', text: 'The same person, doing what they were asked? If something does not fit, ' +
        'you can step back without saying why, and after the day tell a moderator privately.' })
    ]);
  }

  /** Did anything feel off? Asked once, after the day; only moderators see it. */
  function checkBox(b) {
    if (B.thanked[b.id]) {
      return el('p', { class: 'hint', role: 'status', text: 'Thank you. That stays between you and the moderators.' });
    }
    if (!b.check || b.check.answered || !b.them) return null;
    var key = 'chk:' + b.id;
    var err = errLine();
    var who = b.them.display;
    function answer(off, note) {
      return guard(err, async function () {
        await api('POST', '/api/buddies/' + b.id + '/check', { off: off, note: note ? note.value : '' });
        delete B.drafts[key];
        B.thanked[b.id] = true;
        await reload();
      });
    }
    var kids = [el('p', { class: 'hint', text: 'Private, after the day: did anything about ' + who +
      ' feel off? Only a moderator sees your answer; ' + who + ' never does. Two people saying so pauses ' +
      'their buddies until a moderator has looked.' })];
    if (draft(key, 'off', '') === 'yes') {
      var note = keep(key, 'note', el('textarea', { rows: '3', maxlength: '1000',
        placeholder: 'What happened, if you want to say (optional)' }));
      note.value = draft(key, 'note', '');
      kids.push(el('label', { class: 'field' }, [el('span', { text: 'For the moderator' }), note]));
      kids.push(err);
      kids.push(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: answer(true, note) }, ['Send to a moderator']),
        el('button', { class: 'linkish', type: 'button', onclick: function () {
          B.drafts[key].off = ''; B.sig = ''; redraw();
        } }, ['Back'])
      ]));
    } else {
      kids.push(err);
      kids.push(el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: answer(false) }, ['No, it was fine']),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
          (B.drafts[key] = B.drafts[key] || {}).off = 'yes'; B.sig = ''; redraw();
        } }, ['Something felt off'])
      ]));
    }
    return el('div', { class: 'planbox buddy-check' }, kids);
  }

  function interestText(ids) {
    return (ids || []).slice(0, 2).map(function (id) { return label(id).toLowerCase(); }).join(' or ');
  }

  /** What a saved card shows about its pact, if it has one. */
  function pactBody(b, item) {
    var kids = [];
    if (b.status === 'waiting') {
      // The checks come now, while someone is being found, and nobody is
      // paired or shown until they are done (One outing, 2026-12-15).
      var pending = (vetting() && vetting().needs && vetting().needs.pair) || [];
      var near = b.nearby > 0 ? 'Someone nearby is looking too.' : '';
      var checks = pending.length === 2 ? 'Two quick checks' : 'One more check';
      if (pending.length) {
        // "then you are paired" only when someone is there to be paired with.
        kids.push(el('p', { class: 'hint', text: near ? near + ' ' + checks + ', then you are paired.'
          : checks + ', so you can be paired as soon as someone turns up.' }));
        kids.push(el('div', { class: 'actions' }, [
          el('button', { class: B.primary === b.id ? 'btn sm' : 'btn ghost sm', type: 'button', onclick: showChecks }, ['Do the checks']),
          endButton(b, 'Stop looking')
        ]));
      } else {
        kids.push(el('p', { class: 'hint', text: near || ('Looking for someone in ' + (b.mine.cityName || 'your city') +
          '. They will show up here, by ' + dayText(b.expiresAt) + ' or not at all.') }));
        kids.push(el('div', { class: 'actions' }, [endButton(b, 'Stop looking')]));
      }
    } else if (b.status === 'invited') {
      kids.push(linkBox(b));
    } else if (b.status === 'asked') {
      kids.push(el('p', { class: 'hint', text: b.via === 'local'
        ? 'Asked a local who offered to welcome people new to ' + (b.mine.cityName || 'the city') +
          '. You see who once they say yes, by ' + dayText(b.expiresAt) + '.'
        : 'Asked ' + b.them.display + (b.circleName ? ' from ' + b.circleName : '') + '. It is theirs to answer.' }));
      kids.push(el('div', { class: 'actions' }, [endButton(b, 'Call it off')]));
    } else if (b.status === 'active') {
      // The card says what to do next; the plans side by side, why you two,
      // and who they are sit one tap down (One outing, 2026-12-15).
      if (b.bothWent) {
        kids.push(el('p', { class: 'buddy-done', text: 'You both went. That is what this was for.' }));
      } else if (b.mine.stage === 'missed') {
        kids.push(againBox(b));
      } else if (b.mine.stage !== 'went') {
        kids.push(checkInBox(b));
      }
      kids.push(checkBox(b));
      // Before the day, talking is the thing to do, so it is the one filled
      // button. Once the day has gone, "I went" above is.
      // Only on the first card on Home, and not once "Been already" has
      // opened a filled I went above it: one filled button per screen.
      var talk = B.primary === b.id && b.mine.stage === 'before' && !B.early[b.id] && !b.bothWent;
      kids.push(el('div', { class: 'pact-foot' }, [
        el('button', { class: talk ? 'btn' : 'btn ghost', type: 'button', onclick: function () {
          if (window.FYC_SHOW) window.FYC_SHOW('messages');
        } }, ['Message ' + b.them.display])
      ]));
      var same = !!(b.theirs && b.theirs.orgId === b.mine.orgId);
      kids.push(el('details', { class: 'pact-more' }, [
        el('summary', { text: 'Plans, and who ' + b.them.display + ' is' }),
        el('div', { class: 'buddy-pair' }, [
          sideBlock(b.mine, 'Your plan', true, same),
          b.theirs ? sideBlock(b.theirs, b.them.display + '’s plan', false, same) : null
        ]),
        el('p', { class: 'why-line', text: whyLine(b) }),
        vetBlock(b),
        el('div', { class: 'actions' }, [endButton(b, b.bothWent ? 'End it' : 'Step back',
          b.bothWent ? null : b.them.display + ' will see that you stepped back. Nothing else is said.')])
      ]));
    } else {
      var why = b.status === 'declined' ? (b.via === 'local' && b.startedByMe ? 'The local you asked could not this time; asking again goes to someone else.'
          : (b.them ? b.them.display : 'They') + ' said not this time.')
        : b.status === 'lapsed' ? (b.via === 'invite' ? 'Nobody used the link before it ran out.'
          : b.via === 'local' ? 'The local you asked could not this week.'
          : b.via === 'circle' ? (b.them ? b.them.display : 'They') + ' did not answer within a week.'
          : 'Nobody nearby was looking before your day.')
        : b.endedByMe ? 'You stepped back from this.'
        : (b.them ? b.them.display : 'Your buddy') + ' stepped back from this.';
      kids.push(el('p', { class: 'hint', text: why + ' You can start another from the place’s card.' }));
      kids.push(checkBox(b));
    }
    return kids;
  }

  /** Why a pact that is over is over, for the place's own card. */
  function overText(b) {
    var them = b.them ? b.them.display : 'They';
    if (b.via === 'local' && b.startedByMe && (b.status === 'declined' || b.status === 'lapsed')) {
      return 'The local you asked could not this time.';
    }
    if (b.status === 'declined') return them + ' said not this time.';
    if (b.status === 'lapsed') return b.via === 'invite' ? 'Nobody used the link before it ran out.'
      : b.via === 'circle' ? them + ' did not answer within a week.' : 'Nobody nearby was looking before your day.';
    if (b.bothWent) return 'You both went.';
    return b.endedByMe ? 'You stepped back from the last one.' : them + ' stepped back from the last one.';
  }

  /** Is this pact worth a card of its own on Home? Live ones, ones where you
   *  both went and it has not been ended, and ones with the private question
   *  still open (stepping back after a day that felt wrong is exactly when
   *  someone needs to say so). */
  function onHome(b) {
    return !b.asksMe && !!b.mine &&
      (!!LIVE[b.status] || !!(b.check && !b.check.answered) || !!B.thanked[b.id]);
  }

  /** One pact, as a hero card: the place's picture with your two faces on
   *  it, the day, "{place}, with {them}", your plan, then what to do. */
  function pactCard(b) {
    var A = art();
    var P = plan();
    var item = P ? P.items().filter(function (it) { return it.id === b.mine.orgId; })[0] : null;
    var faces = el('span', { class: 'pact-faces', 'aria-hidden': 'true' }, [
      A && B.user ? D.face(B.user.id, 40) : null,
      A && b.them ? D.face(b.them.id, 40) : null
    ]);
    var org = !item && P && P.live ? P.live(b.mine.orgId) : null;
    var banner = P && P.heroArt ? P.heroArt(item || { attrs: { interests: (org && org.interests) || [] } }) : null;
    if (banner) banner.appendChild(faces);
    var paired = b.status === 'active' || (b.them && !LIVE[b.status]);
    var title = paired ? b.mine.orgName + ', with ' + (b.them ? b.them.display : 'your buddy') : headline(b);
    var when = b.mine.due ? (b.mine.stage === 'due' || b.mine.stage === 'missed' ? 'Your day was ' : 'By ') + dayText(b.mine.due) : '';
    var eyebrow = [b.needsMe ? 'Your turn' : '', when].filter(Boolean).join(' · ');
    return el('article', { class: 'card hero pact', id: 'pact-' + b.id, tabindex: '-1', 'aria-label': 'You and ' + (b.them ? b.them.display : 'your buddy') }, [
      banner || faces,
      el('div', { class: 'hero-body' }, [
        eyebrow ? el('p', { class: 'hero-eyebrow', text: eyebrow }) : null,
        el('h3', { text: title }),
        b.mine.plan ? el('p', { class: 'hero-meta', text: b.mine.plan }) : !paired ? el('p', { class: 'hero-meta', text: b.mine.orgName }) : null
      ].concat(pactBody(b, item)))
    ]);
  }

  // ---------- what Home asks for ----------

  /** Each pact worth a card, under the asks. */
  function hero(host) {
    if (!B.on || !B.user) return;
    // What needs you first, then the soonest day.
    var cards = ((B.data && B.data.buddies) || []).filter(onHome).sort(function (x, y) {
      return (y.needsMe ? 1 : 0) - (x.needsMe ? 1 : 0) || (x.mine.due || 0) - (y.mine.due || 0);
    });
    // One filled button per screen: it goes to the first card, unless
    // something above (an ask to answer, the checks) already has one.
    var taken = !!host.querySelector('.btn:not(.ghost):not(.linkish)');
    B.primary = !taken && cards[0] ? cards[0].id : null;
    cards.forEach(function (b) { host.appendChild(pactCard(b)); });
  }

  function headline(b) {
    if (b.status === 'active') return 'Buddy: ' + b.them.display;
    if (b.status === 'waiting') return 'Finding a buddy';
    if (b.status === 'invited') return 'Buddy invite sent';
    // A local is not named until they say yes.
    if (b.status === 'asked') return b.them ? 'Asked ' + b.them.display : 'Asked a local';
    return 'Buddy';
  }

  var LIVE = { waiting: 1, invited: 1, asked: 1, active: 1 };

  /** The newest pact of mine on this place, live ones first. */
  function pactFor(orgId) {
    var list = (B.data && B.data.buddies) || [];
    var mine = list.filter(function (b) { return !b.asksMe && b.mine && b.mine.orgId === orgId; });
    return mine.filter(function (b) { return LIVE[b.status]; })[0] || mine[0] || null;
  }

  // ---------- what app.js asks for ----------

  /** The part of a saved card that is about a buddy. */
  function slot(item) {
    if (!B.on) return null;
    var b = B.user ? pactFor(item.id) : null;
    var live = b && LIVE[b.status];
    // The pact itself is a card at the top of Home. Here it is one line that
    // takes you to it, so the place's card stays about the place.
    var toCard = (live || (b && onHome(b))) ? el('p', { class: 'buddy-line' }, [
      el('button', { class: 'linkish', type: 'button', onclick: function () {
        var card = document.getElementById('pact-' + b.id);
        if (!card) return;
        card.scrollIntoView({ block: 'start', behavior: 'smooth' });
        card.focus({ preventScroll: true });
      } }, [live ? headline(b) + (b.status === 'active' ? ', by ' + dayText(b.mine.due) : '') : 'Your last buddy'])
    ]) : null;
    if (live) return toCard;
    // An ended pact can stay on Up next a while for its private question,
    // but the place is free for another buddy straight away. Starting one
    // is the sheet, the same one the card at the top opens.
    var start = el('p', { class: 'buddy-start' }, [
      b && !toCard ? el('span', { class: 'hint', text: overText(b) + ' ' }) : null,
      el('button', { class: 'linkish', type: 'button', onclick: function () { sheet(item); } }, ['Go with a buddy'])
    ]);
    return toCard ? el('div', {}, [toCard, start]) : start;
  }

  /** An answer to somebody: which of your places, which day, what plan. */
  function answerForm(key, offered, onGo, goText) {
    var err = errLine();
    var items = plan() ? plan().items() : [];
    var options = items.map(function (it) { return { value: it.id, text: it.name, item: it }; });
    var same = offered && !items.some(function (it) { return it.id === offered.orgId; });
    var live = same && plan() ? plan().live(offered.orgId) : null;
    if (same && live) options.unshift({ value: offered.orgId, text: 'The same place: ' + offered.orgName, live: live });
    else if (offered && !same) {
      // Already saved: lead with it.
      options.sort(function (a, b) { return (b.value === offered.orgId) - (a.value === offered.orgId); });
    }
    var box = el('div', { class: 'buddy-form' });
    if (!options.length) {
      box.appendChild(el('p', { class: 'hint', text: 'You have not saved a place yet, so there is nothing to hold you to. ' +
        'Save a place from Find, then come back here: this will wait.' }));
      box.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
          if (plan()) plan().showTab('find');
        } }, ['Find something'])
      ]));
      return box;
    }
    var sel = keep(key, 'place', el('select', { 'aria-label': 'Your place' }, options.map(function (o) {
      return el('option', { value: o.value, text: o.text });
    })));
    sel.value = draft(key, 'place', options[0].value);
    var day = dayField(key, offered && offered.due), pf = planField(key);
    var go = el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
      var o = options.filter(function (x) { return x.value === sel.value; })[0] || options[0];
      var org = o.item;
      if (!org && o.live) {
        // Saving it is part of saying yes: the place gets its checklist too.
        plan().add(o.live);
        org = plan().items().filter(function (it) { return it.id === o.value; })[0];
      }
      await onGo(sideFrom(org, day.input.value, pf.input.value));
      delete B.drafts[key];
    }) }, [goText]);
    box.appendChild(el('label', { class: 'field' }, [el('span', { text: 'Your place' }), sel]));
    box.appendChild(el('div', { class: 'row2' }, [day.node, pf.node]));
    box.appendChild(el('p', { class: 'hint', text: (B.data && B.data.planAsk) || '' }));
    box.appendChild(err);
    box.appendChild(el('div', { class: 'actions' }, [go]));
    return box;
  }

  function inviteCard() {
    var inv = B.invite;
    peekInvite();
    if (inv.error) {
      return el('div', { class: 'notice bad buddy-ask', role: 'status' }, [
        el('b', { text: 'That buddy invitation did not open. ' }), inv.error, ' ',
        el('button', { class: 'linkish', type: 'button', onclick: function () { dropInvite(); redraw(); } }, ['Dismiss'])
      ]);
    }
    if (!inv.info) return el('p', { class: 'hint', text: 'Opening the invitation…' });
    var i = inv.info;
    var card = el('article', { class: 'card buddy-ask' }, [
      el('h3', { text: i.from + ' asked you to be their accountability buddy' }),
      el('p', { class: 'where', text: 'They are doing the first step at ' + i.place.orgName +
        (i.place.cityName ? ', ' + i.place.cityName : '') + ', by ' + dayText(i.place.due) + '.' }),
      el('p', { class: 'hint', text: 'You each pick one place, a day and how you will get there. ' +
        'Once your days have gone, you each say whether you went. That is all it is.' })
    ]);
    if (needAccount(card, 'To answer ' + i.from + '.', true)) return card;
    if (needLoaded(card) || pausedLine(card)) return card;
    if (vetting().needs.join.length) {
      card.appendChild(el('p', { class: 'hint', text: 'First, ' + needText(vetting().needs.join) +
        ', just below. ' + i.from + ' has done the same. Then answer here.' }));
      card.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'linkish', type: 'button', onclick: function () { dropInvite(); redraw(); } }, ['Not now'])
      ]));
      return card;
    }
    card.appendChild(answerForm('invite', i.place, async function (side) {
      side.token = inv.token;
      await api('POST', '/api/buddies/join', side);
      dropInvite();
      await reload();
    }, 'Be ' + i.from + '’s buddy'));
    card.appendChild(el('div', { class: 'actions' }, [
      el('button', { class: 'linkish', type: 'button', onclick: function () { dropInvite(); redraw(); } }, ['Not now'])
    ]));
    return card;
  }

  function askCard(b) {
    var err = errLine();
    var needs = (vetting() && vetting().needs.accept) || [];
    var local = b.via === 'local';
    return el('article', { class: 'card buddy-ask' }, [
      el('h3', { text: local ? b.them.display + ' is new here and asked for a local'
        : b.them.display + ' asked you to be their buddy' }),
      local ? el('p', { class: 'hint', text: 'You offered to welcome people new to ' + (b.theirs.cityName || 'the city') +
        '. Go along with them, or say not this time; either is fine.' }) : null,
      el('p', { class: 'where', text: (b.circleName ? 'From ' + b.circleName + '. ' : '') +
        'They are going to ' + b.theirs.orgName + ' by ' + dayText(b.theirs.due) + '.' }),
      b.theirs.plan ? el('p', { class: 'hint plan', text: '“' + b.theirs.plan + '”' }) : null,
      needs.length ? el('p', { class: 'hint', text: 'To say yes: ' + needText(needs) + ', just below. ' +
        b.them.display + ' has done the same.' }) : answerForm('ask:' + b.id, b.theirs, async function (side) {
        await api('POST', '/api/buddies/' + b.id + '/accept', side);
        await reload();
      }, 'Yes, and that is mine'),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
          await api('POST', '/api/buddies/' + b.id + '/decline');
          await reload();
        }) }, ['Not this time'])
      ])
    ]);
  }

  /** Above the list: what is waiting on you, and pacts with no card. */
  function head(host) {
    if (!B.on) return;
    if (B.invite) host.appendChild(inviteCard());
    if (!B.user) return;
    load(false);
    var list = (B.data && B.data.buddies) || [];
    var asks = list.filter(function (b) { return b.asksMe; });
    asks.forEach(function (b) { host.appendChild(askCard(b)); });

    // The checks, once, here: asked for, or needed to answer what is waiting.
    var st = vetting();
    if (st && vet()) {
      var waiting = (B.invite && B.invite.info && st.needs.join.length) ||
        (asks.length && st.needs.accept.length);
      if (vet().wanted() || waiting) {
        host.appendChild(vet().panel(st, {
          onChange: onVetChange,
          onClose: waiting ? null : function () { B.sig = ''; redraw(); }
        }));
      }
    }

    // Every pact now has a card of its own on Home (hero, below), whether
    // or not its place is still on the Saved list — so a pact on a place
    // removed since, or joined from a link with a place this browser never
    // saved, is no longer a special case here.
  }

  /**
   * Your checks, at a glance, on You — where people look for "am I
   * verified". The checks themselves are done on Home, beside the buddy they
   * are for, so this says where each stands and takes you there.
   */
  function checksSummary() {
    if (!B.on || !B.user || !B.user.joined) return null;
    var st = vetting();
    if (!st) { load(false); return null; }
    var rows = [
      ['Email', st.email ? 'Confirmed' : 'Not confirmed yet', st.email],
      ['LinkedIn', st.linkedin ? 'Linked as ' + st.linkedin.name : 'Not linked', !!st.linkedin],
      ['Selfie', st.selfie && st.selfie.fresh ? 'Taken ' + dayText(st.selfie.takenAt)
        : st.selfie ? 'Too old to start a pact with' : 'Not taken', !!(st.selfie && st.selfie.fresh)],
      ['Personality questions', st.bigFive ? 'Answered. Nobody sees them.' : 'Not answered', !!st.bigFive]
    ];
    var all = rows.every(function (r) { return r[2]; });
    return el('article', { class: 'card you-checks' }, [
      el('h3', { text: 'Checks before meeting' }),
      el('ul', { class: 'check-rows' }, rows.map(function (r) {
        return el('li', { class: r[2] ? 'ok' : '' }, [
          el('span', { class: 'tick', 'aria-hidden': 'true', text: r[2] ? '✓' : '·' }),
          el('b', { text: r[0] }), el('span', { text: r[1] })
        ]);
      })),
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
          if (plan()) plan().showTab('plan');
          showChecks();
        } }, [all ? 'Review them' : 'Finish them'])
      ])
    ]);
  }

  /**
   * Welcome a newcomer (2026-12-15). Someone who has lived in their city a
   * year or more can offer to go along with a newcomer's first outing. It
   * rests on their word about the year — nothing can check that, and the
   * card says so — and on the same checks as every buddy, which can.
   */
  /** " Up for a coffee or a walk, on weekends." from a welcomer's choices,
   *  or nothing when they chose none (anything goes). */
  function upForText(ids) {
    var all = (window.FYC && window.FYC.WELCOME_FOR) || [];
    var pick = function (want) {
      return all.filter(function (w) { return want.indexOf(w.id) !== -1 && (ids || []).indexOf(w.id) !== -1; })
        .map(function (w) { return w.label; });
    };
    var kinds = pick(['coffee', 'walk', 'along']), times = pick(['weekday-eve', 'weekend']);
    var or = function (xs) { return xs.length > 1 ? xs.slice(0, -1).join(', ') + ' or ' + xs[xs.length - 1] : xs[0]; };
    if (!kinds.length && !times.length) return '';
    return ' Up for ' + (kinds.length ? or(kinds) : 'meeting') + (times.length ? ', on ' + or(times) : '') + '.';
  }

  /** The welcomer's own choices, as pills that save as they are tapped. */
  function upForPicker(w, err) {
    var chosen = (w.upFor || []).slice();
    var all = (window.FYC && window.FYC.WELCOME_FOR) || [];
    var row = el('div', { class: 'pills welcome-for', role: 'group', 'aria-label': 'What you are up for' },
      all.map(function (opt) {
        var b = el('button', { class: 'pill', type: 'button', 'aria-pressed': chosen.indexOf(opt.id) !== -1 ? 'true' : 'false' },
          [opt.label.charAt(0).toUpperCase() + opt.label.slice(1)]);
        b.addEventListener('click', guard(err, async function () {
          var on = chosen.indexOf(opt.id) === -1;
          var next = on ? chosen.concat(opt.id) : chosen.filter(function (x) { return x !== opt.id; });
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          try {
            await api('PATCH', '/api/me', { welcomeFor: next });
            chosen = next;
            w.upFor = next;
          } catch (e) {
            b.setAttribute('aria-pressed', on ? 'false' : 'true');
            throw e;
          }
        }));
        return b;
      }));
    return el('div', { class: 'welcome-for-box' }, [
      el('p', { class: 'hint', text: 'What you are up for. Whoever you say yes to sees this with your name. None picked means anything.' }),
      row
    ]);
  }

  function welcomeCard() {
    var st = vetting(), w = B.data && B.data.welcomer;
    if (!B.on || !B.user || !st || !w) return null;
    // The server's word on the city, not the copy from sign-in: saving the
    // profile above changes it without signing in again.
    var city = w.city !== undefined ? w.city : ((B.user && B.user.city) || '');
    var err = errLine();
    var kids = [el('h3', { text: 'Welcome a newcomer' })];
    var checks = function () {
      return el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        if (plan()) plan().showTab('plan');
        showChecks();
      } }, ['Do the checks']);
    };
    if (w.on) {
      kids.push(el('p', { text: 'People new to ' + (city || 'your city') + ' can ask you along to a first outing: ' +
        'a walk, a coffee, the place they picked. At most ' + w.max + ' at a time, each yours to say yes or no to.' }));
      // Still offering, but a selfie has aged out: nobody is sent to them
      // until it is retaken, and they should hear that from here.
      var stale = !w.findable && st.needs.welcome.length;
      if (stale) kids.push(el('p', { class: 'hint', text: 'Nobody new is sent to you while your checks are out of date. ' +
        'Still needed: ' + needText(st.needs.welcome) + '.' }));
      kids.push(upForPicker(w, err));
      kids.push(err);
      var row = [];
      if (stale) row.push(checks());
      row.push(el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
        await api('PATCH', '/api/me', { welcomer: false });
        await reload();
        refreshYou();
      }) }, ['Stop offering']));
      kids.push(el('div', { class: 'actions' }, row));
      return el('article', { class: 'card you-welcome' }, kids);
    }
    kids.push(el('p', { text: 'If you have lived in ' + (city || 'your city') + ' a year or more, you could be the first ' +
      'person someone new meets there. They ask; you say yes or not this time.' }));
    if (!city) {
      kids.push(el('p', { class: 'hint', text: 'Add your city above first.' }));
      return el('article', { class: 'card you-welcome' }, kids);
    }
    if (st.needs.welcome.length) {
      kids.push(el('p', { class: 'hint', text: 'First: ' + needText(st.needs.welcome) + ', the same checks as every buddy.' }));
      kids.push(el('div', { class: 'actions' }, [checks()]));
      return el('article', { class: 'card you-welcome' }, kids);
    }
    var yes = el('input', { type: 'checkbox', id: 'welcome-year' });
    kids.push(el('label', { class: 'check', for: 'welcome-year' }, [yes,
      el('span', { text: 'I have lived in ' + city + ' for a year or more' })]));
    kids.push(el('p', { class: 'hint', text: 'Nobody can check that, so it rests on your word.' }));
    kids.push(err);
    kids.push(el('div', { class: 'actions' }, [el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
      if (!yes.checked) throw new Error('Tick that you have lived there a year or more.');
      await api('PATCH', '/api/me', { welcomer: true, yearHere: true });
      await reload();
      refreshYou();
    }) }, ['Offer to welcome'])]));
    return el('article', { class: 'card you-welcome' }, kids);
  }

  /** Draw You again, unless someone is typing on it. */
  function refreshYou() {
    var you = document.getElementById('view-you');
    if (you && !you.hidden && window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
  }

  function needsMe() {
    return (B.data && B.user && B.data.needsMe) || 0;
  }

  // ---------- wiring ----------
  /** Called by social.js once it knows there is a backend, and on every
   *  sign-in and sign-out. */
  function enable(state) {
    B.on = true;
    var was = B.user && B.user.id;
    B.user = state.user;
    if (!B.user || (B.user.id !== was)) {
      B.data = null; B.sig = ''; B.cands = null; B.links = Object.create(null); B.failed = null;
      B.drafts = Object.create(null); B.loadedAt = 0; B.thanked = Object.create(null); B.early = Object.create(null);
      if (vet() && was) vet().reset();
    }
    if (B.user) load(true);
    else redraw();
  }

  readInviteLink();
  // A link opened while the app is already showing is a hash change, not a
  // load, and an invitation is for the Saved tab.
  window.addEventListener('hashchange', function () {
    if (readInviteLink() && plan()) plan().showTab('plan');
  });
  if (B.invite) {
    var goSaved = function () { if (plan()) plan().showTab('plan'); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', goSaved);
    else setTimeout(goSaved, 0);
  }

  /**
   * "Who comes with you?": the whole of starting a buddy, in one sheet over
   * Up next. The day and the place come from the card it was opened from.
   */
  function sheet(item) {
    var old = document.getElementById('buddy-sheet');
    if (old) old.remove();
    var title = el('h3', { id: 'buddy-sheet-title', text: 'Who comes with you?' });
    var body = el('div', { class: 'sheet-body' });
    var dlg = el('dialog', { class: 'sheet', id: 'buddy-sheet', 'aria-labelledby': 'buddy-sheet-title' }, [
      el('span', { class: 'grabber', 'aria-hidden': 'true' }),
      el('div', { class: 'sheet-top' }, [
        title,
        el('button', { class: 'linkish', type: 'button', onclick: function () { dlg.close(); } }, ['Cancel'])
      ]),
      el('p', { class: 'sheet-sub', text: [item.name, item.when].filter(Boolean).join(' · ') }),
      body
    ]);
    function fill() {
      body.innerHTML = '';
      body.appendChild(startForm(item, { onDone: function () { dlg.close(); } }));
    }
    var opener = document.activeElement;
    B.sheet = { fill: fill, item: item };
    dlg.addEventListener('close', function () {
      B.sheet = null;
      dlg.remove();
      // Starting one redraws Up next, so the button that opened this is
      // usually gone: land on the card at the top, which is the new pact.
      if (opener && document.body.contains(opener)) { opener.focus(); return; }
      var top = document.querySelector('#plan-body .card.hero');
      if (top) top.focus({ preventScroll: false });
    });
    // A tap on the dimmed page closes it, as a sheet does.
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    fill();
    document.body.appendChild(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    if (!B.data && B.user) load(false);
  }

  /**
   * From People, with no place in hand: Up next, with the sheet open for the
   * first saved place that is not finished and has no buddy yet. With nothing
   * saved, Up next itself is what to do first.
   */
  function start() {
    var P = plan();
    if (!P) return;
    P.showTab('plan');
    var item = P.items().filter(function (it) {
      var b = pactFor(it.id);
      return (it.done || []).indexOf(false) !== -1 && !(b && LIVE[b.status]);
    })[0];
    if (item) sheet(item);
  }

  window.FYC_BUDDIES = {
    enable: enable,
    start: start,
    on: function () { return !!B.on; },
    sheet: sheet,
    refresh: function () { return load(false); },
    head: head,
    hero: hero,
    checks: checksSummary,
    welcome: welcomeCard,
    slot: slot,
    needsMe: needsMe
  };
})();
