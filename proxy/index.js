'use strict';

const CHANNEL_URL = 'https://max.ru/channel_eddsklim';
const CACHE_TTL_MS = 15 * 1000;
const FETCH_TIMEOUT_MS = 12000;
const HISTORY_KEEP_MS = 48 * 60 * 60 * 1000;
const HISTORY_CACHE_CONTROL = 'public, max-age=15';
const STORAGE_HOST = 'https://storage.yandexcloud.net';
const ALLOWED_ORIGINS = [
  'https://klimovo.sourcecraft.site',
  'https://temavoropaev1993-creator.github.io'
];

let cache = { at: 0, payload: null };

function resetCache() {
  cache = { at: 0, payload: null };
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
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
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

function skipWsAndComments(src, i) {
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t' || c === '\f' || c === '\v') {
      i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i = Math.min(n, i + 2);
      continue;
    }
    break;
  }
  return i;
}

function isIdentStart(c) {
  return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c === '_' || c === '$';
}

function isIdentPart(c) {
  return isIdentStart(c) || (c >= '0' && c <= '9');
}

function parseString(src, i, quote) {
  i += 1;
  let out = '';
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === quote) return { value: out, end: i + 1 };
    if (c === '\\') {
      const e = src[i + 1];
      if (e == null) throw new Error('Unterminated escape in string');
      if (e === 'n') out += '\n';
      else if (e === 'r') out += '\r';
      else if (e === 't') out += '\t';
      else if (e === 'b') out += '\b';
      else if (e === 'f') out += '\f';
      else if (e === 'v') out += '\v';
      else if (e === '0') out += '\0';
      else if (e === '\n') { /* line continuation */ }
      else if (e === 'x') {
        const hex = src.slice(i + 2, i + 4);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('Invalid hex escape');
        out += String.fromCharCode(parseInt(hex, 16));
        i += 4;
        continue;
      } else if (e === 'u') {
        if (src[i + 2] === '{') {
          const close = src.indexOf('}', i + 3);
          if (close < 0) throw new Error('Invalid unicode escape');
          const hex = src.slice(i + 3, close);
          if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error('Invalid unicode escape');
          out += String.fromCodePoint(parseInt(hex, 16));
          i = close + 1;
          continue;
        }
        const hex = src.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('Invalid unicode escape');
        out += String.fromCharCode(parseInt(hex, 16));
        i += 6;
        continue;
      } else {
        out += e;
      }
      i += 2;
      continue;
    }
    if (c === '\n' || c === '\r') throw new Error('Unterminated string');
    out += c;
    i += 1;
  }
  throw new Error('Unterminated string');
}

function parseNumber(src, i) {
  const start = i;
  if (src[i] === '-') i += 1;
  if (src[i] === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
    i += 2;
    const hexStart = i;
    while (/[0-9a-fA-F]/.test(src[i] || '')) i += 1;
    if (i === hexStart) throw new Error('Invalid hex number');
    return { value: parseInt(src.slice(start, i), 16), end: i };
  }
  while (src[i] >= '0' && src[i] <= '9') i += 1;
  let isFloat = false;
  if (src[i] === '.') {
    isFloat = true;
    i += 1;
    while (src[i] >= '0' && src[i] <= '9') i += 1;
  }
  if (src[i] === 'e' || src[i] === 'E') {
    isFloat = true;
    i += 1;
    if (src[i] === '+' || src[i] === '-') i += 1;
    const expStart = i;
    while (src[i] >= '0' && src[i] <= '9') i += 1;
    if (i === expStart) throw new Error('Invalid exponent');
  }
  const raw = src.slice(start, i);
  if (!raw || raw === '-' || raw === '.' || raw === '-.') throw new Error('Invalid number');
  if (!isFloat) {
    const digits = raw[0] === '-' ? raw.slice(1) : raw;
    if (digits.length > 15) return { value: raw, end: i };
    const asNum = Number(raw);
    if (!Number.isSafeInteger(asNum)) return { value: raw, end: i };
    return { value: asNum, end: i };
  }
  return { value: Number(raw), end: i };
}

