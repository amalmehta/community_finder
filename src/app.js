/* community_finder — UI.
 * Vanilla DOM, no build step, no network. State lives in localStorage.
 */
(function () {
  'use strict';
  var FYC = window.FYC;

  // ---------- tiny DOM helpers ----------
  // One copy, in dom.js. This file used to carry its own, which is how its
  // el() ended up with an innerHTML branch the other two never had.
  var D = window.FYC_DOM;
  var el = D.el, svg = D.svg;

  /** Note an action against a listing, if tracking is on. */
  /* The drawn half. Guarded: every caller treats a missing drawing as null,
     and el() drops null children, so the app still runs if art.js does not. */
  function art() { return window.FYC_ART || null; }
  function buddies() { return window.FYC_BUDDIES || null; }

  /** A listing's first interest is the one it is mostly about. */
  function orgPic(org, cls) {
    var A = art();
    if (!A) return null;
    var id = (org.interests || [])[0];
    return id ? A.pictogram(id, cls) : null;
  }

  /**
   * The interest group a listing belongs to, by its first interest. The badge
   * wears that group's colour, the same colour the group's chip wears in the
   * questions, so the colour says something true about the listing.
   */
  function groupForOrg(org) {
    var id = (org.interests || [])[0];
    return id && FYC.INTERESTS[id] ? FYC.INTERESTS[id].group : null;
  }

  /** The drawn scene for a place: what people do there, its city behind. */
  function picture(ids, city, cls) {
    return window.FYC_SCENES ? window.FYC_SCENES.picture(ids, city, cls) : null;
  }

  /** A drawing for a screen with nothing on it yet. */
  function sceneFor(name) {
    var A = art();
    return A ? A.scene(name) : null;
  }

  /**
   * Run a DOM change as a view transition where the browser has them, so the
   * old screen eases into the new one rather than being swapped. Nothing
   * moves under Reduce Motion, or where the API is missing.
   */
  function vt(fn) {
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || reduce || document.hidden) return fn();
    try { return document.startViewTransition(fn); } catch (e) { fn(); }
  }

  function track(type, org) {
    if (FYC.prefs) FYC.prefs.record(type, org);
  }

  var $ = D.$, $$ = D.$$;

  // ---------- storage ----------
  var KEY = {
    plan: 'fyc.plan.v1', profile: 'fyc.profile.v1', feedback: 'fyc.feedback.v1',
    intake: 'fyc.intake.v1', tab: 'fyc.tab.v1', firstweek: 'fyc.firstweek.v1',
    tweaks: 'fyc.tweaks.v1', mapview: 'fyc.mapview.v1',
    // The twenty personality answers, or that they were skipped. Kept apart
    // from the intake so Start over does not throw them away with it.
    personality: 'fyc.personality.v1'
  };
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  var storageWarned = false;
  function save(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      // Private mode, or a full quota. Silently dropping every save meant the
      // plan looked saved and was gone on the next load, with nothing said.
      if (storageWarned) return;
      storageWarned = true;
      var bar = el('p', { class: 'storage-warn', role: 'status',
        text: 'This browser will not let the app store anything, so nothing here will survive a reload.' });
      var m = $('#main');
      if (m) m.insertBefore(bar, m.firstChild);
    }
  }

  // Which listing the detail pane is showing, held by id rather than by
  // position: the list is re-ranked whenever the answers change, and an index
  // kept across that lands on whatever happens to be sitting in that slot.
  var browsePick = null;
  var plan = load(KEY.plan, []);

  // ---------- the adaptive intake ----------
  var I = FYC.intake;
  var session = null;

  function newSession() {
    session = I.blankState();
    save(KEY.intake, session);
    return session;
  }

  function resumeSession() {
    var saved = load(KEY.intake, null);
    session = (saved && Array.isArray(saved.asked)) ? saved : I.blankState();
    return session;
  }

  // Where the progress bar was left, so the next one can move rather than
  // appear already full. A fresh element set straight to its final width has
  // nothing to transition from.
  var lastPct = 0;

  // The drawing a group's chip borrows: the interest that most says what the
  // group is. Groups have no pictogram of their own.
  var INTEREST_FOR_GROUP = {
    move: 'running', make: 'art', think: 'books',
    grow: 'gardening', give: 'volunteering', belong: 'social'
  };
  /** The group an option id belongs to: itself if it is a group, its group if
      it is an interest, null for anything else. */
  function groupOf(id) {
    if (INTEREST_FOR_GROUP[id]) return id;
    var i = FYC.INTERESTS && FYC.INTERESTS[id];
    return i ? i.group : null;
  }

  /** The three-question start, rather than "Tune my suggestions". */
  function quick() { return !session.tuning; }

  function questionCard(q) {
    var prog = I.progress(session);
    // The start counts its three; tuning counts the adaptive run as before.
    if (quick()) prog = { asked: I.QUICK.indexOf(q.id), total: I.QUICK.length };
    var box = el('article', { class: 'card question q-' + q.id });

    var bar = el('i');
    var pct = Math.round((prog.asked / prog.total) * 100);
    bar.style.width = lastPct + '%';
    bar.setAttribute('data-to', pct + '%');   // moved to once it is on the page
    lastPct = pct;
    // Once, at the top of the long form. On question two it would be furniture.
    if (!quick() && prog.asked === 0 && art()) {
      // "Twenty" was a promise the bar beside it broke on the next screen:
      // the form adapts, a run is sixteen to twenty, and the bar counts the
      // run you are on. Twenty is the most it will ever ask, so say that.
      box.appendChild(el('div', { class: 'intake-guide' }, [
        art().guide('wave'),
        el('p', { text: quick() ? 'Five quick questions, then a first step.'
          : 'Up to twenty short questions. Skip any after this one.' })
      ]));
    }
    // Start over throws twenty answers away in one tap, so for a moment it
    // can be taken back. The line goes as soon as anything is answered.
    if (undoSession && prog.asked === 0) {
      box.appendChild(el('p', { class: 'undo-line', role: 'status' }, [
        'Your answers are cleared. ',
        el('button', { class: 'linkish', type: 'button', onclick: undoStartOver }, ['Undo'])
      ]));
    }
    box.appendChild(el('div', { class: 'q-head' }, [
      I.canGoBack(session) ? el('button', {
        class: 'q-back', type: 'button', 'aria-label': 'Back', title: 'Back', onclick: goBack
      }, ['\u2190']) : null,
      quick() ? el('ol', { class: 'q-steps', 'aria-label': 'Step ' + (prog.asked + 1) + ' of ' + prog.total },
        I.QUICK.map(function (id, n) {
          // Four short bars and no words: how much is left, at a glance.
          return el('li', {
            class: n < prog.asked ? 'done' : n === prog.asked ? 'now' : '',
            'aria-current': n === prog.asked ? 'step' : null
          });
        }))
      : el('div', { class: 'progress', role: 'progressbar',
        'aria-valuenow': String(prog.asked), 'aria-valuemin': '0', 'aria-valuemax': String(prog.total),
        'aria-label': 'Question ' + (prog.asked + 1) + ' of ' + prog.total }, [bar])
    ]));

    // A hint says how to answer \u2014 "up to three", "anywhere works". Four of
    // them used to say why the question was worth asking instead, which is an
    // argument with the person in the middle of them doing what it wants.
    // Those are gone from the question set; this still draws the rest.
    box.appendChild(el('h2', { class: 'q-prompt', text: q.prompt }));
    if (q.hint) box.appendChild(el('p', { class: 'hint', text: q.hint }));

    var answer = null;
    var previous = session.answers[q.id];      // set when they came back to it
    var sofar = I.toProfile(session);
    var enough = !!(sofar.location && sofar.interests.length);

    if (q.kind === 'text') {
      // City is the only text question, and on a phone it was a bare text
      // field: no Go key, no capital, and autocorrect quietly turning a
      // place name into a word it preferred.
      var isCity = q.id === 'city';
      var input = el('input', {
        type: 'text', placeholder: q.placeholder || '', 'aria-label': q.prompt,
        autocomplete: isCity ? 'address-level2' : 'off',
        autocapitalize: isCity ? 'words' : null,
        autocorrect: isCity ? 'off' : null,
        spellcheck: isCity ? 'false' : null,
        enterkeyhint: 'go',
        list: isCity ? 'city-list' : null
      });
      // The thirteen hand-picked cities, offered as you type. Nothing on the
      // screen said which places get a curated list and which get national
      // directories, so typing "SF" or "Twin Cities" was a guess about
      // whether the app would know what you meant. Any other place still
      // works; these are suggestions, not a menu.
      if (isCity) {
        box.appendChild(el('datalist', { id: 'city-list' }, FYC.cities.map(function (c) {
          return el('option', { value: c.name });
        })));
      }
      if (typeof previous === 'string') input.value = previous;
      else if (q.id === 'city' && session.city) input.value = session.city;
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(q, input.value); }
      });
      // The list appears the moment the city is one with a hand-picked list.
      if (isCity) input.addEventListener('input', function () {
        paintPeek(profileWith(q, input.value.trim() || null));
        paintScene(input.value.trim());
      });
      box.appendChild(input);
      answer = function () { return input.value; };
      setTimeout(function () { input.focus(); }, 30);

    } else if (q.kind === 'one') {
      var choices = el('div', { class: 'choices' });
      I.choices(q, session).forEach(function (o, idx) {
        choices.appendChild(el('button', {
          type: 'button', class: 'choice',
          'aria-pressed': previous === o.id ? 'true' : 'false',
          onclick: function () { submit(q, o.id); }
        }, [
          el('span', { class: 'key', 'aria-hidden': 'true', text: String(idx + 1) }),
          el('b', { text: o.label }),
          o.hint ? el('span', { text: o.hint }) : null
        ]));
      });
      box.appendChild(choices);

    } else {
      var picked = Array.isArray(previous) ? previous.slice() : [];
      var pills = el('div', { class: 'pills' });
      // "Up to three" used to be enforced by ignoring the fourth tap, which
      // looks exactly like a tap that did not register. At the limit the
      // rest dim and a line says what to do; they stay focusable, so the
      // line is reachable and a press on one is still answered.
      var limitLine = q.max ? el('p', { class: 'limit-line', role: 'status' }) : null;
      function paintLimit() {
        if (!q.max) return;
        var full = picked.length >= q.max;
        pills.classList.toggle('full', full);
        Array.prototype.forEach.call(pills.children, function (b) {
          if (full && b.getAttribute('aria-pressed') !== 'true') b.setAttribute('aria-disabled', 'true');
          else b.removeAttribute('aria-disabled');
        });
        limitLine.textContent = full
          ? 'That is ' + (q.max === 3 ? 'three' : q.max) + '. Unpick one to choose a different one.'
          : '';
      }
      I.choices(q, session).forEach(function (o, idx) {
        // A chip for an interest group, or for an interest in one, wears that
        // group's colour and a drawing; anything else (when, why) stays plain.
        var grp = groupOf(o.id);
        var pic = grp && art() ? art().pictogram(INTEREST_FOR_GROUP[o.id] || o.id) : null;
        // The six groups are pictures, not icons: see it, then pick it.
        if (q.id === 'pull') {
          var shot = picture([o.id], session.city);
          if (shot) pic = el('span', { class: 'shot', 'aria-hidden': 'true' }, [shot]);
        }
        var btn = el('button', {
          type: 'button', class: 'pill',
          'aria-pressed': picked.indexOf(o.id) !== -1 ? 'true' : 'false',
          'data-idx': String(idx + 1),
          'data-group': grp,
          onclick: function () {
            var at = picked.indexOf(o.id);
            if (at !== -1) picked.splice(at, 1);
            else if (picked.length < (q.max || 99)) picked.push(o.id);
            btn.setAttribute('aria-pressed', picked.indexOf(o.id) !== -1 ? 'true' : 'false');
            paintLimit();
            paintPeek(profileWith(q, picked.slice()));
          }
        }, [el('span', { class: 'key', 'aria-hidden': 'true', text: String(idx + 1) }), pic, el('span', { text: o.label })]);
        pills.appendChild(btn);
      });
      box.appendChild(pills);
      if (limitLine) box.appendChild(limitLine);
      paintLimit();
      answer = function () { return picked; };
    }

    // A single-choice question needs no Continue — picking is answering.
    //
    // Skip sits in this row rather than under it. It and Continue are the two
    // answers to the same question, and stacking them made one the subject
    // and the other a footnote. It is a button now, too: it was bare 14px
    // text with no padding, which is no affordance and a tap target well
    // under the 44px a thumb needs.
    box.appendChild(el('div', { class: 'actions' }, [
      q.kind !== 'one' ? el('button', {
        class: 'btn', type: 'button', 'data-continue': true,
        onclick: function () { submit(q, answer()); }
      }, ['Continue']) : null,
      // Except on the city. Everything else depends on it, and pressing Skip
      // there only ever produced "A city is needed" — a button whose one
      // job is to be refused. The docs had said it was absent since spring.
      q.id === 'city' || (quick() && q.id === 'pull') ? null : el('button', {
        class: 'btn ghost q-skip', type: 'button',
        onclick: function () { submit(q, q.kind === 'many' ? [] : null); }
      }, ['Skip'])
    ]));
    // Leaving early is not one of the two answers, so it stays a quiet link
    // on its own line. Only offered once it would actually produce something:
    // it used to be on every question, including the first, where it led to a
    // card that said "Not enough to go on." — a button that promises results
    // and delivers a wall is worse than no button.
    // In the three-question start the next tap ends it anyway.
    if (enough && !quick()) {
      box.appendChild(el('div', { class: 'q-outs' }, [
        el('button', {
          class: 'linkish', type: 'button', onclick: function () { finish(true); }
        }, ['See results now'])
      ]));
    }
    box.appendChild(el('p', { class: 'err', role: 'alert', id: 'q-error', hidden: true }));
    return box;
  }

  function goBack() {
    session = I.back(session);
    session.early = false;
    save(KEY.intake, session);
    $('#results').hidden = true;
    paintIntake();
  }

  /**
   * Throw the answers away and begin the form again — undoably. "Start over"
   * sits beside the city on a finished results list, one tap from twenty
   * answers gone with no question asked. The old session is held in memory
   * (not storage: a reload is a fresh start) until anything is answered.
   */
  var undoSession = null;
  function startOver() {
    undoSession = JSON.parse(JSON.stringify(session));
    newSession();
    tweaks = {}; save(KEY.tweaks, tweaks); knobsEl = null; wishDraft = null;
    $('#results').hidden = true;
    paintIntake();
  }

  function undoStartOver() {
    if (!undoSession) return;
    session = undoSession;
    undoSession = null;
    save(KEY.intake, session);
    // Back to where Start over was pressed: a results list, early or not.
    if (session.early && session.city) finish(false);
    else paintIntake();
  }

  /**
   * Put one question back on the table and show it.
   *
   * Every question after the city may be skipped, and skipping all of them
   * is a corner with no way out: the form ends, and with no interest to rank
   * the results screen says "a few more answers and this fills in" — asking
   * for something it has just taken away. Fifteen presses of Skip and the
   * screen has no button or link on it at all; another tab and back shows
   * the same thing, and so does a reload, because the finished session is in
   * localStorage. The only escape was clearing the browser.
   *
   * Dropping the id from `asked` is what makes it offerable again, and keeps
   * the count honest: the question is not charged for twice.
   */
  function reask(id) {
    session.asked = session.asked.filter(function (x) { return x !== id; });
    delete session.answers[id];
    session.early = false;
    save(KEY.intake, session);
    $('#results').hidden = true;
    paintIntake();
  }

  /** 1–9 picks an option, Enter advances, Backspace goes back. */
  function intakeKeys(e) {
    if ($('#view-find').hidden || !$('#intake') || !$('#intake').firstChild) return;
    var tag = (e.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea';

    // The personality parts are radio groups, which have arrow keys of their
    // own; digits would be ambiguous across five statements. Backspace goes
    // back a part, Enter goes on. A radio is an input, but not one you type
    // into, so these still apply with one focused.
    if ($('#intake .q-personality')) {
      var radio = tag === 'input' && e.target.type === 'radio';
      if (typing && !radio) return;
      // A focused button answers Enter itself: Skip, Back and Cancel are
      // not Next.
      if (tag === 'button') return;
      if (e.key === 'Backspace') { if (!Q.result) { e.preventDefault(); quizBack(); } }
      else if (e.key === 'Enter') {
        var go = $('#intake').querySelector('[data-continue]');
        if (go) { e.preventDefault(); go.click(); }
      }
      return;
    }

    if (e.key === 'Backspace' && !typing && I.canGoBack(session)) {
      e.preventDefault();
      return goBack();
    }
    if (typing) return;

    if (/^[1-9]$/.test(e.key)) {
      var n = Number(e.key) - 1;
      var opts = $('#intake').querySelectorAll('.choice, .pill');
      if (opts[n]) {
        e.preventDefault();
        opts[n].click();
      }
      return;
    }
    if (e.key === 'Enter') {
      // The button is marked, not matched on its text. It used to be found by
      // reading every button's label and comparing it to 'Next', which is not
      // what it has said for a long time — so Enter did nothing on every
      // multi-select question in the form.
      var next = $('#intake').querySelector('[data-continue]');
      if (next) { e.preventDefault(); next.click(); }
    }
  }

  /**
   * Record an answer to the question that is on screen.
   *
   * `q` is passed in rather than looked up again. This used to call
   * nextQuestion() to decide what it was answering, which is the same
   * question in every ordinary case and the wrong one in the only case where
   * it differs: a card that finish() puts back on screen is not the next
   * question, and once the form is full nextQuestion() is null, so the answer
   * went to finish() instead of into the session. Nothing a person can do to
   * the form reaches that today — the city question refuses to be skipped,
   * which is what keeps the recovery path from ever running — but a recovery
   * path that cannot record an answer is not a recovery path, and the
   * question on screen is the one being answered either way.
   */
  function submit(q, value) {
    if (!q) return finish(false);

    if (q.id === 'city' && !String(value || '').trim()) {
      var e = $('#q-error');
      if (e) { e.textContent = 'A city is needed — everything else depends on it.'; e.hidden = false; }
      return;
    }
    if (value !== null) I.answer(session, q, value);
    else session.asked.push(q.id);           // skipped: counts, contributes nothing
    undoSession = null;                      // a new answer is a new start

    save(KEY.intake, session);
    paintIntake();
  }

  /**
   * Take the host from the height it had to the height it needs, then hand the
   * height back to the layout. Without this the card's frame snaps to the new
   * size on the same frame the new question fades in, and twenty questions
   * read as twenty cards rather than one form being filled in.
   */
  var settleTimer = null;
  function settleHeight(host, from) {
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
    host.style.height = '';
    host.classList.remove('settling');
    var to = host.scrollHeight;
    if (!from || from === to) return;
    host.classList.add('settling');
    host.style.height = from + 'px';
    void host.offsetHeight;                   // read, so there is a start value
    host.style.height = to + 'px';
    var done = function (e) {
      if (e && e.propertyName !== 'height') return;
      host.style.height = '';
      host.classList.remove('settling');
      host.removeEventListener('transitionend', done);
    };
    host.addEventListener('transitionend', done);
    // A transition that never fires — reduced motion, a hidden tab — must not
    // leave the card pinned to a stale height.
    settleTimer = setTimeout(done, 400);
  }

  // ---------- the list so far (2026-12-19) ----------
  // Beside the questions, what they add up to: the city, how many places,
  // the first few, re-ranked with every tap. The form used to be four
  // screens of input with nothing to show for it until the end, so no
  // answer visibly did anything. Here each one moves the list.

  /** The profile as it would be with `value` given for `q`, unsaved. */
  function profileWith(q, value) {
    var s = JSON.parse(JSON.stringify(session));
    if (q && value != null && !(Array.isArray(value) && !value.length)) I.answer(s, q, value);
    return I.toProfile(s);
  }

  function peekHost() {
    var h = $('#peek');
    if (h) return h;
    h = el('aside', { id: 'peek', class: 'peek', 'aria-label': 'Your list so far', hidden: true });
    var intake = $('#intake');
    intake.parentNode.insertBefore(h, intake.nextSibling);
    return h;
  }

  var peekIds = [];
  var peekTotal = null;
  /** The count steps from what it was to what it is, over a quarter second. */
  function countTo(node, from, to) {
    if (!node || from == null || from === to || !window.requestAnimationFrame) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var t0 = null;
    var word = to === 1 ? ' place' : ' places';
    function step(t) {
      if (t0 == null) t0 = t;
      var k = Math.min(1, (t - t0) / 260);
      node.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))) + word;
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function paintPeek(p) {
    var host = peekHost();
    var wrap = host.parentNode;
    var pv = FYC.live && FYC.live.preview(p, 5);
    var on = !!(pv && pv.curated && pv.orgs.length) && !$('#intake').hidden && !!$('#intake').firstChild;
    host.hidden = !on;
    wrap.classList.toggle('with-peek', on);
    if (!on) { peekIds = []; return; }

    var ids = pv.orgs.map(function (o) { return o.id; });
    var mv = FYC.live.moves(peekIds, ids);
    var first = FYC.live.rects(host.querySelectorAll('[data-id]'), function (n) { return n.getAttribute('data-id'); });
    var before = peekIds;
    peekIds = ids;

    host.innerHTML = '';
    host.appendChild(el('p', { class: 'peek-head' }, [
      el('b', { text: pv.city }),
      el('span', { class: 'peek-n', text: pv.total + (pv.total === 1 ? ' place' : ' places') })
    ]));
    countTo(host.querySelector('.peek-n'), peekTotal, pv.total);
    peekTotal = pv.total;
    host.appendChild(el('p', { class: 'peek-sub', text: pv.open
      ? 'Everything here, before you pick. Each answer re-ranks it.'
      : (before.length && FYC.live.movesText(mv)) ? 'That answer: ' + FYC.live.movesText(mv) + '.' : 'Top of your list so far' }));
    var list = el('ol', { class: 'peek-list' });
    pv.orgs.forEach(function (o) {
      var when = nextLine(o);
      list.appendChild(el('li', { 'data-id': o.id, class: mv.came.indexOf(o.id) !== -1 && before.length ? 'came' : '' }, [
        orgPic(o, 'row-pic'),
        el('span', { class: 'row-text' }, [
          el('span', { class: 'row-name', text: o.name }),
          el('span', { class: 'row-sub', text: when || o.neighborhood || '' })
        ])
      ]));
    });
    host.appendChild(list);
    FYC.live.flip(list.children, function (n) { return n.getAttribute('data-id'); }, first);
  }

  /**
   * The scene behind the questions, with your city in the distance: it
   * changes as you type the name. The twenty statements are a page to read,
   * so they get plain paper instead.
   */
  var sceneKey = null;
  function paintScene(city) {
    var host = $('#start-scene');
    if (!host || !window.FYC_SCENES) return;
    var on = !$('#intake').hidden && !!$('#intake .question:not(.q-personality)');
    host.hidden = !on;
    if (!on) return;
    var key = window.FYC_SCENES.backFor(city);
    if (key === sceneKey) return;
    var next = picture(['running'], city);
    if (host.firstChild) next.classList.add('arriving');
    // The old one stays under the new until that has faded in.
    while (host.childNodes.length > 1) host.removeChild(host.firstChild);
    host.appendChild(next);
    sceneKey = key;
  }

  function paintIntake() {
    drawIntake();
    paintScene(session.city);
  }

  function drawIntake() {
    var host = $('#intake');
    var from = host.firstChild ? host.offsetHeight : 0;
    host.innerHTML = '';
    // The personality questions: after the four, once, or when asked for
    // from You (whatever state the rest of the form is in).
    if (Q.fromYou || (quick() && !I.quickNext(session) && quizDue())) {
      host.appendChild(Q.result ? quizResult() : quizCard());
      settleHeight(host, from);
      paintPeek(Q.fromYou ? null : I.toProfile(session));
      focusQuiz(host);
      return;
    }
    if (quick()) {
      var first = I.quickNext(session);
      if (!first) return finishQuick();
      host.appendChild(questionCard(first));
    } else {
      if (I.done(session)) return finish(false);
      var q = I.nextQuestion(session);
      if (!q) return finish(false);
      host.appendChild(questionCard(q));
    }
    var asked = quick() ? I.quickNext(session) : I.nextQuestion(session);

    // Start the bar moving. A forced reflow rather than requestAnimationFrame:
    // rAF is throttled in a background tab, which would leave someone who
    // switched away mid-form looking at the previous question's progress.
    var bar = host.querySelector('.progress i');
    if (bar) {
      void bar.offsetWidth;
      bar.style.width = bar.getAttribute('data-to');
    }

    settleHeight(host, from);
    paintPeek(I.toProfile(session));

    // Move focus to the new question, so keyboard and screen-reader users are
    // not left behind at the button they just pressed.
    var heading = host.querySelector('.q-prompt');
    if (heading && asked && asked.kind !== 'text') {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  /**
   * The three are answered. The list is built as before (it is Explore), but
   * what you are shown is Up next: one place to start, and who to go with.
   */
  function finishQuick() {
    session.early = true;
    save(KEY.intake, session);
    finish(true);
    if (I.toProfile(session).interests.length) showTab('plan');
  }

  // ---------- the personality questions (2026-12-20) ----------
  // Asked once, after the four questions and before the first step, and
  // skippable: twenty short statements in four parts of five, then one page
  // on what they add up to. The scoring is src/personality.js, shared with
  // the server. The answers stay in this browser; circles and the buddy
  // checks each offer to send them, and only then do they leave it.
  var P = FYC.personality;
  // Where the form is: the part on screen, the answers so far, whether the
  // result page is up, and whether it was opened from You (where Done goes
  // back to You rather than on to the first step).
  var Q = { part: 0, answers: [], result: false, fromYou: false };
  var PER = 5;

  /** What is kept: { answers, takenAt } once answered, { skipped } if not. */
  function myPersonality() { return load(KEY.personality, null); }
  function myAnswers() {
    var m = myPersonality();
    return m && P && P.valid(m.answers) ? m.answers : null;
  }
  /** Due in the start until answered or skipped; always due from You. */
  function quizDue() { return !!P && (Q.fromYou || Q.result || !myPersonality()); }

  function focusQuiz(host) {
    var h = host.querySelector('.q-prompt');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  function quizBack() {
    if (Q.part > 0) { Q.part--; paintIntake(); return; }
    if (Q.fromYou) { quizDone(); return; }
    goBack();
  }

  function quizDone() {
    var fromYou = Q.fromYou;
    Q = { part: 0, answers: [], result: false, fromYou: false };
    if (fromYou) {
      // Leaving them unanswered from You is a no, as Skip is in the start,
      // so the start does not ask again.
      if (!myPersonality()) save(KEY.personality, { skipped: true, at: Date.now() });
      restoreFind();
      showTab('you');
    } else {
      finishQuick();
    }
  }

  /** Put Explore back the way it was before a visit from You: the next
   *  question of an unfinished start, or the list of a finished one. */
  function restoreFind() {
    if (session && session.early && session.city) finish(false);
    else paintIntake();
  }

  /** Leaving the questions by the tab bar ends a visit from You, and Explore
   *  is redrawn, so going back there shows the form or the list, not a quiz
   *  that is no longer open. */
  function leaveQuiz(which) {
    if (which === 'find' || !Q.fromYou) return;
    Q = { part: 0, answers: [], result: false, fromYou: false };
    restoreFind();
  }

  function quizCard() {
    var parts = Math.ceil(P.ITEMS.length / PER);
    Q.part = Math.min(Q.part, parts - 1);
    var from = Q.part * PER, to = Math.min(P.ITEMS.length, from + PER);
    var box = el('article', { class: 'card question q-personality' });
    box.appendChild(el('div', { class: 'q-head' }, [
      el('button', { class: 'q-back', type: 'button', 'aria-label': 'Back', title: 'Back', onclick: quizBack }, ['\u2190']),
      el('div', { class: 'q-dots', role: 'img', 'aria-label': 'Part ' + (Q.part + 1) + ' of ' + parts },
        Array.apply(null, Array(parts)).map(function (_, n) {
          return el('i', { class: n < Q.part ? 'done' : n === Q.part ? 'now' : '' });
        }))
    ]));
    box.appendChild(el('h2', { class: 'q-prompt', text: Q.part === 0 ? 'How would you describe yourself?' : 'Part ' + (Q.part + 1) + ' of ' + parts }));
    if (Q.part === 0) {
      box.appendChild(el('p', { class: 'hint', text: 'Twenty short statements, five at a time: how well does each describe you as you ' +
        'generally are now? They suggest circles where you would fit in. They stay on this device unless you choose to send them.' }));
    }
    var list = el('ul', { class: 'vet-items' });
    for (var i = from; i < to; i++) (function (i) {
      var name = 'pq-' + i;
      list.appendChild(el('li', {}, [
        el('fieldset', { class: 'vet-item' }, [
          el('legend', { text: (i + 1) + '. I ' + P.ITEMS[i][1].charAt(0).toLowerCase() + P.ITEMS[i][1].slice(1) }),
          el('div', { class: 'vet-scale' }, P.SCALE.map(function (lab, j) {
            var id = name + '-' + (j + 1);
            var r = el('input', { type: 'radio', name: name, id: id, value: String(j + 1) });
            r.checked = Q.answers[i] === j + 1;
            r.addEventListener('change', function () { Q.answers[i] = j + 1; err.hidden = true; });
            return el('label', { for: id, class: 'vet-pt' }, [r, el('span', { text: lab })]);
          }))
        ])
      ]));
    })(i);
    box.appendChild(list);
    var err = el('p', { class: 'err', role: 'alert', hidden: true });
    var last = Q.part === parts - 1;
    box.appendChild(el('div', { class: 'actions' }, [
      el('button', { class: 'btn', type: 'button', 'data-continue': true, onclick: function () {
        var missing = [];
        for (var k = from; k < to; k++) if (!Q.answers[k]) missing.push(k + 1);
        if (missing.length) {
          err.textContent = 'Still to answer: ' + missing.join(', ') + '.';
          err.hidden = false;
          return;
        }
        if (!last) { Q.part++; paintIntake(); return; }
        save(KEY.personality, { answers: Q.answers.slice(0, P.ITEMS.length), takenAt: Date.now() });
        Q.result = true;
        paintIntake();
      } }, [last ? 'See what this says' : 'Next']),
      // Skipping is a real answer: it is remembered, and the start goes on.
      // From You there is nothing to skip to, so it is Cancel.
      el('button', { class: 'btn ghost q-skip', type: 'button', onclick: function () {
        if (!Q.fromYou && !myPersonality()) save(KEY.personality, { skipped: true, at: Date.now() });
        quizDone();
      } }, [Q.fromYou ? 'Cancel' : 'Skip these'])
    ]));
    box.appendChild(err);
    return box;
  }

  var SURE = { clear: 'a clear read', leaning: 'a lean', middle: 'near the middle' };

  /** What twenty answers add up to: one row a trait, then the four letters. */
  function personalityRows(answers, withDrove) {
    var rows = el('ul', { class: 'trait-rows' });
    P.read(answers).forEach(function (t) {
      // A dot on a 1-5 line, the way the score is shown (steadiness, not
      // neuroticism). No numbers: a 3.75 claims more than four items can.
      var pos = Math.round(((t.shown - 1) / 4) * 100);
      rows.appendChild(el('li', { class: 'trait trait-' + t.trait }, [
        el('div', { class: 'trait-head' }, [
          el('b', { text: t.name }),
          el('span', { class: 'trait-sure', text: SURE[t.sure.level] + (t.sure.mixed ? ', your answers pulled both ways' : '') })
        ]),
        el('div', { class: 'trait-line', role: 'img', 'aria-label': t.name + ': ' + t.leans }, [
          el('i', { style: 'left:' + pos + '%' })
        ]),
        el('p', { class: 'trait-leans', text: t.leans.charAt(0).toUpperCase() + t.leans.slice(1) }),
        withDrove ? el('p', { class: 'hint', text: 'Most of all: \u201cI ' + t.drove.item.charAt(0).toLowerCase() +
          t.drove.item.slice(1).replace(/\.$/, '') + '\u201d, ' + t.drove.answer.toLowerCase() + '.' }) : null
      ]));
    });
    return rows;
  }

  function lettersLine(answers) {
    var l = P.letters(P.score(answers));
    return el('p', { class: 'trait-letters' }, [
      'As four letters, roughly ', el('b', { text: l.code }), '. ',
      l.near.length ? (l.near.join(' and ') + (l.near.length > 1 ? ' are' : ' is') + ' close enough to the middle to go either way. ') : '',
      'Worked out from four of the five traits above, the way the Myers\u2013Briggs letters line up with them ' +
      '(McCrae & Costa, 1989). It is not the Myers\u2013Briggs test, and nothing is matched on it.'
    ]);
  }

  function quizResult() {
    var answers = myAnswers();
    if (!answers) { Q.result = false; return quizCard(); }
    var box = el('article', { class: 'card question q-personality q-result' });
    box.appendChild(el('h2', { class: 'q-prompt', text: 'What your answers add up to' }));
    box.appendChild(el('p', { class: 'hint', text: 'Five traits, four statements each, from the Mini-IPIP ' +
      '(Donnellan et al., 2006). Four statements is a short read, so each says how sure it is.' }));
    box.appendChild(personalityRows(answers, true));
    box.appendChild(lettersLine(answers));
    box.appendChild(el('p', { class: 'hint', text: 'Circles are suggested so that members are close on warmth, ' +
      'organisation and curiosity, and a mix of talkers and listeners and of temperaments: what work teams did best with ' +
      '(Neuman, Wagner & Christiansen, 1999). Shared interests always come first.' }));
    box.appendChild(el('div', { class: 'actions' }, [
      el('button', { class: 'btn', type: 'button', 'data-continue': true, onclick: quizDone },
        [Q.fromYou ? 'Done' : 'Show me where to start'])
    ]));
    return box;
  }

  /** From You: the twenty again, from the first part. */
  function retakeQuiz() {
    Q = { part: 0, answers: (myAnswers() || []).slice(), result: false, fromYou: true };
    $('#results').hidden = true;
    showTab('find', paintIntake);
  }

  /** The personality card on You: what it says, and the way to change it. */
  function personalityCard() {
    if (!P) return null;
    var answers = myAnswers();
    var kids = [el('h3', { text: 'Personality' })];
    if (answers) {
      var m = myPersonality();
      kids.push(el('p', { class: 'hint', text: 'Answered ' + new Date(m.takenAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) +
        '. Kept on this device. Sent to the server only if you chose to, for circles or a buddy match.' }));
      var fold = el('details', { class: 'fold' }, [el('summary', { text: 'What it says' })]);
      fold.appendChild(personalityRows(answers, false));
      fold.appendChild(lettersLine(answers));
      kids.push(fold);
    } else {
      kids.push(el('p', { class: 'hint', text: 'Twenty short statements about how you usually are. They suggest circles ' +
        'where you would fit in. Kept on this device unless you send them.' }));
    }
    kids.push(el('div', { class: 'actions' }, [
      el('button', { class: 'btn ghost sm', type: 'button', onclick: retakeQuiz }, [answers ? 'Answer again' : 'Answer them']),
      answers ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        save(KEY.personality, { skipped: true, at: Date.now() });
        renderYou();
      } }, ['Clear from this device']) : null
    ]));
    return el('article', { class: 'card you-personality' }, kids);
  }

  // For circles.js and vetting.js, which offer to send the answers.
  window.FYC_PERSONALITY = {
    answers: myAnswers, retake: retakeQuiz,
    takenAt: function () { return myAnswers() ? myPersonality().takenAt : null; },
    // Answered in the buddy checks: kept here too, dated just before the
    // server's copy so it does not read as newer than what was sent.
    keep: function (answers) {
      if (P && P.valid(answers)) save(KEY.personality, { answers: answers.slice(), takenAt: Date.now() - 60000 });
    }
  };

  /** "Tune my suggestions", from You: the rest of the questions, adaptive as
   *  they always were, picking up from the answers already given. */
  function tune() {
    resumeSession();
    session.tuning = true;
    session.early = false;
    save(KEY.intake, session);
    $('#results').hidden = true;
    showTab('find', paintIntake);
  }

  /** Build the profile and show results. `early` = they pressed the escape. */
  function finish(early) {
    var p = I.toProfile(session);
    // Nothing to search. Ask again, properly, so the answer is recorded.
    if (!p.location) return reask('city');
    // Leaving the form early is a decision, and it did not survive a reload:
    // the session is saved, but nothing recorded that results had been asked
    // for, so boot saw an unfinished form and put the next question back on
    // screen. You lost the list you were reading and had to find the escape
    // again. Going back, re-asking or starting over all clear it, because
    // each of them is a request to be in the form.
    if (early && !session.early) {
      session.early = true;
      save(KEY.intake, session);
    }
    save(KEY.profile, p);
    if (FYC.prefs && FYC.prefs.isEnabled()) p.learned = FYC.prefs.profile();

    // Nothing is printed here any more. A wall of chips restating the answers,
    // above a count of them, was two lines of the app describing its own input
    // before it showed a single result. The city heads the list column and the
    // way back in sits beside it.
    var host = $('#intake');
    host.style.height = '';
    host.classList.remove('settling');
    host.innerHTML = '';
    paintPeek(null);
    paintScene(null);

    if (!p.interests.length) {
      $('#results').innerHTML = '';
      $('#results').appendChild(el('div', { class: 'card empty' }, [
        sceneFor('search'),
        el('h2', { text: 'Nothing to go on yet.' }),
        // This said "a few more answers and this fills in", which was a
        // request for something the screen had just taken away: the form was
        // finished and gone. Say what is missing, and open the question.
        el('p', { text: 'Every question about what you are into was skipped, so there is nothing to rank. One answer is enough.' }),
        el('div', { class: 'actions' }, [
          el('button', { class: 'btn', type: 'button', onclick: function () { reask('pull'); } },
            ['Pick what you are into']),
          el('button', { class: 'btn ghost', type: 'button', onclick: startOver }, ['Start over'])
        ])
      ]));
      $('#results').hidden = false;
      return;
    }
    showResults(p);
  }


  // ---------- the knobs on Explore (2026-12-19) ----------
  // The answers are a starting point, not a verdict. These lay over them
  // without changing them: switch an interest off, say how easy a place has
  // to be to walk into alone, when you are free, what it may cost. The list
  // re-ranks in place and says what moved.
  var tweaks = load(KEY.tweaks, {}) || {};
  var knobsEl = null;
  var knobsFor = null;          // the profile the knobs were drawn for
  var knobsOpen = false;

  // ---------- the map (2026-12-19) ----------
  // Off until asked for, and asked once: its tiles are the one thing the app
  // loads from somewhere else (OpenStreetMap, which sees the area you look
  // at). `ok` remembers the yes; `on` is whether the map is showing.
  var mapState = load(KEY.mapview, { on: false, ok: false, view: null }) || { on: false, ok: false, view: null };
  var mapCtl = null;
  function placeOf(org) { return (FYC.PLACES && FYC.PLACES[org.id]) || null; }
  // No tile source, no map: the switch never appears.
  var MAP_READY = !!(FYC.TILES && FYC.TILES.host && FYC.map);

  var COMFORT_TEXT = { 1: 'Gentle starts only', 2: 'Fine with a reason to be there', 3: 'Anything, I will walk in' };
  var WHEN_TEXT = [['weekday-day', 'Weekdays'], ['weekday-eve', 'Weeknights'], ['weekend', 'Weekends']];
  var BUDGET_TEXT = [[0, 'Free'], [1, 'Cheap'], [2, 'Any']];

  /** The answers the knobs were set against; new answers start them afresh. */
  function answersSig(p) {
    return JSON.stringify([p.interests, p.comfort, p.budget, p.when]);
  }

  function setTweak(k, v) {
    if (v == null) delete tweaks[k]; else tweaks[k] = v;
    tweaks.sig = answersSig(knobsFor);
    save(KEY.tweaks, tweaks);
    showResults(knobsFor, true);
  }

  function buildKnobs(base) {
    // Folded by default, so the list keeps the column; it stays open once
    // opened, through every re-rank.
    var off = (tweaks.off || []).filter(function (id) { return base.interests.indexOf(id) !== -1; });
    var box = el('details', { class: 'knobs' });
    if (knobsOpen) box.open = true;
    box.addEventListener('toggle', function () { knobsOpen = box.open; });
    var n = off.length + (tweaks.comfort ? 1 : 0) + (tweaks.budget != null ? 1 : 0) + (Array.isArray(tweaks.when) ? 1 : 0);
    box.appendChild(el('summary', {}, [el('span', { text: 'Adjust the list' }),
      n ? el('span', { class: 'knobs-n', text: n + ' changed' }) : null]));
    var said = el('p', { class: 'knobs-said', role: 'status' });

    function pillRow(label, items) {
      return el('div', { class: 'knob' }, [el('span', { class: 'knob-label', text: label }),
        el('div', { class: 'knob-pills' }, items)]);
    }
    function pill(key, text, on, onclick) {
      return el('button', { type: 'button', class: 'kpill', 'data-k': key, 'aria-pressed': on ? 'true' : 'false', onclick: onclick }, [text]);
    }

    // Interests: the ones answered, each one a switch.
    if (base.interests.length > 1) {
      box.appendChild(pillRow('Into', base.interests.slice(0, 8).map(function (id) {
        var on = off.indexOf(id) === -1;
        return pill('i-' + id, (FYC.INTERESTS[id] || {}).label || id, on, function () {
          var now = off.slice();
          var at = now.indexOf(id);
          if (at === -1) now.push(id); else now.splice(at, 1);
          // The last one on stays on: nothing to rank is not a list.
          if (now.length >= base.interests.length) return;
          setTweak('off', now.length ? now : null);
        });
      })));
    }

    // Walking in alone: a slider, three stops.
    var cv = tweaks.comfort || base.comfort || 2;
    var cText = el('span', { class: 'knob-value', text: COMFORT_TEXT[cv] });
    var range = el('input', { type: 'range', min: '1', max: '3', step: '1', value: String(cv), 'data-k': 'comfort',
      'aria-label': 'Walking in alone', 'aria-valuetext': COMFORT_TEXT[cv] });
    range.addEventListener('input', function () {
      cText.textContent = COMFORT_TEXT[range.value];
      range.setAttribute('aria-valuetext', COMFORT_TEXT[range.value]);
    });
    range.addEventListener('change', function () { setTweak('comfort', +range.value); });
    box.appendChild(el('div', { class: 'knob' }, [
      el('span', { class: 'knob-label', text: 'Walking in alone' }),
      el('div', { class: 'knob-range' }, [range, cText])
    ]));

    // Free on.
    var when = Array.isArray(tweaks.when) ? tweaks.when : (base.when || []).filter(function (w) { return w !== 'flexible'; });
    box.appendChild(pillRow('Free on', WHEN_TEXT.map(function (w) {
      var on = when.indexOf(w[0]) !== -1;
      return pill('w-' + w[0], w[1], on, function () {
        var now = when.slice(), at = now.indexOf(w[0]);
        if (at === -1) now.push(w[0]); else now.splice(at, 1);
        setTweak('when', now);
      });
    })));

    // Budget.
    var bv = tweaks.budget != null ? tweaks.budget : (base.budget == null ? 2 : base.budget);
    box.appendChild(pillRow('Cost', BUDGET_TEXT.map(function (b) {
      return pill('b-' + b[0], b[1], bv === b[0], function () { setTweak('budget', b[0]); });
    })));

    box.appendChild(el('div', { class: 'knobs-foot' }, [said,
      el('button', { type: 'button', class: 'linkish knobs-reset', 'data-k': 'reset', hidden: !FYC.live.tweaked(tweaks), onclick: function () {
        keepWish(); showResults(knobsFor, true);
      } }, ['Back to my answers'])]));
    return box;
  }

  /** Clear the knobs and keep what they typed: it is not an answer to undo. */
  function keepWish() {
    tweaks = tweaks.wish ? { wish: tweaks.wish } : {};
    save(KEY.tweaks, tweaks);
  }

  // ---------- something specific, in their own words (2026-12-28) ----------
  // What is in the field and not yet asked for, so pressing a knob halfway
  // through typing does not throw it away with the redraw.
  var wishDraft = null;

  /** Rank by what was typed, or by the answers alone when it is empty. */
  function setWish(text) {
    var v = FYC.wish.cap(text).trim();
    wishDraft = null;
    browsePick = null;            // a new question: open its best answer
    setTweak('wish', v || null);
    // The redraw replaced the field; put them back in it, at the end.
    var now = $('#wish');
    if (now) { now.focus({ preventScroll: true }); now.setSelectionRange(now.value.length, now.value.length); }
    var s = $('#results .wish-said');
    announce(s && s.textContent ? s.textContent : 'Back to the list from your answers.');
  }

  /** The field above the list, its word count, and what it did. */
  function wishBox(m) {
    var W = FYC.wish;
    var n = el('span', { class: 'wish-n', id: 'wish-n' });
    var input = el('input', { type: 'text', id: 'wish', maxlength: String(W.MAX_CHARS), autocomplete: 'off',
      enterkeyhint: 'search', 'aria-describedby': 'wish-n', placeholder: 'e.g. a small pottery class for beginners' });
    input.value = wishDraft != null ? wishDraft : (tweaks.wish || '');
    function count() {
      var c = W.count(input.value);
      n.textContent = c + ' of ' + W.MAX_WORDS + ' words';
      n.classList.toggle('full', c >= W.MAX_WORDS);
    }
    function take() {
      var v = W.cap(input.value);
      if (v !== input.value) {
        var at = Math.min(input.selectionStart, v.length);
        input.value = v;
        input.setSelectionRange(at, at);
      }
      wishDraft = v;
      count();
    }
    // Not while an input method is still composing: that would cut the word
    // being chosen out from under it.
    input.addEventListener('input', function (e) { if (!e.isComposing) take(); });
    input.addEventListener('compositionend', take);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); setWish(input.value); }
    });
    count();
    return el('div', { class: 'wish' }, [
      el('div', { class: 'wish-head' }, [
        el('label', { for: 'wish', text: 'Looking for something specific in a group?' }), n
      ]),
      el('div', { class: 'wish-row' }, [
        input,
        el('button', { class: 'btn', type: 'button', onclick: function () { setWish(input.value); } }, ['Find']),
        tweaks.wish ? el('button', { class: 'btn ghost', type: 'button', onclick: function () { setWish(''); } }, ['Clear']) : null
      ]),
      el('p', { class: 'wish-said', text: W.says(tweaks.wish, m) })
    ]);
  }

  var shownIds = [];
  /**
   * Rank and draw the list for profile `p` with the knobs laid over it.
   * `moved` is true when a knob changed: rows slide from where they were.
   */
  function showResults(p, moved) {
    var listWas = $('#results .browse-list');
    var scroll = listWas ? listWas.scrollTop : 0;
    var first = moved ? FYC.live.rects(document.querySelectorAll('#results .row[data-id]'),
      function (n) { return n.getAttribute('data-id'); }) : null;
    var focusKey = moved && document.activeElement && document.activeElement.getAttribute
      ? document.activeElement.getAttribute('data-k') : null;

    // Knobs set against other answers would quietly override the new ones.
    if (!moved && tweaks.sig && tweaks.sig !== answersSig(p)) keepWish();
    var tp = FYC.live.tweak(p, tweaks);
    var m = FYC.match(tp);
    var ids = m.results.slice(0, 8).map(function (r) { return r.org.id; });
    var said = moved ? FYC.live.movesText(FYC.live.moves(shownIds, ids)) : '';
    shownIds = ids;

    // Drawn afresh each time, holding the knobs' state; focus is put back
    // on the one that was pressed.
    if (!moved) knobsFor = p;
    knobsEl = buildKnobs(knobsFor);
    render(m, tp, knobsEl, wishBox(m));

    var listNow = $('#results .browse-list');
    if (listNow) listNow.scrollTop = scroll;
    if (moved) {
      var s = knobsEl.querySelector('.knobs-said');
      var line = said ? said.charAt(0).toUpperCase() + said.slice(1) + '.' : 'Same list.';
      if (s) s.textContent = line;
      announce(line);
      FYC.live.flip(document.querySelectorAll('#results .row[data-id]'), function (n) { return n.getAttribute('data-id'); }, first);
      var back = focusKey && knobsEl.querySelector('[data-k="' + focusKey + '"]');
      // "Back to my answers" hides itself; the fold's own line takes focus.
      if (back && back.hidden) back = knobsEl.querySelector('summary');
      if (back) back.focus({ preventScroll: true });
    }
  }

  // ---------- results ----------
  /** What gets sent: the name, where, the first step, and the link. */
  function shareText(org) {
    var where = [org.neighborhood, org.cityName].filter(Boolean).join(', ');
    return [
      org.name + (where ? ' — ' + where : ''),
      org.firstStep.label + (org.firstStep.when ? ' (' + org.firstStep.when + ')' : ''),
      org.firstStep.url || org.url
    ].join('\n');
  }

  /**
   * Native share sheet where there is one (phones), clipboard everywhere else.
   * Returns a promise for 'shared' | 'copied' | 'failed'.
   */
  function shareOrg(org) {
    var text = shareText(org);
    var url = org.firstStep.url || org.url;
    if (navigator.share) {
      return navigator.share({ title: org.name, text: text, url: url })
        .then(function () { return 'shared'; })
        .catch(function (e) {
          // A cancelled share is not a failure; say nothing.
          return (e && e.name === 'AbortError') ? 'cancelled' : copyText(text);
        });
    }
    return Promise.resolve(copyText(text));
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return 'copied'; })
        .catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok ? 'copied' : 'failed';
  }

  var STRUCTURE_LABEL = {
    'drop-in': 'Drop-in', 'register': 'Sign up first', 'course': 'Runs as a course',
    'shift': 'Book a shift', 'rsvp': 'RSVP first', 'search': 'Directory'
  };
  var COMMIT_LABEL = { 'one-off': 'One-off', 'weekly': 'Weekly-ish', 'seasonal': 'Season-long' };
  var COST_LABEL = ['Free', 'Low cost', 'Costs money'];

  // Three facts are worth knowing before you click: how hard it is to walk
  // into, how often it runs, what it costs. They were three chips in a row
  // above a three-bullet list. One line says the same thing.
  function factLine(r) {
    return [
      r.ease.label,
      COMMIT_LABEL[r.org.commitment] || r.org.commitment,
      COST_LABEL[r.org.cost] || ''
    ].filter(Boolean).join('  \u00b7  ');
  }

  function detailPane(r, p, onBack, onSaveChange) {
    var org = r.org;
    var pane = el('div', { class: 'detail' });

    pane.appendChild(el('div', { class: 'detail-head' }, [
      el('button', {
        class: 'back-btn', type: 'button', 'aria-label': 'Back to the list', onclick: onBack
      }, ['\u2190']),
      el('div', { class: 'detail-pic', 'aria-hidden': 'true' }, [picture(org.interests, cityOf(org))]),
      el('div', { class: 'detail-title' }, [
        el('h2', { text: org.name }),
        el('p', { class: 'where', text: [org.neighborhood, org.cityName].filter(Boolean).join(' \u00b7 ') })
      ])
    ]));

    pane.appendChild(el('p', { class: 'blurb', text: org.blurb }));
    pane.appendChild(el('p', { class: 'facts', text: factLine(r) }));
    // "Over your budget" is a fact about this listing against what you said,
    // and you would want it before you click, not after.
    if ((r.caveats || []).length) {
      pane.appendChild(el('p', { class: 'caveat-line', text: r.caveats.join(' \u00b7 ') }));
    }

    var note = el('span', { class: 'copied', role: 'status', hidden: true });
    // Saving is a toggle. It used to set the button to "Saved ✓" and disable
    // it, so the only way to undo a mis-tap was to find the Saved tab.
    var saveBtn = el('button', {
      class: 'btn ghost', type: 'button',
      'aria-pressed': inPlan(org.id) ? 'true' : 'false',
      onclick: function () {
        var now = togglePlan(org);
        saveBtn.setAttribute('aria-pressed', now ? 'true' : 'false');
        saveBtn.textContent = now ? 'Saved \u2713' : 'Save';
        if (onSaveChange) onSaveChange();
      }
    }, [inPlan(org.id) ? 'Saved \u2713' : 'Save']);

    pane.appendChild(el('div', { class: 'step-box' }, [
      el('div', { class: 'step-head' }, [
        el('div', {}, [
          el('h3', { text: org.firstStep.label }),
          org.firstStep.when ? el('p', { class: 'when', text: org.firstStep.when }) : null,
          nextLine(org) ? el('p', { class: 'when next', text: 'Next: ' + nextLine(org) }) : null
        ])
      ]),
      el('div', { class: 'actions' }, [
        el('a', {
          class: 'btn', href: org.firstStep.url || org.url,
          target: '_blank', rel: 'noopener noreferrer',
          onclick: function () { track('open', org); }
        }, [org.universal ? 'Open the directory \u2192' : 'Open the page \u2192']),
        saveBtn,
        calendarButton(org),
        el('span', { class: 'share-wrap' }, [
          el('button', { class: 'btn ghost', type: 'button', onclick: function () {
            shareOrg(org).then(function (how) {
              if (how === 'cancelled') return;
              track('share', org);
              note.textContent = how === 'shared' ? 'Shared' : how === 'copied' ? 'Copied' : 'Could not copy';
              note.hidden = false;
              setTimeout(function () { note.hidden = true; }, 2000);
            });
          } }, ['Share']),
          note
        ])
      ])
    ]));

    // What the place is like, in its own right. Plain lines: three bullets
    // under three chips read as a spec sheet, which is not what they are.
    if ((org.expect || []).length) {
      pane.appendChild(el('div', { class: 'expect' },
        org.expect.map(function (t) { return el('p', { text: t }); })));
    }

    // What to do there to come away knowing someone (connect.js), for people
    // who said that is what they are after.
    var tips = FYC.connect.wants(load(KEY.profile, null)) ? FYC.connect.tips(org) : [];
    if (tips.length) {
      pane.appendChild(el('div', { class: 'expect meet' }, [el('h4', { text: 'Meeting people there' })]
        .concat(tips.map(function (t) { return el('p', { text: t }); }))));
    }

    // The data is a snapshot. Said where it is about the listing in front of
    // you rather than about the product.
    pane.appendChild(el('p', { class: 'list-foot' }, [
      'Details change \u2014 check before you go. Closed or wrong? ',
      el('button', { class: 'linklike', type: 'button', 'aria-expanded': 'false', onclick: function () {
        var box = pane.querySelector('.report');
        if (!box) pane.appendChild(box = reportBox(org));
        else box.hidden = !box.hidden;
        this.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
        var first = box.querySelector('textarea');
        if (first && !box.hidden) first.focus();
      } }, ['Report it'])
    ]));
    return pane;
  }

  /** "Report it", opened: one box and Send. The server emails it to whoever
   *  runs the app, with the listing and nothing about you. A copy with no
   *  server (social.js found none) points at the one that has. */
  function reportBox(org) {
    if (!window.FYC_REPORTS) {
      return el('p', { class: 'report hint' }, [
        'This copy cannot send a report. ',
        el('a', { href: 'https://communityfinder.app/', target: '_blank', rel: 'noopener noreferrer', text: 'communityfinder.app' }),
        ' can.'
      ]);
    }
    var text = el('textarea', { rows: '3', maxlength: '500', placeholder: 'It closed, it moved, the link is dead\u2026' });
    var said = el('p', { class: 'hint', role: 'status' });
    var send = el('button', { class: 'btn sm', type: 'button', disabled: '' }, ['Send']);
    text.addEventListener('input', function () { send.disabled = !text.value.trim(); });
    send.addEventListener('click', function () {
      send.disabled = true;
      said.textContent = 'Sending\u2026';
      D.api('POST', '/api/listing-reports', { listing: org.id, text: text.value.trim() }).then(function () {
        field.hidden = true;
        send.hidden = true;
        said.textContent = 'Sent. Thank you.';
      }, function (e) {
        send.disabled = false;
        said.textContent = e.message;
      });
    });
    var field = el('label', { class: 'field' }, [el('span', { text: 'What is wrong?' }), text]);
    return el('div', { class: 'report' }, [field, send, said]);
  }

  /** Say one short thing to a screen reader. The panes themselves are quiet. */
  function announce(text) {
    var s = $('#results-status');
    if (s) s.textContent = text;
  }

  function render(m, p, knobs, wish) {
    var host = $('#results');
    host.innerHTML = '';

    // A curated city with nothing matching the chosen interests is not a
    // curated result \u2014 fall through to the national routes rather than
    // padding the page with groups that match nothing the person asked for.
    var hasCurated = m.cityMatched && m.results.length > 0;
    var curated = m.results.slice(0, 8);
    var uni = m.universal.slice(0, hasCurated ? 4 : 8);
    var primary = hasCurated ? curated : uni;

    function labels(ids) {
      return (ids || []).map(function (id) {
        return (FYC.INTERESTS[id] || {}).label || id;
      });
    }
    function joinList(arr) {
      if (arr.length <= 1) return arr[0] || '';
      return arr.slice(0, -1).join(', ') + ' and ' + arr[arr.length - 1];
    }

    if (!primary.length) {
      host.appendChild(el('div', { class: 'empty' }, [
        sceneFor('search'),
        el('h2', { text: 'Nothing matched.' }),
        el('p', { text: 'Try a wider budget, or a few more interests.' })
      ]));
      host.hidden = false;
      return;
    }

    var where = m.cityMatched ? m.city.name : (p.location || 'your area');

    // One row per listing in a column you can see all of, with the chosen one
    // open beside it. The page used to give a 1180px window to one card.
    var items = primary.map(function (r) { return { r: r, head: null }; });
    if (hasCurated && uni.length) {
      uni.forEach(function (r, i) { items.push({ r: r, head: i === 0 ? 'Anywhere' : null }); });
    }

    var rows = el('ol', { class: 'rows' });
    var detail = el('section', { class: 'browse-detail' });
    var wrap = el('div', { class: 'browse' });
    var buttons = [];
    var at = 0;                       // which row is open, as a position

    function closeDetail() {
      // Back calls this from every tab, not just Find, and it used to blank
      // the title of whichever screen Back had just restored ("People" went
      // back to plain "Community Finder"). Only Find's title is this pane's.
      if (!$('#view-find').hidden) setTitle('');
      wrap.classList.remove('on-detail');
      var cur = buttons[at];
      if (cur) cur.focus();
    }

    // The back arrow and Escape walk the history rather than closing the
    // pane directly, so the entry opening it left behind is consumed instead
    // of stranding one that Back would later replay.
    function back() {
      if (CAN_NAV && !popping && urlOrg()) { history.back(); return; }
      closeDetail();
    }

    function pick(i, push) {
      // Choosing a row eases the listing in, and the row's picture grows
      // into the listing's. Up and down in the list swap it straight away.
      if (!push) return choose(i, push);
      // Opening a listing is asking to read it, map or not.
      leaveMap();
      var rowPic = buttons[i] && buttons[i].querySelector('.row-pic');
      if (rowPic) rowPic.style.viewTransitionName = 'org-pic';
      var t = vt(function () {
        if (rowPic) rowPic.style.viewTransitionName = '';
        choose(i, push);
        var dp = detail.querySelector('.detail-pic');
        if (dp) dp.style.viewTransitionName = 'org-pic';
      });
      var clear = function () {
        if (rowPic) rowPic.style.viewTransitionName = '';
        var dp = detail.querySelector('.detail-pic');
        if (dp) dp.style.viewTransitionName = '';
      };
      if (t && t.finished) t.finished.then(clear, clear); else clear();
    }
    function choose(i, push) {
      at = i;
      // Held by id, so re-ranking after a changed answer reopens the listing
      // you were reading rather than whatever now sits in that slot.
      browsePick = items[i].r.org.id;
      buttons.forEach(function (b, j) {
        b.setAttribute('aria-current', j === i ? 'true' : 'false');
      });
      if (mapState.on && mappable) {
        // The map stays as it is while another pin is chosen: only its card changes.
        if (mapCtl && detail.querySelector('.map-stage')) {
          var oldCard = detail.querySelector('.map-card');
          if (oldCard) oldCard.replaceWith(mapCard(items[i].r.org));
          mapCtl.select(placeOf(items[i].r.org) ? items[i].r.org.id : null);
          return;
        }
        if (mapCtl) { mapCtl.destroy(); mapCtl = null; }
        detail.innerHTML = '';
        detail.appendChild(mapPane(i));
        return;
      }
      detail.innerHTML = '';
      detail.appendChild(detailPane(items[i].r, p, back, repaintRows));
      detail.scrollTop = 0;
      // One place at a time, so choosing one is a navigation.
      if (push) {
        wrap.classList.add('on-detail');
        mark('find', items[i].r.org.id);
        setTitle(items[i].r.org.name);
        track('expand', items[i].r.org);
        announce(items[i].r.org.name + '. ' + factLine(items[i].r) + '.');
        var h = detail.querySelector('h2');
        // The name takes focus, but the page opens at the picture above it.
        if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
        window.scrollTo(0, 0);
      }
    }

    /** Re-tick the saved markers after something is saved or unsaved. */
    function repaintRows() {
      buttons.forEach(function (b, j) {
        b.classList.toggle('is-saved', inPlan(items[j].r.org.id));
      });
      paintPlanCount();
    }

    /**
     * The arrow keys walk the pictures: left and right to the next one, up
     * and down by a row, however many are in a row at this width.
     */
    /** The picture under (1) or over (-1) this one, by where it sits: the
        first is two wide, so counting along would land a column out. */
    function below(way) {
      var here = buttons[at].getBoundingClientRect(), best = at, score = Infinity;
      buttons.forEach(function (b, i) {
        var r = b.getBoundingClientRect(), dy = (r.top - here.top) * way;
        if (dy < 2) return;
        var d = dy * 1000 + Math.abs(way > 0 ? r.right - here.right : r.left - here.left);
        if (d < score) { score = d; best = i; }
      });
      return best;
    }

    function rowKeys(e) {
      var last = items.length - 1;
      var to = e.key === 'ArrowDown' ? below(1) : e.key === 'ArrowUp' ? below(-1)
        : e.key === 'ArrowRight' ? Math.min(last, at + 1) : e.key === 'ArrowLeft' ? Math.max(0, at - 1)
        : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
      if (to === null) return;
      e.preventDefault();
      if (to === at) return;
      pick(to, false);
      buttons[to].focus();
    }

    items.forEach(function (it, i) {
      if (it.head) rows.appendChild(el('li', { class: 'rows-head', text: it.head }));
      var b = el('button', {
        class: 'row' + (inPlan(it.r.org.id) ? ' is-saved' : ''),
        type: 'button', 'aria-current': 'false', 'data-id': it.r.org.id,
        onclick: function () { pick(i, true); },
        onkeydown: rowKeys
      }, [
        el('span', { class: 'row-pic', 'aria-hidden': 'true' }, [picture(it.r.org.interests, cityOf(it.r.org))]),
        // The name, then the thing you would actually do, then where.
        el('span', { class: 'row-text' }, [
          el('span', { class: 'row-name', text: it.r.org.name }),
          el('span', { class: 'row-step', text: it.r.org.firstStep.label }),
          el('span', { class: 'row-sub', text: it.r.org.neighborhood || it.r.org.cityName || '' })
        ]),
        // A tick, not a word: the row is a name and a place, and a second
        // label on it would compete with both.
        el('span', { class: 'row-saved', 'aria-hidden': 'true', text: '\u2713' })
      ]);
      buttons.push(b);
      rows.appendChild(el('li', {}, [b]));
    });

    // Every match in the city with one spot goes on the map, not just the
    // top of the list: in a city where the first picks are citywide, the
    // map would otherwise be two pins. The ones in your list are drawn full.
    var inList = {};
    items.forEach(function (it) { inList[it.r.org.id] = true; });
    var mapOrgs = (hasCurated ? m.results : []).map(function (r) { return r.org; }).filter(placeOf);
    var mappable = MAP_READY && mapOrgs.length >= 2;
    if (!mappable) mapState.on = false;
    wrap.classList.toggle('map-on', !!mapState.on);
    if (mapCtl) { mapCtl.destroy(); mapCtl = null; }

    /** Back to the list without a transition: for a link, Back, or a row opened. */
    function leaveMap() {
      if (!mapState.on) return;
      mapState.on = false;
      save(KEY.mapview, mapState);
      wrap.classList.remove('map-on');
      wrap.querySelectorAll('.viewseg button').forEach(function (b, j) { b.setAttribute('aria-pressed', j === 0 ? 'true' : 'false'); });
      if (mapCtl) { mapCtl.destroy(); mapCtl = null; }
    }

    function setMap(on) {
      vt(function () {
        mapState.on = on;
        save(KEY.mapview, mapState);
        wrap.classList.toggle('map-on', on);
        wrap.querySelectorAll('.viewseg button').forEach(function (b, j) {
          b.setAttribute('aria-pressed', (j === 1) === on ? 'true' : 'false');
        });
        if (mapCtl) { mapCtl.destroy(); mapCtl = null; }
        choose(at, false);
      });
    }

    /** Under the map: the chosen place, where, when, and the way in. */
    function mapCard(org) {
      var pl = placeOf(org), when = nextLine(org);
      var j = -1;
      items.forEach(function (it, k) { if (it.r.org.id === org.id) j = k; });
      return el('div', { class: 'map-card', role: 'status' }, [
        el('span', { class: 'pic-badge', 'data-group': groupForOrg(org) }, [orgPic(org)]),
        el('div', { class: 'map-card-text' }, [
          el('b', { text: org.name }),
          el('span', { text: pl ? (pl.kind === 'area' ? 'Around ' + pl.where : pl.where) : 'No single spot: ' + (org.neighborhood || 'see the listing') }),
          el('span', { class: 'map-card-when', text: when ? 'Next: ' + when : org.firstStep.label })
        ]),
        j !== -1
          ? el('button', { class: 'btn sm', type: 'button', onclick: function () { setMap(false); setTimeout(function () { pick(j, true); }, 0); } }, ['Open'])
          : el('a', { class: 'btn sm ghost', href: org.firstStep.url || org.url, target: '_blank', rel: 'noopener noreferrer',
            onclick: function () { track('open', org); } }, ['Their page \u2197'])
      ]);
    }

    /** The map pane: the question, or the map with a card for the chosen pin. */
    function mapPane(i) {
      var pane = el('div', { class: 'map-pane' });
      if (!mapState.ok) {
        pane.appendChild(el('div', { class: 'map-ask' }, [
          el('h2', { text: 'See these on a map?' }),
          el('p', { text: 'The map is drawn from ' + FYC.TILES.name + '. Your device asks it for the streets around ' + where +
            ', so ' + FYC.TILES.name + ' sees the area you look at, the way any map site would. Nothing about you or your answers goes with it.' }),
          el('div', { class: 'actions' }, [
            el('button', { class: 'btn', type: 'button', onclick: function () {
              mapState.ok = true; save(KEY.mapview, mapState); mapCtl = null; choose(at, false);
              setTimeout(function () { var mp = detail.querySelector('.map'); if (mp) mp.focus({ preventScroll: true }); }, 30);
            } }, ['Show the map']),
            el('button', { class: 'btn ghost', type: 'button', onclick: function () {
              setMap(false);
              setTimeout(function () { var b = wrap.querySelector('.viewseg button'); if (b) b.focus(); }, 30);
            } }, ['Keep the list'])
          ])
        ]));
        return pane;
      }
      var stage = el('div', { class: 'map-stage' });
      pane.appendChild(stage);
      var org = items[i].r.org;
      pane.appendChild(mapCard(org));
      var listed = mapOrgs.filter(function (o) { return inList[o.id]; }).length;
      pane.appendChild(el('p', { class: 'map-note', text: mapOrgs.length + ' places here match and have one spot to go to; ' +
        listed + ' of them are in your list, drawn full. The rest of your list happens across the city, moves around, or is online.' }));
      // Drawn once the pane is in the page, so it knows its size.
      setTimeout(function () {
        if (!stage.isConnected) return;
        mapCtl = FYC.map.draw(stage, {
          pins: mapOrgs.map(function (o) {
            var q = placeOf(o);
            return { id: o.id, lat: q.lat, lng: q.lng, area: q.kind === 'area', label: o.name, group: groupForOrg(o), faint: !inList[o.id] };
          }),
          view: mapState.view && mapState.view.city === where ? mapState.view : null,
          selected: placeOf(org) ? org.id : null,
          onPick: function (id) {
            var j = -1;
            items.forEach(function (it, k) { if (it.r.org.id === id) j = k; });
            if (j !== -1) { choose(j, false); if (buttons[j]) buttons[j].scrollIntoView({ block: 'nearest' }); return; }
            // Not in the list: its card, and the way to its own page.
            var o = mapOrgs.filter(function (x) { return x.id === id; })[0];
            var oldCard = detail.querySelector('.map-card');
            if (o && oldCard) oldCard.replaceWith(mapCard(o));
            buttons.forEach(function (b) { b.setAttribute('aria-current', 'false'); });
            mapCtl.select(id);
          },
          onMove: function (v) { mapState.view = { lat: v.lat, lng: v.lng, z: v.z, city: where }; save(KEY.mapview, mapState); }
        });
      }, 0);
      return pane;
    }

    var more = !I.done(session);
    var listCol = el('aside', { class: 'browse-list' }, [
      el('div', { class: 'browse-bar' }, [
        el('h2', { text: where }),
        el('span', { class: 'browse-n', text: items.length + (items.length === 1 ? ' place' : ' places, best fit first') }),
        mappable ? el('div', { class: 'viewseg', role: 'group', 'aria-label': 'Show as' }, [
          el('button', { type: 'button', 'aria-pressed': mapState.on ? 'false' : 'true', onclick: function () { setMap(false); } }, ['List']),
          el('button', { type: 'button', 'aria-pressed': mapState.on ? 'true' : 'false', onclick: function () { setMap(true); } }, ['Map'])
        ]) : null,
        el('button', { class: 'linkish', type: 'button', onclick: function () {
          if (!more) return startOver();
          // Asking to change an answer is asking to be in the form, so the
          // escape that put these results on screen is spent.
          session.early = false;
          // From the four-question start every question has been asked, so
          // the form would end at once: begin the four again, each holding
          // what was said, as Back does.
          if (quick()) {
            var said = session.answers;
            session = I.blankState();
            session.answers = Object.assign({}, said);
          }
          save(KEY.intake, session);
          host.hidden = true;
          paintIntake();
        } }, [more ? 'Change answers' : 'Start over'])
      ])
    ]);

    // Say outright which interests this city has no hand-picked listing for.
    if (m.cityMatched && m.uncovered && m.uncovered.length) {
      listCol.appendChild(el('div', { class: 'notice' }, [
        'Nothing hand-picked for ' + joinList(labels(m.uncovered)) + ' here yet.'
      ]));
    }
    if (!m.cityMatched) {
      listCol.appendChild(el('div', { class: 'notice' }, [
        'No hand-picked list for ' + where + ' yet \u2014 these work anywhere.'
      ]));
    }

    if (wish) listCol.appendChild(wish);
    if (knobs && hasCurated) listCol.appendChild(knobs);
    listCol.appendChild(rows);

    // With a backend, the other door: circles near here on the same interests,
    // where you talk to people before anyone suggests turning up somewhere.
    if (window.FYC_CIRCLES && window.FYC_CIRCLES.resultsStrip) {
      window.FYC_CIRCLES.resultsStrip(listCol, p);
    }

    wrap.appendChild(listCol);
    wrap.appendChild(detail);
    host.appendChild(wrap);

    // Hooks the back button reaches for. They live as long as this list is
    // the thing on screen, and are replaced wholesale on the next render.
    closeOpenDetail = closeDetail;
    openDetailById = function (id) {
      var found = -1;
      items.forEach(function (it, i) { if (it.r.org.id === id) found = i; });
      if (found === -1) return;
      leaveMap();
      pick(found, false);
      wrap.classList.add('on-detail');
      setTitle(items[found].r.org.name);
      browsePick = id;
    };

    // ?org= wins over what was last open: it is either a link someone
    // followed or a history entry being replayed, and both are explicit.
    if (urlOrg()) leaveMap();
    var wanted = urlOrg() || browsePick;
    var was = 0;
    items.forEach(function (it, i) { if (it.r.org.id === wanted) was = i; });
    pick(was, false);
    if (urlOrg() && items[was] && items[was].r.org.id === urlOrg()) {
      wrap.classList.add('on-detail');
      setTitle(items[was].r.org.name);
    }
    announce(items.length + (items.length === 1 ? ' place' : ' places') + ' in ' + where + '.');
    host.hidden = false;
  }

  // ---------- plan ----------
  var PLAN_STEPS = [
    'Read what it involves',
    null, // replaced by the org's own first step
    'Go',
    'Go again'
  ];

  function inPlan(id) {
    return plan.some(function (x) { return x.id === id; });
  }

  // Saved items keep their own copy of the name, the link and the first step,
  // because a universal fallback is generated for one search and has nothing
  // to look up afterwards. For a hand-picked listing that copy is a
  // photograph taken on the day it was saved, and it was never developed
  // again. Links rot — that is the whole reason tools/check-links.js runs
  // every Monday and opens an issue — and every fix it led to reached the
  // dataset and stopped there. The one place a corrected link matters most is
  // the list someone kept, and printed, and is about to act on.
  var liveById = null;
  // ---------- when it next runs (schedule.js) ----------
  /** "Sat 20 Dec, 8am · tomorrow", or null when the listing's schedule is
   *  not sure enough to name a date. */
  function nextLine(org) {
    return org && FYC.schedule ? FYC.schedule.forOrg(org, Date.now()) : null;
  }

  /**
   * "Add to calendar": an .ics for the next time it runs, opened by
   * whatever calendar the device has. Only where nextLine() names a date.
   */
  function calendarButton(org) {
    if (!org || !FYC.schedule || !FYC.schedule.nextFor(org, Date.now())) return null;
    return el('button', { class: 'btn ghost', type: 'button', onclick: function () {
      var now = Date.now();
      var occ = FYC.schedule.nextFor(org, now);
      if (!occ) return;
      var blob = new Blob([FYC.schedule.ics(org, occ, now)], { type: 'text/calendar' });
      var url = URL.createObjectURL(blob);
      var a = el('a', { href: url, download: org.id + '-' + occ.date + '.ics', hidden: true });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      track('calendar', org);
    } }, ['Add to calendar']);
  }

  function liveOrg(id) {
    if (!liveById) {
      liveById = Object.create(null);
      FYC.allOrgs().forEach(function (o) { liveById[o.id] = o; });
    }
    return liveById[id] || null;
  }

  /**
   * Bring saved items back in line with the data they came from. A universal
   * listing, or one that has since left the dataset, keeps what it has.
   * @returns {boolean} whether anything moved, so the caller can write it back
   */
  function refreshPlan() {
    var changed = false;
    plan.forEach(function (item) {
      var live = liveOrg(item.id);
      if (!live) return;
      var step = live.firstStep || {};
      var next = {
        name: live.name,
        cityName: live.cityName,
        url: step.url || live.url,
        stepLabel: step.label || item.stepLabel,
        when: step.when || ''
      };
      Object.keys(next).forEach(function (k) {
        if (item[k] !== next[k]) { item[k] = next[k]; changed = true; }
      });
    });
    return changed;
  }

  /** Save or unsave. Returns whether it is saved afterwards. */
  function togglePlan(org) {
    var at = -1;
    plan.forEach(function (x, i) { if (x.id === org.id) at = i; });
    if (at !== -1) {
      if (plan[at].attrs) track('unplan', plan[at].attrs);
      plan.splice(at, 1);
      save(KEY.plan, plan);
      paintPlanCount();
      renderPlan();
      return false;
    }
    addToPlan(org);
    return true;
  }

  function addToPlan(org) {
    if (inPlan(org.id)) return;
    track('plan', org);
    plan.push({
      id: org.id,
      name: org.name,
      cityName: org.cityName,
      url: org.firstStep.url || org.url,
      stepLabel: org.firstStep.label,
      when: org.firstStep.when || '',
      done: [false, false, false, false],
      added: Date.now(),
      // kept so ticking a step or removing it can still be attributed
      attrs: {
        id: org.id, interests: org.interests, cost: org.cost,
        gentleness: org.gentleness, solo: org.solo,
        structure: org.structure, commitment: org.commitment,
        universal: !!org.universal
      }
    });
    save(KEY.plan, plan);
    paintPlanCount();
    renderPlan();
  }

  function paintPlanCount() {
    var n = plan.length;
    // Field notes (2026-12-15): Home carries no number. How many places you
    // have saved is not news, and a count on a tab is the thing the calm
    // rules ask not to show. It is still said to a screen reader, after the
    // visible word, so saying 'Up next' reaches it by voice.
    var tab = $('#tab-plan');
    // A buddy waiting on you is a dot, not a second number beside the first:
    // it says "something here needs you", which is all it has to say.
    var waits = buddies() ? buddies().needsMe() : 0;
    var dot = $('#buddy-dot');
    if (dot) dot.hidden = !waits;
    if (tab) {
      var said = n ? 'Up next, ' + n + (n === 1 ? ' place saved' : ' places saved') : '';
      if (waits) said = (said || 'Up next') + ', a buddy waiting on you';
      if (said) tab.setAttribute('aria-label', said);
      else tab.removeAttribute('aria-label');
    }
  }

  /**
   * Remove was one tap and final, on a card holding someone's ticked steps —
   * and the button sits right beside "Open the page", where a thumb aims. The
   * removed item and its place are kept until the next removal or until
   * Saved is opened afresh, so the line below can put it back as it was.
   */
  var lastRemoved = null;
  function removeFromPlan(idx) {
    var item = plan[idx];
    if (!item) return;
    if (item.attrs) track('unplan', item.attrs);
    plan.splice(idx, 1);
    lastRemoved = { item: item, at: idx };
    save(KEY.plan, plan);
    paintPlanCount();
    renderPlan();
  }

  function removedLine() {
    return el('p', { class: 'undo-line', role: 'status' }, [
      'Removed ' + lastRemoved.item.name + '. ',
      el('button', { class: 'linkish', type: 'button', onclick: function () {
        var r = lastRemoved;
        lastRemoved = null;
        if (!r || inPlan(r.item.id)) return renderPlan();
        plan.splice(Math.min(r.at, plan.length), 0, r.item);
        if (r.item.attrs) track('plan', r.item.attrs);
        save(KEY.plan, plan);
        paintPlanCount();
        renderPlan();
      } }, ['Undo'])
    ]);
  }

  /**
   * The first step on every saved item is "Read what it involves", and the
   * Saved tab had nothing to read: the blurb and what to expect lived only in
   * the Find pane, which by then may be showing another city. Folded, so the
   * list stays a list. A national route has no listing behind it to show.
   */
  var involvesOpen = Object.create(null);
  function involvesFold(item) {
    var live = liveOrg(item.id);
    if (!live || (!live.blurb && !(live.expect || []).length)) return null;
    // Ticking a step redraws the list, and the fold you were reading closed
    // under you as you ticked "Read what it involves". Its state outlives that.
    return el('details', { class: 'fold involves', open: !!involvesOpen[item.id],
      ontoggle: function (e) { involvesOpen[item.id] = e.currentTarget.open; } }, [
      el('summary', { text: 'What it involves' }),
      live.blurb ? el('p', { class: 'blurb', text: live.blurb }) : null,
      (live.expect || []).length
        ? el('div', { class: 'expect' }, live.expect.map(function (t) { return el('p', { text: t }); }))
        : null
    ]);
  }

  // ---------- Home ----------
  /**
   * Field notes (2026-12-15): what was the Saved tab is Home. It opens on one
   * sentence about what is next — the buddy day, an answer someone is
   * waiting on, or the first step of the first place not yet done — then the
   * pacts, then the saved places as cards. Everything the Saved list could do
   * it still does, in the same order of importance it always had.
   */
  /** The first place whose steps are not all ticked, and its next step. */
  function nextUp() {
    for (var i = 0; i < plan.length; i++) {
      var item = plan[i];
      var at = item.done.indexOf(false);
      if (at === -1) continue;
      return { item: item, step: at === 1 ? item.stepLabel : PLAN_STEPS[at], at: at };
    }
    return null;
  }

  /** One drawing per place: the pictogram of its first interest that has one. */
  function placePic(item) {
    var ids = (item.attrs && item.attrs.interests) || item.interests || [];
    var pic = null, grp = null;
    for (var i = 0; i < ids.length && !pic; i++) {
      pic = art() ? art().pictogram(ids[i]) : null;
      if (pic) grp = groupOf(ids[i]);
    }
    return el('span', { class: 'place-pic', 'data-group': grp || null, 'aria-hidden': 'true' },
      [pic || (art() ? art().pictogram('social') : null)]);
  }

  /** A banner for a hero card: the scene for the place, edge to edge. */
  function heroArt(thing) {
    var ids = (thing.attrs && thing.attrs.interests) || thing.interests || [];
    return el('div', { class: 'hero-art', 'aria-hidden': 'true' }, [picture(ids, cityOf(thing))]);
  }
  /** The city a place is in, or yours when the place does not say. */
  function cityOf(thing) { return thing.cityName || (load(KEY.profile, null) || {}).location || ''; }

  /** The ranked list for the answers given, or null before there are any. */
  function suggestions() {
    var p = load(KEY.profile, null);
    if (!p || !p.location || !p.interests || !p.interests.length) return null;
    var m = FYC.match(p);
    var list = (m.cityMatched && m.results.length ? m.results : m.universal) || [];
    return { city: m.cityMatched ? m.city.name : p.location, orgs: list.map(function (r) { return r.org; }) };
  }

  /** A place in Explore, opened at its listing. */
  function openInExplore(id) {
    if (!openDetailById || $('#results').hidden) {
      var org = liveOrg(id);
      if (org) window.open(org.firstStep.url || org.url, '_blank', 'noopener');
      return;
    }
    showTab('find');
    openDetailById(id);
  }

  function goWithBuddy(item) {
    if (buddies() && buddies().sheet) buddies().sheet(item);
  }

  /**
   * The one card at the top of Up next when no buddy is: the next saved
   * place with a step left, or, with nothing saved, the best place to start.
   * One filled button, and it is the buddy, because going with someone is
   * what gets people out of the door. Going alone is the quiet second.
   */
  function placeHero(org, saved, next, quiet) {
    var item = saved || { id: org.id, name: org.name, cityName: org.cityName, attrs: { interests: org.interests } };
    var withBuddy = !!(buddies() && buddies().on && buddies().on());
    // A date when the listing's schedule is sure of one ("Sat 20 Dec, 8am ·
    // tomorrow"), else its own words. Only while the first step is the one
    // up: once it is ticked, the next step is not on that schedule.
    var live = org || liveOrg(saved.id);
    var firstUp = !saved || !(next && next.at >= 2);
    var dated = firstUp ? nextLine(live) : null;
    var when = dated || (saved ? saved.when : (org.firstStep && org.firstStep.when) || '');
    // The step that is next: the place's own first step until it is ticked,
    // then going (back) there.
    var step = saved ? (next && next.at >= 2 ? next.step : saved.stepLabel) : org.firstStep.label;
    // Something above (an ask to answer, an invite, the checks) already has
    // the screen's one filled button.
    var fill = quiet ? 'btn ghost' : 'btn';
    var meta = saved ? saved.cityName
      : [org.area || org.cityName, COST_LABEL[org.cost] || '', COMMIT_LABEL[org.commitment] || ''].filter(Boolean).join(' · ');
    // Why this first, for someone new to the city (triage.js). Only before
    // anything is ticked: once they have begun, it has done its job.
    var why = FYC.triage && (!saved || !saved.done.some(Boolean))
      ? FYC.triage.why(load(KEY.profile, null), org || liveOrg(saved.id)) : null;
    // Nothing to say about a move: say it suits their goal, when it does.
    if (!why && (!saved || !saved.done.some(Boolean))) why = FYC.goals.line(live, load(KEY.profile, null));
    // They have been once: the line is now about going back.
    if (saved && next && next.at === 3 && FYC.connect.wants(load(KEY.profile, null))) why = FYC.connect.again(live);
    return el('article', { class: 'card hero', tabindex: '-1' }, [
      heroArt(item),
      el('div', { class: 'hero-body' }, [
        when ? el('p', { class: 'hero-eyebrow', text: when }) : null,
        el('h3', { text: step.replace(/[.\s]+$/, '') }),
        el('p', { class: 'hero-meta' }, [el('b', { text: item.name }), meta ? ' · ' + meta : '']),
        why ? el('p', { class: 'hero-why', text: why }) : null,
        el('div', { class: 'hero-actions' }, [
          withBuddy ? el('button', { class: fill, type: 'button', onclick: function () {
            if (!saved) addToPlan(org);
            goWithBuddy(saved || plan.filter(function (x) { return x.id === org.id; })[0]);
          } }, ['Go with a buddy']) : null,
          saved
            ? el('a', { class: withBuddy ? 'plain-btn' : fill, href: saved.url, target: '_blank', rel: 'noopener noreferrer' }, ['Open the page'])
            : el('button', { class: withBuddy ? 'plain-btn' : fill, type: 'button', onclick: function () { addToPlan(org); } },
              [withBuddy ? 'Go on my own' : 'Save it'])
        ])
      ])
    ]);
  }

  /** A grouped list of places, each a row that goes somewhere. */
  function placeRows(orgs, onPick) {
    return el('div', { class: 'list' }, orgs.map(function (org) {
      return el('button', { class: 'cell', type: 'button', onclick: function () { onPick(org); } }, [
        el('span', { class: 'thumb', 'aria-hidden': 'true' }, [picture(org.interests, cityOf(org))]),
        el('span', { class: 'cell-text' }, [
          el('span', { text: org.name }),
          el('small', { text: org.firstStep.label })
        ]),
        el('span', { class: 'chev', 'aria-hidden': 'true', text: '›' })
      ]);
    }));
  }


  // ---------- saved places, in the order you mean to go (2026-12-19) ----------
  // Up next is the first saved place not yet done, so the order is the plan.
  // Drag a row by its grip, or focus the grip and use the arrow keys.

  function movePlan(from, to) {
    if (to < 0 || to >= plan.length || from === to) return;
    var first = FYC.live.rects(document.querySelectorAll('.saved-list [data-id]'), function (n) {
      return n.getAttribute('data-id');
    });
    var item = plan.splice(from, 1)[0];
    plan.splice(to, 0, item);
    save(KEY.plan, plan);
    renderPlan();
    FYC.live.flip(document.querySelectorAll('.saved-list [data-id]'), function (n) { return n.getAttribute('data-id'); }, first);
    announce(item.name + ', ' + (to + 1) + ' of ' + plan.length + '.');
    var g = document.querySelector('.saved-list [data-id="' + item.id + '"] .grip');
    if (g) g.focus({ preventScroll: true });
  }

  function grip(item, idx, row) {
    var g = el('button', { type: 'button', class: 'grip', 'aria-label': 'Move ' + item.name + ' (' + (idx + 1) + ' of ' + plan.length + '). Arrow keys move it.',
      title: 'Drag to reorder' }, ['\u2261']);
    // In a <summary>, a press would also fold the row open.
    g.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); });
    g.addEventListener('keydown', function (e) {
      var d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      movePlan(idx, idx + d);
    });
    g.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      e.preventDefault();
      var list = row.parentNode;
      var startY = e.clientY;
      var rows = Array.prototype.slice.call(list.children);
      var mids = rows.map(function (r) { var b = r.getBoundingClientRect(); return b.top + b.height / 2; });
      var h = row.getBoundingClientRect().height + 8;
      var to = idx;
      row.classList.add('dragging');
      g.setPointerCapture(e.pointerId);
      function move(ev) {
        var dy = ev.clientY - startY;
        row.style.transform = 'translateY(' + dy + 'px)';
        var y = mids[idx] + dy;
        to = idx;
        mids.forEach(function (m, i) { if (i < idx && y < m) to = Math.min(to, i); if (i > idx && y > m) to = Math.max(to, i); });
        rows.forEach(function (r, i) {
          if (r === row) return;
          var shift = (idx < to && i > idx && i <= to) ? -h : (idx > to && i >= to && i < idx) ? h : 0;
          r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
      }
      function up() {
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        rows.forEach(function (r) { r.style.transform = ''; });
        row.classList.remove('dragging');
        if (to !== idx) movePlan(idx, to);
      }
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
    return g;
  }

  var rowOpen = Object.create(null);   // which saved rows are folded out

  function renderPlan() {
    var host = $('#plan-body');
    if (!host) return;
    if (refreshPlan()) save(KEY.plan, plan);
    host.innerHTML = '';
    var sug = suggestions();
    var city = plan.length ? plan[0].cityName : sug ? sug.city : '';

    host.appendChild(el('div', { class: 'large-head' }, [
      el('h2', { text: 'Up next' }),
      city ? el('button', { class: 'linkish', type: 'button', onclick: function () { showTab('find'); } },
        ['Explore ' + city]) : null
    ]));
    if (lastRemoved) host.appendChild(removedLine());
    // What a buddy is waiting on you for (an ask, an invitation, the checks),
    // then each pact as a card of its own. buddies.js draws nothing without
    // a server.
    if (buddies()) { buddies().head(host); if (buddies().hero) buddies().hero(host); }
    var hasPact = !!host.querySelector('.card.pact');

    if (!hasPact) {
      var next = nextUp();
      var quiet = !!host.querySelector('.btn:not(.ghost)');
      if (next) host.appendChild(placeHero(null, next.item, next, quiet));
      else if (!plan.length && sug && sug.orgs.length) {
        host.appendChild(placeHero(sug.orgs[0], null, null, quiet));
        host.appendChild(el('h3', { class: 'list-head', text: 'More like this' }));
        host.appendChild(placeRows(sug.orgs.slice(1, 4), function (org) { openInExplore(org.id); }));
      } else if (!plan.length) {
        host.appendChild(el('div', { class: 'empty' }, [
          sceneFor('saved'),
          el('h2', { text: 'Five questions, then a place to start.' }),
          el('div', { class: 'actions' }, [
            el('button', { class: quiet ? 'btn ghost' : 'btn', type: 'button', onclick: function () { showTab('find'); } }, ['Start'])
          ])
        ]));
      }
    }
    if (!plan.length) { firstWeek(host); return; }

    host.appendChild(el('h3', { class: 'list-head', text: 'Saved' }));
    var list = el('div', { class: 'list saved-list' });
    host.appendChild(list);

    plan.forEach(function (item, idx) {
      var steps = PLAN_STEPS.map(function (s, i) { return i === 1 ? item.stepLabel : s; });
      var doneCount = item.done.filter(Boolean).length;
      var finished = doneCount === item.done.length;
      var at = item.done.indexOf(false);
      var stepList = el('ul', { class: 'steps' }, steps.map(function (label, i) {
        var cbId = 'plan-' + idx + '-' + i;
        var span = el('span', { class: item.done[i] ? 'done' : '', text: label });
        var cb = el('input', { type: 'checkbox', id: cbId });
        cb.checked = !!item.done[i];
        cb.addEventListener('change', function () {
          item.done[i] = cb.checked;
          if (cb.checked && item.attrs) track('step', item.attrs);
          save(KEY.plan, plan);
          renderPlan();
        });
        return el('li', {}, [cb, el('label', { for: cbId }, [span])]);
      }));

      var row = el('details', { class: 'cell-fold plan-item' + (finished ? ' done' : ''), open: !!rowOpen[item.id],
        'data-id': item.id,
        ontoggle: function (e) { rowOpen[item.id] = e.currentTarget.open; } });
      list.appendChild(row);
      [
        el('summary', { class: 'cell' }, [
          plan.length > 1 ? grip(item, idx, row) : null,
          el('span', { class: 'thumb', 'aria-hidden': 'true' }, [picture((item.attrs && item.attrs.interests) || [], cityOf(item))]),
          el('span', { class: 'cell-text' }, [
            el('span', { text: item.name }),
            el('small', { text: finished ? 'You went' : at === 1 ? item.stepLabel : steps[at] })
          ]),
          el('span', { class: 'chev', 'aria-hidden': 'true', text: '›' })
        ]),
        el('div', { class: 'cell-body' }, [
          stepList,
          involvesFold(item),
          buddies() ? buddies().slot(item) : null,
          el('div', { class: 'actions' }, [
            el('a', { class: 'btn ghost sm', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, ['Open the page']),
            el('button', {
              class: 'linkish', type: 'button',
              onclick: function () { removeFromPlan(idx); }
            }, ['Remove'])
          ])
        ])
      ].forEach(function (c) { row.appendChild(c); });
    });
    firstWeek(host);
  }

  /**
   * The practical basics of a move, under the step and the saved places:
   * people first, setup light. Only for someone in their first months in a
   * city the app knows (triage.js decides), each line a government page.
   * Ticks stay in this browser; there is no count of them, and the whole
   * list can be put away.
   */
  function firstWeek(host) {
    var items = FYC.triage ? FYC.triage.firstWeek(load(KEY.profile, null)) : null;
    var st = load(KEY.firstweek, { hidden: false, done: {} });
    if (!items || st.hidden) return;
    host.appendChild(el('div', { class: 'list-head-row' }, [
      el('h3', { class: 'list-head', text: 'Your first week' }),
      el('button', { class: 'linkish', type: 'button', onclick: function () {
        st.hidden = true;
        save(KEY.firstweek, st);
        renderPlan();
      } }, ['Hide'])
    ]));
    host.appendChild(el('ul', { class: 'list first-week' }, items.map(function (it) {
      var id = 'fw-' + it.id;
      var cb = el('input', { type: 'checkbox', id: id });
      cb.checked = !!st.done[it.id];
      cb.addEventListener('change', function () {
        if (cb.checked) st.done[it.id] = true; else delete st.done[it.id];
        save(KEY.firstweek, st);
        row.classList.toggle('done', cb.checked);
      });
      var row = el('li', { class: 'cell fw-row' + (cb.checked ? ' done' : '') }, [
        cb,
        el('span', { class: 'cell-text' }, [
          el('a', { href: it.url, target: '_blank', rel: 'noopener noreferrer', text: it.label }),
          el('small', { text: it.sub })
        ])
      ]);
      cb.setAttribute('aria-label', it.label);
      return row;
    })));
  }

  // ---------- the You tab: what has been learned, and the controls for it ----

  /** Horizontal bar chart of interest affinity, -1..1. */
  function affinityChart(profile) {
    var ids = profile.top.concat(profile.avoided);
    if (!ids.length) return null;

    var rowH = 26, padL = 196, w = 520, h = ids.length * rowH + 8;
    var mid = padL;
    var maxBar = w - padL - 20;

    var kids = [
      svg('line', { x1: mid, y1: 2, x2: mid, y2: h - 6, class: 'axis' })
    ];

    ids.forEach(function (id, i) {
      var v = profile.affinity[id] || 0;
      var y = i * rowH + 6;
      var len = Math.abs(v) * maxBar * 0.5;
      var name = (FYC.INTERESTS[id] || {}).label || id;
      if (name.length > 22) name = name.slice(0, 21) + '\u2026';
      kids.push(svg('text', {
        x: mid - 10, y: y + 13, class: 'lbl', 'text-anchor': 'end', text: name
      }));
      kids.push(svg('rect', {
        x: v >= 0 ? mid : mid - len, y: y + 3, width: Math.max(2, len), height: 14,
        rx: 3, class: v >= 0 ? 'bar pos' : 'bar neg'
      }));
    });

    return svg('svg', {
      viewBox: '0 0 ' + w + ' ' + h, class: 'chart', role: 'img',
      'aria-label': 'How strongly each interest shows up in what you actually click'
    }, kids);
  }

  /** A labelled 0..1 scale with a marker, for the gentleness/cost leanings. */
  function leaning(label, value, min, max, lowText, highText) {
    if (value == null) return null;
    var pct = Math.max(0, Math.min(1, (value - min) / (max - min)));
    var w = 440, h = 46;
    return el('div', { class: 'leaning' }, [
      el('h4', { text: label }),
      svg('svg', { viewBox: '0 0 ' + w + ' ' + h, class: 'chart', role: 'img',
                   'aria-label': label + ': ' + lowText + ' to ' + highText }, [
        svg('line', { x1: 8, y1: 16, x2: w - 8, y2: 16, class: 'track' }),
        svg('circle', { cx: 8 + pct * (w - 16), cy: 16, r: 7, class: 'dot' }),
        svg('text', { x: 8, y: 38, class: 'lbl', text: lowText }),
        svg('text', { x: w - 8, y: 38, class: 'lbl', 'text-anchor': 'end', text: highText })
      ])
    ]);
  }

  function renderYou() {
    var host = $('#you-body');
    host.innerHTML = '';
    if (!FYC.prefs) return;

    var profile = FYC.prefs.profile();
    var enabled = profile.enabled;

    host.appendChild(el('div', { class: 'screen-head' }, [el('h2', { text: 'You' })]));

    // Your profile is what this tab is for, so it comes first. It used to sit
    // under two cards of the app analysing you, which is not the thing you
    // came here to change.
    if (window.FYC_SOCIAL && window.FYC_SOCIAL.profileCard) {
      var pc = window.FYC_SOCIAL.profileCard();
      if (pc) host.appendChild(pc);
    }
    // Where your buddy checks stand. Drawn by buddies.js, and only with an
    // account on a server that has them.
    var checks = buddies() && buddies().checks ? buddies().checks() : null;
    if (checks) {
      host.insertBefore(checks, host.children[2] || null);
      // Offering to welcome a newcomer sits under the checks it rests on.
      var welcome = buddies().welcome ? buddies().welcome() : null;
      if (welcome) host.insertBefore(welcome, checks.nextSibling);
    }
    else if (buddies() && buddies().checks && buddies().refresh) {
      // Not loaded yet: draw them in once they are, unless someone has
      // started typing into the profile meanwhile.
      buddies().refresh().then(function () {
        var a = document.activeElement;
        if ($('#view-you').hidden || document.querySelector('.you-checks') || !buddies().checks()) return;
        if (a && host.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
        renderYou();
      });
    }

    // The start asks five questions; the rest live here, for
    // whoever wants sharper suggestions (One outing, 2026-12-15).
    if (session && session.city) {
      var more = !I.done(session);
      host.appendChild(el('article', { class: 'card you-tune' }, [
        el('h3', { text: 'Suggestions' }),
        el('p', { class: 'hint', text: more
          ? 'From ' + session.asked.length + ' answers. A few more make them sharper.'
          : 'From all your answers.' }),
        el('div', { class: 'actions' }, [
          el('button', { class: 'btn ghost sm', type: 'button', onclick: more ? tune : function () { showTab('find'); reask('city'); } },
            [more ? 'Tune my suggestions' : 'Change my answers'])
        ])
      ]));
    }

    var pcard = personalityCard();
    if (pcard) host.appendChild(pcard);

    // What it has picked up, folded away — and only once there is something
    // in it. An empty card explaining why it is empty is worse than no card.
    if (profile.ready) {
      var summary = FYC.prefs.summary(profile);
      var fold = el('details', { class: 'fold' }, [
        el('summary', { text: 'What you tend to go for' }),
        el('p', { class: 'you-summary', text: summary ? summary.charAt(0).toUpperCase() + summary.slice(1) + '.' : 'Still forming a picture.' })
      ]);
      var chart = affinityChart(profile);
      if (chart) fold.appendChild(chart);
      [
        leaning('How gentle you like it', profile.gentleness, 1, 5, 'will brave the intense ones', 'the gentlest options'),
        leaning('What you will pay', profile.cost, 0, 2, 'free only', 'cost is no object'),
        leaning('Going alone', profile.solo, 1, 5, 'prefers company', 'happy to turn up alone')
      ].filter(Boolean).forEach(function (n) { fold.appendChild(n); });
      host.appendChild(fold);
    }

    host.appendChild(el('details', { class: 'fold' }, [
      el('summary', { text: enabled ? 'What this device remembers' : 'Remembering is paused' }),
      // True with or without an account: the learned preferences are local
      // either way. The footer says what the server holds.
      el('p', { class: 'hint', text: profile.count
        ? profile.count + (profile.count === 1 ? ' action' : ' actions') + ', kept on this device only.'
        : 'Nothing yet. Kept on this device only.' }),
      // Where the rest of it lives. This used to be printed in the footer,
      // under every screen in the app; it is a fact about you, so it is here.
      el('p', { class: 'hint', text: window.FYC_STORAGE_NOTE || 'Nothing leaves this browser.' }),
      el('div', { class: 'actions' }, [
        el('button', {
          class: 'btn ghost sm', type: 'button',
          onclick: function () { FYC.prefs.setEnabled(!enabled); renderYou(); }
        }, [enabled ? 'Pause' : 'Resume']),
        profile.count ? el('button', {
          class: 'btn ghost sm', type: 'button',
          onclick: function () { FYC.prefs.clear(); renderYou(); }
        }, ['Erase it']) : null
      ])
    ]));

    // Privacy and Terms used to ride a footer under every screen. The footer
    // is gone and these are the only way into those pages, so they land here,
    // beside the rest of what the app holds about you.
    host.appendChild(el('p', { class: 'you-legal' }, [
      el('a', { href: 'privacy.html', text: 'Privacy' }),
      ' · ',
      el('a', { href: 'terms.html', text: 'Terms' }),
      el('span', { class: 'fb-link' }, [' · ', el('button', { class: 'linkish', type: 'button',
        onclick: function (e) { e.stopPropagation(); $('#fb-tab').click(); } }, ['Feedback'])])
    ]));
    host.appendChild(buildLine());
  }

  /**
   * Which build this is: the commit, its branch and the day it was built,
   * from build.json (written by mac/build.sh into the Mac app, and answered
   * by the server from its own checkout). An old Mac app copy built from
   * another branch once passed for a layout bug; this says so at a glance.
   * Nothing at all when there is no build.json, as when opened off the disk.
   */
  var buildInfo = null;
  function buildLine() {
    var line = el('p', { class: 'you-legal you-build', hidden: true });
    function paint(b) {
      if (!b || !b.commit) return;
      var built = b.built ? new Date(b.built + 'T12:00:00Z') : null;
      var when = built && !isNaN(built) ? built.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      line.textContent = 'Build ' + b.commit + (b.dirty ? ' with uncommitted changes' : '') +
        (b.branch && b.branch !== 'main' ? ' on ' + b.branch : '') + (when ? ' \u00b7 ' + when : '');
      line.hidden = false;
    }
    if (buildInfo) paint(buildInfo);
    else if (location.protocol !== 'file:' && window.fetch) {
      fetch('build.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (b) { buildInfo = b; paint(b); }, function () { /* no build file: say nothing */ });
    }
    return line;
  }

  // ---------- tabs ----------
  /**
   * The tab strip scrolls on a phone — six tabs do not fit in 375px. Without
   * this, choosing Circles leaves the strip showing Find, Saved and You,
   * and nothing on screen says which tab you are on.
   */
  function keepTabInView(which) {
    var tab = tabButton(which);
    var strip = tab && tab.parentElement;
    if (!tab || !strip || strip.scrollWidth <= strip.clientWidth) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Measured, not offsetLeft: the strip is not the offset parent — the
    // sticky header is — so offsetLeft carries the brand's width with it and
    // scrolls to the wrong place.
    var stripBox = strip.getBoundingClientRect();
    var tabBox = tab.getBoundingClientRect();
    var to = strip.scrollLeft + (tabBox.left - stripBox.left)
      - (strip.clientWidth - tabBox.width) / 2;
    var max = strip.scrollWidth - strip.clientWidth;
    strip.scrollTo({ left: Math.max(0, Math.min(max, to)), behavior: reduce ? 'auto' : 'smooth' });
  }
  /** Called whenever a tab is shown, by whichever file is doing the showing. */
  function onTabShown(which) {
    keepTabInView(which);
    // The feedback pill sits bottom-right, which is on top of a conversation.
    // It belongs on the screens you browse, not the ones you type into.
    var fb = $('#fb-tab');
    var panel = $('#fb-panel');
    if (fb) {
      var noisy = which === 'circles' || which === 'messages' || which === 'people';
      fb.hidden = noisy;
      if (noisy && panel && !panel.hidden) {
        panel.hidden = true;
        fb.setAttribute('aria-expanded', 'false');
      }
    }
  }
  window.FYC_TAB_IN_VIEW = onTabShown;
  var TABS = ['find', 'plan', 'you', 'circles', 'messages', 'people'];
  /**
   * The button for a view. Circles, Chats and the directory are three views
   * behind one People tab, so their names are not button ids.
   */
  var PEOPLE_VIEWS = { circles: 1, messages: 1, people: 1 };
  function tabButton(which) {
    return $(PEOPLE_VIEWS[which] ? '#tab-people' : '#tab-' + which);
  }
  window.FYC_TAB_BUTTON = tabButton;
  /**
   * Where to open: whatever ?tab= asks for, else where you were when you
   * closed it, else Find. The query form is what the installed app's
   * shortcuts point at, so "Saved" from the dock opens Saved.
   */
  function openAt() {
    var want = null;
    try { want = new URLSearchParams(location.search).get('tab'); } catch (e) { want = null; }
    if (want && TABS.indexOf(want) !== -1) return want;
    // A link to a place is opened on Find, whichever tab was open last.
    if (urlOrg()) return 'find';
    var last = load(KEY.tab, 'find');
    return TABS.indexOf(last) !== -1 ? last : 'find';
  }
  window.FYC_LAST_TAB = openAt;

  // ---------- the back button ----------
  /**
   * Five tabs and a detail pane, and until now Back left the app from all of
   * them. In a browser tab that is merely rude; installed to a phone, where
   * Back is the system gesture, it means the only way out of Saved was to
   * close the app and open it again.
   *
   * So the two things that are navigations — changing tab, opening a listing
   * — become history entries, written in the ?tab= vocabulary the installed
   * shortcuts already use. A listing gets ?org=, which makes it linkable as
   * well as returnable: sharing used to hand someone the group's own website
   * with no way to point at what the app says about it.
   */
  var CAN_NAV = !!(window.history && window.history.pushState);
  var popping = false;        // true while restoring, so we never re-push a state we just read
  var closeOpenDetail = null; // set by the result list while it is on screen
  var openDetailById = null;

  function navUrl(tab, orgId) {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { q = new URLSearchParams(); }
    // Find is the default, so it stays out of the URL: a fresh visit and a
    // walk back to the start then look the same.
    if (tab && tab !== 'find') q.set('tab', tab); else q.delete('tab');
    if (orgId) q.set('org', orgId); else q.delete('org');
    var str = q.toString();
    return location.pathname + (str ? '?' + str : '') + location.hash;
  }

  function mark(tab, orgId) {
    if (!CAN_NAV || popping) return;
    var to = navUrl(tab, orgId);
    if (to === location.pathname + location.search + location.hash) return;
    try { history.pushState({ tab: tab, org: orgId || null }, '', to); } catch (e) { /* file:// */ }
  }

  /** Which listing the URL is pointing at, if any. */
  function urlOrg() {
    try { return new URLSearchParams(location.search).get('org'); } catch (e) { return null; }
  }

  function onPop() {
    popping = true;
    try {
      var tab = null;
      try { tab = new URLSearchParams(location.search).get('tab'); } catch (e) { tab = null; }
      tab = tab && TABS.indexOf(tab) !== -1 ? tab : 'find';
      var btn = tabButton(tab);
      if (btn && !btn.hidden) showTab(tab);
      var org = urlOrg();
      if (org && openDetailById) openDetailById(org);
      else if (!org && closeOpenDetail) closeOpenDetail();
    } finally {
      popping = false;
    }
  }

  // ---------- what the tab is called ----------
  // One title for every screen meant that browser history, the tab strip and
  // the app switcher all read 'Community Finder' five times over, and a
  // screen reader announced nothing on a tab change.
  var TAB_TITLE = { find: '', plan: 'Up next', you: 'You', circles: 'Circles', messages: 'Chats', people: 'People' };
  var BASE_TITLE = 'Community Finder';

  function setTitle(part) {
    try { document.title = part ? part + ' \u00b7 ' + BASE_TITLE : BASE_TITLE; } catch (e) {}
  }

  /**
   * What a tab change owes the rest of the app: remembered for next time,
   * written to the history, and named in the title bar.
   *
   * Exposed because showTab is not the only way a tab changes. With an
   * account there are five, and social.js owns the switching — its Circles
   * and Inbox buttons call its own show() directly, so those two did none of
   * this. Back skipped them, the title did not follow them, and the comment
   * promising app.js remembered which tab you were last on was describing
   * something that could not happen for either.
   */
  function noteTab(which) {
    leaveQuiz(which);
    save(KEY.tab, which);
    // Leaving Find also leaves whatever listing was open, so the entry this
    // writes carries the tab alone.
    mark(which, null);
    setTitle(TAB_TITLE[which] || '');
  }
  window.FYC_NAV = { noteTab: noteTab };

  function showTab(which, after) {
    // With a backend there are more tabs than these three; social.js owns the
    // switching in that case so every view is hidden correctly.
    noteTab(which);
    if (which === 'plan') lastRemoved = null;   // the undo is for the visit it happened in
    keepTabInView(which);
    // Booting draws the first tab straight away; only a change of tab eases.
    var swap = booted ? vt : function (f) { f(); };
    swap(function () {
      if (window.FYC_SHOW) { window.FYC_SHOW(which); if (after) after(); return; }
      ['find', 'plan', 'you'].forEach(function (name) {
        var on = which === name;
        $('#view-' + name).hidden = !on;
        $('#tab-' + name).setAttribute('aria-selected', on ? 'true' : 'false');
      });
      if (which === 'plan') renderPlan();
      if (which === 'you') renderYou();
      window.scrollTo({ top: 0, behavior: 'auto' });
      // Work that needs the tab on screen (focus, above all) goes here: under
      // a view transition the swap runs a frame later than the call.
      if (after) after();
    });
  }
  var booted = false;

  // ---------- theme ----------
  // Three states, because "follow the system" is a real preference and not the
  // same as picking light.
  var THEMES = ['auto', 'light', 'dark'];
  // Drawn rather than typed. The glyphs (☀ ☾ ◐) render at wildly different
  // weights across platforms, and at 15px the sun was a smudge.
  var THEME_UI = {
    auto: { label: 'Auto', paths: ['M12 4a8 8 0 100 16 8 8 0 000-16z', 'M12 4v16a8 8 0 000-16z'], fill: 1 },
    light: { label: 'Light', paths: ['M12 7.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z',
      'M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4'] },
    dark: { label: 'Dark', paths: ['M19.5 14.6A8.2 8.2 0 019.4 4.5a7.7 7.7 0 1010.1 10.1z'] }
  };

  function currentTheme() {
    var t = null;
    try { t = localStorage.getItem('fyc.theme.v1'); } catch (e) { t = null; }
    return THEMES.indexOf(t) !== -1 ? t : 'auto';
  }

  /* The two <meta name="theme-color"> tags in the head are scoped by
     prefers-color-scheme, which is right up to the moment someone overrides
     the system. From then on the page is dark and the browser's own chrome
     around it is not, which is the one place the choice visibly fails to
     take. A third, unscoped tag wins over both and is removed on auto. */
  var BAR = { light: '#ffffff', dark: '#101816' };
  function paintBrowserChrome(t) {
    var tag = document.getElementById('theme-color-pick');
    if (t === 'auto') { if (tag) tag.remove(); return; }
    if (!tag) {
      tag = document.createElement('meta');
      tag.id = 'theme-color-pick';
      tag.setAttribute('name', 'theme-color');
      document.head.appendChild(tag);
    }
    tag.setAttribute('content', BAR[t]);
  }

  function applyTheme(t) {
    if (t === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    paintBrowserChrome(t);
    try {
      if (t === 'auto') localStorage.removeItem('fyc.theme.v1');
      else localStorage.setItem('fyc.theme.v1', t);
    } catch (e) { /* private mode */ }
    paintTheme();
  }

  function paintTheme() {
    var btn = $('#theme-toggle');
    if (!btn) return;
    var t = currentTheme();
    var ui = THEME_UI[t];
    btn.innerHTML = '';
    btn.appendChild(svg('svg', { class: 'ti theme-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' },
      ui.paths.map(function (d, i) {
        return svg('path', { d: d, fill: (ui.fill && i === 1) ? 'currentColor' : 'none' });
      })));
    btn.appendChild(el('span', { class: 'theme-label', text: ui.label }));
    btn.setAttribute('title', 'Theme: ' + ui.label + ' (click to change)');
    btn.setAttribute('aria-label', 'Colour theme: ' + ui.label);
  }

  function wireTheme() {
    var btn = $('#theme-toggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var next = THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length];
      applyTheme(next);
    });
    paintTheme();
    paintBrowserChrome(currentTheme());
  }

  // ---------- feedback ----------
  function wireFeedback() {
    var panel = $('#fb-panel'), tab = $('#fb-tab'), thanks = $('#fb-thanks');
    var rating = 0;
    // Save on an untouched panel stored an empty entry and said "Thank you."
    // — thanks for nothing, and a blank row in the only record there is. The
    // two buttons wait for a star or a word.
    var send = $('#fb-send'), copy = $('#fb-copy'), text = $('#fb-text');
    function paintSend() {
      var empty = !rating && !text.value.trim();
      send.disabled = empty;
      copy.disabled = empty;
    }
    text.addEventListener('input', paintSend);
    paintSend();

    tab.addEventListener('click', function () {
      // With a server it goes to whoever runs the app; without, it stays here.
      send.textContent = window.FYC_REPORTS ? 'Send' : 'Save';
      $('#fb-note').textContent = window.FYC_REPORTS
        ? 'Goes privately to whoever runs this. It does not say who you are.'
        : 'Kept in this browser. Copy it to send it to someone.';
      panel.hidden = !panel.hidden;
      tab.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
      if (!panel.hidden) $('#fb-text').focus();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; tab.setAttribute('aria-expanded', 'false'); tab.focus(); }
    });
    // A panel floating over the page should close when you go back to the
    // page. Escape already did; a click anywhere else did nothing.
    document.addEventListener('pointerdown', function (e) {
      if (panel.hidden) return;
      if (panel.contains(e.target) || tab.contains(e.target)) return;
      panel.hidden = true;
      tab.setAttribute('aria-expanded', 'false');
    });
    $$('#fb-stars button').forEach(function (b) {
      b.addEventListener('click', function () {
        rating = Number(b.getAttribute('data-v'));
        $$('#fb-stars button').forEach(function (x) {
          var on = Number(x.getAttribute('data-v')) <= rating;
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
          x.classList.toggle('lit', on);
        });
        paintSend();
      });
    });
    function clearStars() {
      rating = 0;
      $$('#fb-stars button').forEach(function (x) {
        x.setAttribute('aria-pressed', 'false');
        x.classList.remove('lit');
      });
    }
    function payload() {
      return {
        rating: rating,
        text: $('#fb-text').value.trim(),
        at: new Date().toISOString(),
        page: location.pathname
      };
    }
    send.addEventListener('click', function () {
      if (!rating && !text.value.trim()) return;
      if (!window.FYC_REPORTS) {
        var all = load(KEY.feedback, []);
        all.push(payload());
        save(KEY.feedback, all);
        return thank();
      }
      send.disabled = true;
      D.api('POST', '/api/feedback', { rating: rating, text: text.value.trim() }).then(thank, function (e) {
        // Nothing is cleared: the words are still there to send again.
        send.disabled = false;
        $('#fb-note').textContent = e.message;
      });
    });
    function thank() {
      thanks.hidden = false;
      setTimeout(function () {
        thanks.hidden = true;
        panel.hidden = true;
        tab.setAttribute('aria-expanded', 'false');
        text.value = '';
        clearStars();       // the next note starts unrated, not at the last one's stars
        paintSend();
      }, 1200);
    }
    $('#fb-copy').addEventListener('click', function () {
      var p = payload();
      var text = 'community_finder feedback\nRating: ' + (p.rating || '-') + '/5\n' + p.text;
      // This said "Copied." before asking whether anything had been, and did
      // nothing at all where navigator.clipboard is absent — the panel told
      // the person their words were on the clipboard and they were not.
      // copyText() is the same path the Share button uses, fallback and all.
      copyText(text).then(function (how) {
        thanks.textContent = how === 'copied' ? 'Copied.' : 'Could not copy — select the text and copy it.';
        thanks.hidden = false;
        setTimeout(function () { thanks.hidden = true; thanks.textContent = 'Thank you.'; }, 1600);
      });
    });
  }

  // ---------- the network going away ----------
  /**
   * With the worker installed the app itself keeps working offline — the
   * listings are in the bundle and what you saved is on the device. What
   * stops working is every link out of it, which is most of the point of a
   * first step. So this says that, rather than a bare "you are offline" over
   * an app that is plainly still running.
   *
   * It informs and never blocks. navigator.onLine is false behind some
   * captive portals and true on others, so a disabled "Open the page" button
   * would be wrong about as often as it was right — and a tap costs the
   * person nothing when signal has come back a second before.
   */
  function wireOffline() {
    function paint() {
      var off = navigator.onLine === false;
      // There used to be a documentElement.classList.toggle('is-offline')
      // here. Nothing in the stylesheet has ever matched it, and nothing
      // read it: the banner below is the whole of what offline looks like.
      var bar = $('#offline-warn');
      if (!off) {
        if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
        return;
      }
      if (bar) return;
      var m = $('#main');
      if (!m) return;
      bar = el('p', { id: 'offline-warn', class: 'storage-warn offline-warn', role: 'status',
        text: 'You are offline. Everything here still works — but the links out to each group will not until you are back.' });
      m.insertBefore(bar, m.firstChild);
    }
    window.addEventListener('online', paint);
    window.addEventListener('offline', paint);
    paint();
  }

  /** Build a throwaway session around one listing. False if the id is unknown. */
  function seedFromLink(id) {
    if (!id) return false;
    var org = null;
    FYC.allOrgs().forEach(function (o) { if (o.id === id) org = o; });
    if (!org) return false;
    session = I.blankState();
    session.city = org.cityName;
    session.answers.city = org.cityName;
    (org.interests || []).slice(0, 3).forEach(function (i) { session.interests[i] = 1; });
    browsePick = org.id;
    finish(false);
    return true;
  }

  // ---------- boot ----------
  function init() {
    wireTheme();
    // The bar lies over the picture until you scroll, then takes a ground.
    var ground = function () { document.body.classList.toggle('scrolled', window.scrollY > 24); };
    window.addEventListener('scroll', ground, { passive: true });
    ground();
    wireFeedback();
    wireOffline();
    paintPlanCount();

    $('#tab-find').addEventListener('click', function () { showTab('find'); });
    $('#tab-plan').addEventListener('click', function () { showTab('plan'); });
    $('#tab-you').addEventListener('click', function () { showTab('you'); });

    window.FYC_VIEWS = { plan: renderPlan, you: renderYou };
    // What buddies.js needs of the Saved list, and nothing more: read it,
    // add a place to it, find a place in the dataset, repaint the tab.
    window.FYC_PLAN = {
      items: function () { return plan.slice(); },
      add: addToPlan,
      live: liveOrg,
      heroArt: heroArt,
      paintCount: paintPlanCount,
      showTab: showTab,
      profile: function () { return load(KEY.profile, null); }
    };

    document.addEventListener('keydown', intakeKeys);
    // A saved place's steps sit in a closed row, which would print as its
    // name alone: open every row for the printout, then put them back.
    var printed = [];
    window.addEventListener('beforeprint', function () {
      printed = $$('#plan-body details.cell-fold:not([open])');
      printed.forEach(function (d) { d.open = true; });
    });
    window.addEventListener('afterprint', function () {
      printed.forEach(function (d) { d.open = false; });
      printed = [];
    });
    window.addEventListener('popstate', onPop);
    D.wireTablist(document.querySelector('.tabs'));

    // Under the breakpoint the detail pane is a whole screen, reached by
    // choosing a row. Escape is how you leave a screen like that; the back
    // arrow was the only way out.
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (document.querySelector('dialog[open]') || $('#view-find').hidden) return;
      var open = document.querySelector('.browse.on-detail');
      if (!open) return;
      var back = open.querySelector('.back-btn');
      if (back) { e.preventDefault(); back.click(); }
    });

    resumeSession();
    // "Change answers" from the results list is a request to be back in the
    // form, so it clears the escape the same way Back does.
    var wasEarly = !!session.early;
    // A link to one listing has to open that listing, including on a first
    // visit with no answers given. The id names a city and a set of
    // interests, which is enough of a profile to rank its neighbours around
    // it — so the link lands on the thing it pointed at, with somewhere to
    // go next, rather than on question one.
    //
    // Answers already given win: following a link should show that group
    // among your own results, not replace them. The seeded session is never
    // saved, so a half-finished intake is still there on the next load.
    if ((I.done(session) || wasEarly) && session.city) finish(false);
    else if (!seedFromLink(urlOrg())) paintIntake();

    // Gated on the button being available rather than on there being no
    // backend: social.js assigns FYC_SHOW when it parses, before it has
    // asked anyone whether they are signed in, so "is there a backend" is
    // not a question this can answer yet. Circles and Inbox stay hidden
    // until an account exists, and social.js reopens those itself.
    var last = openAt();
    var btn = tabButton(last);
    if (last !== 'find' && btn && !btn.hidden) showTab(last);
    booted = true;
    tickAtMidnight();
  }

  /**
   * "In 3 days" is true today and wrong tomorrow. An app left open overnight
   * (the Mac app is, for days) redraws what is on screen when the date turns,
   * and when it comes back to the front on a later day.
   */
  var drawnOn = new Date().toDateString();
  function redrawDated() {
    var today = new Date().toDateString();
    if (today === drawnOn) return;
    drawnOn = today;
    if (!$('#view-plan').hidden) renderPlan();
    var p = load(KEY.profile, null);
    if (!$('#results').hidden && p && knobsFor) showResults(knobsFor);
  }
  function tickAtMidnight() {
    var now = new Date();
    var next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
    setTimeout(function () { redrawDated(); tickAtMidnight(); }, Math.min(next - now, 6 * 3600 * 1000));
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) redrawDated(); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
