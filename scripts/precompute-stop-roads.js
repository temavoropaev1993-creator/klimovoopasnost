#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PLACES_PATH = path.join(ROOT, 'data', 'klimovo-places.json');
const OUT_PATH = path.join(ROOT, 'data', 'klimovo-stop-roads.json');
const SHARD_DIR = path.join(ROOT, 'data', 'roads');
const { writeShards } = require('./split-stop-roads.js');
const MAX_KM = 20;
const KLIMOVO_MAX_KM = 40;
const SIMPLIFY_M = 20;
const CONCURRENCY = 4;
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';

function haversineM(a, b) {
  const toR = (x) => x * Math.PI / 180;
  const dLat = toR(b[0] - a[0]);
  const dLon = toR(b[1] - a[1]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
}

function pairKey(idA, idB) {
  return [String(idA), String(idB)].sort().join('|');
}

function hasRoad(roads, idA, idB) {
  return (roads || []).some((road) => road && (
    (road.from === idA && road.to === idB) || (road.from === idB && road.to === idA)
  ));
}

function perpDistM(point, start, end) {
  const lat0 = ((start[0] + end[0]) / 2) * Math.PI / 180;
  const mx = (lon) => lon * 111320 * Math.cos(lat0);
  const my = (lat) => lat * 110540;
  const x = mx(point[1]);
  const y = my(point[0]);
  const x1 = mx(start[1]);
  const y1 = my(start[0]);
  const x2 = mx(end[1]);
  const y2 = my(end[0]);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(x - x1, y - y1);
  let t = ((x - x1) * dx + (y - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function douglasPeucker(points, toleranceM) {
  if (!Array.isArray(points) || points.length <= 2) return points || [];
  let maxDist = 0;
  let index = 0;
  const last = points.length - 1;
  for (let i = 1; i < last; i += 1) {
    const dist = perpDistM(points[i], points[0], points[last]);
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }
  if (maxDist <= toleranceM) return [points[0], points[last]];
  const left = douglasPeucker(points.slice(0, index + 1), toleranceM);
  const right = douglasPeucker(points.slice(index), toleranceM);
  return left.slice(0, -1).concat(right);
}

function roundPath(points) {
  return points.map((pt) => [Math.round(pt[0] * 1e5) / 1e5, Math.round(pt[1] * 1e5) / 1e5]);
}

function encodeSigned(num) {
  let sgn = num << 1;
  if (num < 0) sgn = ~sgn;
  let out = '';
  while (sgn >= 0x20) {
    out += String.fromCharCode((0x20 | (sgn & 0x1f)) + 63);
    sgn >>= 5;
  }
  out += String.fromCharCode(sgn + 63);
  return out;
}

function encodePath(points) {
  let lastLat = 0;
  let lastLon = 0;
  let out = '';
  roundPath(points).forEach((pt) => {
    const lat = Math.round(pt[0] * 1e5);
    const lon = Math.round(pt[1] * 1e5);
    out += encodeSigned(lat - lastLat) + encodeSigned(lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  });
  return out;
}

function pathFromStored(value) {
  if (Array.isArray(value)) return value;
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchRoute(from, to) {
  const url = OSRM + from.lon + ',' + from.lat + ';' + to.lon + ',' + to.lat + '?overview=full&geometries=geojson';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'KlimovoStopRoads/1.0' } });
      if (res.status === 429 || res.status >= 500) {
        await sleep(800 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
      const data = await res.json();
      const coords = data && data.routes && data.routes[0] && data.routes[0].geometry && data.routes[0].geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) throw new Error('OSRM empty route');
      const pathLatLon = coords.map((pt) => [pt[1], pt[0]]);
      return roundPath(douglasPeucker(pathLatLon, SIMPLIFY_M));
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
  throw new Error('OSRM failed');
}

function loadExistingPairs() {
  if (fs.existsSync(OUT_PATH)) {
    return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8'));
  }
  const indexPath = path.join(SHARD_DIR, 'index.json');
  if (!fs.existsSync(indexPath)) return { pairs: {} };
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const pairs = {};
  (index.shards || []).forEach((shardId) => {
    const shardPath = path.join(SHARD_DIR, shardId + '.json');
    if (!fs.existsSync(shardPath)) return;
    const shard = JSON.parse(fs.readFileSync(shardPath, 'utf8'));
    Object.assign(pairs, shard && shard.pairs ? shard.pairs : {});
  });
  return Object.assign({}, index, { pairs });
}

async function main() {
  const db = JSON.parse(fs.readFileSync(PLACES_PATH, 'utf8'));
  const settlements = (db.places || []).filter((p) => (p.kind === 'settlement' || p.kind === 'direction') && p.lat != null && p.lon != null);
  const existing = loadExistingPairs();
  const pairs = existing.pairs && typeof existing.pairs === 'object' ? existing.pairs : {};

  const todo = [];
  for (let i = 0; i < settlements.length; i += 1) {
    for (let j = i + 1; j < settlements.length; j += 1) {
      const a = settlements[i];
      const b = settlements[j];
      const klimovoPair = a.id === 'klimovo' || b.id === 'klimovo';
      const limitKm = klimovoPair ? KLIMOVO_MAX_KM : MAX_KM;
      if (haversineM([a.lat, a.lon], [b.lat, b.lon]) > limitKm * 1000) continue;
      // Known dictionary roads can be coarse; Klimovo pairs still keep a real OSRM path.
      if (!klimovoPair && hasRoad(db.roads, a.id, b.id)) continue;
      const key = pairKey(a.id, b.id);
      if ((Array.isArray(pairs[key]) && pairs[key].length >= 2) || (typeof pairs[key] === 'string' && pairs[key])) continue;
      todo.push({ key, a, b });
    }
  }

  console.log('settlements', settlements.length, 'todo', todo.length, 'cached', Object.keys(pairs).length);

  let done = 0;
  let failed = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < todo.length) {
      const index = cursor;
      cursor += 1;
      const item = todo[index];
      try {
        pairs[item.key] = encodePath(await fetchRoute(item.a, item.b));
      } catch (err) {
        failed += 1;
        console.error('fail', item.key, err && err.message ? err.message : err);
      }
      done += 1;
      if (done % 50 === 0 || done === todo.length) {
        const payload = {
          generatedAt: new Date().toISOString(),
          source: 'osrm',
          simplifyM: SIMPLIFY_M,
          maxKm: MAX_KM,
          klimovoMaxKm: KLIMOVO_MAX_KM,
          encoding: 'polyline5',
          pairs
        };
        writeShards(payload);
        console.log('progress', done + '/' + todo.length, 'failed', failed, 'pairs', Object.keys(pairs).length);
      }
      await sleep(80);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'osrm',
    simplifyM: SIMPLIFY_M,
    maxKm: MAX_KM,
    klimovoMaxKm: KLIMOVO_MAX_KM,
    encoding: 'polyline5',
    pairs
  };
  const index = writeShards(payload);
  if (fs.existsSync(OUT_PATH)) fs.unlinkSync(OUT_PATH);
  console.log('wrote', SHARD_DIR, 'shards', index.shards.length, 'pairs', Object.keys(pairs).length, 'failed', failed);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
