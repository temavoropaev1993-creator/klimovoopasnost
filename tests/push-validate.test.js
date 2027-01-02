'use strict';

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const validate = require('../push/validate');
const pushFn = require('../push/index');

const VALID_SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
  keys: {
    p256dh: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
    auth: 'AgICAgICAgICAgICAgICAg'
  }
};

describe('push subscription validation', () => {
  it('accepts a complete subscribe payload', () => {
    const result = validate.validateSubscribeBody({
      action: 'subscribe',
      subscription: VALID_SUB,
      prefs: { mode: 'nearby', radiusKm: 5, allClear: true },
      points: [{ lat: 52.379, lon: 32.197 }]
    });
    assert.equal(result.ok, true);
    assert.equal(result.prefs.mode, 'nearby');
    assert.equal(result.prefs.radiusKm, 5);
    assert.equal(result.points.length, 1);
  });

  it('rejects http endpoints, missing keys and short auth secrets', () => {
    assert.equal(validate.validatePushSubscription({
      endpoint: 'http://fcm.googleapis.com/fcm/send/abc',
      keys: VALID_SUB.keys
    }).ok, false);
    assert.equal(validate.validatePushSubscription({
      endpoint: VALID_SUB.endpoint,
      keys: { p256dh: VALID_SUB.keys.p256dh }
    }).ok, false);
    assert.equal(validate.validatePushSubscription({
      endpoint: VALID_SUB.endpoint,
      keys: { p256dh: VALID_SUB.keys.p256dh, auth: 'short' }
    }).ok, false);
  });

  it('rejects unknown modes, bad radius and nearby mode without points', () => {
    assert.equal(validate.validateSubscribeBody({
      subscription: VALID_SUB,
      prefs: { mode: 'sms' }
    }).ok, false);
    assert.equal(validate.validateSubscribeBody({
      subscription: VALID_SUB,
      prefs: { mode: 'district', radiusKm: 0 }
    }).ok, false);
    assert.equal(validate.validateSubscribeBody({
      subscription: VALID_SUB,
      prefs: { mode: 'nearby', radiusKm: 5 },
      points: []
    }).ok, false);
  });

  it('rejects too many points and coordinates outside the district', () => {
    const many = Array.from({ length: 21 }, () => ({ lat: 52.38, lon: 32.2 }));
    assert.equal(validate.normalizePoints(many).ok, false);
    assert.equal(validate.normalizePoints([{ lat: 55.75, lon: 37.62 }]).ok, false);
    assert.equal(validate.normalizePoints([{ lat: 'x', lon: 32.2 }]).ok, false);
  });

  it('accepts unsubscribe with only the push subscription', () => {
    const result = validate.validateSubscribeBody({
      action: 'unsubscribe',
      subscription: VALID_SUB
    });
    assert.equal(result.ok, true);
    assert.equal(result.action, 'unsubscribe');
  });
});

describe('push function CORS and rate limit', () => {
  beforeEach(() => {
    pushFn.resetRateLimit();
  });

  it('answers OPTIONS for GitHub Pages and localhost', async () => {
    const pages = await pushFn.handler({
      httpMethod: 'OPTIONS',
      headers: { origin: 'https://temavoropaev1993-creator.github.io' }
    }, {});
    assert.equal(pages.statusCode, 204);
    assert.equal(pages.headers['Access-Control-Allow-Origin'], 'https://temavoropaev1993-creator.github.io');
    assert.match(pages.headers['Access-Control-Allow-Methods'], /POST/);

    const local = await pushFn.handler({
      httpMethod: 'OPTIONS',
      headers: { Origin: 'http://localhost:8080' }
    }, {});
    assert.equal(local.headers['Access-Control-Allow-Origin'], 'http://localhost:8080');
  });

  it('returns a public health payload without a private key', async () => {
    const res = await pushFn.handler({
      httpMethod: 'GET',
      headers: { origin: 'https://temavoropaev1993-creator.github.io' }
    }, {});
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body);
    assert.equal(body.ok, true);
    assert.equal(Object.prototype.hasOwnProperty.call(body, 'vapidPrivateKey'), false);
    assert.equal(String(res.body).includes('PRIVATE'), false);
  });

  it('rejects invalid POST bodies and rate-limits a noisy client', async () => {
    const bad = await pushFn.handler({
      httpMethod: 'POST',
      headers: { origin: 'http://localhost:8080', 'x-forwarded-for': '203.0.113.9' },
      body: JSON.stringify({ subscription: { endpoint: 'https://example.com' } })
    }, {});
    assert.equal(bad.statusCode, 400);

    let last = null;
    for (let i = 0; i < 21; i += 1) {
      last = await pushFn.handler({
        httpMethod: 'POST',
        headers: { origin: 'http://localhost:8080', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ action: 'unsubscribe', subscription: VALID_SUB })
      }, {});
    }
    assert.equal(last.statusCode, 429);
  });
});
