/* community_finder — outgoing mail.
 *
 * One interface, two transports. The default writes the message to the console
 * and to server/data/outbox/, which is enough to develop and test against with
 * no provider, no API key and no cost. In production MAIL_TRANSPORT=resend
 * sends through Resend's HTTP API with the built-in fetch, so there is still
 * nothing to install. Another provider is another transport here; nothing
 * else in the app changes.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function fileTransport(outbox) {
  return {
    name: 'file',
    async send({ to, subject, text, headers }) {
      fs.mkdirSync(outbox, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const file = path.join(outbox, `${stamp}-${to.replace(/[^a-z0-9@._-]/gi, '_')}.txt`);
      fs.writeFileSync(file, `To: ${to}\nSubject: ${subject}\n` +
        Object.entries(headers || {}).map(([k, v]) => `${k}: ${v}\n`).join('') + `\n${text}\n`);
      console.log(`\n--- email to ${to} ---\n${subject}\n${text}\n--- saved to ${file} ---\n`);
      return { ok: true, file };
    }
  };
}

/**
 * Resend (resend.com): one POST per message, the API key as a bearer token.
 * `from` must be on a domain verified in the Resend dashboard.
 *
 * The thrown error goes to the operator's log, never to the person signing up
 * (server/app.js answers them with a plain 502). It still leaves their address
 * out: a provider's rejection often quotes the `to` field back, and the log is
 * not where anybody's email address belongs.
 */
function resendTransport({ apiKey, from, fetch: f = (...a) => fetch(...a),
                           endpoint = 'https://api.resend.com/emails', timeoutMs = 10000 }) {
  return {
    name: 'resend',
    async send({ to, subject, text, headers }) {
      let res;
      try {
        res = await f(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'User-Agent': 'community-finder'
          },
          body: JSON.stringify({ from, to: [to], subject, text, headers }),
          signal: AbortSignal.timeout(timeoutMs)
        });
      } catch (e) {
        throw new Error(`Resend could not be reached: ${e && e.name === 'TimeoutError' ? 'timed out' : e.message}`);
      }
      if (!res.ok) {
        // Redact, then cut: cut first and an address split by the cut slips through.
        const escaped = String(to).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const detail = (await res.text().catch(() => ''))
          .replace(new RegExp(escaped, 'gi'), '<recipient>').slice(0, 300);
        throw new Error(`Resend answered ${res.status}: ${detail}`);
      }
      const body = await res.json().catch(() => ({}));
      return { ok: true, id: body.id || null };
    }
  };
}

/** A transport that cannot send, and says why, the moment it is asked to. */
function unconfiguredTransport(name, why) {
  return {
    name,
    async send() {
      throw new Error(why || (
        `Mail transport "${name}" is not configured. Set MAIL_TRANSPORT=file for local use, ` +
        'MAIL_TRANSPORT=resend with RESEND_API_KEY and MAIL_FROM, or implement it in server/mail.js.'
      ));
    }
  };
}

function pickTransport(transport, env, outbox, fetchImpl) {
  if (transport === 'file') return fileTransport(outbox);
  if (transport === 'resend') {
    if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
      return unconfiguredTransport('resend', 'MAIL_TRANSPORT=resend needs RESEND_API_KEY and MAIL_FROM.');
    }
    return resendTransport({ apiKey: env.RESEND_API_KEY, from: env.MAIL_FROM, fetch: fetchImpl });
  }
  return unconfiguredTransport(transport);
}

function createMailer({ env = process.env, transport = env.MAIL_TRANSPORT || 'file', outbox,
                        fetch: fetchImpl } = {}) {
  const dir = outbox || path.join(__dirname, 'data', 'outbox');
  const t = pickTransport(transport, env, dir, fetchImpl);

  return {
    transport: t.name,
    async sendVerification({ to, link, display }) {
      return t.send({
        to,
        subject: 'Confirm your email for Community Finder',
        text:
          `${display ? display + ',' : 'Hello,'}\n\n` +
          'Confirm this address to turn on messaging, and to be able to reset your password:\n\n' +
          `${link}\n\n` +
          'The link is good for 24 hours. If you did not ask for this, ignore it — ' +
          'nothing happens until the link is used.\n'
      });
    },
    async sendReset({ to, link, display, username }) {
      return t.send({
        to,
        subject: 'Set a new password for Community Finder',
        text:
          `${display ? display + ',' : 'Hello,'}\n\n` +
          `Your username is ${username}. Set a new password here:\n\n` +
          `${link}\n\n` +
          'The link works once, for an hour, and signs you out everywhere else. ' +
          'If you did not ask for this, ignore it: your password has not changed.\n'
      });
    },
    /** What is waiting, as counts. Who it is from and what it says stay in
     *  the app: an inbox is read on lock screens and by other people. */
    async sendWaiting({ to, display, counts, open, stop, oneClick }) {
      const line = (n, one, many) => n ? `- ${n === 1 ? one : `${n} ${many}`}\n` : '';
      return t.send({
        to,
        subject: 'Something is waiting for you on Community Finder',
        text:
          `${display},\n\nSince you were last here:\n\n` +
          line(counts.message, 'A new message', 'new messages') +
          line(counts.circle, 'A new message in your circles', 'new messages in your circles') +
          line(counts.intro, 'Someone would like to talk to you', 'people would like to talk to you') +
          line(counts.accepted, 'Someone you wrote to said yes', 'people you wrote to said yes') +
          line(counts.application, 'Someone asked to join your circle', 'people asked to join your circles') +
          line(counts.answer, 'A circle answered your application', 'circles answered your applications') +
          line(counts.meetup, 'News about a meetup', 'meetups with news') +
          line(counts.buddy, 'News about a buddy', 'buddies with news') +
          line(counts.checkin, 'A day you planned has passed. Did you go?', 'days you planned have passed. Did you go?') +
          `\n${open}\n\n---\n` +
          'At most one of these a day, and none while you are using the app.\n' +
          `Stop them: ${stop}\n`,
        headers: { 'List-Unsubscribe': `<${oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
      });
    },
    /** What somebody made of the app, to the operator. Not who said it. */
    async sendFeedback({ to, rating, text }) {
      return t.send({
        to,
        subject: rating ? `Feedback: ${rating} out of 5` : 'Feedback',
        text: `${text || '(no words, only the stars)'}\n`
      });
    },
    /** Somebody reported a person. No names and no details: those stay in
     *  the database, and this only says to go and look. */
    async sendPersonReport({ to, open }) {
      return t.send({
        to,
        subject: 'Somebody reported a person',
        text:
          `There ${open === 1 ? 'is 1 report' : `are ${open} reports`} waiting to be read.\n\n` +
          'On the server: npm run moderate reports\n'
      });
    },
    /** Somebody says a listing is wrong. To the operator, and about the
     *  listing only: nothing here says who sent it. */
    async sendListingReport({ to, listing, url, text }) {
      return t.send({
        to,
        subject: `Listing: ${listing}`,
        text: `${text}\n\n---\nListing: ${listing}\n${url ? `Link: ${url}\n` : ''}`
      });
    }
  };
}

module.exports = { createMailer, fileTransport, resendTransport };
