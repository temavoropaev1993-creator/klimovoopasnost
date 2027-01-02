'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const proxy = require('../proxy/index.js');
const parser = require('../parser.js');
const places = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'klimovo-places.json'), 'utf8'));
const fixtureHtml = fs.readFileSync(path.join(__dirname, 'fixtures', 'channel-eddsklim.html'), 'utf8');

function loadAllStopRoadPairs() {
  const roadsDir = path.join(__dirname, '..', 'data', 'roads');
  const index = JSON.parse(fs.readFileSync(path.join(roadsDir, 'index.json'), 'utf8'));
  const pairs = {};
  (index.shards || []).forEach((shardId) => {
    const shard = JSON.parse(fs.readFileSync(path.join(roadsDir, shardId + '.json'), 'utf8'));
    parser.mergeStopRoadPairs(pairs, shard && shard.pairs);
  });
  return { index, pairs };
}

const loadedStopRoads = loadAllStopRoadPairs();

const REAL_MESSAGES = [
  {
    id: '117864222670072080',
    createdAt: '2026-12-28T13:41:51.738Z',
    text: 'На данный момент фиксации ФПВ нет.',
    link: 'https://max.ru/channel_eddsklim/AaK84tP6KQk',
    expectKind: 'all_clear'
  },
  {
    id: '117863094038395280',
    createdAt: '2026-12-28T08:54:50.185Z',
    text: 'Отбой!',
    link: 'https://max.ru/channel_eddsklim/AaK73AxJeZY',
    expectKind: 'all_clear'
  },
  {
    id: '117863069734565230',
    createdAt: '2026-12-28T08:48:39.338Z',
    text: 'ФПВ от Ропска возможно в направлении Климово_Сачковичи',
    link: 'https://max.ru/channel_eddsklim/AaK71mOqdWs',
    expectKind: 'fpv'
  },
  {
    id: '117860230115195870',
    createdAt: '2026-12-27T20:46:30.185Z',
    text: 'ОТБОЙ ракетной опасности! На территории БРЯНСКОЙ ОБЛАСТИ 27.12.2026',
    isForward: true,
    forward: { channelTitle: 'МЧС Брянской области', postLink: 'https://max.ru/mchs_bryansk/AaK5QQNjcdw' },
    expectKind: 'info'
  },
  {
    id: '117860004603919330',
    createdAt: '2026-12-27T19:49:09.156Z',
    text: 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 27.12.2026! Запущена система оповещения.',
    isForward: true,
    forward: { channelTitle: 'МЧС Брянской области', postLink: 'https://max.ru/mchs_bryansk/AaK5C_KsCH4' },
    expectKind: 'info'
  },
  {
    id: '117859645518138880',
    createdAt: '2026-12-27T18:17:49.942Z',
    text: 'В сторону Черноооково СТОП КОЛЕСА сидит ждун',
    expectKind: 'ambush'
  },
  {
    id: 'dec27-okt',
    createdAt: '2026-12-27T17:13:00.000Z',
    text: 'ФПВ идет в Сачковичах по Октябрьской СТОП КОЛЕСА',
    expectKind: 'fpv'
  },
  {
    id: 'dec27-raipo',
    createdAt: '2026-12-27T17:16:00.000Z',
    text: 'Изображение с ФПВ пропало, предварительно кружит в районе складов РАЙПо',
    expectKind: 'fpv'
  },
  {
    id: 'dec27-stadium',
    createdAt: '2026-12-27T17:17:00.000Z',
    text: 'ФПВ в районе вышки на стадионе',
    expectKind: 'fpv'
  },
  {
    id: 'dec27-correction',
    createdAt: '2026-12-27T17:18:00.000Z',
    text: 'Отставить, Мираторг сачковичи',
    expectKind: 'correction'
  },
  {
    id: 'dec27-corridor',
    createdAt: '2026-12-27T17:19:00.000Z',
    text: 'Климово- Сачковичи СТОП КОЛЕСА',
    expectKind: 'fpv'
  },
  {
    id: 'dec27-local-clear',
    createdAt: '2026-12-27T17:40:00.000Z',
    text: 'На данный момент Климово- Сачковичи без фиксаций ФПВ.',
    expectKind: 'all_clear_local'
  },
  {
    id: 'extra-uav',
    createdAt: '2026-12-27T16:00:00.000Z',
    text: 'БПЛА в районе Чуровичей',
    expectKind: 'uav'
  },
  {
    id: 'extra-nr',
    createdAt: '2026-12-27T16:05:00.000Z',
    text: 'ФПВ над НР',
    expectKind: 'fpv'
  },
  {
    id: 'extra-sr',
    createdAt: '2026-12-27T16:06:00.000Z',
    text: 'ФПВ в районе СР',
    expectKind: 'fpv'
  },
  {
    id: 'extra-gg',
    createdAt: '2026-12-27T16:07:00.000Z',
    text: 'ФПВ у ГГ',
    expectKind: 'fpv'
  },
  {
    id: 'extra-school',
    createdAt: '2026-12-27T16:08:00.000Z',
    text: 'ФПВ у школы 1',
    expectKind: 'fpv'
  }
];

describe('proxy SvelteKit extractor', () => {
  it('parses unquoted keys, nested objects, escaped quotes and large ids without eval', () => {
    const literal = '{id:117864222670072080,text:"Он сказал \\"стоп\\"",ok:true,n:null,arr:[1,2,{a:false}]}';
    const value = proxy.parseJsLiteral(literal, 0);
    assert.equal(value.id, '117864222670072080');
    assert.equal(value.text, 'Он сказал "стоп"');
    assert.equal(value.ok, true);
    assert.equal(value.n, null);
    assert.equal(value.arr[2].a, false);
  });

  it('extracts channel and posts from the real MAX HTML fixture', () => {
    const extracted = proxy.extractChannelPayload(fixtureHtml);
    assert.equal(extracted.channel.title, 'Центр ЕДДС');
    assert.equal(extracted.channel.participantsCount, 4796);
    assert.ok(extracted.posts.length >= 8);
    const latest = extracted.posts[0];
    assert.equal(latest.id, '117864222670072080');
    assert.equal(latest.text, 'На данный момент фиксации ФПВ нет.');
    assert.equal(latest.link, 'https://max.ru/channel_eddsklim/AaK84tP6KQk');
    const ambush = extracted.posts.find((p) => /ждун/i.test(p.text));
    assert.ok(ambush);
    assert.match(ambush.text, /Черноооково/);
    const forwarded = extracted.posts.find((p) => p.isForward);
    assert.ok(forwarded);
    assert.equal(forwarded.forward.channelTitle, 'МЧС Брянской области');
  });

  it('does not use eval or new Function in the proxy source', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'proxy', 'index.js'), 'utf8');
    assert.equal(/\beval\s*\(/.test(src), false);
    assert.equal(/new Function\s*\(/.test(src), false);
  });
});

describe('proxy handler CORS and cache', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    proxy.resetCache();
  });

  after(() => {
    globalThis.fetch = originalFetch;
    proxy.resetCache();
  });

  it('answers OPTIONS preflight for localhost and GitHub Pages', async () => {
    const local = await proxy.handler({ httpMethod: 'OPTIONS', headers: { origin: 'http://localhost:8080' } });
    assert.equal(local.statusCode, 204);
    assert.equal(local.headers['Access-Control-Allow-Origin'], 'http://localhost:8080');

    const pages = await proxy.handler({ httpMethod: 'OPTIONS', headers: { Origin: 'https://temavoropaev1993-creator.github.io' } });
    assert.equal(pages.headers['Access-Control-Allow-Origin'], 'https://temavoropaev1993-creator.github.io');

    const site = await proxy.handler({ httpMethod: 'OPTIONS', headers: { origin: 'https://klimovo.sourcecraft.site' } });
    assert.equal(site.headers['Access-Control-Allow-Origin'], 'https://klimovo.sourcecraft.site');
  });

  it('returns parsed live payload and caches it for 15 seconds', async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => fixtureHtml };
    };
    const first = await proxy.handler({ httpMethod: 'GET', headers: { origin: 'http://localhost:3000' } });
    const second = await proxy.handler({ httpMethod: 'GET', headers: { origin: 'http://localhost:3000' } });
    assert.equal(first.statusCode, 200);
    const body = JSON.parse(first.body);
    assert.equal(body.ok, true);
    assert.equal(body.source, 'https://max.ru/channel_eddsklim');
    assert.ok(body.fetchedAt);
    assert.equal(body.channel.title, 'Центр ЕДДС');
    assert.ok(Array.isArray(body.posts) && body.posts.length >= 8);
    assert.equal(calls, 1);
    assert.equal(JSON.parse(second.body).posts[0].id, body.posts[0].id);
  });
});

describe('EDDS message parser', () => {
  it('classifies every listed real Dec 27-28 message', () => {
    REAL_MESSAGES.forEach((msg) => {
      const kind = parser.threatTypeOf(msg.text, msg);
      assert.equal(kind, msg.expectKind, msg.text + ' => ' + kind);
    });
  });

  it('maps typos, cases and abbreviations to Klimovo places', () => {
    const chern = parser.matchPlaces('В сторону Черноооково СТОП КОЛЕСА сидит ждун', places);
    assert.ok(chern.some((p) => p.id === 'chernookovo'));

    const sach = parser.matchPlaces('ФПВ идет в Сачковичах по Октябрьской СТОП КОЛЕСА', places);
    assert.ok(sach.some((p) => p.id === 'oktyabrskaya-sachkovichi' || p.id === 'sachkovichi'));

    const nr = parser.matchPlaces('ФПВ над НР', places);
    assert.ok(nr.some((p) => p.id === 'novy-ropsk'));

    const sr = parser.matchPlaces('ФПВ в районе СР', places);
    assert.ok(sr.some((p) => p.id === 'stary-ropsk'));

    const gg = parser.matchPlaces('ФПВ у ГГ', places);
    assert.ok(gg.some((p) => p.id === 'gg'));
  });

  it('builds chronological map state for the 27 Dec combat sequence', () => {
    const sequence = REAL_MESSAGES.filter((m) => String(m.id).startsWith('dec27-')).map((m) => ({
      id: m.id,
      text: m.text,
      createdAt: m.createdAt,
      link: 'https://max.ru/channel_eddsklim/' + m.id,
      isForward: false
    }));
    const beforeClear = parser.parsePosts(sequence.filter((p) => p.id !== 'dec27-local-clear'), places);
    assert.equal(beforeClear.allClear, false);
    assert.ok(beforeClear.active.some((z) => z.kind === 'fpv' && z.roadId === 'klimovo-sachkovichi' && z.highlight === 'fpv_road'));
    assert.ok(beforeClear.active.some((z) => /мираторг/i.test(z.place)));
    assert.equal(beforeClear.active.some((z) => /стадион/i.test(z.place)), false);

    const afterLocal = parser.parsePosts(sequence, places);
    assert.equal(afterLocal.active.some((z) => z.roadId === 'klimovo-sachkovichi'), false);
    assert.ok(afterLocal.feedItems.length >= 6);
  });

  it('keeps forwarded MChS messages as info without spawning FPV zones', () => {
    const state = parser.parsePosts([
      {
        id: 'mchs-1',
        text: 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 27.12.2026!',
        createdAt: '2026-12-27T19:49:09.156Z',
        isForward: true,
        forward: { channelTitle: 'МЧС Брянской области' },
        link: 'https://max.ru/channel_eddsklim/AaK5DLuke-Q'
      },
      {
        id: 'mchs-2',
        text: 'ОТБОЙ ракетной опасности! На территории БРЯНСКОЙ ОБЛАСТИ 27.12.2026',
        createdAt: '2026-12-27T20:46:30.185Z',
        isForward: true,
        forward: { channelTitle: 'МЧС Брянской области' },
        link: 'https://max.ru/channel_eddsklim/AaK5QT0pe-Q'
      }
    ], places);
    assert.equal(state.active.length, 0);
    assert.equal(state.feedItems.every((item) => item.kind === 'info'), true);
    assert.equal(state.feedItems.every((item) => item.feedOnly), true);
  });

  it('treats the live 28 Dec snapshot as all-clear after the latest EDDS post', () => {
    const extracted = proxy.extractChannelPayload(fixtureHtml);
    const state = parser.parseFeed({
      ok: true,
      source: 'https://max.ru/channel_eddsklim',
      fetchedAt: '2026-12-28T13:53:18.000Z',
      channel: extracted.channel,
      posts: extracted.posts
    }, places);
    assert.equal(state.allClear, true);
    assert.equal(state.statusLevel, 'low');
    assert.equal(state.activeZones.length, 0);
    assert.equal(state.activeRoads.length, 0);
    assert.ok(state.feedItems.length >= 8);
    assert.equal(state.feedItems[0].text, 'На данный момент фиксации ФПВ нет.');
    const fpvCorridor = state.feedItems.find((item) => /Климово_Сачковичи/.test(item.text));
    assert.ok(fpvCorridor);
    assert.equal(fpvCorridor.kind, 'fpv');
    assert.equal(fpvCorridor.level, 'medium');
    assert.equal(fpvCorridor.roadId, 'klimovo-sachkovichi');
    const zhdun = state.feedItems.find((item) => /ждун/i.test(item.text));
    assert.ok(zhdun);
    assert.equal(zhdun.kind, 'ambush');
    assert.equal(zhdun.roadId, 'klimovo-chernookovo');
  });

  it('highlights the Chernookovo road for the ambush alert until all-clear', () => {
    const state = parser.parsePosts([
      {
        id: 'z1',
        text: 'В сторону Черноооково СТОП КОЛЕСА сидит ждун',
        createdAt: '2026-12-27T18:17:49.942Z',
        link: 'https://max.ru/channel_eddsklim/AaK4uSB2Tfs'
      }
    ], places);
    assert.equal(state.allClear, false);
    assert.equal(state.activeRoads.length, 1);
    assert.equal(state.activeRoads[0].roadId, 'klimovo-chernookovo');
    assert.ok(state.activeRoads[0].roadPath.length >= 2);

    const cleared = parser.parsePosts([
      {
        id: 'z1',
        text: 'В сторону Черноооково СТОП КОЛЕСА сидит ждун',
        createdAt: '2026-12-27T18:17:49.942Z'
      },
      {
        id: 'z2',
        text: 'Отбой!',
        createdAt: '2026-12-28T08:54:50.185Z'
      }
    ], places);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.activeRoads.length, 0);
  });

  it('parses at least 15 real EDDS messages', () => {
    assert.ok(REAL_MESSAGES.length >= 15);
    const state = parser.parsePosts(REAL_MESSAGES.map((m) => ({
      id: m.id,
      text: m.text,
      createdAt: m.createdAt,
      link: m.link || '',
      isForward: !!m.isForward,
      forward: m.forward
    })), places);
    assert.equal(state.feedItems.length, REAL_MESSAGES.length);
  });
});

function parseOne(text, extra) {
  return parser.parsePosts([{
    id: extra && extra.id ? extra.id : 't1',
    text,
    createdAt: extra && extra.createdAt ? extra.createdAt : '2026-12-29T12:00:00.000Z',
    isForward: !!(extra && extra.isForward),
    forward: extra && extra.forward
  }], places);
}

