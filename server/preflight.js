/* community_finder — is this environment fit to let people in?
 *
 * Every setting below has a safe default for a developer's laptop and a wrong
 * one for the internet, and none of the wrong ones announce themselves: the
 * server starts, the page loads, and the first sign is a verification email
 * that never arrives or a link that points at http://. So the production
 * settings are checked in one place, before the first request.
 *
 * Pure: it reads the object it is given and touches nothing. server/app.js
 * runs it at startup when SECURE=1 and refuses to start on an error;
 * tools/preflight.js runs it on demand and prints the same list.
 */
'use strict';

const CALLBACK_PATH = '/api/vetting/linkedin/callback';

/** PUBLIC_URL as a bare origin ("https://host"), or null if it is not one. */
function publicUrlOf(env) {
  const raw = String(env.PUBLIC_URL || '').trim();
  if (!raw) return null;
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  // The app's routes are absolute (/api/…, /verify), so it has to own the
  // whole origin. A path here would build links to pages that do not exist.
  if ((u.pathname !== '/' && u.pathname !== '') || u.search || u.hash || u.username || u.password) return null;
  return u.origin;
}

/** Where LinkedIn sends people back: as set, or derived from PUBLIC_URL. */
function linkedinRedirectOf(env) {
  if (env.LINKEDIN_REDIRECT_URI) return env.LINKEDIN_REDIRECT_URI;
  const base = publicUrlOf(env);
  return base ? base + CALLBACK_PATH : null;
}

/**
 * What createApp takes from the environment. server/app.js passes this
 * straight through, so a test of it is a test of what the server runs with.
 */
function serverOptions(env) {
  return {
    // LinkedIn sign-in for buddy vetting: the app registered at
    // developer.linkedin.com with "Sign In with LinkedIn using OpenID
    // Connect". LINKEDIN_FAKE=1 plays LinkedIn's part on a developer's own
    // machine. Unset, the redirect is PUBLIC_URL's callback, the one value it
    // can have.
    linkedin: env.LINKEDIN_FAKE === '1' ? { fake: true }
      : env.LINKEDIN_CLIENT_ID ? {
        clientId: env.LINKEDIN_CLIENT_ID, clientSecret: env.LINKEDIN_CLIENT_SECRET,
        redirectUri: linkedinRedirectOf(env)
      } : null,
    dataKey: env.DATA_KEY || null,
    // The inbox for wrong listings, feedback, and word of a reported person.
    // Unset, the app offers no form.
    reportTo: String(env.REPORT_TO || '').trim() || null,
    // Links in emails are built from this, never from the request's Host
    // header, which the caller writes. Unset (a developer's machine), they
    // fall back to the Host header.
    baseUrl: publicUrlOf(env),
    secure: env.SECURE === '1',
    // How many reverse proxies sit in front of this process. 0 reads the
    // socket address, which is right when nothing does.
    trustProxy: Math.max(0, Math.min(8, Number(env.TRUST_PROXY) || 0))
  };
}

/**
 * The production checklist, as code. Errors mean the deployment would be
 * broken or unsafe; warnings mean it works with a part switched off.
 */
function checkProduction(env) {
  const errors = [], warnings = [];

  if (env.SECURE !== '1') {
    errors.push('SECURE is not 1. Set it once TLS is terminated in front of the app (deploy/compose.yaml does).');
  }

  const base = publicUrlOf(env);
  if (!env.PUBLIC_URL) {
    errors.push('PUBLIC_URL is not set. Verification links are built from it, e.g. PUBLIC_URL=https://communityfinder.app');
  } else if (!base) {
    errors.push(`PUBLIC_URL=${JSON.stringify(env.PUBLIC_URL)} is not a bare origin. Give scheme and host only, no path.`);
  } else if (!base.startsWith('https://')) {
    errors.push('PUBLIC_URL must start with https:// in production, or every link in every email is sent in the clear.');
  }

  if (env.LINKEDIN_FAKE === '1') errors.push('LINKEDIN_FAKE=1 is for a developer\'s machine. Remove it.');

  const transport = env.MAIL_TRANSPORT || 'file';
  if (transport === 'file') {
    errors.push('MAIL_TRANSPORT is "file": verification emails go to a folder, so nobody can verify and messaging stays locked. Set MAIL_TRANSPORT=resend.');
  } else if (transport === 'resend') {
    if (!env.RESEND_API_KEY) errors.push('MAIL_TRANSPORT=resend needs RESEND_API_KEY.');
    else if (!/^re_/.test(env.RESEND_API_KEY)) warnings.push('RESEND_API_KEY does not start with "re_", which Resend keys do. Check it was pasted whole.');
    if (!env.MAIL_FROM) errors.push('MAIL_TRANSPORT=resend needs MAIL_FROM, an address on a domain verified in Resend, e.g. "Community Finder <hello@mail.communityfinder.app>".');
    else if (!/@[^\s@>]+\.[^\s@>]+/.test(env.MAIL_FROM)) errors.push(`MAIL_FROM=${JSON.stringify(env.MAIL_FROM)} has no email address in it.`);
  } else {
    errors.push(`MAIL_TRANSPORT=${JSON.stringify(transport)} is not a transport this server has. Use "resend".`);
  }

  // The value is never printed: it is somebody's own address, and this is a log.
  if (!String(env.REPORT_TO || '').trim()) {
    warnings.push('REPORT_TO is not set, so nobody can report a wrong listing or send feedback, and nothing tells you when a person is reported. Set it to the inbox those should go to.');
  } else if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]{2,}$/.test(String(env.REPORT_TO).trim())) {
    errors.push('REPORT_TO is not one plain email address.');
  }

  if (env.DATA_KEY) {
    const key = Buffer.from(String(env.DATA_KEY), 'base64');
    if (key.length !== 32) errors.push('DATA_KEY must be 32 bytes, base64-encoded. Make one with: openssl rand -base64 32');
  } else {
    warnings.push('DATA_KEY is not set, so the photo key is a file beside the database. Set DATA_KEY and keep a copy in your password manager, apart from the backups.');
  }

  if (env.LINKEDIN_CLIENT_ID) {
    if (!env.LINKEDIN_CLIENT_SECRET) errors.push('LINKEDIN_CLIENT_ID is set, so LINKEDIN_CLIENT_SECRET must be too.');
    const redirect = linkedinRedirectOf(env);
    if (base && redirect !== base + CALLBACK_PATH) {
      errors.push(`LINKEDIN_REDIRECT_URI is ${JSON.stringify(redirect)}, but LinkedIn has to send people back to ${base + CALLBACK_PATH}. Leave it unset to use that.`);
    }
  } else {
    warnings.push('LinkedIn sign-in is not set up (LINKEDIN_CLIENT_ID), so nobody can join or see other members.');
  }

  const hops = Number(env.TRUST_PROXY) || 0;
  if (hops === 0) {
    warnings.push('TRUST_PROXY is 0. Behind a proxy every visitor shares one address and the signup and login limits lock everyone out. deploy/compose.yaml sets 1.');
  }

  // Volunteers run OpenStreetMap's own tile servers for light use; a public
  // site with real traffic should name a provider in src/data/tiles.js.
  const TILES = require('../src/data/tiles.js');
  if (TILES.host === 'https://tile.openstreetmap.org') {
    warnings.push('The map draws from OpenStreetMap\'s own tile servers, which are for light use. Before real traffic, switch src/data/tiles.js to a tile provider (DEPLOY.md, "Map tiles").');
  }
  return { errors, warnings };
}

module.exports = { checkProduction, serverOptions, publicUrlOf, linkedinRedirectOf, CALLBACK_PATH };
