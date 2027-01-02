(function (root) {
  'use strict';

  const PREFS_KEY = 'klimovo_push_prefs';
  const GITHUB_PAGES_URL = 'https://temavoropaev1993-creator.github.io/klimovoopasnost/';
  const DEFAULT_PREFS = { mode: 'off', radiusKm: 5, allClear: false, soundHint: true };

  function cfg() {
    return root.KLIMOVO_CONFIG || {};
  }

  function pushUrl() {
    const raw = cfg().pushUrl;
    return raw && String(raw).trim() ? String(raw).trim() : '';
  }

  function vapidPublicKey() {
    const raw = cfg().vapidPublicKey;
    return raw && String(raw).trim() ? String(raw).trim() : '';
  }

  function isSourceCraft() {
    try {
      return /(?:^|\.)sourcecraft\.site$/i.test(root.location.hostname);
    } catch (e) {
      return false;
    }
  }

  function readPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return Object.assign({}, DEFAULT_PREFS);
      const mode = raw.mode === 'district' || raw.mode === 'nearby' || raw.mode === 'off' ? raw.mode : 'off';
      let radiusKm = Number(raw.radiusKm);
      if (!Number.isFinite(radiusKm)) radiusKm = 5;
      radiusKm = Math.min(30, Math.max(1, Math.round(radiusKm)));
      return { mode: mode, radiusKm: radiusKm, allClear: raw.allClear === true };
    } catch (e) {
      return Object.assign({}, DEFAULT_PREFS);
    }
  }

  function writePrefs(prefs) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  function pointsFromPlaces(places) {
    return (Array.isArray(places) ? places : [])
      .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .slice(0, 20)
      .map((p) => ({ lat: p.lat, lon: p.lon }));
  }

  let hooks = {
    getPlaces: function () { return []; },
    openModal: function () {},
    closeModal: function () {},
    showToast: function () {}
  };

  function $(id) {
    return document.getElementById(id);
  }

  function setStatus(text, kind) {
    const el = $('pushStatus');
    if (!el) return;
    el.textContent = text || '';
    el.dataset.kind = kind || '';
  }

  function fillForm(prefs) {
    const mode = prefs.mode || 'off';
    document.querySelectorAll('input[name="pushMode"]').forEach((input) => {
      input.checked = input.value === mode;
    });
    const radius = $('pushRadius');
    if (radius) radius.value = String(prefs.radiusKm || 5);
    const allClear = $('pushAllClear');
    if (allClear) allClear.checked = !!prefs.allClear;
    const nearbyBox = $('pushNearbyBox');
    if (nearbyBox) nearbyBox.hidden = mode !== 'nearby';
  }

  function currentFormPrefs() {
    const picked = document.querySelector('input[name="pushMode"]:checked');
    const mode = picked ? picked.value : 'off';
    const radiusEl = $('pushRadius');
    let radiusKm = radiusEl ? Number(radiusEl.value) : 5;
    if (!Number.isFinite(radiusKm)) radiusKm = 5;
    radiusKm = Math.min(30, Math.max(1, Math.round(radiusKm)));
    const allClearEl = $('pushAllClear');
    return {
      mode: mode,
      radiusKm: radiusKm,
      allClear: !!(allClearEl && allClearEl.checked)
    };
  }

  function supportState() {
    if (isSourceCraft()) {
      return {
        ok: false,
        reason: 'sourcecraft',
        text: 'На этой площадке браузер запрещает уведомления. Откройте версию на GitHub Pages.'
      };
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      return { ok: false, reason: 'unsupported', text: 'Этот браузер не умеет присылать уведомления на телефон.' };
    }
    if (!pushUrl() || !vapidPublicKey()) {
      return { ok: false, reason: 'unconfigured', text: 'Сервер уведомлений ещё не настроен владельцем карты.' };
    }
    return { ok: true };
  }

  async function readyRegistration() {
    const reg = await navigator.serviceWorker.register('./sw.js');
    await navigator.serviceWorker.ready;
    return reg;
  }

  async function postBackend(payload) {
    const res = await fetch(pushUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.error) || ('Сервер ответил ' + res.status));
    }
    return data;
  }

  async function currentSubscription() {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.getRegistration() || await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('sw timeout')), 4000))
    ]);
    if (!reg || !reg.pushManager) return null;
    return reg.pushManager.getSubscription();
  }

  async function subscribe(prefs) {
    const support = supportState();
    if (!support.ok) throw new Error(support.text);
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Разрешите уведомления в браузере, иначе телефон их не покажет.');
    const points = pointsFromPlaces(hooks.getPlaces());
    if (prefs.mode === 'nearby' && !points.length) {
      throw new Error('Сначала сохраните хотя бы одну точку в «Мои точки».');
    }
    const reg = await readyRegistration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey())
      });
    }
    await postBackend({
      action: 'subscribe',
      subscription: sub.toJSON(),
      prefs: { mode: prefs.mode, radiusKm: prefs.radiusKm, allClear: prefs.allClear },
      points: points
    });
    return sub;
  }

  async function unsubscribe() {
    const sub = await currentSubscription();
    if (sub) {
      try {
        if (pushUrl()) {
          await postBackend({ action: 'unsubscribe', subscription: sub.toJSON() });
        }
      } catch (e) {}
      try { await sub.unsubscribe(); } catch (e) {}
    }
  }

  async function applyPrefs(prefs, opts) {
    writePrefs(prefs);
    fillForm(prefs);
    if (prefs.mode === 'off') {
      await unsubscribe();
      setStatus('Уведомления на телефон выключены.', 'ok');
      updateSoundButton();
      return;
    }
    try {
      setStatus('Подключаю уведомления…', '');
      await subscribe(prefs);
      setStatus(prefs.mode === 'nearby'
        ? 'Включено: тревоги рядом с вашими точками, радиус ' + prefs.radiusKm + ' км.'
        : 'Включено: все тревоги района.', 'ok');
    } catch (err) {
      fillForm(prefs);
      const support = supportState();
      if (!support.ok) setStatus('', '');
      else setStatus(err && err.message ? err.message : 'Не удалось включить уведомления.', 'err');
      if (!(opts && opts.silent)) throw err;
    }
    updateSoundButton();
  }

  async function syncPoints() {
    const prefs = readPrefs();
    if (prefs.mode === 'off') return;
    try {
      await subscribe(prefs);
    } catch (e) {}
  }

  function updateSoundButton() {
    const btn = $('soundBtn');
    if (!btn) return;
    const prefs = readPrefs();
    const soundOn = btn.dataset.sound !== 'off';
    if (prefs.mode !== 'off') {
      btn.classList.add('active');
      btn.title = 'Оповещения: звук и уведомления на телефон';
    } else {
      btn.classList.remove('active');
      btn.title = soundOn ? 'Звук и уведомления' : 'Оповещения выключены';
    }
  }

  function renderSupportHint() {
    const hint = $('pushSupportHint');
    const link = $('pushGithubLink');
    const support = supportState();
    if (hint) {
      hint.hidden = !!support.ok;
      hint.textContent = support.ok ? '' : support.text;
    }
    if (link) link.hidden = support.reason !== 'sourcecraft';
    const fieldset = $('pushFieldset');
    if (fieldset) fieldset.disabled = support.reason === 'sourcecraft' || support.reason === 'unsupported';
  }

  async function openSettings() {
    fillForm(readPrefs());
    renderSupportHint();
    const soundToggle = $('soundToggle');
    const soundBtn = $('soundBtn');
    if (soundToggle && soundBtn) soundToggle.checked = soundBtn.dataset.sound !== 'off';
    const prefs = readPrefs();
    const support = supportState();
    if (prefs.mode === 'off') setStatus('Уведомления на телефон выключены.', '');
    else if (!support.ok) setStatus('', '');
    else setStatus('Проверяю подписку…', '');
    hooks.openModal('alertsModal');
    if (prefs.mode !== 'off' && support.ok) {
      try {
        const sub = await Promise.race([
          currentSubscription(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
        ]);
        setStatus(sub ? 'Уведомления на телефон включены.' : 'Подписка не найдена, включите режим ещё раз.', sub ? 'ok' : 'err');
      } catch (e) {
        setStatus('Не удалось проверить подписку.', 'err');
      }
    }
  }

  function bindUi() {
    const soundBtn = $('soundBtn');
    if (soundBtn) {
      soundBtn.onclick = function () {
        openSettings();
      };
    }
    const soundToggle = $('soundToggle');
    if (soundToggle) {
      soundToggle.onchange = function () {
        if (typeof root.klimovoSetSoundEnabled === 'function') {
          root.klimovoSetSoundEnabled(!!soundToggle.checked);
        }
      };
    }
    document.querySelectorAll('input[name="pushMode"]').forEach((input) => {
      input.onchange = function () {
        const prefs = currentFormPrefs();
        fillForm(prefs);
        applyPrefs(prefs, { silent: true }).catch(function () {});
      };
    });
    const radius = $('pushRadius');
    if (radius) {
      radius.onchange = function () {
        const prefs = currentFormPrefs();
        if (prefs.mode === 'off') {
          writePrefs(prefs);
          return;
        }
        applyPrefs(prefs, { silent: true }).catch(function () {});
      };
    }
    const allClear = $('pushAllClear');
    if (allClear) {
      allClear.onchange = function () {
        const prefs = currentFormPrefs();
        if (prefs.mode === 'off') {
          writePrefs(prefs);
          return;
        }
        applyPrefs(prefs, { silent: true }).catch(function () {});
      };
    }
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('message', function (event) {
        const data = event && event.data;
        if (!data || data.type !== 'klimovo-open-post' || !data.postId) return;
        if (typeof root.klimovoFocusPost === 'function') root.klimovoFocusPost(String(data.postId));
      });
    }
    try {
      const params = new URLSearchParams(root.location.search);
      if (params.get('alerts') === '1') setTimeout(openSettings, 400);
    } catch (e) {}
    updateSoundButton();
  }

  function init(options) {
    hooks = Object.assign(hooks, options || {});
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bindUi);
    } else {
      bindUi();
    }
  }

  root.KlimovoPush = {
    init: init,
    openSettings: openSettings,
    syncPoints: syncPoints,
    readPrefs: readPrefs,
    supportState: supportState,
    githubPagesUrl: GITHUB_PAGES_URL
  };
})(typeof window !== 'undefined' ? window : this);