describe('new places, abbreviations and display rules', () => {
  it('matches RAIPO, stadium/tower, school 1, POST, VCH and railway station', () => {
    assert.ok(parser.matchPlaces('склады РАЙПо', places).some((p) => p.id === 'raipo'));
    assert.ok(parser.matchPlaces('РАЙПО', places).some((p) => p.id === 'raipo'));
    assert.ok(parser.matchPlaces('ФПВ у стадиона', places).some((p) => p.id === 'stadium'));
    assert.ok(parser.matchPlaces('вышка на стадионе', places).some((p) => p.id === 'stadium'));
    assert.ok(parser.matchPlaces('школа 1', places).some((p) => p.id === 'school-1'));
    assert.ok(parser.matchPlaces('школа №1', places).some((p) => p.id === 'school-1'));
    assert.ok(parser.matchPlaces('первая школа', places).some((p) => p.id === 'school-1'));
    assert.ok(parser.matchPlaces('ПОСТ', places).some((p) => p.id === 'post-sachkovichi'));
    assert.equal(parser.matchPlaces('пост', places).some((p) => p.id === 'post-sachkovichi'), false);
    assert.ok(parser.matchPlaces('ВЧ', places).some((p) => p.id === 'vch'));
    assert.equal(parser.matchPlaces('вч', places).some((p) => p.id === 'vch'), false);
    assert.ok(parser.matchPlaces('ЖД', places).some((p) => p.id === 'zhd-vokzal'));
    assert.ok(parser.matchPlaces('ж/д', places).some((p) => p.id === 'zhd-vokzal'));
    assert.ok(parser.matchPlaces('вокзал', places).some((p) => p.id === 'zhd-vokzal'));

    const raipo = places.places.find((p) => p.id === 'raipo');
    const stadium = places.places.find((p) => p.id === 'stadium');
    const school = places.places.find((p) => p.id === 'school-1');
    const post = places.places.find((p) => p.id === 'post-sachkovichi');
    const vch = places.places.find((p) => p.id === 'vch');
    const zhd = places.places.find((p) => p.id === 'zhd-vokzal');
    assert.equal(raipo.lat, 52.36796);
    assert.equal(stadium.lat, 52.367185);
    assert.equal(school.lon, 32.182984);
    assert.equal(post.lat, 52.357058);
    assert.equal(vch.lat, 52.347923);
    assert.equal(zhd.lon, 32.190512);
  });

  it('defaults Oktyabrskaya to Klimovo and switches to Sachkovichi when the village is named', () => {
    const klimovoStreet = parseOne('ФПВ на Октябрьской');
    assert.equal(klimovoStreet.feedItems[0].placeId, 'oktyabrskaya-klimovo');
    const sachStreet = parseOne('ФПВ идет в Сачковичах по Октябрьской СТОП КОЛЕСА');
    assert.equal(sachStreet.feedItems[0].placeId, 'oktyabrskaya-sachkovichi');
    const sachCase = parser.matchPlaces('Октябрьская в Сачковичах', places);
    assert.ok(sachCase.some((p) => p.id === 'oktyabrskaya-sachkovichi'));
    assert.equal(sachCase.some((p) => p.id === 'oktyabrskaya-klimovo'), false);
  });

  it('stores the Klimovo–Sachkovichi road between the requested endpoints', () => {
    const road = places.roads.find((r) => r.id === 'klimovo-sachkovichi');
    assert.ok(road.path.length >= 10);
    assert.ok(Math.abs(road.path[0][0] - 52.3597) < 0.01);
    assert.ok(Math.abs(road.path[road.path.length - 1][0] - 52.3497) < 0.01);
    const pair = places.roads.find((r) => r.id === 'chernookovo-istopki');
    assert.ok(pair && pair.path.length >= 2);
    assert.ok(places.roads.length > 50);
  });

  it('treats stop-wheels as FPV circles on each named settlement, not as zhdun', () => {
    const one = parseOne('Сачковичи СТОП КОЛЁСА');
    assert.equal(parser.threatTypeOf('Сачковичи СТОП КОЛЁСА', {}), 'fpv');
    assert.equal(one.active.length, 1);
    assert.equal(one.active[0].kind, 'fpv');
    assert.equal(one.active[0].highlight, 'threat_circle');
    assert.equal(one.active[0].level, 'medium');
    assert.equal(one.active[0].placeId, 'sachkovichi');
    assert.equal(one.active[0].roadId, null);

    const pair = parseOne('Чернооково, Истопки СТОП КОЛЕСА!');
    assert.equal(parser.threatTypeOf('Чернооково, Истопки СТОП КОЛЕСА!', {}), 'fpv');
    assert.equal(pair.activeZones.length, 2);
    assert.deepEqual(pair.activeZones.map((z) => z.placeId).sort(), ['chernookovo', 'istopki']);
    assert.equal(pair.activeZones.every((z) => z.kind === 'fpv' && z.highlight === 'threat_circle' && z.level === 'medium' && !z.roadId), true);
    assert.equal(pair.activeRoads.length, 1);
    assert.equal(pair.activeRoads[0].level, 'medium');
    assert.equal(pair.activeRoads[0].highlight, 'fpv_road');
    assert.ok(pair.activeRoads[0].roadPath.length >= 2);

    const spaced = parseOne('Климово Сачковичи СТОП ДВИЖЕНИЕ!!!!!');
    assert.equal(spaced.activeZones.length, 2);
    assert.deepEqual(spaced.activeZones.map((z) => z.placeId).sort(), ['klimovo', 'sachkovichi']);
    assert.equal(spaced.activeZones.every((z) => z.kind === 'fpv' && z.level === 'medium' && !z.roadPath), true);
    assert.equal(spaced.activeRoads.length, 1);
    assert.ok(spaced.activeRoads[0].roadPath.length >= 2);
  });

  it('keeps confirmed FPV without возможно as a red high zone', () => {
    const sach = parseOne('ФПВ в Сачковичах.......');
    assert.equal(sach.active[0].kind, 'fpv');
    assert.equal(sach.active[0].level, 'high');
    assert.equal(sach.active[0].placeId, 'sachkovichi');

    const nr = parseOne('ФПВ над НР');
    assert.equal(nr.active[0].level, 'high');
    assert.equal(nr.active[0].placeId, 'novy-ropsk');

    const possible = parseOne('ФПВ возможно в Сачковичах');
    assert.equal(possible.active[0].level, 'medium');
    assert.equal(possible.active[0].placeId, 'sachkovichi');
  });

  it('marks a confirmed FPV place red and stop-only places yellow in the same message', () => {
    const mixed = parseOne('ФПВ в Сачковичах, Истопки СТОП КОЛЕСА');
    const byId = Object.fromEntries(mixed.active.map((z) => [z.placeId, z]));
    assert.equal(byId.sachkovichi.level, 'high');
    assert.equal(byId.istopki.level, 'medium');
    assert.equal(mixed.active.every((z) => z.kind === 'fpv' && z.highlight === 'threat_circle'), true);
  });

  it('treats FPV отбой anywhere as a full all-clear and never as a threat', () => {
    [
      'ФПВ Отбой......',
      'Отбой ФПВ',
      'ФПВ отбой......',
      'ОТБОЙ!',
      'ОТБОЙ ФПВ',
      'ФПВ Отбой'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}), 'all_clear', text);
      const state = parseOne(text);
      assert.equal(state.allClear, true, text);
      assert.equal(state.active.length, 0, text);
    });

    const cleared = parser.parsePosts([
      { id: 'a1', text: 'Сачковичи СТОП КОЛЁСА', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'a2', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-29T10:05:00.000Z' },
      { id: 'a3', text: 'ФПВ Отбой......', createdAt: '2026-12-29T10:06:00.000Z' }
    ], places);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
  });

  it('highlights a yellow FPV road only for трасса/дорога or a hyphenated road name', () => {
    const hyphen = parseOne('Климово- Сачковичи СТОП КОЛЕСА');
    assert.equal(hyphen.active[0].kind, 'fpv');
    assert.equal(hyphen.active[0].highlight, 'fpv_road');
    assert.equal(hyphen.active[0].level, 'medium');
    assert.equal(hyphen.active[0].roadId, 'klimovo-sachkovichi');
    assert.ok(hyphen.active[0].roadPath.length >= 2);

    const underscored = parseOne('Климово_Сачковичи СТОП КОЛЕСА');
    assert.equal(underscored.active[0].roadId, 'klimovo-sachkovichi');
    assert.equal(underscored.active[0].highlight, 'fpv_road');
    assert.equal(underscored.active[0].level, 'medium');

    const highway = parseOne('трасса Климово – Новозыбков СТОП КОЛЕСА');
    assert.equal(highway.feedItems[0].kind, 'fpv');
    assert.equal(highway.activeRoads.length, 1);
    assert.equal(highway.activeRoads[0].highlight, 'fpv_road');
    assert.equal(highway.activeRoads[0].level, 'medium');
    assert.equal(highway.activeRoads[0].roadId, 'klimovo-novozybkov');
    assert.deepEqual(highway.activeZones.map((z) => z.placeId).sort(), ['klimovo', 'novozybkov']);
    assert.equal(highway.activeZones.every((z) => z.level === 'medium' && z.highlight === 'threat_circle'), true);

    const road = parseOne('дорога Климово Сачковичи СТОП КОЛЕСА');
    assert.equal(road.activeRoads[0].roadId, 'klimovo-sachkovichi');
    assert.equal(road.activeRoads[0].highlight, 'fpv_road');
    assert.equal(road.activeRoads[0].level, 'medium');
    assert.deepEqual(road.activeZones.map((z) => z.placeId).sort(), ['klimovo', 'sachkovichi']);
  });

  it('draws a dashed yellow ambush circle when a zhdun sits in a settlement', () => {
    const state = parseOne('возможно села ждуном в Сачковичи');
    assert.equal(state.active[0].kind, 'ambush');
    assert.equal(state.active[0].highlight, 'ambush_circle');
    assert.equal(state.active[0].placeId, 'sachkovichi');
    assert.equal(state.active[0].roadPath, null);
    assert.equal(state.active[0].untilClear, true);
    assert.equal(state.active[0].ttlMs, parser.AMBUSH_TTL_MS);

    const live = parseOne('Возможно села ЖДУНОМ в Чернооково!!!!');
    assert.equal(live.active[0].highlight, 'ambush_circle');
    assert.equal(live.active[0].placeId, 'chernookovo');
    assert.equal(live.active[0].untilClear, true);
    assert.equal(live.active[0].ttlMs, parser.AMBUSH_TTL_MS);
  });

  it('parses the 29 Dec live EDDS posts without false threats', () => {
    const cases = [
      ['ФПВ от Брахлова в сторону Чернооково', 'fpv', 'chernookovo'],
      ['ФПВ от Брахлова в сторону Чернооково.....', 'fpv', 'chernookovo'],
      ['ФПВ в Сачковичах.......', 'fpv', 'sachkovichi'],
      ['ФПВ движется в сторону Брахлова', 'fpv', 'brakhlov'],
      ['ОТБОЙ ФПВ', 'all_clear', null],
      ['ФПВ в сторону Нового Ропска', 'fpv', 'novy-ropsk'],
      ['ФПВ в направлении Нового Ропска', 'fpv', 'novy-ropsk'],
      ['На данный момент фиксации ФПВ нет.', 'all_clear', null],
      ['ФПВ Отбой......', 'all_clear', null],
      ['Климово Сачковичи СТОП ДВИЖЕНИЕ!!!!!', 'fpv', null],
      ['Чернооково, Истопки СТОП КОЛЕСА!', 'fpv', null],
      ['Трасса Истопки Ченооково СТОП ДВИЖЕНИЕ возможно ждун!!!!!', 'ambush', 'chernookovo-istopki'],
      ['Возможно села ЖДУНОМ в Чернооково!!!!', 'ambush', 'chernookovo'],
      ['Чернооково ФПВ на волокне!!!', 'fpv', 'chernookovo']
    ];
    cases.forEach(([text, kind, placeOrRoad]) => {
      assert.equal(parser.threatTypeOf(text, {}), kind, text);
      const state = parseOne(text);
      if (kind === 'all_clear') {
        assert.equal(state.allClear, true, text);
        return;
      }
      const item = state.feedItems[0];
      const roadIds = new Set(places.roads.map((r) => r.id));
      if (placeOrRoad && roadIds.has(placeOrRoad)) {
        assert.equal(item.roadId, placeOrRoad, text);
      } else if (placeOrRoad) {
        assert.equal(state.active.some((z) => z.placeId === placeOrRoad) || item.placeId === placeOrRoad, true, text);
      }
    });

    const spaced = parseOne('Климово Сачковичи СТОП ДВИЖЕНИЕ!!!!!');
    assert.equal(spaced.activeZones.length, 2);
    assert.equal(spaced.activeRoads.length, 1);
    assert.equal(spaced.active.every((z) => z.kind === 'fpv'), true);

    const commaPair = parseOne('Чернооково, Истопки СТОП КОЛЕСА!');
    assert.equal(commaPair.activeZones.length, 2);
    assert.equal(commaPair.activeZones.every((z) => z.kind === 'fpv' && z.level === 'medium' && !z.roadId), true);
    assert.equal(commaPair.activeRoads.length, 1);

    const confirmed = parseOne('ФПВ в Сачковичах.......');
    assert.equal(confirmed.active[0].level, 'high');
    assert.equal(confirmed.active[0].placeId, 'sachkovichi');
  });

  it('treats дартс as an airplane-type FPV drone in every rule', () => {
    assert.equal(parser.threatTypeOf('Дартс на подходе к Климово', {}), 'fpv');
    assert.equal(parser.threatTypeOf('ДАРТС в Сачковичах', {}), 'fpv');
    assert.equal(parser.threatTypeOf('дартсом над Истопками', {}), 'fpv');
    assert.equal(parser.threatTypeOf('Дартс отбой', {}), 'all_clear');
    assert.equal(parser.threatTypeOf('Отбой дартс', {}), 'all_clear');

    const klimovo = parseOne('Дартс на подходе к Климово');
    assert.equal(klimovo.feedItems[0].kind, 'fpv');
    assert.equal(klimovo.feedItems[0].darts, true);
    assert.equal(klimovo.active[0].placeId, 'klimovo');
    assert.equal(klimovo.active[0].level, 'high');
    assert.equal(klimovo.feedItems[0].feedOnly, false);

    const sach = parseOne('дартса в Сачковичах');
    assert.equal(sach.active[0].placeId, 'sachkovichi');
    assert.equal(sach.active[0].kind, 'fpv');

    const possible = parseOne('Дартс возможно у Чернооково');
    assert.equal(possible.active[0].level, 'medium');
    assert.equal(possible.active[0].placeId, 'chernookovo');

    const unnamed = parseOne('Дартс на подходе');
    assert.equal(unnamed.feedItems[0].kind, 'fpv');
    assert.equal(unnamed.feedItems[0].feedOnly, false);
    assert.equal(unnamed.feedItems[0].darts, true);
    assert.equal(unnamed.feedItems[0].districtThreat, true);
    assert.equal(unnamed.allClear, false);
    assert.equal(unnamed.active.length, 1);
    assert.equal(unnamed.active[0].unnamed, true);
    assert.equal(unnamed.activeZones.length, 0);
    assert.equal(unnamed.feedItems[0].placeId, null);
    assert.notEqual(unnamed.feedItems[0].placeId, 'klimovo');

    const cleared = parser.parsePosts([
      { id: 'd1', text: 'Дартс на подходе к Климово', createdAt: '2026-12-29T12:00:00.000Z' },
      { id: 'd2', text: 'Дартс отбой', createdAt: '2026-12-29T12:05:00.000Z' }
    ], places);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
  });
});

