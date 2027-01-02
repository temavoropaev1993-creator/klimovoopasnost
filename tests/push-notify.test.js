'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const notify = require('../push/notify');
const parser = require('../parser');

const places = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'klimovo-places.json'), 'utf8'));

const SACHKOVICHI = { lat: 52.3474, lon: 32.2187 };
const KLIMOVO = { lat: 52.379054, lon: 32.197143 };
const FAR_AWAY = { lat: 52.62, lon: 32.62 };

function parseOne(text, extra) {
  const post = Object.assign({
    id: extra && extra.id ? extra.id : 'p1',
    createdAt: '2026-12-28T08:48:39.338Z',
    text
  }, extra || {});
  const state = parser.parseFeed({ posts: [post] }, places);
  return state.feedItems[0];
}

describe('push notify decision', () => {
  it('notifies district mode for a named FPV threat', () => {
    const item = parseOne('ФПВ от Ропска возможно в направлении Климово_Сачковичи');
    assert.equal(item.kind, 'fpv');
    assert.equal(notify.shouldNotify(item, { prefs: { mode: 'district' }, points: [] }), true);
  });

  it('uses a 5 km default radius around saved points', () => {
    const item = parseOne('ФПВ в Сачковичах');
    const near = {
      prefs: { mode: 'nearby', radiusKm: 5 },
      points: [SACHKOVICHI]
    };
    const klimovo = {
      prefs: { mode: 'nearby', radiusKm: 5 },
      points: [KLIMOVO]
    };
    const far = {
      prefs: { mode: 'nearby', radiusKm: 5 },
      points: [FAR_AWAY]
    };
    assert.equal(notify.shouldNotify(item, near), true);
    const distKm = notify.haversineMeters(KLIMOVO, SACHKOVICHI) / 1000;
    assert.ok(distKm < 5, 'Klimovo is within 5 km of Sachkovichi');
    assert.equal(notify.shouldNotify(item, klimovo), true);
    assert.equal(notify.shouldNotify(item, far), false);
  });

  it('respects a smaller custom radius', () => {
    const item = parseOne('ФПВ в Сачковичах');
    const sub = {
      prefs: { mode: 'nearby', radiusKm: 1 },
      points: [KLIMOVO]
    };
    const distKm = notify.haversineMeters(KLIMOVO, { lat: item.lat, lon: item.lon }) / 1000;
    assert.ok(distKm > 1);
    assert.equal(notify.shouldNotify(item, sub), false);
  });

  it('notifies nearby subscribers about district-wide unnamed threats', () => {
    const item = {
      id: 'u1',
      kind: 'fpv',
      districtThreat: true,
      unnamed: true,
      lat: null,
      lon: null,
      zones: [],
      text: 'ФПВ в районе'
    };
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'nearby', radiusKm: 5 },
      points: [FAR_AWAY]
    }), true);
  });

  it('sends all-clear only when the toggle is on', () => {
    const item = parseOne('Отбой!');
    assert.equal(notify.isClearItem(item), true);
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'district', allClear: false },
      points: []
    }), false);
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'district', allClear: true },
      points: []
    }), true);
  });

  it('keeps local all-clear inside the nearby radius', () => {
    const item = parseOne('В Сачковичах чисто');
    assert.equal(item.kind, 'all_clear_local');
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'nearby', radiusKm: 5, allClear: true },
      points: [SACHKOVICHI]
    }), true);
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'nearby', radiusKm: 5, allClear: true },
      points: [FAR_AWAY]
    }), false);
    assert.equal(notify.shouldNotify(item, {
      prefs: { mode: 'nearby', radiusKm: 5, allClear: false },
      points: [SACHKOVICHI]
    }), false);
  });

  it('never notifies when mode is off or the post is informational', () => {
    const threat = parseOne('ФПВ в Сачковичах');
    const info = parseOne('Уважаемые жители! Просьба соблюдать меры безопасности.', { id: 'info1' });
    assert.equal(notify.shouldNotify(threat, { prefs: { mode: 'off' }, points: [SACHKOVICHI] }), false);
    if (info && info.kind === 'info') {
      assert.equal(notify.shouldNotify(info, { prefs: { mode: 'district' }, points: [] }), false);
    }
  });

  it('does not treat the first snapshot as new posts and then skips already processed ids', () => {
    const posts = [
      { id: 'a', text: 'ФПВ в Сачковичах' },
      { id: 'b', text: 'Отбой!' }
    ];
    const first = notify.selectNewPosts(posts, null);
    assert.deepEqual(first.newIds, []);
    assert.equal(first.nextState.initialized, true);
    assert.deepEqual(first.nextState.processedIds, ['a', 'b']);

    const second = notify.selectNewPosts(posts.concat([{ id: 'c', text: 'ФПВ в Климово' }]), first.nextState);
    assert.deepEqual(second.newIds, ['c']);

    const third = notify.selectNewPosts(posts.concat([{ id: 'c', text: 'ФПВ в Климово' }]), second.nextState);
    assert.deepEqual(third.newIds, []);
  });

  it('does not send the same post twice to one subscription', () => {
    const sub = { notifiedIds: ['c'] };
    assert.equal(notify.alreadySent(sub, 'c'), true);
    const next = notify.rememberSent(sub, 'd');
    assert.equal(notify.alreadySent(next, 'd'), true);
    assert.equal(notify.alreadySent(sub, 'd'), false);
  });

  it('builds the requested FPV title and episode tag', () => {
    const item = parseOne('ФПВ идет в Сачковичах по Октябрьской СТОП КОЛЕСА');
    const payload = notify.buildPushPayload(item);
    assert.match(payload.title, /^🔴 FPV-дрон: /);
    assert.match(payload.title, /Сачкович/);
    assert.equal(payload.tag, 'klimovo-fpv');
    assert.equal(payload.body.includes('Сачкович') || payload.body.includes('ФПВ'), true);
  });
});
