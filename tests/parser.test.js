'use strict';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const proxy = require('../proxy/index.js');
const parser = require('../parser.js');
const places = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'klimovo-places.json'), 'utf8'));
const fixtureHtml = fs.readFileSync(path.join(__dirname, 'fixtures', 'channel-eddsklim.html'), 'utf8');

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
    expectKind: 'ambush'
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
    assert.ok(beforeClear.active.some((z) => z.threatType === 'ambush' && z.roadId === 'klimovo-sachkovichi'));
    assert.ok(beforeClear.active.some((z) => /мираторг/i.test(z.place)));
    assert.equal(beforeClear.active.some((z) => /стадион/i.test(z.place)), false);

    const afterLocal = parser.parsePosts(sequence, places);
    assert.equal(afterLocal.active.some((z) => z.roadId === 'klimovo-sachkovichi' || /сачкович/i.test(z.place) && z.kind === 'ambush'), false);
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
