/* POST /api/subscribe — newsletter and free-resource signup, server side.

   This exists so the beehiiv API key never reaches a browser. The page
   posts here, this calls beehiiv, and the page is told only whether it
   worked. Every secret comes from the environment and must never be
   written into a file:

     BEEHIIV_API_KEY, BEEHIIV_PUBLICATION_ID   required, Production and Preview
     SLACK_SIGNUP_WEBHOOK_URL                  optional, the Slack posts below
                                               (an incoming webhook for
                                               #resource-signups)
     WEB3FORMS_ACCESS_KEY                      optional, overrides the key
                                               below for the sign-up email
     TURNSTILE_SECRET_KEY                      required in Production; every
                                               sign-up is refused without it
     KV_REST_API_URL, KV_REST_API_TOKEN        optional, Upstash Redis for the
     (or UPSTASH_REDIS_REST_URL/_TOKEN)        per-IP limit; without them the
                                               limit is per instance only

   The one rule this endpoint exists to keep: {ok:true} is returned ONLY
   when beehiiv has confirmed the request. The thing it replaced posted
   with mode:'no-cors', could not see its own result, and told every
   visitor "You're in" regardless. Anything short of a 2xx from beehiiv is
   a failure here, and the caller is expected to say so.

   Two kinds of request arrive here.

   1. SIGNUP (has an email). Every signup form on the site. The resource
      forms (the hub, the nine gated resource pages and both forms on
      /newsletter.html) also send `resource`, and for those a first name is
      required. The footer and homepage forms send no `resource` and stay
      email-only. Answers {ok:true, ref} where ref is beehiiv's subscription
      id: the browser keeps it in sessionStorage for /resources/thanks.html
      and never puts it in an address. Once beehiiv confirms, Chris is
      told from here, so it happens whether or not the visitor answers the
      questions: a Slack post for every sign-up, and ONE email for each
      sign-up that names a resource (the hub, the resource pages and
      newsletter.html). The email-only footer and homepage boxes get the
      Slack post and no email.

      The email goes at sign-up, not after the questions. Holding it until
      the questions are answered or skipped would leave the browser to send
      it for anyone who skips, as the tab closes, and that is not reliable:
      a tab closed during the redirect, or a phone discarding a background
      tab, sends nothing, and with no queue on this side the email would be
      lost without anyone knowing.

   2. PROFILE (has a ref, no email). The two questions on the thanks page.
      Saves role and business_type to the subscription, then posts a
      follow-up to Slack with the answers. No email: the sign-up's one
      email has already gone. The page also sends the first name and
      resource it kept from signup; the follow-up uses them only when
      beehiiv's read-back does not include them.

   Spam protection, on SIGNUP only, in this order, and all of it before
   beehiiv, Slack or Web3Forms is called:
     1. the honeypot (`botcheck`), as before;
     2. time on form: the page asks this endpoint for a signed start time
        (GET) when someone starts on a form and sends it back with the
        sign-up. Under MIN_FORM_MS old, or forged, is refused. The page
        waits out the remainder itself, so a person is never refused for it;
     3. Cloudflare Turnstile: the token is verified with Cloudflare's
        siteverify, server side, and anything but success is refused;
     4. a per-IP limit of SIGNUPS_PER_HOUR, counted once Turnstile passes.
   Production uses TURNSTILE_SECRET_KEY. Every other deployment (Vercel
   previews, local runs) uses Cloudflare's always-pass TEST secret, because
   the real site key only runs on the production hostname; the page picks
   the matching test site key by hostname. A test token is refused in
   Production, so the test pair is no way around the check there.

   Notifications never decide the answer. They run only after beehiiv has
   confirmed, a failure is logged and swallowed, and the visitor gets the
   same {ok:true} either way.

   beehiiv custom fields used here, and they must exist on the publication
   with exactly these names: "First Name", "Last Name", "resource", "role",
   "business_type". A name beehiiv does not know is NOT refused: it drops
   the value, still answers 2xx and lists the problem under `warnings`.
   Those warnings are logged below, because nothing else would show them.

   Plain Node, no framework: Vercel hands this an IncomingMessage and a
   ServerResponse and nothing else. */

