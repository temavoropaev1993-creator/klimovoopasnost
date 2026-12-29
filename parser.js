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
      .replace(/ж\s*\/\s*д/g, 'жд')
      .replace(/[_/\\|]+/g, ' ')
      .replace(/[—–−-]+/g, ' ')
      .replace(/[«»"'`]/g, ' ')
      .replace(/№/g, ' ')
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

  function hasUpperAbbr(original, abbr) {
    const re = new RegExp('(?:^|[^A-Za-zА-ЯЁа-яё0-9])' + escapeRegExp(abbr) + '(?:$|[^A-Za-zА-ЯЁа-яё0-9])');
    return re.test(String(original || ''));
  }

  function includesStem(hay, stem) {
    const s = normalizeText(stem);
    return s.length >= 4 && hay.includes(s);
  }

  function placesDb(db) {
    return db && Array.isArray(db.places) ? db : { places: [], roads: [], center: DEFAULT_CENTER, abbreviations: {} };
  }

  function isSettlementLike(place) {
    return place && (place.kind === 'settlement' || place.kind === 'direction' || place.kind === 'abbreviation');
  }

  function mentionsSachkovichi(text) {
    const hay = normalizeText(text);
    return /сачкович/.test(hay);
  }

  function matchPlaces(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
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
      const meta = abbr[key] || {};
      const matched = meta.uppercase ? hasUpperAbbr(original, key) : hasWord(hay, key);
      if (matched) {
        const place = data.places.find((p) => p.id === meta.id);
        add(place, 80 + key.length);
      }
    });

    if (/(?:^|[^a-zа-я0-9])жд(?:$|[^a-zа-я0-9])/.test(hay) || /вокзал/.test(hay)) {
      add(data.places.find((p) => p.id === 'zhd-vokzal'), 78);
    }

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

    const specificRopsk = found.some((item) => item.place.id === 'novy-ropsk' || item.place.id === 'stary-ropsk');
    if (specificRopsk) {
      const idx = found.findIndex((item) => item.place.id === 'ropsk');
      if (idx >= 0) {
        seen.delete('ropsk');
        found.splice(idx, 1);
      }
    }

    const oktMention = /октябрьск/.test(hay);
    if (oktMention) {
      const sach = mentionsSachkovichi(original);
      const streetId = sach ? 'oktyabrskaya-sachkovichi' : 'oktyabrskaya-klimovo';
      const otherId = sach ? 'oktyabrskaya-klimovo' : 'oktyabrskaya-sachkovichi';
      const street = data.places.find((p) => p.id === streetId);
      add(street, 90);
      const idx = found.findIndex((item) => item.place.id === otherId);
      if (idx >= 0) {
        seen.delete(otherId);
        found.splice(idx, 1);
      }
    }

    found.sort((a, b) => b.score - a.score);
    return found.map((item) => item.place);
  }

  function settlementMatches(matched) {
    const out = [];
    const seen = new Set();
    (matched || []).forEach((place) => {
      if (!isSettlementLike(place) || place.id === 'gg' || seen.has(place.id)) return;
      seen.add(place.id);
      out.push(place);
    });
    return out;
  }

  function roadConnects(road, idA, idB) {
    return road && ((road.from === idA && road.to === idB) || (road.from === idB && road.to === idA));
  }

  function findRoadByPair(idA, idB, db) {
    const roads = placesDb(db).roads || [];
    return roads.find((road) => roadConnects(road, idA, idB)) || null;
  }

  function findRoad(text, matchedPlaces, db) {
    const hay = normalizeText(text);
    const data = placesDb(db);
    const roads = data.roads || [];
    const settlements = settlementMatches(matchedPlaces);
    const ids = new Set(settlements.map((p) => p.id));
    const wantsCorridor = /(в сторону|направлени|коридор|трасс|дорог)/.test(hay);

    let best = null;
    let bestScore = 0;

    function consider(road, score) {
      if (road && score > bestScore) {
        bestScore = score;
        best = road;
      }
    }

    roads.forEach((road) => {
      (road.aliases || []).forEach((alias) => {
        const a = normalizeText(alias);
        if (a && hay.includes(a)) consider(road, 40 + a.length);
      });
    });

    if (settlements.length >= 2) {
      for (let i = 0; i < settlements.length; i += 1) {
        for (let j = i + 1; j < settlements.length; j += 1) {
          const road = findRoadByPair(settlements[i].id, settlements[j].id, data);
          if (!road) continue;
          let score = 100;
          if (settlements[i].id !== 'klimovo' && settlements[j].id !== 'klimovo') score += 20;
          if (wantsCorridor) score += 10;
          consider(road, score);
        }
      }
    }

    if (!best && settlements.length === 1 && wantsCorridor) {
      const only = settlements[0];
      if (only.id !== 'klimovo') {
        consider(findRoadByPair('klimovo', only.id, data), 70);
      }
    }

    if (!best && /(климово).*(сачкович)|(сачкович).*(климово)/.test(hay)) {
      consider(roads.find((r) => r.id === 'klimovo-sachkovichi') || findRoadByPair('klimovo', 'sachkovichi', data), 95);
    }
    if (!best && /(в сторону|направлени).*(чернооков|черноооков|ченооков)/.test(hay)) {
      consider(roads.find((r) => r.id === 'klimovo-chernookovo') || findRoadByPair('klimovo', 'chernookovo', data), 80);
    }
    if (!best && ids.size === 1 && wantsCorridor) {
      const only = settlements[0];
      if (only && only.id !== 'klimovo') consider(findRoadByPair('klimovo', only.id, data), 60);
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

  function hasOtboy(textNorm) {
    return /(?:^|[^а-я0-9])отбой(?:$|[^а-я0-9])/.test(textNorm) || textNorm === 'отбой';
  }

  function isFullAllClear(textNorm) {
    if (/ракетн/.test(textNorm)) return false;
    if (hasOtboy(textNorm)) return true;
    if (/фиксац\w* фпв нет/.test(textNorm)) return true;
    if (/на данный момент фиксац/.test(textNorm) && /нет/.test(textNorm)) return true;
    if (/без фиксац/.test(textNorm) && !hasNamedTarget(textNorm)) return true;
    return false;
  }

  function hasNamedTarget(textNorm) {
    return /(климово|сачкович|чернооков|ченооков|ропск|чурович|брахлов|сушан|любечан|юркович|хоромн|кириллов|истопк|могилев|плавн|солов|буда|куршанов|митьков|рудня|забрам|фоевич|шумилов|новозыбк|райпо|стадион|мираторг|октябрьск|школа|вокзал|военн|гг|нр|ср|вч|жд|пост)/.test(textNorm);
  }

  function isLocalAllClear(textNorm) {
    if (/ракетн/.test(textNorm)) return false;
    if (hasOtboy(textNorm)) return false;
    if (/без фиксац/.test(textNorm) && hasNamedTarget(textNorm)) return true;
    return false;
  }

  function isStopWheels(textNorm) {
    return /стоп\s*(колес|движен)/.test(textNorm);
  }

  function isZhdun(textNorm) {
    return /ждун/.test(textNorm);
  }

  function isAmbush(textNorm) {
    if (isZhdun(textNorm)) return true;
    const stopWheels = isStopWheels(textNorm);
    const corridor = /(в сторону|климово\s+\S+|направлени|трасс|дорог)/.test(textNorm);
    const flyingFpv = /фпв/.test(textNorm) && /(идет|идёт|летит|кружит|пропало|в районе|по )/.test(textNorm);
    if (stopWheels && corridor && !flyingFpv) return true;
    if (stopWheels && !/фпв/.test(textNorm) && !/бпла/.test(textNorm)) return true;
    return false;
  }

  function threatTypeOf(textNorm, post) {
    if (isForwardedRegional(post, textNorm)) return 'info';
    if (isCorrection(textNorm)) return 'correction';
    if (isFullAllClear(textNorm) || (hasOtboy(textNorm) && !/ракетн/.test(textNorm))) return 'all_clear';
    if (isLocalAllClear(textNorm)) return 'all_clear_local';
    if (isAmbush(textNorm)) return 'ambush';
    if (/бпла/.test(textNorm)) return 'uav';
    if (/фпв/.test(textNorm)) return 'fpv';
    if (isStopWheels(textNorm) || /уйти с улиц/.test(textNorm)) return 'fpv';
    return 'info';
  }

  function settlementRadius(place) {
    if (!place) return 800;
    if (place.radiusM) return place.radiusM;
    if (place.id === 'klimovo') return 2000;
    if (place.id === 'novozybkov') return 2500;
    if (place.kind === 'landmark' || place.kind === 'street') return 450;
    return 800;
  }

  function pickLocation(text, db, kind) {
    const matched = matchPlaces(text, db);
    const hay = normalizeText(text);
    const road = findRoad(text, matched, db);
    const landmarks = matched.filter((p) => p.kind === 'landmark' || p.kind === 'street');
    const settlements = settlementMatches(matched);
    const zhdun = isZhdun(hay);
    const stopWheels = isStopWheels(hay);
    const twoSettlements = settlements.length >= 2;
    const pairRoad = twoSettlements ? road : null;
    const towardOne = settlements.length === 1 && /(в сторону|направлени)/.test(hay);

    let highlight = 'threat_circle';
    let place = landmarks[0] || settlements[0] || null;
    let usedRoad = null;

    function destinationSettlement() {
      const directed = hay.match(/(?:от\s+[а-я0-9\- ]{2,40}\s+)?(?:в сторону|в направлении|направлении)\s+([а-я0-9\- ]{3,40})/);
      if (!directed) return settlements[0] || null;
      const tail = directed[1];
      const ranked = settlements.slice().sort((a, b) => normalizeText(b.name).length - normalizeText(a.name).length);
      return ranked.find((p) => {
        const aliases = [p.name].concat(p.aliases || []);
        return aliases.some((alias) => {
          const a = normalizeText(alias);
          return a.length >= 4 && (tail.includes(a) || hay.includes(a));
        });
      }) || settlements[0] || null;
    }

    if (twoSettlements && pairRoad) usedRoad = pairRoad;
    else if (road && (towardOne || /(трасс|дорог)/.test(hay))) usedRoad = road;

    if (kind === 'ambush' || zhdun || stopWheels) {
      if (usedRoad && (twoSettlements || towardOne || /(трасс|дорог)/.test(hay))) {
        const mid = midpoint(usedRoad.path);
        place = { id: usedRoad.id, name: usedRoad.name, lat: mid[0], lon: mid[1], kind: 'road' };
        highlight = 'road_dash';
      } else if (zhdun) {
        highlight = 'ambush_circle';
        place = landmarks[0] || settlements[0] || place;
      } else if (stopWheels && settlements.length === 1 && !landmarks[0]) {
        place = settlements[0];
        highlight = 'settlement_red';
      } else if (stopWheels && landmarks[0]) {
        place = landmarks[0];
        highlight = 'threat_circle';
      }
    } else if ((kind === 'fpv' || kind === 'uav') && /(в сторону|направлени)/.test(hay) && !landmarks[0]) {
      const dest = destinationSettlement();
      if (dest) place = dest;
    } else if (kind === 'all_clear_local' && usedRoad) {
      const mid = midpoint(usedRoad.path);
      place = { id: usedRoad.id, name: usedRoad.name, lat: mid[0], lon: mid[1], kind: 'road' };
    }

    const center = (db && db.center) || DEFAULT_CENTER;
    if (!place) place = { id: center.id, name: center.name, lat: center.lat, lon: center.lon, kind: 'settlement', radiusM: 2000 };

    const radius = highlight === 'settlement_red' || highlight === 'ambush_circle'
      ? settlementRadius(place.kind === 'road' ? (settlements[0] || place) : place)
      : (place.kind === 'landmark' || place.kind === 'street' ? 400 : 600);

    return { place, road: usedRoad, matched, highlight, radius };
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
      let kind = threatTypeOf(textNorm, post);
      const loc = pickLocation(text, db, kind === 'ambush' ? 'ambush' : kind);
      const createdAt = post && post.createdAt ? post.createdAt : '';
      const link = (post && post.link) || (post && post.forward && post.forward.postLink) || '';
      const source = post && post.isForward && post.forward && post.forward.channelTitle
        ? post.forward.channelTitle
        : 'Центр ЕДДС';

      if (kind === 'ambush' && loc.highlight === 'settlement_red') {
        kind = 'fpv';
      }

      const persistUntilClear = kind === 'ambush' || loc.highlight === 'settlement_red' || loc.highlight === 'road_dash';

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
        roadPath: loc.road && loc.highlight === 'road_dash' ? loc.road.path : (loc.highlight === 'road_dash' && loc.road ? loc.road.path : null),
        highlight: loc.highlight,
        radius: loc.radius,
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

      if (kind === 'fpv' && loc.highlight === 'settlement_red') {
        item.threatType = 'fpv';
        item.kind = 'fpv';
      }
      if (kind === 'ambush' && loc.highlight === 'road_dash' && loc.road) {
        item.roadId = loc.road.id;
        item.roadPath = loc.road.path;
      }
      if (kind === 'ambush' && loc.highlight === 'ambush_circle') {
        item.roadId = null;
        item.roadPath = null;
      }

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
          highlight: item.highlight,
          radius: item.radius,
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
          roadId: item.roadId,
          roadPath: item.roadPath,
          highlight: item.highlight,
          radius: item.radius,
          level: 'high',
          text: item.text,
          createdAt,
          url: item.url,
          untilClear: persistUntilClear
        });
      }

      feedChrono.push(item);
    });

    const activeZones = active.filter((z) => z.kind !== 'ambush' || !z.roadPath);
    const activeRoads = active.filter((z) => (z.kind === 'ambush' || z.highlight === 'road_dash') && z.roadPath && z.roadPath.length >= 2);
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
