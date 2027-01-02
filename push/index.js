'use strict';

const fs = require('fs');
const path = require('path');
const { validateSubscribeBody } = require('./validate');
const {
  shouldNotify,
  buildPushPayload,
  selectNewPosts,
  itemsForNewIds,
  alreadySent,
  rememberSent
} = require('./notify');
const storage = require('./storage');

const ALLOWED_ORIGINS = [
  'https://klimovo.sourcecraft.site',
  'https://temavoropaev1993-creator.github.io'
];
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 20;
const MAX_BODY_BYTES = 16 * 1024;

const rateBuckets = new Map();

function loadParser() {
  try {
    return require('./parser.js');
  } catch (err) {
    return require('../parser.js');
  }
}

function loadPlaces() {
  const candidates = [
    path.join(__dirname, 'data', 'klimovo-places.json'),
    path.join(__dirname, '..', 'data', 'klimovo-places.json')
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    if (fs.existsSync(candidates[i])) {
      return JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
    }
  }
  throw new Error('klimovo-places.json not found');
}

function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return /^http:\/\/localhost(?::\d+)?$/i.test(origin) || /^http:\/\/127\.0\.0\.1(?::\d+)?$/i.test(origin);
}

function corsHeaders(origin) {
  const allow = isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept, Origin',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };
}

function headerValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const want = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (String(key).toLowerCase() === want) return headers[key] || '';
  }
  return '';
}

function jsonResponse(statusCode, origin, body) {
  return {
    statusCode,
    headers: corsHeaders(origin),
    body: JSON.stringify(body)
  };
}

function isTimerEvent(event) {
  if (!event || typeof event !== 'object') return false;
  if (event.httpMethod || event.headers || event.Headers || event.requestContext) return false;
  const messages = event.messages;
  if (!Array.isArray(messages) || !messages.length) return false;
  return messages.some((msg) => {
    const type = msg && msg.event_metadata && msg.event_metadata.event_type;
    return !type || /TimerMessage/i.test(String(type));
  });
}

function clientIp(event) {
  const headers = (event && (event.headers || event.Headers)) || {};
  const forwarded = headerValue(headers, 'x-forwarded-for');
  if (forwarded) return String(forwarded).split(',')[0].trim();
  const realIp = headerValue(headers, 'x-real-ip');
  if (realIp) return String(realIp).trim();
  const ctx = event && event.requestContext;
  if (ctx && ctx.identity && ctx.identity.sourceIp) return String(ctx.identity.sourceIp);
  return 'unknown';
}

function rateLimit(ip, now) {
  const t = now || Date.now();
  const key = ip || 'unknown';
  const bucket = rateBuckets.get(key) || { start: t, count: 0 };
  if (t - bucket.start >= RATE_WINDOW_MS) {
    bucket.start = t;
    bucket.count = 0;
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);
  return bucket.count <= RATE_MAX;
}

function resetRateLimit() {
  rateBuckets.clear();
}

function parseBody(event) {
  let raw = event && event.body != null ? event.body : '';
  if (event && event.isBase64Encoded && typeof raw === 'string') {
    raw = Buffer.from(raw, 'base64').toString('utf8');
  }
  if (typeof raw !== 'string') raw = JSON.stringify(raw);
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    const err = new Error('payload too large');
    err.statusCode = 413;
    throw err;
  }
  if (!raw) return {};
  return JSON.parse(raw);
}

function vapidConfig() {
  const publicKey = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(process.env.VAPID_SUBJECT || '').trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

function loadWebPush() {
  return require('web-push');
}

async function saveSubscription(record, context, options) {
  const cfg = storage.historyConfig();
  if (!cfg) throw new Error('HISTORY_BUCKET is not set');
  const key = storage.subscriptionKey(cfg, record.endpoint);
  await storage.writeJson(cfg, key, record, context, options);
  return storage.subscriptionHash(record.endpoint);
}

async function removeSubscription(endpoint, context, options) {
  const cfg = storage.historyConfig();
  if (!cfg) throw new Error('HISTORY_BUCKET is not set');
  const key = storage.subscriptionKey(cfg, endpoint);
  await storage.deleteObject(cfg, key, context, options);
}

async function loadSubscriptions(context, options) {
  const cfg = storage.historyConfig();
  if (!cfg) return [];
  const prefix = cfg.prefix + 'subscriptions/';
  const keys = await storage.listKeys(cfg, prefix, context, options);
  const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    try {
      const item = await storage.readJson(cfg, keys[i], context, options);
      if (item && item.endpoint && item.keys) out.push({ key: keys[i], record: item });
    } catch (err) {
      // Skip a broken object and keep sending to the rest.
    }
  }
  return out;
}

function goneStatus(err) {
  const code = err && (err.statusCode || err.status);
  return code === 404 || code === 410;
}

async function sendOne(webpush, record, payload) {
  const subscription = {
    endpoint: record.endpoint,
    keys: record.keys
  };
  await webpush.sendNotification(subscription, JSON.stringify(payload), {
    TTL: 60 * 60,
    urgency: 'high'
  });
}