const BEEHIIV_API = 'https://api.beehiiv.com/v2/publications';
const crypto = require('crypto');

// ---- Spam protection (see the header comment) ----
const TURNSTILE_VERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
// Cloudflare's published always-pass test secret, for non-production only
const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
// The hostnames a production token may have been issued on
const PRODUCTION_HOSTS = ['thegrowthacademy.com.au', 'www.thegrowthacademy.com.au'];
const MIN_FORM_MS = 3000;
// A start time older than this is refused too, so one cannot be harvested
// and reused for days. The page fetches a fresh one when it gets close.
const MAX_FORM_MS = 6 * 60 * 60 * 1000;
const SIGNUPS_PER_HOUR = 5;

// Long enough for real addresses, short enough that nobody can post a
// novel at the endpoint. The RFC maximum for an address is 254.
const MAX_EMAIL = 254;
const MAX_BODY = 8 * 1024;
const TIMEOUT_MS = 10000;

/* Deliberately not an RFC-complete grammar — that cannot be done with a
   regular expression, and trying produces something unreadable that still
   rejects valid addresses. This rejects what is obviously not an address
   and leaves the real check to beehiiv, which has to do it anyway. */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

// beehiiv's subscription ids: "sub_" and a UUID.
const REF_RE = /^sub_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The `resource` values the forms send. Anything else is refused rather
// than written into beehiiv, so the field stays clean enough to segment on.
const RESOURCES = [
  'resources-hub',
  'growth-audit-checklist',
  'linkedin-referral-outreach-sop',
  'ndis-linkedin-playbook',
  'weekly-meta-ads-report',
  'ndis-marketing-playbook',
  'ndis-event-marketing-playbook',
  'facebook-groups-playbook',
  'ndis-website-checklist',
  'enquiry-response-script',
  'newsletter'
];

/* Web3Forms, the service the contact form already uses. Email goes to the
   address this access key was registered with: Web3Forms has no per-message
   recipient. The key is the contact form's, already public in contact.html
   and js/main.js (Web3Forms keys are made for client-side use), so it is not
   a secret; the environment variable exists only so it can be swapped. */
const W3F_ENDPOINT = 'https://api.web3forms.com/submit';
const W3F_DEFAULT_KEY = '20e51297-6939-43ef-94fe-527c33d09703';

// Shorter than beehiiv's: the visitor is waiting on these, and a slow
// Slack or Web3Forms costs one notification, never the sign-up.
const NOTIFY_TIMEOUT_MS = 5000;

// The thanks page's two questions, word for word from its options (R4-18).
const ROLES = ['Owner', 'Executive', 'Marketing', 'Intake or enquiries', 'Other'];
const BUSINESS_TYPES = ['NDIS', 'Aged care', 'Both'];

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // A signup result is per-visitor and must never sit in a shared cache
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  // Vercel parses JSON bodies itself, but this must not depend on that
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  if (typeof req.body === 'string') {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise(function (resolve) {
    var raw = '';
    var done = false;
    req.on('data', function (chunk) {
      if (done) return;
      raw += chunk;
      if (raw.length > MAX_BODY) { done = true; resolve(null); req.destroy(); }
    });
    req.on('end', function () {
      if (done) return;
      done = true;
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { resolve(null); }
    });
    req.on('error', function () { if (!done) { done = true; resolve(null); } });
  });
}

// Only pass a field on if it has something in it. beehiiv rejects some
// fields outright when they are present but empty.
function clean(value, max) {
  if (typeof value !== 'string') return '';
  var v = value.trim();
  if (!v) return '';
  return v.length > max ? v.slice(0, max) : v;
}

/* One call to beehiiv, with the timeout and the error handling every call
   here needs. Resolves to the parsed JSON body on a 2xx and throws on
   anything else. beehiiv's errors can name the publication and quote the
   request back, so the detail goes to the deployment log and never to the
   browser. */
