import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';
import {
  buildDeviceBindPayload,
  computePublicKeyFingerprint,
} from '../src/utils/deviceCrypto.js';

function createEcdsaP256Identity() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const publicKeySpki = spkiDer.toString('base64');
  const publicKeyFingerprint = computePublicKeyFingerprint(publicKeySpki);
  return {
    publicKeySpki,
    publicKeyFingerprint,
    signDer(payload) {
      return crypto
        .sign('sha256', Buffer.from(payload, 'utf8'), { key: privateKey, dsaEncoding: 'der' })
        .toString('base64');
    },
  };
}

describe('Android Keystore Playback Authorization Regression', () => {
  let app;
  let store;
  let services;
  let authProvider;
  let config;
  let lessonId;

  beforeEach(async () => {
    config = makeTestConfig({
      ENFORCE_STRICT_DEVICE_HEADER: true,
      ENFORCE_MOBILE_OTP_GATE: false,
      MAX_DEVICES_PER_STUDENT: 1,
    });
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    ({ app, services } = createApp({ config, store, authProvider, disableRateLimit: true }));

    // Seed a published YouTube unlisted lesson matching staging QA lesson shape
    const subId = crypto.randomUUID();
    const chId = crypto.randomUUID();
    lessonId = 'c8d79cfb-df03-456f-b1d8-56343da6440b';
    store.subjects.set(subId, {
      id: subId,
      board: 'BOTH',
      slug: 'social-studies',
      title: 'Social Studies',
      display_order: 1,
      is_active: true,
    });
    store.chapters.set(chId, {
      id: chId,
      subject_id: subId,
      chapter_number: 1,
      title: 'Chapter 1: Concept Video Demo',
      display_order: 1,
      board_codes: ['AP', 'TS'],
      status: 'published',
      is_active: true,
    });
    store.lessons.set(lessonId, {
      id: lessonId,
      subject_id: subId,
      chapter_id: chId,
      title: '1.1 New Media Player Demo (YouTube Frame)',
      description: 'Regression test lesson',
      lesson_type: 'concept',
      duration_seconds: 600,
      display_order: 1,
      board_codes: ['AP', 'TS'],
      is_premium: false,
      status: 'published',
      is_active: true,
    });
    store.videoSources.set(lessonId, {
      lesson_id: lessonId,
      provider: 'youtube_unlisted',
      youtube_video_id: 'u-nWzeitptE',
      status: 'published',
    });
  });

  async function registerAndBindKeystoreStudent({ email, rawDeviceId }) {
    const identity = createEcdsaP256Identity();
    const reg = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Password1234',
      fullName: 'Keystore QA Student',
      phone: '9876543211',
      board: 'AP',
      device: {
        deviceId: rawDeviceId,
        deviceName: 'vivo I2223',
        manufacturer: 'vivo',
        osVersion: '15',
        platform: 'android',
      },
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.tokens.accessToken;
    const userId = reg.body.data.user.id;

    const chal = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', rawDeviceId)
      .send({ purpose: 'first_bind', publicKeyFingerprint: identity.publicKeyFingerprint });
    expect(chal.status).toBe(200);

    const payload = buildDeviceBindPayload({
      challengeNonce: chal.body.data.challengeNonce,
      userId,
      deviceId: rawDeviceId,
      publicKeyFingerprint: identity.publicKeyFingerprint,
    });
    const bindRes = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', rawDeviceId)
      .send({
        challengeNonce: chal.body.data.challengeNonce,
        deviceId: rawDeviceId,
        deviceName: 'vivo I2223',
        publicKeySpki: identity.publicKeySpki,
        signature: identity.signDer(payload),
        signatureFormat: 'der',
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      });
    expect(bindRes.status).toBe(200);

    return {
      token,
      userId,
      device: bindRes.body.data.device,
      fingerprint: identity.publicKeyFingerprint,
    };
  }

  it('1. authorizes YouTube playback for a Keystore-backed device with valid X-Device-Key-Fingerprint', async () => {
    const rawDeviceId = 'vivo-i2223-keystore-001';
    const { token, fingerprint } = await registerAndBindKeystoreStudent({
      email: 'ks.valid@example.com',
      rawDeviceId,
    });

    const res = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', rawDeviceId)
      .set('X-Device-Key-Fingerprint', fingerprint)
      .send({ lessonId });

    expect(res.status).toBe(200);
    expect(res.body.data.authorized).toBe(true);
    expect(res.body.data.provider).toBe('youtube_unlisted');
    expect(res.body.data.playback.youtubeVideoId).toBe('u-nWzeitptE');
  });

  it('2. rejects a Keystore-backed device when X-Device-Key-Fingerprint is missing (DEVICE_KEY_REQUIRED)', async () => {
    const rawDeviceId = 'vivo-i2223-keystore-002';
    const { token, userId, device } = await registerAndBindKeystoreStudent({
      email: 'ks.missing@example.com',
      rawDeviceId,
    });

    // HTTP route check (auth middleware rejects missing header)
    const httpRes = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', rawDeviceId)
      .send({ lessonId });
    expect(httpRes.status).toBe(401);
    expect(httpRes.body.error.code).toBe('DEVICE_KEY_REQUIRED');

    // Service-layer defense-in-depth check (verifyDeviceActive rejects missing fingerprint)
    const user = { id: userId, board: 'AP', phone_verified: true, phone_e164: '+919876543211' };
    await expect(
      services.playbackService.authorizePlayback({
        user,
        session: { device_id: device.id },
        device,
        lessonId,
        rawDeviceId,
        publicKeyFingerprint: null,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'DEVICE_KEY_REQUIRED',
    });
  });

  it('3. rejects a Keystore-backed device with an invalid/mismatched fingerprint (DEVICE_KEY_MISMATCH)', async () => {
    const rawDeviceId = 'vivo-i2223-keystore-003';
    const { token, userId, device } = await registerAndBindKeystoreStudent({
      email: 'ks.invalid@example.com',
      rawDeviceId,
    });
    const wrongFingerprint = createEcdsaP256Identity().publicKeyFingerprint;

    const httpRes = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', rawDeviceId)
      .set('X-Device-Key-Fingerprint', wrongFingerprint)
      .send({ lessonId });
    expect(httpRes.status).toBe(401);
    expect(httpRes.body.error.code).toBe('DEVICE_KEY_MISMATCH');

    const user = { id: userId, board: 'AP', phone_verified: true, phone_e164: '+919876543211' };
    await expect(
      services.playbackService.authorizePlayback({
        user,
        session: { device_id: device.id },
        device,
        lessonId,
        rawDeviceId,
        publicKeyFingerprint: wrongFingerprint,
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'DEVICE_KEY_MISMATCH',
    });
  });

  it('4. preserves existing behavior for a non-Keystore device without X-Device-Key-Fingerprint', async () => {
    const rawDeviceId = 'non-keystore-device-004';
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'non.keystore@example.com',
      password: 'Password1234',
      fullName: 'Web QA Student',
      phone: '9876543214',
      board: 'AP',
      device: {
        deviceId: rawDeviceId,
        deviceName: 'Web Browser',
        platform: 'web',
      },
    });
    expect(reg.status).toBe(201);

    const res = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${reg.body.data.tokens.accessToken}`)
      .set('X-Device-Id', rawDeviceId)
      .send({ lessonId });

    expect(res.status).toBe(200);
    expect(res.body.data.authorized).toBe(true);
    expect(res.body.data.playback.youtubeVideoId).toBe('u-nWzeitptE');
  });
});
