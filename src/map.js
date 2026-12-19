/* community_finder — a small map of places (2026-12-19).
 *
 * Pins for listings on map tiles: drag to pan, wheel, pinch or
 * the buttons to zoom, arrow keys and +/- when it has focus. No library:
 * the page allows only its own scripts, and this needs a fraction of one.
 *
 * The tiles are the one thing in the app that comes from somewhere else,
 * and they come only once the map is opened. The tile source (src/data/
 * tiles.js) sees which tiles are asked for, which is the area being looked
 * at; privacy.html says so.
 *
 * FYC.map.project / unproject / fit are pure and tested in Node. The rest
 * needs a DOM.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  var TILE = 256;
  var MIN_Z = 9, MAX_Z = 17;
  // The source is named once, in src/data/tiles.js.
  function source() { return FYC.TILES; }
  function tileUrl(z, x, y) {
    return source().url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }

  /** Web Mercator: degrees to world pixels at zoom z. */
  function project(lat, lng, z) {
    var s = TILE * Math.pow(2, z);
    var sin = Math.sin(lat * Math.PI / 180);
    sin = Math.max(-0.9999, Math.min(0.9999, sin));
    return {
      x: (lng + 180) / 360 * s,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s
    };
  }
  function unproject(x, y, z) {
    var s = TILE * Math.pow(2, z);
    var n = Math.PI - 2 * Math.PI * y / s;
    return { lat: 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng: x / s * 360 - 180 };
  }

  /**
   * The centre and the highest zoom at which every point fits in w x h with
   * `pad` pixels to spare. One point: zoom 14 around it.
   */
  function fit(points, w, h, pad) {
    if (!points.length) return null;
    pad = pad == null ? 40 : pad;
    var lats = points.map(function (p) { return p.lat; }), lngs = points.map(function (p) { return p.lng; });
    var b = { s: Math.min.apply(null, lats), n: Math.max.apply(null, lats), w: Math.min.apply(null, lngs), e: Math.max.apply(null, lngs) };
    var z = points.length === 1 ? 14 : MAX_Z - 2;
    for (; z > MIN_Z; z--) {
      var a = project(b.n, b.w, z), c = project(b.s, b.e, z);
      if (c.x - a.x <= w - 2 * pad && c.y - a.y <= h - 2 * pad) break;
    }
    return { lat: (b.n + b.s) / 2, lng: (b.w + b.e) / 2, z: z };
  }

  /**
   * Draw a map into `host`.
   * @param {HTMLElement} host
   * @param {{pins: {id:string, lat:number, lng:number, label:string, area?:boolean, group?:string}[],
   *          view?: {lat:number, lng:number, z:number}, selected?: string,
   *          onPick: function(string), onMove?: function({lat,lng,z})}} opts
   * @returns {{select: function(string), destroy: function()}}
   */
  function draw(host, opts) {
    var doc = host.ownerDocument;
    var box = doc.createElement('div');
    box.className = 'map';
    box.tabIndex = 0;
    box.setAttribute('role', 'application');
    box.setAttribute('aria-roledescription', 'map');
    box.setAttribute('aria-label', 'Map of ' + opts.pins.length + ' places. Arrow keys pan, plus and minus zoom.');
    var tiles = doc.createElement('div'); tiles.className = 'map-tiles';
    var pinsLayer = doc.createElement('div'); pinsLayer.className = 'map-pins';
    box.appendChild(tiles); box.appendChild(pinsLayer);

    var zoomBox = doc.createElement('div'); zoomBox.className = 'map-zoom';
    function zbtn(text, label, d) {
      var b = doc.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label);
      b.addEventListener('click', function (e) { e.stopPropagation(); zoomAt(z + d, w / 2, h / 2); });
      zoomBox.appendChild(b);
    }
    zbtn('+', 'Zoom in', 1); zbtn('\u2212', 'Zoom out', -1);
    box.appendChild(zoomBox);

    var credit = doc.createElement('p'); credit.className = 'map-credit';
    var a = doc.createElement('a'); a.href = source().attributionUrl; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = source().attribution;
    credit.appendChild(a); box.appendChild(credit);

    var offline = doc.createElement('p'); offline.className = 'map-offline'; offline.hidden = true;
    offline.textContent = 'The map needs a connection. The pins are where the places are.';
    box.appendChild(offline);

    host.appendChild(box);

    var w = box.clientWidth || 600, h = box.clientHeight || 400;
    var start = opts.view || fit(opts.pins, w, h) || { lat: 39.74, lng: -104.99, z: 12 };
    var z = Math.max(MIN_Z, Math.min(MAX_Z, start.z));
    var c = project(start.lat, start.lng, z);       // centre, in world px at z
    var selected = opts.selected || null;
    var pinEls = {};
    var tileEls = {};
    var failed = 0, loaded = 0;

    opts.pins.forEach(function (p) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'map-pin' + (p.area ? ' area' : '') + (p.faint ? ' faint' : '');
      if (p.group) b.setAttribute('data-group', p.group);
      b.setAttribute('data-id', p.id);
      b.setAttribute('aria-label', p.label + (p.area ? ' (around here)' : ''));
      b.title = p.label;
      // A click from the keyboard (detail 0) is never the end of a drag.
      b.addEventListener('click', function (e) { e.stopPropagation(); if (!moved || e.detail === 0) opts.onPick(p.id); });
      pinsLayer.appendChild(b);
      pinEls[p.id] = { el: b, p: p };
    });

    function place() {
      w = box.clientWidth || w; h = box.clientHeight || h;
      var ox = c.x - w / 2, oy = c.y - h / 2;
      // Tiles in view, plus one ring, so a drag does not show gaps.
      var n = Math.pow(2, z);
      var x0 = Math.floor(ox / TILE) - 1, x1 = Math.floor((ox + w) / TILE) + 1;
      var y0 = Math.max(0, Math.floor(oy / TILE) - 1), y1 = Math.min(n - 1, Math.floor((oy + h) / TILE) + 1);
      var keep = {};
      for (var tx = x0; tx <= x1; tx++) {
        for (var ty = y0; ty <= y1; ty++) {
          var key = z + '/' + tx + '/' + ty;
          keep[key] = true;
          var img = tileEls[key];
          if (!img) {
            img = doc.createElement('img');
            img.alt = ''; img.draggable = false; img.decoding = 'async';
            img.referrerPolicy = 'strict-origin-when-cross-origin';
            img.className = 'map-tile';
            img.addEventListener('load', function () { loaded++; this.classList.add('in'); offline.hidden = true; });
            img.addEventListener('error', function () { failed++; if (!loaded) offline.hidden = false; });
            var wx = ((tx % n) + n) % n;
            img.src = tileUrl(z, wx, ty);
            tileEls[key] = img;
            tiles.appendChild(img);
          }
          img.style.transform = 'translate(' + Math.round(tx * TILE - ox) + 'px,' + Math.round(ty * TILE - oy) + 'px)';
        }
      }
      Object.keys(tileEls).forEach(function (k) {
        if (!keep[k]) { tileEls[k].remove(); delete tileEls[k]; }
      });
      Object.keys(pinEls).forEach(function (id) {
        var pe = pinEls[id], q = project(pe.p.lat, pe.p.lng, z);
        pe.el.style.transform = 'translate(' + Math.round(q.x - ox) + 'px,' + Math.round(q.y - oy) + 'px)';
        pe.el.classList.toggle('on', id === selected);
      });
      if (opts.onMove) {
        var ll = unproject(c.x, c.y, z);
        opts.onMove({ lat: ll.lat, lng: ll.lng, z: z });
      }
    }

    function zoomAt(nz, px, py) {
      nz = Math.max(MIN_Z, Math.min(MAX_Z, nz));
      if (nz === z) return;
      // Keep the point under (px, py) where it is.
      var wx = c.x - w / 2 + px, wy = c.y - h / 2 + py;
      var k = Math.pow(2, nz - z);
      c = { x: wx * k - px + w / 2, y: wy * k - py + h / 2 };
      z = nz;
      box.classList.add('zooming');
      setTimeout(function () { box.classList.remove('zooming'); }, 160);
      place();
    }

    // Pointers: one drags, two pinch.
    var pointers = {};
    var moved = false;
    var dragFrom = null, pinchFrom = null;
    box.addEventListener('pointerdown', function (e) {
      if (e.target.closest && e.target.closest('.map-zoom, .map-credit')) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      moved = false;
      dragFrom = { x: e.clientX, y: e.clientY, c: { x: c.x, y: c.y } };
      var ids = Object.keys(pointers);
      if (ids.length === 2) {
        var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
        pinchFrom = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y), z: z };
      }
    });
    box.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2 && pinchFrom) {
        var p1 = pointers[ids[0]], p2 = pointers[ids[1]];
        var r = Math.hypot(p1.x - p2.x, p1.y - p2.y) / pinchFrom.d;
        var want = pinchFrom.z + Math.round(Math.log(r) / Math.LN2);
        if (want !== z) {
          var rect = box.getBoundingClientRect();
          zoomAt(want, (p1.x + p2.x) / 2 - rect.left, (p1.y + p2.y) / 2 - rect.top);
        }
        moved = true;
        return;
      }
      if (!dragFrom) return;
      var dx = e.clientX - dragFrom.x, dy = e.clientY - dragFrom.y;
      if (!moved && Math.abs(dx) + Math.abs(dy) > 4) {
        moved = true;
        // Captured only once it is a drag: captured from the press, the
        // click would land on the map and never on the pin pressed.
        if (box.setPointerCapture) box.setPointerCapture(e.pointerId);
      }
      if (!moved) return;
      box.classList.add('dragging');
      c = { x: dragFrom.c.x - dx, y: dragFrom.c.y - dy };
      place();
    });
    function lift(e) {
      delete pointers[e.pointerId];
      var left = Object.keys(pointers);
      if (left.length < 2) pinchFrom = null;
      // One finger left after a pinch drags on from where it is, at the zoom
      // the pinch ended on.
      if (left.length === 1) dragFrom = { x: pointers[left[0]].x, y: pointers[left[0]].y, c: { x: c.x, y: c.y } };
      if (!left.length) { dragFrom = null; box.classList.remove('dragging'); }
    }
    box.addEventListener('pointerup', lift);
    box.addEventListener('pointercancel', lift);

    var wheelAt = 0;
    box.addEventListener('wheel', function (e) {
      e.preventDefault();
      var now = Date.now();
      if (now - wheelAt < 180 || Math.abs(e.deltaY) < 4) return;
      wheelAt = now;
      var rect = box.getBoundingClientRect();
      zoomAt(z + (e.deltaY < 0 ? 1 : -1), e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    box.addEventListener('dblclick', function (e) {
      var rect = box.getBoundingClientRect();
      zoomAt(z + 1, e.clientX - rect.left, e.clientY - rect.top);
    });
    box.addEventListener('keydown', function (e) {
      if (e.target !== box) return;
      var step = 80, k = e.key;
      if (k === 'ArrowLeft') c.x -= step; else if (k === 'ArrowRight') c.x += step;
      else if (k === 'ArrowUp') c.y -= step; else if (k === 'ArrowDown') c.y += step;
      else if (k === '+' || k === '=') return (e.preventDefault(), zoomAt(z + 1, w / 2, h / 2));
      else if (k === '-' || k === '_') return (e.preventDefault(), zoomAt(z - 1, w / 2, h / 2));
      else return;
      e.preventDefault();
      place();
    });

    var ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () { place(); }) : null;
    if (ro) ro.observe(box);
    place();

    return {
      /** Mark a pin as the chosen one, and bring it into view if it is off. */
      select: function (id) {
        selected = id;
        var pe = id && pinEls[id];
        if (pe) {
          var q = project(pe.p.lat, pe.p.lng, z);
          var ox = c.x - w / 2, oy = c.y - h / 2;
          if (q.x - ox < 30 || q.x - ox > w - 30 || q.y - oy < 30 || q.y - oy > h - 30) c = { x: q.x, y: q.y };
        }
        place();
      },
      destroy: function () { if (ro) ro.disconnect(); box.remove(); }
    };
  }

  FYC.map = { project: project, unproject: unproject, fit: fit, draw: draw, tileUrl: tileUrl, MIN_Z: MIN_Z, MAX_Z: MAX_Z };
  g.FYC = FYC;
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC.map;
})(typeof globalThis !== 'undefined' ? globalThis : this);