describe('чисто, спокойно, отработал and попала', () => {
  it('treats bare чисто and спокойно as a full district all-clear', () => {
    ['чисто', 'Чисто!', 'спокойно', 'Спокойно.', 'В районе чисто', 'По району спокойно'].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}), 'all_clear', text);
      const state = parseOne(text);
      assert.equal(state.allClear, true, text);
      assert.equal(state.feedItems[0].allClear, true, text);
    });

    const cleared = parser.parsePosts([
      { id: 'c1', text: 'Сачковичи СТОП КОЛЁСА', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'c2', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-29T10:05:00.000Z' },
      { id: 'c3', text: 'чисто', createdAt: '2026-12-29T10:06:00.000Z' }
    ], places);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);

    const calm = parser.parsePosts([
      { id: 'c4', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T11:00:00.000Z' },
      { id: 'c5', text: 'спокойно', createdAt: '2026-12-29T11:05:00.000Z' }
    ], places);
    assert.equal(calm.allClear, true);
    assert.equal(calm.active.length, 0);
  });

  it('treats named чисто and спокойно as a local all-clear', () => {
    assert.equal(parser.threatTypeOf('Сачковичи чисто', {}), 'all_clear_local');
    assert.equal(parser.threatTypeOf('Сачковичи спокойно', {}), 'all_clear_local');
    assert.equal(parser.threatTypeOf('Чисто в Сачковичах', {}), 'all_clear_local');

    const local = parser.parsePosts([
      { id: 'l1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'l2', text: 'ФПВ в Чернооково', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'l3', text: 'Сачковичи чисто', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(local.feedItems[0].kind, 'all_clear_local');
    assert.equal(local.feedItems[0].localClear, true);
    assert.equal(local.active.some((z) => z.placeId === 'sachkovichi'), false);
    assert.equal(local.active.some((z) => z.placeId === 'chernookovo'), true);

    const calmLocal = parser.parsePosts([
      { id: 'l4', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'l5', text: 'возможно села ждуном в Сачковичи', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'l6', text: 'Сачковичи спокойно', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(calmLocal.feedItems[0].kind, 'all_clear_local');
    assert.equal(calmLocal.active.length, 0);
  });

  it('keeps отбой as a full all-clear even when a place is named', () => {
    assert.equal(parser.threatTypeOf('Сачковичи отбой', {}), 'all_clear');
    const state = parser.parsePosts([
      { id: 'o1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'o2', text: 'ФПВ в Чернооково', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'o3', text: 'Сачковичи отбой', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(state.allClear, true);
    assert.equal(state.active.length, 0);
  });

  it('clears the Klimovo/stadium zone after отработал по вышке', () => {
    assert.equal(parser.threatTypeOf('отработал по вышке', {}), 'strike');
    assert.equal(parser.threatTypeOf('ФПВ отработала в Сачковичах', {}, places), 'all_clear_local');
    assert.equal(parser.threatTypeOf('отработали', {}), 'strike');
    assert.equal(parser.threatTypeOf('отработано', {}), 'strike');

    const stadium = parser.parsePosts([
      { id: 'w1', text: 'ФПВ в районе вышки на стадионе', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'w2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'w3', text: 'отработал по вышке', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(stadium.feedItems[0].kind, 'strike');
    assert.equal(stadium.feedItems[0].strikeClear, true);
    assert.equal(stadium.active.some((z) => z.placeId === 'stadium'), false);
    assert.equal(stadium.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(stadium.active.some((z) => z.kind === 'fpv' && z.placeId === 'klimovo'), false);

    const klimovo = parser.parsePosts([
      { id: 'w4', text: 'ФПВ в Климово', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'w5', text: 'отработал по вышке', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(klimovo.active.some((z) => z.placeId === 'klimovo'), false);

    const sach = parser.parsePosts([
      { id: 'w6', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'w7', text: 'ФПВ в Чернооково', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'w8', text: 'ФПВ отработала в Сачковичах', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(sach.active.some((z) => z.placeId === 'sachkovichi'), false);
    assert.equal(sach.active.some((z) => z.placeId === 'chernookovo'), true);
    assert.equal(sach.feedItems[0].kind, 'all_clear_local');
  });

  it('clears only the latest FPV zone when попала в машину names no place', () => {
    assert.equal(parser.threatTypeOf('попала в машину', {}), 'strike');
    assert.equal(parser.threatTypeOf('попал', {}), 'strike');
    assert.equal(parser.threatTypeOf('попали', {}), 'strike');
    assert.equal(parser.threatTypeOf('попадание', {}), 'strike');

    const state = parser.parsePosts([
      { id: 'p1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'p2', text: 'Дартс на подходе к Чернооково', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'p3', text: 'попала в машину', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(state.feedItems[0].kind, 'strike');
    assert.equal(state.feedItems[0].strikeClear, true);
    assert.equal(state.active.some((z) => z.placeId === 'chernookovo'), false);
    assert.equal(state.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(state.active.filter((z) => z.kind === 'fpv').length, 1);
    assert.equal(state.feedItems[0].placeId, 'chernookovo');
  });

  it('does not create a threat zone from a strike message', () => {
    const lone = parseOne('отработал по вышке');
    assert.equal(lone.feedItems[0].kind, 'strike');
    assert.equal(lone.active.length, 0);
    assert.equal(lone.feedItems[0].feedOnly, false);

    const hit = parseOne('попала в машину');
    assert.equal(hit.feedItems[0].kind, 'strike');
    assert.equal(hit.active.length, 0);
  });

  it('leaves a ждун zone in place after отработал or попала', () => {
    const named = parser.parsePosts([
      { id: 'z1', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'z2', text: 'ФПВ в районе вышки на стадионе', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 'z3', text: 'отработал по вышке', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(named.active.some((z) => z.kind === 'ambush' && z.placeId === 'chernookovo'), true);
    assert.equal(named.active.some((z) => z.placeId === 'stadium'), false);

    const unnamed = parser.parsePosts([
      { id: 'z4', text: 'возможно села ждуном в Сачковичи', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 'z5', text: 'попала в машину', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(unnamed.active.length, 1);
    assert.equal(unnamed.active[0].kind, 'ambush');
    assert.equal(unnamed.active[0].placeId, 'sachkovichi');
  });

  it('does not treat сразу, средне or постоянно as a named abbreviation', () => {
    assert.equal(parser.threatTypeOf('чисто сразу', {}), 'all_clear');
    assert.equal(parser.threatTypeOf('спокойно, средне', {}), 'all_clear');
    assert.equal(parser.threatTypeOf('без фиксаций сразу', {}), 'all_clear');
    assert.equal(parser.matchPlaces('сразу', places).some((p) => p.id === 'stary-ropsk'), false);
    assert.equal(parser.matchPlaces('средне', places).some((p) => p.id === 'stary-ropsk'), false);
    assert.equal(parser.matchPlaces('постоянно', places).some((p) => p.id === 'post-sachkovichi'), false);

    const state = parser.parsePosts([
      { id: 's1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      { id: 's2', text: 'ФПВ в районе СР', createdAt: '2026-12-29T10:01:00.000Z' },
      { id: 's3', text: 'чисто сразу', createdAt: '2026-12-29T10:02:00.000Z' }
    ], places);
    assert.equal(state.feedItems[0].kind, 'all_clear');
    assert.equal(state.allClear, true);
  });

  it('never lets ракетн messages clear FPV zones via the new words', () => {
    assert.equal(parser.threatTypeOf('ОТБОЙ ракетной опасности, чисто', {}), 'info');
    const state = parser.parsePosts([
      { id: 'r1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T10:00:00.000Z' },
      {
        id: 'r2',
        text: 'ОТБОЙ ракетной опасности! На территории БРЯНСКОЙ ОБЛАСТИ. Спокойно.',
        createdAt: '2026-12-29T10:05:00.000Z',
        isForward: true,
        forward: { channelTitle: 'МЧС Брянской области' }
      },
      { id: 'r3', text: 'ракетная опасность, отработали ПВО', createdAt: '2026-12-29T10:06:00.000Z' }
    ], places);
    assert.equal(state.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(state.feedItems.find((item) => item.id === 'r2').kind, 'info');
    assert.notEqual(state.feedItems.find((item) => item.id === 'r3').kind, 'strike');
    assert.notEqual(state.feedItems.find((item) => item.id === 'r3').kind, 'all_clear');
  });
});

describe('zone lifetimes and reply all-clear', () => {
  it('keeps FPV zones for 60 minutes and zhdun zones for 5 hours', () => {
    assert.equal(parser.LIVE_FPV_TTL_MS, 60 * 60 * 1000);
    assert.equal(parser.AMBUSH_TTL_MS, 5 * 60 * 60 * 1000);

    const fpvCreated = '2026-12-29T12:00:00.000Z';
    const fpvPosts = [{ id: 'ttl-fpv', text: 'ФПВ в Сачковичах', createdAt: fpvCreated }];
    const fpvAlive = parser.parsePosts(fpvPosts, places, { now: '2026-12-29T12:59:00.000Z' });
    assert.equal(fpvAlive.active.length, 1);
    assert.equal(fpvAlive.active[0].ttlMs, parser.LIVE_FPV_TTL_MS);
    const fpvGone = parser.parsePosts(fpvPosts, places, { now: '2026-12-29T13:00:00.000Z' });
    assert.equal(fpvGone.active.length, 0);

    const dartsGone = parser.parsePosts([
      { id: 'ttl-darts', text: 'Дартс на подходе к Климово', createdAt: fpvCreated }
    ], places, { now: '2026-12-29T13:00:00.000Z' });
    assert.equal(dartsGone.active.length, 0);

    const uavGone = parser.parsePosts([
      { id: 'ttl-uav', text: 'БПЛА в районе Чуровичей', createdAt: fpvCreated }
    ], places, { now: '2026-12-29T13:00:00.000Z' });
    assert.equal(uavGone.active.length, 0);

    const stopAlive = parser.parsePosts([
      { id: 'ttl-stop', text: 'Сачковичи СТОП КОЛЁСА', createdAt: fpvCreated }
    ], places, { now: '2026-12-29T12:59:00.000Z' });
    assert.equal(stopAlive.active.length, 1);
    const stopGone = parser.parsePosts([
      { id: 'ttl-stop', text: 'Сачковичи СТОП КОЛЁСА', createdAt: fpvCreated }
    ], places, { now: '2026-12-29T13:00:00.000Z' });
    assert.equal(stopGone.active.length, 0);

    const restarted = parser.parsePosts([
      { id: 'ttl-fpv', text: 'ФПВ в Сачковичах', createdAt: fpvCreated },
      { id: 'ttl-fpv-2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T12:30:00.000Z' }
    ], places, { now: '2026-12-29T13:00:00.000Z' });
    assert.equal(restarted.active.length, 1);
    assert.equal(restarted.active[0].postId, 'ttl-fpv-2');

    const zhdunCreated = '2026-12-29T14:39:29.168Z';
    const zhdunPosts = [{ id: 'ttl-zhdun', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: zhdunCreated }];
    const zhdunAlive = parser.parsePosts(zhdunPosts, places, { now: '2026-12-29T19:39:00.000Z' });
    assert.equal(zhdunAlive.active.length, 1);
    assert.equal(zhdunAlive.active[0].kind, 'ambush');
    assert.equal(zhdunAlive.active[0].ttlMs, parser.AMBUSH_TTL_MS);
    const zhdunGone = parser.parsePosts(zhdunPosts, places, { now: '2026-12-29T19:39:29.168Z' });
    assert.equal(zhdunGone.active.length, 0);

    const roadZhdun = parser.parsePosts([
      { id: 'ttl-road', text: 'В сторону Черноооково СТОП КОЛЕСА сидит ждун', createdAt: zhdunCreated }
    ], places, { now: '2026-12-29T19:39:29.168Z' });
    assert.equal(roadZhdun.active.length, 0);
  });

  it('clears a Chernookovo zhdun after a bare чисто when the public feed has no reply target', () => {
    const state = parser.parsePosts([
      {
        id: '117870111566613600',
        text: 'Возможно села ЖДУНОМ в Чернооково!!!!',
        createdAt: '2026-12-29T14:39:29.168Z',
        link: 'https://max.ru/channel_eddsklim/AaLCPfGQTFo'
      },
      {
        id: '117870834640689580',
        text: 'Чисто',
        createdAt: '2026-12-29T17:43:22.403Z',
        link: 'https://max.ru/channel_eddsklim/AaLC5kwjGak'
      }
    ], places);
    assert.equal(parser.threatTypeOf('Чисто', {}), 'all_clear');
    assert.equal(state.feedItems[0].kind, 'all_clear');
    assert.equal(state.feedItems[0].allClear, true);
    assert.equal(state.allClear, true);
    assert.equal(state.active.length, 0);
    assert.equal(state.activeZones.length, 0);
    assert.equal(state.activeRoads.length, 0);
  });

  it('clears only the replied threat zones when replyTo is present, including zhdun', () => {
    const state = parser.parsePosts([
      {
        id: 'reply-zhdun',
        text: 'Возможно села ЖДУНОМ в Чернооково!!!!',
        createdAt: '2026-12-29T14:39:29.168Z'
      },
      {
        id: 'reply-fpv',
        text: 'ФПВ в Сачковичах',
        createdAt: '2026-12-29T14:40:00.000Z'
      },
      {
        id: 'reply-clear',
        text: 'Чисто',
        createdAt: '2026-12-29T17:43:22.403Z',
        replyTo: { id: 'reply-zhdun', text: 'Возможно села ЖДУНОМ в Чернооково!!!!' }
      }
    ], places);
    assert.equal(state.feedItems[0].replyClear, true);
    assert.equal(state.feedItems[0].allClear, false);
    assert.equal(state.feedItems[0].kind, 'all_clear_local');
    assert.equal(state.active.some((z) => z.kind === 'ambush'), false);
    assert.equal(state.active.some((z) => z.placeId === 'sachkovichi'), true);
  });

  it('keeps working with old proxy posts that have no replyTo field', () => {
    const extracted = proxy.extractChannelPayload(fixtureHtml);
    assert.equal(extracted.posts.every((post) => post.replyTo == null), true);
    const state = parser.parseFeed({
      ok: true,
      fetchedAt: '2026-12-28T13:53:18.000Z',
      posts: extracted.posts
    }, places);
    assert.equal(state.allClear, true);
  });
});

describe('history merge, daily summary and replay', () => {
  const originalBucket = process.env.HISTORY_BUCKET;
  const originalObject = process.env.HISTORY_OBJECT;
  const originalFetch = globalThis.fetch;

  after(() => {
    if (originalBucket == null) delete process.env.HISTORY_BUCKET;
    else process.env.HISTORY_BUCKET = originalBucket;
    if (originalObject == null) delete process.env.HISTORY_OBJECT;
    else process.env.HISTORY_OBJECT = originalObject;
    globalThis.fetch = originalFetch;
    proxy.resetCache();
  });

  it('dedupes by id, keeps newer updatedAt edits and trims posts older than 48 hours', () => {
    const now = Date.parse('2026-12-29T18:00:00.000Z');
    const stored = [
      { id: 'keep-old', text: 'ФПВ в Сачковичах', createdAt: '2026-12-28T20:00:00.000Z', updatedAt: '2026-12-28T20:00:00.000Z' },
      { id: 'edit-me', text: 'ФПВ в Чернооково', createdAt: '2026-12-29T10:00:00.000Z', updatedAt: '2026-12-29T10:00:00.000Z' },
      { id: 'too-old', text: 'ФПВ у ГГ', createdAt: '2026-12-27T10:00:00.000Z', updatedAt: '2026-12-27T10:00:00.000Z' }
    ];
    const live = [
      { id: 'edit-me', text: 'ФПВ в Чернооково, уточнение', createdAt: '2026-12-29T10:00:00.000Z', updatedAt: '2026-12-29T10:40:00.000Z' },
      { id: 'new-1', text: 'Отбой!', createdAt: '2026-12-29T11:00:00.000Z', updatedAt: '2026-12-29T11:00:00.000Z' },
      { id: 'keep-old', text: 'ФПВ в Сачковичах', createdAt: '2026-12-28T20:00:00.000Z', updatedAt: '2026-12-28T20:00:00.000Z' }
    ];
    const merged = proxy.mergeHistoryPosts(stored, live, now);
    assert.deepEqual(merged.map((p) => p.id), ['new-1', 'edit-me', 'keep-old']);
    assert.equal(merged.find((p) => p.id === 'edit-me').text, 'ФПВ в Чернооково, уточнение');
    assert.equal(merged.some((p) => p.id === 'too-old'), false);
    assert.equal(proxy.historyChanged(stored, merged), true);
    assert.equal(proxy.historyChanged(merged, merged.slice()), false);
  });

  it('counts today threat messages in Moscow time and ignores all-clear and info', () => {
    const feedItems = [
      { id: 't1', kind: 'fpv', createdAt: '2026-12-29T16:12:00.000Z', text: 'ФПВ в Сачковичах' },
      { id: 't2', kind: 'uav', createdAt: '2026-12-29T15:00:00.000Z', text: 'БПЛА в районе Чуровичей' },
      { id: 't3', kind: 'ambush', createdAt: '2026-12-29T14:00:00.000Z', text: 'сидит ждун' },
      { id: 't4', kind: 'fpv', createdAt: '2026-12-29T13:00:00.000Z', text: 'Сачковичи СТОП КОЛЁСА' },
      { id: 't5', kind: 'fpv', createdAt: '2026-12-29T12:00:00.000Z', text: 'ФПВ возможно в Климово' },
      { id: 'c1', kind: 'all_clear', createdAt: '2026-12-29T17:43:00.000Z', text: 'Чисто', allClear: true },
      { id: 'c2', kind: 'all_clear', createdAt: '2026-12-29T11:00:00.000Z', text: 'На данный момент фиксации ФПВ нет.', allClear: true },
      { id: 'i1', kind: 'info', createdAt: '2026-12-29T10:00:00.000Z', text: 'Сводка' },
      { id: 's1', kind: 'strike', createdAt: '2026-12-29T16:30:00.000Z', text: 'попала в машину' },
      { id: 'y1', kind: 'fpv', createdAt: '2026-12-28T16:12:00.000Z', text: 'ФПВ вчера' }
    ];
    const summary = parser.summarizeToday(feedItems, '2026-12-29T18:00:00.000Z');
    assert.equal(summary.count, 5);
    assert.equal(summary.text, 'Сегодня: 5 тревог · последняя 19:12 · отбой 20:43');

    const empty = parser.summarizeToday([
      { id: 'c3', kind: 'all_clear', createdAt: '2026-12-29T17:43:00.000Z', text: 'Чисто', allClear: true }
    ], '2026-12-29T18:00:00.000Z');
    assert.equal(empty.count, 0);
    assert.equal(empty.text, 'Сегодня тревог не было');
  });

  it('does not keep stale map zones from history older than TTL', () => {
    const now = Date.now();
    const oldFpv = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    const oldZhdun = new Date(now - 6 * 60 * 60 * 1000).toISOString();
    const liveFpv = new Date(now - 10 * 60 * 1000).toISOString();
    const state = parser.parseFeed({
      ok: true,
      fetchedAt: oldFpv,
      posts: [
        { id: 'live-fpv', text: 'ФПВ в Сачковичах', createdAt: liveFpv },
        { id: 'old-fpv', text: 'ФПВ в Чернооково', createdAt: oldFpv },
        { id: 'old-zhdun', text: 'Возможно села ЖДУНОМ в Истопках', createdAt: oldZhdun }
      ]
    }, places);
    assert.equal(state.feedItems.length, 3);
    assert.equal(state.active.some((z) => z.postId === 'old-fpv' || z.id === 'old-fpv'), false);
    assert.equal(state.active.some((z) => z.kind === 'ambush'), false);
    assert.equal(state.active.some((z) => z.placeId === 'sachkovichi'), true);
  });

  it('marks cleared threat cards as снято and TTL-expired cards as истекло', () => {
    const now = Date.parse('2026-12-29T18:36:00.000Z');
    const cleared = parser.parsePosts([
      { id: 'card-fpv', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T18:26:00.000Z' },
      { id: 'card-clear', text: 'Чисто', createdAt: '2026-12-29T18:36:00.000Z' }
    ], places, { now });
    const fpvCard = cleared.feedItems.find((item) => item.id === 'card-fpv');
    assert.equal(cleared.allClear, true);
    assert.equal(fpvCard.cardState, 'cleared');
    assert.equal(fpvCard.ttlChip, 'снято отбоем');
    assert.equal(fpvCard.ttlGone, true);

    const local = parser.parsePosts([
      { id: 'card-fpv-2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T18:26:00.000Z' },
      { id: 'card-other', text: 'ФПВ в Чернооково', createdAt: '2026-12-29T18:27:00.000Z' },
      { id: 'card-local', text: 'Сачковичи чисто', createdAt: '2026-12-29T18:30:00.000Z' }
    ], places, { now });
    assert.equal(local.feedItems.find((item) => item.id === 'card-fpv-2').ttlChip, 'снято');
    assert.equal(local.feedItems.find((item) => item.id === 'card-other').cardState, 'active');

    const expired = parser.parsePosts([
      { id: 'card-old', text: 'ФПВ в Сачковичах', createdAt: '2026-12-29T17:30:00.000Z' }
    ], places, { now });
    const oldCard = expired.feedItems.find((item) => item.id === 'card-old');
    assert.equal(oldCard.cardState, 'expired');
    assert.equal(oldCard.ttlChip, 'истекло');
    assert.equal(expired.active.length, 0);
  });

  it('replays all-clear in chronological order even when history JSON is newest first', () => {
    const now = Date.now();
    const t1 = new Date(now - 30 * 60 * 1000).toISOString();
    const t2 = new Date(now - 20 * 60 * 1000).toISOString();
    const t3 = new Date(now - 10 * 60 * 1000).toISOString();
    const state = parser.parseFeed({
      ok: true,
      fetchedAt: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
      posts: [
        { id: 'h3', text: 'Чисто', createdAt: t3 },
        { id: 'h2', text: 'ФПВ в Чернооково', createdAt: t2 },
        { id: 'h1', text: 'Возможно села ЖДУНОМ в Сачковичи', createdAt: t1 }
      ]
    }, places);
    assert.equal(state.feedItems[0].kind, 'all_clear');
    assert.equal(state.allClear, true);
    assert.equal(state.active.length, 0);
    assert.equal(state.feedItems.length, 3);

    const replay = parser.parseFeed({
      ok: true,
      posts: [
        { id: 'n3', text: 'ФПВ в Климово', createdAt: t3 },
        { id: 'n2', text: 'Отбой!', createdAt: t2 },
        { id: 'n1', text: 'ФПВ в Сачковичах', createdAt: t1 }
      ]
    }, places);
    assert.equal(replay.allClear, false);
    assert.equal(replay.active.some((z) => z.placeId === 'klimovo'), true);
    assert.equal(replay.active.some((z) => z.placeId === 'sachkovichi'), false);
  });

  it('syncs history to Object Storage only when posts change', async () => {
    process.env.HISTORY_BUCKET = 'klimovo-history-test';
    process.env.HISTORY_OBJECT = 'feed.json';
    proxy.resetCache();

    const stored = {
      ok: true,
      source: 'https://max.ru/channel_eddsklim',
      fetchedAt: '2026-12-28T10:00:00.000Z',
      channel: { title: 'Центр ЕДДС', participantsCount: 1 },
      posts: [
        { id: 'stored-1', text: 'ФПВ в Сачковичах', createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), link: 'https://max.ru/channel_eddsklim', isForward: false }
      ]
    };
    let puts = 0;
    const storageFetch = async (url, opts) => {
      assert.match(String(url), /storage\.yandexcloud\.net\/klimovo-history-test\/feed\.json/);
      if (!opts || opts.method === 'GET') {
        return { ok: true, status: 200, json: async () => stored };
      }
      puts += 1;
      assert.equal(opts.method, 'PUT');
      assert.equal(opts.headers['Cache-Control'], 'public, max-age=15');
      const body = JSON.parse(opts.body);
      assert.equal(body.posts.some((p) => p.id === 'stored-1'), true);
      stored.posts = body.posts;
      stored.fetchedAt = body.fetchedAt;
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const freshDay = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const freshHtml = fixtureHtml.replace(/2026-12-2[78]/g, freshDay);
    const maxFetch = async () => ({ ok: true, status: 200, text: async () => freshHtml });
    const context = { token: { access_token: 'test-iam-token' } };

    const first = await proxy.syncHistory(context, { fetchImpl: maxFetch, storageFetchImpl: storageFetch });
    assert.equal(first.wrote, true);
    assert.equal(puts, 1);
    assert.ok(first.payload.posts.length > 1);

    proxy.resetCache();
    const second = await proxy.syncHistory(context, { fetchImpl: maxFetch, storageFetchImpl: storageFetch });
    assert.equal(second.wrote, false);
    assert.equal(puts, 1);

    assert.equal(proxy.isTimerEvent({ messages: [{ event_metadata: { event_type: 'yandex.cloud.events.serverless.triggers.TimerMessage' } }] }), true);
    assert.equal(proxy.isTimerEvent({ httpMethod: 'GET', headers: {} }), false);
  });
});

describe('all Klimovo district settlements', () => {
  it('draws a red FPV circle at Крапивна for «Фпв на Крапивне»', () => {
    const krapivna = places.places.find((p) => p.id === 'krapivna');
    assert.ok(krapivna);
    assert.equal(krapivna.lat, 52.2562791);
    assert.equal(krapivna.lon, 32.1433569);
    assert.equal(krapivna.radiusM, 1000);

    const matched = parser.matchPlaces('Фпв на Крапивне', places);
    assert.ok(matched.some((p) => p.id === 'krapivna'));

    const state = parseOne('Фпв на Крапивне');
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.feedItems[0].feedOnly, false);
    assert.equal(state.active.length, 1);
    assert.equal(state.active[0].kind, 'fpv');
    assert.equal(state.active[0].placeId, 'krapivna');
    assert.equal(state.active[0].place, 'Крапивна');
    assert.equal(state.active[0].level, 'high');
    assert.equal(state.active[0].highlight, 'threat_circle');
    assert.equal(state.active[0].lat, 52.2562791);
    assert.equal(state.active[0].lon, 32.1433569);
    assert.equal(state.active[0].radius, 1000);
  });

  it('matches other newly added villages in different grammatical cases', () => {
    const cases = [
      ['ФПВ в Чёлхове', 'chelkhov'],
      ['Дартс над Челховом', 'chelkhov'],
      ['ФПВ в Гетманской Буде', 'getmanskaya-buda'],
      ['БПЛА у Старых Юрковичей', 'starye-yurkovichi'],
      ['ФПВ в Ивановке', 'ivanovka'],
      ['ФПВ над Хохловкой', 'khokhlovka'],
      ['ждун в Чернозёмном Городке', 'chernozemnyy-gorodok']
    ];
    cases.forEach(([text, id]) => {
      assert.ok(parser.matchPlaces(text, places).some((p) => p.id === id), text);
      const state = parseOne(text);
      assert.equal(state.active.some((z) => z.placeId === id) || state.feedItems[0].placeId === id, true, text);
    });

    const chelkhov = parseOne('ФПВ в Чёлхове');
    assert.equal(chelkhov.active[0].placeId, 'chelkhov');
    assert.equal(chelkhov.active[0].level, 'high');
    assert.equal(chelkhov.active[0].highlight, 'threat_circle');

    const buda = parseOne('ФПВ в Гетманской Буде');
    assert.equal(buda.active[0].placeId, 'getmanskaya-buda');
    assert.equal(buda.active[0].level, 'high');
  });

  it('keeps short and common-word settlement names from matching ordinary words', () => {
    assert.equal(parser.matchPlaces('ФПВ на Октябрьской', places).some((p) => p.id === 'oktyabr'), false);
    assert.equal(parseOne('ФПВ на Октябрьской').feedItems[0].placeId, 'oktyabrskaya-klimovo');
    assert.equal(parser.matchPlaces('переходный режим', places).some((p) => p.id === 'perekhod'), false);
    assert.equal(parser.matchPlaces('работа идет свободно', places).some((p) => p.id === 'svoboda'), false);
    assert.equal(parser.matchPlaces('красный сигнал', places).some((p) => p.id === 'krasnoe'), false);
    assert.ok(parser.matchPlaces('ФПВ в Октябре', places).some((p) => p.id === 'oktyabr'));
    assert.ok(parser.matchPlaces('ФПВ у Перехода', places).some((p) => p.id === 'perekhod'));
    assert.equal(parser.matchPlaces('Погарский – 145.100', places).some((p) => p.id === 'pogary'), false);
    assert.ok(parser.matchPlaces('ФПВ в Погарах', places).some((p) => p.id === 'pogary'));
    assert.equal(parser.matchPlaces('в мае будет учеба', places).some((p) => p.id === 'may'), false);
    assert.equal(parser.matchPlaces('1 мая', places).some((p) => p.id === 'may'), false);
  });

  it('does not treat Ново-Кирилловка as Кирилловка and keeps both Юрковичи distinct', () => {
    const novo = parser.matchPlaces('ФПВ в Ново-Кирилловке', places).map((p) => p.id);
    assert.ok(novo.includes('novo-kirillovka'));
    assert.equal(novo.includes('kirillovka'), false);

    const oldVillage = parser.matchPlaces('ФПВ в Кирилловке', places).map((p) => p.id);
    assert.ok(oldVillage.includes('kirillovka'));
    assert.equal(oldVillage.includes('novo-kirillovka'), false);

    const starye = parser.matchPlaces('ФПВ в Старых Юрковичах', places).map((p) => p.id);
    assert.ok(starye.includes('starye-yurkovichi'));
    assert.equal(starye.includes('novye-yurkovichi'), false);
  });
});

describe('audit fixes: unknown place, local чисто, incoming FPV, missile', () => {
  it('treats an unknown-place FPV as a district threat without a map circle or all-clear', () => {
    assert.equal(parser.matchPlaces('Фпв на Запупыркино', places).length, 0);
    const state = parseOne('Фпв на Запупыркино', { createdAt: '2026-12-30T08:00:00.000Z' });
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.feedItems[0].districtThreat, true);
    assert.equal(state.feedItems[0].unnamed, true);
    assert.equal(state.feedItems[0].place, 'Климовский район');
    assert.equal(state.feedItems[0].lat, null);
    assert.equal(state.feedItems[0].lon, null);
    assert.equal(state.allClear, false);
    assert.equal(state.statusLevel, 'high');
    assert.equal(state.active.length, 1);
    assert.equal(state.active[0].unnamed, true);
    assert.equal(state.activeZones.length, 0);
    assert.equal(state.activeRoads.length, 0);
    assert.equal(state.districtThreats.length, 1);

    const stillFresh = parser.parsePosts([
      { id: 'u1', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T08:00:00.000Z' }
    ], places, { now: '2026-12-30T08:59:00.000Z' });
    assert.equal(stillFresh.allClear, false);
    assert.equal(stillFresh.districtThreats.length, 1);

    const expired = parser.parsePosts([
      { id: 'u1', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T08:00:00.000Z' }
    ], places, { now: '2026-12-30T09:00:00.000Z' });
    assert.equal(expired.allClear, true);
    assert.equal(expired.districtThreats.length, 0);

    const cleared = parser.parsePosts([
      { id: 'u1', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T08:00:00.000Z' },
      { id: 'u2', text: 'Отбой!', createdAt: '2026-12-30T08:10:00.000Z' }
    ], places, { now: '2026-12-30T08:11:00.000Z' });
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
  });

  it('does not let unknown-place чисто clear the whole district', () => {
    assert.equal(parser.threatTypeOf('Крапивна чисто', {}, places), 'all_clear_local');
    assert.equal(parser.threatTypeOf('Запупыркино чисто', {}, places), 'all_clear_local');
    assert.equal(parser.threatTypeOf('Запупыркино спокойно', {}, places), 'all_clear_local');
    assert.equal(parser.threatTypeOf('чисто', {}, places), 'all_clear');

    const named = parser.parsePosts([
      { id: 'k1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T08:00:00.000Z' },
      { id: 'k2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T08:01:00.000Z' },
      { id: 'k3', text: 'Крапивна чисто', createdAt: '2026-12-30T08:02:00.000Z' }
    ], places, { now: '2026-12-30T08:03:00.000Z' });
    assert.equal(named.feedItems[0].kind, 'all_clear_local');
    assert.equal(named.active.some((z) => z.placeId === 'krapivna'), false);
    assert.equal(named.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(named.allClear, false);

    const unknownClear = parser.parsePosts([
      { id: 'z1', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T08:00:00.000Z' },
      { id: 'z2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T08:01:00.000Z' },
      { id: 'z3', text: 'Запупыркино чисто', createdAt: '2026-12-30T08:02:00.000Z' }
    ], places, { now: '2026-12-30T08:03:00.000Z' });
    assert.equal(unknownClear.feedItems[0].kind, 'all_clear_local');
    assert.equal(unknownClear.districtThreats.length, 0);
    assert.equal(unknownClear.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(unknownClear.allClear, false);

    const bare = parser.parsePosts([
      { id: 'z4', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T08:00:00.000Z' },
      { id: 'z5', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T08:01:00.000Z' },
      { id: 'z6', text: 'чисто', createdAt: '2026-12-30T08:02:00.000Z' }
    ], places, { now: '2026-12-30T08:03:00.000Z' });
    assert.equal(bare.allClear, true);
    assert.equal(bare.active.length, 0);
  });

  it('treats incoming movement without the FPV word as a red FPV threat', () => {
    [
      'на климово идет',
      'На Климово идёт',
      'идёт на Климово',
      'летит на Сачковичи',
      'в сторону Чернооково'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}, places), 'fpv', text);
    });

    const klimovo = parseOne('на климово идет');
    assert.equal(klimovo.feedItems[0].kind, 'fpv');
    assert.equal(klimovo.active.length, 1);
    assert.equal(klimovo.active[0].placeId, 'klimovo');
    assert.equal(klimovo.active[0].level, 'high');
    assert.equal(klimovo.active[0].highlight, 'threat_circle');
    assert.equal(klimovo.allClear, false);

    const yo = parseOne('На Климово идёт');
    assert.equal(yo.active[0].placeId, 'klimovo');
    assert.equal(yo.active[0].level, 'high');

    const flies = parseOne('летит на Сачковичи');
    assert.equal(flies.active[0].placeId, 'sachkovichi');
    assert.equal(flies.active[0].level, 'high');

    const toward = parseOne('в сторону Чернооково');
    assert.equal(toward.active.some((z) => z.placeId === 'chernookovo'), true);
    assert.equal(toward.active[0].level, 'high');
  });

  it('keeps a regional missile alert separate from FPV zones and header all-clear', () => {
    const started = '2026-12-30T08:33:35.289Z';
    const alertText = 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026! Запущена система оповещения.';
    const clearText = 'ОТБОЙ ракетной опасности! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026';

    const alone = parser.parsePosts([
      { id: 'm1', text: alertText, createdAt: started }
    ], places, { now: '2026-12-30T08:40:00.000Z' });
    assert.equal(alone.feedItems[0].kind, 'info');
    assert.equal(alone.active.length, 0);
    assert.equal(alone.activeZones.length, 0);
    assert.equal(alone.allClear, true);
    assert.equal(alone.statusLevel, 'low');
    assert.ok(alone.missileAlert);
    assert.equal(alone.missileAlert.active, true);
    assert.equal(alone.missileAlert.createdAt, started);

    const withFpv = parser.parsePosts([
      { id: 'm2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T08:20:00.000Z' },
      { id: 'm3', text: alertText, createdAt: started }
    ], places, { now: '2026-12-30T08:40:00.000Z' });
    assert.equal(withFpv.allClear, false);
    assert.equal(withFpv.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.ok(withFpv.missileAlert);

    const afterOtboy = parser.parsePosts([
      { id: 'm3', text: alertText, createdAt: started },
      { id: 'm4', text: clearText, createdAt: '2026-12-30T08:50:00.000Z' }
    ], places, { now: '2026-12-30T08:51:00.000Z' });
    assert.equal(afterOtboy.missileAlert, null);
    assert.equal(afterOtboy.allClear, true);

    const expired = parser.parsePosts([
      { id: 'm5', text: alertText, createdAt: started }
    ], places, { now: '2026-12-30T10:33:35.289Z' });
    assert.equal(expired.missileAlert, null);
    assert.equal(parser.MISSILE_TTL_MS, 2 * 60 * 60 * 1000);
  });
});

const LIVE_30_DEC_SEQUENCE = [
  { id: '117874275667825250', createdAt: '2026-12-30T08:18:28.310Z', text: 'Фпв на Крапивне' },
  { id: '117874300670400050', createdAt: '2026-12-30T08:24:49.819Z', text: 'На климово идет' },
  { id: '117874300867870380', createdAt: '2026-12-30T08:24:52.832Z', text: 'Со стор Крапивна идет ФПВ' },
  { id: '117874307177982820', createdAt: '2026-12-30T08:26:29.117Z', text: 'На Крапивне так же фиксируется фпв на волокне' },
  { id: '117874325452295570', createdAt: '2026-12-30T08:31:07.961Z', text: 'По ФПВ в Крапивна сигнал пропал' },
  { id: '117874335107587550', createdAt: '2026-12-30T08:33:35.289Z', text: 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026! Запущена система оповещения. По возможности оставайтесь дома! Укройтесь в помещении без окон с капитальными стенами! Не подходите к окнам' },
  { id: '117874347239040690', createdAt: '2026-12-30T08:36:40.400Z', text: 'Отработала' },
  { id: '117874463282780770', createdAt: '2026-12-30T09:06:11.087Z', text: 'Фпв  со стороны Крапивна' },
  { id: '117874482174892600', createdAt: '2026-12-30T09:10:59.358Z', text: 'Климово стоп колеса' },
  { id: '117874519000696860', createdAt: '2026-12-30T09:20:21.275Z', text: 'ФПВ Крапивна Соловьевка подавлена' },
  { id: '117874522089793710', createdAt: '2026-12-30T09:21:08.411Z', text: 'Пока фиксации нет' }
];

function parseUntil(posts, iso) {
  const cut = Date.parse(iso);
  return parser.parsePosts(
    posts.filter((post) => Date.parse(post.createdAt) <= cut),
    places,
    { now: iso }
  );
}

describe('30 Dec live all-clear: подавлена, отработала, пока фиксации нет', () => {
  it('replays the live 30 Dec sequence and clears the map after «Пока фиксации нет»', () => {
    const afterSuppressed = parseUntil(LIVE_30_DEC_SEQUENCE, '2026-12-30T09:20:21.275Z');
    assert.equal(parser.threatTypeOf('ФПВ Крапивна Соловьевка подавлена', {}, places), 'all_clear_local');
    assert.equal(afterSuppressed.feedItems[0].kind, 'all_clear_local');
    assert.equal(afterSuppressed.active.some((z) => z.placeId === 'krapivna' && z.level === 'high'), false);
    assert.equal(afterSuppressed.active.some((z) => z.placeId === 'solovyovka' && z.level === 'high'), false);
    assert.equal(afterSuppressed.activeZones.some((z) => z.placeId === 'krapivna'), false);
    assert.equal(afterSuppressed.activeZones.some((z) => z.placeId === 'solovyovka'), false);

    const afterNoFix = parseUntil(LIVE_30_DEC_SEQUENCE, '2026-12-30T09:21:08.411Z');
    assert.equal(parser.threatTypeOf('Пока фиксации нет', {}, places), 'all_clear');
    assert.equal(afterNoFix.feedItems[0].kind, 'all_clear');
    assert.equal(afterNoFix.feedItems[0].allClear, true);
    assert.equal(afterNoFix.active.length, 0);
    assert.equal(afterNoFix.activeZones.length, 0);
    assert.equal(afterNoFix.activeRoads.length, 0);
    assert.equal(afterNoFix.districtThreats.length, 0);
    assert.equal(afterNoFix.allClear, true);
    assert.equal(afterNoFix.statusLevel, 'low');
    assert.equal(afterNoFix.lastClearAt, '2026-12-30T09:21:08.411Z');
  });

  it('treats FPV plus отбой, подавлена or отработала as an FPV clear, never as a new threat', () => {
    [
      'ФПВ отбой',
      'фпв отбой',
      'FPV отбой',
      'fpv ОТБОЙ'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}, places), 'all_clear', text);
    });

    [
      'ФПВ Крапивна Соловьевка подавлена',
      'фпв крапивна соловьёвка подавлена',
      'FPV Крапивна подавлена',
      'ФПВ подавлена',
      'ФПВ подавлен',
      'ФПВ подавлены',
      'ФПВ подавлено',
      'ФПВ отработала',
      'фпв отработал',
      'FPV отработали',
      'Дартс подавлена',
      'ФПВ Крапивна отработала'
    ].forEach((text) => {
      const kind = parser.threatTypeOf(text, {}, places);
      assert.notEqual(kind, 'fpv', text);
      assert.equal(kind === 'all_clear' || kind === 'all_clear_local', true, text + ' -> ' + kind);
    });

    const named = parser.parsePosts([
      { id: 'a1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'a2', text: 'ФПВ в Соловьевке', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'a3', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T09:02:00.000Z' },
      { id: 'a4', text: 'Климово стоп колеса', createdAt: '2026-12-30T09:03:00.000Z' },
      { id: 'a5', text: 'ФПВ Крапивна Соловьевка подавлена', createdAt: '2026-12-30T09:04:00.000Z' }
    ], places, { now: '2026-12-30T09:05:00.000Z' });
    assert.equal(named.active.some((z) => z.placeId === 'krapivna'), false);
    assert.equal(named.active.some((z) => z.placeId === 'solovyovka'), false);
    assert.equal(named.active.some((z) => z.placeId === 'sachkovichi' && z.level === 'high'), true);
    assert.equal(named.active.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true);

    const unnamed = parser.parsePosts([
      { id: 'b1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'b2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'b3', text: 'Климово стоп колеса', createdAt: '2026-12-30T09:02:00.000Z' },
      { id: 'b4', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-30T09:03:00.000Z' },
      { id: 'b5', text: 'ФПВ подавлена', createdAt: '2026-12-30T09:04:00.000Z' }
    ], places, { now: '2026-12-30T09:05:00.000Z' });
    assert.equal(unnamed.active.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false);
    assert.equal(unnamed.active.some((z) => z.kind === 'ambush'), true);

    const worked = parser.parsePosts([
      { id: 'c1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'c2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'c3', text: 'ФПВ отработала', createdAt: '2026-12-30T09:02:00.000Z' }
    ], places, { now: '2026-12-30T09:03:00.000Z' });
    assert.equal(worked.active.some((z) => z.kind === 'fpv' && z.level === 'high'), false);
    assert.equal(worked.feedItems[0].kind, 'all_clear_local');
  });

  it('treats no-fixation phrases without a place as a full all-clear of every zone type', () => {
    [
      'Пока фиксации нет',
      'пока фиксаций нет',
      'фиксации нет',
      'фиксаций нет',
      'на данный момент фиксации нет',
      'На данный момент фиксаций нет.',
      'без фиксаций',
      'Без фиксаций!',
      'Пока фиксации ФПВ нет',
      'пока фиксаций fpv нет',
      'ПОКА ФИКСАЦИИ НЕТ'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}, places), 'all_clear', text);
    });

    const cleared = parser.parsePosts([
      { id: 'd1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'd2', text: 'Климово стоп колеса', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'd3', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-30T09:02:00.000Z' },
      { id: 'd4', text: 'Климово- Сачковичи СТОП КОЛЕСА', createdAt: '2026-12-30T09:03:00.000Z' },
      { id: 'd5', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T09:04:00.000Z' },
      { id: 'd6', text: 'Пока фиксации нет', createdAt: '2026-12-30T09:05:00.000Z' }
    ], places, { now: '2026-12-30T09:06:00.000Z' });
    assert.equal(cleared.feedItems[0].kind, 'all_clear');
    assert.equal(cleared.feedItems[0].allClear, true);
    assert.equal(cleared.active.length, 0);
    assert.equal(cleared.activeZones.length, 0);
    assert.equal(cleared.activeRoads.length, 0);
    assert.equal(cleared.districtThreats.length, 0);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.statusLevel, 'low');

    const namedLocal = parser.parsePosts([
      { id: 'e1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'e2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'e3', text: 'Пока фиксации нет в Крапивне', createdAt: '2026-12-30T09:02:00.000Z' }
    ], places, { now: '2026-12-30T09:03:00.000Z' });
    assert.equal(namedLocal.feedItems[0].kind, 'all_clear_local');
    assert.equal(namedLocal.active.some((z) => z.placeId === 'krapivna'), false);
    assert.equal(namedLocal.active.some((z) => z.placeId === 'sachkovichi'), true);
  });

  it('still parses «сигнал пропал» as an FPV report and does not treat it as a clear', () => {
    assert.equal(parser.threatTypeOf('По ФПВ в Крапивна сигнал пропал', {}, places), 'fpv');
    const state = parseOne('По ФПВ в Крапивна сигнал пропал', { createdAt: '2026-12-30T08:31:07.961Z' });
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.active[0].placeId, 'krapivna');
    assert.equal(state.active[0].level, 'high');
    assert.equal(state.allClear, false);
  });

  it('keeps the FPV zone for the normal 60-minute TTL after «сигнал пропал»', () => {
    const posts = [
      { id: 'sig1', text: 'Фпв на Крапивне', createdAt: '2026-12-30T08:18:28.310Z' },
      { id: 'sig2', text: 'Климово стоп колеса', createdAt: '2026-12-30T08:20:00.000Z' },
      { id: 'sig3', text: 'По ФПВ в Крапивна сигнал пропал', createdAt: '2026-12-30T08:31:07.961Z' }
    ];
    const justAfter = parser.parsePosts(posts, places, { now: '2026-12-30T08:31:08.961Z' });
    assert.equal(justAfter.feedItems[0].kind, 'fpv');
    assert.equal(justAfter.allClear, false);
    assert.equal(justAfter.active.some((z) => z.placeId === 'krapivna' && z.level === 'high'), true);
    assert.equal(justAfter.active.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true);

    const beforeTtl = parser.parsePosts(posts, places, { now: '2026-12-30T09:31:00.000Z' });
    assert.equal(beforeTtl.active.some((z) => z.placeId === 'krapivna' && z.level === 'high'), true);

    const afterTtl = parser.parsePosts(posts, places, { now: '2026-12-30T09:31:08.000Z' });
    assert.equal(afterTtl.active.some((z) => z.placeId === 'krapivna'), false);
  });
});

describe('directed FPV: origin red, destination yellow', () => {
  function zoneLevel(state, placeId) {
    const zone = state.active.find((z) => z.placeId === placeId);
    return zone ? zone.level : null;
  }

  it('paints origin red and destination yellow for same-message direction phrases', () => {
    [
      'со стор Крапивны в Климово ФПВ',
      'ФПВ от Крапивны на Климово',
      'ФПВ от Крапивны в Климово',
      'со стороны Крапивна в сторону Климово',
      'Крапивна → Климово идет',
      'Крапивна -> Климово идет',
      'ФПВ от Брахлова в сторону Чернооково'
    ].forEach((text) => {
      const state = parseOne(text);
      assert.equal(state.feedItems[0].kind, 'fpv', text);
      assert.equal(state.activeZones.length, 2, text);
      assert.equal(state.activeZones.every((z) => z.kind === 'fpv' && z.highlight === 'threat_circle' && !z.roadPath), true, text);
      assert.equal(state.activeRoads.length, 1, text);
      assert.equal(state.activeRoads[0].level, 'high', text);
      assert.ok(state.activeRoads[0].roadPath.length >= 2, text);
    });

    const klimovoPair = parseOne('со стор Крапивны в Климово ФПВ');
    assert.equal(zoneLevel(klimovoPair, 'krapivna'), 'high');
    assert.equal(zoneLevel(klimovoPair, 'klimovo'), 'medium');

    const brakhlov = parseOne('ФПВ от Брахлова в сторону Чернооково');
    assert.equal(zoneLevel(brakhlov, 'brakhlov'), 'high');
    assert.equal(zoneLevel(brakhlov, 'chernookovo'), 'medium');
  });

  it('keeps destination-only movement red and origin-only «со стороны» red', () => {
    const destOnly = parseOne('На климово идет');
    assert.equal(destOnly.active.length, 1);
    assert.equal(destOnly.active[0].placeId, 'klimovo');
    assert.equal(destOnly.active[0].level, 'high');

    const toward = parseOne('в сторону Чернооково');
    assert.equal(toward.active[0].placeId, 'chernookovo');
    assert.equal(toward.active[0].level, 'high');

    const originOnly = parseOne('Фпв  со стороны Крапивна');
    assert.equal(originOnly.active.length, 1);
    assert.equal(originOnly.active[0].placeId, 'krapivna');
    assert.equal(originOnly.active[0].level, 'high');
  });

  it('pairs a following origin-only message with the previous destination-only «на Климово»', () => {
    const state = parser.parsePosts([
      { id: 'dir1', text: 'На климово идет', createdAt: '2026-12-30T08:24:49.819Z' },
      { id: 'dir2', text: 'Со стор Крапивна идет ФПВ', createdAt: '2026-12-30T08:24:52.832Z' }
    ], places, { now: '2026-12-30T08:25:00.000Z' });
    assert.equal(zoneLevel(state, 'krapivna'), 'high');
    assert.equal(zoneLevel(state, 'klimovo'), 'medium');
    assert.equal(state.active.some((z) => z.placeId === 'klimovo' && z.level === 'high'), false);
  });

  it('gives directed FPV zones the normal 60-minute TTL and lets all-clear remove them', () => {
    const posts = [
      { id: 'ttl-dir', text: 'ФПВ от Брахлова в сторону Чернооково', createdAt: '2026-12-30T10:00:00.000Z' }
    ];
    const alive = parser.parsePosts(posts, places, { now: '2026-12-30T10:59:00.000Z' });
    assert.equal(alive.activeZones.length, 2);
    assert.equal(alive.activeRoads.length, 1);
    assert.equal(alive.active.every((z) => z.ttlMs === parser.LIVE_FPV_TTL_MS), true);

    const expired = parser.parsePosts(posts, places, { now: '2026-12-30T11:00:00.000Z' });
    assert.equal(expired.active.length, 0);

    const cleared = parser.parsePosts(posts.concat([
      { id: 'ttl-clear', text: 'Пока фиксации нет', createdAt: '2026-12-30T10:05:00.000Z' }
    ]), places, { now: '2026-12-30T10:06:00.000Z' });
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
  });
});

describe('РО is missile danger only', () => {
  const missileText = 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026! Запущена система оповещения.';

  function zoneLevel(state, placeId) {
    const zone = state.active.find((z) => z.placeId === placeId);
    return zone ? zone.level : null;
  }

  it('treats РО as a whole-word missile abbreviation, not as a place', () => {
    assert.equal(places.abbreviations['РО'].name, 'ракетная опасность');
    assert.equal(places.abbreviations['РО'].alert, true);
    assert.equal(places.abbreviations['РО'].id, undefined);
    assert.equal(parser.matchPlaces('РО', places).length, 0);
    assert.equal(parser.matchPlaces('отбой РО', places).length, 0);
    assert.equal(parser.matchPlaces('внимание РО', places).length, 0);

    ['РО', 'ро', 'Ро', 'PO', 'po', 'внимание РО', 'объявлена РО', 'Внимание! Ро'].forEach((text) => {
      const state = parser.parsePosts([
        { id: 'ro-alert', text, createdAt: '2026-12-30T08:33:35.289Z' }
      ], places, { now: '2026-12-30T08:40:00.000Z' });
      assert.equal(parser.threatTypeOf(text, {}, places), 'info', text);
      assert.ok(state.missileAlert, text);
      assert.equal(state.missileAlert.active, true, text);
      assert.equal(state.active.length, 0, text);
    });

    ['Ропск', 'ФПВ в Ропске', 'рота', 'Новы Ропск', 'Ст Ропск', 'по дороге'].forEach((text) => {
      const state = parser.parsePosts([
        { id: 'not-ro', text, createdAt: '2026-12-30T08:33:35.289Z' }
      ], places, { now: '2026-12-30T08:40:00.000Z' });
      assert.equal(state.missileAlert, null, text);
    });
  });

  it('lets отбой РО clear only the missile banner', () => {
    [
      'отбой РО',
      'РО отбой',
      'Отбой Ро',
      'отбой PO',
      'отбой ракетной опасности',
      'ОТБОЙ ракетной опасности!'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}, places), 'info', text);
    });

    const kept = parser.parsePosts([
      { id: 'z-fpv', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T09:00:00.000Z' },
      { id: 'z-yellow', text: 'Климово стоп колеса', createdAt: '2026-12-30T09:01:00.000Z' },
      { id: 'z-zhdun', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-30T09:02:00.000Z' },
      { id: 'z-road', text: 'Климово- Сачковичи СТОП КОЛЕСА', createdAt: '2026-12-30T09:03:00.000Z' },
      { id: 'z-unknown', text: 'Фпв на Запупыркино', createdAt: '2026-12-30T09:04:00.000Z' },
      { id: 'z-missile', text: missileText, createdAt: '2026-12-30T09:05:00.000Z' },
      { id: 'z-ro-clear', text: 'отбой РО', createdAt: '2026-12-30T09:06:00.000Z' }
    ], places, { now: '2026-12-30T09:07:00.000Z' });

    assert.equal(kept.missileAlert, null);
    assert.equal(kept.allClear, false);
    assert.equal(kept.statusLevel, 'high');
    assert.equal(kept.active.some((z) => z.placeId === 'sachkovichi' && z.level === 'high'), true);
    assert.equal(kept.active.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true);
    assert.equal(kept.active.some((z) => z.kind === 'ambush'), true);
    assert.equal(kept.activeRoads.length > 0, true);
    assert.equal(kept.districtThreats.length, 1);
    assert.equal(kept.feedItems[0].kind, 'info');
    assert.equal(kept.feedItems[0].allClear, false);
    assert.equal(kept.lastClearAt, null);
  });

  it('replays the live 30 Dec 09:26–09:52 sequence and keeps FPV after отбой РО', () => {
    const live = [
      { id: '117874335107587550', createdAt: '2026-12-30T08:33:35.289Z', text: missileText },
      { id: '117874542458184160', createdAt: '2026-12-30T09:26:19.208Z', text: 'Стоп Колеса Климово !' },
      { id: '117874601125036380', createdAt: '2026-12-30T09:41:14.393Z', text: 'Любечане Новы Ропск ФПВ' },
      { id: '117874620184491420', createdAt: '2026-12-30T09:46:05.217Z', text: 'ФПВ с Нового Ропска на Ст Ропск' },
      { id: '117874642171275970', createdAt: '2026-12-30T09:51:40.709Z', text: 'Высокая активность ФПВ' },
      { id: '117874646861570240', createdAt: '2026-12-30T09:52:52.277Z', text: 'отбой РО' }
    ];

    const afterFpv = parseUntil(live, '2026-12-30T09:51:40.709Z');
    assert.ok(afterFpv.missileAlert);
    assert.equal(zoneLevel(afterFpv, 'lyubechane'), 'high');
    assert.equal(zoneLevel(afterFpv, 'novy-ropsk'), 'high');
    assert.equal(zoneLevel(afterFpv, 'stary-ropsk'), 'medium');
    assert.equal(afterFpv.districtThreats.length, 1);
    assert.equal(afterFpv.feedItems[0].districtThreat, true);
    assert.equal(afterFpv.feedItems[0].place, 'Климовский район');

    const afterRo = parseUntil(live, '2026-12-30T09:52:52.277Z');
    assert.equal(parser.threatTypeOf('отбой РО', {}, places), 'info');
    assert.equal(afterRo.missileAlert, null);
    assert.equal(afterRo.allClear, false);
    assert.equal(afterRo.statusLevel, 'high');
    assert.equal(zoneLevel(afterRo, 'lyubechane'), 'high');
    assert.equal(zoneLevel(afterRo, 'novy-ropsk'), 'high');
    assert.equal(zoneLevel(afterRo, 'stary-ropsk'), 'medium');
    assert.equal(afterRo.active.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true);
    assert.equal(afterRo.districtThreats.length, 1);
    assert.equal(afterRo.districtThreats[0].text, 'Высокая активность ФПВ');
    assert.equal(afterRo.feedItems[0].kind, 'info');
    assert.equal(afterRo.feedItems[0].allClear, false);

    const stillFresh = parser.parsePosts(live, places, { now: '2026-12-30T10:06:19.208Z' });
    assert.equal(zoneLevel(stillFresh, 'lyubechane'), 'high');
    assert.equal(zoneLevel(stillFresh, 'novy-ropsk'), 'high');
    assert.equal(zoneLevel(stillFresh, 'stary-ropsk'), 'medium');
    assert.equal(stillFresh.missileAlert, null);
  });
});

describe('Ropsk abbreviations: Н Ропск, Ст Ропск, С Ропск', () => {
  function idsOf(text) {
    return parser.matchPlaces(text, places).map((p) => p.id);
  }

  function zoneLevel(state, placeId) {
    const zone = state.active.find((z) => z.placeId === placeId);
    return zone ? zone.level : null;
  }

  it('maps Н Ропск forms and the live typo Новы Ропск to Новый Ропск only', () => {
    [
      'Н Ропск',
      'Н. Ропск',
      'Н.Ропск',
      'н ропск',
      'Н Ропска',
      'Н Ропске',
      'Н Ропском',
      'Н. Ропска',
      'Н.Ропске',
      'Н. Ропском',
      'Новы Ропск',
      'Новы Ропска',
      'Новы Ропске',
      'Новы Ропском',
      'ФПВ в Н Ропске',
      'ФПВ над Н.Ропском'
    ].forEach((text) => {
      const ids = idsOf(text);
      assert.equal(ids.includes('novy-ropsk'), true, text);
      assert.equal(ids.includes('ropsk'), false, text);
      assert.equal(ids.includes('stary-ropsk'), false, text);
    });
  });

  it('maps Ст Ропск and С Ропск forms to Старый Ропск only', () => {
    [
      'Ст Ропск',
      'Ст. Ропск',
      'Ст.Ропск',
      'ст ропск',
      'Ст Ропска',
      'Ст Ропске',
      'Ст Ропском',
      'Ст. Ропска',
      'Ст.Ропске',
      'С Ропск',
      'с ропск',
      'С Ропске',
      'С Ропском',
      'ФПВ в Ст Ропске',
      'ФПВ над С Ропском'
    ].forEach((text) => {
      const ids = idsOf(text);
      assert.equal(ids.includes('stary-ropsk'), true, text);
      assert.equal(ids.includes('ropsk'), false, text);
      assert.equal(ids.includes('novy-ropsk'), false, text);
    });
  });

  it('keeps plain Ропск on the current mapping and does not treat «с Ропска» as Старый Ропск', () => {
    ['Ропск', 'ФПВ в Ропске', 'ФПВ от Ропска', 'ФПВ с Ропска', 'Ропском'].forEach((text) => {
      const ids = idsOf(text);
      assert.equal(ids.includes('ropsk'), true, text);
      assert.equal(ids.includes('novy-ropsk'), false, text);
      assert.equal(ids.includes('stary-ropsk'), false, text);
    });
  });

  it('paints «ФПВ с Н Ропска на Ст Ропск» as Новый Ропск red and Старый Ропск yellow', () => {
    const state = parseOne('ФПВ с Н Ропска на Ст Ропск');
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.activeZones.length, 2);
    assert.equal(state.activeRoads.length, 1);
    assert.equal(zoneLevel(state, 'novy-ropsk'), 'high');
    assert.equal(zoneLevel(state, 'stary-ropsk'), 'medium');
    assert.equal(state.active.some((z) => z.placeId === 'ropsk'), false);
    assert.equal(idsOf('ФПВ с Н Ропска на Ст Ропск').includes('ropsk'), false);
  });
});

describe('dash clears the latest FPV episode', () => {
  const LIVE_DASH_SEQUENCE = [
    { id: 'd-clear', createdAt: '2026-12-30T09:57:03.105Z', updatedAt: '2026-12-30T09:57:03.105Z', text: 'Подавлен, чисто' },
    { id: 'd-dir', createdAt: '2026-12-30T10:00:01.689Z', updatedAt: '2026-12-30T10:00:01.689Z', text: 'ФПВ в напр Н Ропска со стор Любечан' },
    { id: 'd-sol', createdAt: '2026-12-30T10:04:30.858Z', updatedAt: '2026-12-30T10:04:30.858Z', text: 'Соловьевка стоп колеса' },
    { id: 'd-road', createdAt: '2026-12-30T10:09:52.243Z', updatedAt: '2026-12-30T10:09:52.243Z', text: 'Климово Новый Ропск стоп колеса' },
    { id: 'd-dash', createdAt: '2026-12-30T10:17:01.694Z', updatedAt: '2026-12-30T10:17:01.694Z', text: '-' }
  ];

  function chipOf(state, id) {
    const item = state.feedItems.find((entry) => entry.id === id);
    return item ? item.ttlChip : null;
  }

  it('treats a lone dash of any common form as an all-clear', () => {
    ['-', '—', '–', '--', ' - ', '— ', '−', '– –'].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, {}, places), 'all_clear', text);
    });
    assert.equal(parser.threatTypeOf('Климово-Сачковичи', {}, places) === 'all_clear', false);
  });

  it('replays the live 30 Dec 09:57–10:17 sequence and clears that FPV episode', () => {
    const before = parser.parsePosts(LIVE_DASH_SEQUENCE.slice(0, 4), places, { now: '2026-12-30T10:09:52.243Z' });
    assert.equal(before.allClear, false);
    assert.equal(before.active.some((z) => z.postId === 'd-dir' || String(z.id).indexOf('d-dir') === 0), true);
    assert.equal(before.active.some((z) => z.postId === 'd-sol' || z.id === 'd-sol'), true);
    assert.equal(before.active.some((z) => z.postId === 'd-road' || String(z.id).indexOf('d-road') === 0), true);

    const after = parser.parsePosts(LIVE_DASH_SEQUENCE, places, { now: '2026-12-30T10:17:01.694Z' });
    const dash = after.feedItems.find((item) => item.id === 'd-dash');
    assert.equal(after.allClear, true);
    assert.equal(after.active.length, 0);
    assert.equal(after.lastClearAt, '2026-12-30T10:17:01.694Z');
    assert.equal(dash.kind, 'all_clear');
    assert.equal(dash.allClear, true);
    assert.equal(dash.dashClear, true);
    assert.equal(dash.threatType, 'fpv');
    assert.equal(dash.text, 'Отбой');
    assert.equal(dash.originalText, '-');
    assert.equal(dash.place, 'Любечане, Новый Ропск, Соловьёвка, …');
    assert.equal(chipOf(after, 'd-dir'), 'снято отбоем');
    assert.equal(chipOf(after, 'd-sol'), 'снято отбоем');
    assert.equal(chipOf(after, 'd-road'), 'снято отбоем');

    const summary = parser.summarizeToday(after.feedItems, '2026-12-30T10:18:00.000Z');
    assert.equal(summary.count, 3);
    assert.equal(summary.lastClearAt, '2026-12-30T10:17:01.694Z');
    assert.match(summary.text, /отбой 13:17/);
  });

  it('does nothing when a dash has no preceding FPV episode', () => {
    const state = parser.parsePosts([
      { id: 'n-clear', text: 'Чисто', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
      { id: 'n-info', text: 'Сводка по району', createdAt: '2026-12-30T10:05:00.000Z', updatedAt: '2026-12-30T10:05:00.000Z' },
      { id: 'n-dash', text: '—', createdAt: '2026-12-30T10:10:00.000Z', updatedAt: '2026-12-30T10:10:00.000Z' }
    ], places, { now: '2026-12-30T10:10:00.000Z' });
    assert.equal(state.allClear, true);
    assert.equal(state.active.length, 0);
    assert.equal(state.feedItems[0].dashClear, true);
    assert.equal(state.feedItems[0].allClear, true);
  });

  it('does not clear a ждун zone or the missile banner', () => {
    const missileText = 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026! Запущена система оповещения.';
    const state = parser.parsePosts([
      { id: 'z-zhdun', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-30T09:50:00.000Z', updatedAt: '2026-12-30T09:50:00.000Z' },
      { id: 'z-fpv', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
      { id: 'z-missile', text: missileText, createdAt: '2026-12-30T10:01:00.000Z', updatedAt: '2026-12-30T10:01:00.000Z' },
      { id: 'z-dash', text: '-', createdAt: '2026-12-30T10:05:00.000Z', updatedAt: '2026-12-30T10:05:00.000Z' }
    ], places, { now: '2026-12-30T10:05:00.000Z' });
    assert.equal(state.allClear, false);
    assert.equal(state.active.some((z) => z.kind === 'ambush'), true);
    assert.equal(state.active.some((z) => z.kind === 'fpv'), false);
    assert.ok(state.missileAlert);
    assert.equal(state.missileAlert.active, true);
    assert.equal(chipOf(state, 'z-fpv'), 'снято отбоем');
    assert.equal(state.feedItems.find((item) => item.id === 'z-zhdun').cardState, 'active');
  });

  it('splits episodes when consecutive FPV messages are more than 60 minutes apart', () => {
    const state = parser.parsePosts([
      { id: 'g-old', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
      { id: 'g-new', text: 'ФПВ в Чернооково', createdAt: '2026-12-30T11:01:00.000Z', updatedAt: '2026-12-30T11:01:00.000Z' },
      { id: 'g-dash', text: '-', createdAt: '2026-12-30T11:05:00.000Z', updatedAt: '2026-12-30T11:05:00.000Z' }
    ], places);
    assert.equal(state.active.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(state.active.some((z) => z.placeId === 'chernookovo'), false);
    assert.equal(chipOf(state, 'g-new'), 'снято отбоем');
    assert.equal(state.feedItems.find((item) => item.id === 'g-old').cardState, 'active');
  });

  it('titles a dash all-clear with the places it cleared and shows Отбой instead of the dash', () => {
    const empty = parser.parsePosts([
      { id: 'bare-dash', text: '-', createdAt: '2026-12-30T10:10:00.000Z', updatedAt: '2026-12-30T10:10:00.000Z' }
    ], places);
    assert.equal(empty.feedItems[0].place, 'Весь район');
    assert.equal(empty.feedItems[0].text, 'Отбой');
    assert.equal(empty.feedItems[0].originalText, '-');
    assert.notEqual(empty.feedItems[0].place, 'рп. Климово');

    ['Чисто', 'Отбой', 'Подавлен, чисто', 'На данный момент фиксации ФПВ нет.'].forEach((text) => {
      const state = parser.parsePosts([{ id: 'clear-' + text, text, createdAt: '2026-12-30T11:00:00.000Z' }], places);
      assert.equal(state.feedItems[0].place, 'Весь район', text);
      assert.notEqual(state.feedItems[0].place, 'рп. Климово', text);
    });
  });

  it('ignores info posts while walking the episode and stops at a local all-clear', () => {
    const state = parser.parsePosts([
      { id: 'w-old', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
      { id: 'w-local', text: 'Сачковичи чисто', createdAt: '2026-12-30T10:02:00.000Z', updatedAt: '2026-12-30T10:02:00.000Z' },
      { id: 'w-fpv', text: 'ФПВ в Чернооково', createdAt: '2026-12-30T10:04:00.000Z', updatedAt: '2026-12-30T10:04:00.000Z' },
      { id: 'w-info', text: 'Доводим информацию до граждан', createdAt: '2026-12-30T10:05:00.000Z', updatedAt: '2026-12-30T10:05:00.000Z' },
      { id: 'w-stop', text: 'Климово стоп колеса', createdAt: '2026-12-30T10:06:00.000Z', updatedAt: '2026-12-30T10:06:00.000Z' },
      { id: 'w-dash', text: '--', createdAt: '2026-12-30T10:08:00.000Z', updatedAt: '2026-12-30T10:08:00.000Z' }
    ], places, { now: '2026-12-30T10:08:00.000Z' });
    assert.equal(state.active.some((z) => z.placeId === 'chernookovo'), false);
    assert.equal(state.active.some((z) => z.placeId === 'klimovo'), false);
    assert.equal(chipOf(state, 'w-fpv'), 'снято отбоем');
    assert.equal(chipOf(state, 'w-stop'), 'снято отбоем');
  });

  it('removes only the edited post zones when a threat is later rewritten to a dash', () => {
    const state = parser.parsePosts([
      { id: 'e-keep', text: 'ФПВ в Чернооково', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' },
      { id: 'e-edit', text: '-', createdAt: '2026-12-30T10:04:00.000Z', updatedAt: '2026-12-30T10:12:00.000Z' },
      { id: 'e-later', text: 'Соловьевка стоп колеса', createdAt: '2026-12-30T10:06:00.000Z', updatedAt: '2026-12-30T10:06:00.000Z' }
    ], places, { now: '2026-12-30T10:12:00.000Z' });
    const edited = state.feedItems.find((item) => item.id === 'e-edit');
    assert.equal(edited.dashClear, true);
    assert.equal(edited.allClear, true);
    assert.equal(state.active.some((z) => z.postId === 'e-edit' || z.id === 'e-edit'), false);
    assert.equal(state.active.some((z) => z.placeId === 'chernookovo'), true);
    assert.equal(state.active.some((z) => z.placeId === 'solovyevka' || /солов/i.test(z.place)), true);
  });

  it('keeps updatedAt on proxy posts and rewrites edited history in place', () => {
    const extracted = proxy.extractChannelPayload(fixtureHtml);
    assert.equal(extracted.posts.every((post) => typeof post.updatedAt === 'string' && post.updatedAt), true);
    const stored = [
      { id: 'edit-dash', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' }
    ];
    const live = [
      { id: 'edit-dash', text: '-', createdAt: '2026-12-30T10:00:00.000Z', updatedAt: '2026-12-30T10:12:00.000Z' }
    ];
    const merged = proxy.mergeHistoryPosts(stored, live, Date.parse('2026-12-30T10:13:00.000Z'));
    assert.equal(merged.length, 1);
    assert.equal(merged[0].text, '-');
    assert.equal(merged[0].updatedAt, '2026-12-30T10:12:00.000Z');
    assert.equal(proxy.historyChanged(stored, merged), true);
  });
});

describe('stop-wheels between settlements draws circles and a road stretch', () => {
  it('keeps a single-settlement stop as a yellow circle only', () => {
    const one = parseOne('Сачковичи СТОП КОЛЁСА');
    assert.equal(one.activeZones.length, 1);
    assert.equal(one.activeRoads.length, 0);
    assert.equal(one.active[0].placeId, 'sachkovichi');
    assert.equal(one.active[0].highlight, 'threat_circle');
  });

  it('draws yellow circles and the existing road for «Климово Ст Ропск стоп колеса»', () => {
    const state = parseOne('Климово Ст Ропск стоп колеса');
    assert.deepEqual(state.activeZones.map((z) => z.placeId).sort(), ['klimovo', 'stary-ropsk']);
    assert.equal(state.activeZones.every((z) => z.level === 'medium' && z.highlight === 'threat_circle'), true);
    assert.equal(state.activeRoads.length, 1);
    assert.equal(state.activeRoads[0].roadId, 'klimovo-stary-ropsk');
    assert.equal(state.activeRoads[0].level, 'medium');
    assert.ok(state.activeRoads[0].roadPath.length >= 2);
    assert.equal(state.activeRoads[0].roadFallback, false);
    assert.equal(state.feedItems[0].place, 'Климово — Старый Ропск');
    assert.equal(state.active.every((z) => z.displayTitle === 'Климово — Старый Ропск'), true);
  });

  it('titles other two-settlement stop cards without repeating the road name', () => {
    const pair = parseOne('Чернооково, Истопки СТОП КОЛЕСА!');
    assert.equal(pair.feedItems[0].place, 'Чернооково — Истопки');
    const triple = parseOne('Климово Сачковичи Чернооково стоп колеса');
    assert.equal(triple.feedItems[0].place, 'Климово — Сачковичи — Чернооково');
    const directed = parseOne('ФПВ в напр Н Ропска со стор Любечан');
    assert.equal(directed.feedItems[0].place.includes('Климово —'), false);
    assert.equal(directed.feedItems[0].place.split(', ').length, new Set(directed.feedItems[0].place.split(', ')).size);
  });

  it('connects three settlements as consecutive pairs in written order', () => {
    const state = parseOne('Климово Сачковичи Чернооково стоп колеса');
    assert.equal(state.activeZones.length, 3);
    assert.deepEqual(state.activeZones.map((z) => z.placeId).sort(), ['chernookovo', 'klimovo', 'sachkovichi']);
    assert.equal(state.activeRoads.length, 2);
    const roadIds = state.activeRoads.map((z) => z.roadId).sort();
    assert.equal(roadIds.includes('klimovo-sachkovichi'), true);
    assert.equal(state.activeRoads.every((z) => z.level === 'medium' && z.roadPath.length >= 2), true);
  });

  it('draws yellow settlement circles and the stretch for an explicit трасса/дорога message', () => {
    const highway = parseOne('трасса Климово – Новозыбков СТОП КОЛЕСА');
    assert.equal(highway.activeZones.length, 2);
    assert.deepEqual(highway.activeZones.map((z) => z.placeId).sort(), ['klimovo', 'novozybkov']);
    assert.equal(highway.activeZones.every((z) => z.level === 'medium' && z.highlight === 'threat_circle'), true);
    assert.equal(highway.activeRoads.length, 1);
    assert.equal(highway.activeRoads[0].highlight, 'fpv_road');
    assert.equal(highway.activeRoads[0].level, 'medium');
    assert.equal(highway.feedItems[0].place, 'Трасса Климово — Новозыбков');
  });

  it('falls back to a straight line when no stored road connects the pair', () => {
    const state = parseOne('Климово Хохловка стоп колеса');
    assert.deepEqual(state.activeZones.map((z) => z.placeId).sort(), ['khokhlovka', 'klimovo']);
    assert.equal(state.activeRoads.length, 1);
    assert.equal(state.activeRoads[0].roadFallback, true);
    assert.equal(state.activeRoads[0].roadPath.length, 2);
  });

  it('uses a lazily stored pair route when the places dictionary has no road', () => {
    const db = Object.assign({}, places, {
      stopRoads: {
        'khokhlovka|klimovo': [[52.379, 32.197], [52.4, 32.21], [52.433, 32.228]]
      }
    });
    const state = parser.parsePosts([{
      id: 'stored-road',
      text: 'Климово Хохловка стоп колеса',
      createdAt: '2026-12-30T12:00:00.000Z'
    }], db);
    assert.equal(state.activeRoads.length, 1);
    assert.equal(state.activeRoads[0].roadFallback, false);
    assert.equal(state.activeRoads[0].roadPath.length, 3);
  });

  it('clears the stop road with the same отбой, dash and TTL rules as the circles', () => {
    const posts = [
      { id: 'sr1', text: 'Климово Ст Ропск стоп колеса', createdAt: '2026-12-30T10:32:23.334Z' },
      { id: 'sr2', text: '-', createdAt: '2026-12-30T10:40:00.000Z' }
    ];
    const live = parser.parsePosts(posts.slice(0, 1), places, { now: '2026-12-30T10:32:23.334Z' });
    assert.equal(live.activeRoads.length, 1);
    assert.equal(live.activeZones.length, 2);

    const dashed = parser.parsePosts(posts, places, { now: '2026-12-30T10:40:00.000Z' });
    assert.equal(dashed.active.length, 0);
    assert.equal(dashed.feedItems.find((item) => item.id === 'sr1').ttlChip, 'снято отбоем');

    const expired = parser.parsePosts(posts.slice(0, 1), places, { now: '2026-12-30T11:32:23.334Z' });
    assert.equal(expired.active.length, 0);
    assert.equal(expired.feedItems[0].ttlChip, 'истекло');

    const cleared = parser.parsePosts([
      { id: 'sr3', text: 'Климово Ст Ропск стоп колеса', createdAt: '2026-12-30T10:32:23.334Z' },
      { id: 'sr4', text: 'Чисто', createdAt: '2026-12-30T10:35:00.000Z' }
    ], places, { now: '2026-12-30T10:35:00.000Z' });
    assert.equal(cleared.active.length, 0);
  });
});

describe('FPV уничтожена and other down words are all-clear', () => {
  const LIVE_DESTROYED_SEQUENCE = [
    { id: 'u-ropsk', createdAt: '2026-12-30T11:21:00.257Z', text: 'ФПВ с Н Ропска на Ст Ропск' },
    { id: 'u-krap', createdAt: '2026-12-30T11:41:43.898Z', text: 'в напр Крапивна идет ФПВ' },
    { id: 'u-stop-kk', createdAt: '2026-12-30T11:42:49.961Z', text: 'Стоп Колеса Крапивна Климово' },
    { id: 'u-stop-kc', createdAt: '2026-12-30T11:43:07.948Z', text: 'Стоп Колеса Климово Чуровичи' },
    { id: 'u-nr', createdAt: '2026-12-30T11:56:48.708Z', text: 'в стор Нового Ропска идет ФПВ' },
    { id: 'u-zhdun', createdAt: '2026-12-30T12:21:53.021Z', text: 'ждун на дороге в районе Крапивны!' },
    { id: 'u-klim', createdAt: '2026-12-30T12:41:25.034Z', text: 'в ст Климово ФПВ Стоп Колеса' },
    { id: 'u-down', createdAt: '2026-12-30T12:49:41.401Z', text: 'ФПВ уничтожена' }
  ];

  const DOWN_WORDS = [
    'уничтожен', 'уничтожена', 'уничтожены', 'уничтожено', 'уничтожили',
    'сбит', 'сбита', 'сбиты', 'сбито', 'сбили',
    'поражен', 'поражена', 'поражены', 'поражено', 'поражён', 'поражёна',
    'ликвидирован', 'ликвидирована', 'ликвидированы', 'ликвидировано',
    'нейтрализован', 'нейтрализована', 'нейтрализованы', 'нейтрализовано',
    'приземлен', 'приземлена', 'приземлён', 'приземлёна',
    'задавлен', 'задавлена'
  ];

  it('replays the live 30 Dec sequence and leaves only the ждун after «ФПВ уничтожена»', () => {
    const before = parser.parsePosts(LIVE_DESTROYED_SEQUENCE.slice(0, 7), places, { now: '2026-12-30T12:41:25.034Z' });
    assert.equal(before.active.some((z) => z.kind === 'fpv' && z.level === 'high'), true);
    assert.equal(before.active.some((z) => z.kind === 'fpv' && z.level === 'medium'), true);
    assert.equal(before.active.some((z) => z.kind === 'ambush' && z.placeId === 'krapivna'), true);

    const after = parser.parsePosts(LIVE_DESTROYED_SEQUENCE, places, { now: '2026-12-30T12:49:41.401Z' });
    const card = after.feedItems.find((item) => item.id === 'u-down');
    assert.equal(parser.threatTypeOf('ФПВ уничтожена', {}, places), 'all_clear_local');
    assert.equal(card.kind, 'all_clear_local');
    assert.equal(card.fpvRedClear, true);
    assert.equal(card.localClear, true);
    assert.equal(card.threatType, 'fpv');
    assert.equal(card.text, 'ФПВ уничтожена');
    assert.equal(after.active.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false);
    assert.equal(after.activeZones.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false);
    assert.equal(after.activeRoads.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false);
    assert.equal(after.active.some((z) => z.kind === 'ambush' && z.placeId === 'krapivna'), true);
    assert.equal(after.feedItems.find((item) => item.id === 'u-zhdun').cardState, 'active');
    assert.equal(after.allClear, false);
  });

  it('treats each down word with FPV as an all-clear, never as a new threat', () => {
    DOWN_WORDS.forEach((word) => {
      const text = 'ФПВ ' + word;
      const kind = parser.threatTypeOf(text, {}, places);
      assert.notEqual(kind, 'fpv', text);
      assert.equal(kind, 'all_clear_local', text);
      const lone = parser.parsePosts([
        { id: 'w-' + word, text, createdAt: '2026-12-30T12:49:41.401Z' }
      ], places, { now: '2026-12-30T12:49:41.401Z' });
      assert.equal(lone.feedItems[0].kind, 'all_clear_local', text);
      assert.equal(lone.feedItems[0].fpvRedClear, true, text);
      assert.equal(lone.active.length, 0, text);
    });
  });

  it('clears named red and yellow FPV zones and keeps unrelated places', () => {
    const named = parser.parsePosts([
      { id: 'n1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T12:00:00.000Z' },
      { id: 'n2', text: 'Стоп Колеса Крапивна Климово', createdAt: '2026-12-30T12:01:00.000Z' },
      { id: 'n3', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T12:02:00.000Z' },
      { id: 'n4', text: 'ждун на дороге в районе Крапивны!', createdAt: '2026-12-30T12:03:00.000Z' },
      { id: 'n5', text: 'ФПВ Крапивна уничтожена', createdAt: '2026-12-30T12:04:00.000Z' }
    ], places, { now: '2026-12-30T12:05:00.000Z' });
    assert.equal(named.active.some((z) => (z.kind === 'fpv' || z.kind === 'uav') && z.placeId === 'krapivna'), false);
    assert.equal(named.active.some((z) => z.placeId === 'sachkovichi' && z.level === 'high'), true);
    assert.equal(named.active.some((z) => z.kind === 'ambush' && z.placeId === 'krapivna'), true);
    assert.equal(named.feedItems[0].kind, 'all_clear_local');
    assert.equal(named.feedItems[0].fpvRedClear, true);
  });

  it('clears the latest FPV episode when no place is named, including yellow, and never the ждун or missile banner', () => {
    const missileText = 'РАКЕТНАЯ ОПАСНОСТЬ! На территории БРЯНСКОЙ ОБЛАСТИ 30.12.2026! Запущена система оповещения.';
    const unnamed = parser.parsePosts([
      { id: 'e0', text: 'Чисто', createdAt: '2026-12-30T11:00:00.000Z' },
      { id: 'e1', text: 'ФПВ в Сачковичах', createdAt: '2026-12-30T11:10:00.000Z' },
      { id: 'e2', text: 'Климово стоп колеса', createdAt: '2026-12-30T11:11:00.000Z' },
      { id: 'e3', text: 'в стор Нового Ропска идет ФПВ', createdAt: '2026-12-30T11:12:00.000Z' },
      { id: 'e4', text: 'ждун на дороге в районе Крапивны!', createdAt: '2026-12-30T11:13:00.000Z' },
      { id: 'e5', text: missileText, createdAt: '2026-12-30T11:14:00.000Z' },
      { id: 'e6', text: 'ФПВ сбита', createdAt: '2026-12-30T11:15:00.000Z' }
    ], places, { now: '2026-12-30T11:15:00.000Z' });
    assert.equal(unnamed.active.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false);
    assert.equal(unnamed.active.some((z) => z.kind === 'ambush'), true);
    assert.ok(unnamed.missileAlert);
    assert.equal(unnamed.missileAlert.active, true);
    assert.equal(unnamed.feedItems.find((item) => item.id === 'e1').ttlChip, 'снято отбоем');
    assert.equal(unnamed.feedItems.find((item) => item.id === 'e2').ttlChip, 'снято отбоем');
    assert.equal(unnamed.feedItems.find((item) => item.id === 'e3').ttlChip, 'снято отбоем');
  });

  it('makes unnamed подавлена and отработала clear the same FPV episode, including yellow', () => {
    ['ФПВ подавлена', 'ФПВ отработала'].forEach((text, idx) => {
      const state = parser.parsePosts([
        { id: 'p' + idx + '-1', text: 'ФПВ в Крапивне', createdAt: '2026-12-30T09:00:00.000Z' },
        { id: 'p' + idx + '-2', text: 'Климово стоп колеса', createdAt: '2026-12-30T09:01:00.000Z' },
        { id: 'p' + idx + '-3', text: 'Возможно села ЖДУНОМ в Чернооково!!!!', createdAt: '2026-12-30T09:02:00.000Z' },
        { id: 'p' + idx + '-4', text, createdAt: '2026-12-30T09:03:00.000Z' }
      ], places, { now: '2026-12-30T09:04:00.000Z' });
      assert.equal(state.active.some((z) => z.kind === 'fpv' || z.kind === 'uav'), false, text);
      assert.equal(state.active.some((z) => z.kind === 'ambush'), true, text);
      assert.equal(state.feedItems[0].fpvRedClear, true, text);
    });
  });

  it('does not treat down words without FPV as a new threat or as an FPV all-clear', () => {
    DOWN_WORDS.forEach((word) => {
      const kind = parser.threatTypeOf(word, {}, places);
      assert.notEqual(kind, 'fpv', word);
      assert.notEqual(kind, 'all_clear', word);
      assert.notEqual(kind, 'all_clear_local', word);
    });
  });
});

describe('new landmarks, all cases and FPV continuation', () => {
  function idsOf(text) {
    return parser.matchPlaces(text, places).map((p) => p.id);
  }

  it('matches each new landmark in several Russian cases', () => {
    [
      ['квартал', 'kvartal'], ['квартала', 'kvartal'], ['квартале', 'kvartal'], ['кварталу', 'kvartal'], ['кварталом', 'kvartal'],
      ['ледовый', 'ledovyy'], ['ледового', 'ledovyy'], ['ледовом', 'ledovyy'], ['ледовая арена', 'ledovyy'], ['ледовой арене', 'ledovyy'],
      ['ледовый дворец', 'ledovyy'], ['ледового дворца', 'ledovyy'],
      ['ДК', 'dk'], ['дк', 'dk'], ['дом культуры', 'dk'], ['дома культуры', 'dk'], ['доме культуры', 'dk'], ['домом культуры', 'dk'],
      ['ЦРБ', 'crb'], ['црб', 'crb'], ['больница', 'crb'], ['больницы', 'crb'], ['больнице', 'crb'], ['больницу', 'crb'], ['больницей', 'crb'],
      ['школа 2', 'school-2'], ['2 школы', 'school-2'], ['школе 2', 'school-2'], ['вторая школа', 'school-2'], ['второй школе', 'school-2'],
      ['школа №2', 'school-2'], ['сош 2', 'school-2'], ['2-я школа', 'school-2'],
      ['школа 3', 'school-3'], ['3 школе', 'school-3'], ['третья школа', 'school-3'], ['третьей школы', 'school-3'],
      ['школа № 3', 'school-3'], ['сош №3', 'school-3'], ['3-я школа', 'school-3'],
      ['светофор', 'vyshki-svetofor'], ['светофора', 'vyshki-svetofor'], ['светофоре', 'vyshki-svetofor'], ['светофотом', 'vyshki-svetofor'],
      ['вышка', 'vyshki-svetofor'], ['вышки', 'vyshki-svetofor'], ['вышек', 'vyshki-svetofor'], ['вышке', 'vyshki-svetofor'], ['вышку', 'vyshki-svetofor']
    ].forEach(([text, id]) => {
      assert.ok(idsOf(text).includes(id), text + ' => ' + idsOf(text).join(','));
    });

    const kvartal = places.places.find((p) => p.id === 'kvartal');
    const ledovyy = places.places.find((p) => p.id === 'ledovyy');
    const dk = places.places.find((p) => p.id === 'dk');
    const crb = places.places.find((p) => p.id === 'crb');
    const school2 = places.places.find((p) => p.id === 'school-2');
    const school3 = places.places.find((p) => p.id === 'school-3');
    const towers = places.places.find((p) => p.id === 'vyshki-svetofor');
    assert.equal(kvartal.lat, 52.387202);
    assert.equal(ledovyy.lon, 32.164848);
    assert.equal(dk.lat, 52.378901);
    assert.equal(crb.lon, 32.209350);
    assert.equal(school2.lat, 52.3752492);
    assert.equal(school3.lon, 32.2000287);
    assert.equal(towers.lat, 52.392550);
    assert.equal(places.places.find((p) => p.id === 'stadium').name, 'Стадион');
    assert.equal(parser.BARE_VYSHKA_PLACE_ID, 'vyshki-svetofor');
  });

  it('matches school 1/2/3 with number before or after and ordinals', () => {
    [
      '1 школа', '1 школы', '1 школе', '1 школу', '1 школой',
      '1-я школы', '1я школы', '1-ой школы', '1й школы',
      'школа №1', 'школа № 1', 'школа номер 1',
      'первая школа', 'первой школы', 'первую школу', 'сош 1',
      'в районе 1 школы'
    ].forEach((text) => assert.ok(idsOf(text).includes('school-1'), text));
    [
      '2 школа', '2 школы', 'школа 2', 'вторая школа', 'второй школе', 'сош 2'
    ].forEach((text) => assert.ok(idsOf(text).includes('school-2'), text));
    [
      '3 школа', 'школу 3', 'третья школа', 'третью школу', 'сош 3'
    ].forEach((text) => assert.ok(idsOf(text).includes('school-3'), text));
    assert.equal(idsOf('школа').includes('school-1'), false);
  });

  it('maps the live landmark posts and the Dokhnovy typo', () => {
    assert.ok(idsOf('в стор Квартала Стоп Движение').includes('kvartal'));
    assert.ok(idsOf('фпв за светофотом в районе вышки').includes('vyshki-svetofor'));
    assert.ok(idsOf('фпв в районе вышек').includes('vyshki-svetofor'));
    assert.ok(idsOf('в районе 1 школы').includes('school-1'));
    assert.ok(idsOf('ФПВ со ст Ропска на вдохновы').includes('dokhnovy'));
    ['дохновы', 'дохнов', 'дохновах', 'дохновам', 'дохновами', 'вдохновы', 'вдохновах', 'вдохновам'].forEach((text) => {
      assert.ok(idsOf(text).includes('dokhnovy'), text);
    });

    const kvartal = parseOne('в стор Квартала Стоп Движение');
    assert.equal(kvartal.feedItems[0].kind, 'fpv');
    assert.equal(kvartal.feedItems[0].placeId, 'kvartal');

    const towers = parseOne('фпв за светофотом в районе вышки');
    assert.equal(towers.feedItems[0].placeId, 'vyshki-svetofor');
    const vyshek = parseOne('фпв в районе вышек');
    assert.equal(vyshek.feedItems[0].placeId, 'vyshki-svetofor');

    const dokh = parseOne('ФПВ со ст Ропска на вдохновы');
    assert.ok(String(dokh.feedItems[0].placeId).includes('dokhnovy') || dokh.feedItems[0].placeId === 'stary-ropsk' || /дохнов/i.test(dokh.feedItems[0].place));
  });

  it('keeps stadium forms on the stadium and bare tower words on the traffic-light point', () => {
    assert.ok(idsOf('стадион').includes('stadium'));
    assert.ok(idsOf('стадионе').includes('stadium'));
    assert.ok(idsOf('вышка на стадионе').includes('stadium'));
    assert.equal(idsOf('вышка на стадионе').includes('vyshki-svetofor'), false);
    assert.equal(idsOf('вышка').includes('stadium'), false);
    assert.equal(idsOf('Вышков').includes('vyshki-svetofor'), false);
    assert.equal(idsOf('Вышков').includes('stadium'), false);

    const cleared = parser.parsePosts([
      { id: 'tw1', text: 'фпв в районе вышек', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'tw2', text: 'отработал по вышке', createdAt: '2026-12-31T10:02:00.000Z' }
    ], places);
    assert.equal(cleared.feedItems[0].kind, 'strike');
    assert.equal(cleared.active.some((z) => z.placeId === 'vyshki-svetofor'), false);
  });

  it('does not treat DK as a substring of other words', () => {
    ['садка', 'лодка', 'подкладка', 'редко', 'сладкий'].forEach((text) => {
      assert.equal(idsOf(text).includes('dk'), false, text);
    });
    assert.ok(idsOf('у ДК').includes('dk'));
  });

  it('treats a place-only follow-up as the same red FPV during an active episode', () => {
    const outside = parser.parsePosts([
      { id: 'c0', text: 'в районе 1 школы', createdAt: '2026-12-31T10:00:00.000Z' }
    ], places, { now: '2026-12-31T10:01:00.000Z' });
    assert.equal(outside.feedItems[0].kind, 'info');
    assert.equal(outside.feedItems[0].feedOnly, true);

    const during = parser.parsePosts([
      { id: 'c1', text: 'ФПВ в стор Климово Стоп Движение', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'c2', text: 'в районе 1 школы', createdAt: '2026-12-31T10:02:00.000Z' },
      { id: 'c3', text: 'в стор Квартала', createdAt: '2026-12-31T10:03:00.000Z' },
      { id: 'c4', text: 'у ДК', createdAt: '2026-12-31T10:04:00.000Z' },
      { id: 'c5', text: 'над ЦРБ', createdAt: '2026-12-31T10:05:00.000Z' },
      { id: 'c6', text: 'за светофором', createdAt: '2026-12-31T10:06:00.000Z' },
      { id: 'c7', text: 'Сачковичи', createdAt: '2026-12-31T10:07:00.000Z' }
    ], places, { now: '2026-12-31T10:08:00.000Z' });
    ['c2', 'c3', 'c4', 'c5', 'c6', 'c7'].forEach((id) => {
      const item = during.feedItems.find((row) => row.id === id);
      assert.equal(item.kind, 'fpv', id);
      assert.equal(item.level, 'high', id);
      assert.equal(item.feedOnly, false, id);
    });
    assert.equal(during.feedItems.find((row) => row.id === 'c2').placeId, 'school-1');
    assert.equal(during.feedItems.find((row) => row.id === 'c3').placeId, 'kvartal');
    assert.equal(during.active.some((z) => z.placeId === 'school-1' && z.level === 'high'), true);

    const afterClear = parser.parsePosts([
      { id: 'c8', text: 'ФПВ в Климово', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'c9', text: 'Отбой', createdAt: '2026-12-31T10:01:00.000Z' },
      { id: 'c10', text: 'в районе стадиона', createdAt: '2026-12-31T10:02:00.000Z' }
    ], places, { now: '2026-12-31T10:03:00.000Z' });
    assert.equal(afterClear.feedItems[0].kind, 'info');

    const expired = parser.parsePosts([
      { id: 'c11', text: 'ФПВ в Климово', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'c12', text: 'в районе стадиона', createdAt: '2026-12-31T11:01:00.000Z' }
    ], places, { now: '2026-12-31T11:01:00.000Z' });
    assert.equal(expired.feedItems[0].kind, 'info');

    const siren = parser.parsePosts([
      { id: 'c13', text: 'ФПВ в Чернооково', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'c14', text: 'Чернооково - Истопки включена сирена', createdAt: '2026-12-31T10:02:00.000Z' }
    ], places, { now: '2026-12-31T10:03:00.000Z' });
    assert.equal(siren.feedItems[0].kind, 'info');
  });

  it('reports how калинина currently parses and does not map it to Калининский', () => {
    const text = 'В центр н. ропска пошёл от калинина';
    assert.equal(idsOf(text).includes('kalininskiy'), false);
    assert.ok(idsOf(text).includes('novy-ropsk'));
    const state = parseOne(text);
    assert.equal(state.feedItems[0].kind, 'info');
    assert.equal(state.feedItems[0].placeId, 'novy-ropsk');
  });

  it('matches existing settlements in extra case forms, ё/е and hyphen variants', () => {
    [
      ['Сачковичами', 'sachkovichi'], ['в Климове', 'klimovo'], ['к Климову', 'klimovo'],
      ['Новому Ропску', 'novy-ropsk'], ['Старым Ропском', 'stary-ropsk'],
      ['Чуровичам', 'churovichi'], ['Фоевичами', 'foevichi'],
      ['лакомой будой', 'lakomaya-buda'], ['сытую буду', 'sytaya-buda'],
      ['Рудня Цата', 'rudnya-tsata'], ['Рудня-Цата', 'rudnya-tsata'],
      ['Соловьевке', 'solovyovka'], ['Соловьёвке', 'solovyovka'],
      ['Могилёвцах', 'mogilevtsy'], ['Могилевцах', 'mogilevtsy'],
      ['н. ропск', 'novy-ropsk'], ['н ропск', 'novy-ropsk']
    ].forEach(([text, id]) => {
      assert.ok(idsOf(text).includes(id), text + ' => ' + idsOf(text).join(','));
    });
  });
});

describe('service notices stay informational', () => {
  const gorsText = 'Уважаемые жители р.п. Климово! В связи с неотложными работами Горсетей , в течение дня, будет отключение электроэнергии на ул. Октябрьская, Калинина, Маяковского, возможно под отключение попадут и другие улицы, которых нет в списке. Просьба отнестись с пониманием.';
  const waterText = 'отключение воды на ул. Октябрьская';
  const radioText = 'Радиоканал оповещения временно не функционирует';
  const freqText = 'Доводим информацию до граждан об используемых частотах в районах области:\n1. Злынковский – 145.100\n2. Погарский – 145.100\n3. Новозыбковский – 155.500 \n4. Белая берёзка – 145.500\n5. Клинцовский – 146.100\n6. Стародубский 146.500\n7. Трубчевский – 147.100\n8. Севский – 147.500\n9. Суземковский – 155.500\n10. Климовский – 155.500';
  const longResident = 'Уважаемые жители Климовского района! Администрация сообщает о плановом собрании в Доме культуры, явка по желанию, дополнительные вопросы можно задать по телефону администрации в рабочие часы.';

  function assertInfoCard(state, id) {
    const item = id ? state.feedItems.find((row) => row.id === id) : state.feedItems[0];
    assert.ok(item, id || 'item');
    assert.equal(item.kind, 'info', item.text);
    assert.equal(item.threatType, 'info', item.text);
    assert.equal(item.feedOnly, true, item.text);
    assert.equal(item.infoNotice, true, item.text);
    assert.equal(item.level, 'low', item.text);
    assert.equal((item.zones || []).length, 0, item.text);
    assert.equal(item.allClear, false, item.text);
    return item;
  }

  it('classifies the 31 Dec Gorsseti outage post as info, not FPV', () => {
    assert.equal(parser.threatTypeOf(gorsText, { text: gorsText }, places), 'info');
    assert.equal(parser.isInfoServiceNotice(gorsText), true);

    const alone = parser.parsePosts([
      { id: 'gors', text: gorsText, createdAt: '2026-12-31T07:17:27.880Z', link: 'https://max.ru/channel_eddsklim/AaLK9frIUd4' }
    ], places, { now: '2026-12-31T07:30:00.000Z' });
    assertInfoCard(alone, 'gors');
    assert.equal(alone.active.length, 0);
    assert.equal(alone.activeZones.length, 0);
    assert.equal(alone.allClear, true);
    assert.equal(alone.statusLevel, 'low');
    const summary = parser.summarizeToday(alone.feedItems, '2026-12-31T07:30:00.000Z');
    assert.equal(summary.count, 0);
    assert.equal(summary.text, 'Сегодня тревог не было');
  });

  it('does not treat service notices as episode continuation or all-clear', () => {
    const during = parser.parsePosts([
      { id: 'fpv1', text: 'ФПВ в Климово', createdAt: '2026-12-31T07:00:00.000Z' },
      { id: 'gors', text: gorsText, createdAt: '2026-12-31T07:17:27.880Z' },
      { id: 'water', text: waterText, createdAt: '2026-12-31T07:18:00.000Z' }
    ], places, { now: '2026-12-31T07:20:00.000Z' });
    assert.equal(during.feedItems.find((row) => row.id === 'fpv1').kind, 'fpv');
    assertInfoCard(during, 'gors');
    assertInfoCard(during, 'water');
    assert.equal(during.active.length, 1);
    assert.equal(during.active[0].placeId, 'klimovo');
    assert.equal(during.allClear, false);
    assert.equal(during.lastClearAt, null);

    const afterClear = parser.parsePosts([
      { id: 'fpv2', text: 'ФПВ в Сачковичах', createdAt: '2026-12-31T07:00:00.000Z' },
      { id: 'clr', text: 'Отбой', createdAt: '2026-12-31T07:10:00.000Z' },
      { id: 'gors2', text: gorsText, createdAt: '2026-12-31T07:17:27.880Z' }
    ], places, { now: '2026-12-31T07:20:00.000Z' });
    assertInfoCard(afterClear, 'gors2');
    assert.equal(afterClear.allClear, true);
    assert.equal(afterClear.active.length, 0);
    assert.equal(afterClear.lastClearAt, '2026-12-31T07:10:00.000Z');
    const summary = parser.summarizeToday(afterClear.feedItems, '2026-12-31T07:20:00.000Z');
    assert.equal(summary.count, 1);
    assert.match(summary.text, /отбой/);
  });

  it('keeps utility, radio and frequency posts as info cards', () => {
    [waterText, radioText, freqText, 'Отключение света на ул. Калинина', 'Плановые работы Брянскэнерго', longResident].forEach((text) => {
      const state = parser.parsePosts([
        { id: 'n1', text, createdAt: '2026-12-31T07:17:00.000Z' }
      ], places, { now: '2026-12-31T07:30:00.000Z' });
      assert.equal(parser.threatTypeOf(text, { text }, places), 'info', text);
      assertInfoCard(state, 'n1');
      assert.equal(state.active.length, 0, text);
      assert.equal(state.allClear, true, text);
    });
  });

  it('does not regress real threats, dash, otboy, zhdun, stop wheels, RO or place-only episode rules', () => {
    assert.equal(parser.threatTypeOf('возможно в Климово', {}, places), 'fpv');
    assert.equal(parser.threatTypeOf('ФПВ возможно в Сачковичах', {}, places), 'fpv');
    assert.equal(parser.threatTypeOf('Уважаемые жители! ФПВ в Климово', { text: 'Уважаемые жители! ФПВ в Климово' }, places), 'fpv');
    assert.equal(parser.threatTypeOf('-', {}, places), 'all_clear');
    assert.equal(parser.threatTypeOf('Отбой', {}, places), 'all_clear');
    assert.equal(parser.threatTypeOf('ждун на дороге в районе Крапивны!', {}, places), 'ambush');
    assert.equal(parser.threatTypeOf('Сачковичи СТОП КОЛЁСА', {}, places), 'fpv');
    assert.equal(parser.threatTypeOf('отбой РО', {}, places), 'info');
    assert.equal(parser.threatTypeOf('РО', {}, places), 'info');

    const possible = parser.parsePosts([
      { id: 'p1', text: 'возможно в Климово', createdAt: '2026-12-31T07:00:00.000Z' }
    ], places, { now: '2026-12-31T07:05:00.000Z' });
    assert.equal(possible.feedItems[0].kind, 'fpv');
    assert.equal(possible.active[0].placeId, 'klimovo');

    const dash = parser.parsePosts([
      { id: 'd1', text: 'ФПВ в Климово', createdAt: '2026-12-31T07:00:00.000Z' },
      { id: 'd2', text: '-', createdAt: '2026-12-31T07:01:00.000Z' }
    ], places, { now: '2026-12-31T07:02:00.000Z' });
    assert.equal(dash.feedItems[0].kind, 'all_clear');
    assert.equal(dash.allClear, true);

    const episode = parser.parsePosts([
      { id: 'e1', text: 'ФПВ в стор Климово Стоп Движение', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'e2', text: 'в районе 1 школы', createdAt: '2026-12-31T10:02:00.000Z' },
      { id: 'e3', text: 'Сачковичи', createdAt: '2026-12-31T10:03:00.000Z' }
    ], places, { now: '2026-12-31T10:04:00.000Z' });
    assert.equal(episode.feedItems.find((row) => row.id === 'e2').kind, 'fpv');
    assert.equal(episode.feedItems.find((row) => row.id === 'e3').kind, 'fpv');

    const outside = parser.parsePosts([
      { id: 'e4', text: 'в районе 1 школы', createdAt: '2026-12-31T10:00:00.000Z' }
    ], places, { now: '2026-12-31T10:01:00.000Z' });
    assert.equal(outside.feedItems[0].kind, 'info');
    assert.equal(outside.feedItems[0].feedOnly, true);
    assert.equal(!!outside.feedItems[0].infoNotice, false);
  });
});

describe('31 Dec episode, Mamay road and restrict-movement phrases', () => {
  const TODAY_SEQUENCE = [
    { id: '117880328043827040', createdAt: '2026-12-31T09:57:40.239Z', text: 'Внимание дартс в направлении могилевцы лобановка' },
    { id: '117880343341266110', createdAt: '2026-12-31T10:01:33.659Z', text: 'На Хохловку направление' },
    { id: '117880354512784240', createdAt: '2026-12-31T10:04:24.123Z', text: 'Трасса климово-мамай внимание! Ограничить передвижение!' },
    { id: '117880360125663230', createdAt: '2026-12-31T10:05:49.769Z', text: 'Повернул на сытую буду!' },
    { id: '117880371479774050', createdAt: '2026-12-31T10:08:43.019Z', text: 'Великогайский-побожеевка' },
    { id: '117880373069707140', createdAt: '2026-12-31T10:09:07.279Z', text: 'Отбой, сбит' }
  ];

  function idsOf(text) {
    return parser.matchPlaces(text, places).map((p) => p.id);
  }

  function parseUntil(count, now) {
    return parser.parsePosts(TODAY_SEQUENCE.slice(0, count), places, { now: now });
  }

  it('matches Mamay in Russian cases and hyphenated Klimovo-Mamay forms', () => {
    [
      'мамай', 'Мамай', 'мамая', 'мамаю', 'мамаем', 'мамае',
      'посёлок Мамай', 'поселок мамай',
      'климово-мамай', 'Климово-Мамай', 'климово — мамай', 'трасса климово-мамай'
    ].forEach((text) => {
      assert.ok(idsOf(text).includes('mamay'), text + ' => ' + idsOf(text).join(','));
    });
    const mamay = places.places.find((p) => p.id === 'mamay');
    assert.equal(mamay.lat, 52.50891);
    assert.equal(mamay.lon, 31.9985839);
    const road = places.roads.find((r) => r.id === 'klimovo-mamay');
    assert.ok(road);
    assert.equal(road.from, 'klimovo');
    assert.equal(road.to, 'mamay');
    assert.ok(road.path.length >= 2);
  });

  it('treats restrict-movement phrases like stop wheels and keeps service notices as info', () => {
    [
      'Климово ограничить передвижение',
      'Климово ограничить движение',
      'Климово ограничьте передвижение',
      'Климово воздержаться от передвижения',
      'Климово не передвигаться'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, { text }, places), 'fpv', text);
      assert.equal(parser.isInfoServiceNotice(text), false, text);
      const state = parser.parsePosts([{ id: 'r1', text, createdAt: '2026-12-31T10:04:00.000Z' }], places, { now: '2026-12-31T10:05:00.000Z' });
      assert.equal(state.feedItems[0].kind, 'fpv', text);
      assert.equal(state.activeZones.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true, text);
    });

    const mixedNotice = 'Уважаемые жители! Трасса климово-мамай внимание! Ограничить передвижение!';
    assert.equal(parser.isInfoServiceNotice(mixedNotice), false);
    assert.equal(parser.threatTypeOf(mixedNotice, { text: mixedNotice }, places), 'fpv');

    const gors = 'Уважаемые жители р.п. Климово! В связи с неотложными работами Горсетей будет отключение электроэнергии.';
    assert.equal(parser.isInfoServiceNotice(gors), true);
    assert.equal(parser.threatTypeOf(gors, { text: gors }, places), 'info');
  });

  it('replays the 31 Dec morning sequence with episode directions and the Mamay road', () => {
    const first = parseUntil(1, '2026-12-31T09:58:00.000Z');
    assert.equal(first.feedItems[0].kind, 'fpv');
    assert.equal(first.active.some((z) => z.placeId === 'mogilevtsy'), true);
    assert.equal(first.active.some((z) => z.placeId === 'lobanovka'), true);

    const outside = parser.parsePosts([
      { id: 'out-dir', text: 'На Хохловку направление', createdAt: '2026-12-31T10:01:33.659Z' }
    ], places, { now: '2026-12-31T10:02:00.000Z' });
    assert.equal(outside.feedItems[0].kind, 'info');
    assert.equal(outside.feedItems[0].feedOnly, true);

    const second = parseUntil(2, '2026-12-31T10:02:00.000Z');
    const khokhl = second.feedItems.find((item) => item.id === '117880343341266110');
    assert.equal(khokhl.kind, 'fpv');
    assert.equal(second.active.some((z) => z.placeId === 'khokhlovka' && z.level === 'medium'), true);

    const third = parseUntil(3, '2026-12-31T10:05:00.000Z');
    const roadCard = third.feedItems.find((item) => item.id === '117880354512784240');
    assert.equal(roadCard.kind, 'fpv');
    assert.equal(third.activeZones.some((z) => z.placeId === 'klimovo' && z.level === 'medium'), true);
    assert.equal(third.activeZones.some((z) => z.placeId === 'mamay' && z.level === 'medium'), true);
    assert.ok(idsOf('трасса климово-мамай').includes('klimovo'));
    assert.ok(idsOf('трасса климово-мамай').includes('mamay'));
    assert.equal(third.activeRoads.some((z) => z.roadId === 'klimovo-mamay' || z.roadId === 'stop-klimovo-mamay' || (z.roadFrom === 'klimovo' && z.roadTo === 'mamay') || (z.roadFrom === 'mamay' && z.roadTo === 'klimovo')), true);
    assert.ok(third.activeRoads[0].roadPath.length >= 2);
    assert.equal(third.activeRoads.some((z) => (z.roadId === 'klimovo-mamay' || z.roadId === 'stop-klimovo-mamay' || (z.roadFrom === 'klimovo' && z.roadTo === 'mamay') || (z.roadFrom === 'mamay' && z.roadTo === 'klimovo')) && z.roadFallback), false);

    const fourth = parseUntil(4, '2026-12-31T10:06:00.000Z');
    const turned = fourth.feedItems.find((item) => item.id === '117880360125663230');
    assert.equal(turned.kind, 'fpv');
    assert.equal(fourth.active.some((z) => z.placeId === 'sytaya-buda' && z.level === 'medium'), true);
    assert.equal(fourth.activeRoads.some((z) => (z.roadFrom === 'klimovo' && z.roadTo === 'mamay') || (z.roadFrom === 'mamay' && z.roadTo === 'klimovo') || z.roadId === 'klimovo-mamay' || z.roadId === 'stop-klimovo-mamay'), true);

    const fifth = parseUntil(5, '2026-12-31T10:09:00.000Z');
    const pair = fifth.feedItems.find((item) => item.id === '117880371479774050');
    assert.equal(pair.kind, 'fpv');
    assert.equal(fifth.active.some((z) => z.placeId === 'velikogayskiy' && z.level === 'high'), true);
    assert.equal(fifth.active.some((z) => z.placeId === 'pobozheevka' && z.level === 'medium'), true);
    assert.equal(fifth.activeRoads.some((z) => (z.roadFrom === 'velikogayskiy' && z.roadTo === 'pobozheevka') || (z.roadFrom === 'pobozheevka' && z.roadTo === 'velikogayskiy')), true);

    const cleared = parseUntil(6, '2026-12-31T10:10:00.000Z');
    const otboy = cleared.feedItems.find((item) => item.id === '117880373069707140');
    assert.equal(otboy.kind, 'all_clear');
    assert.equal(otboy.text, 'Отбой');
    assert.equal(/сбит/i.test(otboy.text), false);
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
    assert.equal(cleared.activeRoads.length, 0);
    assert.equal(cleared.activeZones.length, 0);
  });

  it('paints Mamay and the Klimovo–Mamay road yellow when the drone heads to Mamay', () => {
    const phrases = [
      'ушёл на Мамай',
      'ушел на Мамай',
      'повернул на Мамай',
      'в сторону Мамая',
      'на Мамай направление',
      'идёт на Мамай',
      'идет на Мамай'
    ];

    function assertMamayRoad(state, id) {
      const item = id ? state.feedItems.find((row) => row.id === id) : state.feedItems[0];
      assert.equal(item.kind, 'fpv', item.text);
      assert.equal(state.activeZones.some((z) => z.placeId === 'mamay' && z.level === 'medium'), true, item.text);
      assert.equal(state.activeRoads.some((z) => z.level === 'medium' && (z.roadId === 'klimovo-mamay' || z.roadId === 'stop-klimovo-mamay' || (z.roadFrom === 'klimovo' && z.roadTo === 'mamay') || (z.roadFrom === 'mamay' && z.roadTo === 'klimovo'))), true, item.text);
      assert.equal(state.activeRoads.some((z) => z.roadFallback), false, item.text);
    }

    phrases.forEach((text, idx) => {
      const outside = parser.parsePosts([
        { id: 'm-out-' + idx, text, createdAt: '2026-12-31T10:20:00.000Z' }
      ], places, { now: '2026-12-31T10:21:00.000Z' });
      assert.equal(parser.threatTypeOf(text, { text }, places), 'fpv', text);
      assertMamayRoad(outside, 'm-out-' + idx);

      const during = parser.parsePosts([
        { id: 'm-fpv-' + idx, text: 'ФПВ в Климово', createdAt: '2026-12-31T10:00:00.000Z' },
        { id: 'm-dir-' + idx, text, createdAt: '2026-12-31T10:20:00.000Z' }
      ], places, { now: '2026-12-31T10:21:00.000Z' });
      assertMamayRoad(during, 'm-dir-' + idx);
    });

    const other = parser.parsePosts([
      { id: 'kh-out', text: 'на Хохловку направление', createdAt: '2026-12-31T10:20:00.000Z' }
    ], places, { now: '2026-12-31T10:21:00.000Z' });
    assert.equal(other.feedItems[0].kind, 'info');
  });
});

describe('трасса между пунктами остаётся дорожной тревогой даже с ФПВ', () => {
  const LIVE_POST = 'ТРАССА КЛИМОВО -ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!';
  const stopRoads = { pairs: loadedStopRoads.pairs, klimovoMaxKm: loadedStopRoads.index.klimovoMaxKm };
  const placesWithStopRoads = Object.assign({}, places, { stopRoads: stopRoads.pairs || {} });

  function parseHighway(text, extra) {
    return parser.parsePosts([{
      id: extra && extra.id ? extra.id : 'hw1',
      text,
      createdAt: extra && extra.createdAt ? extra.createdAt : '2027-01-02T10:09:27.117Z'
    }], extra && extra.db ? extra.db : placesWithStopRoads, {
      now: extra && extra.now ? extra.now : '2027-01-02T10:10:00.000Z'
    });
  }

  function assertHighwayAlert(state, roadLevel, text) {
    assert.equal(state.feedItems[0].kind, 'fpv', text);
    assert.equal(state.feedItems[0].place, 'Трасса Климово — Чуровичи', text);
    assert.equal(state.feedItems[0].displayTitle, 'Трасса Климово — Чуровичи', text);
    assert.deepEqual(state.activeZones.map((z) => z.placeId).sort(), ['churovichi', 'klimovo'], text);
    assert.equal(state.activeZones.every((z) => z.level === 'medium' && z.highlight === 'threat_circle' && !z.roadPath), true, text);
    assert.equal(state.activeRoads.length, 1, text);
    assert.equal(state.activeRoads[0].highlight, 'fpv_road', text);
    assert.equal(state.activeRoads[0].level, roadLevel, text);
    assert.equal(state.activeRoads[0].roadFallback, false, text);
    assert.ok(state.activeRoads[0].roadPath.length >= 2, text);
    assert.equal(state.active.every((z) => z.ttlMs === parser.LIVE_FPV_TTL_MS), true, text);
  }

  it('stores the Klimovo–Churovichi OSRM pair in the stop-roads file', () => {
    const encoded = stopRoads.pairs['churovichi|klimovo'] || stopRoads.pairs['klimovo|churovichi'];
    assert.ok(encoded);
    const road = places.roads.find((item) => item.id === 'klimovo-churovichi');
    assert.ok(road && road.path.length >= 2);
    assert.equal(stopRoads.klimovoMaxKm, 40);
  });

  it('draws Klimovo–Churovichi on the stored OSRM road, not a fallback line', () => {
    const state = parseHighway(LIVE_POST);
    const road = state.activeRoads[0];
    const known = places.roads.find((item) => item.id === 'klimovo-churovichi');
    assert.equal(road.roadFallback, false);
    assert.equal(road.roadId, 'klimovo-churovichi');
    assert.ok(road.roadPath.length > known.path.length);
    assert.ok(road.roadPath.length >= 15);
    const start = road.roadPath[0];
    const end = road.roadPath[road.roadPath.length - 1];
    assert.ok(Math.abs(start[0] - 52.379) < 0.02);
    assert.ok(Math.abs(end[0] - 52.172) < 0.02);
  });

  it('treats the 2 Jan live трасса post as a red road with yellow circles, not a direction', () => {
    const state = parseHighway(LIVE_POST);
    assertHighwayAlert(state, 'high', LIVE_POST);
    assert.equal(state.activeZones.some((z) => z.placeId === 'churovichi' && z.level === 'high'), false);
    assert.equal(state.activeZones.some((z) => z.placeId === 'klimovo' && z.level === 'high'), false);
  });

  it('keeps hyphen and spacing variants of the трасса pair as a road alert', () => {
    [
      'ТРАССА КЛИМОВО-ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!',
      'ТРАССА КЛИМОВО -ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!',
      'ТРАССА КЛИМОВО- ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!',
      'ТРАССА КЛИМОВО - ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!',
      'ТРАССА КЛИМОВО — ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!',
      'Трасса Климово Чуровичи стоп колеса ФПВ на волокне'
    ].forEach((text) => {
      assertHighwayAlert(parseHighway(text), 'high', text);
    });
  });

  it('paints the трасса red for confirmed FPV and yellow for stop-only or возможно', () => {
    assertHighwayAlert(parseHighway('ТРАССА КЛИМОВО -ЧУРОВИЧИ ФПВ НА ВОЛОКНЕ'), 'high', 'confirmed');
    assertHighwayAlert(parseHighway('ТРАССА КЛИМОВО-ЧУРОВИЧИ СТОП КОЛЕСА'), 'medium', 'stop');
    assertHighwayAlert(parseHighway('Трасса Климово Чуровичи стоп колеса'), 'medium', 'stop-spaced');
    assertHighwayAlert(parseHighway('ТРАССА КЛИМОВО -ЧУРОВИЧИ возможно ФПВ'), 'medium', 'possible');
    assertHighwayAlert(parseHighway('ТРАССА КЛИМОВО -ЧУРОВИЧИ СТОП КОЛЕСА возможно ФПВ'), 'medium', 'stop-possible');
  });

  it('keeps direction behaviour when the post has no трасса/дорога words', () => {
    [
      'ФПВ от Климово в сторону Чуровичи',
      'ФПВ от Климово в направлении Чуровичей',
      'из Климово на Чуровичи ФПВ'
    ].forEach((text) => {
      const state = parseHighway(text);
      assert.equal(state.feedItems[0].kind, 'fpv', text);
      assert.notEqual(state.feedItems[0].place, 'Трасса Климово — Чуровичи', text);
      assert.equal(state.activeRoads.length, 1, text);
      assert.equal(state.activeRoads[0].level, 'high', text);
      assert.equal(state.activeZones.length, 2, text);
      const byId = Object.fromEntries(state.activeZones.map((z) => [z.placeId, z]));
      assert.equal(byId.klimovo.level, 'high', text);
      assert.equal(byId.churovichi.level, 'medium', text);
      assert.equal(state.activeZones.every((z) => z.highlight === 'threat_circle' && !z.roadPath), true, text);
    });
  });

  it('clears the трасса alert by TTL and by all-clear', () => {
    const posts = [{ id: 'hw-ttl', text: LIVE_POST, createdAt: '2027-01-02T10:09:27.117Z' }];
    const live = parser.parsePosts(posts, placesWithStopRoads, { now: '2027-01-02T11:09:00.000Z' });
    assert.equal(live.activeRoads.length, 1);
    assert.equal(live.activeZones.length, 2);

    const expired = parser.parsePosts(posts, placesWithStopRoads, { now: '2027-01-02T11:09:27.117Z' });
    assert.equal(expired.active.length, 0);
    assert.equal(expired.feedItems[0].ttlChip, 'истекло');

    const cleared = parser.parsePosts(posts.concat([
      { id: 'hw-clear', text: 'Отбой!', createdAt: '2027-01-02T10:20:00.000Z' }
    ]), placesWithStopRoads, { now: '2027-01-02T10:20:00.000Z' });
    assert.equal(cleared.allClear, true);
    assert.equal(cleared.active.length, 0);
  });
});

describe('2 Jan: фиксаций нет with remaining FPV activity is a warning', () => {
  const LIVE_CAVEAT = 'Н. Ропск и Крапивна в данный момент фиксаций нет, но имеется активность фпв на волокне, ограничить передвижение в этих направлениях';

  it('treats the 15:34 EDDS caveat as an active warning for Новый Ропск and Крапивна', () => {
    assert.equal(parser.threatTypeOf(LIVE_CAVEAT, { text: LIVE_CAVEAT }, places), 'fpv');
    assert.deepEqual(
      parser.matchPlaces(LIVE_CAVEAT, places).map((place) => place.id).sort(),
      ['krapivna', 'novy-ropsk']
    );

    const state = parser.parsePosts([
      { id: 'caveat-1', text: LIVE_CAVEAT, createdAt: '2027-01-02T12:34:50.545Z' }
    ], places, { now: '2027-01-02T12:40:00.000Z' });
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.feedItems[0].localClear, false);
    assert.equal(state.feedItems[0].allClear, false);
    assert.equal(state.allClear, false);
    assert.equal(state.activeZones.some((zone) => zone.placeId === 'novy-ropsk'), true);
    assert.equal(state.activeZones.some((zone) => zone.placeId === 'krapivna'), true);
  });

  it('does not treat similar caveat phrasing as a local or full all-clear', () => {
    [
      'Крапивна фиксаций нет, но имеется активность фпв',
      'Новый Ропск пока фиксации нет, ограничить передвижение',
      'фиксаций нет, но ФПВ на волокне в Крапивне',
      'Отбой, но ограничить передвижение в сторону Нового Ропска'
    ].forEach((text) => {
      const kind = parser.threatTypeOf(text, { text }, places);
      assert.equal(kind, 'fpv', text + ' -> ' + kind);
    });
  });

  it('still treats a plain no-fixation phrase as a full all-clear', () => {
    [
      'фиксаций нет',
      'Пока фиксации нет',
      'На данный момент фиксации ФПВ нет.',
      'На данный момент нет фиксаций ФПВ.'
    ].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, { text }, places), 'all_clear', text);
      const state = parser.parsePosts([
        { id: 'plain-threat', text: 'ФПВ в Крапивне', createdAt: '2027-01-02T12:00:00.000Z' },
        { id: 'plain-clear', text, createdAt: '2027-01-02T12:05:00.000Z' }
      ], places, { now: '2027-01-02T12:06:00.000Z' });
      assert.equal(state.feedItems[0].kind, 'all_clear', text);
      assert.equal(state.allClear, true, text);
      assert.equal(state.active.length, 0, text);
    });
  });

  it('still treats «ФПВ Отбой» as a full all-clear', () => {
    ['ФПВ Отбой', 'ФПВ отбой......', 'Отбой ФПВ'].forEach((text) => {
      assert.equal(parser.threatTypeOf(text, { text }, places), 'all_clear', text);
      const state = parser.parsePosts([
        { id: 'fpv-threat', text: 'ФПВ в Сачковичах', createdAt: '2027-01-02T12:00:00.000Z' },
        { id: 'fpv-clear', text, createdAt: '2027-01-02T12:05:00.000Z' }
      ], places, { now: '2027-01-02T12:06:00.000Z' });
      assert.equal(state.feedItems[0].kind, 'all_clear', text);
      assert.equal(state.allClear, true, text);
      assert.equal(state.active.length, 0, text);
    });
  });

  it('still treats a named no-fixation phrase without caveats as a local all-clear', () => {
    assert.equal(parser.threatTypeOf('Пока фиксации нет в Крапивне', { text: 'Пока фиксации нет в Крапивне' }, places), 'all_clear_local');
    const state = parser.parsePosts([
      { id: 'loc-1', text: 'ФПВ в Крапивне', createdAt: '2027-01-02T12:00:00.000Z' },
      { id: 'loc-2', text: 'ФПВ в Сачковичах', createdAt: '2027-01-02T12:01:00.000Z' },
      { id: 'loc-3', text: 'Пока фиксации нет в Крапивне', createdAt: '2027-01-02T12:02:00.000Z' }
    ], places, { now: '2027-01-02T12:03:00.000Z' });
    assert.equal(state.feedItems[0].kind, 'all_clear_local');
    assert.equal(state.active.some((zone) => zone.placeId === 'krapivna'), false);
    assert.equal(state.active.some((zone) => zone.placeId === 'sachkovichi'), true);
  });
});

describe('direction and road corridors keep circles and add the stretch', () => {
  const stopRoads = { pairs: loadedStopRoads.pairs };
  const placesWithStopRoads = Object.assign({}, places, { stopRoads: stopRoads.pairs || {} });

  function roadBetween(state, idA, idB) {
    return (state.activeRoads || []).find((zone) => (
      (zone.roadFrom === idA && zone.roadTo === idB) || (zone.roadFrom === idB && zone.roadTo === idA)
    )) || null;
  }

  it('draws the Chernookovo–Istopki road for the 2 Jan 16:46 mixed FPV and stop post', () => {
    const text = 'ФПВ на волокне в сторону Чернооково.... Стоп Движение!!!!! в направлении Истопок.....';
    const state = parser.parsePosts([
      { id: 'live-1646', text, createdAt: '2027-01-02T13:46:31.881Z' }
    ], placesWithStopRoads, { now: '2027-01-02T13:47:00.000Z' });
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.activeZones.some((z) => z.placeId === 'chernookovo' && z.level === 'high'), true);
    assert.equal(state.activeZones.some((z) => z.placeId === 'istopki' && z.level === 'medium'), true);
    const road = roadBetween(state, 'chernookovo', 'istopki');
    assert.ok(road);
    assert.equal(road.level, 'high');
    assert.equal(road.roadFallback, false);
    assert.ok(road.roadPath.length >= 2);
  });

  it('draws the Novy Ropsk–Sachkovichi road for the 2 Jan 17:05 direction post', () => {
    const text = 'Внимание!!!! ФПВ направление Новый Ропск-Сачковичи!!! Быть предельно внимательными!!!!';
    const state = parser.parsePosts([
      { id: 'live-1705', text, createdAt: '2027-01-02T14:05:37.569Z' }
    ], placesWithStopRoads, { now: '2027-01-02T14:06:00.000Z' });
    assert.equal(state.feedItems[0].kind, 'fpv');
    assert.equal(state.activeZones.some((z) => z.placeId === 'novy-ropsk' && z.level === 'high'), true);
    assert.equal(state.activeZones.some((z) => z.placeId === 'sachkovichi' && z.level === 'high'), true);
    const road = roadBetween(state, 'novy-ropsk', 'sachkovichi');
    assert.ok(road);
    assert.equal(road.level, 'high');
    assert.equal(road.roadFallback, false);
    assert.ok(road.roadPath.length >= 2);
  });

  it('joins «По дороге от ропска» to the previous Sachkovichi FPV and draws that road', () => {
    const state = parser.parsePosts([
      { id: 'sach-1', text: 'Фпв подходит к сачковичамм', createdAt: '2026-12-30T20:42:00.000Z' },
      { id: 'ropsk-2', text: 'По дороге от ропска', createdAt: '2026-12-30T20:42:09.000Z' }
    ], placesWithStopRoads, { now: '2026-12-30T20:43:00.000Z' });
    assert.equal(state.feedItems.find((item) => item.id === 'ropsk-2').kind, 'fpv');
    assert.equal(state.activeZones.some((z) => z.placeId === 'sachkovichi'), true);
    assert.equal(state.activeZones.some((z) => z.placeId === 'ropsk'), true);
    const road = roadBetween(state, 'ropsk', 'sachkovichi');
    assert.ok(road);
    assert.equal(road.level, 'high');
    assert.equal(road.roadFallback, false);
    assert.ok(road.roadPath.length >= 2);

    const alone = parser.parsePosts([
      { id: 'ropsk-alone', text: 'По дороге от ропска', createdAt: '2026-12-30T20:42:09.000Z' }
    ], placesWithStopRoads, { now: '2026-12-30T20:43:00.000Z' });
    assert.equal(alone.activeRoads.length, 0);
    assert.equal(alone.activeZones.some((z) => z.placeId === 'ropsk'), true);

    const laterStop = parser.parsePosts([
      { id: 'dir-pair', text: 'Внимание!!!! ФПВ направление Новый Ропск-Сачковичи!!!', createdAt: '2027-01-02T14:05:37.569Z' },
      { id: 'stop-one', text: 'Внимание СТОП ДВИЖЕНИЕ в направлении Сачковичи!!!!!', createdAt: '2027-01-02T14:11:51.555Z' }
    ], placesWithStopRoads, { now: '2027-01-02T14:12:00.000Z' });
    assert.equal(laterStop.activeRoads.length, 1);
    assert.equal(laterStop.activeRoads[0].level, 'high');
    assert.equal(laterStop.activeZones.some((z) => z.placeId === 'sachkovichi' && z.level === 'medium'), true);
  });

  it('draws Velikogayskiy–Pobozheevka with the stored route or the straight-line fallback', () => {
    const posts = [
      { id: 'ep-1', text: 'ФПВ в Климово', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'ep-2', text: 'Великогайский-побожеевка', createdAt: '2026-12-31T10:08:43.019Z' }
    ];
    const stored = parser.parsePosts(posts, placesWithStopRoads, { now: '2026-12-31T10:09:00.000Z' });
    assert.equal(stored.feedItems.find((item) => item.id === 'ep-2').kind, 'fpv');
    assert.equal(stored.activeZones.some((z) => z.placeId === 'velikogayskiy' && z.level === 'high'), true);
    assert.equal(stored.activeZones.some((z) => z.placeId === 'pobozheevka' && z.level === 'medium'), true);
    const storedRoad = roadBetween(stored, 'velikogayskiy', 'pobozheevka');
    assert.ok(storedRoad);
    assert.equal(storedRoad.roadFallback, false);
    assert.ok(storedRoad.roadPath.length > 2);

    const fallback = parser.parsePosts(posts, places, { now: '2026-12-31T10:09:00.000Z' });
    const fallbackRoad = roadBetween(fallback, 'velikogayskiy', 'pobozheevka');
    assert.ok(fallbackRoad);
    assert.equal(fallbackRoad.roadFallback, true);
    assert.equal(fallbackRoad.roadPath.length, 2);
  });

  it('still draws Chernookovo–Istopki for the stop-only pair and keeps the трасса alert distinct from a direction', () => {
    const stop = parser.parsePosts([
      { id: 'stop-pair', text: 'Чернооково, Истопки СТОП КОЛЕСА!', createdAt: '2026-12-30T12:00:00.000Z' }
    ], places, { now: '2026-12-30T12:01:00.000Z' });
    assert.equal(stop.feedItems[0].place, 'Чернооково — Истопки');
    assert.equal(stop.activeZones.every((z) => z.level === 'medium'), true);
    const stopRoad = roadBetween(stop, 'chernookovo', 'istopki');
    assert.ok(stopRoad);
    assert.equal(stopRoad.level, 'medium');
    assert.equal(stopRoad.roadId, 'chernookovo-istopki');

    const highway = parser.parsePosts([
      { id: 'hw', text: 'ТРАССА КЛИМОВО -ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!', createdAt: '2027-01-02T10:09:27.117Z' }
    ], placesWithStopRoads, { now: '2027-01-02T10:10:00.000Z' });
    assert.equal(highway.feedItems[0].place, 'Трасса Климово — Чуровичи');
    assert.equal(highway.activeZones.every((z) => z.level === 'medium'), true);
    assert.equal(highway.activeRoads[0].level, 'high');
  });
});

describe('матрица отбоя: фиксации, спокойствие и оговорки', () => {
  const FIX = ['фиксаций', 'фиксации', 'фиксация', 'фиксаци'];
  const DRONE = ['', 'ФПВ', 'фпв', 'FPV', 'дронам', 'БПЛА'];
  const PO = ['', 'по '];
  const NEG = ['нет', 'не наблюдается', 'не фиксируется', 'отсутствует'];
  const PREFIX = ['', 'На данный момент ', 'Пока ', 'Сейчас ', 'В данный момент ', 'По району ', 'По всем направлениям '];
  const TAIL = ['', '.', '.....', '!!!', '!'];

  function dronePart(drone, po) {
    if (!drone) return '';
    return (po + drone).trim();
  }

  function generatePositiveClearMatrix() {
    const out = [];
    PREFIX.forEach((prefix) => {
      FIX.forEach((fix) => {
        DRONE.forEach((drone) => {
          PO.forEach((po) => {
            if (!drone && po) return;
            NEG.forEach((neg) => {
              TAIL.forEach((tail) => {
                const mid = dronePart(drone, po);
                const orders = [
                  [fix, mid, neg],
                  [neg, fix, mid],
                  [drone, fix, neg],
                  [po.trim(), drone, fix, neg]
                ];
                orders.forEach((parts) => {
                  const text = (prefix + parts.filter(Boolean).join(' ') + tail).replace(/\s+/g, ' ').trim();
                  if (text) out.push(text);
                });
              });
            });
          });
        });
      });
    });
    [
      'По всем направлениям тихо',
      'тихо',
      'спокойно',
      'чисто',
      'обстановка спокойная',
      'небо чистое',
      'угрозы нет',
      'угроза миновала',
      'можно двигаться',
      'движение разрешено',
      'стоп колёса снят',
      'отбой стоп колёса',
      'Фиксации по ФПВ нет.....',
      'ФИКСАЦИИ ПО ФПВ НЕТ',
      'фиксации по фпв нет'
    ].forEach((text) => out.push(text));
    return Array.from(new Set(out));
  }

  const LOCAL_CLEAR = [
    'отбой по Сачковичам',
    'отбой по Крапивне',
    'в Сачковичах чисто',
    'в Крапивне чисто',
    'Сачковичи чисто',
    'Пока фиксации нет в Крапивне',
    'Фиксации по ФПВ нет в Сачковичах'
  ];

  const NEGATIVE_CLEAR = [
    'Н. Ропск и Крапивна в данный момент фиксаций нет, но имеется активность фпв на волокне, ограничить передвижение в этих направлениях',
    'Крапивна фиксаций нет, но имеется активность фпв',
    'Новый Ропск пока фиксации нет, ограничить передвижение',
    'фиксаций нет, но ФПВ на волокне в Крапивне',
    'фиксаций нет, будьте внимательны',
    'фиксаций нет, однако активность фпв',
    'фиксаций нет; ФПВ на волокне',
    'Отбой, но ограничить передвижение в сторону Нового Ропска',
    'По ФПВ в Крапивна сигнал пропал',
    'сигнал пропал',
    'нет связи',
    'не выходите',
    'нет возможности',
    'не передвигаться',
    'воды нет',
    'света нет',
    'ждун в Крапивне',
    'возможно села ждуном в Сачковичи',
    'ФПВ в Сачковичах',
    'угроза ФПВ'
  ];

  it('считает сгенерированные варианты «нет фиксаций» полным отбоем', () => {
    const matrix = generatePositiveClearMatrix();
    assert.ok(matrix.length > 500, 'матрица слишком короткая: ' + matrix.length);
    const failed = [];
    matrix.forEach((text) => {
      const kind = parser.threatTypeOf(text, { text }, places);
      if (kind !== 'all_clear') failed.push(text + ' -> ' + kind);
    });
    assert.deepEqual(failed, []);
  });

  it('считает «отбой по X» и «в X чисто» местным отбоем', () => {
    LOCAL_CLEAR.forEach((text) => {
      assert.equal(parser.threatTypeOf(text, { text }, places), 'all_clear_local', text);
    });
    assert.equal(parser.threatTypeOf('Сачковичи отбой', { text: 'Сачковичи отбой' }, places), 'all_clear');
  });

  it('не принимает угрозы, служебные отказы и оговорки за отбой', () => {
    NEGATIVE_CLEAR.forEach((text) => {
      const kind = parser.threatTypeOf(text, { text }, places);
      assert.notEqual(kind, 'all_clear', text + ' -> ' + kind);
      assert.notEqual(kind, 'all_clear_local', text + ' -> ' + kind);
    });
  });

  it('после живого поста «Фиксации по ФПВ нет» снимает все зоны', () => {
    const state = parser.parsePosts([
      { id: 'live-stop', text: 'Внимание СТОП ДВИЖЕНИЕ в направлении Сачковичи!!!!!', createdAt: '2027-01-02T14:11:51.555Z' },
      { id: 'live-clear', text: 'Фиксации по ФПВ нет.....', createdAt: '2027-01-02T18:31:30.022Z' }
    ], places, { now: '2027-01-02T18:32:14.911Z' });
    assert.equal(state.feedItems[0].kind, 'all_clear');
    assert.equal(state.feedItems[0].allClear, true);
    assert.equal(state.allClear, true);
    assert.equal(state.statusLevel, 'low');
    assert.equal(state.active.length, 0);
    assert.equal(state.districtThreats.length, 0);
  });
});

describe('флаг неразобранных сообщений', () => {
  function parseOne(text) {
    return parser.parsePosts([
      { id: 'u1', text, createdAt: '2027-01-02T12:00:00.000Z', link: 'https://max.ru/channel_eddsklim/test' }
    ], places, { now: '2027-01-02T12:01:00.000Z' }).feedItems[0];
  }

  it('не помечает короткие отбои, тире и служебные объявления', () => {
    ['Отбой', '-', 'Чисто', 'спокойно', 'На данный момент нет фиксаций ФПВ.'].forEach((text) => {
      const item = parseOne(text);
      assert.equal(item.unparsed, false, text);
      assert.deepEqual(item.unknownWords, [], text);
    });
    const notice = parseOne('‼️ОТКЛЮЧЕНИЕ ВОДЫ. В связи с порывом на водопроводе в с.Сачковичи приостановлена подача воды.');
    assert.equal(notice.infoNotice, true);
    assert.equal(notice.unparsed, false);
  });

  it('не помечает обычные угрозы с известными пунктами', () => {
    [
      'ФПВ в Сачковичах',
      'Внимание!!!! ФПВ направление Новый Ропск-Сачковичи!!! Быть предельно внимательными!!!!',
      'Внимание!!!! Проезд Чернооково-Брахлов закрыт!!!!! Возможно ждун!!!!',
      'Н. Ропск и Крапивна в данный момент фиксаций нет, но имеется активность фпв на волокне, ограничить передвижение в этих направлениях'
    ].forEach((text) => {
      const item = parseOne(text);
      assert.equal(item.unparsed, false, text + ' -> ' + (item.unknownWords || []).join(','));
    });
  });

  it('помечает угрозу без известного места и неизвестные топонимы', () => {
    const unknownDir = parseOne('ФПВ в сторону Неизвестново');
    assert.equal(unknownDir.unparsed, true);
    assert.equal(unknownDir.unknownWords.includes('неизвестново'), true);

    const fallbackInfo = parseOne('внимание дрон направление Неизвестново');
    assert.equal(fallbackInfo.kind, 'info');
    assert.equal(fallbackInfo.unparsed, true);
    assert.equal(fallbackInfo.unknownWords.includes('неизвестново'), true);

    const uav = parseOne('БПЛА над деревней Малиновкой');
    assert.equal(uav.kind, 'uav');
    assert.equal(uav.unparsed, true);
    assert.equal(uav.unknownWords.includes('малиновкой'), true);
    assert.equal(uav.unknownWords.includes('деревней'), false);
  });
});

describe('шарды дорог стоп-колеса', () => {
  it('собирает все пары из index.json и шардов', () => {
    assert.ok(loadedStopRoads.index.pairCount >= 1000);
    assert.equal(Object.keys(loadedStopRoads.pairs).length, loadedStopRoads.index.pairCount);
    assert.equal(loadedStopRoads.index.shards.includes('churovichi'), true);
    const shard = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'roads', 'churovichi.json'), 'utf8'));
    assert.ok(shard.pairs['churovichi|klimovo']);
    assert.equal(parser.stopRoadShardId('churovichi|klimovo'), 'churovichi');
  });

  it('по одному шарду восстанавливает точную дорогу Климово–Чуровичи', () => {
    const key = 'churovichi|klimovo';
    const shardId = parser.stopRoadShardId(key);
    const shard = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'roads', shardId + '.json'), 'utf8'));
    const partial = {};
    parser.mergeStopRoadPairs(partial, shard.pairs);
    const db = Object.assign({}, places, { stopRoads: partial });
    const state = parser.parsePosts([
      { id: 'hw-shard', text: 'ТРАССА КЛИМОВО -ЧУРОВИЧИ СТОП КОЛЕСА ФПВ НА ВОЛОКНЕ!!!!!', createdAt: '2027-01-02T10:09:27.117Z' }
    ], db, { now: '2027-01-02T10:10:00.000Z' });
    assert.equal(state.activeRoads.length, 1);
    assert.equal(state.activeRoads[0].roadFallback, false);
    assert.ok(state.activeRoads[0].roadPath.length >= 15);
    const needed = parser.collectStopRoadKeys(state);
    assert.equal(needed.includes(key), true);
  });

  it('без шарда рисует запасную прямую, а после подгрузки шарда — точный путь', () => {
    const posts = [
      { id: 'ep-1', text: 'ФПВ в Климово', createdAt: '2026-12-31T10:00:00.000Z' },
      { id: 'ep-2', text: 'Великогайский-побожеевка', createdAt: '2026-12-31T10:08:43.019Z' }
    ];
    const fallback = parser.parsePosts(posts, places, { now: '2026-12-31T10:09:00.000Z' });
    const fallbackRoad = (fallback.activeRoads || []).find((zone) => (
      (zone.roadFrom === 'velikogayskiy' && zone.roadTo === 'pobozheevka')
      || (zone.roadFrom === 'pobozheevka' && zone.roadTo === 'velikogayskiy')
    ));
    assert.ok(fallbackRoad);
    assert.equal(fallbackRoad.roadFallback, true);
    assert.equal(fallbackRoad.roadPath.length, 2);
    const key = parser.stopRoadPairKey('velikogayskiy', 'pobozheevka');
    const shardId = parser.stopRoadShardId(key);
    const shard = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'roads', shardId + '.json'), 'utf8'));
    assert.ok(shard.pairs[key]);
    const db = Object.assign({}, places, { stopRoads: {} });
    parser.mergeStopRoadPairs(db.stopRoads, shard.pairs);
    const exact = parser.parsePosts(posts, db, { now: '2026-12-31T10:09:00.000Z' });
    const exactRoad = (exact.activeRoads || []).find((zone) => (
      (zone.roadFrom === 'velikogayskiy' && zone.roadTo === 'pobozheevka')
      || (zone.roadFrom === 'pobozheevka' && zone.roadTo === 'velikogayskiy')
    ));
    assert.ok(exactRoad);
    assert.equal(exactRoad.roadFallback, false);
    assert.ok(exactRoad.roadPath.length > 2);
  });
});