async function dispatchPushes(options) {
  const context = options && options.context;
  const fetchImpl = options && options.fetchImpl;
  const storageOpts = { fetchImpl: (options && options.storageFetchImpl) || fetchImpl };
  const cfg = storage.historyConfig();
  if (!cfg) throw new Error('HISTORY_BUCKET is not set');
  const vapid = vapidConfig();
  if (!vapid) throw new Error('VAPID keys are not set');

  const parser = (options && options.parser) || loadParser();
  const places = (options && options.places) || loadPlaces();
  const feed = (options && options.feed) || await storage.readFeed(cfg, context, storageOpts);
  const posts = feed && Array.isArray(feed.posts) ? feed.posts : [];
  const parsed = parser.parseFeed({ posts, channel: feed && feed.channel, fetchedAt: feed && feed.fetchedAt }, places);

  const state = (await storage.readJson(cfg, storage.stateKey(cfg), context, storageOpts)) || null;
  const selected = selectNewPosts(posts, state);
  const newItems = itemsForNewIds(parsed.feedItems, selected.newIds);

  const result = {
    ok: true,
    initialized: !state || !state.initialized,
    newPosts: selected.newIds.length,
    sent: 0,
    skipped: 0,
    removed: 0
  };

  if (!selected.newIds.length) {
    if (!state || !state.initialized) {
      await storage.writeJson(cfg, storage.stateKey(cfg), selected.nextState, context, storageOpts);
    }
    return result;
  }

  const webpush = (options && options.webpush) || loadWebPush();
  if (typeof webpush.setVapidDetails === 'function') {
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  }

  const subscriptions = (options && options.subscriptions) || await loadSubscriptions(context, storageOpts);

  for (let i = 0; i < newItems.length; i += 1) {
    const item = newItems[i];
    const payload = buildPushPayload(item);
    for (let j = 0; j < subscriptions.length; j += 1) {
      const entry = subscriptions[j];
      let record = entry.record || entry;
      if (!shouldNotify(item, record)) {
        result.skipped += 1;
        continue;
      }
      if (alreadySent(record, item.id)) {
        result.skipped += 1;
        continue;
      }
      try {
        await sendOne(webpush, record, payload);
        record = rememberSent(record, item.id);
        entry.record = record;
        if (entry.key) {
          await storage.writeJson(cfg, entry.key, record, context, storageOpts);
        }
        result.sent += 1;
      } catch (err) {
        if (goneStatus(err)) {
          if (entry.key) await storage.deleteObject(cfg, entry.key, context, storageOpts);
          else await removeSubscription(record.endpoint, context, storageOpts);
          result.removed += 1;
        }
      }
    }
  }

  await storage.writeJson(cfg, storage.stateKey(cfg), selected.nextState, context, storageOpts);
  return result;
}

async function handleSubscribe(event, context, origin, options) {
  if (!rateLimit(clientIp(event))) {
    return jsonResponse(429, origin, { ok: false, error: 'Слишком много запросов, подождите минуту' });
  }
  let body;
  try {
    body = parseBody(event);
  } catch (err) {
    const status = err && err.statusCode === 413 ? 413 : 400;
    return jsonResponse(status, origin, { ok: false, error: 'Некорректный JSON' });
  }
  const checked = validateSubscribeBody(body);
  if (!checked.ok) {
    return jsonResponse(400, origin, { ok: false, error: checked.error });
  }
  try {
    if (checked.action === 'unsubscribe') {
      await removeSubscription(checked.subscription.endpoint, context, options);
      return jsonResponse(200, origin, { ok: true, unsubscribed: true });
    }
    const record = {
      endpoint: checked.subscription.endpoint,
      expirationTime: checked.subscription.expirationTime,
      keys: checked.subscription.keys,
      prefs: checked.prefs,
      points: checked.points,
      notifiedIds: [],
      updatedAt: new Date().toISOString()
    };
    const cfg = storage.historyConfig();
    if (cfg) {
      const prev = await storage.readJson(cfg, storage.subscriptionKey(cfg, record.endpoint), context, options);
      if (prev && Array.isArray(prev.notifiedIds)) record.notifiedIds = prev.notifiedIds.slice(-200);
    }
    const hash = await saveSubscription(record, context, options);
    return jsonResponse(200, origin, { ok: true, id: hash });
  } catch (err) {
    return jsonResponse(500, origin, { ok: false, error: err && err.message ? err.message : 'storage error' });
  }
}

async function handler(event, context) {
  if (isTimerEvent(event)) {
    try {
      const result = await dispatchPushes({ context });
      return { statusCode: 200, body: JSON.stringify(Object.assign({ timer: true }, result)) };
    } catch (err) {
      return {
        statusCode: 500,
        body: JSON.stringify({
          ok: false,
          timer: true,
          error: err && err.message ? err.message : 'push dispatch failed'
        })
      };
    }
  }

  const headers = (event && (event.headers || event.Headers)) || {};
  const origin = headerValue(headers, 'origin');
  const method = String((event && (event.httpMethod || event.method || (event.requestContext && event.requestContext.http && event.requestContext.http.method))) || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(origin), body: '' };
  }
  if (method === 'GET' || method === 'HEAD') {
    const vapid = vapidConfig();
    const body = {
      ok: true,
      service: 'klimovo-edds-push',
      vapidPublicKey: vapid ? vapid.publicKey : '',
      configured: !!(vapid && storage.historyConfig())
    };
    if (method === 'HEAD') return { statusCode: 200, headers: corsHeaders(origin), body: '' };
    return jsonResponse(200, origin, body);
  }
  if (method !== 'POST') {
    return jsonResponse(405, origin, { ok: false, error: 'Method not allowed' });
  }
  return handleSubscribe(event, context, origin);
}

module.exports = {
  handler,
  dispatchPushes,
  isTimerEvent,
  corsHeaders,
  isAllowedOrigin,
  rateLimit,
  resetRateLimit,
  parseBody,
  vapidConfig,
  loadParser,
  loadPlaces
};