function parseIdent(src, i) {
  const start = i;
  i += 1;
  while (i < src.length && isIdentPart(src[i])) i += 1;
  return { value: src.slice(start, i), end: i };
}

function parseValue(src, i) {
  i = skipWsAndComments(src, i);
  if (i >= src.length) throw new Error('Unexpected end of input');
  const c = src[i];
  if (c === '{') return parseObject(src, i);
  if (c === '[') return parseArray(src, i);
  if (c === '"' || c === "'") return parseString(src, i, c);
  if (c === '-' || (c >= '0' && c <= '9')) return parseNumber(src, i);
  if (isIdentStart(c)) {
    const ident = parseIdent(src, i);
    if (ident.value === 'true') return { value: true, end: ident.end };
    if (ident.value === 'false') return { value: false, end: ident.end };
    if (ident.value === 'null') return { value: null, end: ident.end };
    if (ident.value === 'undefined') return { value: null, end: ident.end };
    throw new Error('Unexpected identifier: ' + ident.value);
  }
  throw new Error('Unexpected token: ' + c);
}

function parseObject(src, i) {
  i += 1;
  const obj = {};
  i = skipWsAndComments(src, i);
  if (src[i] === '}') return { value: obj, end: i + 1 };
  while (i < src.length) {
    i = skipWsAndComments(src, i);
    let key;
    if (src[i] === '"' || src[i] === "'") {
      const parsed = parseString(src, i, src[i]);
      key = parsed.value;
      i = parsed.end;
    } else if (isIdentStart(src[i]) || (src[i] >= '0' && src[i] <= '9')) {
      if (src[i] >= '0' && src[i] <= '9') {
        const num = parseNumber(src, i);
        key = String(num.value);
        i = num.end;
      } else {
        const ident = parseIdent(src, i);
        key = ident.value;
        i = ident.end;
      }
    } else {
      throw new Error('Expected object key');
    }
    i = skipWsAndComments(src, i);
    if (src[i] !== ':') throw new Error('Expected colon after key');
    const parsedVal = parseValue(src, i + 1);
    obj[key] = parsedVal.value;
    i = skipWsAndComments(src, parsedVal.end);
    if (src[i] === ',') {
      i += 1;
      i = skipWsAndComments(src, i);
      if (src[i] === '}') return { value: obj, end: i + 1 };
      continue;
    }
    if (src[i] === '}') return { value: obj, end: i + 1 };
    throw new Error('Expected comma or closing brace');
  }
  throw new Error('Unterminated object');
}

function parseArray(src, i) {
  i += 1;
  const arr = [];
  i = skipWsAndComments(src, i);
  if (src[i] === ']') return { value: arr, end: i + 1 };
  while (i < src.length) {
    const parsed = parseValue(src, i);
    arr.push(parsed.value);
    i = skipWsAndComments(src, parsed.end);
    if (src[i] === ',') {
      i += 1;
      i = skipWsAndComments(src, i);
      if (src[i] === ']') return { value: arr, end: i + 1 };
      continue;
    }
    if (src[i] === ']') return { value: arr, end: i + 1 };
    throw new Error('Expected comma or closing bracket');
  }
  throw new Error('Unterminated array');
}

function parseJsLiteral(src, startIndex) {
  const parsed = parseValue(String(src), startIndex || 0);
  return parsed.value;
}

function findKeyLiteral(src, key) {
  const re = new RegExp('(?:^|[^A-Za-z0-9_$])' + key + '\\s*:\\s*', 'g');
  let match;
  while ((match = re.exec(src))) {
    const idx = match.index + match[0].length;
    const c = src[idx];
    if (c === '{' || c === '[' || c === '"' || c === "'" || c === '-' || (c >= '0' && c <= '9')) {
      return idx;
    }
  }
  return -1;
}

