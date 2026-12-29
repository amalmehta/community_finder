/* Link checker: every URL in the dataset must actually resolve.
 * Run: node tools/check-links.js [--all]
 * By default checks curated org URLs + first-step URLs. --all adds the
 * universal directory URLs too.
 */
'use strict';
var path = require('path');
var { execFile } = require('child_process');
var root = path.join(__dirname, '..');

require(path.join(root, 'src/data/core.js'));
// The city files, read off the directory. This was a hand-written list of
// thirteen ids, which meant adding a city to the app and forgetting to add it
// here left every one of its listings unchecked — with nothing to
// say so, because everything it did check still passed.
var cityFiles = require('fs').readdirSync(path.join(root, 'src/data'))
  .filter(function (f) { return /^city-.+\.js$/.test(f); })
  .sort();
cityFiles.forEach(function (f) { require(path.join(root, 'src/data', f)); });
require(path.join(root, 'src/data/universal.js'));
require(path.join(root, 'src/schedule.js'));
require(path.join(root, 'src/data/schedules.js'));
var FYC = globalThis.FYC;

var UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36';

var targets = [];
function add(url, label) {
  if (!url) return;
  if (targets.some(function (t) { return t.url === url; })) return;
  targets.push({ url: url, label: label });
}
FYC.allOrgs().forEach(function (o) {
  add(o.url, o.name);
  add(o.firstStep && o.firstStep.url, o.name + ' (first step)');
  // The page a start time was read from: if it goes, the time is unchecked.
  var sch = o.firstStep && o.firstStep.schedule;
  add(sch && sch.source, o.name + ' (schedule source)');
});
if (process.argv.indexOf('--all') !== -1) {
  FYC.buildUniversal('Boise, ID', Object.keys(FYC.INTERESTS)).forEach(function (o) {
    add(o.url.split('?')[0], o.name + ' (universal)');
  });
}

function check(t, insecure) {
  return new Promise(function (resolve) {
    execFile('curl', (insecure ? ['-k'] : []).concat([
      '-sS', '-L', '--max-redirs', '12', '-o', '/dev/null', '-m', '25',
      '-w', '%{http_code} %{url_effective}',
      '-A', UA, t.url
    ]), function (err, stdout, stderr) {
      if (err) {
        var msg = String(stderr || err.message).replace(/\s+/g, ' ').trim();
        return resolve(Object.assign({}, t, { code: 0, note: msg.slice(0, 160) }));
      }
      var parts = String(stdout).trim().split(' ');
      resolve(Object.assign({}, t, { code: Number(parts[0]), final: parts[1] }));
    });
  });
}

/** A certificate curl cannot follow is often one a browser can, so that alone
 *  is not a dead link. The page behind it still can be: on 2026-12-28 a 404
 *  had sat under "unverifiable" for months. Look past the certificate, only
 *  to read the status. */
async function settle(t) {
  var r = await check(t);
  if (/local issuer certificate/i.test(r.note || '')) {
    var again = await check(t, true);
    if (again.code >= 400 && [403, 405, 429].indexOf(again.code) === -1) {
      return Object.assign(again, { note: 'behind an incomplete certificate' });
    }
  }
  return r;
}

/** "www.example.org" and "example.org" are one site. */
function site(url) {
  try { return new URL(url).hostname.split('.').slice(-2).join('.'); } catch (e) { return ''; }
}

(async function () {
  console.log('Checking ' + targets.length + ' URLs…\n');
  var results = [];
  var CONCURRENCY = 16;
  for (var i = 0; i < targets.length; i += CONCURRENCY) {
    results = results.concat(await Promise.all(targets.slice(i, i + CONCURRENCY).map(function (t) { return settle(t); })));
    process.stdout.write('.');
  }
  console.log('\n');

  var bad = results.filter(function (r) { return !(r.code >= 200 && r.code < 400); });

  // A site refusing an automated request, sitting behind a virtual queue, or
  // being intercepted by a local TLS proxy is not the same as a dead link.
  function unverifiable(r) {
    if (r.code === 403 || r.code === 405 || r.code === 429) return true;
    if (r.code) return false;              // it answered, and the answer was no
    var n = (r.note || '').toLowerCase();
    // Both of these stop a browser too: a certificate for another name, and
    // a page that redirects to itself. A queue (NYRR's) also loops.
    if (/no alternative certificate|does not match target/.test(n)) return false;
    if (/maximum .* redirects/.test(n)) return /nyrr\.org/.test(r.url);
    return /secure connection|ssl|certificate|proxy|timed out|timeout|operation too slow/.test(n);
  }
  var soft = bad.filter(unverifiable);
  var hard = bad.filter(function (r) { return soft.indexOf(r) === -1; });

  if (soft.length) {
    console.log('Unverifiable from this network (bot-blocked, queued, or proxy-intercepted — not evidence of a dead link):');
    soft.forEach(function (r) { console.log('  ' + (r.code || 'ERR') + '  ' + r.label + '  ' + r.url); });
    console.log('');
  }
  // Still answers, from somewhere else. Usually a new address to copy in
  // before the old one lapses; now and then somebody else's page.
  var moved = results.filter(function (r) {
    return bad.indexOf(r) === -1 && r.final && site(r.final) !== site(r.url);
  });
  if (moved.length) {
    console.log('Moved to another domain (check it is still them, then update the link):');
    moved.forEach(function (r) { console.log('  ' + r.label + '  ' + r.url + '  → ' + r.final.split('?')[0]); });
    console.log('');
  }
  if (hard.length) {
    console.log('BROKEN:');
    hard.forEach(function (r) { console.log('  ' + (r.code || 'ERR') + '  ' + r.label + '  ' + r.url + (r.note ? '  — ' + r.note : '')); });
    console.log('');
  }
  console.log((results.length - bad.length) + '/' + results.length + ' OK, ' +
              soft.length + ' unverifiable, ' + hard.length + ' broken');
  process.exit(hard.length ? 1 : 0);
})();
