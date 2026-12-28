/* community_finder — the pictures.
 *
 * One drawn scene per kind of place, in the manner of a park poster: flat
 * shapes in a few layers, the far ones pale and the near ones dark, and
 * people small in front doing the thing the listing is about. Fifteen
 * scenes cover the 32 interests; SCENE_OF says which.
 *
 * What is behind the people is the city. Portland has its mountain, Chicago
 * its towers, San Diego the sea. A city nobody has drawn gets plain hills
 * rather than somebody else's skyline.
 *
 * Every colour that belongs to the light (sky, hills, walls) is a CSS
 * variable, so dark mode is the same scene after dark rather than a second
 * set of drawings. Clothes and skin are fixed: a person is the same person
 * at night.
 *
 * The drawing is 800 by 420 and keeps going well past its edges, so a wide
 * banner, a square thumbnail and a tall phone all show the whole subject
 * and simply see more or less of the wall or the sky around it.
 *
 * All of it is decorative: aria-hidden, built here, nothing fetched.
 */
(function (g) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var L = -1200, R = 2000, T = -900, B = 700;      // how far past the frame it runs

  // ---------------------------------------------------------------- shapes
  function v(name) { return 'style="fill:var(--sc-' + name + ')"'; }
  function vs(name, w) { return 'style="stroke:var(--sc-' + name + ');stroke-width:' + w + ';fill:none"'; }
  function P(d, fill) { return '<path d="' + d + '" ' + fill + '/>'; }
  function F(hex) { return 'fill="' + hex + '"'; }
  function box(x, y, w, h, fill, r) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"' + (r ? ' rx="' + r + '"' : '') + ' ' + fill + '/>';
  }
  function dot(x, y, r, fill) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" ' + fill + '/>'; }
  function line(d, col, w) {
    return '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  /** The same few numbers every time, so a scene is drawn alike on each load. */
  function wob(i, n) { return (i * 7919 + 13) % n; }

  /** Rolling ground from edge to edge, its top at about y. */
  function land(y, amp, step, phase, name) {
    var d = 'M' + L + ' ' + y;
    for (var x = L, i = 0; x < R; x += step, i++) {
      var up = (i + phase) % 2 ? amp : -amp;
      d += 'Q' + (x + step / 2) + ' ' + (y + up) + ' ' + (x + step) + ' ' + y;
    }
    return P(d + 'V' + B + 'H' + L + 'Z', v(name));
  }
  function firD(x, y, h) {
    var w = h * 0.36, d = '';
    for (var i = 0; i < 3; i++) {
      var t = y - h + i * h * 0.24, b = t + h * 0.46, ww = w * (0.55 + 0.225 * i);
      d += 'M' + x + ' ' + t.toFixed(1) + 'L' + (x + ww).toFixed(1) + ' ' + b.toFixed(1) + 'H' + (x - ww).toFixed(1) + 'Z';
    }
    return d;
  }
  function firs(list, name) {
    var d = '', trunks = '';
    list.forEach(function (t) {
      d += firD(t[0], t[1], t[2]);
      trunks += 'M' + (t[0] - t[2] * 0.03) + ' ' + (t[1] - t[2] * 0.1) + 'h' + t[2] * 0.06 + 'v' + t[2] * 0.12 + 'h' + -t[2] * 0.06 + 'z';
    });
    return P(trunks, v('trunk')) + P(d, v(name));
  }
  function firRow(y, h, gap, name, skip) {
    var a = [];
    for (var x = L, i = 0; x < R; x += gap, i++) {
      if (skip && x > skip[0] && x < skip[1]) continue;
      a.push([x + wob(i, 17), y + wob(i, 9), h + wob(i, 5) * h * 0.12]);
    }
    return firs(a, name);
  }
  function tree(x, y, h) {
    return P('M' + (x - 4) + ' ' + y + 'L' + (x - 2) + ' ' + (y - h) + 'h4L' + (x + 4) + ' ' + y + 'z', v('trunk')) +
      dot(x, y - h, h * 0.33, v('leaf')) + dot(x - h * 0.22, y - h * 0.8, h * 0.23, v('leaf2')) + dot(x + h * 0.2, y - h * 0.76, h * 0.2, v('leaf'));
  }

  // ---------------------------------------------------------------- people
  var SKIN = ['#8d5a3f', '#e0ac86', '#c98d66', '#6b4430', '#f0c6a4'];
  var WEAR = ['#d9794f', '#f1e5cf', '#e2b04a', '#7a4a58', '#5f8fa3', '#b9563f'];
  var HAIR = ['#2c2224', '#5a3b2a', '#3a2c2c', '#8b5e34', '#221c20'];
  var LEGS = '#2c3b44';

  /* Limbs by pose, in a figure 56 tall standing at 0,0. Legs, then arms. */
  var POSE = {
    run:   ['M0-22L-8-11L-15-3M0-22L7-13L4 0', 'M0-38L-10-31L-5-24M1-38L9-32L15-37', 8],
    walk:  ['M0-22L-6-11L-8 0M0-22L5-11L8 0', 'M0-38L-7-28L-6-20M1-38L7-29L9-22', 2],
    stand: ['M-2-22L-3 0M2-22L4 0', 'M-1-38L-8-28L-7-19M1-38L8-28L7-19', 0],
    reach: ['M-2-22L-4 0M2-22L5 0', 'M0-37L10-33L19-31M0-36L9-29L18-27', 5],
    up:    ['M-1-22L-6-10L-4 0M1-22L6-12L11-2', 'M-1-38L-10-45L-13-55M1-38L10-46L12-57', 0],
    turn:  ['M-1-22L-3 0M1-22L9-13L14-5', 'M-1-38L-11-37L-20-41M1-38L11-36L20-32', -6],
    look:  ['M-2-22L-3 0M2-22L4 0', 'M0-37L8-41L8-48M0-36L-6-28L-2-22', 0]
  };
  /** One person: where the feet are, how big, doing what, and which of us. */
  function man(x, y, s, pose, who, flip) {
    var p = POSE[pose], top = WEAR[who % WEAR.length], skin = SKIN[who % SKIN.length], hair = HAIR[(who * 3 + 1) % HAIR.length];
    var long = who % 3 === 1;
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + (flip ? -s : s) + ' ' + s + ') rotate(' + p[2] + ')">' +
      line(p[0], LEGS, 4.8) + line('M0-36.500V-23', top, 11) + line(p[1], top, 3.8) +
      (long ? P('M-6.500-51C-7-43-6-40-4-38H3L5-50Z', F(hair)) : '') +
      dot(0.8, -49, 5.6, F(skin)) + P('M-5.200-48.500A6.200 6.200 0 0 1 6.600-51.500C3-50.500-1-51-5.200-48.500Z', F(hair)) + '</g>';
  }
  /** Someone sitting behind a table: head, shoulders and one hand on it. */
  function sat(x, y, s, who, flip) {
    var top = WEAR[who % WEAR.length], skin = SKIN[who % SKIN.length], hair = HAIR[(who * 3 + 1) % HAIR.length];
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + (flip ? -s : s) + ' ' + s + ')">' +
      (who % 3 === 1 ? P('M-10-31C-11-18-9-13-7-11H7L9-29Z', F(hair)) : '') +
      P('M-15 0C-15-13-8-17 0-17S15-13 15 0Z', F(top)) + dot(0, -26, 8.5, F(skin)) +
      P('M-8.800-25A9 9 0 0 1 9-28C4-28-3-29-8.800-25Z', F(hair)) + line('M12-5L20-1', top, 5) + '</g>';
  }

  // --------------------------------------------------------- the city behind
  function sky() { return box(L, T, R - L, B - T, v('sky')); }
  function sun(x, y) { return '<g class="sun">' + dot(x, y, 40, v('sun')) + '</g>'; }
  function towers(list, base, name) {
    return P(list.map(function (t) { return 'M' + t[0] + ' ' + base + 'V' + (base - t[2]) + 'h' + t[1] + 'V' + base + 'z'; }).join(''), v(name));
  }
  var BACK = {
    peak: function () {
      return P('M' + L + ' 262L-420 176L-300 214L-150 150L40 238L210 190L330 262ZM700 262L880 168L1010 214L1190 140L' + R + ' 262Z', v('far')) +
        P('M268 268L470 78C482 70 494 74 502 82L540 116L566 104L760 268Z', v('peak')) +
        P('M470 78C482 70 494 74 502 82L540 116L566 104L594 128L566 122L546 146L520 128L494 150L474 122L440 138L418 127Z', v('snow'));
    },
    skyline: function () {
      var a = [], b = [];
      for (var x = L, i = 0; x < R; i++) { var w = 34 + wob(i, 4) * 9; a.push([x, w, 70 + wob(i, 11) * 11]); x += w + 6; }
      for (x = L + 20, i = 3; x < R; i++) { w = 42 + wob(i, 5) * 8; b.push([x, w, 34 + wob(i, 7) * 11]); x += w + 10; }
      return towers(a, 268, 'far') + P('M516 268V92L532 66V30h5V66L553 92V268zM420 268V118h44l14 16v134z', v('peak')) + towers(b, 268, 'peak');
    },
    monument: function () {
      var b = [];
      for (var x = L, i = 3; x < R; i++) { var w = 60 + wob(i, 5) * 12; b.push([x, w, 22 + wob(i, 5) * 7]); x += w + 14; }
      return towers(b, 262, 'far') + P('M522 262L526 92L532 78L538 92L542 262Z', v('snow')) +
        P('M640 262V226h16c2-22 16-34 32-36V182h4v8c16 2 30 14 32 36h16v36z', v('snow'));
    },
    coast: function () {
      return P('M' + L + ' 226C-420 150-250 190-60 214S180 226 250 232V270H' + L + 'Z', v('far')) +
        box(L, 226, R - L, 60, v('peak')) + P('M640 228C760 186 900 176 1080 190S1400 200 ' + R + ' 180V250H640Z', v('far')) +
        P('M430 226L452 178V226ZM456 226V188L474 226Z', v('snow'));
    },
    hills: function () { return land(236, 60, 420, 0, 'far') + land(252, 40, 300, 1, 'peak'); }
  };
  var CITY_BACK = {
    sea: 'peak', pdx: 'peak', den: 'peak', la: 'peak', sf: 'coast', sd: 'coast',
    nyc: 'skyline', chi: 'skyline', bos: 'skyline', phl: 'skyline', dc: 'monument'
  };

  // ------------------------------------------------------------- rooms
  function room() { return box(L, T, R - L, B - T, v('wall')) + box(L, 322, R - L, B, v('floor')) + box(L, 316, R - L, 8, v('trim')); }
  /** Tall windows with the hills in them, repeated along the wall. */
  function windows(from, w, h, gap, y, arch) {
    var glass = '', hill = '', bars = '';
    for (var x = from - gap * 6; x < R; x += gap) {
      var top = arch ? 'V' + (y + w / 2) + 'a' + w / 2 + ' ' + w / 2 + ' 0 0 1 ' + w + ' 0V' : 'V' + y + 'h' + w + 'V';
      glass += 'M' + x + ' ' + (y + h) + top + (y + h) + 'z';
      hill += 'M' + x + ' ' + (y + h) + 'v' + -h * 0.26 + 'q' + w / 2 + ' ' + -h * 0.2 + ' ' + w + ' ' + -h * 0.04 + 'v' + h * 0.3 + 'z';
      bars += 'M' + (x + w / 2) + ' ' + y + 'v' + h + 'M' + x + ' ' + (y + h * 0.5) + 'h' + w;
    }
    return P(glass, v('glass')) + P(hill, v('mid')) + P(bars, vs('snow', 5));
  }
  function lamp(x, len) {
    return P('M' + x + ' ' + T + 'V' + len, vs('dark', 3)) + P('M' + (x - 34) + ' ' + (len + 30) + 'a34 34 0 0 1 68 0z', v('dark')) +
      P('M' + (x - 13) + ' ' + (len + 30) + 'a13 9 0 0 0 26 0z', v('sun'));
  }
  function table(x, y, w) {
    return P('M' + (x + 26) + ' ' + y + 'l-10 ' + 78 + 'M' + (x + w - 26) + ' ' + y + 'l10 ' + 78, vs('trunk', 9)) + box(x, y - 8, w, 15, v('wood'), 5);
  }
  function mug(x, y, c) { return box(x, y - 14, 13, 14, F(c), 2) + line('M' + (x + 13) + ' ' + (y - 10) + 'q6 3 0 7', c, 2.5); }

  // ------------------------------------------------------------- the scenes
  var SCENES = {
    trail: function (b) {
      return sky() + sun(188, 80) + b + land(262, 16, 260, 0, 'mid') + firRow(276, 46, 46, 'mid2') + land(294, 22, 420, 1, 'near') +
        P('M' + R + ' 288C1000 296 560 306 478 340C420 366 300 376 210 ' + B + 'H620C560 420 700 352 ' + R + ' 334Z', v('path')) +
        firs([[-560, 350, 130], [-430, 372, 160], [-300, 344, 120], [-190, 380, 150], [-60, 352, 128], [40, 360, 152], [112, 384, 122], [188, 350, 96],
          [716, 292, 92], [764, 306, 124], [850, 296, 100], [960, 300, 130], [1080, 294, 96], [1190, 304, 140], [1330, 298, 110]], 'deep') +
        man(470, 384, 1.3, 'run', 0) + man(532, 370, 1.18, 'run', 1) + man(592, 356, 1.06, 'run', 2);
    },
    ride: function (b) {
      function bike(x, y, s, who) {
        return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
          '<g fill="none" stroke="#22302f" stroke-width="2.600"><circle cx="-19" cy="-13" r="13"/><circle cx="21" cy="-13" r="13"/></g>' +
          line('M-19-13L-6-33H14L2-13ZM-6-33L2-13M14-33L21-13M12-39h8', WEAR[(who + 2) % 6], 3) +
          line('M-5-38L5-26L2-12', LEGS, 5) + line('M-5-40L4-57', WEAR[who], 11) + line('M5-56L12-46L18-40', WEAR[who], 3.8) +
          dot(9, -69, 5.800, F(SKIN[who % 5])) + P('M1.500-69a7.500 7.500 0 0 1 15-1.500z', F('#f1e5cf')) + '</g>';
      }
      return sky() + sun(188, 80) + b + land(268, 18, 300, 1, 'mid') + land(300, 12, 420, 0, 'near') +
        P('M' + L + ' 338H' + R + 'V396H' + L + 'Z', v('path')) + tree(90, 322, 118) + tree(700, 324, 142) + tree(-160, 322, 130) + tree(980, 322, 120) + tree(1260, 322, 138) + tree(-420, 322, 112) +
        bike(290, 380, 1.25, 4) + bike(420, 376, 1.2, 0) + bike(545, 380, 1.25, 3);
    },
    field: function (b) {
      return sky() + sun(188, 80) + b + land(270, 12, 240, 0, 'mid') + tree(40, 292, 92) + tree(-130, 292, 104) + tree(770, 292, 98) + tree(930, 292, 88) + tree(1160, 292, 104) +
        box(L, 290, R - L, B, v('near')) + P('M' + L + ' 330H' + R + 'M400 330C520 330 560 352 560 372S500 410 400 410S240 392 240 372S280 330 400 330', vs('path', 4)) +
        P('M610 318V242H742V318', vs('snow', 6)) + man(300, 388, 1.4, 'run', 2) + man(416, 372, 1.3, 'turn', 0) + man(560, 384, 1.35, 'stand', 4, true) + dot(356, 384, 9, v('snow'));
    },
    birds: function (b) {
      return sky() + sun(188, 80) + b + land(262, 14, 260, 1, 'mid') + firRow(272, 40, 52, 'mid2') + box(L, 276, R - L, 96, v('glass')) +
        P('M' + L + ' 306H-300M120 300H260M430 318H640M900 304H1100', vs('snow', 3)) + P('M' + L + ' 352C-200 336 60 340 300 366S700 384 ' + R + ' 360V' + B + 'H' + L + 'Z', v('near')) +
        P('M560 334C566 322 580 320 590 314C594 296 584 292 588 280C594 276 602 280 612 284C602 286 598 288 598 296C602 316 596 332 576 336V360h-3v-24z', v('snow')) +
        line('M400 86q12-12 22 0q10-12 22 0M462 120q9-9 17 0q8-9 17 0', '#2c3b44', 3) +
        man(236, 394, 1.5, 'look', 3) + man(306, 400, 1.45, 'look', 2) + man(168, 402, 1.4, 'stand', 1);
    },
    dance: function () {
      var bulbs = '';
      for (var i = 0; i < 42; i++) { var x = L + i * 53; bulbs += dot(x, (92 + Math.sin(x / 63.7) * 20).toFixed(1), 6.5, F('#e8bd5c')); }
      var d = 'M' + L + ' 92';
      for (x = L; x < R; x += 20) d += 'L' + x + ' ' + (84 + Math.sin(x / 63.7) * 20).toFixed(1);
      return room() + windows(60, 120, 170, 200, 112, true) + P(d, vs('dark', 2.500)) + bulbs +
        man(196, 388, 1.75, 'turn', 3) + man(272, 392, 1.75, 'turn', 1, true) + man(410, 380, 1.65, 'up', 2) + man(540, 392, 1.75, 'turn', 0) + man(616, 388, 1.75, 'turn', 4, true);
    },
    stage: function () {
      return box(L, T, R - L, B - T, v('dark')) + P('M400 -80L170 330H630Z', 'style="fill:var(--sc-sun);opacity:.22"') + box(L, 326, R - L, 30, v('wood')) + box(L, 350, R - L, B, v('trunk')) +
        P('M' + L + ' ' + T + 'H70C96 40 60 190 20 326H' + L + 'ZM' + R + ' ' + T + 'H730C704 40 740 190 780 326H' + R + 'Z', v('curtain')) +
        man(400, 330, 1.9, 'reach', 2) + line('M440 330V262', '#8f8a80', 3.500) + dot(441, 258, 6, F('#c9c2b4')) +
        man(268, 330, 1.75, 'stand', 0) + P('M250 282c-10 6-8 26 6 26s14-10 26-14l28-14-4-7-30 12c-8-6-18-8-26-3z', F('#c98b4b')) +
        man(540, 330, 1.75, 'reach', 4, true) + box(484, 286, 46, 7, F('#33302e'), 3) + line('M494 292L488 330M520 292L526 330', '#33302e', 4) +
        [70, 170, 290, 410, 530, 640, 740, -60, -170, 860, 970].map(function (x, i) { return dot(x, 408, 20, v('deep')) + P('M' + (x - 36) + ' 470c0-34 18-42 36-42s36 8 36 42z', v('deep')); }).join('');
    },
    studio: function () {
      return room() + windows(330, 150, 150, 420, 66, false) + lamp(180, 40) + lamp(640, 40) +
        P('M96 322L132 150M200 322L164 150M148 322V146', vs('trunk', 6)) + box(94, 166, 108, 90, v('snow'), 2) + P('M102 248V214L128 190L150 214L166 200L194 230V248Z', v('mid2')) + dot(176, 184, 8, F('#d9794f')) +
        man(242, 384, 1.75, 'reach', 1, true) + table(380, 330, 330) + sat(450, 322, 1.7, 0) + sat(560, 322, 1.7, 3, true) +
        P('M618 322c-14-10-14-34 0-42h22c14 8 14 32 0 42z', F('#b9563f')) + box(620, 272, 18, 9, F('#a04a35'), 3) + P('M486 322l26-9 28 9z', v('snow')) + mug(660, 322, '#5f8fa3');
    },
    bench: function () {
      return room() + lamp(250, 30) + lamp(560, 30) + box(96, 70, 610, 118, v('trim'), 4) +
        P('M140 92v54M134 146h12v26h-12zM190 92h30v14h-30zM202 106h7v62h-7zM262 94a15 15 0 1 0 1 0M262 120v48M330 92v76M322 92h16M560 92h70v50h-70zM400 96h100v10H400zM410 106v20M440 106v30M470 106v18M664 94v70', vs('dark', 5)) +
        table(120, 330, 560) + sat(220, 322, 1.7, 2) + sat(400, 322, 1.7, 1) + sat(570, 322, 1.7, 3, true) +
        P('M262 322l8-34h52l-8 34z', F('#41566b')) + P('M446 322v-30h44v30zM456 292v-12h24v12z', F('#d9794f')) + line('M620 320l-14-26 20-14', '#41566b', 6) + dot(626, 280, 5, F('#e2b04a'));
    },
    books: function () {
      var C = ['#2f5d62', '#c98b4b', '#7a4a58', '#4c7d6c', '#d9b56a', '#41566b', '#b9563f'], s = {};
      for (var x = L, i = 0; x < R; i++) {
        var w = 8 + wob(i, 3) * 2, h = 32 + wob(i, 5) * 4, c = C[(i * 5 + (i / 4 | 0)) % 7];
        s[c] = (s[c] || '') + 'M' + x + ' 316v' + -h + 'h' + w + 'v' + h + 'z'; x += w + 1.5;
      }
      return room() + windows(20, 150, 196, 206, 46, true) + box(L, 258, R - L, 66, v('trunk')) +
        Object.keys(s).map(function (k) { return P(s[k], F(k)); }).join('') + box(L, 314, R - L, 9, v('wood')) +
        table(196, 372, 410) + sat(270, 364, 1.65, 1) + sat(400, 364, 1.65, 3) + sat(530, 364, 1.65, 2, true) +
        P('M306 364l20-8 20 8 20-8v-4l-20 5-20-5-20 5zM446 364l18-7 18 7 18-7v-4l-18 5-18-5-18 5z', v('snow'));
    },
    write: function () {
      return room() + windows(290, 220, 190, 520, 60, false) + lamp(180, 50) + lamp(620, 50) +
        table(90, 340, 220) + table(490, 340, 220) + sat(180, 332, 1.8, 3) + sat(600, 332, 1.8, 1, true) +
        P('M214 332l10-10h44l-6 10zM520 332l8-10h42l-8 10z', v('snow')) + line('M232 326L246 304', '#d9794f', 4) + line('M556 326L546 304', '#e2b04a', 4) +
        mug(122, 332, '#5f8fa3') + mug(664, 332, '#b9563f') + P('M382 322h36l-5-26h-26z', F('#b9563f')) + P('M400 296C376 290 372 262 380 250C394 262 398 276 400 290C402 270 410 256 426 252C430 274 420 290 400 296Z', v('leaf2'));
    },
    table: function () {
      return room() + windows(66, 130, 150, 270, 84, false) + lamp(265, 56) + lamp(535, 56) +
        [150, 280, 410, 540, 650].map(function (x, i) { return sat(x, 340, 1.75, [4, 1, 0, 2, 3][i], i > 2); }).join('') + table(84, 348, 632) +
        P('M300 340h54v-5h-54zM310 335v-10h34v10z', F('#f1e5cf')) + P('M452 340a22 13 0 0 1 44 0z', F('#5f8fa3')) + dot(466, 328, 6, F('#d9794f')) + dot(480, 328, 6, F('#e2b04a')) +
        mug(208, 340, '#b9563f') + mug(390, 340, '#5f8fa3') + mug(596, 340, '#e2b04a');
    },
    garden: function (b) {
      function bed(x, y, w) {
        var d = '';
        for (var i = 0; i < w / 26; i++) d += 'M' + (x + 14 + i * 26) + ' ' + y + 'q-16-8-13-22q13 2 13 14q0-16 13-18q2 16-13 26z';
        return P(d, v('leaf2')) + box(x, y - 2, w, 22, v('wood'), 3);
      }
      return sky() + sun(188, 80) + b + land(264, 16, 280, 1, 'mid') + land(296, 14, 440, 0, 'near') + tree(80, 318, 130) + tree(706, 320, 150) + tree(-150, 316, 120) + tree(-400, 318, 140) + tree(950, 318, 126) + tree(1230, 318, 146) +
        bed(-330, 372, 270) + bed(160, 360, 210) + bed(470, 360, 200) + bed(860, 372, 270) +
        man(410, 394, 1.55, 'reach', 0, true) + man(266, 340, 1.300, 'reach', 2) + man(590, 340, 1.300, 'walk', 3) + line('M424 392L452 330', '#6d4a30', 4) + P('M418 390l12 5-4 14c-8 0-12-6-12-12z', F('#5f6b70'));
    },
    sorting: function () {
      function crate(x, y, w, c) {
        return box(x, y - 34, w, 34, v('wood'), 3) + P('M' + x + ' ' + (y - 22) + 'h' + w + 'M' + x + ' ' + (y - 11) + 'h' + w, vs('trunk', 2)) +
          [0, 1, 2, 3].map(function (i) { return dot(x + 11 + i * (w - 22) / 3, y - 38, 8.5, F(c)); }).join('');
      }
      return room() + windows(60, 170, 96, 250, 60, false) + box(L, 196, R - L, 8, v('trim')) +
        man(180, 392, 1.75, 'reach', 4) + man(352, 344, 1.65, 'stand', 1) + man(470, 344, 1.65, 'reach', 3) + man(640, 392, 1.75, 'reach', 0, true) + table(226, 340, 360) +
        crate(244, 332, 74, '#d9794f') + crate(372, 332, 74, '#7fa05a') + crate(496, 332, 74, '#e2b04a') + crate(-60, 392, 90, '#7fa05a') + crate(740, 392, 90, '#d9794f') + crate(746, 350, 78, '#e2b04a');
    },
    sit: function () {
      function calm(x, y, s, who) {
        return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' + P('M-24 4a24 6 0 0 1 48 0z', F('#b9563f')) + line('M-3-6L-19-2L-4 0M3-6L19-2L4 0', LEGS, 7) +
          P('M-9-6C-10-22-7-28 0-28S10-22 9-6Z', F(WEAR[who])) + line('M-7-23L-14-12L-8-7M7-23L14-12L8-7', WEAR[who], 4) + dot(0, -36, 6.500, F(SKIN[who % 5])) +
          P('M-6.800-35a7 7 0 0 1 13.600 0c-4-3-9-3-13.600 0z', F(HAIR[who % 5])) + '</g>';
      }
      return room() + windows(20, 180, 214, 220, 48, true) + calm(190, 378, 1.9, 2) + calm(332, 366, 1.75, 1) + calm(470, 366, 1.75, 4) + calm(612, 378, 1.9, 0) +
        P('M386 398h28v-8h-28z', v('trunk')) + box(394, 372, 12, 18, v('snow'), 2) + P('M400 370c-6-6-1-9 0-15c3 6 6 9 0 15z', v('sun'));
    },
    dogs: function (b) {
      function dog(x, y, s, c) {
        return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' + line('M-13-12L-16 0M-9-12L-7 0M9-12L7 0M13-12L16 0', c, 4) + line('M-12-16H12', c, 11) + line('M-15-18L-24-27', c, 3.600) +
          line('M13-19L18-27', c, 7) + P('M12-34h11l9 5v4H14z', F(c)) + P('M12-34l-3 11 6-2z', F('#33272a')) + '</g>';
      }
      return sky() + sun(188, 80) + b + land(266, 14, 260, 0, 'mid') + tree(110, 312, 120) + tree(700, 312, 134) + tree(-120, 310, 112) + tree(900, 310, 118) + tree(1180, 312, 140) + tree(-420, 312, 126) + land(302, 12, 420, 1, 'near') +
        P('M' + L + ' 352C0 340 500 356 ' + R + ' 344V396C700 410 200 392 ' + L + ' 404Z', v('path')) +
        line('M298 344L346 362M470 340L524 360', '#2c3b44', 2) + man(286, 386, 1.55, 'walk', 0) + dog(340, 386, 1.350, '#a8764c') + man(458, 382, 1.5, 'walk', 1) + dog(520, 384, 1.2, '#4a3b33') + dog(210, 390, 1.1, '#f1e5cf');
    }
  };

  var SCENE_OF = {
    outdoors: 'trail', running: 'trail', fitness: 'trail', cycling: 'ride', sports: 'field', nature: 'birds', animals: 'dogs',
    dance: 'dance', lgbtq: 'dance', music: 'stage', theater: 'stage',
    art: 'studio', crafts: 'studio', filmphoto: 'studio', making: 'bench', tech: 'bench',
    books: 'books', writing: 'write', mentoring: 'books', games: 'table', language: 'table', food: 'table', social: 'table',
    newcomer: 'table', parents: 'table', support: 'table', gardening: 'garden', environment: 'garden',
    volunteering: 'sorting', civic: 'sorting', stillness: 'sit', faith: 'sit',
    // The six groups, for the tiles that ask what you miss.
    move: 'trail', make: 'studio', think: 'books', grow: 'garden', give: 'sorting', belong: 'table'
  };
  var INDOORS = { dance: 1, stage: 1, studio: 1, bench: 1, books: 1, write: 1, table: 1, sorting: 1, sit: 1 };

  /** What stands behind a city, from its name or whatever was typed. */
  function backFor(city) {
    var F = g.FYC;
    if (!city || !F || !F.cities) return 'hills';
    var hit = F.cities.filter(function (c) { return c.name === city; })[0];
    if (!hit && F.findCity) hit = F.findCity(city);
    return (hit && CITY_BACK[hit.id]) || 'hills';
  }

  function sceneFor(ids) {
    for (var i = 0; i < (ids || []).length; i++) if (SCENE_OF[ids[i]]) return SCENE_OF[ids[i]];
    return 'table';
  }

  /* Built once per scene and city, then cloned: Explore draws twelve. */
  var CACHE = {};

  /** The picture for a place: its interests, first one first, and its city. */
  function picture(ids, city, cls) {
    var name = sceneFor(ids), back = INDOORS[name] ? '' : backFor(city), key = name + ':' + back;
    if (!CACHE[key]) {
      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 800 420');
      svg.setAttribute('preserveAspectRatio', 'xMidYMax meet');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      // Fixed strings from this file only; nothing anyone typed reaches here.
      svg.innerHTML = SCENES[name](back ? BACK[back]() : '');
      CACHE[key] = svg;
    }
    var out = CACHE[key].cloneNode(true);
    out.setAttribute('class', 'picture' + (cls ? ' ' + cls : ''));
    return out;
  }

  g.FYC_SCENES = { picture: picture, sceneFor: sceneFor, backFor: backFor, SCENE_OF: SCENE_OF, names: Object.keys(SCENES) };
}(typeof window !== 'undefined' ? window : globalThis));