function extractChannelPayload(html) {
  const src = String(html || '');
  const postsIdx = findKeyLiteral(src, 'posts');
  if (postsIdx < 0) throw new Error('posts array not found');
  const posts = parseJsLiteral(src, postsIdx);
  if (!Array.isArray(posts)) throw new Error('posts is not an array');

  let channel = { title: 'Центр ЕДДС', participantsCount: null };
  const channelIdx = findKeyLiteral(src, 'channel');
  if (channelIdx >= 0) {
    const parsedChannel = parseJsLiteral(src, channelIdx);
    if (parsedChannel && typeof parsedChannel === 'object') {
      channel = {
        title: parsedChannel.title || channel.title,
        participantsCount: parsedChannel.participantsCount == null ? null : parsedChannel.participantsCount
      };
    }
  }

  const normalizedPosts = posts.map((post) => {
    const item = {
      id: post && post.id != null ? String(post.id) : '',
      link: post && post.link ? String(post.link) : CHANNEL_URL,
      createdAt: post && post.createdAt ? String(post.createdAt) : '',
      updatedAt: post && post.updatedAt ? String(post.updatedAt) : (post && post.createdAt ? String(post.createdAt) : ''),
      text: post && post.text != null ? String(post.text) : '',
      isForward: !!(post && post.isForward)
    };
    if (post && post.forward && typeof post.forward === 'object') {
      item.forward = {
        channelTitle: post.forward.channelTitle ? String(post.forward.channelTitle) : '',
        postLink: post.forward.postLink ? String(post.forward.postLink) : '',
        publishDate: post.forward.publishDate ? String(post.forward.publishDate) : ''
      };
    }
    return item;
  });

  return { channel, posts: normalizedPosts };
}

async function fetchChannelHtml(fetchImpl) {
  const doFetch = fetchImpl || globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('fetch is not available');
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const res = await doFetch(CHANNEL_URL, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'KlimovoEddsProxy/1.0 (+https://klimovo.sourcecraft.site)'
      },
      signal: controller ? controller.signal : undefined
    });
    if (!res || !res.ok) {
      throw new Error('MAX channel HTTP ' + (res && res.status));
    }
    return await res.text();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadPayload(options) {
  const now = Date.now();
  const force = options && options.force;
  if (!force && cache.payload && now - cache.at < CACHE_TTL_MS) {
    return cache.payload;
  }
  const html = await fetchChannelHtml(options && options.fetchImpl);
  const extracted = extractChannelPayload(html);
  const payload = {
    ok: true,
    source: CHANNEL_URL,
    fetchedAt: new Date(now).toISOString(),
    channel: extracted.channel,
    posts: extracted.posts
  };
  cache = { at: now, payload };
  return payload;
}

function postStamp(post) {
  return Date.parse((post && (post.updatedAt || post.createdAt)) || '') || Date.parse((post && post.createdAt) || '') || 0;
}

function postCreatedMs(post) {
  return Date.parse((post && post.createdAt) || '') || Date.parse((post && post.updatedAt) || '') || 0;
}

function clonePost(post) {
  if (!post || typeof post !== 'object') return null;
  const item = {
    id: post.id != null ? String(post.id) : '',
    link: post.link ? String(post.link) : CHANNEL_URL,
    createdAt: post.createdAt ? String(post.createdAt) : '',
    updatedAt: post.updatedAt ? String(post.updatedAt) : (post.createdAt ? String(post.createdAt) : ''),
    text: post.text != null ? String(post.text) : '',
    isForward: !!post.isForward
  };
  if (post.forward && typeof post.forward === 'object') {
    item.forward = {
      channelTitle: post.forward.channelTitle ? String(post.forward.channelTitle) : '',
      postLink: post.forward.postLink ? String(post.forward.postLink) : '',
      publishDate: post.forward.publishDate ? String(post.forward.publishDate) : ''
    };
  }
  if (post.replyTo) item.replyTo = post.replyTo;
  return item.id ? item : null;
}

