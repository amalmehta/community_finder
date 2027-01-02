/* community_finder — the checks before meeting someone.
 *
 * A member has already linked LinkedIn (joining.js). Before a buddy or a
 * circle meetup there are two more: a selfie taken here, live, in a pose the
 * server picked, and the twenty Big Five questions, which decide who among
 * the people nearby you are matched with and are shown to nobody. The rules
 * are in server/app.js (VET, meetNeeds).
 *
 * Drawn near the top of the Saved tab by buddies.js, and inside a circle's
 * plan by circles.js (inline). The camera's
 * <video> is made once and moved between redraws, because the Saved tab
 * redraws on every change and a stream does not survive being rebuilt.
 */
(function () {
  'use strict';
  var D = window.FYC_DOM;
  var el = D.el, api = D.api, errLine = D.errLine, guard = D.guard;

  var V = {
    wanted: false,       // the person asked to do the checks
    items: null,         // the twenty statements, from the server
    answers: [],         // what has been picked so far, kept across redraws
    part: 0,             // which five of the twenty are showing
    redoBigFive: false,
    msg: null,           // [kind, text] after coming back from LinkedIn
    cam: null,           // { node, video, stream, pose, shot, err }
    onChange: null
  };

  var SCALE = ['Very inaccurate', 'Moderately inaccurate', 'Neither', 'Moderately accurate', 'Very accurate'];

  var BACK = {
    'linkedin-linked': ['ok', 'Your LinkedIn account is linked.'],
    'linkedin-cancelled': ['hint', 'LinkedIn sign-in was cancelled. Nothing was linked.'],
    'linkedin-expired': ['bad', 'That LinkedIn sign-in ran out of time, or was started in another browser. Start it again from here.'],
    'linkedin-failed': ['bad', 'LinkedIn did not answer properly. Try again in a minute.'],
    'linkedin-taken': ['bad', 'That LinkedIn account already vets another account here. One person, one LinkedIn.'],
    'linkedin-off': ['bad', 'This server has not set up LinkedIn sign-in yet.'],
    'linkedin-slow': ['bad', 'That is a lot of tries in an hour. Wait a while and try again.'],
    'signin': ['bad', 'Sign in first, then link LinkedIn.']
  };

  /** Coming back from LinkedIn: say how it went, once, and tidy the URL. */
  function readReturn() {
    var m = /(?:^#|&)vetting=([a-z-]+)/.exec(location.hash || '');
    if (!m) return false;
    V.msg = BACK[m[1]] || null;
    V.wanted = true;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* file:// */ }
    return true;
  }

  function dayText(ms) {
    try { return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
    catch (e) { return new Date(ms).toDateString(); }
  }

  function changed(st) {
    V.redoBigFive = false;
    if (V.onChange) V.onChange(st);
  }

  // ---------- the camera ----------
  function stopCamera() {
    var c = V.cam;
    if (c && c.stream) c.stream.getTracks().forEach(function (t) { t.stop(); });
    if (c) c.stream = null;
  }
  function dropCamera() { stopCamera(); V.cam = null; }

  // The camera light should not stay on behind another tab or screen.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && V.cam && V.cam.stream) { dropCamera(); if (V.onChange) V.onChange(null); }
  });
  setInterval(function () {
    if (V.cam && V.cam.stream && !document.body.contains(V.cam.node)) dropCamera();
  }, 3000);

  function camError(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') {
      return 'The camera was not allowed. Allow it for this site (or for the app, in System Settings, Privacy, Camera) and try again.';
    }
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No camera was found on this device.';
    return 'The camera did not start. ' + ((e && e.message) || '');
  }

  // A pose is good on the server for ten minutes; ask for a new one a little
  // before that, rather than let "Use this" fail.
  var POSE_MS = 9 * 60000;

  async function openCamera() {
    var c = V.cam || (V.cam = {});
    c.err = null; c.shot = null;
    if (!c.pose || Date.now() - c.poseAt > POSE_MS) {
      var pose = (await api('POST', '/api/vetting/pose')).pose;
      if (V.cam !== c) return;              // cancelled while asking
      c.pose = pose; c.poseAt = Date.now();
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser cannot use the camera here. A selfie has to be taken live, so try another browser.');
    }
    var stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 960 } }, audio: false
      });
    } catch (e) {
      c.stream = null;
      throw new Error(camError(e));
    }
    // Cancelled, hidden or signed out while the permission prompt was up:
    // nothing would ever stop this stream, so stop it now.
    if (V.cam !== c) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
    c.stream = stream;
  }

  /** A square from the middle of the frame, 480 pixels, as a JPEG. */
  function capture(video) {
    var w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) throw new Error('The camera has not started yet. Give it a second.');
    var side = Math.min(w, h);
    var canvas = document.createElement('canvas');
    canvas.width = 480; canvas.height = 480;
    canvas.getContext('2d').drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 480, 480);
    return canvas.toDataURL('image/jpeg', 0.85);
  }

  function cameraBox() {
    var c = V.cam;
    var err = errLine();
    if (!c.node) {
      c.video = el('video', { class: 'vet-video', autoplay: true, playsinline: true, muted: true });
      c.video.muted = true;
      c.node = el('div', { class: 'vet-cam' });
    }
    c.node.innerHTML = '';
    c.node.appendChild(el('p', { class: 'vet-pose' }, [el('span', { text: 'Pose: ' }), el('b', { text: c.pose ? c.pose.text : 'a new one, when you take it again' })]));
    if (c.shot) {
      c.node.appendChild(el('img', { class: 'vet-shot', src: c.shot, alt: 'The selfie you just took' }));
      c.node.appendChild(err);
      c.node.appendChild(el('div', { class: 'actions' }, [
        el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
          var st;
          try {
            st = await api('POST', '/api/vetting/selfie', { pose: c.pose.id, image: c.shot });
          } catch (e) {
            c.pose = null;                  // "Take it again" asks for a new one
            throw e;
          }
          dropCamera();
          changed(st);
        }) }, ['Use this']),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: guard(err, async function () {
          await openCamera();
          paintAgain();
        }) }, ['Take it again']),
        el('button', { class: 'linkish', type: 'button', onclick: function () { dropCamera(); paintAgain(); } }, ['Cancel'])
      ]));
      return c.node;
    }
    if (c.stream && c.video.srcObject !== c.stream) c.video.srcObject = c.stream;
    c.node.appendChild(c.video);
    // Moving the element pauses it; this starts it again.
    var p = c.video.play && c.video.play();
    if (p && p.catch) p.catch(function () { /* autoplay will */ });
    c.node.appendChild(err);
    c.node.appendChild(el('div', { class: 'actions' }, [
      el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
        c.shot = capture(c.video);
        stopCamera();
        paintAgain();
      }) }, ['Take it']),
      el('button', { class: 'linkish', type: 'button', onclick: function () { dropCamera(); paintAgain(); } }, ['Cancel'])
    ]));
    return c.node;
  }

  function paintAgain() { if (V.onChange) V.onChange(null); }
  // Next and Back redraw the whole of Home, which drops focus to <body> and
  // leaves the page scrolled to where the old button was. Land on "Part N of
  // 4" instead, which is also what a screen reader then says.
  function toPart() {
    paintAgain();
    setTimeout(function () {
      var head = document.getElementById('vet-part-head');
      if (!head) return;
      head.focus({ preventScroll: true });
      head.scrollIntoView({ block: 'center' });
    }, 0);
  }

  // ---------- the steps ----------
  function mark(done, n) {
    return el('span', { class: 'vet-mark' + (done ? ' done' : ''), 'aria-hidden': 'true', text: done ? '✓' : String(n) });
  }

  function step(done, n, title, kids) {
    return el('li', { class: 'vet-step' + (done ? ' done' : '') }, [
      mark(done, n),
      el('div', { class: 'vet-body' }, [el('p', { class: 'vet-title' }, [el('b', { text: title }),
        done ? el('span', { class: 'sr-only', text: ' (done)' }) : null])].concat(kids))
    ]);
  }

  function emailStep(st, n) {
    return step(st.email, n, 'Confirm an email address', st.email ? [] : [
      el('p', { class: 'hint', text: 'On the You tab. Nobody sees it.' }),
      el('div', { class: 'actions' }, [el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        if (window.FYC_PLAN) window.FYC_PLAN.showTab('you');
      } }, ['Go to You'])])
    ]);
  }

  function linkedinStep(st, n) {
    var err = errLine();
    if (st.linkedin) {
      return step(true, n, 'LinkedIn', [
        el('p', { class: 'hint', text: 'Linked as ' + st.linkedin.name + ', ' + dayText(st.linkedin.linkedAt) + '. Members see your first name.' }),
        err,
        el('div', { class: 'actions' }, [el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
          if (!confirm('Unlink LinkedIn? You stop being a member until you link it again: only people already in your circles and chats still see you, and all of it closes to you.')) return;
          await api('POST', '/api/vetting/linkedin/unlink');
          location.reload();                // who you are changed everywhere
        }) }, ['Unlink'])])
      ]);
    }
    if (!st.linkedinReady) {
      return step(false, n, 'LinkedIn', [el('p', { class: 'hint', text: 'This server has not set up LinkedIn sign-in, ' +
        'so nobody on it can have a buddy yet. Whoever runs it can switch it on (server/README.md, Buddies).' })]);
    }
    return step(false, n, 'Link your LinkedIn', [
      el('p', { class: 'hint', text: 'LinkedIn asks you to sign in there and shows what it shares: your name and ' +
        'profile photo. Not your email, your connections or your posts. Members see your first name and photo. ' +
        'It shows a real account carries that name; it does not prove who anyone is.' }),
      el('div', { class: 'actions' }, [el('a', { class: 'btn sm', href: D.apiUrl('/api/vetting/linkedin/start') }, ['Link LinkedIn'])])
    ]);
  }

  function selfieStep(st, n) {
    var err = errLine();
    var s = st.selfie;
    var current = s && s.fresh;
    var kids = [];
    if (V.cam && (V.cam.stream || V.cam.shot)) {
      kids.push(cameraBox());
      return step(false, n, 'A live selfie', kids);
    }
    if (current) {
      kids.push(el('div', { class: 'vet-have' }, [
        el('img', { class: 'vet-thumb', src: D.apiUrl('/api/vetting/photo/selfie') + '?v=' + s.takenAt,
          alt: 'Your selfie', onerror: function (e) { e.currentTarget.hidden = true; } }),
        el('p', { class: 'hint', text: 'Taken ' + dayText(s.takenAt) + '. Asked to: ' + s.pose.toLowerCase() + '. ' +
          (st.linkedin && !st.linkedin.photo ? 'Members see it, since your LinkedIn has no photo.'
            : 'Deleted when the last pact it was shown in ends.') })
      ]));
    } else {
      kids.push(el('p', { class: 'hint', text: (s ? 'Your last one is too old to start a pact with. ' : '') +
        'The camera opens here and asks for a pose, so the photo has to be taken now: one from your library ' +
        'cannot do what it asks. ' + (st.linkedin && !st.linkedin.photo
          ? 'Your LinkedIn has no photo, so this is the face other members see.'
          : 'A buddy sees it once you are paired, and nobody else does.') }));
    }
    kids.push(err);
    kids.push(el('div', { class: 'actions' }, [
      el('button', { class: current ? 'btn ghost sm' : 'btn sm', type: 'button', onclick: guard(err, async function () {
        await openCamera();
        paintAgain();
      }) }, [current ? 'Take a new one' : 'Open the camera']),
      current ? el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
        changed(await api('POST', '/api/vetting/selfie/delete'));
      }) }, ['Delete it']) : null
    ]));
    if (V.cam && V.cam.err) kids.push(el('p', { class: 'err', text: V.cam.err }));
    return step(!!current, n, 'A live selfie', kids);
  }

  function bigFiveStep(st, n) {
    var err = errLine();
    if (st.bigFive && !V.redoBigFive) {
      return step(true, n, 'Twenty personality questions', [
        el('p', { class: 'hint', text: 'Answered ' + dayText(st.bigFive.takenAt) + '. Used to choose who you are ' +
          'matched with among people nearby, and to order circles by how you would fit in. Nobody sees your answers.' }),
        err,
        el('div', { class: 'actions' }, [el('button', { class: 'linkish', type: 'button', onclick: function () {
          V.redoBigFive = true; paintAgain();
        } }, ['Answer again']), el('button', { class: 'linkish', type: 'button', onclick: guard(err, async function () {
          changed(await api('DELETE', '/api/vetting/bigfive'));
        }) }, ['Remove them'])])
      ]);
    }
    // Answered at the start and kept in this browser: one tap sends those,
    // rather than asking the same twenty again.
    var local = window.FYC_PERSONALITY ? window.FYC_PERSONALITY.answers() : null;
    if (local && !V.redoBigFive) {
      return step(false, n, 'Twenty personality questions', [
        el('p', { class: 'hint', text: 'You answered these at the start, and they are on this device. Sending them lets them choose who among the people ' +
          'nearby you are matched with, and order circles by how you would fit in. Nobody sees them, your buddy included.' }),
        err,
        el('div', { class: 'actions' }, [
          el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
            changed(await api('POST', '/api/vetting/bigfive', { answers: local }));
          }) }, ['Send my answers']),
          el('button', { class: 'linkish', type: 'button', onclick: function () {
            V.answers = local.slice(); V.redoBigFive = true; paintAgain();
          } }, ['Answer again first'])
        ])
      ]);
    }
    var kids = [el('p', { class: 'hint', text: 'How well does each describe you as you generally are now? Your answers choose who among the people nearby ' +
      'you are matched with. Nobody sees them, your buddy included. From the public-domain IPIP (the Mini-IPIP).' })];
    if (!V.items) {
      kids.push(el('p', { class: 'hint', text: 'Loading the questions…' }));
      api('GET', '/api/vetting').then(function (r) { V.items = r.bigFiveItems; paintAgain(); },
        function (e) { V.itemsErr = e.message; });
      if (V.itemsErr) kids.push(el('p', { class: 'err', text: V.itemsErr }));
      return step(false, n, 'Twenty personality questions', kids);
    }
    // Twenty on one screen read as a test with no end (the complaint people
    // make most about long matching questionnaires), so they come five at a
    // time: four short parts, a marker for where you are, and Back. What you
    // have picked is kept while this window is open, so leaving between
    // parts loses nothing.
    var PER = 5;
    var parts = Math.ceil(V.items.length / PER);
    V.part = Math.min(V.part, parts - 1);
    var from = V.part * PER, to = Math.min(V.items.length, from + PER);
    var marks = el('div', { class: 'vet-parts', 'aria-hidden': 'true' });
    for (var p = 0; p < parts; p++) {
      marks.appendChild(el('i', { class: p < V.part ? 'done' : p === V.part ? 'now' : '' }));
    }
    kids.push(el('div', { class: 'vet-part-head', id: 'vet-part-head', tabindex: '-1' }, [
      marks, el('span', { text: 'Part ' + (V.part + 1) + ' of ' + parts })
    ]));
    var list = el('ul', { class: 'vet-items' });
    V.items.forEach(function (text, i) {
      if (i < from || i >= to) return;
      var name = 'bf-' + i;
      list.appendChild(el('li', {}, [
        el('fieldset', { class: 'vet-item' }, [
          el('legend', { text: (i + 1) + '. I ' + text.charAt(0).toLowerCase() + text.slice(1) }),
          el('div', { class: 'vet-scale' }, SCALE.map(function (lab, j) {
            var id = name + '-' + (j + 1);
            var r = el('input', { type: 'radio', name: name, id: id, value: String(j + 1) });
            r.checked = V.answers[i] === j + 1;
            r.addEventListener('change', function () { V.answers[i] = j + 1; });
            return el('label', { for: id, class: 'vet-pt' }, [r, el('span', { text: lab })]);
          }))
        ])
      ]));
    });
    kids.push(list);
    kids.push(err);
    function unanswered(a, b) {
      var out = [];
      for (var i = a; i < b; i++) if (!V.answers[i]) out.push(i + 1);
      return out;
    }
    var last = V.part === parts - 1;
    kids.push(el('div', { class: 'actions' }, [
      V.part > 0 ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function () {
        V.part--; toPart();
      } }, ['Back']) : null,
      el('button', { class: 'btn sm', type: 'button', onclick: guard(err, async function () {
        var missing = unanswered(from, to);
        if (missing.length) throw new Error('Still to answer: ' + missing.join(', ') + '.');
        if (!last) { V.part++; toPart(); return; }
        missing = unanswered(0, V.items.length);
        if (missing.length) throw new Error('Still to answer: ' + missing.join(', ') + '.');
        var sent = V.answers.slice(0, V.items.length);
        var st2 = await api('POST', '/api/vetting/bigfive', { answers: sent });
        // The same twenty as the start's, so the browser's copy follows.
        if (window.FYC_PERSONALITY && window.FYC_PERSONALITY.keep) window.FYC_PERSONALITY.keep(sent);
        V.answers = [];
        V.part = 0;
        changed(st2);
      }) }, [last ? 'Save my answers' : 'Next'])
    ]));
    return step(false, n, 'Twenty personality questions', kids);
  }

  /**
   * The checks, as a card. `needs` is what the way the person is trying
   * needs (from the server); everything else is shown as done or optional.
   */
  function panel(st, opts) {
    opts = opts || {};
    V.onChange = opts.onChange || null;
    var allNeeds = {};
    Object.keys(st.needs || {}).forEach(function (k) { st.needs[k].forEach(function (x) { allNeeds[x] = 1; }); });
    var n = 0;
    var steps = el('ol', { class: 'vet-steps' });
    if (!st.email) steps.appendChild(emailStep(st, ++n));
    if (!opts.short || !st.linkedin) steps.appendChild(linkedinStep(st, ++n));
    steps.appendChild(selfieStep(st, ++n));
    steps.appendChild(bigFiveStep(st, ++n));
    var card = el('article', { class: 'card vet', id: opts.short ? null : 'buddy-checks' }, [
      el('h3', { text: 'Before you meet anyone' }),
      el('p', { class: 'hint', text: 'Someone you are about to meet should be who they say they are, so everyone ' +
        'who meets here has done these. About four minutes, once.' }),
      st.paused ? el('p', { class: 'notice bad', role: 'status', text: 'Buddies are paused on this account until a ' +
        'moderator has looked at something raised after a meeting. Who raised it is not shared.' }) : null,
      V.msg ? el('p', { class: 'notice ' + (V.msg[0] === 'ok' ? 'ok' : V.msg[0] === 'bad' ? 'bad' : ''), role: 'status',
        text: V.msg[1] }) : null,
      steps,
      el('div', { class: 'actions' }, [
        opts.onClose ? el('button', { class: 'linkish', type: 'button', onclick: function () {
          V.wanted = false; V.msg = null; dropCamera(); opts.onClose();
        } }, [Object.keys(allNeeds).length ? 'Not now' : 'Done']) : null
      ])
    ]);
    return card;
  }

  /** The same checks, drawn where they were asked for. */
  function inline(opts) {
    var host = el('div'), st = null;
    function draw(next) {
      st = next || st;
      if (next && !next.meetNeeds.length && !V.redoBigFive) return opts.onDone();
      host.innerHTML = '';
      host.appendChild(panel(st, { short: true, onChange: draw }));
    }
    api('GET', '/api/vetting').then(function (r) { V.items = r.bigFiveItems; draw(r); },
      function (e) { host.appendChild(el('p', { class: 'err', role: 'alert', text: e.message })); });
    return host;
  }

  function want() {
    V.wanted = true;
    setTimeout(function () {
      var c = document.getElementById('buddy-checks');
      if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  }

  readReturn();
  if (V.wanted) {
    var goSaved = function () { if (window.FYC_PLAN) window.FYC_PLAN.showTab('plan'); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', goSaved);
    else setTimeout(goSaved, 0);
  }

  window.FYC_VETTING = {
    panel: panel,
    inline: inline,
    back: BACK,
    takeMessage: function () { var m = V.msg; V.msg = null; V.wanted = false; return m; },
    want: want,
    wanted: function () { return V.wanted || !!(V.cam && (V.cam.stream || V.cam.shot)); },
    busy: function () { return !!(V.cam && (V.cam.stream || V.cam.shot)); },
    reset: function () { dropCamera(); V.wanted = false; V.msg = null; V.answers = []; V.items = null; V.part = 0; }
  };
})();
