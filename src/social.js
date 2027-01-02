/* community_finder — accounts, people and messages.
 *
 * Only active when a backend is present. Served statically (GitHub Pages) the
 * app runs exactly as before, with no account and no network calls.
 */
(function () {
  'use strict';
  var FYC = window.FYC;

  var S = { user: null, online: false, people: [], threads: [], openThread: null, poll: null };

  // ---------- small helpers ----------
  // All of these were a local copy, deliberately, so this file depended on
  // no other feature file. It still does not: dom.js is shared the way
  // core.js and art.js already are, and the copies had drifted apart.
  var D = window.FYC_DOM;
  // Which view is current. See FYC_DOM.turnstile.
  var views = D.turnstile();
  var el = D.el, svg = D.svg, $ = D.$, api = D.api, label = D.label, ago = D.ago;
  // Written out by hand in six places in this file before they lived in dom.js.
  var errLine = D.errLine, showErr = D.showErr, guard = D.guard;

  // ---------- the sign-in gate ----------
  // interestPicker() and pickedInterests() stood here: a thirty-two-pill
  // chooser and the function that read it. Nothing has called either since
  // the sign-up wall came down and the front door went to three fields — the
  // city and the interests come from the answers already given to the finder.
  // Twenty-nine lines of a screen that no longer exists.

  /**
   * Show, beside a password. Until an address is confirmed there is no reset,
   * so a typo in a new password is an account you cannot get back into. It is
   * a choice, made each time; the form goes back to dots when it is sent.
   */
  function peekButton(pass) {
    var peek = el('button', { class: 'linkish pw-peek', type: 'button', 'aria-pressed': 'false',
      'aria-label': 'Show password', onclick: function () {
        var on = pass.type === 'password';
        pass.type = on ? 'text' : 'password';
        peek.setAttribute('aria-pressed', on ? 'true' : 'false');
        peek.textContent = on ? 'Hide' : 'Show';
      } }, ['Show']);
    return peek;
  }

  /**
   * One labelled field with its rule underneath, where it stays put while
   * you type. A placeholder carried the rule before, and went with the first
   * letter. What is wrong with an answer is said in the same place.
   */
  function authField(name, input, rule, extra) {
    var note = el('span', { class: 'field-note', id: input.id + '-note', text: rule || '' });
    note.hidden = !rule;
    input.setAttribute('aria-describedby', note.id);
    var node = el('div', { class: 'field' }, [
      el('label', { class: 'field-name', for: input.id, text: name }), extra || input, note]);
    function say(text) {
      note.textContent = text || rule || '';
      note.hidden = !note.textContent;
      note.classList.toggle('bad', !!text);
      if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    input.addEventListener('input', function () { if (input.hasAttribute('aria-invalid')) say(''); });
    return { node: node, input: input, say: say };
  }

  /** Asking for a reset link. The answer is the same whether or not anyone
   *  has that address, and the wording has to be too. */
  function forgotCard(opts) {
    var err = errLine();
    var email = el('input', { type: 'email', id: 'fg-email', required: true, autocomplete: 'email', placeholder: 'you@example.com' });
    var back = el('button', { class: 'linkish', type: 'button', onclick: function () {
      var next = authCard(Object.assign({}, opts, { mode: 'login' }));
      form.parentNode.replaceChild(next, form);
      next.querySelector('#au-user').focus();
    } }, ['Back to sign in']);
    var form = el('form', { class: 'card auth-card', onsubmit: async function (e) {
      e.preventDefault();
      err.hidden = true;
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await api('POST', '/api/reset', { email: email.value.trim() });
        Array.prototype.forEach.call(form.querySelectorAll('.fg-ask'), function (n) { n.remove(); });
        form.insertBefore(el('p', { class: 'hint', role: 'status',
          text: 'If an account has confirmed that address, a link is on its way. It works once, for an hour. Look in spam too.' }), err);
        back.focus();
      } catch (e2) { showErr(err, e2); btn.disabled = false; }
    } }, [
      el('h2', { class: 'gate-head', text: 'Reset your password' }),
      el('p', { class: 'auth-lead fg-ask', text: 'Enter the email address you confirmed, and we will send you a link.' }),
      el('label', { class: 'field fg-ask' }, [el('span', { text: 'Email' }), email]),
      err,
      el('button', { class: 'btn auth-go fg-ask', type: 'submit' }, ['Send a link']),
      el('p', { class: 'auth-foot' }, [back])
    ]);
    return form;
  }

  /** Where the link in that email lands: one field, in a sheet. */
  function resetSheet(token) {
    var err = errLine();
    var pass = el('input', { type: 'password', id: 'rs-pass', required: true, minlength: '8',
      autocomplete: 'new-password', placeholder: 'at least 8 characters' });
    var form = el('form', { onsubmit: async function (e) {
      e.preventDefault();
      err.hidden = true;
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await api('POST', '/api/reset/finish', { token: token, password: pass.value });
        // Signed in now, perhaps as someone else: start clean.
        location.replace('/?tab=you');
      } catch (e2) { showErr(err, e2); btn.disabled = false; }
    } }, [
      el('label', { class: 'field' }, [el('span', { text: 'New password' }),
        el('span', { class: 'pw-wrap' }, [pass, peekButton(pass)])]),
      el('p', { class: 'hint', text: 'This signs you out everywhere else.' }),
      err,
      el('div', { class: 'actions' }, [el('button', { class: 'btn', type: 'submit' }, ['Save password'])])
    ]);
    var dlg = el('dialog', { class: 'sheet', 'aria-labelledby': 'rs-title' }, [
      el('span', { class: 'grabber', 'aria-hidden': 'true' }),
      el('div', { class: 'sheet-top' }, [
        el('h3', { id: 'rs-title', text: 'Set a new password' }),
        el('button', { class: 'linkish', type: 'button', onclick: function () { dlg.close(); } }, ['Cancel'])
      ]),
      el('div', { class: 'sheet-body' }, [form])
    ]);
    dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    pass.focus();
  }

  /**
   * The whole of making an account: a username to sign in with, a password,
   * an email and whether you are eighteen. Everything that makes someone a
   * member comes after, one screen at a time (joining.js).
   *
   * This used to be a wall across the front door, and it asked for a display
   * name, a city, two sentences about yourself and a pick from thirty-two
   * interests before showing a single thing the app does — for a finder that
   * runs entirely in the browser and needs no account at all. Everything
   * past those here is either already known or not needed yet:
   * the city and the interests are the answers just given to the finder and
   * go up silently, and the name people see comes from LinkedIn.
   *
   * @param {{mode?:string, lead?:string, onDone?:Function}} opts
   *   mode  'signup' (default, unless you have just signed out) or 'login'
   *   lead  one sentence saying why an account is being asked for here
   *   onDone called once there is a signed-in user
   */
  function authCard(opts) {
    opts = opts || {};
    var signup = (opts.mode || (S.left ? 'login' : 'signup')) !== 'login';
    var err = errLine();

    // What the finder already knows. Nothing is asked for twice.
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('fyc.profile.v1') || 'null'); } catch (e) { saved = null; }
    var knownCity = (saved && saved.location || '').trim();
    var knownInterests = (saved && saved.interests || []).map(function (id) {
      return { id: id, visible: true };
    });

    var user = el('input', { type: 'text', id: 'au-user', name: 'username', required: true,
      autocomplete: 'username', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
    user.value = opts.username || '';
    var pass = el('input', { type: 'password', id: 'au-pass', name: 'password', required: true,
      autocomplete: signup ? 'new-password' : 'current-password' });
    var email = el('input', { type: 'email', id: 'au-email', name: 'email', required: true, autocomplete: 'email' });
    var age = el('input', { type: 'checkbox', id: 'au-age', required: true });
    var peek = peekButton(pass);

    var fUser = authField('Username', user, signup
      ? 'For signing in. Nobody else sees it.' : '');
    var fPass = authField('Password', pass, signup ? 'At least 8 characters.' : '',
      el('span', { class: 'pw-wrap' }, [pass, peek]));
    var fEmail = authField('Email', email,
      'We send one link to check it is yours. Kept private.');
    var ageErr = errLine();
    age.setAttribute('aria-describedby', ageErr.id = 'au-age-note');
    age.addEventListener('change', function () { ageErr.hidden = true; });

    /** Everything wrong is said at once, beside what it is about; the first
     *  one gets the cursor. The server checks all of it again. */
    function complete() {
      var bad = [];
      function need(ok, field, text) { if (!ok) { field.say(text); bad.push(field.input); } }
      var name = user.value.trim().toLowerCase();
      if (signup) {
        need(/^[a-z0-9_]{3,20}$/.test(name), fUser, !name ? 'Choose a username.'
          : name.length < 3 || name.length > 20 ? 'Use 3 to 20 characters.'
            : 'Use only letters, numbers and underscores.');
        need(pass.value.length >= 8, fPass, 'Use at least 8 characters.');
        need(email.value.trim() && email.validity.valid, fEmail, email.value.trim() ? 'That does not look like an email address.' : 'Enter your email.');
        if (!age.checked) {
          showErr(ageErr, 'You need to be 18 or over to have an account.');
          bad.push(age);
        }
      } else {
        need(name, fUser, 'Enter your username.');
        need(pass.value, fPass, 'Enter your password.');
      }
      if (bad.length) bad[0].focus();
      return !bad.length;
    }

    function swapTo(mode) {
      var next = authCard(Object.assign({}, opts, { mode: mode, username: user.value }));
      form.parentNode.replaceChild(next, form);
      next.querySelector('.seg-btn[aria-pressed="true"]').focus();
    }
    function side(mode, text) {
      var on = (mode === 'signup') === signup;
      return el('button', { class: 'seg-btn', type: 'button', 'aria-pressed': on ? 'true' : 'false',
        onclick: function () { if (!on) swapTo(mode); } }, [text]);
    }

    var form = el('form', { class: 'card auth-card', novalidate: true,
      'aria-label': signup ? 'Create account' : 'Sign in', onsubmit: async function (e) {
      e.preventDefault();
      err.hidden = true;
      if (!complete()) return;
      if (pass.type !== 'password') peek.click();
      var payload = { username: user.value.trim().toLowerCase(), password: pass.value };
      if (signup) {
        payload.ageOk = age.checked;
        payload.display = payload.username;
        if (knownCity) payload.city = knownCity;
        if (knownInterests.length) payload.interests = knownInterests;
      }
      var btn = form.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = signup ? 'Creating your account\u2026' : 'Signing in\u2026';
      try {
        var out = await api('POST', signup ? '/api/signup' : '/api/login', payload);
        S.user = out.user;
        S.left = false;
        S.mailErr = '';
        if (signup && email.value.trim()) {
          // The account exists by now, so an email that will not go is
          // something to say on You, never a sign-up that failed.
          try { await api('POST', '/api/email', { email: email.value.trim() }); }
          catch (e3) { S.mailErr = e3.message; }
          try { S.user = (await api('GET', '/api/me')).user || S.user; } catch (e4) { /* the next load has it */ }
        }
        paintAccountTabs();
        refreshCounts();
        if (opts.onDone) opts.onDone(S.user);
        // The first joining screen says where the link went. Only a failure
        // needs saying here.
        if (signup && S.mailErr) sayAbove(el('div', { class: 'notice' }, [
          el('b', { text: 'Your account is ready, but the email did not send. ' }), S.mailErr + ' You can send it again below.']));
      } catch (e2) {
        if (signup && /^That username/.test(e2.message)) { fUser.say(e2.message + ' Try another.'); user.focus(); }
        else showErr(err, e2);
        btn.disabled = false;
        btn.textContent = signup ? 'Create account' : 'Sign in';
      }
    } }, [
      el('div', { class: 'seg auth-seg', role: 'group', 'aria-label': 'New here, or already have an account' },
        [side('signup', 'Create account'), side('login', 'Sign in')]),
      signup && opts.lead ? el('p', { class: 'auth-lead', text: opts.lead }) : null,
      fUser.node,
      fPass.node,
      signup ? fEmail.node : null,
      signup ? el('label', { class: 'check' }, [age, el('span', { text: 'I am 18 or over' })]) : null,
      signup ? ageErr : null,
      err,
      el('button', { class: 'btn auth-go', type: 'submit' }, [signup ? 'Create account' : 'Sign in']),
      // These two go up without being asked for, so it is said here.
      signup && (knownCity || knownInterests.length) ? el('p', { class: 'auth-foot', text:
        'Your city and interests are filled in from the answers you already gave. You can change them any time.' }) : null,
      signup ? null : el('p', { class: 'auth-foot' }, [el('button', { class: 'linkish', type: 'button', onclick: function () {
        var next = forgotCard(opts);
        form.parentNode.replaceChild(next, form);
        next.querySelector('#fg-email').focus();
      } }, ['Forgot your password?'])])
    ]);
    return form;
  }

  /** One notice above whichever view is open, until the next tab; null
   *  takes it down, as signing out does, since it can hold an address. */
  function sayAbove(banner) {
    var main = document.querySelector('main'), tabs = document.querySelector('.tabs');
    Array.prototype.forEach.call(document.querySelectorAll('.link-note'), function (n) { n.remove(); });
    if (!banner) return;
    var said = el('div', { class: 'wrap link-note', role: 'status' }, [banner]);
    if (main) main.insertBefore(said, main.firstChild);
    if (tabs) tabs.addEventListener('click', function () { said.remove(); }, { once: true });
  }

  /** Nothing covers the app any more; this only ever puts it back. */
  function closeGate() {
    $('#auth-gate').hidden = true;
    $('main').hidden = false;
    $('.tabs').hidden = false;
    paintAccountTabs();
    refreshCounts();
  }

  // ---------- tabs ----------
  function paintAccountTabs() {
    // People shows for anyone once there is a server to talk to — circles
    // are the only way to find out circles exist, and they are where an
    // account is asked for. Chats and Everyone need one, so the bar at the
    // top of People offers them only when signed in. Signed out, the inbox's
    // half of the dot goes too.
    if (!S.user) D.flag('people-dot', 'msgs', 0);
    if (window.FYC_CIRCLES) window.FYC_CIRCLES.enable(S);
    if (window.FYC_BUDDIES) window.FYC_BUDDIES.enable(S);
  }

  /** Signed in and finished joining: the server refuses everything about
   *  other people until then, so nothing here asks for it. */
  function member() { return !!(S.user && S.user.joined); }

  /** Joining finished (or an answer changed who you are): every screen that
   *  holds a copy of you gets the new one. */
  function setUser(u) {
    S.user = u;
    paintAccountTabs();
    refreshCounts();
  }

  /** Where an account alone is not enough: the joining screens. */
  function joinCard(lead, onDone) {
    return window.FYC_JOINING.card({ lead: lead, onDone: onDone });
  }

  async function refreshCounts() {
    if (!member()) return;
    try {
      var r = await api('GET', '/api/requests');
      var n = r.incoming.length;
      // A dot shared with circles.js, not a number. A missing dot is no
      // reason to skip the circles refresh below, so flag() just says false.
      D.flag('people-dot', 'msgs', n);
      if (window.FYC_CIRCLES) window.FYC_CIRCLES.refreshBadge();
      if (window.FYC_BUDDIES) window.FYC_BUDDIES.refresh();
    } catch (e) { /* offline */ }
  }

  // ---------- the alignment graph ----------

  /** A small spring/repulsion layout. Deterministic: same data, same picture. */
  function layout(nodes, links, w, h, steps) {
    var byId = {};
    nodes.forEach(function (n, i) {
      // Seeded placement on a circle so the result does not jump around.
      var a = (i / nodes.length) * Math.PI * 2;
      n.x = w / 2 + Math.cos(a) * (n.kind === 'me' ? 0 : n.kind === 'interest' ? w * 0.18 : w * 0.34);
      n.y = h / 2 + Math.sin(a) * (n.kind === 'me' ? 0 : n.kind === 'interest' ? h * 0.18 : h * 0.34);
      byId[n.id] = n;
    });

    for (var s = 0; s < steps; s++) {
      var cool = 1 - s / steps;
      // repulsion
      for (var i = 0; i < nodes.length; i++) {
        for (var j = i + 1; j < nodes.length; j++) {
          var a1 = nodes[i], b1 = nodes[j];
          var dx = b1.x - a1.x, dy = b1.y - a1.y;
          var d2 = dx * dx + dy * dy || 0.01;
          var f = 9000 / d2;
          var d = Math.sqrt(d2);
          var fx = (dx / d) * f * cool, fy = (dy / d) * f * cool;
          a1.x -= fx; a1.y -= fy; b1.x += fx; b1.y += fy;
        }
      }
      // springs
      links.forEach(function (l) {
        var a2 = byId[l.source], b2 = byId[l.target];
        if (!a2 || !b2) return;
        var dx = b2.x - a2.x, dy = b2.y - a2.y;
        var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        var rest = l.value === 2 ? 110 : 150;
        var f = (d - rest) * 0.04 * cool;
        var fx = (dx / d) * f, fy = (dy / d) * f;
        a2.x += fx; a2.y += fy; b2.x -= fx; b2.y -= fy;
      });
      nodes.forEach(function (n) {
        if (n.kind === 'me') { n.x += (w / 2 - n.x) * 0.25; n.y += (h / 2 - n.y) * 0.25; }
      });
    }

    // Scale the finished layout to fill the canvas. Without this the graph
    // sits in a small clump in the middle and the labels collide.
    var pad = { x: 70, y: 34 };
    var xs = nodes.map(function (n) { return n.x; });
    var ys = nodes.map(function (n) { return n.y; });
    var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    var minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    var sx = (w - pad.x * 2) / Math.max(1, maxX - minX);
    var sy = (h - pad.y * 2) / Math.max(1, maxY - minY);
    var k = Math.min(sx, sy);
    var offX = (w - (maxX - minX) * k) / 2 - minX * k;
    var offY = (h - (maxY - minY) * k) / 2 - minY * k;
    nodes.forEach(function (n) { n.x = n.x * k + offX; n.y = n.y * k + offY; });
    return byId;
  }

  function graphSvg(data, onPick) {
    var w = 640, h = 420;
    var nodes = data.nodes.map(function (n) { return Object.assign({}, n); });
    var byId = layout(nodes, data.links, w, h, 260);

    var kids = [];
    data.links.forEach(function (l) {
      var a = byId[l.source], b = byId[l.target];
      if (!a || !b) return;
      kids.push(svg('line', {
        x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1),
        class: 'glink' + (l.value === 2 ? ' strong' : '')
      }));
    });

    nodes.forEach(function (n) {
      var r = n.kind === 'me' ? 15 : n.kind === 'interest' ? 7 : 11 + Math.min(6, n.shared || 0);
      // 'g' prefix so graph nodes never collide with the .person cards below.
      var g = svg('g', { class: 'gnode g' + n.kind + (n.canDirect ? ' gdirect' : ''), tabindex: n.kind === 'person' ? '0' : null });
      g.appendChild(svg('circle', { cx: n.x.toFixed(1), cy: n.y.toFixed(1), r: r }));
      var text = n.kind === 'interest' ? label(n.label).split(' & ')[0] : n.label;
      g.appendChild(svg('text', {
        x: n.x.toFixed(1), y: (n.y + r + 13).toFixed(1), 'text-anchor': 'middle',
        class: 'glabel', text: text
      }));
      if (n.kind === 'person' && onPick) {
        g.addEventListener('click', function () { onPick(n); });
        g.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(n); }
        });
      }
      kids.push(g);
    });

    return svg('svg', {
      viewBox: '0 0 ' + w + ' ' + h, class: 'graph', role: 'img',
      'aria-label': 'People you share interests with, linked through the interests you have in common'
    }, kids);
  }

  // ---------- People ----------
  function loading(text) {
    // Swapping a panel for a spinner said nothing at all to a screen
    // reader; role=status reads the line out as the panel changes.
    return el('div', { class: 'card loading', role: 'status' }, [
      el('span', { class: 'spinner', 'aria-hidden': 'true' }),
      el('span', { text: text })
    ]);
  }

  async function renderPeople() {
    // The one view in this file with no ticket. Toggling People → Chats →
    // People faster than the two requests come back left two runs in flight,
    // and both painted: every person twice, with duplicate person-N ids, so
    // the graph's jump-to-card landed on whichever copy came first.
    var mine = views.take();
    var host = $('#people-body');
    function reset() { host.innerHTML = ''; var bar = segBar('people'); if (bar) host.appendChild(bar); }
    reset();
    host.appendChild(loading('Looking…'));

    var data, graph;
    try {
      // Independent of each other.
      var both = await Promise.all([api('GET', '/api/people'), api('GET', '/api/graph')]);
      data = both[0];
      graph = both[1];
    }
    catch (e) {
      if (!views.current(mine)) return;
      reset();
      host.appendChild(el('p', { class: 'err', role: 'alert', text: e.message }));
      return;
    }
    if (!views.current(mine)) return;
    reset();
    S.people = data.people;

    // What you have left to start with, said before you write anything.
    var full = data.talking >= data.maxTalking;
    host.appendChild(el('p', { class: 'hint room', text: full
      ? 'You have ' + data.talking + ' conversations open, which is the most at once. Close one in Chats to start another.'
      : data.introsLeft ? data.introsLeft + (data.introsLeft === 1 ? ' introduction' : ' introductions') + ' left this week. A few, so each one counts.'
        : 'No introductions left this week. Give the ones you sent a few days.' }));

    // The overlap picture is a nice thing to look at once, not something to
    // scroll past every time. Folded away; the list is the page.
    if (graph && graph.nodes.filter(function (n) { return n.kind === 'person'; }).length) {
      var fold = el('details', { class: 'fold' }, [
        el('summary', { text: 'How you overlap' })
      ]);
      // Drawn when it is opened, not before. The layout is 260 iterations of
      // an all-pairs repulsion loop — at forty people and thirty-two
      // interests, something like 650,000 inner steps on the main thread,
      // before a single card painted, for a fold most people never open. It
      // is deterministic, so building it later is the same picture.
      fold.addEventListener('toggle', function () {
        if (!fold.open || fold.dataset.drawn) return;
        fold.dataset.drawn = '1';
        fold.appendChild(graphSvg(graph, function (n) {
          var card = document.getElementById('person-' + n.userId);
          if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('flash'); setTimeout(function () { card.classList.remove('flash'); }, 1200); }
        }));
      });
      host.appendChild(fold);
    }

    if (!S.people.length) {
      host.appendChild(el('div', { class: 'card empty' }, [
        sceneFor('welcome'),
        el('h2', { text: 'Nobody yet.' })
      ].concat(nobodyYet())));
      return;
    }

    S.people.forEach(function (p) {
      var c = p.connection;
      var statusText = !c ? null
        : c.status === 'pending' ? (c.mine ? 'Introduction sent — waiting for a reply' : 'They have sent you an introduction')
        : c.status === 'accepted' ? 'You are connected'
        : p.canIntroduce ? null
        : c.status === 'closed' ? 'Your conversation closed'
        : c.status === 'expired' ? (c.mine ? 'Your introduction closed without an answer' : 'Their introduction closed before you answered')
        : 'Not connected';

      var direct = p.canIntroduce && p.canDirect;
      var hello = el('div', { class: 'hello', hidden: true });
      var err = errLine();

      var card = el('article', { class: 'card person', id: 'person-' + p.id }, [
        el('div', { class: 'person-top' }, [
          faceFor('person-' + p.id),
          el('h3', { text: p.display }),
          el('span', { class: 'badge', text: p.shared + ' shared' })
        ]),
        el('p', { class: 'where', text: [p.city, 'active ' + ago(p.lastSeen)].filter(Boolean).join(' · ') }),
        window.FYC_JOINING.answers(p.answers),
        el('div', { class: 'badges' }, p.interests.slice(0, 6).map(function (i) {
          var A = art();
          return el('span', { class: 'badge' }, [
            A ? A.pictogram(i) : null, el('span', { text: label(i) })
          ]);
        })),
        statusText ? el('p', { class: 'hint', text: statusText }) : null,
        hello, err,
        el('div', { class: 'actions' }, [
          p.canIntroduce && !full && data.introsLeft ? el('button', { class: 'btn sm', type: 'button', onclick: function (ev) {
            ev.currentTarget.hidden = true;
            helloForm(hello, p, direct, data.introMin);
          } }, ['Say hello']) : null,
          // Block and report are safety valves, not things you do to five
          // people a day. One button per card, and these as quiet text.
          el('span', { class: 'quiet-acts' }, [
            el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
              if (!confirm('Block ' + p.display + '? They will disappear from your results and cannot contact you.')) return;
              await api('POST', '/api/blocks', { userId: p.id });
              renderPeople();
            }) }, ['Block']),
            el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
              var reason = prompt('What is the problem? (harassment, spam, fake profile, other)');
              if (!reason) return;
              await api('POST', '/api/reports', { userId: p.id, reason: reason });
              alert('Reported, and they are now blocked.');
              renderPeople();
            }) }, ['Report'])
          ])
        ])
      ]);
      host.appendChild(card);
    });
  }

  /** Why Everyone is empty, and the way on. People are found through shared
   *  interests, so an account with none finds nobody, ever: those come from
   *  the questions on Explore, which someone may have skipped. */
  function nobodyYet() {
    var mine = S.user.interests || [];
    if (mine.some(function (i) { return i.visible !== false; })) {
      return [el('p', { text: 'Nobody near you shares your interests yet. Circles might have room.' })];
    }
    if (mine.length) return [el('p', { text: 'Your interests are all hidden. Show a few on the You tab.' })];
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('fyc.profile.v1') || 'null'); } catch (e) { saved = null; }
    var known = (saved && saved.interests || []).map(function (id) { return { id: id, visible: true }; });
    var err = errLine();
    return [
      el('p', { text: known.length ? 'People are found through shared interests. Use the ones from your answers on Explore?'
        : 'People are found through shared interests. Answer the few questions on Explore, then come back.' }),
      err,
      el('div', { class: 'actions' }, [known.length
        ? el('button', { class: 'btn', type: 'button', onclick: guard(err, async function () {
            S.user = (await api('PATCH', '/api/me', { interests: known })).user;
            renderPeople();
          }) }, ['Use them'])
        : el('button', { class: 'btn', type: 'button', onclick: function () {
            if (window.FYC_PLAN) window.FYC_PLAN.showTab('find');
          } }, ['Go to Explore'])])
    ];
  }

  /** Saying hello: pick the line of theirs you are replying to, then reply. */
  function helloForm(host, p, direct, min) {
    var about = p.answers ? null : '';
    var err = errLine();
    var text = el('textarea', { class: 'intro-box', rows: '4', maxlength: direct ? '2000' : '300',
      'aria-label': 'Your introduction to ' + p.display });
    var count = el('span', { class: 'field-note' });
    function paint() {
      var n = text.value.trim().length;
      count.textContent = n < min ? (min - n) + ' more characters to go' : 'Good length';
    }
    text.addEventListener('input', paint);
    paint();
    var quotes = el('div', { class: 'quotes', role: 'group', 'aria-label': 'What are you replying to?' },
      (p.answers ? ['hoping', 'bring'] : []).map(function (id) {
        return el('button', { class: 'choice', type: 'button', 'aria-pressed': 'false', onclick: function (ev) {
          about = id;
          Array.prototype.forEach.call(quotes.children, function (b) { b.setAttribute('aria-pressed', b === ev.currentTarget ? 'true' : 'false'); });
          text.focus();
        } }, [el('span', { text: '“' + p.answers[id] + '”' })]);
      }));
    host.hidden = false;
    [
      p.answers ? el('p', { class: 'hello-ask', text: 'Which of these are you replying to?' }) : null,
      quotes,
      el('label', { class: 'field' }, [el('span', { text: 'What would you say to them?' }), text, count]),
      el('p', { class: 'hint', text: direct ? 'You have a lot in common, so this starts a conversation straight away.'
        : 'They have a week to answer. If they don’t get to it, it closes by itself.' }),
      err,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function (ev) {
          if (about === null) throw new Error('Pick one of their lines first.');
          if (direct) await api('POST', '/api/direct', { toUserId: p.id, body: text.value, about: about || undefined });
          else await api('POST', '/api/requests', { toUserId: p.id, intro: text.value, about: about || undefined });
          host.innerHTML = '';
          var sent = el('p', { class: 'hint', role: 'status', tabindex: '-1', text: direct ? 'Sent. It is in Chats.'
            : 'Sent. You will see it in Chats while it waits.' });
          host.appendChild(sent);
          sent.focus();
        }) }, ['Send'])
      ])
    ].forEach(function (n) { if (n) host.appendChild(n); });
    var first = host.querySelector('.choice') || text;
    first.focus();
  }

  function byDay(ms) { return new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); }
  function introHead(r, where) {
    return el('div', { class: 'who' }, [D.face(where === 'to' ? r.to_id : r.from_id), el('h3', { class: 'who-name', text: r.other_name })]);
  }

  // ---------- Messages ----------
  async function renderMessages() {
    var mine = views.take();
    var host = $('#messages-body');
    function reset() { host.innerHTML = ''; var bar = segBar('chats'); if (bar) host.appendChild(bar); }
    reset();
    host.appendChild(loading('Loading…'));
    stopPolling();

    var reqs, threads;
    try {
      reqs = await api('GET', '/api/requests');
      threads = (await api('GET', '/api/threads')).threads;
    } catch (e) {
      if (!views.current(mine)) return;
      reset();
      host.appendChild(el('p', { class: 'err', role: 'alert', text: e.message }));
      return;
    }
    if (!views.current(mine)) return;
    reset();
    S.threads = threads;

    if (reqs.incoming.length) {
      host.appendChild(el('div', { class: 'results-head' }, [
        el('h2', { text: 'Introductions' })
      ]));
      reqs.incoming.forEach(function (r) {
        // Three answers to an introduction, none of which used to say
        // anything when the request failed: the card simply stayed where it
        // was, which is also what it does when nothing is wrong.
        var reqErr = errLine();
        host.appendChild(el('article', { class: 'card' }, [
          introHead(r, 'from'),
          el('p', { class: 'where', text: [r.other_city, ago(r.created_at)].filter(Boolean).join(' · ') }),
          r.about_text ? el('p', { class: 'quoted', text: 'You wrote: “' + r.about_text + '”' }) : null,
          el('p', { class: 'intro-text', text: r.intro }),
          el('p', { class: 'hint', text: 'Answer by ' + byDay(r.answer_by) + '. After that it closes by itself.' }),
          reqErr,
          el('div', { class: 'actions' }, [
            el('button', { class: 'btn sm', type: 'button', onclick: guard(reqErr, async function () {
              await api('POST', '/api/requests/' + r.id + '/accept');
              renderMessages(); refreshCounts();
            }) }, ['Talk to them']),
            el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(reqErr, async function () {
              await api('POST', '/api/requests/' + r.id + '/decline');
              renderMessages(); refreshCounts();
            }) }, ['Pass']),
            el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(reqErr, async function () {
              await api('POST', '/api/blocks', { userId: r.from_id });
              renderMessages(); refreshCounts();
            }) }, ['Block'])
          ])
        ]));
      });
    }

    if (reqs.outgoing.length) {
      host.appendChild(el('div', { class: 'results-head' }, [el('h2', { text: 'Waiting on a reply' })]));
      reqs.outgoing.forEach(function (r) {
        host.appendChild(el('article', { class: 'card' }, [
          introHead(r, 'to'),
          el('p', { class: 'where', text: 'Sent ' + ago(r.created_at) + '. Open until ' + byDay(r.answer_by) + '.' }),
          el('p', { class: 'intro-text', text: r.intro })
        ]));
      });
    }
    reqs.unanswered.forEach(function (r) {
      host.appendChild(el('article', { class: 'card quiet' }, [
        introHead(r, 'to'),
        el('p', { class: 'hint', text: r.other_name + ' did not get to your introduction, so it has closed. People get busy. It is not about you.' })
      ]));
    });

    if (reqs.incoming.length || reqs.outgoing.length) {
      host.appendChild(el('div', { class: 'results-head' }, [el('h2', { text: 'Conversations' })]));
    }
    if (!threads.length) {
      host.appendChild(el('div', { class: 'card empty' }, [
        sceneFor('inbox'),
        el('h2', { text: 'No conversations yet.' }),
        el('p', { text: 'Say hello to someone under People.' })
      ]));
      return;
    }

    host.appendChild(el('p', { class: 'hint room', text: reqs.talking + ' of ' + reqs.maxTalking + ' open, counting introductions you are waiting on.' }));
    threads.forEach(function (t) {
      host.appendChild(el('article', {
        // Same as a circle card: the button is named for the person, and the
        // last message, the time and the unread count stay as content rather
        // than being read out as part of its name.
        class: 'card thread' + (t.closed ? ' quiet' : ''), role: 'button', tabindex: '0',
        'aria-label': 'Conversation with ' + t.other_name,
        onclick: function () { openThread(t); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openThread(t); } }
      }, [
        el('div', { class: 'who' }, [
          faceFor('person-' + (t.other_id || t.other_name)),
          el('h3', { class: 'who-name', text: t.other_name })
        ]),
        el('p', { class: 'where', text: [t.other_city, t.closed ? 'closed' : t.last_at ? ago(t.last_at) : 'no messages yet'].filter(Boolean).join(' · ') }),
        t.last_body ? el('p', { class: 'blurb', text: t.last_body }) : null
      ]));
    });
  }

  /* The drawn half, guarded: a missing drawing is null and el() drops it. */
  function art() { return window.FYC_ART || null; }
  function faceFor(id) { return D.face(String(id).replace('person-', '')); }
  function sceneFor(n) { var A = art(); return A ? A.scene(n) : null; }

  function stopPolling() {
    // D.every returns its own canceller rather than a numeric id.
    if (S.poll) { S.poll(); S.poll = null; }
  }

  /** The thirty-second unread count, which only means anything signed in. */
  function stopCounts() {
    if (S.counts) { S.counts(); S.counts = null; }
  }

  async function openThread(t) {
    var mine = views.take();
    stopPolling();
    S.openThread = t;
    var host = $('#messages-body');
    host.innerHTML = '';

    // role="log" carries aria-live="polite": a reply arriving on the 5s poll
    // was appended silently, so the only way to find out somebody had written
    // back was to go and read the page again.
    // aria-live starts off: the list is in the document before the first
    // fetch, so a region meant for arriving replies read the whole history
    // out as live updates when the thread opened. Switched on after the
    // first pull, when everything that lands really is news.
    var list = el('div', { class: 'msg-list', id: 'msg-list', role: 'log',
      'aria-live': 'off', 'aria-label': 'Messages with ' + t.other_name });
    // Matches the server's cap; the only two textareas in the app that had none.
    // The placeholder is not a name — it is not read by every screen reader
    // and it disappears the moment anything is typed. This is the control the
    // whole screen is for.
    var input = el('textarea', { class: 'msg-input', maxlength: '2000',
      'aria-label': 'Write a message to ' + t.other_name,
      placeholder: 'Write a message…', rows: '2' });
    var err = errLine();
    var lastId = 0;
    var seen = Object.create(null);   // message ids already on screen
    var pulling = false;              // only one request in flight at a time

    // Sending triggers a pull, and so does the 5s timer. Without the guard and
    // the id check, two overlapping pulls share a cursor and render the same
    // message twice.
    // Within a couple of lines of the end counts as being at the end. Same
    // rule as a circle's chat, which solved this and kept the solution to
    // itself: a one-to-one thread yanked you to the bottom on every poll, so
    // reading back through a conversation was interrupted every five seconds
    // by a jump with nothing to explain it and no way back but scrolling.
    function atEnd() {
      return list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    }
    function toEnd(glide) {
      list.scrollTo({ top: list.scrollHeight, behavior: glide ? 'smooth' : 'auto' });
    }
    var toLatest = el('button', {
      class: 'to-latest', type: 'button', hidden: true,
      onclick: function () { toEnd(false); toLatest.hidden = true; }
    }, ['New messages ↓']);
    list.addEventListener('scroll', function () { if (atEnd()) toLatest.hidden = true; });

    async function pull() {
      if (pulling || !views.current(mine)) return;
      pulling = true;
      // Measured before anything is appended, or the new message is already
      // part of the height being measured against.
      var wasAtEnd = atEnd();
      var first = !lastId;
      try {
        var r = await api('GET', '/api/threads/' + t.id + '/messages?since=' + lastId);
        if (!views.current(mine)) return;
        var added = 0;
        r.messages.forEach(function (m) {
          if (seen[m.id]) return;
          seen[m.id] = true;
          lastId = Math.max(lastId, m.id);
          added++;
          list.appendChild(el('div', { class: 'msg ' + (m.sender_id === S.user.id ? 'mine' : 'theirs') }, [
            el('p', { text: m.body }),
            el('span', { class: 'msg-time', text: ago(m.created_at) })
          ]));
        });
        if (added) {
          if (wasAtEnd) { toEnd(!first); toLatest.hidden = true; }
          else toLatest.hidden = false;
        }
        if (first) list.setAttribute('aria-live', 'polite');
      } catch (e) { /* transient */ } finally {
        pulling = false;
      }
    }

    async function send() {
      var text = input.value.trim();
      if (!text) return;
      err.hidden = true;
      try {
        await api('POST', '/api/threads/' + t.id + '/messages', { body: text });
        input.value = '';
        await pull();
        // Saying something is always a reason to be shown the end of it.
        toEnd(false);
        toLatest.hidden = true;
      } catch (e) { showErr(err, e); }
    }

    host.appendChild(el('div', { class: 'results-head' }, [
      el('h2', { text: t.other_name }),
      el('p', { text: t.other_city || '' })
    ]));
    // Block and Report both sit behind a confirm, so a failure that showed
    // nothing left the person certain it had happened — and the conversation
    // still open in front of them.
    host.appendChild(el('div', { class: 'actions' }, [
      el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { stopPolling(); renderMessages(); } }, ['← All conversations']),
      t.closed ? null : el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
        if (!confirm('Close this conversation? ' + t.other_name + ' gets a kind note, with no reason given. You two can start again in a month.')) return;
        await api('POST', '/api/threads/' + t.id + '/close');
        stopPolling(); renderMessages();
      }) }, ['Close it']),
      el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
        if (!confirm('Block ' + t.other_name + '? This ends the conversation.')) return;
        await api('POST', '/api/blocks', { userId: t.other_id });
        stopPolling(); renderMessages();
      }) }, ['Block']),
      el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
        var reason = prompt('What is the problem? (harassment, spam, fake profile, other)');
        if (!reason) return;
        await api('POST', '/api/reports', { userId: t.other_id, reason: reason });
        alert('Reported, and they are now blocked.');
        stopPolling(); renderMessages();
      }) }, ['Report'])
    ]));
    host.appendChild(el('article', { class: 'card' }, [
      el('div', { class: 'chat-wrap' }, [list, toLatest]),
      err,
      t.closed ? el('p', { class: 'notice', text: t.closed_by_me
        ? 'You closed this to make room. ' + t.other_name + ' has been told, kindly. It stays here for two weeks.'
        : t.other_name + ' has closed this conversation to make room for others. People here keep only a few at once, so it is not about you. It stays here for two weeks.' })
      : el('div', { class: 'composer' }, [
        input,
        el('button', { class: 'btn sm', type: 'button', onclick: send }, ['Send'])
      ])
    ]));

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
    });

    await pull();
    if (t.closed) return;                 // nothing more will arrive
    // Backed out of while it was loading: the list this would paint into is
    // already detached, and S.poll belongs to whatever is on screen now.
    if (!views.current(mine)) return;
    stopPolling();
    S.poll = D.every(5000, pull);
  }

  // ---------- profile editing (lives on the You tab) ----------
  function profileCard() {
    // Signed out, this is where the way back in lives. It returned null
    // before, which was fine while a gate covered the app and is a blank
    // half-screen now that nothing does.
    if (!S.user) {
      return el('div', { class: 'auth-page' }, [
        authCard({
          lead: 'For circles, messages and buddies. Exploring places needs no account.',
          onDone: function () {
            if (window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
            window.scrollTo(0, 0);
          }
        })
      ]);
    }
    var u = S.user;
    if (!u.joined) {
      var joining = document.createDocumentFragment();
      joining.appendChild(joinCard('A few short steps, about four minutes, before you meet other members. ' +
        'Exploring places never needs them.', redrawYou));
      dataAndSignOut(u).forEach(function (n) { joining.appendChild(n); });
      return joining;
    }
    var me = D.face(u.id, 'lg');
    var city = el('input', { type: 'text', value: u.city || '', placeholder: 'Your city',
      autocomplete: 'address-level2', autocapitalize: 'words' });
    var disc = el('input', { type: 'checkbox' });
    disc.checked = u.discoverable !== false;
    var saved = el('span', { class: 'copied', hidden: true, text: 'Saved' });

    var rows = el('div', { class: 'vis-list' }, u.interests.map(function (i) {
      var cb = el('input', { type: 'checkbox', 'data-vis': i.id });
      cb.checked = i.visible !== false;
      return el('label', { class: 'vis-row' }, [cb, el('span', { text: label(i.id) })]);
    }));

    var emailInput = el('input', { type: 'email', value: u.email || '', placeholder: 'you@example.com' });
    var emailMsg = el('p', { class: 'hint', hidden: true });
    var emailErr = errLine();
    // A confirmed address can reset the password, so moving it takes the
    // password. Asked for only once the address is being changed.
    var emailPw = el('input', { type: 'password', autocomplete: 'current-password' });
    var emailPwRow = el('label', { class: 'field', hidden: true }, [el('span', { text: 'Your current password' }), emailPw]);
    emailInput.addEventListener('input', function () {
      emailPwRow.hidden = !u.emailVerified || emailInput.value.trim().toLowerCase() === u.email;
    });
    var notifyCb = el('input', { type: 'checkbox', onchange: async function () {
      emailErr.hidden = true;
      notifyCb.disabled = true;
      try {
        S.user = (await api('PATCH', '/api/me', { notify: notifyCb.checked })).user;
      } catch (e) { notifyCb.checked = !notifyCb.checked; showErr(emailErr, e); }
      notifyCb.disabled = false;
    } });
    notifyCb.checked = !!u.notify;
    if (S.mailErr) showErr(emailErr, S.mailErr);
    var directCb = el('input', { type: 'checkbox' });
    directCb.checked = u.openToDirect !== false;

    var emailCard = el('article', { class: 'card' }, [
      el('h3', { text: 'Email' }),
      el('p', { class: 'hint', text: u.emailVerified
        ? 'Verified. It can also reset your password.'
        : u.email && !S.mailErr
        ? 'Not confirmed yet. Open the link in the email we sent to ' + u.email + '. Until then you cannot message anyone, or reset a forgotten password.'
        : 'Needed before you can message anyone, or reset a forgotten password.' }),
      el('label', { class: 'field' }, [
        el('span', { text: u.emailVerified ? 'Verified address' : 'Address' }),
        emailInput
      ]),
      emailPwRow,
      emailMsg, emailErr,
      el('div', { class: 'actions' }, [
        // Filled only while it is the thing to do. Once the address is
        // confirmed, changing it is an option, and Save profile above is
        // the screen's one filled button.
        el('button', { class: u.emailVerified ? 'btn ghost sm' : 'btn sm', type: 'button', onclick: async function (ev) {
          emailErr.hidden = true; emailMsg.hidden = true;
          var btn = ev.currentTarget;
          btn.disabled = true;
          try {
            var out = await api('POST', '/api/email', { email: emailInput.value.trim(), password: emailPw.value || undefined });
            emailPw.value = '';
            S.mailErr = '';
            emailMsg.textContent = out.transport === 'file'
              ? 'Sent. This server writes mail to server/data/outbox/ and the console — open the link there to finish.'
              : 'Sent. Check your inbox for the link.' + (u.emailVerified ? ' Until you open it, your old address stays.' : '');
            emailMsg.hidden = false;
          } catch (e) { emailErr.textContent = e.message; emailErr.hidden = false; }
          btn.disabled = false;
        } }, [u.emailVerified ? 'Change address' : u.email && !S.mailErr ? 'Send the link again' : 'Send verification link'])
      ]),
      u.emailVerified ? el('label', { class: 'check' }, [
        notifyCb,
        el('span', { text: 'Email me when something is waiting: messages, circles, meetups and buddies. At most one a day.' })
      ]) : null,
      el('label', { class: 'check' }, [
        directCb,
        el('span', { text: 'Let people with a lot in common message me directly' })
      ])
    ]);

    var profileErr = errLine();
    var profile = el('article', { class: 'card' }, [
      el('div', { class: 'who who-head' }, [
        me,
        el('div', {}, [
          el('h3', { text: 'Your profile' }),
          el('p', { class: 'hint', text: 'Members see you as ' + u.display + ', from LinkedIn. You sign in as ' + u.username + ', which nobody else sees.' })
        ])
      ]),
      el('label', { class: 'field' }, [el('span', { text: 'City' }), city]),
      el('label', { class: 'check' }, [disc, el('span', { text: 'Let people with shared interests find me' })]),
      u.interests.length ? el('div', { class: 'field' }, [
        el('span', { text: 'Visible to others' }),
        rows
      ]) : null,
      profileErr,
      el('div', { class: 'actions' }, [
        // This had no catch and no disabled state, so offline — or any 4xx —
        // rejected the promise, skipped the "Saved" line and showed nothing
        // at all. A click that fails in exactly the same way as a click that
        // does nothing is the worst of both: the person walks away believing
        // their city and interests are stored.
        el('button', { class: 'btn sm', type: 'button', onclick: async function (ev) {
          var btn = ev.currentTarget;
          var interests = Array.prototype.slice.call(rows.querySelectorAll('[data-vis]')).map(function (cb) {
            return { id: cb.getAttribute('data-vis'), visible: cb.checked };
          });
          btn.disabled = true;
          profileErr.hidden = true;
          try {
            var out = await api('PATCH', '/api/me', {
              city: city.value, discoverable: disc.checked,
              openToDirect: directCb.checked,
              interests: interests.length ? interests : undefined
            });
            S.user = out.user;
            if (!S.user.joined) return redrawYou();   // the city was cleared
            // Buddies hold their own copy of who you are; a new city changes
            // where you welcome newcomers, and whether you still do.
            if (window.FYC_BUDDIES && window.FYC_BUDDIES.enable) window.FYC_BUDDIES.enable(S);
            saved.hidden = false;
            setTimeout(function () { saved.hidden = true; }, 1600);
          } catch (e) {
            showErr(profileErr, e);
          } finally {
            btn.disabled = false;
          }
        } }, ['Save profile']),
        saved
      ])
    ]);

    var wrap = document.createDocumentFragment();
    wrap.appendChild(profile);
    wrap.appendChild(window.FYC_JOINING.editCard());
    wrap.appendChild(emailCard);
    dataAndSignOut(u).forEach(function (n) { wrap.appendChild(n); });
    return wrap;
  }

  function redrawYou() { if (window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you(); }

  /** Nothing of the last person is left behind for the next one. */
  function forget() {
    S.user = null;
    D.forgetFaces();
    if (window.FYC_JOINING) window.FYC_JOINING.reset();
    sayAbove(null);
    stopPolling();
    stopCounts();
  }

  /** Your data on this server, and the way out: for members and for anyone
   *  part way through joining alike. */
  function dataAndSignOut(u) {
    var account = el('div', { class: 'actions signout-row' }, [
      el('button', { class: 'btn ghost sm', type: 'button', onclick: async function () {
        await api('POST', '/api/logout');
        forget();
        S.left = true;
        // stopPolling() is this file's own loop. circles.js has another, and
        // the only thing that ever stopped it was show() — which signing out
        // does not call. So a circle left open went on asking the server for
        // its messages every five seconds with no session, silently, until
        // the next reload. The badge is the same oversight the other way
        // round: the Circles tab stays visible when signed out, so it carried
        // on advertising the last person's unread count to whoever was there.
        if (window.FYC_CIRCLES) {
          window.FYC_CIRCLES.stop();
          window.FYC_CIRCLES.clearBadge();
        }
        paintAccountTabs();
        // Repaint what is on screen. Signing out used to raise the gate over
        // the whole app, which hid this; now that nothing is hidden, the You
        // tab would sit there showing the profile of whoever just left.
        if (window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
      } }, ['Sign out'])
    ]);

    // What this server holds about you, and the end of it. The privacy page
    // has listed the first and promised the second since it was written, and
    // the promise was "ask whoever runs the server" — which is a sentence on
    // a page rather than something the app does. Folded away, because these
    // are not things anybody needs in front of them every visit.
    var dangerErr = errLine();
    // The password, not just a yes: this is the one thing in the app that
    // cannot be undone, and a session cookie is a thing a borrowed laptop has.
    var delPw = el('input', { type: 'password', autocomplete: 'current-password',
      'aria-label': 'Your password' });
    var delErr = errLine();
    var delBox = el('div', { class: 'delete-box', id: 'delete-box', hidden: true }, [
      el('p', { text: 'Your profile, your messages and your conversations go with it, and it '
        + 'cannot be undone. A circle you host is handed to whoever has been in it longest.' }),
      el('label', { class: 'field' }, [el('span', { text: 'Type your password to confirm' }), delPw]),
      delErr,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm danger', type: 'button', onclick: guard(delErr, async function () {
          if (!delPw.value) { delPw.focus(); return; }
          var out = await api('DELETE', '/api/me', { password: delPw.value });
          delPw.value = '';
          forget();
          if (window.FYC_CIRCLES) {
            window.FYC_CIRCLES.stop();
            window.FYC_CIRCLES.clearBadge();
          }
          paintAccountTabs();
          if (window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
          // Said on the page it happened on, rather than in an alert().
          var body = document.getElementById('you-body');
          if (body) body.insertBefore(el('p', { class: 'notice', role: 'status', text: 'Your account is gone.'
            + (out.handedOver ? ' ' + out.handedOver + (out.handedOver === 1 ? ' circle' : ' circles')
                + ' you hosted ' + (out.handedOver === 1 ? 'has' : 'have') + ' a new host.' : '') }),
            body.firstChild ? body.firstChild.nextSibling : null);
        }) }, ['Delete it for good']),
        el('button', { class: 'linkish', type: 'button', onclick: function () {
          delPw.value = '';
          delBox.hidden = true;
          var opener = delBox.parentNode && delBox.parentNode.querySelector('[aria-controls="delete-box"]');
          if (opener) { opener.setAttribute('aria-expanded', 'false'); opener.focus(); }
        } }, ['Keep it'])
      ])
    ]);
    var account2 = el('details', { class: 'fold' }, [
      el('summary', { text: 'Your data on this server' }),
      el('p', { class: 'hint', text:
        'Your answers to the finder, your saved list and what you have clicked are not on '
        + 'the server at all — they are in this browser, and the controls for them are below.' }),
      dangerErr,
      el('div', { class: 'actions' }, [
        el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(dangerErr, async function () {
          // Fetched rather than linked, so a failure is a message on the page
          // instead of a browser tab showing a JSON error.
          var data = await api('GET', '/api/me/export');
          var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'community-finder-' + u.username + '.json';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
        }) }, ['Download everything']),
        el('button', { class: 'btn ghost sm danger', type: 'button', 'aria-expanded': 'false',
          'aria-controls': 'delete-box', onclick: function (e) {
            // The confirm and the password used to be two browser dialogs,
            // and window.prompt() has no password mode: the one thing typed
            // to end an account was shown in clear, in a box the page cannot
            // style or dismiss, to anyone looking at the screen.
            delBox.hidden = !delBox.hidden;
            e.currentTarget.setAttribute('aria-expanded', delBox.hidden ? 'false' : 'true');
            if (!delBox.hidden) delPw.focus();
          } }, ['Delete my account'])
      ]),
      delBox
    ]);

    return [account2, account];
  }

  // ---------- boot ----------
  async function init() {
    var gate = $('#auth-gate');
    if (!gate) return;

    // The verification link lands here; consume the token before anything else.
    var verifyNote = null;
    if (location.pathname === '/verify') {
      var token = new URLSearchParams(location.search).get('token');
      try {
        await api('GET', '/api/verify?token=' + encodeURIComponent(token || ''));
        verifyNote = { ok: true, text: 'Email confirmed.' };
      } catch (e) {
        verifyNote = { ok: false, text: e.message };
      }
      history.replaceState({}, '', '/');
    }
    // So do the links that set a new password and that stop emails. Their
    // token is after the #, and leaves the address bar before anything else.
    var resetToken = null;
    if (location.pathname === '/reset' || location.pathname === '/unsubscribe') {
      var fromLink = location.hash.slice(1), stopping = location.pathname === '/unsubscribe';
      history.replaceState({}, '', '/');
      if (!stopping) resetToken = fromLink;
      else {
        try {
          await api('POST', '/api/unsubscribe', { token: fromLink });
          verifyNote = { ok: true, text: 'No more of those emails. You can turn them back on from You.' };
        } catch (e) { verifyNote = { ok: false, text: e.message }; }
      }
    }

    try {
      var me = await api('GET', '/api/me');
      S.online = true;
      S.user = me.user;
      window.FYC_REPORTS = !!me.listingReports;   // app.js's "Report it"
    } catch (e) {
      // No backend: this is the static build. Leave the app exactly as it was.
      S.online = false;
      return;
    }

    // This used to be printed in the footer, which put it under every screen
    // in the app. It is a fact about where your data lives, so it belongs on
    // the one screen that is about you. You reads it from here.
    window.FYC_STORAGE_NOTE = 'Your profile, messages and circles are stored on this server. Anything you say in a circle is visible to that circle.';

    // The People tab itself is shown and wired by circles.js's enable(),
    // since circles are what it offers to someone signed out.

    // The app opens on the app. This used to raise a full-page sign-up over
    // it, which hid a finder that runs entirely in the browser and has never
    // needed an account for anything.
    //
    // Published before anything is shown, not after: app.js had already drawn
    // You by the time /api/me answered, and reopening You (signed in) went
    // through show() before this existed. Either way a reload on You came up
    // with no sign-in card and no profile — the tab's whole reason — until
    // you left it and came back.
    window.FYC_SOCIAL = { authCard: authCard, profileCard: profileCard, joinCard: joinCard, setUser: setUser, state: S };
    closeGate();
    if (S.user) {
      // The tab you were last on is worth reopening. app.js remembers it;
      // show() is this file's, the one that knows about accounts.
      var last = window.FYC_LAST_TAB ? window.FYC_LAST_TAB() : 'find';
      var lastBtn = window.FYC_TAB_BUTTON ? window.FYC_TAB_BUTTON(last) : null;
      // Back from LinkedIn, or from the link in the email, part way through.
      var fromLinkedin = !S.user.joined && window.FYC_VETTING.takeMessage();
      window.FYC_JOINING.cameBack(fromLinkedin);
      if (!S.user.joined && (window.FYC_JOINING.returned() || fromLinkedin || verifyNote)) show('you');
      else if (last !== 'find' && lastBtn) show(last);
    } else {
      // Signed out, nothing above redraws You, and it was drawn without us.
      var youView = document.getElementById('view-you');
      if (youView && !youView.hidden && window.FYC_VIEWS && window.FYC_VIEWS.you) window.FYC_VIEWS.you();
      // app.js chose the first tab before People was on offer, so a link to
      // it, or a reload on it, landed on Explore.
      if (window.FYC_LAST_TAB && PEOPLE[window.FYC_LAST_TAB()]) show('circles');
    }

    // The last step was finished somewhere else: LinkedIn's page, or the
    // link in the email. It gets the same welcome as finishing it here.
    if (member() && window.FYC_JOINING.justFinished()) {
      show('you');
      verifyNote = { ok: true, head: 'You’re in. ', text: 'You can see members near you, write to them and apply to circles, all under People. ' +
        'Before you meet anyone there are two more checks, below.' };
    }

    if (resetToken !== null) resetSheet(resetToken);

    if (verifyNote) {
      var banner = el('div', { class: 'notice' + (verifyNote.ok ? '' : ' bad') }, [
        el('b', { text: verifyNote.head || (verifyNote.ok ? 'Done. ' : 'That did not work. ') }),
        verifyNote.text
      ]);
      // Above the views, not in one. It went in Explore, where nobody whose
      // last tab was You (where the address is added) ever saw it, and each
      // view clears itself when it redraws. It goes when you change tab.
      sayAbove(banner);
    }

    // Held so it can be stopped — and now it is. S.counts was assigned here
    // and never read anywhere, so the comment that used to sit on this line
    // described the problem rather than fixing it: the loop ran every thirty
    // seconds for as long as the page was open, signed in or not. (It does
    // pause while the tab is hidden; D.every sees to that.)
    S.counts = D.every(30000, refreshCounts);
  }

  /** Which of People's three views was open last. Remembered so the tab
   *  reopens where you left it, the way a mail app does. */
  var peopleSeg = 'circles';
  var PEOPLE = { circles: 1, messages: 1, people: 1 };

  function show(which) {
    // Field notes (2026-12-15): Circles, Chats and Everyone are three views
    // behind one People tab. Each has its own panel, so each keeps its own
    // DOM; the bar at the top of each switches between them.
    if (which === 'people-tab') which = member() ? peopleSeg : 'circles';
    // Chats and Everyone need an account. Back or a stale ?tab= could still
    // name them after signing out, and the People tab no longer hides, so
    // the guard in app.js does not catch it: Circles explains itself instead.
    if (!member() && (which === 'messages' || which === 'people')) which = 'circles';
    var inPeople = !!PEOPLE[which];
    if (inPeople) peopleSeg = which;
    ['find', 'plan', 'you', 'circles', 'messages', 'people'].forEach(function (name) {
      var view = document.getElementById('view-' + name);
      if (view) view.hidden = which !== name;
    });
    ['find', 'plan', 'you', 'people'].forEach(function (name) {
      var tab = document.getElementById('tab-' + name);
      if (tab) tab.setAttribute('aria-selected', (name === 'people' ? inPeople : which === name) ? 'true' : 'false');
    });
    var peopleTab = document.getElementById('tab-people');
    if (peopleTab && inPeople) peopleTab.setAttribute('aria-controls', 'view-' + which);
    if (window.FYC_TAB_IN_VIEW) window.FYC_TAB_IN_VIEW(which);
    // People's views reach this without going through app.js's showTab, so
    // this is where they get remembered, pushed and named like the rest.
    if (window.FYC_NAV) window.FYC_NAV.noteTab(which);
    stopPolling();
    if (window.FYC_CIRCLES) {
      window.FYC_CIRCLES.stop();
      if (which === 'circles') window.FYC_CIRCLES.render();
    }
    if (which === 'people') renderPeople();
    else if (which === 'messages') renderMessages();
    // The finder's own tabs are rendered by app.js.
    if (window.FYC_VIEWS && window.FYC_VIEWS[which]) window.FYC_VIEWS[which]();
    window.scrollTo({ top: 0 });
  }

  /** The Circles / Chats / Everyone switch at the top of People. Signed
   *  out, there are only circles, and no bar to switch with. */
  var segFocus = null;
  var SEG_HOST = { circles: '#circles-body', chats: '#messages-body', people: '#people-body' };
  function segBar(active, action) {
    if (!member()) return null;
    var seg = el('div', { class: 'seg people-seg', role: 'tablist', 'aria-label': 'People' }, [
      ['circles', 'Circles'], ['chats', 'Chats'], ['people', 'Everyone']
    ].map(function (pair) {
      return el('button', {
        class: 'seg-btn', type: 'button', role: 'tab',
        'data-seg': pair[0],
        'aria-selected': active === pair[0] ? 'true' : 'false',
        onclick: function () {
          segFocus = { seg: pair[0], at: Date.now() };
          show(pair[0] === 'chats' ? 'messages' : pair[0]);
          // show() re-renders the half it switched to, and that render builds
          // a fresh seg bar — so the button that was just clicked is gone and
          // focus has fallen to <body>. wireTablist finds its place in the
          // strip from document.activeElement, so an arrow key worked once
          // and then did nothing at all. Put focus on the button's
          // replacement, which is where the person thinks they are.
          var again = document.querySelector(SEG_HOST[pair[0]] + ' [data-seg="' + pair[0] + '"]');
          if (again) again.focus();
        }
      }, [pair[1]]);
    }));
    D.wireTablist(seg);
    // Each view draws its bar again once its fetch returns (Circles draws it
    // only then), which drops focus to <body> after the click above already
    // put it back. So a bar for the view just chosen takes focus once it is
    // in the page, if focus has nowhere better to be.
    if (segFocus && segFocus.seg === active && Date.now() - segFocus.at < 4000) {
      var mineBtn = seg.querySelector('[data-seg="' + active + '"]');
      setTimeout(function () {
        var a = document.activeElement;
        if (mineBtn.isConnected && (!a || a === document.body || !a.isConnected)) mineBtn.focus();
      }, 0);
    }
    // The title of all three views is People; the bar under it says which.
    return el('div', { class: 'people-head' }, [
      el('div', { class: 'screen-head' }, [el('h2', { text: 'People' }), action || null]),
      seg
    ]);
  }

  window.FYC_SHOW = show;
  window.FYC_PEOPLE_BAR = segBar;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
