'use strict';

const CHANNEL_URL = 'https://max.ru/channel_eddsklim';
const CACHE_TTL_MS = 15 * 1000;
const FETCH_TIMEOUT_MS = 12000;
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

async function handler(event) {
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
    const payload = await loadPayload();
    if (method === 'HEAD') {
      return { statusCode: 200, headers: corsHeaders(origin), body: '' };
    }
    return jsonResponse(200, origin, payload);
  } catch (err) {
    if (cache.payload) {
      return jsonResponse(200, origin, Object.assign({}, cache.payload, {
        stale: true,
        warning: 'Канал MAX временно недоступен, отдан кэш'
      }));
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
  CHANNEL_URL,
  CACHE_TTL_MS
};
