'use strict';

const crypto = require('crypto');

const STORAGE_HOST = 'https://storage.yandexcloud.net';
const DEFAULT_PREFIX = 'push/';

function historyConfig() {
  const bucket = String(process.env.HISTORY_BUCKET || '').trim();
  if (!bucket) return null;
  const objectKey = String(process.env.HISTORY_OBJECT || 'feed.json').trim() || 'feed.json';
  const prefix = String(process.env.PUSH_PREFIX || DEFAULT_PREFIX).trim() || DEFAULT_PREFIX;
  return { bucket, objectKey, prefix: prefix.endsWith('/') ? prefix : prefix + '/' };
}

function iamTokenFromContext(context) {
  if (!context || context.token == null) return '';
  const token = context.token;
  if (typeof token === 'string') return token;
  return token.access_token || token.accessToken || '';
}

function encodeKey(objectKey) {
  return String(objectKey || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

function objectUrl(cfg, objectKey) {
  return STORAGE_HOST + '/' + encodeURIComponent(cfg.bucket) + '/' + encodeKey(objectKey);
}

function listUrl(cfg, prefix) {
  return STORAGE_HOST + '/' + encodeURIComponent(cfg.bucket)
    + '?list-type=2&prefix=' + encodeURIComponent(prefix);
}

function subscriptionHash(endpoint) {
  return crypto.createHash('sha256').update(String(endpoint || ''), 'utf8').digest('hex');
}

function subscriptionKey(cfg, endpoint) {
  return cfg.prefix + 'subscriptions/' + subscriptionHash(endpoint) + '.json';
}

function stateKey(cfg) {
  return cfg.prefix + 'state.json';
}

async function storageRequest(method, cfg, objectKey, context, options) {
  const token = iamTokenFromContext(context);
  if (!token) throw new Error('Нет IAM-токена функции: привяжите сервисный аккаунт с ролью storage.editor');
  const doFetch = (options && options.fetchImpl) || globalThis.fetch;
  const headers = { Authorization: 'Bearer ' + token };
  let url = objectUrl(cfg, objectKey);
  if (method === 'LIST') {
    url = listUrl(cfg, objectKey);
  }
  if (method === 'PUT') {
    headers['Content-Type'] = 'application/json; charset=utf-8';
    headers['Cache-Control'] = 'no-store';
  }
  const res = await doFetch(url, {
    method: method === 'LIST' ? 'GET' : method,
    headers,
    body: method === 'PUT' ? options && options.body : undefined
  });
  return res;
}

async function readJson(cfg, objectKey, context, options) {
  const res = await storageRequest('GET', cfg, objectKey, context, options);
  if (!res) throw new Error('Object Storage GET failed');
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Object Storage GET HTTP ' + res.status);
  return res.json();
}

async function writeJson(cfg, objectKey, payload, context, options) {
  const res = await storageRequest('PUT', cfg, objectKey, context, Object.assign({}, options, {
    body: JSON.stringify(payload)
  }));
  if (!res || !res.ok) throw new Error('Object Storage PUT HTTP ' + (res && res.status));
  return true;
}

async function deleteObject(cfg, objectKey, context, options) {
  const res = await storageRequest('DELETE', cfg, objectKey, context, options);
  if (!res) throw new Error('Object Storage DELETE failed');
  if (res.status === 404) return false;
  if (!res.ok && res.status !== 204) throw new Error('Object Storage DELETE HTTP ' + res.status);
  return true;
}

function parseListKeys(xml) {
  const keys = [];
  const re = /<Key>([^<]+)<\/Key>/g;
  let match;
  while ((match = re.exec(String(xml || '')))) {
    keys.push(match[1]);
  }
  return keys;
}

async function listKeys(cfg, prefix, context, options) {
  const res = await storageRequest('LIST', cfg, prefix, context, options);
  if (!res || !res.ok) throw new Error('Object Storage LIST HTTP ' + (res && res.status));
  const xml = await res.text();
  return parseListKeys(xml).filter((key) => key.startsWith(prefix) && key.endsWith('.json'));
}

async function readFeed(cfg, context, options) {
  const stored = await readJson(cfg, cfg.objectKey, context, options);
  if (stored && Array.isArray(stored.posts)) return stored;
  const feedUrl = String(process.env.FEED_URL || '').trim();
  if (!feedUrl) return stored;
  const doFetch = (options && options.fetchImpl) || globalThis.fetch;
  const res = await doFetch(feedUrl, { method: 'GET', headers: { Accept: 'application/json' } });
  if (!res || !res.ok) throw new Error('Feed GET HTTP ' + (res && res.status));
  return res.json();
}

module.exports = {
  STORAGE_HOST,
  DEFAULT_PREFIX,
  historyConfig,
  iamTokenFromContext,
  subscriptionHash,
  subscriptionKey,
  stateKey,
  readJson,
  writeJson,
  deleteObject,
  parseListKeys,
  listKeys,
  readFeed
};