async function beehiiv(method, path, key, body) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
  try {
    var upstream = await fetch(BEEHIIV_API + path, {
      method: method,
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
    var text = await upstream.text().catch(function () { return ''; });
    if (!upstream.ok) {
      var err = new Error('beehiiv ' + upstream.status + ': ' + text.slice(0, 500));
      err.kind = 'upstream';
      throw err;
    }
    var json = {};
    try { json = text ? JSON.parse(text) : {}; } catch (e) { json = {}; }
    // An unknown custom field name lands here, not in an error. See the
    // header comment: the value is gone, so say so where Dreau will look.
    if (json && json.warnings && json.warnings.length) {
      console.error('[subscribe] beehiiv warnings on ' + method + ' ' + path.replace(/\/[^/]+\//, '/…/') +
        ': ' + JSON.stringify(json.warnings).slice(0, 500));
    }
    return json;
  } catch (err) {
    if (!err.kind) err.kind = err.name === 'AbortError' ? 'timeout' : 'network';
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function failed(res, err) {
  console.error('[subscribe] ' + err.kind + ': ' + (err && err.message));
  if (err.kind === 'upstream') return send(res, 502, { ok: false, error: 'upstream_failed' });
  return send(res, 504, { ok: false, error: err.kind });
}

/* A custom field's value from a subscription read back from beehiiv.
   Matched loosely ("First Name", "first_name", "firstname" are one field):
   the first preview test saved the name correctly yet the exact-name match
   found nothing, so the exact spelling beehiiv reads back cannot be relied
   on. */
function fieldKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function fieldValue(subscription, name) {
  var fields = (subscription && subscription.custom_fields) || [];
  var want = fieldKey(name);
  for (var i = 0; i < fields.length; i++) {
    if (fields[i] && fieldKey(fields[i].name) === want && fields[i].value != null && fields[i].value !== '') {
      return String(fields[i].value);
    }
  }
  return '';
}

/* Slack reads <...> as links and mentions, so a first name of
   "<!channel>" would ping everyone. Escape the three characters Slack
   asks for in anything a visitor typed. */
function slackSafe(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function postJSON(url, payload, label) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, NOTIFY_TIMEOUT_MS);
  try {
    var r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    var text = await r.text().catch(function () { return ''; });
    if (!r.ok) {
      console.error('[subscribe] ' + label + ' failed: ' + r.status + ' ' + text.slice(0, 200));
      return false;
    }
    return text;
  } catch (err) {
    console.error('[subscribe] ' + label + ' failed: ' + (err && err.message));
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function postSlack(text) {
  var hook = process.env.SLACK_SIGNUP_WEBHOOK_URL;
  if (!hook) {
    console.warn('[subscribe] SLACK_SIGNUP_WEBHOOK_URL is not set, Slack post skipped');
    return;
  }
  await postJSON(hook, { text: text }, 'Slack post');
}

async function sendEmail(payload) {
  var text = await postJSON(W3F_ENDPOINT, payload, 'Web3Forms email');
  if (text === false) return;
  // Web3Forms can answer 200 and still not send
  var json = null;
  try { json = JSON.parse(text); } catch (e) { json = null; }
  if (!json || json.success !== true) {
    console.error('[subscribe] Web3Forms email failed: ' + String(text).slice(0, 200));
  }
}

/* One notification for a sign-up or for its answers: always Slack, and
   email too when `withEmail` is set. `details` holds first name, email,
   resource, and role and business type when answered. Never throws. */
async function notify(kind, details, withEmail) {
  var date = new Date().toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney', day: 'numeric', month: 'long', year: 'numeric',
    hour: 'numeric', minute: '2-digit'
  });
  var title = kind === 'answers' ? 'Sign-up answered the two questions' : 'New sign-up';
  var rows = [
    ['First name', details.firstName || '(not given)'],
    ['Email', details.email || '(not found)'],
    ['Resource', details.resource || '(none: footer or homepage newsletter form)']
  ];
  if (details.role) rows.push(['Role', details.role]);
  if (details.businessType) rows.push(['Business type', details.businessType]);
  rows.push(['Date', date]);

  var slackText = '*' + title + '*\n' + rows.map(function (r) {
    return r[0] + ': ' + slackSafe(r[1]);
  }).join('\n');

  if (!withEmail) return postSlack(slackText);

  var email = {
    access_key: process.env.WEB3FORMS_ACCESS_KEY || W3F_DEFAULT_KEY,
    subject: title + ': ' + (details.firstName || details.email || 'someone') +
      (details.resource ? ' (' + details.resource + ')' : ''),
    from_name: 'CL Growth Academy website'
  };
  rows.forEach(function (r) { email[r[0]] = r[1]; });
  // Web3Forms makes `email` the Reply-To, so Chris can answer the
  // subscriber straight from the notification.
  if (details.email) email.email = details.email;

  await Promise.all([postSlack(slackText), sendEmail(email)]);
}

function isProduction() {
  return process.env.VERCEL_ENV === 'production';
}

function turnstileSecret() {
  return isProduction() ? process.env.TURNSTILE_SECRET_KEY : TURNSTILE_TEST_SECRET;
}

/* The visitor's IP. On Vercel, x-real-ip and x-forwarded-for are set by
   Vercel's edge, which overwrites whatever the client sent. */
function clientIp(req) {
  var h = req.headers || {};
  var ip = h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0].trim() ||
    (req.socket && req.socket.remoteAddress) || '';
  return String(ip).slice(0, 64);
}

/* The signed start time. HMAC over the server's own clock, keyed off the
   Turnstile secret so there is no second secret to manage. On previews that
   secret is Cloudflare's public test one, so a preview's start time can be
   forged; Production's cannot. */
function timerKey() {
  return crypto.createHash('sha256').update('form-timer:' + (turnstileSecret() || '')).digest();
}

function signStart(ms) {
  var t = String(ms);
  var sig = crypto.createHmac('sha256', timerKey()).update(t).digest('base64url');
  return t + '.' + sig;
}

// Milliseconds since the signed start, or -1 if it is missing or forged
function formAge(started) {
  var m = /^(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(String(started || ''));
  if (!m) return -1;
  var want = Buffer.from(signStart(Number(m[1])).split('.')[1]);
  var got = Buffer.from(m[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return -1;
  return Date.now() - Number(m[1]);
}

/* Cloudflare siteverify. Resolves true only on success, and in Production
   only for a token issued on the production hostname. */
async function verifyTurnstile(token, ip) {
  var secret = turnstileSecret();
  if (!secret) {
    console.error('[subscribe] TURNSTILE_SECRET_KEY is not set, sign-up refused');
    return 'not_configured';
  }
  if (!token || typeof token !== 'string' || token.length > 2048) return 'missing';
  var form = new URLSearchParams();
  form.set('secret', secret);
  form.set('response', token);
  if (ip) form.set('remoteip', ip);
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
  try {
    var r = await fetch(TURNSTILE_VERIFY, { method: 'POST', body: form, signal: controller.signal });
    var json = await r.json().catch(function () { return null; });
    if (!json || json.success !== true) {
      console.warn('[subscribe] Turnstile refused: ' + JSON.stringify(json && json['error-codes']));
      return 'failed';
    }
    if (isProduction() && PRODUCTION_HOSTS.indexOf(json.hostname) === -1) {
      console.warn('[subscribe] Turnstile token from an unexpected hostname: ' + String(json.hostname).slice(0, 100));
      return 'failed';
    }
    return 'ok';
  } catch (err) {
    console.error('[subscribe] Turnstile verify failed: ' + (err && err.message));
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

/* Per-IP limit, a fixed one-hour window from the first sign-up. Upstash
   Redis (Vercel Marketplace) when configured, so every instance shares one
   count. Without it, a count in this instance's memory: Vercel runs several
   instances and recycles them, so that is a speed bump, not a limit, and
   the log says so once. If Redis itself fails, the sign-up is let through:
   a real person is not turned away because a counter is down. Only a hash
   of the IP is stored. */
var memoryCounts = new Map();
var warnedNoRedis = false;

async function overLimit(ip) {
  if (!ip) return false;
  var key = 'signup-ip:' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32);
  var url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  var token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, NOTIFY_TIMEOUT_MS);
    try {
      var r = await fetch(url.replace(/\/$/, '') + '/pipeline', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify([['INCR', key], ['EXPIRE', key, 3600, 'NX']]),
        signal: controller.signal
      });
      var json = await r.json().catch(function () { return null; });
      var count = json && json[0] && Number(json[0].result);
      if (!r.ok || !count) throw new Error('status ' + r.status);
      return count > SIGNUPS_PER_HOUR;
    } catch (err) {
      console.error('[subscribe] rate limit store failed, sign-up allowed: ' + (err && err.message));
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  if (!warnedNoRedis) {
    warnedNoRedis = true;
    console.warn('[subscribe] no Redis configured: the per-IP limit is per instance only');
  }
  var now = Date.now();
  var entry = memoryCounts.get(key);
  if (!entry || now - entry.start > 3600 * 1000) entry = { start: now, count: 0 };
  entry.count += 1;
  memoryCounts.set(key, entry);
  if (memoryCounts.size > 5000) {
    memoryCounts.forEach(function (v, k) { if (now - v.start > 3600 * 1000) memoryCounts.delete(k); });
  }
  return entry.count > SIGNUPS_PER_HOUR;
}

async function signup(req, res, body, key, publication) {
  var email = clean(body.email, MAX_EMAIL);
  if (!email || !EMAIL_RE.test(email)) {
    return send(res, 400, { ok: false, error: 'invalid_email' });
  }

  var resource = clean(body.resource, 64);
  if (resource && RESOURCES.indexOf(resource) === -1) {
    return send(res, 400, { ok: false, error: 'bad_request' });
  }

  var firstName = clean(body.first_name, 80);
  var lastName = clean(body.last_name, 80);
  // Required on every form that names a resource. The footer and homepage
  // forms name none and collect no name, and keep working without one.
  if (resource && !firstName) {
    return send(res, 400, { ok: false, error: 'missing_first_name' });
  }

  // Spam protection: time on form, Turnstile, then the per-IP limit
  var age = formAge(body.started);
  if (age < 0) return send(res, 400, { ok: false, error: 'bad_request' });
  if (age < MIN_FORM_MS) return send(res, 400, { ok: false, error: 'too_fast' });
  if (age > MAX_FORM_MS) return send(res, 400, { ok: false, error: 'form_expired' });

  var ip = clientIp(req);
  var check = await verifyTurnstile(body.turnstile, ip);
  if (check === 'not_configured') return send(res, 500, { ok: false, error: 'not_configured' });
  if (check === 'unavailable') return send(res, 504, { ok: false, error: 'verification_unavailable' });
  if (check !== 'ok') return send(res, 403, { ok: false, error: 'verification_failed' });

  if (await overLimit(ip)) {
    console.warn('[subscribe] per-IP limit reached, sign-up refused');
    return send(res, 429, { ok: false, error: 'rate_limited' });
  }

  var payload = {
    email: email,
    reactivate_existing: true,
    send_welcome_email: true
  };

  var utmSource = clean(body.utm_source, 120);
  var utmMedium = clean(body.utm_medium, 120);
  var utmCampaign = clean(body.utm_campaign, 120);
  var referring = clean(body.referring_site, 500);
  if (utmSource) payload.utm_source = utmSource;
  if (utmMedium) payload.utm_medium = utmMedium;
  if (utmCampaign) payload.utm_campaign = utmCampaign;
  if (referring) payload.referring_site = referring;

  // Each field is sent only when the form actually collected it.
  var customFields = [];
  if (firstName) customFields.push({ name: 'First Name', value: firstName });
  if (lastName) customFields.push({ name: 'Last Name', value: lastName });
  if (resource) customFields.push({ name: 'resource', value: resource });
  if (customFields.length) payload.custom_fields = customFields;

  try {
    var json = await beehiiv('POST', '/' + encodeURIComponent(publication) + '/subscriptions', key, payload);
    var ref = json && json.data && typeof json.data.id === 'string' && REF_RE.test(json.data.id) ? json.data.id : '';
  } catch (err) {
    return failed(res, err);
  }

  // Awaited, not fired and forgotten: a serverless function can be frozen
  // the moment it answers, and an unawaited send would be lost with it.
  // Email only for the forms that name a resource; see the header comment.
  await notify('signup', { firstName: firstName, email: email, resource: resource }, !!resource);

  return send(res, 200, ref ? { ok: true, ref: ref } : { ok: true });
}

async function profile(res, body, key, publication) {
  var ref = clean(body.ref, 64);
  if (!REF_RE.test(ref)) return send(res, 400, { ok: false, error: 'bad_request' });

  var role = clean(body.role, 40);
  var businessType = clean(body.business_type, 40);
  if (role && ROLES.indexOf(role) === -1) role = '';
  if (businessType && BUSINESS_TYPES.indexOf(businessType) === -1) businessType = '';
  if (!role && !businessType) return send(res, 400, { ok: false, error: 'nothing_to_save' });

  var customFields = [];
  if (role) customFields.push({ name: 'role', value: role });
  if (businessType) customFields.push({ name: 'business_type', value: businessType });

  var path = '/' + encodeURIComponent(publication) + '/subscriptions/' + encodeURIComponent(ref);
  try {
    await beehiiv('PUT', path, key, { custom_fields: customFields });
  } catch (err) {
    return failed(res, err);
  }

  /* The email always comes back from beehiiv. The first name and resource
     come from beehiiv when it returns them, and otherwise from what this
     tab sent at signup, which the page carries beside the ref in
     sessionStorage (never in an address). Those two only ever reach the
     notification, never beehiiv, so a value edited in the browser can
     mislabel one notification and nothing else. */
  var subscription = null;
  try {
    var json = await beehiiv('GET', path + '?expand%5B%5D=custom_fields', key);
    subscription = json && json.data;
  } catch (err) {
    console.error('[subscribe] could not read the subscription for the notification: ' + err.message);
  }
  var firstName = fieldValue(subscription, 'First Name');
  var resource = fieldValue(subscription, 'resource');
  if (subscription && (!firstName || !resource)) {
    // Field names only, never values, so the log holds no personal data
    var names = ((subscription.custom_fields) || []).map(function (f) { return f && f.name; });
    console.warn('[subscribe] answers notification: beehiiv returned custom fields ' + JSON.stringify(names) +
      (firstName ? '' : ', no first name') + (resource ? '' : ', no resource') + '; using the values from signup');
  }
  var sentResource = clean(body.resource, 64);
  await notify('answers', {
    firstName: firstName || clean(body.first_name, 80),
    email: subscription && subscription.email,
    role: role,
    businessType: businessType,
    resource: resource || (RESOURCES.indexOf(sentResource) !== -1 ? sentResource : '')
  }, false);

  return send(res, 200, { ok: true });
}

module.exports = async function handler(req, res) {
  // GET hands out a signed start time for the time-on-form check
  if (req.method === 'GET') {
    return send(res, 200, { ok: true, started: signStart(Date.now()) });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, { ok: false, error: 'method_not_allowed' });
  }

  var key = process.env.BEEHIIV_API_KEY;
  var publication = process.env.BEEHIIV_PUBLICATION_ID;
  if (!key || !publication) {
    // Logged for the deployment's own logs; the caller is told nothing
    // about which half of the configuration is missing.
    console.error('[subscribe] BEEHIIV_API_KEY or BEEHIIV_PUBLICATION_ID is not set');
    return send(res, 500, { ok: false, error: 'not_configured' });
  }

  var body = await readBody(req);
  if (!body || typeof body !== 'object') {
    return send(res, 400, { ok: false, error: 'bad_request' });
  }

  /* Honeypot. The field is off-screen and hidden from the accessibility
     tree, so a person never fills it and a bot filling every input does.
     Refused rather than quietly accepted, because this endpoint answers
     {ok:true} only for a confirmed subscription and a dropped bot is not
     one. */
  if (clean(body.botcheck, 64)) {
    return send(res, 400, { ok: false, error: 'rejected' });
  }

  // A profile update carries the ref and no email; everything else is a
  // signup, and a signup with no email is refused inside signup().
  if (body.ref && !body.email) return profile(res, body, key, publication);
  return signup(req, res, body, key, publication);
};
