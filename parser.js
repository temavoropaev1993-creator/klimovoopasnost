(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KlimovoParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const DEFAULT_CENTER = { id: 'klimovo', name: 'рп. Климово', lat: 52.379054, lon: 32.197143 };

  function normalizeText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[_/\\|]+/g, ' ')
      .replace(/[—–−-]+/g, ' ')
      .replace(/[«»"'`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function hasWord(hay, word) {
    const w = normalizeText(word);
    if (!w) return false;
    const re = new RegExp('(?:^|[^a-zа-я0-9])' + escapeRegExp(w) + '(?:$|[^a-zа-я0-9])', 'i');
    return re.test(hay);
  }

  function includesStem(hay, stem) {
    const s = normalizeText(stem);
    return s.length >= 4 && hay.includes(s);
  }

  function placesDb(db) {
    return db && Array.isArray(db.places) ? db : { places: [], roads: [], center: DEFAULT_CENTER, abbreviations: {} };
  }

  function matchPlaces(text, db) {
    const hay = normalizeText(text);
    const found = [];
    const seen = new Set();
    const data = placesDb(db);

    function add(place, score) {
      if (!place || seen.has(place.id)) return;
      seen.add(place.id);
      found.push({ place, score });
    }

    const abbr = data.abbreviations || {};
    Object.keys(abbr).forEach((key) => {
      if (hasWord(hay, key)) {
        const id = abbr[key] && abbr[key].id;
        const place = data.places.find((p) => p.id === id);
        add(place, 80 + key.length);
      }
    });

    data.places.forEach((place) => {
      const aliases = place.aliases || [];
      aliases.forEach((alias) => {
        const a = normalizeText(alias);
        if (!a) return;
        if (a.length <= 3) {
          if (hasWord(hay, a)) add(place, 70 + a.length);
        } else if (hay.includes(a)) {
          add(place, 50 + a.length);
        }
      });
      (place.stems || []).forEach((stem) => {
        if (includesStem(hay, stem)) add(place, 20 + normalizeText(stem).length);
      });
    });

    found.sort((a, b) => b.score - a.score);
    return found.map((item) => item.place);
  }

  function findRoad(text, matchedPlaces, db) {
    const hay = normalizeText(text);
    const data = placesDb(db);
    const roads = data.roads || [];
    const ids = new Set(matchedPlaces.map((p) => p.id));

    let best = null;
    let bestScore = 0;
    roads.forEach((road) => {
      let score = 0;
      (road.aliases || []).forEach((alias) => {
        const a = normalizeText(alias);
        if (a && hay.includes(a)) score = Math.max(score, 40 + a.length);
      });
      if (ids.has(road.from) && ids.has(road.to)) score = Math.max(score, 90);
      if ((ids.has(road.to) || ids.has(road.from)) && /(в сторону|направлени|коридор|трасс|дорог)/.test(hay)) {
        score = Math.max(score, 60);
      }
      if (score > bestScore) {
        bestScore = score;
        best = road;
      }
    });

    if (!best && /(климово).*(сачкович)|(сачкович).*(климово)/.test(hay)) {
      best = roads.find((r) => r.id === 'klimovo-sachkovichi') || null;
    }
    if (!best && /(в сторону|направлени).*(чернооков|черноооков)/.test(hay)) {
      best = roads.find((r) => r.id === 'klimovo-chernookovo') || null;
    }
    return best;
  }

  function midpoint(path) {
    if (!Array.isArray(path) || !path.length) return null;
    return path[Math.floor(path.length / 2)];
  }

  function isForwardedRegional(post, textNorm) {
    if (post && post.isForward) return true;
    if (post && post.forward && post.forward.channelTitle) return true;
    if (/мчс брянск/.test(textNorm)) return true;
    if (/ракетн/.test(textNorm) && /брянск/.test(textNorm)) return true;
    return false;
  }

  function isCorrection(textNorm) {
    return /^отставить(?:$|[^а-я0-9])/.test(textNorm) || /(?:^|[^а-я0-9])отставить(?:$|[^а-я0-9])/.test(textNorm);
  }

  function isFullAllClear(textNorm) {
    if (/ракетн/.test(textNorm)) return false;
    if (/^отбой(?:$|[^а-я0-9])/.test(textNorm) || textNorm === 'отбой') return true;
    if (/фиксац\w* фпв нет/.test(textNorm)) return true;
    if (/на данный момент фиксац/.test(textNorm) && /нет/.test(textNorm)) return true;
    if (/без фиксац/.test(textNorm) && !hasNamedTarget(textNorm)) return true;
    return false;
  }

  function hasNamedTarget(textNorm) {
    return /(климово|сачкович|чернооков|ропск|чурович|брахлов|сушан|любечан|юркович|хоромн|кириллов|истопк|могилев|плавн|солов|буда|куршанов|митьков|рудня|забрам|фоевич|шумилов|новозыбк|райпо|стадион|мираторг|октябрьск|школа|гг|нр|ср)/.test(textNorm);
  }

  function isLocalAllClear(textNorm) {
    if (/ракетн/.test(textNorm)) return false;
    if (/без фиксац/.test(textNorm) && hasNamedTarget(textNorm)) return true;
    if (/отбой/.test(textNorm) && hasNamedTarget(textNorm) && !/^отбой\b/.test(textNorm)) return true;
    return false;
  }

  function isAmbush(textNorm) {
    if (/ждун/.test(textNorm)) return true;
    const stopWheels = /стоп\s*колес/.test(textNorm);
    const corridor = /(в сторону|климово\s+\S+|направлени)/.test(textNorm);
    const flyingFpv = /фпв/.test(textNorm) && /(идет|идёт|летит|кружит|пропало|в районе|по )/.test(textNorm);
    if (stopWheels && corridor && !flyingFpv) return true;
    if (stopWheels && !/фпв/.test(textNorm) && !/бпла/.test(textNorm)) return true;
    return false;
  }

  function threatTypeOf(textNorm, post) {
    if (isForwardedRegional(post, textNorm)) return 'info';
    if (isCorrection(textNorm)) return 'correction';
    if (isLocalAllClear(textNorm)) return 'all_clear_local';
    if (isFullAllClear(textNorm) || (/^отбой(?:$|[^а-я0-9!])/.test(textNorm) && !/ракетн/.test(textNorm))) return 'all_clear';
    if (isAmbush(textNorm)) return 'ambush';
    if (/бпла/.test(textNorm)) return 'uav';
    if (/фпв/.test(textNorm)) return 'fpv';
    if (/стоп\s*колес|уйти с улиц/.test(textNorm)) return 'fpv';
    return 'info';
  }

  function pickLocation(text, db, kind) {
    const matched = matchPlaces(text, db);
    const road = findRoad(text, matched, db);
    const landmarks = matched.filter((p) => p.kind === 'landmark' || p.kind === 'street');
    const settlements = matched.filter((p) => p.kind === 'settlement' || p.kind === 'abbreviation' || p.kind === 'direction');

    let place = landmarks[0] || settlements[0] || null;
    if (kind === 'ambush' && road) {
      place = { id: road.id, name: road.name, lat: midpoint(road.path)[0], lon: midpoint(road.path)[1], kind: 'road' };
    } else if (!place && road) {
      const mid = midpoint(road.path);
      place = { id: road.id, name: road.name, lat: mid[0], lon: mid[1], kind: 'road' };
    }

    const center = (db && db.center) || DEFAULT_CENTER;
    if (!place) place = { id: center.id, name: center.name, lat: center.lat, lon: center.lon, kind: 'settlement' };

    return { place, road, matched };
  }

  function formatPostTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function zoneKey(item) {
    return [item.kind, item.placeId || '', item.roadId || '', item.lat, item.lon].join(':');
  }

  function parsePosts(posts, db) {
    const list = Array.isArray(posts) ? posts.slice() : [];
    list.sort((a, b) => {
      const ta = Date.parse(a && a.createdAt) || 0;
      const tb = Date.parse(b && b.createdAt) || 0;
      if (ta !== tb) return ta - tb;
      return String(a && a.id || '').localeCompare(String(b && b.id || ''));
    });

    const active = [];
    const feedChrono = [];
    let lastClearAt = null;
    let lastCorrectionTarget = null;

    function clearAll() {
      active.length = 0;
    }

    function clearLocal(parsed) {
      const names = new Set();
      if (parsed.place) names.add(parsed.place);
      (parsed.clearPlaces || []).forEach((n) => names.add(n));
      for (let i = active.length - 1; i >= 0; i -= 1) {
        const z = active[i];
        const samePlace = names.has(z.place);
        const sameRoad = parsed.roadId && z.roadId === parsed.roadId;
        const sameId = parsed.placeId && z.placeId === parsed.placeId;
        if (samePlace || sameRoad || sameId) active.splice(i, 1);
      }
    }

    list.forEach((post) => {
      const text = post && post.text != null ? String(post.text) : '';
      const textNorm = normalizeText(text);
      const kind = threatTypeOf(textNorm, post);
      const loc = pickLocation(text, db, kind === 'ambush' ? 'ambush' : kind);
      const createdAt = post && post.createdAt ? post.createdAt : '';
      const link = (post && post.link) || (post && post.forward && post.forward.postLink) || '';
      const source = post && post.isForward && post.forward && post.forward.channelTitle
        ? post.forward.channelTitle
        : 'Центр ЕДДС';

      const item = {
        id: post && post.id != null ? String(post.id) : '',
        kind,
        threatType: kind === 'all_clear' || kind === 'all_clear_local' ? 'clear' : (kind === 'correction' ? 'fpv' : (kind === 'info' ? 'info' : kind)),
        text,
        place: loc.place.name,
        placeId: loc.place.id,
        lat: loc.place.lat,
        lon: loc.place.lon,
        roadId: loc.road ? loc.road.id : null,
        roadPath: loc.road ? loc.road.path : null,
        createdAt,
        time: formatPostTime(createdAt),
        source,
        url: link,
        isForward: !!(post && post.isForward),
        allClear: kind === 'all_clear',
        localClear: kind === 'all_clear_local',
        level: kind === 'all_clear' || kind === 'all_clear_local' ? 'low' : (kind === 'info' ? 'low' : 'high'),
        feedOnly: kind === 'info'
      };

      if (kind === 'info' && post && post.forward && post.forward.channelTitle) {
        item.place = post.forward.channelTitle;
      }

      if (kind === 'all_clear') {
        clearAll();
        lastClearAt = createdAt;
        lastCorrectionTarget = null;
      } else if (kind === 'all_clear_local') {
        item.clearPlaces = [loc.place.name];
        if (loc.road) item.clearPlaces.push(loc.road.name);
        loc.matched.forEach((p) => item.clearPlaces.push(p.name));
        clearLocal(item);
      } else if (kind === 'correction') {
        if (active.length) {
          const prev = active[active.length - 1];
          lastCorrectionTarget = prev.place;
          active.pop();
        }
        item.replacesPlace = lastCorrectionTarget;
        item.kind = 'fpv';
        item.threatType = 'fpv';
        item.level = 'high';
        item.feedOnly = false;
        active.push({
          id: item.id,
          kind: 'fpv',
          threatType: 'fpv',
          place: item.place,
          placeId: item.placeId,
          lat: item.lat,
          lon: item.lon,
          roadId: item.roadId,
          roadPath: item.roadPath,
          level: 'high',
          text: item.text,
          createdAt,
          url: item.url,
          untilClear: false
        });
      } else if (kind === 'fpv' || kind === 'uav' || kind === 'ambush') {
        active.push({
          id: item.id,
          kind,
          threatType: kind,
          place: item.place,
          placeId: item.placeId,
          lat: item.lat,
          lon: item.lon,
          roadId: kind === 'ambush' ? item.roadId : (item.roadId && loc.place.kind === 'road' ? item.roadId : item.roadId),
          roadPath: kind === 'ambush' ? item.roadPath : item.roadPath,
          level: 'high',
          text: item.text,
          createdAt,
          url: item.url,
          untilClear: kind === 'ambush'
        });
      }

      feedChrono.push(item);
    });

    const activeZones = active.filter((z) => z.kind !== 'ambush' || !z.roadPath);
    const activeRoads = active.filter((z) => z.kind === 'ambush' && z.roadPath && z.roadPath.length >= 2);
    const allClear = active.length === 0;
    const statusLevel = allClear ? 'low' : 'high';

    return {
      activeZones,
      activeRoads,
      allClear,
      lastClearAt,
      feedItems: feedChrono.slice().reverse(),
      statusLevel,
      active
    };
  }

  function parseFeed(payload, db) {
    const posts = payload && Array.isArray(payload.posts) ? payload.posts : [];
    const state = parsePosts(posts, db);
    state.channel = payload && payload.channel ? payload.channel : null;
    state.fetchedAt = payload && payload.fetchedAt ? payload.fetchedAt : null;
    state.source = payload && payload.source ? payload.source : null;
    return state;
  }

  return {
    normalizeText,
    matchPlaces,
    findRoad,
    parsePosts,
    parseFeed,
    threatTypeOf: function (text, post) { return threatTypeOf(normalizeText(text), post || {}); }
  };
});
