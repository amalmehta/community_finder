/* community_finder — when a place's first step next happens.
 *
 * Each curated listing says when it runs in words ("Saturday mornings,
 * every week"), and src/data/schedules.js says the same thing as data: the
 * days, the part of the day, and, only where the organisation's own page
 * states it, the start time. This turns that into dates: the next few days
 * it runs, a line for Up next ("Sat 20 Dec, 8am · tomorrow"), and a calendar
 * file.
 *
 * Dates are worked out in the city's own time zone, not the device's, so
 * someone in another time zone planning a Saturday in Chicago still gets the
 * Saturday in Chicago.
 *
 * How sure a schedule is decides how much it says:
 *   'time'  a day and a start time from the organisation's page: a date, a
 *           time, a timed calendar event.
 *   'day'   the days it runs, every week, and nothing loose about them: a date
 *           and the part of the day.
 *   'loose' it runs "most weekends", "in season", or every day: no date is
 *           claimed. The days it usually runs are still offered when you pick
 *           one, as long as they are not every day.
 * A wrong date is worse than none, so anything in doubt is 'loose'.
 *
 * Works as a plain <script> and as a require() in Node (tests). Pure: every
 * function takes the time it is asked about.
 */
(function (g) {
  'use strict';
  var FYC = g.FYC || require('./data/core.js');

  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  // The curated cities' time zones. A city missing here falls back to the
  // device's, and the test suite checks that none is missing.
  var TZ = {
    sf: 'America/Los_Angeles', la: 'America/Los_Angeles', sd: 'America/Los_Angeles',
    sea: 'America/Los_Angeles', pdx: 'America/Los_Angeles',
    den: 'America/Denver',
    atx: 'America/Chicago', chi: 'America/Chicago', msp: 'America/Chicago',
    nyc: 'America/New_York', bos: 'America/New_York', phl: 'America/New_York', dc: 'America/New_York'
  };

  // When a part of the day is over, in minutes after midnight: a Saturday
  // morning thing is still "today" at 9am and not at 1pm.
  var PART_END = { morning: 12 * 60, afternoon: 17 * 60, evening: 22 * 60 };
  var PART_LABEL = { morning: 'morning', afternoon: 'afternoon', evening: 'evening' };
  var MAX_AHEAD = 400;   // days to look ahead before giving up (a season can be long)

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /** The date and the minute of the day in a time zone, at `now` (ms). */
  function localNow(tz, now) {
    var d = new Date(now);
    if (tz) {
      try {
        var parts = {};
        new Intl.DateTimeFormat('en-US', {
          timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
        }).formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
        return {
          date: parts.year + '-' + parts.month + '-' + parts.day,
          minute: (+parts.hour % 24) * 60 + (+parts.minute)
        };
      } catch (e) { /* no such zone here: the device's own */ }
    }
    return {
      date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
      minute: d.getHours() * 60 + d.getMinutes()
    };
  }

  // Calendar arithmetic on 'YYYY-MM-DD', done in UTC so no daylight-saving
  // change can move a day.
  function utc(iso) { return new Date(iso + 'T00:00:00Z'); }
  function addDays(iso, n) {
    var d = utc(iso);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function between(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }

  function minutes(hhmm) {
    var m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
    return m ? +m[1] * 60 + (+m[2]) : null;
  }

  /** Whether `iso` is the nth such weekday of its month (nth -1: the last). */
  function nthOk(iso, nth) {
    if (!nth) return true;
    var day = +iso.slice(8, 10);
    if (nth > 0) return Math.ceil(day / 7) === nth;
    return utc(addDays(iso, 7)).getUTCMonth() !== utc(iso).getUTCMonth();
  }

  /** How much a schedule can honestly say: 'time', 'day', 'loose' or null. */
  function precision(s) {
    if (!s || !s.days || !s.days.length) return null;
    if (s.loose) return 'loose';
    if (s.seasonal && !s.months) return 'loose';
    if (s.every === 'month' && !s.nth) return 'loose';
    if (s.at) return 'time';
    if (s.days.length === 7) return 'loose';
    return 'day';
  }

  /**
   * The next `n` days the schedule runs, from `now`, in the city's time.
   * Today counts while its start time (or, without one, its part of the day)
   * is still ahead.
   * @returns {{date:string, at:(string|null), inDays:number}[]}
   */
  function next(s, tz, now, n) {
    if (!s || !s.days || !s.days.length) return [];
    n = n || 1;
    var here = localNow(tz, now);
    var start = minutes(s.at);
    var ends = start != null ? start : PART_END[s.part] || 17 * 60;
    var out = [];
    for (var i = 0; i < MAX_AHEAD && out.length < n; i++) {
      var iso = addDays(here.date, i);
      if (i === 0 && here.minute >= ends) continue;
      var d = utc(iso);
      if (s.days.indexOf(DAYS[d.getUTCDay()]) === -1) continue;
      if (s.months && s.months.indexOf(d.getUTCMonth() + 1) === -1) continue;
      if (s.every === 'month' && !nthOk(iso, s.nth)) continue;
      out.push({ date: iso, at: s.at || null, inDays: i });
    }
    return out;
  }

  /** "8am", "6:30pm". */
  function clock(hhmm) {
    var m = minutes(hhmm);
    if (m == null) return '';
    var h = Math.floor(m / 60), mm = m % 60;
    var h12 = h % 12 || 12;
    return h12 + (mm ? ':' + pad(mm) : '') + (h < 12 ? 'am' : 'pm');
  }

  /** "Sat 20 Dec", in the reader's locale, for a calendar date. */
  function dayLabel(iso, locale) {
    try {
      return utc(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    } catch (e) { return iso; }
  }

  function relative(inDays) {
    if (inDays === 0) return 'today';
    if (inDays === 1) return 'tomorrow';
    return 'in ' + inDays + ' days';
  }

  /**
   * The line Up next and a listing show: "Sat 20 Dec, 8am · tomorrow", or
   * "Sat 20 Dec, morning · in 3 days". Null unless the schedule is sure
   * enough for a date ('time' or 'day').
   */
  function label(s, tz, now, locale) {
    var p = precision(s);
    if (p !== 'time' && p !== 'day') return null;
    var occ = next(s, tz, now, 1)[0];
    if (!occ) return null;
    var when = p === 'time' ? clock(occ.at) : PART_LABEL[s.part] || '';
    return dayLabel(occ.date, locale) + (when ? ', ' + when : '') + ' \u00b7 ' + relative(occ.inDays);
  }

  /**
   * Days to offer when picking one for a buddy: the next `n` days it
   * usually runs. Null when that would be every day, which says nothing.
   */
  function suggest(s, tz, now, n) {
    if (!s || !s.days || s.days.length === 7) return null;
    var occ = next(s, tz, now, n || 3);
    return occ.length ? occ : null;
  }

  // ---------- the calendar file ----------
  function icsText(s) {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }
  /** Lines over 75 octets are folded, as RFC 5545 asks. */
  function fold(line) {
    var out = [], cur = '';
    Array.from(line).forEach(function (ch) {
      if (unescape(encodeURIComponent(cur + ch)).length > (out.length ? 74 : 75)) { out.push(cur); cur = ch; }
      else cur += ch;
    });
    out.push(cur);
    return out.join('\r\n ');
  }
  function stamp(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
  }

  /** The instant a wall-clock time in `tz` happens, as ms: a first guess at
   *  UTC, corrected by the zone's offset at that guess, twice for the hour a
   *  clock change moves. */
  function wallToUtc(iso, minute, tz) {
    var guess = Date.parse(iso + 'T00:00:00Z') + minute * 60000;
    if (!tz) return guess;
    var t = guess;
    for (var i = 0; i < 2; i++) {
      var here = localNow(tz, t);
      var shown = Date.parse(here.date + 'T00:00:00Z') + here.minute * 60000;
      t += guess - shown;
    }
    return t;
  }

  /**
   * An .ics for one occurrence of a place's first step. A start time makes
   * it a timed event at the city's own time (an hour long unless the
   * schedule says, written in UTC); without one, an all-day event that says to check the time.
   * @param {Object} org a curated listing
   * @param {{date:string, at:(string|null)}} occ from next()
   * @param {number} now ms, for the DTSTAMP
   */
  function ics(org, occ, now) {
    var s = org.firstStep && org.firstStep.schedule || {};
    var tz = TZ[org.cityId];
    var day = occ.date.replace(/-/g, '');
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Community Finder//Schedules//EN',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + org.id + '-' + day + '@community-finder', 'DTSTAMP:' + stamp(now)];
    var start = minutes(occ.at);
    if (start != null) {
      var end = minutes(s.end);
      if (end == null || end <= start) end = start + 60;
      // In UTC: a TZID would need a VTIMEZONE block that strict calendars
      // (Outlook) insist on, and the instant is all a calendar needs.
      lines.push('DTSTART:' + stamp(wallToUtc(occ.date, start, tz)));
      lines.push('DTEND:' + stamp(wallToUtc(occ.date, end, tz)));
    } else {
      lines.push('DTSTART;VALUE=DATE:' + day);
      lines.push('DTEND;VALUE=DATE:' + addDays(occ.date, 1).replace(/-/g, ''));
    }
    var step = org.firstStep || {};
    var desc = [step.label, step.when, start == null ? 'Check the page for the time before you go.' : '',
      step.url || org.url].filter(Boolean).join('\n');
    lines.push(fold('SUMMARY:' + icsText(org.name + ': ' + (step.label || 'first step'))));
    lines.push(fold('DESCRIPTION:' + icsText(desc)));
    if (org.neighborhood) lines.push(fold('LOCATION:' + icsText(org.neighborhood + ', ' + (org.cityName || ''))));
    lines.push(fold('URL:' + (step.url || org.url)));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  /** Attach each schedule to its listing's first step. Unknown ids throw,
   *  so a renamed listing cannot quietly lose its schedule. */
  function attach(map) {
    var byId = {};
    FYC.allOrgs().forEach(function (o) { byId[o.id] = o; });
    Object.keys(map).forEach(function (id) {
      if (!byId[id]) throw new Error('schedules.js: no listing "' + id + '"');
      if (map[id]) byId[id].firstStep.schedule = map[id];
    });
  }

  /** The schedule line for a listing, with its city's zone filled in. */
  function forOrg(org, now, locale) {
    var s = org && org.firstStep && org.firstStep.schedule;
    return s ? label(s, TZ[org.cityId], now, locale) : null;
  }
  function suggestFor(org, now, n) {
    var s = org && org.firstStep && org.firstStep.schedule;
    return s ? suggest(s, TZ[org.cityId], now, n) : null;
  }
  function nextFor(org, now) {
    var s = org && org.firstStep && org.firstStep.schedule;
    var p = precision(s);
    if (p !== 'time' && p !== 'day') return null;
    return next(s, TZ[org.cityId], now, 1)[0] || null;
  }

  FYC.schedule = {
    DAYS: DAYS, TZ: TZ,
    precision: precision, next: next, label: label, suggest: suggest,
    clock: clock, dayLabel: dayLabel, ics: ics, attach: attach,
    forOrg: forOrg, suggestFor: suggestFor, nextFor: nextFor,
    _localNow: localNow
  };

  g.FYC = FYC;
  if (typeof module !== 'undefined' && module.exports) module.exports = FYC.schedule;
})(typeof globalThis !== 'undefined' ? globalThis : this);
