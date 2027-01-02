#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC_PATH = path.join(ROOT, 'data', 'klimovo-stop-roads.json');
const OUT_DIR = path.join(ROOT, 'data', 'roads');

function shardIdForPair(key) {
  return String(key || '').split('|')[0] || '';
}

function writeShards(payload) {
  const pairs = payload && payload.pairs && typeof payload.pairs === 'object' ? payload.pairs : {};
  const shards = {};
  Object.keys(pairs).forEach((key) => {
    const shardId = shardIdForPair(key);
    if (!shardId) return;
    if (!shards[shardId]) shards[shardId] = {};
    shards[shardId][key] = pairs[key];
  });

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const existing = fs.readdirSync(OUT_DIR);
  existing.forEach((name) => {
    if (name === 'index.json' || name.endsWith('.json')) {
      fs.unlinkSync(path.join(OUT_DIR, name));
    }
  });

  const shardIds = Object.keys(shards).sort();
  shardIds.forEach((shardId) => {
    const filePath = path.join(OUT_DIR, shardId + '.json');
    fs.writeFileSync(filePath, JSON.stringify({ pairs: shards[shardId] }));
  });

  const index = {
    generatedAt: payload.generatedAt || new Date().toISOString(),
    source: payload.source || 'osrm',
    simplifyM: payload.simplifyM,
    maxKm: payload.maxKm,
    klimovoMaxKm: payload.klimovoMaxKm,
    encoding: payload.encoding || 'polyline5',
    pairCount: Object.keys(pairs).length,
    shards: shardIds
  };
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(index));
  return index;
}

function main() {
  if (!fs.existsSync(SRC_PATH)) {
    throw new Error('Нет файла ' + SRC_PATH);
  }
  const payload = JSON.parse(fs.readFileSync(SRC_PATH, 'utf8'));
  const index = writeShards(payload);
  const bytes = fs.readdirSync(OUT_DIR).reduce((sum, name) => sum + fs.statSync(path.join(OUT_DIR, name)).size, 0);
  console.log('shards', index.shards.length, 'pairs', index.pairCount, 'bytes', bytes);
}

if (require.main === module) {
  main();
}

module.exports = { writeShards, shardIdForPair, OUT_DIR };