function mergeHistoryPosts(storedPosts, livePosts, now) {
  const nowMs = Number.isFinite(now) ? now : Date.now();
  const byId = new Map();

  function consider(raw) {
    const post = clonePost(raw);
    if (!post) return;
    const prev = byId.get(post.id);
    if (!prev) {
      byId.set(post.id, post);
      return;
    }
    if (postStamp(post) >= postStamp(prev)) {
      byId.set(post.id, Object.assign({}, prev, post));
    }
  }

  (Array.isArray(storedPosts) ? storedPosts : []).forEach(consider);
  (Array.isArray(livePosts) ? livePosts : []).forEach(consider);

  const cutoff = nowMs - HISTORY_KEEP_MS;
  const merged = Array.from(byId.values()).filter((post) => {
    const created = postCreatedMs(post);
    return !created || created >= cutoff;
  });
  merged.sort((a, b) => {
    const tb = postCreatedMs(b);
    const ta = postCreatedMs(a);
    if (tb !== ta) return tb - ta;
    return String(b.id).localeCompare(String(a.id));
  });
  return merged;
}

function historyFingerprint(posts) {
  return (Array.isArray(posts) ? posts : []).map((post) => [
    post && post.id,
    post && post.updatedAt,
    post && post.createdAt,
    post && post.text
  ].join('\t')).join('\n');
}

function historyChanged(prevPosts, nextPosts) {
  return historyFingerprint(prevPosts) !== historyFingerprint(nextPosts);
}

function buildHistoryPayload(livePayload, posts, fetchedAt) {
  return {
    ok: true,
    source: (livePayload && livePayload.source) || CHANNEL_URL,
    fetchedAt: fetchedAt || (livePayload && livePayload.fetchedAt) || new Date().toISOString(),
    channel: (livePayload && livePayload.channel) || { title: 'Центр ЕДДС', participantsCount: null },
    posts: Array.isArray(posts) ? posts : []
  };
}

function historyConfig() {
  const bucket = String(process.env.HISTORY_BUCKET || '').trim();
  if (!bucket) return null;
  const objectKey = String(process.env.HISTORY_OBJECT || 'feed.json').trim() || 'feed.json';
  return { bucket, objectKey };
}

function iamTokenFromContext(context) {
  if (!context || context.token == null) return '';
  const token = context.token;
  if (typeof token === 'string') return token;
  return token.access_token || token.accessToken || '';
}

function historyObjectUrl(cfg) {
  const key = String(cfg.objectKey || 'feed.json').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return STORAGE_HOST + '/' + encodeURIComponent(cfg.bucket) + '/' + key;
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

async function storageFetch(method, context, body, fetchImpl) {
  const cfg = historyConfig();
  if (!cfg) return { skipped: true };
  const token = iamTokenFromContext(context);
  if (!token) throw new Error('Нет IAM-токена функции: привяжите сервисный аккаунт с ролью storage.editor');
  const doFetch = fetchImpl || globalThis.fetch;
  const headers = {
    Authorization: 'Bearer ' + token
  };
  if (method === 'PUT') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    headers['Cache-Control'] = HISTORY_CACHE_CONTROL;
  }
  const res = await doFetch(historyObjectUrl(cfg), {
    method,
    headers,
    body: method === 'PUT' ? body : undefined
  });
  return res;
}

async function readStoredHistory(context, fetchImpl, options) {
  if (!historyConfig()) return null;
  const strict = options && options.strict;
  try {
    const res = await storageFetch('GET', context, null, fetchImpl);
    if (!res || res.skipped) return null;
    if (res.status === 404) return { missing: true, posts: [] };
    if (!res.ok) throw new Error('Object Storage GET HTTP ' + res.status);
    const payload = await res.json();
    if (!payload || !Array.isArray(payload.posts)) {
      if (strict) throw new Error('Повреждённый feed.json в бакете');
      return null;
    }
    return payload;
  } catch (err) {
    if (strict) throw err;
    return null;
  }
}

