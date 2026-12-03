import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

describe('Phase E — Single Active Session & Stolen-Token Device Header Binding', () => {
  let app;
  let store;
  let authProvider;
  let config;

  const device1 = {
    deviceId: 'android-single-sess-dev-1',
    deviceName: 'Redmi Note 13',
    manufacturer: 'Xiaomi',
    osVersion: '14',
    platform: 'android',
    publicKeyFingerprint: 'a'.repeat(64),
    keystoreBacked: true,
    hardwareAttestationLevel: 'tee',
  };

  const device2 = {
    deviceId: 'android-single-sess-dev-2',
    deviceName: 'Samsung A54',
    manufacturer: 'Samsung',
    osVersion: '14',
    platform: 'android',
    publicKeyFingerprint: 'b'.repeat(64),
    keystoreBacked: true,
    hardwareAttestationLevel: 'tee',
  };

  beforeEach(() => {
    config = makeTestConfig({
      MAX_DEVICES_PER_STUDENT: 1,
      ENFORCE_STRICT_DEVICE_HEADER: true,
      CONCURRENT_SESSION_WINDOW_MINUTES: 10,
    });
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    ({ app } = createApp({ config, store, authProvider, disableRateLimit: true }));
  });

  it('rejects stolen access tokens when X-Device-Id or Keystore fingerprint mismatches, or header omitted', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'session.guard@example.com',
      password: 'Password1234',
      fullName: 'Vikram Aditya',
      phone: '9876543250',
      board: 'AP',
      device: device1,
    });
    expect(reg.status).toBe(201);
    const { accessToken } = reg.body.data.tokens;

    // 1. Omitting X-Device-Id when ENFORCE_STRICT_DEVICE_HEADER=true must fail
    const missingHeader = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(missingHeader.status).toBe(401);
    expect(missingHeader.body.error.code).toBe('DEVICE_HEADER_REQUIRED');

    // 2. Presenting stolen token from a different X-Device-Id must fail + audit
    const stolenUse = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Device-Id', device2.deviceId);
    expect(stolenUse.status).toBe(401);
    expect(stolenUse.body.error.code).toBe('DEVICE_SESSION_MISMATCH');
    expect(
      store.securityEvents.some((e) => e.event_type === 'SESSION_DEVICE_HEADER_MISMATCH')
    ).toBe(true);

    // 3. Presenting stolen token with spoofed X-Device-Id but mismatched hardware key fingerprint fails
    const spoofedKeyRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', 'c'.repeat(64));
    expect(spoofedKeyRes.status).toBe(401);
    expect(spoofedKeyRes.body.error.code).toBe('DEVICE_KEY_MISMATCH');
    expect(
      store.securityEvents.some((e) => e.event_type === 'SESSION_KEY_FINGERPRINT_MISMATCH')
    ).toBe(true);

    // 4. Legitimate Device 1 with matching X-Device-Id and X-Device-Key-Fingerprint succeeds
    const validRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint);
    expect(validRes.status).toBe(200);
    expect(validRes.body.data.user.email).toBe('session.guard@example.com');
  });

  it('enforces unconditionally single active session even outside concurrent window while leaving valid Device 1 safe against Device 2', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'one.session@example.com',
      password: 'Password1234',
      fullName: 'Deepika S',
      phone: '9876543251',
      board: 'TS',
      device: device1,
    });
    const userId = reg.body.data.user.id;
    const token1 = reg.body.data.tokens.accessToken;

    // Backdate first session by 3 hours (well past 10-minute concurrent window)
    const oldSession = [...store.sessions.values()].find((s) => s.user_id === userId);
    oldSession.last_activity_at = new Date(Date.now() - 3 * 3600 * 1000).toISOString();

    // Attacker tries logging in from Device 2 -> blocked, AND Device 1 session stays valid!
    const dev2Attempt = await request(app).post('/api/v1/auth/login').send({
      email: 'one.session@example.com',
      password: 'Password1234',
      device: device2,
    });
    expect(dev2Attempt.status).toBe(403);
    expect(dev2Attempt.body.error.code).toBe('DEVICE_LIMIT_REACHED');

    const dev1StillAlive = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint);
    expect(dev1StillAlive.status).toBe(200);

    // Legitimate student logs in again on Device 1 -> prior session is immediately revoked!
    const relogin1 = await request(app).post('/api/v1/auth/login').send({
      email: 'one.session@example.com',
      password: 'Password1234',
      device: device1,
    });
    expect(relogin1.status).toBe(200);
    const token1New = relogin1.body.data.tokens.accessToken;

    const activeSessions = await store.listActiveSessionsForUser(userId);
    expect(activeSessions).toHaveLength(1);

    const oldTokenRejected = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', device1.deviceId);
    expect(oldTokenRejected.status).toBe(401);
    expect(oldTokenRejected.body.error.code).toBe('SESSION_REVOKED');

    // Legitimate IP change via heartbeat on mobile hotspot does NOT log student out!
    const hb1 = await request(app)
      .post('/api/v1/auth/session/heartbeat')
      .set('Authorization', `Bearer ${token1New}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .set('X-Forwarded-For', '49.205.10.22')
      .send({ networkType: 'wifi' });
    expect(hb1.status).toBe(200);
    expect(hb1.body.data.active).toBe(true);

    const hb2 = await request(app)
      .post('/api/v1/auth/session/heartbeat')
      .set('Authorization', `Bearer ${token1New}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .set('X-Forwarded-For', '106.210.44.99')
      .send({ networkType: 'cellular' });
    expect(hb2.status).toBe(200);
    expect(hb2.body.data.ipChanged).toBe(true);
    expect(store.studentNetworkLogs.some((l) => l.event_kind === 'ip_change')).toBe(true);
  });

  it('rejects refresh token reuse and cross-device refresh attempts cleanly', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'refresh.guard@example.com',
      password: 'Password1234',
      fullName: 'Karthik N',
      phone: '9876543252',
      board: 'AP',
      device: device1,
    });
    const refresh1 = reg.body.data.tokens.refreshToken;

    // Cross-device refresh attempt must fail
    const badRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', device2.deviceId)
      .send({ refreshToken: refresh1, deviceId: device2.deviceId });
    expect(badRefresh.status).toBe(403);

    // Valid refresh on Device 1 succeeds & rotates refresh token
    const goodRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .send({ refreshToken: refresh1, deviceId: device1.deviceId });
    expect(goodRefresh.status).toBe(200);
    const { accessToken: rotatedAccess, refreshToken: rotatedRefresh } = goodRefresh.body.data.tokens;
    expect(rotatedRefresh).not.toBe(refresh1);

    // Reuse of stolen old refresh1 immediately revokes the whole session!
    const reuseRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', device1.deviceId)
      .send({ refreshToken: refresh1, deviceId: device1.deviceId });
    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    const rotatedNowDead = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${rotatedAccess}`)
      .set('X-Device-Id', device1.deviceId);
    expect(rotatedNowDead.status).toBe(401);
    expect(rotatedNowDead.body.error.code).toBe('SESSION_REVOKED');
  });

  it('serializes parallel login bursts so strictly 1 active session exists', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'race.test@example.com',
      password: 'Password1234',
      fullName: 'Race Checker',
      phone: '9876543253',
      board: 'TS',
      device: device1,
    });
    const userId = reg.body.data.user.id;

    const results = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email: 'race.test@example.com',
        password: 'Password1234',
        device: device1,
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'race.test@example.com',
        password: 'Password1234',
        device: device1,
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'race.test@example.com',
        password: 'Password1234',
        device: device1,
      }),
    ]);

    expect(results.every((r) => r.status === 200)).toBe(true);
    const activeSessions = await store.listActiveSessionsForUser(userId);
    expect(activeSessions).toHaveLength(1);
  });
});
