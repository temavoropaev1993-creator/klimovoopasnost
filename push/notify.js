'use strict';

const DEFAULT_RADIUS_KM = 5;
const MIN_RADIUS_KM = 1;
const MAX_RADIUS_KM = 30;
const PROCESSED_KEEP = 1000;

function haversineMeters(a, b) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

function clampRadiusKm(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_RADIUS_KM;
  return Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, n));
}

function isClearItem(item) {
  if (!item) return false;
  return item.allClear === true
    || item.localClear === true
    || item.strikeClear === true
    || item.kind === 'all_clear'
    || item.kind === 'all_clear_local'
    || item.kind === 'strike';
}

function isInfoItem(item) {
  if (!item) return true;
  if (item.infoNotice) return true;
  if (item.kind === 'info') return true;
  if (item.feedOnly && !item.districtThreat && !isClearItem(item)) return true;
  return false;
}

function isThreatItem(item) {
  if (!item || isClearItem(item) || isInfoItem(item)) return false;
  const kind = item.kind === 'correction' ? 'fpv' : item.kind;
  return kind === 'fpv' || kind === 'uav' || kind === 'ambush' || !!item.districtThreat;
}

function addPoint(list, lat, lon) {
  const la = Number(lat);
  const lo = Number(lon);
  if (Number.isFinite(la) && Number.isFinite(lo)) list.push({ lat: la, lon: lo });
}

function itemPoints(item) {
  const pts = [];
  if (!item) return pts;
  addPoint(pts, item.lat, item.lon);
  (Array.isArray(item.zones) ? item.zones : []).forEach((zone) => {
    if (!zone) return;
    addPoint(pts, zone.lat, zone.lon);
    (Array.isArray(zone.roadPath) ? zone.roadPath : []).forEach((pt) => {
      if (Array.isArray(pt)) addPoint(pts, pt[0], pt[1]);
    });
  });
  (Array.isArray(item.roadPath) ? item.roadPath : []).forEach((pt) => {
    if (Array.isArray(pt)) addPoint(pts, pt[0], pt[1]);
  });
  return pts;
}

function isDistrictWide(item) {
  if (!item) return true;
  if (item.districtThreat || item.unnamed) return true;
  if (item.allClear || item.kind === 'all_clear') return true;
  return itemPoints(item).length === 0;
}

function isNearby(item, points, radiusKm) {
  if (isDistrictWide(item)) return true;
  const list = Array.isArray(points) ? points : [];
  if (!list.length) return false;
  const limit = clampRadiusKm(radiusKm) * 1000;
  const zones = itemPoints(item);
  return list.some((raw) => {
    const pt = { lat: Number(raw && raw.lat), lon: Number(raw && raw.lon) };
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) return false;
    return zones.some((zone) => haversineMeters(pt, zone) <= limit);
  });
}

function shouldNotify(item, subscription) {
  const prefs = (subscription && subscription.prefs) || {};
  const mode = prefs.mode || 'off';
  if (mode !== 'district' && mode !== 'nearby') return false;
  if (!item || isInfoItem(item)) return false;

  if (isClearItem(item)) {
    if (!prefs.allClear) return false;
    if (mode === 'district') return true;
    return isNearby(item, subscription && subscription.points, prefs.radiusKm);
  }

  if (!isThreatItem(item)) return false;
  if (mode === 'district') return true;
  return isNearby(item, subscription && subscription.points, prefs.radiusKm);
}

function shortPlace(name) {
  return String(name || '')
    .replace(/^рп\.\s+/i, '')
    .replace(/^с\.\s+/i, '')
    .replace(/^д\.\s+/i, '')
    .replace(/^п\.\s+/i, '')
    .trim();
}

