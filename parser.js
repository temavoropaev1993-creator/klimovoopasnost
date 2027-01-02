(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.KlimovoParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function () {
  'use strict';

  const DEFAULT_CENTER = { id: 'klimovo', name: 'рп. Климово', lat: 52.379054, lon: 32.197143 };
  const LIVE_FPV_TTL_MS = 60 * 60 * 1000;
  const AMBUSH_TTL_MS = 5 * 60 * 60 * 1000;
  const MISSILE_TTL_MS = 2 * 60 * 60 * 1000;
  const DISTRICT_UNKNOWN_PLACE = 'Климовский район';
  // Bare «вышка/вышки/вышек/вышке/вышку» maps here. Change this id to retarget.
  const BARE_VYSHKA_PLACE_ID = 'vyshki-svetofor';

  function normalizeText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/ж\s*\/\s*д/g, 'жд')
      .replace(/[_/\\|]+/g, ' ')
      .replace(/[—–−-]+/g, ' ')
      .replace(/\.+/g, ' ')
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

  function settlementNeedles(place) {
    const names = [place && place.name].concat((place && place.aliases) || []).concat((place && place.stems) || []);
    return names.map((item) => normalizeText(item)).filter((item) => item.length >= 4);
  }

  function suppressShadowedSettlements(found, hay, seen) {
    const items = found.filter((item) => isSettlementLike(item.place) && item.place.id !== 'gg');
    const drop = new Set();
    items.forEach((itemA) => {
      const needlesA = settlementNeedles(itemA.place).filter((needle) => hay.includes(needle));
      if (!needlesA.length) return;
      items.forEach((itemB) => {
        if (itemA.place.id === itemB.place.id) return;
        const needlesB = settlementNeedles(itemB.place).filter((needle) => hay.includes(needle));
        if (!needlesB.length) return;
        const shadowed = needlesA.every((needleA) => needlesB.some((needleB) => needleB.length > needleA.length && needleB.includes(needleA)));
        if (shadowed) drop.add(itemA.place.id);
      });
    });
    if (!drop.size) return;
    for (let i = found.length - 1; i >= 0; i -= 1) {
      if (drop.has(found[i].place.id)) {
        seen.delete(found[i].place.id);
        found.splice(i, 1);
      }
    }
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
      if (!meta.id || meta.alert) return;
      const matched = meta.uppercase ? hasUpperAbbr(original, key) : hasWord(hay, key);
      if (matched) {
        const place = data.places.find((p) => p.id === meta.id);
        add(place, 80 + key.length);
      }
    });

    if (/(?:^|[^a-zа-я0-9])жд(?:$|[^a-zа-я0-9])/.test(hay) || /вокзал/.test(hay)) {
      add(data.places.find((p) => p.id === 'zhd-vokzal'), 78);
    }

    matchSpecialLandmarks(hay, data, add);

    data.places.forEach((place) => {
      const wholeWord = !!place.wholeWord;
      const aliases = place.aliases || [];
      aliases.forEach((alias) => {
        const a = normalizeText(alias);
        if (!a) return;
        if (wholeWord || a.length <= 3 || a === 'с ропск') {
          if (hasWord(hay, a)) add(place, 70 + a.length);
        } else if (hay.includes(a)) {
          add(place, 50 + a.length);
        }
      });
      (place.stems || []).forEach((stem) => {
        const s = normalizeText(stem);
        if (!s) return;
        if (wholeWord) {
          if (s.length >= 3 && hasWord(hay, s)) add(place, 20 + s.length);
        } else if (includesStem(hay, stem)) {
          add(place, 20 + s.length);
        }
      });
    });

    suppressShadowedSettlements(found, hay, seen);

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

    const mentionsStadium = /стадион/.test(hay);
    if (mentionsStadium) {
      const towerIdx = found.findIndex((item) => item.place.id === BARE_VYSHKA_PLACE_ID);
      if (towerIdx >= 0 && !/светофор|светофот/.test(hay)) {
        seen.delete(BARE_VYSHKA_PLACE_ID);
        found.splice(towerIdx, 1);
      }
    }

    found.sort((a, b) => b.score - a.score);
    return found.map((item) => item.place);
  }

  function detectSchoolNumber(hay) {
    const text = String(hay || '');
    let m = text.match(/(?:^|[^0-9а-я])(?:сош\s+)?школ[а-я]*\s+(?:номер\s+)?([123])(?:$|[^0-9])/);
    if (m) return m[1];
    m = text.match(/(?:^|[^0-9а-я])([123])\s*(?:я|й|ой|ая|ою|ую|ого|ому|ым|ом|им|ем|ей)?\s*школ/);
    if (m) return m[1];
    if (/(?:^|[^а-я])перв[а-я]*\s+школ/.test(text)) return '1';
    if (/(?:^|[^а-я])втор[а-я]*\s+школ/.test(text)) return '2';
    if (/(?:^|[^а-я])трет[а-я]*\s+школ/.test(text)) return '3';
    m = text.match(/(?:^|[^а-я0-9])сош\s*(?:номер\s+)?([123])(?:$|[^0-9])/);
    if (m) return m[1];
    return null;
  }

  function matchSpecialLandmarks(hay, data, add) {
    const schoolNum = detectSchoolNumber(hay);
    if (schoolNum) add(data.places.find((p) => p.id === 'school-' + schoolNum), 96);

    if (/стадион/.test(hay)) add(data.places.find((p) => p.id === 'stadium'), 90);

    if (hasWord(hay, 'дк') || /(?:^|[^а-я])дом[а-я]*\s+культур/.test(hay)) {
      add(data.places.find((p) => p.id === 'dk'), 90);
    }
    if (hasWord(hay, 'црб')) add(data.places.find((p) => p.id === 'crb'), 90);

    const mentionsStadium = /стадион/.test(hay);
    if (/светофор|светофот/.test(hay)) {
      add(data.places.find((p) => p.id === 'vyshki-svetofor'), 92);
    }
    if (!mentionsStadium && /(?:^|[^а-я0-9])выш(?:ка|ки|ек|ке|ку|кой|ками|ках|кам)(?:$|[^а-я0-9])/.test(hay)) {
      add(data.places.find((p) => p.id === BARE_VYSHKA_PLACE_ID), 88);
    }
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

  function settlementNeedlesLong(place) {
    return [place && place.name].concat((place && place.aliases) || []).concat((place && place.stems) || [])
      .map((item) => normalizeText(item))
      .filter((item) => item.length >= 4);
  }

  function earliestSettlementInFragment(fragment, settlements) {
    const hay = normalizeText(fragment);
    if (!hay) return null;
    let best = null;
    let bestIdx = Infinity;
    let bestLen = 0;
    (settlements || []).forEach((place) => {
      settlementNeedlesLong(place).forEach((needle) => {
        const idx = hay.indexOf(needle);
        if (idx < 0) return;
        if (needle === 'с ропск') {
          const before = idx === 0 ? '' : hay.charAt(idx - 1);
          const after = hay.charAt(idx + needle.length);
          if (before && /[a-zа-я0-9]/.test(before)) return;
          if (after && /[a-zа-я0-9]/.test(after)) return;
        }
        if (idx < bestIdx || (idx === bestIdx && needle.length > bestLen)) {
          best = place;
          bestIdx = idx;
          bestLen = needle.length;
        }
      });
    });
    return best;
  }

  function firstSettlementAfter(hay, prefixRe, settlements, minIndex) {
    const source = String(hay || '');
    const re = prefixRe.global ? prefixRe : new RegExp(prefixRe.source, prefixRe.flags + (prefixRe.ignoreCase ? '' : ''));
    const scan = new RegExp(prefixRe.source, 'g');
    let m;
    while ((m = scan.exec(source))) {
      if (minIndex != null && m.index < minIndex) continue;
      const found = earliestSettlementInFragment(source.slice(m.index + m[0].length, m.index + m[0].length + 48), settlements);
      if (found) return { place: found, index: m.index };
    }
    return null;
  }

  function directedFlight(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    const matched = matchPlaces(original, db);
    const settlements = settlementMatches(matched);
    const originHit = firstSettlementAfter(hay, /(?:со\s+сторон[а-я]*|со\s+стор)\s+/, settlements)
      || firstSettlementAfter(hay, /(?:^|[^а-я0-9])от\s+/, settlements)
      || firstSettlementAfter(hay, /(?:^|[^а-я0-9])из\s+/, settlements)
      || firstSettlementAfter(hay, /(?:^|[^а-я0-9])с\s+/, settlements);
    let origin = originHit ? originHit.place : null;
    const destHit = firstSettlementAfter(hay, /(?:в\s+сторону|в\s+направлени[а-я]*|направлени[а-я]*)\s+/, settlements);
    let dest = destHit ? destHit.place : null;
    if (!dest && origin) {
      const afterOrigin = originHit ? originHit.index : 0;
      const toward = firstSettlementAfter(
        hay,
        /(?:^|[^а-я0-9])(?:на|к|в)\s+/,
        settlements.filter((p) => p.id !== origin.id),
        afterOrigin
      );
      dest = toward ? toward.place : null;
    }
    if (!dest) {
      const incoming = hay.match(/(?:^|[^а-я0-9])на\s+([а-я0-9\-]{3,40})\s+(?:идет|летит)(?:$|[^а-я0-9])/);
      if (incoming) dest = earliestSettlementInFragment(incoming[1], settlements);
    }
    if (!dest) {
      const moving = firstSettlementAfter(hay, /(?:идет|летит|движется)\s+(?:на|к|в)\s+/, settlements);
      dest = moving ? moving.place : null;
    }
    const arrowSrc = original.toLowerCase().replace(/ё/g, 'е');
    const arrow = arrowSrc.match(/(.{2,40}?)\s*(?:→|->|=>|⇒)\s*(.{2,40})/)
      || hay.match(/(.{2,40}?)\s*>\s*(.{2,40})/);
    if (arrow) {
      origin = origin || earliestSettlementInFragment(arrow[1], settlements);
      dest = dest || earliestSettlementInFragment(arrow[2], settlements);
    }
    if (origin && dest && origin.id === dest.id) dest = null;
    const movement = isDirectedIncoming(hay) || /(идет|летит|движ|сторон|направлен)/.test(hay) || /→|->|=>|⇒/.test(original) || /(?:^|\s)>(?:\s|$)/.test(hay);
    return {
      origin: origin,
      dest: dest,
      originOnly: !!(origin && !dest),
      destOnly: !!(!origin && dest && movement),
      pair: !!(origin && dest && origin.id !== dest.id)
    };
  }

  function roadConnects(road, idA, idB) {
    return road && ((road.from === idA && road.to === idB) || (road.from === idB && road.to === idA));
  }

  function findRoadByPair(idA, idB, db) {
    const roads = placesDb(db).roads || [];
    return roads.find((road) => roadConnects(road, idA, idB)) || null;
  }

  function stopRoadPairKey(idA, idB) {
    return [String(idA || ''), String(idB || '')].sort().join('|');
  }

  function decodePolyline5(encoded) {
    const str = String(encoded || '');
    const path = [];
    let index = 0;
    let lat = 0;
    let lon = 0;
    function nextDelta() {
      let result = 0;
      let shift = 0;
      let byte = 0;
      do {
        byte = str.charCodeAt(index) - 63;
        index += 1;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && index <= str.length);
      return (result & 1) ? ~(result >> 1) : (result >> 1);
    }
    while (index < str.length) {
      lat += nextDelta();
      lon += nextDelta();
      path.push([lat / 1e5, lon / 1e5]);
    }
    return path;
  }

  function decodeStopRoadPath(value) {
    if (Array.isArray(value) && value.length >= 2) return value;
    if (typeof value === 'string' && value) {
      const path = decodePolyline5(value);
      return path.length >= 2 ? path : null;
    }
    return null;
  }

  function settlementsInWrittenOrder(text, settlements, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    const data = placesDb(db);
    const abbr = data.abbreviations || {};
    function firstIndex(place) {
      let best = Infinity;
      const needles = [place && place.name].concat((place && place.aliases) || []).concat((place && place.stems) || []);
      Object.keys(abbr).forEach((key) => {
        if (abbr[key] && abbr[key].id === place.id) needles.push(key);
      });
      needles.forEach((needle) => {
        const n = normalizeText(needle);
        if (!n) return;
        const idx = hay.indexOf(n);
        if (idx >= 0 && idx < best) best = idx;
      });
      return best;
    }
    return (settlements || []).slice().sort((a, b) => {
      const ia = firstIndex(a);
      const ib = firstIndex(b);
      if (ia !== ib) return ia - ib;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  function resolveStopRoad(fromPlace, toPlace, db) {
    if (!fromPlace || !toPlace || fromPlace.id === toPlace.id) return null;
    const data = placesDb(db);
    const known = findRoadByPair(fromPlace.id, toPlace.id, data);
    const key = stopRoadPairKey(fromPlace.id, toPlace.id);
    const stored = decodeStopRoadPath(data.stopRoads && data.stopRoads[key]);
    if (stored) {
      return {
        id: (known && known.id) || ('stop-' + key.replace('|', '-')),
        name: (known && known.name) || (fromPlace.name + ' — ' + toPlace.name),
        path: stored,
        from: fromPlace.id,
        to: toPlace.id,
        fallback: false
      };
    }
    if (known && Array.isArray(known.path) && known.path.length >= 2) {
      return {
        id: known.id,
        name: known.name || (fromPlace.name + ' — ' + toPlace.name),
        path: known.path,
        from: fromPlace.id,
        to: toPlace.id,
        fallback: false
      };
    }
    if (fromPlace.lat == null || fromPlace.lon == null || toPlace.lat == null || toPlace.lon == null) return null;
    return {
      id: 'stop-' + key.replace('|', '-'),
      name: fromPlace.name + ' — ' + toPlace.name,
      path: [[fromPlace.lat, fromPlace.lon], [toPlace.lat, toPlace.lon]],
      from: fromPlace.id,
      to: toPlace.id,
      fallback: true
    };
  }

  function zoneFromStopRoad(road, level) {
    const zone = zoneFromRoad({
      id: road.id,
      name: road.name,
      path: road.path
    }, 'fpv_road', level || 'medium');
    zone.roadFrom = road.from;
    zone.roadTo = road.to;
    zone.roadFallback = !!road.fallback;
    return zone;
  }

  function hyphenatedPairScore(original, placeA, placeB) {
    const raw = String(original || '').toLowerCase().replace(/ё/g, 'е');
    const namesA = [placeA.name].concat(placeA.aliases || []).map((s) => normalizeText(s)).filter((s) => s.length >= 4);
    const namesB = [placeB.name].concat(placeB.aliases || []).map((s) => normalizeText(s)).filter((s) => s.length >= 4);
    for (let i = 0; i < namesA.length; i += 1) {
      for (let j = 0; j < namesB.length; j += 1) {
        const a = namesA[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const b = namesB[j].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(a + '\\s*[-–—−_]\\s*' + b + '|' + b + '\\s*[-–—−_]\\s*' + a);
        if (re.test(raw)) return 200;
      }
    }
    return 0;
  }

  function findRoad(text, matchedPlaces, db) {
    const original = String(text || '');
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
          score += hyphenatedPairScore(original, settlements[i], settlements[j]);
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

  function hasCalmWord(textNorm) {
    return hasWord(textNorm, 'чисто') || hasWord(textNorm, 'спокойно') || hasWord(textNorm, 'тихо');
  }

  // Нормализация только для классификатора отбоя: регистр, ё→е, без пунктуации,
  // повторённые символы («нет!!!!», «отбоой») схлопываются.
  function normalizeClearText(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-я0-9]+/g, ' ')
      .replace(/(.)\1{2,}/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function collapseClearRepeats(token) {
    return String(token || '').replace(/(.)\1{2,}/g, '$1');
  }

  function clearTokens(text) {
    const hay = normalizeClearText(text);
    return hay ? hay.split(' ').filter(Boolean) : [];
  }

  function splitClearClauses(text) {
    const prepared = String(text || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[;]+/g, ' ; ')
      .replace(/[^a-zа-я0-9;]+/g, ' ')
      .replace(/(.)\1{2,}/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
    if (!prepared) return [];
    return prepared
      .split(/\s*;\s*|(?:^|\s)(?:но|однако|а)(?=\s|$)/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function isFixationToken(token) {
    return /^фиксац/.test(collapseClearRepeats(token));
  }

  function isDroneToken(token) {
    const t = collapseClearRepeats(token);
    return t === 'фпв' || t === 'fpv' || t === 'бпла' || /^дартс/.test(t) || /^дрон/.test(t);
  }

  function isAbsentToken(token) {
    return /^отсутств/.test(collapseClearRepeats(token));
  }

  function isObserveNegation(tokens, index) {
    return tokens[index] === 'не' && /^(фиксир|наблюда)/.test(tokens[index + 1] || '');
  }

  function tokensHaveNoFixation(tokens) {
    const list = tokens || [];
    if (!list.length) return false;
    const hasFix = list.some(isFixationToken);
    const hasDrone = list.some(isDroneToken);
    const hasNet = list.some((token) => token === 'нет' || token === 'нету');
    const hasAbsent = list.some(isAbsentToken);
    const hasBez = list.indexOf('без') >= 0 && hasFix;
    let negatedObserve = false;
    for (let i = 0; i < list.length - 1; i += 1) {
      if (isObserveNegation(list, i)) negatedObserve = true;
    }
    if (hasBez) return true;
    if (hasFix && (hasNet || hasAbsent || negatedObserve)) return true;
    if (hasDrone && (negatedObserve || hasAbsent)) return true;
    if (hasDrone && hasNet && list.length <= 6) return true;
    return false;
  }

  function tokensHaveCalmClear(tokens) {
    const list = tokens || [];
    if (!list.length) return false;
    const joined = list.join(' ');
    if (list.some((token) => token === 'чисто' || token === 'спокойно' || token === 'тихо')) return true;
    if (/обстановк/.test(joined) && /спокойн/.test(joined)) return true;
    if (/(?:^|\s)небо(?:\s|$)/.test(joined) && /чист/.test(joined)) return true;
    if (/угроз/.test(joined) && (list.indexOf('нет') >= 0 || /миновал/.test(joined))) return true;
    if (list.indexOf('можно') >= 0 && /движ|двиг/.test(joined)) return true;
    if (/движен/.test(joined) && /разреш/.test(joined)) return true;
    if (/стоп/.test(joined) && /колес/.test(joined) && (/снят/.test(joined) || list.indexOf('отбой') >= 0)) return true;
    return false;
  }

  function isStopLiftedPhrase(textNorm) {
    const hay = String(textNorm || '');
    if (!/стоп\s*(?:колес|движен)/.test(hay) && !/колес/.test(hay)) return false;
    return /снят/.test(hay) || /отбой/.test(hay) || /разреш/.test(hay);
  }

  function isMovementAllowedPhrase(textNorm) {
    const hay = String(textNorm || '');
    return (/можно/.test(hay) && /движ|двиг/.test(hay)) || (/движен/.test(hay) && /разреш/.test(hay));
  }

  function isDistrictScopeClear(textNorm) {
    const hay = String(textNorm || '');
    return /(?:по|в)\s+район/.test(hay) || /по\s+всем\s+направлен/.test(hay) || /всем\s+направлен/.test(hay);
  }

  function isOtboyPoPlace(text, db) {
    const tokens = clearTokens(text);
    const idx = tokens.indexOf('отбой');
    if (idx < 0) return false;
    if (tokens[idx + 1] !== 'по') return false;
    const tail = tokens.slice(idx + 2).join(' ');
    if (!tail || isDistrictScopeClear(tail) || /район|направлен/.test(tail)) return false;
    return hasNamedTarget(normalizeText(tail), db) || hasUnknownPlaceLike(tail, db);
  }

  const PLACE_STOPWORDS = {
    чисто: 1, спокойно: 1, отбой: 1, отставить: 1, фпв: 1, бпла: 1, дартс: 1, дартса: 1, дартсом: 1,
    ждун: 1, ждуном: 1, ждуна: 1, возможно: 1, стоп: 1, колеса: 1, колес: 1, движение: 1,
    идет: 1, летит: 1, кружит: 1, пропало: 1, пропал: 1, районе: 1, району: 1, район: 1, района: 1,
    сторону: 1, сторона: 1, направлении: 1, направление: 1, подход: 1, подходе: 1,
    фиксации: 1, фиксация: 1, фиксацию: 1, фиксацией: 1, фиксаци: 1,
    фиксаций: 1, данный: 1, момент: 1, сейчас: 1, сразу: 1, средне: 1, постоянно: 1, также: 1,
    тихо: 1, спокойная: 1, спокойное: 1, спокойной: 1, чистое: 1, чистая: 1, небо: 1, обстановка: 1,
    угроза: 1, угрозы: 1, угрозу: 1, миновала: 1, миновал: 1, миновало: 1,
    можно: 1, двигаться: 1, разрешено: 1, разрешена: 1, разрешены: 1,
    снят: 1, снята: 1, снято: 1, сняты: 1, отсутствует: 1, отсутствуют: 1,
    наблюдается: 1, наблюдаются: 1, наблюдалось: 1, фиксируются: 1,
    дрон: 1, дрона: 1, дрону: 1, дроном: 1, дроне: 1, дроны: 1, дронов: 1, дронам: 1, дронами: 1, дронах: 1,
    направлениям: 1, направлениях: 1, однако: 1, внимательны: 1, внимательными: 1, внимательнее: 1,
    сигнал: 1, волокне: 1, волокно: 1, внимание: 1, граждане: 1, опасность: 1, опасности: 1,
    ракетная: 1, ракетной: 1, области: 1, область: 1, брянской: 1, территории: 1, запущена: 1,
    система: 1, оповещения: 1, возможности: 1, оставайтесь: 1, дома: 1, укройтесь: 1, помещении: 1,
    капитальными: 1, стенами: 1, подходите: 1, окнам: 1, улице: 1, автотранспорте: 1,
    направляйтесь: 1, ближайшее: 1, укрытие: 1, безопасное: 1, место: 1, климовский: 1,
    отработала: 1, отработал: 1, отработали: 1, отработано: 1, попала: 1, попал: 1,
    подавлен: 1, подавлена: 1, подавлены: 1, подавлено: 1,
    уничтожен: 1, уничтожена: 1, уничтожены: 1, уничтожено: 1, уничтожили: 1,
    сбит: 1, сбита: 1, сбиты: 1, сбито: 1, сбили: 1,
    поражен: 1, поражена: 1, поражены: 1, поражено: 1,
    ликвидирован: 1, ликвидирована: 1, ликвидированы: 1, ликвидировано: 1,
    нейтрализован: 1, нейтрализована: 1, нейтрализованы: 1, нейтрализовано: 1,
    приземлен: 1, приземлена: 1, задавлен: 1, задавлена: 1,
    попали: 1, попадание: 1, сирена: 1, включена: 1, пожалуйста: 1, обратную: 1, связь: 1,
    населенным: 1, пунктам: 1, слышит: 1, центр: 1, доводим: 1, информацию: 1, используемых: 1,
    частотах: 1, районах: 1, области: 1, стор: 1, тоже: 1, также: 1, фиксируется: 1, еще: 1,
    уже: 1, пока: 1, всем: 1, спасибо: 1, ребят: 1, ребята: 1, народ: 1, люди: 1, будьте: 1,
    осторожны: 1, осторожно: 1, уйдите: 1, улиц: 1, уйти: 1, без: 1, нет: 1, над: 1, для: 1,
    или: 1, если: 1, это: 1, как: 1, кто: 1, что: 1, где: 1, там: 1, тут: 1, все: 1, еще: 1,
    ограничить: 1, ограничьте: 1, ограничение: 1, передвижение: 1, передвижения: 1, передвигаться: 1,
    воздержаться: 1, воздержитесь: 1, трасса: 1, трассе: 1, трассу: 1, дорога: 1, дороге: 1, дорогу: 1,
    направление: 1, направлении: 1, повернул: 1, повернула: 1, повернули: 1, ушел: 1, ушла: 1, ушли: 1
  };

  function tokenizeNorm(textNorm) {
    return String(textNorm || '').split(/[^a-zа-я0-9]+/).filter(Boolean);
  }

  function leftoverPlaceTokens(text, db) {
    const hay = normalizeText(text);
    const matched = matchPlaces(hay, db);
    const knownNeedles = [];
    matched.forEach((place) => {
      [place && place.name].concat((place && place.aliases) || []).concat((place && place.stems) || []).forEach((name) => {
        const n = normalizeText(name);
        if (n.length >= 3) knownNeedles.push(n);
      });
    });
    return tokenizeNorm(hay).filter((token) => {
      if (token.length < 4) return false;
      if (PLACE_STOPWORDS[token]) return false;
      if (/^\d+$/.test(token)) return false;
      if (knownNeedles.some((needle) => needle === token || needle.includes(token) || token.includes(needle))) return false;
      return /[а-я]/.test(token);
    });
  }

  function hasUnknownPlaceLike(textNorm, db) {
    return leftoverPlaceTokens(textNorm, db).length > 0;
  }

  const THREATISH_RE = /(?:фпв|fpv|дрон|дартс|бпла|ждун|стоп|внимание|направлен|в\s+сторон|ушел|ушла|ушли|ушёл|повернул|трасс|огранич)/;

  const PLACE_LIKE_SUFFIX_RE = /(?:ово|ова|ову|ове|овом|ево|ева|еву|ино|ина|ину|ыно|ск|ска|ске|цк|ичи|ичей|ычи|овк\w*|евк\w*|инк\w*|ихе|иха|уха|щин\w*)$/;

  const PLACE_LIKE_SKIP = {
    этих: 1, этой: 1, этом: 1, этого: 1, этими: 1,
    деревней: 1, деревне: 1, деревня: 1, деревни: 1, деревню: 1,
    проезд: 1, проезда: 1, проезде: 1, закрыт: 1, закрыта: 1, закрыто: 1, закрыты: 1,
    имеется: 1, активность: 1, предельно: 1, следующих: 1, ремонтных: 1,
    движении: 1, движение: 1, передвижение: 1, направлении: 1, направлениях: 1,
    стороне: 1, сторону: 1, районе: 1, району: 1, сейчас: 1, момент: 1
  };

  function isObviousShortPost(text) {
    const raw = String(text || '').trim();
    if (!raw) return true;
    if (isDashClearText(raw)) return true;
    const hay = normalizeText(raw);
    if (!hay) return true;
    if (hay.length <= 16 && /^(?:отбой|чисто|спокойно|тихо|отбой опасности)$/.test(hay)) return true;
    return false;
  }

  function hasThreatishWords(textNorm) {
    return THREATISH_RE.test(String(textNorm || ''));
  }

  function threatishWordsIn(textNorm) {
    const hay = String(textNorm || '');
    const found = [];
    const words = ['фпв', 'fpv', 'дрон', 'дартс', 'бпла', 'ждун', 'стоп', 'внимание', 'направление', 'направлении', 'сторону', 'ушел', 'ушла', 'ушли', 'повернул', 'трасса', 'трассе', 'ограничить'];
    words.forEach((word) => {
      if (hay.indexOf(normalizeText(word)) >= 0 && found.indexOf(word) < 0) found.push(word);
    });
    return found;
  }

  function cuePlaceTokens(textNorm) {
    const tokens = tokenizeNorm(textNorm);
    const cues = {
      сторону: 1, стороне: 1, сторона: 1, направление: 1, направлении: 1, направлениях: 1,
      на: 1, в: 1, во: 1, к: 1, ко: 1, у: 1, от: 1, до: 1, из: 1, под: 1, над: 1,
      возле: 1, около: 1, через: 1
    };
    const skipAfterCue = /^(?:деревн|сел[оаеу]|поселк|город)/;
    const out = [];
    for (let i = 0; i < tokens.length - 1; i += 1) {
      if (!cues[tokens[i]]) continue;
      let nextIndex = i + 1;
      if (tokens[i] === 'в' && tokens[nextIndex] === 'сторону') nextIndex += 1;
      if (tokens[nextIndex] && skipAfterCue.test(tokens[nextIndex])) nextIndex += 1;
      const next = tokens[nextIndex];
      if (next && next.length >= 5 && out.indexOf(next) < 0) out.push(next);
    }
    return out;
  }

  function isPlaceLikeUnknownToken(token, original, textNorm) {
    if (!token || token.length < 5) return false;
    if (PLACE_STOPWORDS[token] || PLACE_LIKE_SKIP[token]) return false;
    const cues = cuePlaceTokens(textNorm);
    if (cues.some((cue) => cue === token || cue.indexOf(token) === 0 || token.indexOf(cue) === 0)) return true;
    if (PLACE_LIKE_SUFFIX_RE.test(token)) return true;
    return false;
  }

  function placeLikeUnknownTokens(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    return leftoverPlaceTokens(original, db).filter((token) => isPlaceLikeUnknownToken(token, original, hay));
  }

  function isRecognizedClearOrNotice(item, post, text, textNorm, db) {
    if (!item) return true;
    if (isObviousShortPost(text)) return true;
    if (item.dashClear || item.allClear || item.localClear || item.strikeClear || item.fpvRedClear) return true;
    if (item.kind === 'all_clear' || item.kind === 'all_clear_local' || item.kind === 'strike' || item.kind === 'correction') return true;
    if (item.infoNotice) return true;
    if (isForwardedRegional(post, textNorm)) return true;
    if (isInfoServiceNotice(text, textNorm)) return true;
    return false;
  }

  function classifyUnparsedPost(item, post, db) {
    const text = post && post.text != null ? String(post.text) : String((item && (item.originalText || item.text)) || '');
    const textNorm = normalizeText(text);
    const unknownWords = [];
    function addWords(list) {
      (list || []).forEach((word) => {
        const value = String(word || '').trim();
        if (value && unknownWords.indexOf(value) < 0) unknownWords.push(value);
      });
    }
    if (isRecognizedClearOrNotice(item, post, text, textNorm, db)) {
      return { unparsed: false, unknownWords: [] };
    }
    const placeLike = placeLikeUnknownTokens(text, db);
    const threatish = hasThreatishWords(textNorm);
    const fellToDefaultInfo = item && item.kind === 'info' && !item.infoNotice;
    const threatKind = item && (item.kind === 'fpv' || item.kind === 'uav' || item.kind === 'ambush');
    const noKnownPlace = !!(item && (item.unnamed || item.districtThreat || (!item.placeId && item.lat == null && threatKind)));
    let unparsed = false;
    if (fellToDefaultInfo && threatish) {
      unparsed = true;
      addWords(threatishWordsIn(textNorm));
      addWords(placeLike);
    }
    if (threatKind && noKnownPlace) {
      unparsed = true;
      addWords(placeLike);
    }
    if (placeLike.length) {
      unparsed = true;
      addWords(placeLike);
    }
    return { unparsed: unparsed, unknownWords: unknownWords };
  }

  function stopRoadShardId(pairKey) {
    const key = String(pairKey || '');
    const first = key.split('|')[0];
    return first || '';
  }

  function collectStopRoadKeys(state) {
    const keys = [];
    const seen = {};
    function consider(zone) {
      if (!zone || !zone.roadFrom || !zone.roadTo) return;
      const key = stopRoadPairKey(zone.roadFrom, zone.roadTo);
      if (!key || seen[key]) return;
      seen[key] = true;
      keys.push(key);
    }
    ((state && state.active) || []).forEach(consider);
    ((state && state.activeRoads) || []).forEach(consider);
    ((state && state.feedItems) || []).forEach(consider);
    return keys;
  }

  function mergeStopRoadPairs(target, pairs) {
    const out = target && typeof target === 'object' ? target : {};
    if (!pairs || typeof pairs !== 'object') return out;
    Object.keys(pairs).forEach((key) => {
      out[key] = pairs[key];
    });
    return out;
  }

  function unknownTokensMatch(a, b) {
    const left = Array.isArray(a) ? a : [];
    const right = Array.isArray(b) ? b : [];
    return left.some((x) => right.some((y) => {
      if (!x || !y) return false;
      if (x === y) return true;
      const n = Math.min(5, x.length, y.length);
      return n >= 5 && (x.slice(0, n) === y.slice(0, n));
    }));
  }

  function incomingPlaceHint(textNorm) {
    const hay = String(textNorm || '');
    const patterns = [
      /(?:^|[^а-я0-9])на\s+([а-я0-9\-]{3,40})\s+(?:идет|летит)(?:$|[^а-я0-9])/,
      /(?:^|[^а-я0-9])(?:идет|летит)\s+(?:на|к)\s+([а-я0-9\-]{3,40})/,
      /(?:^|[^а-я0-9])в сторону\s+([а-я0-9\-]{3,40})/,
      /(?:^|[^а-я0-9])летит\s+на\s+([а-я0-9\-]{3,40})/
    ];
    for (let i = 0; i < patterns.length; i += 1) {
      const m = hay.match(patterns[i]);
      if (m && m[1] && m[1].length >= 3) return m[1];
    }
    return '';
  }

  function isDirectedIncoming(textNorm) {
    return !!incomingPlaceHint(textNorm);
  }

  function hasRoAbbr(textNorm) {
    return hasWord(textNorm, 'ро') || hasWord(textNorm, 'po');
  }

  function isMissileText(textNorm) {
    return /ракетн/.test(textNorm) || hasRoAbbr(textNorm);
  }

  function isMissileAlertText(textNorm) {
    return isMissileText(textNorm) && !hasOtboy(textNorm);
  }

  function isMissileClearText(textNorm) {
    return isMissileText(textNorm) && hasOtboy(textNorm);
  }

  function hasStrikeWord(textNorm) {
    if (/(?:^|[^а-я0-9])отработ[а-я]*/.test(textNorm)) return true;
    if (/(?:^|[^а-я0-9])попал(?:а|и|о)?(?:$|[^а-я0-9])/.test(textNorm)) return true;
    if (/(?:^|[^а-я0-9])попадан/.test(textNorm)) return true;
    return false;
  }

  function hasNoFixationPhrase(textNorm) {
    return tokensHaveNoFixation(clearTokens(textNorm));
  }

  // «Фиксаций нет» / «отбой» снимают тревогу только без оговорок.
  // Если следом остаются активность ФПВ, «на волокне», стоп или ограничение
  // передвижения, это действующее предупреждение, а не местный отбой.
  function hasContinuingThreatCue(textNorm) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (isZhdun(hay)) return true;
    if (/уйти с улиц/.test(hay)) return true;
    if (/активност/.test(hay)) return true;
    if (/на волокн/.test(hay)) return true;
    if (/внимательн/.test(hay)) return true;
    if (/не\s+выход/.test(hay)) return true;
    if (/сигнал\s+пропал/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])(?:идет|летит|кружит|движется)(?:$|[^а-я0-9])/.test(hay)) return true;
    if (isStopLiftedPhrase(hay) || isMovementAllowedPhrase(hay)) return false;
    if (isStopWheels(hay) || isRestrictMovement(hay)) return true;
    return false;
  }

  function clauseLooksLikeAllClear(clause, db) {
    const tokens = clearTokens(clause);
    if (!tokens.length) return false;
    if (tokens.indexOf('отбой') >= 0) return true;
    if (tokensHaveCalmClear(tokens)) return true;
    if (tokensHaveNoFixation(tokens)) return true;
    return false;
  }

  function clauseHasThreatCue(clause, db) {
    const hay = normalizeText(clause);
    if (!hay) return false;
    if (hasContinuingThreatCue(hay)) return true;
    if (clauseLooksLikeAllClear(clause, db)) return false;
    if (hasFpvWord(hay) || /бпла/.test(hay) || /(?:^|[^а-я0-9])дрон/.test(hay)) return true;
    if (isPossible(hay) && hasNamedTarget(hay, db)) return true;
    return false;
  }

  function classifyAllClear(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    if (!hay) return null;
    if (isMissileText(hay) || isMissileText(normalizeClearText(original))) return null;
    if (hasContinuingThreatCue(hay) || hasContinuingThreatCue(normalizeClearText(original))) return null;

    const clauses = splitClearClauses(original);
    if (clauses.length > 1) {
      let seenClear = false;
      for (let i = 0; i < clauses.length; i += 1) {
        if (clauseLooksLikeAllClear(clauses[i], db)) seenClear = true;
        else if (seenClear && clauseHasThreatCue(clauses[i], db)) return null;
      }
    }

    const tokens = clearTokens(original);
    const looksClear = tokens.indexOf('отбой') >= 0 || tokensHaveCalmClear(tokens) || tokensHaveNoFixation(tokens);
    if (!looksClear) return null;

    if (isOtboyPoPlace(original, db)) return 'all_clear_local';
    if (tokens.indexOf('отбой') >= 0) return 'all_clear';

    const named = hasNamedTarget(hay, db) || hasUnknownPlaceLike(original, db);
    if (named && !isDistrictScopeClear(hay) && !isDistrictScopeClear(normalizeClearText(original))) {
      return 'all_clear_local';
    }
    return 'all_clear';
  }

  function isFullAllClear(textNorm, db) {
    return classifyAllClear(textNorm, db) === 'all_clear';
  }

  function hasNamedTarget(textNorm, db) {
    if (/(климово|сачкович|чернооков|ченооков|ропск|чурович|брахлов|сушан|любечан|юркович|хоромн|кириллов|истопк|могилев|плавн|солов|буда|куршанов|митьков|рудня|забрам|фоевич|шумилов|новозыбк|мамай|райпо|стадион|мираторг|октябрьск|школа|вокзал|военн|квартал|ледов|больниц|светофор|светофот|дохнов|вдохнов)/.test(textNorm)) {
      return true;
    }
    if (/(?:^|[^а-я0-9])выш(?:ка|ки|ек|ке|ку|кой)(?:$|[^а-я0-9])/.test(textNorm)) return true;
    if (['гг', 'нр', 'ср', 'вч', 'жд', 'пост', 'дк', 'црб'].some((abbr) => hasWord(textNorm, abbr))) return true;
    if (!db) return false;
    return matchPlaces(textNorm, db).some((place) => place && place.id !== 'gg');
  }

  function isLocalAllClear(textNorm, db) {
    return classifyAllClear(textNorm, db) === 'all_clear_local';
  }

  function hasSuppressedWord(textNorm) {
    return /(?:^|[^а-я0-9])подавлен(?:а|ы|о)?(?:$|[^а-я0-9])/.test(textNorm);
  }

  function hasWorkedOffWord(textNorm) {
    return /(?:^|[^а-я0-9])отработ[а-я]*/.test(textNorm);
  }

  function hasDestroyedWord(textNorm) {
    return /(?:^|[^а-я0-9])(?:уничтожен(?:а|ы|о)?|уничтожили|сбит(?:а|ы|о)?|сбили|поражен(?:а|ы|о)?|ликвидирован(?:а|ы|о)?|нейтрализован(?:а|ы|о)?|приземлен(?:а)?|задавлен(?:а)?)(?:$|[^а-я0-9])/.test(textNorm);
  }

  function isFpvRedClear(textNorm) {
    if (isMissileText(textNorm)) return false;
    if (hasOtboy(textNorm) || hasCalmWord(textNorm) || hasNoFixationPhrase(textNorm)) return false;
    if (!hasFpvWord(textNorm)) return false;
    return hasSuppressedWord(textNorm) || hasWorkedOffWord(textNorm) || hasDestroyedWord(textNorm);
  }

  function isStrikeClear(textNorm) {
    if (isMissileText(textNorm)) return false;
    if (hasOtboy(textNorm) || hasCalmWord(textNorm)) return false;
    if (isFpvRedClear(textNorm)) return false;
    return hasStrikeWord(textNorm);
  }

  function isRestrictMovement(textNorm) {
    const hay = String(textNorm || '');
    if (/огранич[а-я]*\s+(?:от\s+)?(?:передвижен|движен)/.test(hay)) return true;
    if (/воздерж[а-я]*\s+от\s+передвижен/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])не\s+передвига/.test(hay)) return true;
    return false;
  }

  function isStopWheels(textNorm) {
    return /стоп\s*(колес|движен)/.test(textNorm) || isRestrictMovement(textNorm);
  }

  function isZhdun(textNorm) {
    return /ждун/.test(textNorm);
  }

  function isPossible(textNorm) {
    return /возможн/.test(textNorm);
  }

  function hasFpvWord(textNorm) {
    return /фпв/.test(textNorm) || /fpv/.test(textNorm) || /дартс/.test(textNorm);
  }

  function hasDartsWord(text) {
    return /дартс/i.test(String(text || ''));
  }

  function isConfirmedFpv(textNorm) {
    return (hasFpvWord(textNorm) || /бпла/.test(textNorm)) && !isPossible(textNorm);
  }

  function isAmbush(textNorm) {
    return isZhdun(textNorm);
  }

  function hasHyphenatedRoadName(original) {
    return /[0-9A-Za-zА-Яа-яЁё]\s*[-–—−_]\s*[0-9A-Za-zА-Яа-яЁё]/.test(String(original || ''));
  }

  function hasRoadWords(textNorm) {
    return /(трасс|дорог)/.test(textNorm);
  }

  function wantsExplicitRoadStretch(original, textNorm) {
    return hasRoadWords(textNorm) || hasHyphenatedRoadName(original);
  }

  function isNamedHighwayPairAlert(textNorm, settlements, kind, zhdun) {
    return (kind === 'fpv' || kind === 'uav')
      && !zhdun
      && hasRoadWords(textNorm)
      && (settlements || []).length >= 2;
  }

  function highwayAlertTitle(original, textNorm, settlements, db) {
    const ordered = settlementsInWrittenOrder(original, settlements, db);
    const pair = corridorTitle(ordered.slice(0, 2));
    if (!pair) return '';
    if (/дорог/.test(String(textNorm || '')) && !/трасс/.test(String(textNorm || ''))) {
      return 'Дорога ' + pair;
    }
    return 'Трасса ' + pair;
  }

  function resolveNamedHighwayRoad(original, settlements, db, foundRoad) {
    const data = placesDb(db);
    if (foundRoad && foundRoad.from && foundRoad.to) {
      const fromPlace = (data.places || []).find((place) => place.id === foundRoad.from);
      const toPlace = (data.places || []).find((place) => place.id === foundRoad.to);
      const resolved = resolveStopRoad(fromPlace, toPlace, data);
      if (resolved) return resolved;
    }
    const ordered = settlementsInWrittenOrder(original, settlements, db);
    if (ordered.length >= 2) return resolveStopRoad(ordered[0], ordered[1], db);
    if (foundRoad && Array.isArray(foundRoad.path) && foundRoad.path.length >= 2) {
      return {
        id: foundRoad.id,
        name: foundRoad.name,
        path: foundRoad.path,
        from: foundRoad.from,
        to: foundRoad.to,
        fallback: false
      };
    }
    return null;
  }

  function highwayEndpointPlaces(settlements, road) {
    const list = settlements || [];
    if (!road) return list.slice(0, 2);
    const fromPlace = list.find((place) => place.id === road.from) || null;
    const toPlace = list.find((place) => place.id === road.to && (!fromPlace || place.id !== fromPlace.id)) || null;
    const out = [];
    if (fromPlace) out.push(fromPlace);
    if (toPlace) out.push(toPlace);
    if (out.length >= 2) return out;
    return list.slice(0, 2);
  }

  function locHasRoadZone(loc) {
    return !!(loc && (loc.zones || []).some((zone) => zone && zone.roadPath && zone.roadPath.length >= 2));
  }

  function hasCorridorCue(original, textNorm) {
    const hay = String(textNorm || '');
    const raw = String(original || '');
    if (hasRoadWords(hay) || hasHyphenatedRoadName(raw)) return true;
    if (/(?:^|[^а-я0-9])(?:направлени|в\s+сторону|со\s+сторон)/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])от\s+[а-я0-9]/.test(hay)) return true;
    if (/→|->|=>|⇒/.test(raw)) return true;
    return false;
  }

  function corridorRoadLevel(textNorm) {
    const hay = String(textNorm || '');
    if (isPossible(hay)) return 'medium';
    if (isStopWheels(hay) && !isConfirmedFpv(hay)) return 'medium';
    return 'high';
  }

  function corridorEndpoints(loc, text, db) {
    const flight = loc && loc.flight;
    if (flight && flight.pair && flight.origin && flight.dest) return [flight.origin, flight.dest];
    const settlements = settlementMatches((loc && loc.matched) || matchPlaces(text, db));
    if (settlements.length < 2) return null;
    const ordered = settlementsInWrittenOrder(text, settlements, db);
    return ordered.length >= 2 ? [ordered[0], ordered[1]] : null;
  }

  function appendRoadZone(loc, road, level) {
    if (!loc || !road) return loc;
    loc.road = road;
    loc.zones = (loc.zones || []).concat([zoneFromStopRoad(road, level)]);
    return loc;
  }

  function attachCorridorRoad(loc, text, db, kind) {
    if (!loc || (kind !== 'fpv' && kind !== 'uav')) return loc;
    if (locHasRoadZone(loc)) return loc;
    const original = String(text || '');
    const hay = normalizeText(original);
    if (isZhdun(hay)) return loc;
    const flight = (loc.flight && (loc.flight.origin || loc.flight.dest)) ? loc.flight : directedFlight(original, db);
    if (flight && flight.pair) loc.flight = flight;
    const ends = corridorEndpoints(loc, original, db);
    if (!ends) return loc;
    if (!(flight && flight.pair) && !hasCorridorCue(original, hay)) return loc;
    return appendRoadZone(loc, resolveStopRoad(ends[0], ends[1], db), corridorRoadLevel(hay));
  }

  function previousActiveSettlementId(active, excludeId) {
    const skip = String(excludeId || '');
    for (let i = (active || []).length - 1; i >= 0; i -= 1) {
      const zone = active[i];
      if (!zone || (zone.kind !== 'fpv' && zone.kind !== 'uav')) continue;
      if (zone.roadPath && zone.roadPath.length >= 2) continue;
      if (!zone.placeId || String(zone.placeId) === skip) continue;
      if (String(zone.placeId).indexOf(',') >= 0) continue;
      return String(zone.placeId);
    }
    return '';
  }

  function attachFollowupCorridorRoad(loc, text, db, kind, active) {
    if (!loc || (kind !== 'fpv' && kind !== 'uav')) return loc;
    if (locHasRoadZone(loc)) return loc;
    const original = String(text || '');
    const hay = normalizeText(original);
    if (isZhdun(hay)) return loc;
    // Одиночное «в направлении Сачковичи» не склеиваем с прошлым пунктом.
    // Дорогу к предыдущей угрозе добавляем только если названы дорога/трасса
    // или движение «от» другого пункта, как в паре «По дороге от ропска».
    if (!hasRoadWords(hay) && !/(?:^|[^а-я0-9])от\s+[а-я0-9]/.test(hay)) return loc;
    const settlements = settlementMatches(loc.matched || matchPlaces(original, db));
    if (settlements.length !== 1) return loc;
    const current = settlements[0];
    const prevId = previousActiveSettlementId(active, current.id);
    const prev = placeRecord(prevId, db);
    if (!prev || prev.id === current.id) return loc;
    const flight = loc.flight || {};
    if (flight.origin && !flight.dest) {
      loc.flight = { origin: flight.origin, dest: current.id === flight.origin.id ? prev : current, originOnly: false, destOnly: false, pair: true };
    }
    return appendRoadZone(loc, resolveStopRoad(prev, current, db), corridorRoadLevel(hay));
  }

  function namedMapTargets(matched) {
    const out = [];
    const seen = new Set();
    (matched || []).forEach((place) => {
      if (!place || place.id === 'gg' || seen.has(place.id)) return;
      seen.add(place.id);
      out.push(place);
    });
    return out;
  }

  function originalPostText(textNorm, post) {
    if (post && post.text != null && String(post.text).trim()) return String(post.text);
    return String(textNorm || '');
  }

  function hasExplicitThreatWords(textNorm) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (hasFpvWord(hay) || /fpv/.test(hay) || /бпла/.test(hay) || /дартс/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])дрон/.test(hay)) return true;
    if (isZhdun(hay) || isStopWheels(hay) || isRestrictMovement(hay) || /уйти с улиц/.test(hay)) return true;
    if (hasRoadWords(hay) && /внимание/.test(hay)) return true;
    if (/мама(?:й|я|ю|ем|е)/.test(hay) && /(?:ушел|ушла|ушли|повернул|идет|сторон|направлен)/.test(hay)) return true;
    if (isMissileText(hay) || /сирен/.test(hay)) return true;
    if (hasOtboy(hay) || hasCalmWord(hay) || hasNoFixationPhrase(hay) || isCorrection(hay)) return true;
    if (isStrikeClear(hay) || isFpvRedClear(hay)) return true;
    return false;
  }

  function hasServiceNoticeMarkers(textNorm) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (/уважаемые жители/.test(hay)) return true;
    if (/просьба отнестись с пониманием/.test(hay)) return true;
    if (/горсет/.test(hay) || /брянскэнерго/.test(hay) || /россет/.test(hay)) return true;
    if (/электроснабжен/.test(hay) || /водоснабжен/.test(hay) || /газоснабжен/.test(hay)) return true;
    if (/отключен/.test(hay) && /(электроэнерг|свет|вод|газ)/.test(hay)) return true;
    if (/(?:ремонтн|неотложн|планов)[а-я]*\s+работ/.test(hay)) return true;
    if (/частот/.test(hay) || /радиоканал/.test(hay)) return true;
    if (/обратн[а-я]*\s+связ/.test(hay)) return true;
    if (hasWord(hay, 'газ') || /(?:^|[^а-я0-9])газа(?:$|[^а-я0-9])/.test(hay)) return true;
    return false;
  }

  function isLongResidentNotice(original, textNorm) {
    const raw = String(original || '').trim();
    if (raw.length <= 150 && String(textNorm || '').length <= 150) return false;
    const start = normalizeText(raw.slice(0, 48) || textNorm);
    return /^уважаемые жители/.test(start);
  }

  function isInfoServiceNotice(original, textNorm) {
    const hay = String(textNorm || normalizeText(original));
    if (hasExplicitThreatWords(hay)) return false;
    if (hasServiceNoticeMarkers(hay)) return true;
    return isLongResidentNotice(original, hay);
  }

  function threatTypeOf(textNorm, post, db) {
    if (isForwardedRegional(post, textNorm)) return 'info';
    if (isCorrection(textNorm)) return 'correction';
    const clearKind = classifyAllClear(originalPostText(textNorm, post), db);
    if (clearKind) return clearKind;
    if (isFpvRedClear(textNorm)) return 'all_clear_local';
    if (isStrikeClear(textNorm)) return 'strike';
    if (isInfoServiceNotice(originalPostText(textNorm, post), textNorm)) return 'info';
    if (isAmbush(textNorm)) return 'ambush';
    if (/бпла/.test(textNorm)) return 'uav';
    if (hasFpvWord(textNorm)) return 'fpv';
    if (isStopWheels(textNorm) || /уйти с улиц/.test(textNorm)) return 'fpv';
    if (isPossible(textNorm) && hasNamedTarget(textNorm, db)) return 'fpv';
    if (isDirectedIncoming(textNorm) && (hasNamedTarget(textNorm, db) || incomingPlaceHint(textNorm))) return 'fpv';
    const flight = directedFlight(textNorm, db);
    if (flight.pair || flight.originOnly || flight.destOnly) return 'fpv';
    if (isMamayDirection(originalPostText(textNorm, post), db)) return 'fpv';
    return 'info';
  }

  function zoneFromPlace(place, highlight, radius, level) {
    return {
      place: place.name,
      placeId: place.id,
      lat: place.lat,
      lon: place.lon,
      highlight: highlight,
      radius: radius,
      level: level || 'high',
      roadId: null,
      roadPath: null,
      kindHint: place.kind
    };
  }

  function zoneFromRoad(road, highlight, level) {
    const mid = midpoint(road.path);
    return {
      place: road.name,
      placeId: road.id,
      lat: mid[0],
      lon: mid[1],
      highlight: highlight,
      radius: 600,
      level: level || 'high',
      roadId: road.id,
      roadPath: road.path,
      kindHint: 'road'
    };
  }

  function sameOrParentPlace(a, b) {
    if (!a || !b) return false;
    if (a.id === b.id) return true;
    if (a.parent && a.parent === b.id) return true;
    if (b.parent && b.parent === a.id) return true;
    return false;
  }

  const LANDMARK_SETTLEMENT = {
    stadium: 'klimovo',
    raipo: 'klimovo',
    'school-1': 'klimovo',
    'school-2': 'klimovo',
    'school-3': 'klimovo',
    kvartal: 'klimovo',
    ledovyy: 'klimovo',
    dk: 'klimovo',
    crb: 'klimovo',
    'vyshki-svetofor': 'klimovo',
    'zhd-vokzal': 'klimovo',
    vch: 'klimovo',
    'oktyabrskaya-klimovo': 'klimovo',
    miratorg: 'sachkovichi',
    'post-sachkovichi': 'sachkovichi',
    'oktyabrskaya-sachkovichi': 'sachkovichi'
  };

  function placeRecord(id, db) {
    if (!id) return null;
    const data = placesDb(db);
    return (data.places || []).find((p) => p.id === id) || ((data.roads || []).find((r) => r.id === id) ? { id: id, kind: 'road' } : null);
  }

  function settlementIdOf(place) {
    if (!place) return null;
    if (place.parent) return place.parent;
    if (LANDMARK_SETTLEMENT[place.id]) return LANDMARK_SETTLEMENT[place.id];
    if (place.kind === 'settlement' || place.kind === 'direction') return place.id;
    return null;
  }

  function collectStrikeTargets(loc, db) {
    const ids = new Set();
    const names = new Set();
    function addPlace(place) {
      if (!place || !place.id || place.id === 'gg') return;
      ids.add(place.id);
      if (place.name) names.add(place.name);
      const parentId = settlementIdOf(place);
      if (parentId && parentId !== place.id) {
        ids.add(parentId);
        const parent = placeRecord(parentId, db);
        if (parent && parent.name) names.add(parent.name);
      }
    }
    (loc.matched || []).forEach(addPlace);
    if (loc.place && loc.place.id && loc.place.kind !== 'settlement') addPlace(loc.place);
    else if (loc.place && loc.matched && loc.matched.length) addPlace(loc.place);
    if (loc.road) {
      ids.add(loc.road.id);
      names.add(loc.road.name);
    }
    (loc.zones || []).forEach((zone) => {
      if (zone.placeId) ids.add(zone.placeId);
      if (zone.place) names.add(zone.place);
    });
    return { ids, names };
  }

  function zoneCoveredByStrike(zone, targets, db) {
    if (!zone) return false;
    if (zone.placeId && targets.ids.has(zone.placeId)) return true;
    if (zone.roadId && targets.ids.has(zone.roadId)) return true;
    if (zone.place && targets.names.has(zone.place)) return true;
    const zonePlace = placeRecord(zone.placeId, db);
    const zoneSettlement = settlementIdOf(zonePlace) || (zonePlace && zonePlace.id);
    if (zoneSettlement && targets.ids.has(zoneSettlement)) return true;
    if (zonePlace && zonePlace.parent && targets.ids.has(zonePlace.parent)) return true;
    return false;
  }

  function isFpvClearableZone(zone) {
    if (!zone) return false;
    if (zone.kind === 'ambush' || zone.untilClear) return false;
    return zone.kind === 'fpv' || zone.kind === 'uav';
  }

  function zoneCoveredByFpvClear(zone, targets, db) {
    if (!isFpvClearableZone(zone)) return false;
    if (zoneCoveredByStrike(zone, targets, db)) return true;
    if (zone.roadFrom && targets.ids.has(zone.roadFrom)) return true;
    if (zone.roadTo && targets.ids.has(zone.roadTo)) return true;
    return false;
  }

  function clearFpvEpisode(active, feedChrono, atMs, takeZone) {
    const episodeIds = new Set(collectFpvEpisodeIds(feedChrono));
    for (let i = active.length - 1; i >= 0; i -= 1) {
      const z = active[i];
      if (!isFpvClearableZone(z)) continue;
      if (episodeIds.has(zonePostId(z))) takeZone(i, atMs, 'снято отбоем');
    }
    return episodeIds;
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
    const original = String(text || '');
    const matched = matchPlaces(text, db);
    const hay = normalizeText(text);
    const road = findRoad(text, matched, db);
    const landmarks = matched.filter((p) => p.kind === 'landmark' || p.kind === 'street');
    const settlements = settlementMatches(matched);
    const targets = namedMapTargets(matched);
    const zhdun = isZhdun(hay);
    const stopWheels = isStopWheels(hay);
    const restrictMove = isRestrictMovement(hay);
    const possible = isPossible(hay);
    const confirmedFpv = isConfirmedFpv(hay);
    const flyingFpv = hasFpvWord(hay) && /(идет|летит|кружит|пропало|в районе|по |на подходе)/.test(hay);
    const twoSettlements = settlements.length >= 2;
    const explicitRoad = wantsExplicitRoadStretch(original, hay);
    const towardOne = settlements.length === 1 && /(в сторону|направлени)/.test(hay);
    const pairRoad = (twoSettlements || explicitRoad) ? road : null;
    const flight = directedFlight(original, db);
    const namedHighway = isNamedHighwayPairAlert(hay, settlements, kind, zhdun);
    const directedPairZones = (kind === 'fpv' || kind === 'uav') && flight.pair && !zhdun && !stopWheels && !possible && !landmarks[0] && !namedHighway;
    const multiSettlementFpv = (kind === 'fpv' || kind === 'uav') && confirmedFpv && settlements.length >= 2 && !flight.pair && !zhdun && !stopWheels && !possible && !landmarks[0] && !namedHighway;

    let highlight = 'threat_circle';
    let place = landmarks[0] || settlements[0] || null;
    let usedRoad = null;
    let zones = [];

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

    if (namedHighway) {
      const highway = resolveNamedHighwayRoad(original, settlements, db, pairRoad || road);
      const endpoints = highwayEndpointPlaces(settlements, highway);
      const roadLevel = confirmedFpv ? 'high' : 'medium';
      highlight = 'threat_circle';
      usedRoad = highway;
      zones = endpoints.map((item) => zoneFromPlace(
        item,
        'threat_circle',
        settlementRadius(item),
        'medium'
      ));
      if (highway) zones.push(zoneFromStopRoad(highway, roadLevel));
      place = endpoints[0] || settlements[0] || place;
    } else if (directedPairZones) {
      highlight = 'threat_circle';
      usedRoad = null;
      zones = [
        zoneFromPlace(
          flight.origin,
          'threat_circle',
          settlementRadius(flight.origin),
          'high'
        ),
        zoneFromPlace(
          flight.dest,
          'threat_circle',
          settlementRadius(flight.dest),
          'medium'
        )
      ];
      place = flight.origin;
    } else if (multiSettlementFpv) {
      highlight = 'threat_circle';
      usedRoad = null;
      zones = settlements.map((item) => zoneFromPlace(
        item,
        'threat_circle',
        settlementRadius(item),
        'high'
      ));
      place = settlements[0];
    } else if (zhdun) {
      if (pairRoad && (explicitRoad || twoSettlements || towardOne)) {
        usedRoad = pairRoad;
        highlight = 'road_dash';
        zones = [zoneFromRoad(pairRoad, 'road_dash')];
        place = { id: pairRoad.id, name: pairRoad.name, lat: zones[0].lat, lon: zones[0].lon, kind: 'road' };
      } else if (road && towardOne) {
        usedRoad = road;
        highlight = 'road_dash';
        zones = [zoneFromRoad(road, 'road_dash')];
        place = { id: road.id, name: road.name, lat: zones[0].lat, lon: zones[0].lon, kind: 'road' };
      } else {
        highlight = 'ambush_circle';
        place = landmarks[0] || settlements[0] || place;
      }
    } else if ((stopWheels || possible) && !(confirmedFpv && stopWheels && !possible)) {
      const medium = 'medium';
      if (!restrictMove && explicitRoad && pairRoad && (twoSettlements || hasHyphenatedRoadName(original) || hasRoadWords(hay))) {
        usedRoad = pairRoad;
        highlight = 'fpv_road';
        zones = [zoneFromRoad(pairRoad, 'fpv_road', medium)];
        place = { id: pairRoad.id, name: pairRoad.name, lat: zones[0].lat, lon: zones[0].lon, kind: 'road' };
      } else {
        const circleTargets = targets.length ? targets : [];
        highlight = 'threat_circle';
        zones = circleTargets.map((p) => zoneFromPlace(
          p,
          'threat_circle',
          p.kind === 'landmark' || p.kind === 'street' ? 400 : settlementRadius(p),
          medium
        ));
        if (circleTargets.length) place = circleTargets[0];
        if (stopWheels && !possible && settlements.length >= 2) {
          const ordered = settlementsInWrittenOrder(original, settlements, db);
          for (let i = 0; i < ordered.length - 1; i += 1) {
            const road = resolveStopRoad(ordered[i], ordered[i + 1], db);
            if (road) zones.push(zoneFromStopRoad(road, medium));
          }
        } else if (restrictMove && pairRoad && (explicitRoad || twoSettlements)) {
          usedRoad = pairRoad;
          zones.push(zoneFromStopRoad({
            id: pairRoad.id,
            name: pairRoad.name,
            path: pairRoad.path,
            from: pairRoad.from,
            to: pairRoad.to,
            fallback: false
          }, medium));
        }
      }
    } else if ((kind === 'fpv' || kind === 'uav') && isMamayDirection(original, db) && !zhdun && !stopWheels && !possible) {
      const mamay = placeRecord('mamay', db);
      const mamayRoad = klimovoMamayRoad(db);
      highlight = 'threat_circle';
      place = mamay;
      usedRoad = mamayRoad;
      zones = [];
      if (mamay) {
        zones.push(zoneFromPlace(mamay, 'threat_circle', settlementRadius(mamay), 'medium'));
      }
      if (mamayRoad) zones.push(zoneFromStopRoad(mamayRoad, 'medium'));
    } else if (confirmedFpv && stopWheels) {
      let confirmed = landmarks[0] || null;
      if (!confirmed && /(в сторону|направлени)/.test(hay)) confirmed = destinationSettlement();
      if (!confirmed) {
        const fpvAt = Math.max(hay.indexOf('фпв'), hay.indexOf('дартс'), hay.indexOf('бпла'));
        const ranked = (settlements.length ? settlements : targets).slice().sort((a, b) => {
          const pos = (place) => {
            const aliases = [place.name].concat(place.aliases || []).concat(place.stems || []);
            let best = 1e9;
            aliases.forEach((alias) => {
              const token = normalizeText(alias);
              if (token.length < 3) return;
              const idx = hay.indexOf(token);
              if (idx >= 0) best = Math.min(best, Math.abs(idx - Math.max(fpvAt, 0)));
            });
            return best;
          };
          return pos(a) - pos(b);
        });
        confirmed = ranked[0] || settlements[0] || targets[0] || null;
      }
      highlight = 'threat_circle';
      zones = [];
      if (confirmed) {
        zones.push(zoneFromPlace(
          confirmed,
          'threat_circle',
          confirmed.kind === 'landmark' || confirmed.kind === 'street' ? 400 : settlementRadius(confirmed),
          'high'
        ));
        place = confirmed;
      }
      targets.forEach((p) => {
        if (confirmed && sameOrParentPlace(p, confirmed)) return;
        zones.push(zoneFromPlace(
          p,
          'threat_circle',
          p.kind === 'landmark' || p.kind === 'street' ? 400 : settlementRadius(p),
          'medium'
        ));
      });
    } else if ((kind === 'fpv' || kind === 'uav') && /(в сторону|направлени)/.test(hay) && !landmarks[0]) {
      const dest = destinationSettlement();
      if (dest) place = dest;
      if (road && (towardOne || explicitRoad || twoSettlements)) usedRoad = road;
    } else if (kind === 'all_clear_local' || kind === 'strike') {
      if (explicitRoad && pairRoad) {
        usedRoad = pairRoad;
        const mid = midpoint(pairRoad.path);
        place = { id: pairRoad.id, name: pairRoad.name, lat: mid[0], lon: mid[1], kind: 'road' };
      } else if (landmarks.length) {
        place = landmarks[0];
      } else if (settlements.length) {
        place = settlements[0];
      }
    } else if (!place && road && towardOne) {
      usedRoad = road;
    }

    const center = (db && db.center) || DEFAULT_CENTER;
    const unnamed = !matched.length && !usedRoad;
    const threatKind = kind === 'fpv' || kind === 'uav' || kind === 'ambush' || kind === 'all_clear_local' || kind === 'strike';
    if (!place) {
      if (unnamed && threatKind) {
        const unknown = leftoverPlaceTokens(original, db);
        place = {
          id: null,
          name: unknown[0] ? unknown[0] : DISTRICT_UNKNOWN_PLACE,
          lat: null,
          lon: null,
          kind: 'unknown'
        };
      } else {
        place = { id: center.id, name: center.name, lat: center.lat, lon: center.lon, kind: 'settlement', radiusM: 2000 };
      }
    }

    const radius = highlight === 'ambush_circle'
      ? settlementRadius(place.kind === 'road' ? (settlements[0] || place) : place)
      : (place.kind === 'landmark' || place.kind === 'street' ? 400 : (place.kind === 'settlement' || place.kind === 'direction' ? settlementRadius(place) : 600));

    if (!zones.length && place && place.lat != null && place.lon != null) {
      const fallbackLevel = (possible || stopWheels) && !confirmedFpv ? 'medium' : 'high';
      zones = [zoneFromPlace(place, highlight, radius, highlight === 'ambush_circle' || highlight === 'road_dash' ? 'high' : fallbackLevel)];
      if (highlight === 'fpv_road' || highlight === 'road_dash') {
        zones[0].roadId = usedRoad ? usedRoad.id : null;
        zones[0].roadPath = usedRoad ? usedRoad.path : null;
      }
    }

    if (zones.length > 1) {
      const titleZones = zones.filter((z) => !(z.roadPath && z.roadPath.length >= 2));
      const named = titleZones.length ? titleZones : zones;
      place = {
        id: named.map((z) => z.placeId).join(','),
        name: uniqueShortNames(named.map((z) => z.place)).join(', '),
        lat: zones[0].lat,
        lon: zones[0].lon,
        kind: 'settlement'
      };
    }

    return { place, road: usedRoad, matched, highlight, radius, zones, unnamed, flight };
  }

  function shortPlaceName(name) {
    return String(name || '').replace(/^рп\.\s+/i, '').trim();
  }

  function uniqueShortNames(names) {
    const out = [];
    const seen = new Set();
    (names || []).forEach((name) => {
      const short = shortPlaceName(name);
      if (!short || seen.has(short)) return;
      seen.add(short);
      out.push(short);
    });
    return out;
  }

  function formatClearTitle(names) {
    const uniq = uniqueShortNames(names);
    if (!uniq.length) return 'Весь район';
    if (uniq.length <= 3) return uniq.join(', ');
    return uniq.slice(0, 3).join(', ') + ', …';
  }

  function corridorTitle(settlements) {
    return uniqueShortNames((settlements || []).map((place) => place && place.name)).join(' — ');
  }

  function titlePlacesFromItem(item) {
    if (!item) return [];
    if (Array.isArray(item.titlePlaces) && item.titlePlaces.length) return item.titlePlaces.slice();
    const zones = Array.isArray(item.zones) ? item.zones : [];
    const circles = zones.filter((z) => !(z.roadPath && z.roadPath.length >= 2));
    const source = circles.length ? circles : zones;
    return uniqueShortNames(source.map((z) => z.place));
  }

  function titlePlacesFromZones(zones) {
    const names = [];
    (zones || []).forEach((zone) => {
      if (!zone) return;
      if (zone.roadPath && zone.roadPath.length >= 2) {
        String(zone.place || '').split(/\s+[—–-]\s+/).forEach((part) => names.push(part));
        return;
      }
      names.push(zone.place);
    });
    return uniqueShortNames(names);
  }

  function formatPostTime(iso) {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  const MOSCOW_TZ = 'Europe/Moscow';

  function moscowDateKey(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: MOSCOW_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  }

  function moscowClock(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: MOSCOW_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(d);
  }

  function pluralRu(n, one, few, many) {
    const abs = Math.abs(Number(n) || 0) % 100;
    const last = abs % 10;
    if (abs > 10 && abs < 20) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
  }

  function isThreatSummaryItem(item) {
    if (!item) return false;
    const kind = item.kind || item.threatType;
    return kind === 'fpv' || kind === 'uav' || kind === 'ambush';
  }

  function isAllClearSummaryItem(item) {
    if (!item) return false;
    return item.kind === 'all_clear' || item.kind === 'all_clear_local' || item.allClear === true || item.localClear === true;
  }

  function summarizeToday(feedItems, now) {
    const nowMs = now == null ? Date.now() : (typeof now === 'number' ? now : Date.parse(now));
    const today = moscowDateKey(Number.isFinite(nowMs) ? nowMs : Date.now());
    const items = Array.isArray(feedItems) ? feedItems : [];
    const todayItems = items.filter((item) => item && moscowDateKey(item.createdAt) === today);
    const threats = todayItems.filter(isThreatSummaryItem);
    const clears = todayItems.filter(isAllClearSummaryItem);
    threats.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    clears.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
    if (!threats.length) {
      return {
        count: 0,
        lastThreatAt: null,
        lastClearAt: clears[0] ? clears[0].createdAt : null,
        text: 'Сегодня тревог не было'
      };
    }
    const lastThreatAt = threats[0].createdAt || null;
    const lastClearAt = clears[0] ? clears[0].createdAt : null;
    let text = 'Сегодня: ' + threats.length + ' ' + pluralRu(threats.length, 'тревога', 'тревоги', 'тревог');
    if (lastThreatAt) text += ' · последняя ' + moscowClock(lastThreatAt);
    if (lastClearAt) text += ' · отбой ' + moscowClock(lastClearAt);
    return { count: threats.length, lastThreatAt, lastClearAt, text };
  }

  function zoneKey(item) {
    return [item.kind, item.placeId || '', item.roadId || '', item.lat, item.lon].join(':');
  }

  function replyTargetOf(post) {
    if (!post || typeof post !== 'object') return null;
    const raw = post.replyTo || post.reply || post.quoted || post.replyMessage || null;
    if (raw == null || raw === false) return null;
    if (typeof raw === 'string' || typeof raw === 'number') {
      const id = String(raw).trim();
      return id ? { id: id, text: '' } : null;
    }
    if (typeof raw !== 'object') return null;
    const id = raw.id != null ? String(raw.id) : (raw.messageId != null ? String(raw.messageId) : (raw.postId != null ? String(raw.postId) : ''));
    const text = raw.text != null ? String(raw.text) : '';
    if (!id && !text) return null;
    return { id: id, text: text };
  }

  function isDashClearText(text) {
    const compact = String(text || '').replace(/\s+/g, '');
    return compact.length > 0 && /^[-–—−]+$/.test(compact);
  }

  function isEditedPost(post) {
    const created = Date.parse(post && post.createdAt) || 0;
    const updated = Date.parse(post && post.updatedAt) || 0;
    return !!(created && updated && updated > created);
  }

  function isFpvEpisodeItem(item) {
    if (!item) return false;
    return item.kind === 'fpv' || item.kind === 'uav';
  }

  function hasFpvContinuationCue(textNorm) {
    return /(?:^|[^а-я0-9])(?:в\s+районе|в\s+стор(?:ону)?|у|над|за)\s+/.test(String(textNorm || ''));
  }

  function isBarePlaceContinuation(textNorm, db) {
    const hay = String(textNorm || '');
    const matched = matchPlaces(hay, db).filter((place) => place && place.id && place.id !== 'gg');
    if (!matched.length) return false;
    const needles = [];
    matched.forEach((place) => {
      [place && place.name].concat((place && place.aliases) || []).concat((place && place.stems) || []).forEach((name) => {
        const n = normalizeText(name);
        if (n.length >= 3) needles.push(n);
      });
    });
    const fillers = {
      в: 1, на: 1, у: 1, над: 1, за: 1, к: 1, от: 1, по: 1, и: 1,
      район: 1, районе: 1, району: 1, района: 1, стор: 1, сторону: 1
    };
    const leftover = tokenizeNorm(hay).filter((token) => {
      if (!token || fillers[token]) return false;
      if (/^\d+$/.test(token)) return false;
      if (needles.some((needle) => needle === token || needle.includes(token) || token.includes(needle))) return false;
      return true;
    });
    return leftover.length === 0;
  }

  function hasEpisodeDirectionCue(textNorm, original, db) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (/(?:^|[^а-я0-9])на\s+[а-я0-9][а-я0-9\- ]{1,40}\s+направлени/.test(hay)) return true;
    if (/направлени[а-я]*\s+(?:на\s+)?[а-я0-9]/.test(hay)) return true;
    if (/повернул(?:а|и)?\s+на\s+/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])(?:идет|ушел|ушла|ушли)\s+на\s+/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])в\s+сторону\s+/.test(hay)) return true;
    if (hasHyphenatedRoadName(original || hay)) {
      const settlements = settlementMatches(matchPlaces(original || hay, db));
      if (settlements.length >= 2) return true;
    }
    return false;
  }

  function episodeDirectedFlight(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    const matched = matchPlaces(original, db);
    const settlements = settlementMatches(matched);
    const base = directedFlight(original, db);
    let origin = base.origin;
    let dest = base.dest;

    if (!dest) {
      const turned = firstSettlementAfter(hay, /(?:повернул(?:а|и)?|идет|ушел|ушла|ушли)\s+на\s+/, settlements);
      dest = turned ? turned.place : dest;
    }
    if (!dest) {
      const toward = hay.match(/(?:^|[^а-я0-9])на\s+([а-я0-9\- ]{3,40}?)\s+направлени/);
      if (toward) dest = earliestSettlementInFragment(toward[1], settlements);
    }
    if (!dest) {
      const headed = firstSettlementAfter(hay, /(?:^|[^а-я0-9])на\s+/, settlements);
      if (headed && /направлени|повернул|идет|ушел|ушла|сторон/.test(hay)) dest = headed.place;
    }
    if ((!origin || !dest) && hasHyphenatedRoadName(original) && settlements.length >= 2) {
      const ordered = settlementsInWrittenOrder(original, settlements, db);
      origin = origin || ordered[0] || null;
      dest = dest || ordered.find((place) => !origin || place.id !== origin.id) || null;
    }
    if (origin && dest && origin.id === dest.id) dest = null;
    return {
      origin: origin,
      dest: dest,
      originOnly: !!(origin && !dest),
      destOnly: !!(!origin && dest),
      pair: !!(origin && dest && origin.id !== dest.id)
    };
  }

  function hasMamayDirectionCue(textNorm) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (/(?:^|[^а-я0-9])(?:ушел|ушла|ушли|повернул(?:а|и)?|идет)\s+на\s+/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])в\s+сторону\s+/.test(hay)) return true;
    if (/(?:^|[^а-я0-9])на\s+[а-я0-9][а-я0-9\- ]{1,40}\s+направлени/.test(hay)) return true;
    if (/направлени[а-я]*\s+(?:на\s+)?мама/.test(hay)) return true;
    return false;
  }

  function isMamayDirection(text, db) {
    const original = String(text || '');
    const hay = normalizeText(original);
    if (!hasMamayDirectionCue(hay)) return false;
    const matched = matchPlaces(original, db);
    if (!matched.some((place) => place && place.id === 'mamay')) return false;
    const flight = episodeDirectedFlight(original, db);
    if (flight.dest && flight.dest.id === 'mamay') return true;
    const settlements = settlementMatches(matched);
    return settlements.length === 1 && settlements[0].id === 'mamay';
  }

  function klimovoMamayRoad(db) {
    const klimovo = placeRecord('klimovo', db);
    const mamay = placeRecord('mamay', db);
    return resolveStopRoad(klimovo, mamay, db);
  }

  function applyMamayDirectionZones(loc, db) {
    const mamay = placeRecord('mamay', db);
    if (!loc || !mamay) return loc;
    const road = klimovoMamayRoad(db);
    loc.highlight = 'threat_circle';
    loc.place = mamay;
    loc.flight = Object.assign({}, loc.flight || {}, {
      dest: mamay,
      destOnly: !(loc.flight && loc.flight.origin),
      pair: !!(loc.flight && loc.flight.origin && loc.flight.origin.id !== mamay.id)
    });
    loc.zones = [
      zoneFromPlace(mamay, 'threat_circle', settlementRadius(mamay), 'medium')
    ];
    if (road) {
      loc.road = road;
      loc.zones.push(zoneFromStopRoad(road, 'medium'));
    }
    return loc;
  }

  function applyEpisodeDirectionZones(loc, flight) {
    if (!loc || !flight) return loc;
    loc.flight = flight;
    loc.highlight = 'threat_circle';
    loc.road = null;
    if (flight.pair) {
      loc.zones = [
        zoneFromPlace(flight.origin, 'threat_circle', settlementRadius(flight.origin), 'high'),
        zoneFromPlace(flight.dest, 'threat_circle', settlementRadius(flight.dest), 'medium')
      ];
      loc.place = {
        id: flight.origin.id + ',' + flight.dest.id,
        name: flight.origin.name + ', ' + flight.dest.name,
        lat: flight.origin.lat,
        lon: flight.origin.lon,
        kind: 'settlement'
      };
      return loc;
    }
    if (flight.destOnly && flight.dest) {
      loc.zones = [
        zoneFromPlace(flight.dest, 'threat_circle', settlementRadius(flight.dest), 'medium')
      ];
      loc.place = flight.dest;
      return loc;
    }
    loc.highlight = 'threat_circle';
    (loc.zones || []).forEach((zone) => {
      zone.level = 'high';
      zone.highlight = 'threat_circle';
    });
    return loc;
  }

  function isFpvContinuationMessage(textNorm, db, original) {
    const hay = String(textNorm || '');
    if (!hay) return false;
    if (isInfoServiceNotice(original || hay, hay)) return false;
    if (hasFpvWord(hay) || /бпла/.test(hay)) return false;
    if (isMissileText(hay) || hasOtboy(hay) || hasCalmWord(hay) || hasNoFixationPhrase(hay)) return false;
    if (/сирен/.test(hay)) return false;
    if (isStrikeClear(hay) || isFpvRedClear(hay) || isCorrection(hay) || isZhdun(hay)) return false;
    const named = matchPlaces(hay, db).some((place) => place && place.id && place.id !== 'gg');
    if (!named) return false;
    if (hasEpisodeDirectionCue(hay, original || hay, db)) return true;
    if (hasFpvContinuationCue(hay)) return true;
    return isBarePlaceContinuation(hay, db);
  }

  function hasActiveFpvEpisode(active, atMs) {
    return (active || []).some((zone) => {
      if (!zone || (zone.kind !== 'fpv' && zone.kind !== 'uav')) return false;
      if (Number.isFinite(atMs) && zonePastTtl(zone, atMs)) return false;
      return true;
    });
  }

  function isEpisodeWalkStop(item) {
    if (!item) return false;
    return item.kind === 'all_clear' || item.kind === 'all_clear_local' || item.kind === 'strike'
      || item.allClear === true || item.localClear === true || item.strikeClear === true
      || item.dashClear === true;
  }

  function collectFpvEpisodeIds(chronoItems) {
    const ids = [];
    let newerAt = null;
    const items = Array.isArray(chronoItems) ? chronoItems : [];
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = items[i];
      if (isEpisodeWalkStop(item)) break;
      if (!isFpvEpisodeItem(item)) continue;
      const at = Date.parse(item.createdAt) || 0;
      if (newerAt != null && newerAt - at > LIVE_FPV_TTL_MS) break;
      ids.push(String(item.id));
      newerAt = at;
    }
    return ids;
  }

  function isClearKind(kind) {
    return kind === 'all_clear' || kind === 'all_clear_local' || kind === 'strike';
  }

  function isThreatKind(kind) {
    return kind === 'fpv' || kind === 'uav' || kind === 'ambush' || kind === 'correction';
  }

  function zoneBelongsToPost(zone, postId) {
    if (!zone || !postId) return false;
    const id = String(postId);
    if (String(zone.postId || '') === id) return true;
    const zoneId = String(zone.id || '');
    return zoneId === id || zoneId.indexOf(id + ':') === 0;
  }

  function ttlForKind(kind) {
    return kind === 'ambush' ? AMBUSH_TTL_MS : LIVE_FPV_TTL_MS;
  }

  function zonePostId(zone) {
    if (!zone) return '';
    if (zone.postId) return String(zone.postId);
    const id = String(zone.id || '');
    const cut = id.indexOf(':');
    return cut >= 0 ? id.slice(0, cut) : id;
  }

  function zonePastTtl(zone, atMs) {
    const started = Date.parse(zone && zone.createdAt) || 0;
    const ttl = zone && zone.ttlMs ? zone.ttlMs : ttlForKind(zone && zone.kind);
    return !!(started && Number.isFinite(atMs) && atMs - started >= ttl);
  }

  function expireActiveZones(active, now, onExpire) {
    if (!Number.isFinite(now)) return;
    for (let i = active.length - 1; i >= 0; i -= 1) {
      const z = active[i];
      if (zonePastTtl(z, now)) {
        if (typeof onExpire === 'function') onExpire(z);
        active.splice(i, 1);
      }
    }
  }

  function parsePosts(posts, db, options) {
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
    let missileAlert = null;
    const postKinds = {};
    const postTexts = {};
    const zoneFate = {};
    const parseNow = options && options.now != null
      ? (typeof options.now === 'number' ? options.now : Date.parse(options.now))
      : NaN;
    let lastDestOnlyFlight = null;

    function noteFate(zone, state, chip) {
      const id = zonePostId(zone);
      if (!id || zoneFate[id]) return;
      zoneFate[id] = { state: state, chip: chip };
    }

    let clearedNow = [];

    function takeZone(index, atMs, chip) {
      const zone = active[index];
      if (!zone) return;
      clearedNow.push(zone);
      if (zonePastTtl(zone, atMs)) noteFate(zone, 'expired', 'истекло');
      else noteFate(zone, 'cleared', chip || 'снято отбоем');
      active.splice(index, 1);
    }

    function clearAll(atMs) {
      for (let i = active.length - 1; i >= 0; i -= 1) takeZone(i, atMs, 'снято отбоем');
    }

    function clearLocal(parsed, atMs) {
      const names = new Set();
      const ids = new Set();
      if (parsed.place) names.add(parsed.place);
      if (parsed.placeId) ids.add(parsed.placeId);
      (parsed.clearPlaces || []).forEach((n) => names.add(n));
      (parsed.clearIds || []).forEach((n) => ids.add(n));
      for (let i = active.length - 1; i >= 0; i -= 1) {
        const z = active[i];
        const samePlace = names.has(z.place);
        const sameRoad = parsed.roadId && z.roadId === parsed.roadId;
        const sameId = (parsed.placeId && z.placeId === parsed.placeId) || ids.has(z.placeId);
        const unknownHit = unknownTokensMatch(z.unknownPlaces, parsed.unknownPlaces);
        if (samePlace || sameRoad || sameId || unknownHit) takeZone(i, atMs, 'снято');
      }
    }

    list.forEach((post) => {
      clearedNow = [];
      const text = post && post.text != null ? String(post.text) : '';
      const textNorm = normalizeText(text);
      const dashClear = isDashClearText(text);
      const dashEdit = dashClear && isEditedPost(post);
      let kind = dashClear ? 'all_clear' : threatTypeOf(textNorm, post, db);
      const infoNotice = !dashClear && isInfoServiceNotice(text, textNorm);
      if (infoNotice) kind = 'info';
      const eventAt = Date.parse(post && post.createdAt) || parseNow;
      if (Number.isFinite(parseNow)) {
        expireActiveZones(active, eventAt, (zone) => noteFate(zone, 'expired', 'истекло'));
      }
      let continuation = false;
      if (!dashClear && !infoNotice && kind === 'info' && isFpvContinuationMessage(textNorm, db, text) && hasActiveFpvEpisode(active, eventAt)) {
        kind = 'fpv';
        continuation = true;
      }
      const loc = pickLocation(text, db, kind === 'ambush' ? 'ambush' : kind);
      if (continuation) {
        applyEpisodeDirectionZones(loc, episodeDirectedFlight(text, db));
      }
      if ((kind === 'fpv' || kind === 'uav') && isMamayDirection(text, db)) {
        applyMamayDirectionZones(loc, db);
      }
      const createdAt = post && post.createdAt ? post.createdAt : '';
      const link = (post && post.link) || (post && post.forward && post.forward.postLink) || '';
      const source = post && post.isForward && post.forward && post.forward.channelTitle
        ? post.forward.channelTitle
        : 'Центр ЕДДС';

      const persistUntilClear = kind === 'ambush';
      const zoneTtlMs = ttlForKind(kind);
      const roadHighlight = loc.highlight === 'road_dash' || loc.highlight === 'fpv_road';

      const item = {
        id: post && post.id != null ? String(post.id) : '',
        kind,
        threatType: kind === 'all_clear' || kind === 'all_clear_local' || kind === 'strike' ? 'clear' : (kind === 'correction' ? 'fpv' : (kind === 'info' ? 'info' : kind)),
        text,
        place: loc.place.name,
        placeId: loc.place.id,
        lat: loc.place.lat,
        lon: loc.place.lon,
        roadId: roadHighlight && loc.road ? loc.road.id : null,
        roadPath: roadHighlight && loc.road ? loc.road.path : null,
        highlight: loc.highlight,
        radius: loc.radius,
        zones: loc.zones,
        createdAt,
        time: formatPostTime(createdAt),
        source,
        url: link,
        isForward: !!(post && post.isForward),
        allClear: kind === 'all_clear',
        localClear: kind === 'all_clear_local',
        strikeClear: kind === 'strike',
        dashClear: dashClear,
        unnamed: false,
        districtThreat: false,
        unknownPlaces: leftoverPlaceTokens(text, db),
        level: kind === 'all_clear' || kind === 'all_clear_local' || kind === 'strike' ? 'low' : (kind === 'info' ? 'low' : (continuation ? 'high' : ((loc.zones || []).some((z) => z.level === 'high') ? 'high' : ((loc.zones || []).some((z) => z.level === 'medium') ? 'medium' : 'high')))),
        feedOnly: kind === 'info',
        infoNotice: !!infoNotice,
        darts: hasDartsWord(text),
        ttlMs: (kind === 'fpv' || kind === 'uav' || kind === 'ambush') ? zoneTtlMs : null
      };

      const reply = replyTargetOf(post);
      let replyHandled = false;
      if (reply && isClearKind(kind)) {
        let targetId = reply.id;
        if (!targetId && reply.text) {
          const want = normalizeText(reply.text);
          Object.keys(postTexts).forEach((id) => {
            if (!targetId && postTexts[id] === want) targetId = id;
          });
        }
        if (targetId && isThreatKind(postKinds[targetId])) {
          for (let i = active.length - 1; i >= 0; i -= 1) {
            if (zoneBelongsToPost(active[i], targetId)) takeZone(i, eventAt, kind === 'strike' ? 'снято' : 'снято отбоем');
          }
          item.replyClear = true;
          item.replyTo = { id: targetId, text: reply.text || postTexts[targetId] || '' };
          item.allClear = false;
          item.localClear = kind !== 'strike';
          item.strikeClear = kind === 'strike';
          if (kind === 'all_clear') {
            item.kind = 'all_clear_local';
            item.threatType = 'clear';
          }
          item.feedOnly = false;
          item.level = 'low';
          replyHandled = true;
        }
      }

      if ((kind === 'fpv' || kind === 'uav' || kind === 'ambush') && loc.unnamed) {
        item.feedOnly = false;
        item.unnamed = true;
        item.districtThreat = true;
        item.place = DISTRICT_UNKNOWN_PLACE;
        item.placeId = null;
        item.lat = null;
        item.lon = null;
        item.zones = [];
        item.highlight = kind === 'ambush' ? 'ambush_circle' : 'threat_circle';
      }

      if (kind === 'fpv' && loc.highlight === 'fpv_road' && loc.road) {
        item.roadId = loc.road.id;
        item.roadPath = loc.road.path;
      }
      if (kind === 'ambush' && loc.highlight === 'road_dash' && loc.road) {
        item.roadId = loc.road.id;
        item.roadPath = loc.road.path;
      }
      if (kind === 'ambush' && loc.highlight === 'ambush_circle') {
        item.roadId = null;
        item.roadPath = null;
      }
      if ((kind === 'fpv' || kind === 'uav') && loc.highlight === 'threat_circle') {
        item.roadId = null;
        item.roadPath = null;
      }

      if (kind === 'info' && post && post.forward && post.forward.channelTitle) {
        item.place = post.forward.channelTitle;
      }
      if (infoNotice) {
        item.kind = 'info';
        item.threatType = 'info';
        item.feedOnly = true;
        item.infoNotice = true;
        item.level = 'low';
        item.allClear = false;
        item.localClear = false;
        item.strikeClear = false;
        item.zones = [];
        item.highlight = 'threat_circle';
      }

      if (dashClear) {
        item.dashClear = true;
        item.kind = 'all_clear';
        item.threatType = 'fpv';
        item.allClear = true;
        item.localClear = false;
        item.strikeClear = false;
        item.level = 'low';
        item.feedOnly = false;
        item.zones = [];
        item.originalText = text;
        item.text = 'Отбой';
      }

      const namedSettlements = settlementsInWrittenOrder(text, settlementMatches(matchPlaces(text, db)), db);
      if (!dashClear && (kind === 'fpv' || kind === 'uav' || kind === 'ambush' || kind === 'correction')) {
        const flight = (loc.flight && (loc.flight.origin || loc.flight.dest)) ? loc.flight : directedFlight(text, db);
        if (flight && flight.origin) {
          const rest = namedSettlements.filter((place) => place.id !== flight.origin.id);
          item.titlePlaces = uniqueShortNames([flight.origin.name].concat(rest.map((place) => place.name)));
        } else {
          item.titlePlaces = uniqueShortNames(namedSettlements.map((place) => place.name));
        }
      }
      if (!dashClear && isStopWheels(textNorm) && !isPossible(textNorm) && !isConfirmedFpv(textNorm) && namedSettlements.length >= 2 && !wantsExplicitRoadStretch(text, textNorm)) {
        item.place = corridorTitle(namedSettlements);
        item.displayTitle = item.place;
        item.titlePlaces = uniqueShortNames(namedSettlements.map((place) => place.name));
      }
      if (!dashClear && (kind === 'fpv' || kind === 'uav') && hasRoadWords(textNorm) && namedSettlements.length >= 2 && !isZhdun(textNorm)) {
        const highwayTitle = highwayAlertTitle(text, textNorm, namedSettlements, db);
        if (highwayTitle) {
          item.place = highwayTitle;
          item.displayTitle = highwayTitle;
          item.titlePlaces = uniqueShortNames(namedSettlements.map((place) => place.name));
        }
      }

      if (isMissileClearText(textNorm)) {
        missileAlert = null;
      } else if (isMissileAlertText(textNorm)) {
        missileAlert = {
          active: true,
          id: item.id,
          text: item.text,
          createdAt: createdAt,
          time: item.time
        };
      }

      if ((kind === 'fpv' || kind === 'uav') && loc.flight && loc.flight.originOnly && lastDestOnlyFlight && lastDestOnlyFlight.dest && loc.flight.origin) {
        const origin = loc.flight.origin;
        const dest = lastDestOnlyFlight.dest;
        loc.zones = [
          zoneFromPlace(origin, 'threat_circle', settlementRadius(origin), 'high'),
          zoneFromPlace(dest, 'threat_circle', settlementRadius(dest), 'medium')
        ];
        loc.place = {
          id: origin.id + ',' + dest.id,
          name: origin.name + ', ' + dest.name,
          lat: origin.lat,
          lon: origin.lon,
          kind: 'settlement'
        };
        loc.flight = { origin: origin, dest: dest, originOnly: false, destOnly: false, pair: true };
        loc.highlight = 'threat_circle';
        item.place = loc.place.name;
        item.placeId = loc.place.id;
        item.lat = loc.place.lat;
        item.lon = loc.place.lon;
        item.zones = loc.zones;
        item.highlight = loc.highlight;
        item.level = 'high';
        item.roadId = null;
        item.roadPath = null;
        for (let i = active.length - 1; i >= 0; i -= 1) {
          const z = active[i];
          if (z.kind === 'fpv' && z.placeId === dest.id && z.level !== 'medium') takeZone(i, eventAt, 'снято');
        }
      }

      if (kind === 'all_clear') lastDestOnlyFlight = null;
      else if ((kind === 'fpv' || kind === 'uav') && loc.flight && loc.flight.destOnly) lastDestOnlyFlight = loc.flight;
      else if (kind !== 'info') lastDestOnlyFlight = null;

      if (!dashClear && !infoNotice && (kind === 'fpv' || kind === 'uav')) {
        attachCorridorRoad(loc, text, db, kind);
        attachFollowupCorridorRoad(loc, text, db, kind, active);
        if (loc.zones && loc.zones.length) {
          item.zones = loc.zones;
          item.highlight = loc.highlight;
        }
      }

      if (replyHandled) {
        lastCorrectionTarget = null;
      } else if (dashClear && dashEdit) {
        for (let i = active.length - 1; i >= 0; i -= 1) {
          if (zoneBelongsToPost(active[i], item.id)) takeZone(i, eventAt, 'снято отбоем');
        }
        item.place = formatClearTitle(titlePlacesFromZones(clearedNow));
        item.placeId = null;
        lastCorrectionTarget = null;
      } else if (dashClear) {
        const episodeIds = clearFpvEpisode(active, feedChrono, eventAt, takeZone);
        const names = [];
        feedChrono.forEach((prev) => {
          if (episodeIds.has(String(prev.id))) names.push.apply(names, titlePlacesFromItem(prev));
        });
        item.place = formatClearTitle(names.length ? names : titlePlacesFromZones(clearedNow));
        item.placeId = null;
        lastClearAt = createdAt;
        lastCorrectionTarget = null;
      } else if (kind === 'all_clear') {
        if (hasDestroyedWord(textNorm) || /(?:^|[^а-я0-9])сбит/.test(textNorm)) {
          item.originalText = text;
          item.text = 'Отбой';
        }
        clearAll(eventAt);
        const clearedIds = new Set(clearedNow.map((zone) => zonePostId(zone)));
        const names = [];
        feedChrono.forEach((prev) => {
          if (clearedIds.has(String(prev.id))) names.push.apply(names, titlePlacesFromItem(prev));
        });
        item.place = formatClearTitle(names.length ? names : titlePlacesFromZones(clearedNow));
        item.placeId = null;
        item.lat = null;
        item.lon = null;
        lastClearAt = createdAt;
        lastCorrectionTarget = null;
      } else if (kind === 'strike') {
        const named = !loc.unnamed;
        if (named) {
          const targets = collectStrikeTargets(loc, db);
          item.clearPlaces = Array.from(targets.names);
          item.clearIds = Array.from(targets.ids);
          for (let i = active.length - 1; i >= 0; i -= 1) {
            const z = active[i];
            if (z.kind === 'ambush' || z.untilClear) continue;
            if (z.kind !== 'fpv' && z.kind !== 'uav') continue;
            if (zoneCoveredByStrike(z, targets, db)) takeZone(i, eventAt, 'снято');
          }
        } else {
          for (let i = active.length - 1; i >= 0; i -= 1) {
            const z = active[i];
            if (z.kind === 'fpv') {
              item.place = z.place;
              item.placeId = z.placeId;
              item.lat = z.lat;
              item.lon = z.lon;
              item.clearPlaces = [z.place];
              item.clearIds = [z.placeId];
              takeZone(i, eventAt, 'снято');
              break;
            }
          }
        }
        if (loc.unnamed && !(item.clearIds && item.clearIds.length)) {
          item.place = 'Климовский район';
          item.placeId = null;
          item.lat = null;
          item.lon = null;
        }
        item.feedOnly = false;
        item.zones = [];
      } else if (kind === 'all_clear_local' && isFpvRedClear(textNorm)) {
        item.fpvRedClear = true;
        item.localClear = true;
        item.threatType = 'fpv';
        item.clearPlaces = [];
        item.clearIds = [];
        item.unknownPlaces = leftoverPlaceTokens(text, db);
        loc.matched.forEach((p) => {
          if (!p || p.id === 'gg') return;
          item.clearPlaces.push(p.name);
          item.clearIds.push(p.id);
        });
        (loc.zones || []).forEach((z) => {
          if (z.place) item.clearPlaces.push(z.place);
          if (z.placeId) item.clearIds.push(z.placeId);
        });
        const named = item.clearIds.length > 0
          || loc.matched.some((p) => p && p.id && p.id !== 'gg')
          || item.unknownPlaces.length > 0;
        if (named) {
          const targets = collectStrikeTargets(loc, db);
          item.clearPlaces = Array.from(new Set(item.clearPlaces.concat(Array.from(targets.names))));
          item.clearIds = Array.from(new Set(item.clearIds.concat(Array.from(targets.ids))));
          if (item.unknownPlaces.length && !loc.matched.some((p) => p && p.id && p.id !== 'gg')) {
            item.place = item.unknownPlaces[0];
            item.placeId = null;
            item.lat = null;
            item.lon = null;
          } else if (loc.place && loc.place.name) {
            item.place = loc.matched.length > 1
              ? loc.matched.filter((p) => p && p.id !== 'gg').map((p) => p.name).join(', ')
              : loc.place.name;
          }
          for (let i = active.length - 1; i >= 0; i -= 1) {
            const z = active[i];
            if (!isFpvClearableZone(z)) continue;
            const unknownHit = unknownTokensMatch(z.unknownPlaces, item.unknownPlaces);
            if (zoneCoveredByFpvClear(z, targets, db) || unknownHit) takeZone(i, eventAt, 'снято отбоем');
          }
        } else {
          const episodeIds = clearFpvEpisode(active, feedChrono, eventAt, takeZone);
          const names = [];
          feedChrono.forEach((prev) => {
            if (episodeIds.has(String(prev.id))) names.push.apply(names, titlePlacesFromItem(prev));
          });
          item.place = formatClearTitle(names.length ? names : titlePlacesFromZones(clearedNow));
          item.placeId = null;
          item.lat = null;
          item.lon = null;
          lastClearAt = createdAt;
        }
        item.feedOnly = false;
        item.zones = [];
        item.level = 'low';
        lastCorrectionTarget = null;
      } else if (kind === 'all_clear_local') {
        item.clearPlaces = [];
        item.clearIds = [];
        item.unknownPlaces = leftoverPlaceTokens(text, db);
        if (loc.place && loc.place.id) {
          item.clearPlaces.push(loc.place.name);
          item.clearIds.push(loc.place.id);
        } else if (item.unknownPlaces.length) {
          item.place = item.unknownPlaces[0];
          item.placeId = null;
          item.lat = null;
          item.lon = null;
        }
        if (loc.road) {
          item.clearPlaces.push(loc.road.name);
          item.clearIds.push(loc.road.id);
        }
        loc.matched.forEach((p) => {
          item.clearPlaces.push(p.name);
          item.clearIds.push(p.id);
        });
        (loc.zones || []).forEach((z) => {
          if (z.place) item.clearPlaces.push(z.place);
          if (z.placeId) item.clearIds.push(z.placeId);
        });
        clearLocal(item, eventAt);
      } else if (kind === 'correction') {
        if (active.length) {
          const prev = active[active.length - 1];
          lastCorrectionTarget = prev.place;
          const prevPost = prev.postId || prev.id;
          for (let i = active.length - 1; i >= 0; i -= 1) {
            if ((active[i].postId || active[i].id) === prevPost) takeZone(i, eventAt, 'снято');
          }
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
          postId: item.id,
          untilClear: false,
          ttlMs: LIVE_FPV_TTL_MS
        });
      } else if ((kind === 'fpv' || kind === 'uav' || kind === 'ambush') && item.districtThreat) {
        active.push({
          id: item.id,
          postId: item.id,
          kind,
          threatType: kind,
          place: item.place,
          placeId: item.placeId,
          lat: null,
          lon: null,
          roadId: null,
          roadPath: null,
          highlight: item.highlight,
          radius: item.radius,
          level: item.level || 'high',
          text: item.text,
          createdAt,
          url: item.url,
          untilClear: persistUntilClear,
          ttlMs: zoneTtlMs,
          unnamed: true,
          districtThreat: true,
          unknownPlaces: item.unknownPlaces || []
        });
      } else if ((kind === 'fpv' || kind === 'uav' || kind === 'ambush') && !item.feedOnly) {
        const zones = (loc.zones && loc.zones.length) ? loc.zones : [{
          place: item.place,
          placeId: item.placeId,
          lat: item.lat,
          lon: item.lon,
          highlight: item.highlight,
          radius: item.radius,
          roadId: item.roadId,
          roadPath: item.roadPath
        }];
        zones.forEach((zone, idx) => {
          active.push({
            id: zones.length > 1 ? item.id + ':' + zone.placeId : item.id,
            postId: item.id,
            kind,
            threatType: kind,
            place: zone.place,
            placeId: zone.placeId,
            lat: zone.lat,
            lon: zone.lon,
            roadId: zone.roadId || (idx === 0 ? item.roadId : null),
            roadPath: zone.roadPath || (idx === 0 ? item.roadPath : null),
            roadFrom: zone.roadFrom || null,
            roadTo: zone.roadTo || null,
            roadFallback: !!zone.roadFallback,
            displayTitle: item.displayTitle || null,
            highlight: zone.highlight || item.highlight,
            radius: zone.radius || item.radius,
            level: zone.level || item.level || 'high',
            text: item.text,
            createdAt,
            url: item.url,
            untilClear: persistUntilClear,
            ttlMs: zoneTtlMs
          });
        });
      }

      const unparsedInfo = classifyUnparsedPost(item, post, db);
      item.unparsed = !!unparsedInfo.unparsed;
      item.unknownWords = unparsedInfo.unknownWords || [];

      postKinds[item.id] = dashClear ? 'all_clear' : (kind === 'correction' ? 'fpv' : kind);
      postTexts[item.id] = textNorm;
      feedChrono.push(item);
    });

    if (Number.isFinite(parseNow)) {
      expireActiveZones(active, parseNow, (zone) => noteFate(zone, 'expired', 'истекло'));
    }

    if (missileAlert) {
      const started = Date.parse(missileAlert.createdAt) || 0;
      const clock = Number.isFinite(parseNow) ? parseNow : Date.now();
      if (started && clock - started >= MISSILE_TTL_MS) missileAlert = null;
    }

    const activePostIds = new Set(active.map((z) => zonePostId(z)));
    feedChrono.forEach((item) => {
      const threat = item.kind === 'fpv' || item.kind === 'uav' || item.kind === 'ambush';
      if (!threat || (item.feedOnly && !item.districtThreat)) {
        item.cardState = null;
        item.ttlChip = null;
        item.ttlGone = false;
        return;
      }
      if (activePostIds.has(String(item.id))) {
        item.cardState = 'active';
        item.ttlChip = null;
        item.ttlGone = false;
        return;
      }
      const fate = zoneFate[String(item.id)];
      if (fate && fate.state === 'cleared') {
        item.cardState = 'cleared';
        item.ttlChip = fate.chip || 'снято отбоем';
        item.ttlGone = true;
        return;
      }
      item.cardState = 'expired';
      item.ttlChip = 'истекло';
      item.ttlGone = true;
    });

    const mapped = active.filter((z) => !z.unnamed && z.lat != null && z.lon != null);
    const activeZones = mapped.filter((z) => !(z.roadPath && z.roadPath.length >= 2));
    const activeRoads = mapped.filter((z) => z.roadPath && z.roadPath.length >= 2);
    const districtThreats = active.filter((z) => z.unnamed || z.districtThreat);
    const allClear = active.length === 0;
    const statusLevel = allClear ? 'low' : (active.some((z) => z.level === 'high') ? 'high' : 'medium');

    return {
      activeZones,
      activeRoads,
      districtThreats,
      allClear,
      lastClearAt,
      feedItems: feedChrono.slice().reverse(),
      statusLevel,
      active,
      missileAlert: missileAlert
    };
  }

  function parseFeed(payload, db) {
    const posts = payload && Array.isArray(payload.posts) ? payload.posts : [];
    // TTL always uses the current clock: stored history may keep an old fetchedAt
    // because the bucket file is rewritten only when posts change.
    const state = parsePosts(posts, db, { now: Date.now() });
    state.channel = payload && payload.channel ? payload.channel : null;
    state.fetchedAt = payload && payload.fetchedAt ? payload.fetchedAt : null;
    state.source = payload && payload.source ? payload.source : null;
    state.daySummary = summarizeToday(state.feedItems, Date.now());
    return state;
  }

  return {
    normalizeText,
    matchPlaces,
    findRoad,
    parsePosts,
    parseFeed,
    summarizeToday,
    moscowDateKey,
    moscowClock,
    LIVE_FPV_TTL_MS,
    AMBUSH_TTL_MS,
    MISSILE_TTL_MS,
    BARE_VYSHKA_PLACE_ID,
    threatTypeOf: function (text, post, db) {
      if (isDashClearText(text)) return 'all_clear';
      const payload = Object.assign({}, post || {}, { text: (post && post.text) || text });
      return threatTypeOf(normalizeText(text), payload, db);
    },
    isInfoServiceNotice: function (text) {
      return isInfoServiceNotice(text, normalizeText(text));
    },
    leftoverPlaceTokens: leftoverPlaceTokens,
    placeLikeUnknownTokens: placeLikeUnknownTokens,
    classifyUnparsedPost: classifyUnparsedPost,
    stopRoadPairKey: stopRoadPairKey,
    stopRoadShardId: stopRoadShardId,
    collectStopRoadKeys: collectStopRoadKeys,
    mergeStopRoadPairs: mergeStopRoadPairs,
    decodeStopRoadPath: decodeStopRoadPath
  };
});
