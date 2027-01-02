'use strict';

const { clampRadiusKm, DEFAULT_RADIUS_KM } = require('./notify');

const MODES = new Set(['district', 'nearby', 'off']);
const MAX_POINTS = 20;
const MAX_ENDPOINT_LEN = 2048;
const DISTRICT_BOX = { minLat: 51.8, maxLat: 53.2, minLon: 31.2, maxLon: 33.2 };

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isHttpsUrl(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_ENDPOINT_LEN) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:';
  } catch (err) {
    return false;
  }
}

function isBase64Url(value, minLen, maxLen) {
  if (typeof value !== 'string') return false;
  if (value.length < minLen || value.length > maxLen) return false;
  return /^[A-Za-z0-9_-]+={0,2}$/.test(value);
}

function inDistrictBox(lat, lon) {
  return lat >= DISTRICT_BOX.minLat && lat <= DISTRICT_BOX.maxLat
    && lon >= DISTRICT_BOX.minLon && lon <= DISTRICT_BOX.maxLon;
}

function normalizePoints(raw) {
  if (raw == null) return { ok: true, points: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'points must be an array' };
  if (raw.length > MAX_POINTS) return { ok: false, error: 'too many points' };
  const points = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isPlainObject(item)) return { ok: false, error: 'invalid point' };
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { ok: false, error: 'invalid point coordinates' };
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return { ok: false, error: 'point out of range' };
    if (!inDistrictBox(lat, lon)) return { ok: false, error: 'point outside Klimovo district' };
    points.push({ lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 });
  }
  return { ok: true, points };
}

function normalizePrefs(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const mode = src.mode == null ? 'district' : String(src.mode);
  if (!MODES.has(mode)) return { ok: false, error: 'invalid mode' };
  const radiusKm = src.radiusKm == null ? DEFAULT_RADIUS_KM : Number(src.radiusKm);
  if (!Number.isFinite(radiusKm) || radiusKm < 1 || radiusKm > 30) {
    return { ok: false, error: 'invalid radiusKm' };
  }
  return {
    ok: true,
    prefs: {
      mode,
      radiusKm: clampRadiusKm(radiusKm),
      allClear: src.allClear === true
    }
  };
}

function validatePushSubscription(raw) {
  if (!isPlainObject(raw)) return { ok: false, error: 'subscription required' };
  if (!isHttpsUrl(raw.endpoint)) return { ok: false, error: 'invalid endpoint' };
  const keys = raw.keys;
  if (!isPlainObject(keys)) return { ok: false, error: 'subscription keys required' };
  if (!isBase64Url(keys.p256dh, 80, 120)) return { ok: false, error: 'invalid p256dh' };
  if (!isBase64Url(keys.auth, 16, 32)) return { ok: false, error: 'invalid auth' };
  return {
    ok: true,
    subscription: {
      endpoint: String(raw.endpoint),
      expirationTime: raw.expirationTime == null ? null : raw.expirationTime,
      keys: {
        p256dh: String(keys.p256dh),
        auth: String(keys.auth)
      }
    }
  };
}

function validateSubscribeBody(body) {
  if (!isPlainObject(body)) return { ok: false, error: 'JSON object required' };
  const action = body.action == null ? 'subscribe' : String(body.action);
  if (action !== 'subscribe' && action !== 'unsubscribe') {
    return { ok: false, error: 'invalid action' };
  }
  const sub = validatePushSubscription(body.subscription || body);
  if (!sub.ok) return sub;
  if (action === 'unsubscribe') {
    return { ok: true, action, subscription: sub.subscription };
  }
  const prefs = normalizePrefs(body.prefs);
  if (!prefs.ok) return prefs;
  const points = normalizePoints(body.points);
  if (!points.ok) return points;
  if (prefs.prefs.mode === 'nearby' && !points.points.length) {
    return { ok: false, error: 'nearby mode requires at least one point' };
  }
  return {
    ok: true,
    action,
    subscription: sub.subscription,
    prefs: prefs.prefs,
    points: points.points
  };
}

module.exports = {
  MODES,
  MAX_POINTS,
  DISTRICT_BOX,
  isHttpsUrl,
  isBase64Url,
  normalizePoints,
  normalizePrefs,
  validatePushSubscription,
  validateSubscribeBody
};