function notificationTitle(item) {
  if (isClearItem(item)) {
    const place = shortPlace(item && item.place);
    if (!place || item.allClear || item.kind === 'all_clear') {
      return place && place !== 'Климово' ? '🟢 Отбой: ' + place : '🟢 Отбой';
    }
    return '🟢 Отбой: ' + place;
  }
  const kind = item && item.kind === 'ambush' ? 'Ждун' : (item && item.kind === 'uav' ? 'БПЛА' : 'FPV-дрон');
  const icon = item && item.kind === 'ambush' ? '⛔' : '🔴';
  const place = shortPlace(item && item.place) || 'Климовский район';
  return icon + ' ' + kind + ': ' + place;
}

function notificationBody(item) {
  const text = String((item && (item.originalText || item.text)) || '').replace(/\s+/g, ' ').trim();
  if (text.length <= 180) return text;
  return text.slice(0, 177) + '…';
}

function notificationTag(item) {
  if (isClearItem(item)) return 'klimovo-clear';
  if (item && item.kind === 'ambush') return 'klimovo-ambush';
  if (item && item.kind === 'uav') return 'klimovo-uav';
  return 'klimovo-fpv';
}

function buildPushPayload(item) {
  return {
    title: notificationTitle(item),
    body: notificationBody(item),
    tag: notificationTag(item),
    postId: item && item.id != null ? String(item.id) : '',
    kind: item && item.kind ? String(item.kind) : '',
    url: item && item.url ? String(item.url) : ''
  };
}

function postIdOf(post) {
  if (!post) return '';
  if (post.id != null && String(post.id)) return String(post.id);
  return '';
}

function selectNewPosts(posts, state) {
  const ids = [];
  const seenNow = new Set();
  (Array.isArray(posts) ? posts : []).forEach((post) => {
    const id = postIdOf(post);
    if (!id || seenNow.has(id)) return;
    seenNow.add(id);
    ids.push(id);
  });

  if (!state || !state.initialized) {
    return {
      newIds: [],
      nextState: { initialized: true, processedIds: ids.slice(-PROCESSED_KEEP) }
    };
  }

  const seen = new Set(Array.isArray(state.processedIds) ? state.processedIds.map(String) : []);
  const newIds = ids.filter((id) => !seen.has(id));
  const merged = [];
  const mergedSeen = new Set();
  (Array.isArray(state.processedIds) ? state.processedIds : []).concat(ids).forEach((id) => {
    const key = String(id);
    if (!key || mergedSeen.has(key)) return;
    mergedSeen.add(key);
    merged.push(key);
  });
  return {
    newIds,
    nextState: { initialized: true, processedIds: merged.slice(-PROCESSED_KEEP) }
  };
}

function itemsForNewIds(feedItems, newIds) {
  const want = new Set((newIds || []).map(String));
  const items = (Array.isArray(feedItems) ? feedItems : []).filter((item) => want.has(String(item && item.id)));
  items.sort((a, b) => {
    const ta = Date.parse(a && a.createdAt) || 0;
    const tb = Date.parse(b && b.createdAt) || 0;
    if (ta !== tb) return ta - tb;
    return String(a && a.id || '').localeCompare(String(b && b.id || ''));
  });
  return items;
}

function alreadySent(subscription, postId) {
  const ids = subscription && Array.isArray(subscription.notifiedIds) ? subscription.notifiedIds : [];
  return ids.map(String).includes(String(postId));
}

function rememberSent(subscription, postId) {
  const next = Object.assign({}, subscription);
  const ids = Array.isArray(next.notifiedIds) ? next.notifiedIds.map(String) : [];
  const id = String(postId);
  if (!ids.includes(id)) ids.push(id);
  next.notifiedIds = ids.slice(-200);
  return next;
}

module.exports = {
  DEFAULT_RADIUS_KM,
  MIN_RADIUS_KM,
  MAX_RADIUS_KM,
  haversineMeters,
  clampRadiusKm,
  isClearItem,
  isInfoItem,
  isThreatItem,
  itemPoints,
  isDistrictWide,
  isNearby,
  shouldNotify,
  notificationTitle,
  notificationBody,
  notificationTag,
  buildPushPayload,
  selectNewPosts,
  itemsForNewIds,
  alreadySent,
  rememberSent
};
