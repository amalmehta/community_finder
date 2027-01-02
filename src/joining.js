/* community_finder — joining: the few minutes between an account and other
 * people.
 *
 * Exploring needs nothing. Seeing members, writing to them or applying to a
 * circle needs seven short screens: a confirmed email, LinkedIn (which gives
 * the first name and photo), a city, three questions in their own words, and
 * the ground rules. One thing per screen, each kept as it is answered, so
 * stopping half way loses nothing. What is good enough is decided by the
 * server (server/joining.js), and so is the door: this file only draws it.
 *
 * Also here, because other screens need them: what a member wrote, as shown
 * to others; editing it later; and the note about missed meetups.
 */
(function () {
  'use strict';
  var D = window.FYC_DOM;
  var el = D.el, api = D.api, errLine = D.errLine, showErr = D.showErr, guard = D.guard;

  var STEPS = ['email', 'linkedin', 'city', 'hoping', 'bring', 'free', 'rules'];
  var J = {
    data: null,      // GET /api/join
    at: null,        // the step on screen, or null to go to the first one left
    later: {},       // steps put off for now: email while it arrives, LinkedIn
    draft: {},       // typed and not yet kept
    msg: null,       // [kind, text] on coming back from LinkedIn
    changeEmail: false,
    sent: false
  };

  function social() { return window.FYC_SOCIAL || null; }
  function user() { return social() && social().state.user; }
  function done(step) {
    var d = J.data;
    return step === 'email' ? d.emailVerified : step === 'linkedin' ? !!d.linkedin
      : step === 'city' ? !!d.city.trim() : step === 'free' ? d.free.length > 0
      : step === 'rules' ? d.agreed : !!d[step];
  }
  function left() { return STEPS.filter(function (s) { return !done(s); }); }
  /** The first one left that was not put off; failing that, the first left. */
  function next() {
    var l = left();
    return l.filter(function (s) { return !J.later[s]; })[0] || l[0] || null;
  }

  /** Put one off. When everything left has been, the others come round again,
   *  so the button always leads somewhere else. */
  function putOff(step) {
    J.later[step] = true;
    J.at = null;
    if (left().every(function (s) { return J.later[s]; })) { J.later = {}; J.later[step] = true; }
  }

  function refreshUser() {
    return api('GET', '/api/me').then(function (r) { if (r.user) social().setUser(r.user); });
  }

  // ---------- the screens ----------
  var SCREENS = {
    email: function (s) {
      var d = J.data;
      if (d.email && !J.changeEmail) {
        s.title = 'Confirm your email';
        s.lead = 'Open the link we sent to ' + d.email + '. Look in spam too. Nobody here sees your address.';
        s.go = 'I’ve opened it';
        s.onGo = async function () {
          await load();
          if (!J.data.emailVerified) throw new Error('Not confirmed yet. Open the link in the email, then press this again.');
        };
        s.quiet.push(['Send it again', async function () {
          await api('POST', '/api/email', { email: d.email });
          J.sent = true;
        }]);
        s.quiet.push(['Use another address', function () { J.changeEmail = true; }]);
        if (J.sent) s.body.push(el('p', { class: 'hint', role: 'status', text: 'Sent again.' }));
      } else {
        var input = el('input', { type: 'email', autocomplete: 'email', 'aria-label': 'Your email', placeholder: 'you@example.com' });
        s.title = 'Your email';
        s.lead = 'We send one link, to check it is yours. Nobody here sees your address.';
        s.body.push(el('label', { class: 'field' }, [input]));
        s.focus = input;
        s.go = 'Send the link';
        s.onGo = async function () {
          await api('POST', '/api/email', { email: input.value.trim() });
          J.changeEmail = false; J.sent = false;
          await load();
        };
      }
      if (left().length > 1) s.quiet.push(['Carry on while it arrives', function () { putOff('email'); }]);
    },

    linkedin: function (s) {
      s.title = 'Show you’re a real person';
      s.lead = 'Sign in with LinkedIn. It gives us your name and profile photo, and nothing else: not your email, ' +
        'your job or your connections.';
      s.body.push(el('p', { class: 'hint', text: 'Members see your first name and photo. Your last name stays hidden.' }));
      if (J.data.linkedinReady) s.link = ['Continue with LinkedIn', D.apiUrl('/api/vetting/linkedin/start')];
      else s.body.push(el('p', { class: 'notice bad', text: 'LinkedIn sign-in is not set up here yet, so nobody can finish ' +
        'joining. What you fill in now is kept.' }));
      if (left().length > 1) s.quiet.push(['Do this later', function () { putOff('linkedin'); }]);
    },

    city: function (s) {
      var input = el('input', { type: 'text', maxlength: '60', autocomplete: 'address-level2', autocapitalize: 'words',
        'aria-label': 'Your city', placeholder: 'e.g. Chicago' });
      input.value = J.draft.city !== undefined ? J.draft.city : J.data.city;
      input.addEventListener('input', function () { J.draft.city = input.value; });
      s.title = 'Where do you live?';
      s.lead = 'Circles and buddies are people near you.';
      s.body.push(el('label', { class: 'field' }, [input]));
      s.focus = input;
      s.onGo = async function () {
        if (input.value.trim().length < 2) throw new Error('Add your city.');
        await api('PATCH', '/api/me', { city: input.value.trim() });
        await load();
      };
    },

    hoping: words, bring: words,

    free: function (s) {
      s.title = 'When are you usually free?';
      s.lead = 'Pick as many as fit.';
      var pills = freePills(J.draft.free || J.data.free, function (ids) { J.draft.free = ids; });
      s.body.push(pills);
      s.onGo = function () { return save({ free: J.draft.free || J.data.free }); };
    },

    rules: function (s) {
      s.title = 'Three things we ask of everyone';
      s.body.push(el('ol', { class: 'join-rules' }, J.data.rules.map(function (r) { return el('li', { text: r }); })));
      s.body.push(el('p', { class: 'hint', text: 'A yes to a meetup is a promise. You can take it back until the day before. ' +
        'Miss two in 90 days and new meetups and buddies rest for a month. Only you would know.' }));
      s.go = 'I agree';
      s.onGo = function () { return save({ agree: true }); };
    }
  };

  /** Both written questions are the same screen with different words. */
  function words(s, id) {
    var q = J.data.questions.filter(function (x) { return x.id === id; })[0];
    var f = wordsField(q, J.draft[id] !== undefined ? J.draft[id] : J.data[id], function (v) { J.draft[id] = v; });
    s.title = q.ask;
    s.lead = id === 'hoping' ? 'Other members read this, and it is what they reply to.' : 'Anything from good questions to a big table.';
    s.body.push(f.node);
    s.focus = f.input;
    s.onGo = function () { var body = {}; body[id] = f.input.value; return save(body); };
  }

  function wordsField(q, value, onInput, labelled) {
    var input = el('textarea', { rows: '4', maxlength: String(J.data.answerMax), 'aria-label': q.ask });
    input.value = value || '';
    var count = el('span', { class: 'field-note' });
    function paint() {
      var n = input.value.trim().length, min = J.data.answerMin;
      count.textContent = n < min ? (min - n) + ' more characters to go' : 'Good length';
    }
    input.addEventListener('input', function () { onInput(input.value); paint(); });
    paint();
    return { input: input, node: el('label', { class: 'field' }, [
      labelled ? el('span', { text: q.ask }) : null, input, count,
      el('span', { class: 'field-note', text: 'For example: ' + q.hint })
    ]) };
  }

  function freePills(ids, onPick) {
    var chosen = ids.slice();
    return el('div', { class: 'pills', role: 'group', 'aria-label': 'When you are usually free' }, J.data.freeTimes.map(function (t) {
      var b = el('button', { class: 'pill', type: 'button', 'aria-pressed': chosen.indexOf(t.id) !== -1 ? 'true' : 'false',
        onclick: function () {
          var i = chosen.indexOf(t.id);
          if (i === -1) chosen.push(t.id); else chosen.splice(i, 1);
          b.setAttribute('aria-pressed', i === -1 ? 'true' : 'false');
          onPick(chosen.slice());
        } }, [t.label]);
      return b;
    }));
  }

  // That joining was under way on this device, so the last step, when it is
  // finished on another page, is welcomed on coming back.
  function mark(on) {
    try { if (on) localStorage.setItem('fyc.joining', '1'); else localStorage.removeItem('fyc.joining'); } catch (e) { /* private window */ }
  }
  function justFinished() {
    var was = null;
    try { was = localStorage.getItem('fyc.joining'); } catch (e) { /* private window */ }
    mark(false);
    return was === '1';
  }

  function load() { return api('GET', '/api/join').then(function (d) { J.data = d; return d; }); }
  async function save(body) {
    J.data = await api('POST', '/api/join', body);
    Object.keys(body).forEach(function (k) { delete J.draft[k]; });
  }

  // ---------- the card ----------
  /**
   * @param {{lead?:string, onDone?:Function}} opts
   *   lead   why joining is being asked for here
   *   onDone called once the door is open
   */
  function card(opts) {
    opts = opts || {};
    var node = el('article', { class: 'card join-card' }, [el('p', { class: 'hint', role: 'status', text: 'Loading…' })]);
    var focus = false;

    function paint() {
      var d = J.data, l = left();
      node.innerHTML = '';
      if (!l.length) return finished();
      mark(true);
      var id = J.at || next(), i = STEPS.indexOf(id);
      var s = { title: '', lead: '', body: [], go: 'Continue', onGo: null, quiet: [], link: null, focus: null };
      // Gone back to one of the two that are settled elsewhere: nothing to do
      // again, and asking again would want a password or a second sign-in.
      if (done(id) && (id === 'email' || id === 'linkedin')) {
        s.title = id === 'email' ? 'Your email is confirmed' : 'LinkedIn is linked';
        s.lead = id === 'email' ? d.email + '. You can change it on You once you have joined.'
          : 'Members see you as ' + d.linkedin.first + '.';
        s.onGo = function () {};
      } else SCREENS[id](s, id);
      var err = errLine();
      // After a step: the one after it, unless that is done, then whatever is left.
      function after() {
        var ahead = STEPS.slice(i + 1).filter(function (x) { return !done(x) && !J.later[x]; })[0];
        J.at = done(id) ? ahead || null : id;
        focus = true;
        paint();
      }
      var head = el('h3', { class: 'join-title', tabindex: '-1', text: s.title });
      var count = STEPS.length - l.length;
      node.appendChild(el('div', { class: 'join-bar', role: 'progressbar', 'aria-label': 'Joining', 'aria-valuemin': '0',
        'aria-valuemax': String(STEPS.length), 'aria-valuenow': String(count), 'aria-valuetext': count + ' of ' + STEPS.length + ' done' },
        STEPS.map(function (x) { return el('i', { class: done(x) ? 'done' : x === id ? 'now' : '' }); })));
      if (count === 0 && opts.lead) node.appendChild(el('p', { class: 'auth-lead', text: opts.lead }));
      if (J.msg) node.appendChild(el('p', { class: 'notice ' + (J.msg[0] === 'bad' ? 'bad' : ''), role: 'status', text: J.msg[1] }));
      J.msg = null;
      node.appendChild(head);
      if (s.lead) node.appendChild(el('p', { class: 'join-lead', text: s.lead }));
      var form = el('form', { novalidate: true, onsubmit: guard(err, async function (e) {
        e.preventDefault();
        if (!s.onGo) return;
        go.disabled = true;
        try { await s.onGo(); } finally { go.disabled = false; }
        if (!left().length) await refreshUser();
        after();
      }) }, s.body);
      var go = s.link ? el('a', { class: 'btn join-go', href: s.link[1] }, [s.link[0]])
        : s.onGo ? el('button', { class: 'btn join-go', type: 'submit' }, [s.go]) : null;
      form.appendChild(err);
      if (go) form.appendChild(go);
      if (i > 0) s.quiet.unshift(['Back', function () { J.at = STEPS[i - 1]; }]);
      form.appendChild(el('div', { class: 'join-quiet' }, s.quiet.map(function (q) {
        return el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
          await q[1]();
          focus = true;
          paint();
        }) }, [q[0]]);
      })));
      node.appendChild(form);
      // Only after a press: drawing the page must not pull it down to here.
      if (focus) {
        focus = false;
        head.focus({ preventScroll: true });
        if (node.getBoundingClientRect().top < 0) node.scrollIntoView({ block: 'start' });
      }
    }

    function finished() {
      mark(false);
      J.at = null; J.later = {};
      node.appendChild(el('h3', { class: 'join-title', tabindex: '-1', text: 'You’re in' }));
      node.appendChild(el('p', { class: 'join-lead', text: 'You can see members near you, write to them and apply to circles.' }));
      node.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn', type: 'button', onclick: function () { if (opts.onDone) opts.onDone(); } }, ['Carry on'])
      ]));
      node.appendChild(el('p', { class: 'hint', text: 'Before you meet anyone there are two more: a live selfie and ' +
        'twenty quick statements. We’ll ask when you get there.' }));
      node.querySelector('h3').focus({ preventScroll: true });
    }

    function start() {
      load().then(async function () {
        if (!left().length) { await refreshUser(); if (opts.onDone) return opts.onDone(); }
        paint();
      }).catch(function (e) {
        node.innerHTML = '';
        node.appendChild(el('p', { class: 'err', role: 'alert', text: e.message }));
      });
    }
    start();

    // The link in the email is often opened in another tab: look again on
    // coming back to this one, if it is what is being waited for.
    function onShow() {
      if (!document.body.contains(node)) { document.removeEventListener('visibilitychange', onShow); return; }
      if (document.hidden || !J.data || J.data.emailVerified || !user()) return;
      var was = J.at || next();
      load().then(async function () {
        if (!J.data.emailVerified) return;
        if (!left().length) await refreshUser();
        if (was === 'email') { J.at = null; paint(); }
      }, function () { /* offline: the button still works */ });
    }
    document.addEventListener('visibilitychange', onShow);
    return node;
  }

  // ---------- what members read ----------
  /** One member's answers, as another member sees them. */
  function answers(a) {
    if (!a) return null;
    return el('dl', { class: 'answers' }, [
      el('dt', { text: 'Hoping to find' }), el('dd', { text: a.hoping }),
      el('dt', { text: 'Would bring' }), el('dd', { text: a.bring }),
      a.free.length ? el('dt', { text: 'Usually free' }) : null,
      a.free.length ? el('dd', { text: a.free.join(', ') }) : null
    ]);
  }

  /** On You: the same three, to change. */
  function editCard() {
    var node = el('article', { class: 'card join-edit' }, [el('h3', { text: 'What members read' }),
      el('p', { class: 'hint', text: 'Loading…' })]);
    load().then(function () {
      node.lastChild.remove();
      var err = errLine(), free = J.data.free.slice(), got = {};
      var saved = el('span', { class: 'copied', hidden: true, role: 'status', text: 'Saved' });
      J.data.questions.forEach(function (q) {
        got[q.id] = wordsField(q, J.data[q.id], function () {}, true);
        node.appendChild(got[q.id].node);
      });
      node.appendChild(el('div', { class: 'field' }, [el('span', { text: 'When are you usually free?' }),
        freePills(free, function (ids) { free = ids; })]));
      node.appendChild(err);
      node.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
          await save({ hoping: got.hoping.input.value, bring: got.bring.input.value, free: free });
          saved.hidden = false;
          setTimeout(function () { saved.hidden = true; }, 1600);
        }) }, ['Save']), saved
      ]));
    }, function (e) { node.lastChild.textContent = e.message; });
    return node;
  }

  // ---------- turning up ----------
  function day(ms) { return new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }); }

  /** What someone missed, told to them alone, with the way to put it right. */
  function missedNote(t, onChange) {
    if (!t || !t.misses.length) return null;
    var err = errLine();
    return el('article', { class: 'notice missed' }, [
      el('b', { text: t.restUntil ? 'New meetups and buddies are resting until ' + day(t.restUntil) + '.' : 'A meetup you missed.' }),
      el('p', { text: (t.restUntil ? 'You said yes to these and they did not happen for you. Everything else still works. '
        : 'It happens. Two in 90 days rest new meetups and buddies for a month. ') + 'Only you can see this.' })
    ].concat(t.misses.map(function (m) {
      return el('div', { class: 'missed-row' }, [
        el('span', { text: m.title + ', ' + day(m.startsAt) + (m.late ? '. You dropped out inside a day.' : '.') }),
        m.occurrenceId ? el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
          await api('POST', '/api/occurrences/' + m.occurrenceId + '/attended', { attended: true });
          onChange();
        }) }, ['I was there']) : null
      ]);
    }), [err]));
  }

  // ---------- coming back from LinkedIn ----------
  var m = /^#joining=([a-z-]+)/.exec(location.hash || '');
  var returned = !!m;
  if (m) {
    J.msg = m[1] === 'linkedin-linked' ? null : (window.FYC_VETTING && window.FYC_VETTING.back[m[1]]) || null;
    // A try that failed stays on LinkedIn, whatever else is left.
    if (m[1] !== 'linkedin-linked') J.at = 'linkedin';
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* file:// */ }
  }

  window.FYC_JOINING = {
    card: card,
    answers: answers,
    editCard: editCard,
    missedNote: missedNote,
    /** True once, when the page was opened by LinkedIn's way back. */
    returned: function () { var r = returned; returned = false; return r; },
    justFinished: justFinished,
    /** What came of LinkedIn's page, when it landed on the other address. */
    cameBack: function (msg) { if (msg) { J.msg = msg; J.at = 'linkedin'; } },
    reset: function () { mark(false); J.data = null; J.at = null; J.later = {}; J.draft = {}; J.msg = null; J.changeEmail = false; J.sent = false; }
  };
})();