async function writeStoredHistory(payload, context, fetchImpl) {
  const body = JSON.stringify(payload);
  const res = await storageFetch('PUT', context, body, fetchImpl);
  if (!res || res.skipped) return false;
  if (!res.ok) throw new Error('Object Storage PUT HTTP ' + res.status);
  return true;
}

async function mergeLiveWithHistory(livePayload, context, options) {
  const stored = await readStoredHistory(context, options && options.fetchImpl);
  const now = Date.now();
  const posts = mergeHistoryPosts(stored && stored.posts, livePayload && livePayload.posts, now);
  const fetchedAt = (livePayload && livePayload.fetchedAt) || new Date(now).toISOString();
  return buildHistoryPayload(livePayload, posts, fetchedAt);
}

async function syncHistory(context, options) {
  const fetchImpl = options && options.fetchImpl;
  const storageFetchImpl = (options && options.storageFetchImpl) || fetchImpl;
  const live = await loadPayload({ force: true, fetchImpl });
  if (!historyConfig()) {
    return { payload: live, changed: false, wrote: false, storedCount: 0 };
  }
  const stored = await readStoredHistory(context, storageFetchImpl, { strict: true });
  const now = Date.now();
  const posts = mergeHistoryPosts(stored && stored.posts, live.posts, now);
  const changed = !stored || stored.missing || historyChanged(stored.posts, posts);
  const payload = buildHistoryPayload(live, posts, changed ? live.fetchedAt : ((stored && stored.fetchedAt) || live.fetchedAt));
  let wrote = false;
  if (changed) {
    await writeStoredHistory(payload, context, storageFetchImpl);
    wrote = true;
  }
  return { payload, changed, wrote, storedCount: stored && stored.posts ? stored.posts.length : 0 };
}

async function handler(event, context) {
  if (isTimerEvent(event)) {
    try {
      const result = await syncHistory(context);
      return {
        statusCode: 200,
        body: JSON.stringify({
          ok: true,
          timer: true,
          wrote: result.wrote,
          posts: result.payload.posts.length
        })
      };
    } catch (err) {
      return {
        statusCode: 500,
        body: JSON.stringify({
          ok: false,
          timer: true,
          error: err && err.message ? err.message : 'history sync failed'
        })
      };
    }
  }

  const headers = (event && (event.headers || event.Headers)) || {};
  const origin = headerValue(headers, 'origin');
  const method = String((event && (event.httpMethod || event.method || event.requestContext && event.requestContext.http && event.requestContext.http.method)) || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders(origin), body: '' };
  }
  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse(405, origin, { ok: false, error: 'Method not allowed' });
  }

  try {
    const live = await loadPayload();
    const payload = historyConfig() ? await mergeLiveWithHistory(live, context) : live;
    if (method === 'HEAD') {
      return { statusCode: 200, headers: corsHeaders(origin), body: '' };
    }
    return jsonResponse(200, origin, payload);
  } catch (err) {
    if (cache.payload) {
      const staleLive = Object.assign({}, cache.payload, {
        stale: true,
        warning: 'Канал MAX временно недоступен, отдан кэш'
      });
      const payload = historyConfig() ? await mergeLiveWithHistory(staleLive, context) : staleLive;
      return jsonResponse(200, origin, payload);
    }
    return jsonResponse(502, origin, {
      ok: false,
      source: CHANNEL_URL,
      error: err && err.message ? err.message : 'Failed to fetch channel'
    });
  }
}

module.exports = {
  handler,
  parseJsLiteral,
  extractChannelPayload,
  loadPayload,
  resetCache,
  corsHeaders,
  isAllowedOrigin,
  mergeHistoryPosts,
  historyChanged,
  isTimerEvent,
  syncHistory,
  iamTokenFromContext,
  historyConfig,
  CHANNEL_URL,
  CACHE_TTL_MS,
  HISTORY_KEEP_MS,
  HISTORY_CACHE_CONTROL
};
