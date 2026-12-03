import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

describe('Phase F & G — Face Auth Prototype, Consent, Raw Image Blocker & Anti-Spoof Tests', () => {
  let app;
  let store;
  let services;
  let accessToken;
  let userId;

  const device1 = {
    deviceId: 'android-face-proto-dev-1',
    deviceName: 'Pixel 7a',
    platform: 'android',
  };

  beforeEach(async () => {
    const config = makeTestConfig({ MAX_DEVICES_PER_STUDENT: 1 });
    store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    ({ app, services } = createApp({ config, store, authProvider, disableRateLimit: true }));
    void services;

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'face.proto@example.com',
      password: 'Password1234',
      fullName: 'Niharika P',
      phone: '9876543288',
      board: 'AP',
      device: device1,
    });
    accessToken = reg.body.data.tokens.accessToken;
    userId = reg.body.data.user.id;
  });

  it('blocks raw biometric images, enforces explicit consent, issues randomized challenges, and prevents replay', async () => {
    const rawAttempt = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: 'a'.repeat(48),
        consentGranted: true,
        image: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      });
    expect(rawAttempt.status).toBe(400);
    expect(rawAttempt.body.error.code).toBe('RAW_BIOMETRIC_IMAGE_FORBIDDEN');

    const chalRes = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ attemptType: 'enrollment' });
    expect(chalRes.status).toBe(200);
    expect(chalRes.body.data.prototypeMode).toBe(true);
    expect(chalRes.body.data.commercialProductionApproved).toBe(false);
    expect(chalRes.body.data.steps).toHaveLength(3);

    // Without consent must fail
    const noConsent = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalRes.body.data.challengeNonce,
        consentGranted: false,
        encryptedTemplateB64: 'ZW5jcnlwdGVk',
        templateSha256: 'e'.repeat(64),
        livenessScore: 0.88,
        challengesPassed: chalRes.body.data.steps,
      });
    expect(noConsent.status).toBe(403);
    expect(noConsent.body.error.code).toBe('FACE_CONSENT_REQUIRED');

    // Legitimate encrypted template enrollment succeeds
    const enrollOk = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalRes.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: 'AESGCM_LOCAL_WRAPPED_V1==',
        templateSha256: 'f'.repeat(64),
        qualityScore: 0.91,
        livenessScore: 0.87,
        sampleCount: 4,
        challengesPassed: chalRes.body.data.steps,
        outcome: 'passed',
      });
    expect(enrollOk.status).toBe(200);
    expect(enrollOk.body.data.enrolled).toBe(true);
    expect(enrollOk.body.data.user.faceEnrolled).toBe(true);

    // Replay of same challenge nonce rejected
    const replay = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalRes.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: 'AESGCM_LOCAL_WRAPPED_V1==',
        templateSha256: 'f'.repeat(64),
        livenessScore: 0.87,
        challengesPassed: chalRes.body.data.steps,
      });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('FACE_CHALLENGE_ALREADY_USED');
  });

  it('rejects photo/video spoofs, poor lighting, multiple faces, mismatch, and supports template deletion', async () => {
    // Enroll baseline prototype template first
    const chalEnroll = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ attemptType: 'enrollment' });

    await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalEnroll.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: 'AESGCM_LOCAL_WRAPPED_V1==',
        templateSha256: 'c'.repeat(64),
        qualityScore: 0.9,
        livenessScore: 0.89,
        challengesPassed: chalEnroll.body.data.steps,
        outcome: 'passed',
      });

    // 1. Photo print / screen video replay spoof attempt -> SPOOF_DETECTED
    const chalSpoof = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ attemptType: 'login_verify' });

    const spoofRes = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalSpoof.body.data.challengeNonce,
        outcome: 'spoof_suspected',
        similarityScore: 0.86, // static high photo similarity still REJECTED due to spoof!
        livenessScore: 0.32,
        challengesPassed: [],
        failureReason: 'Strong rectangular display glare / screen reflection detected.',
      });
    expect(spoofRes.status).toBe(403);
    expect(spoofRes.body.error.code).toBe('SPOOF_DETECTED');
    expect(
      store.securityEvents.some((e) => e.event_type === 'FACE_SPOOF_ATTACK_DETECTED')
    ).toBe(true);

    // 2. Poor lighting / multiple faces / mismatch edge cases logged accurately
    for (const outcomeCase of [
      { outcome: 'poor_lighting', code: 'FACE_VERIFICATION_FAILED', sim: 0.0, live: 0.25 },
      { outcome: 'multiple_faces', code: 'FACE_VERIFICATION_FAILED', sim: 0.0, live: 0.0 },
      { outcome: 'permission_denied', code: 'FACE_VERIFICATION_FAILED', sim: 0.0, live: 0.0 },
      { outcome: 'camera_unavailable', code: 'FACE_VERIFICATION_FAILED', sim: 0.0, live: 0.0 },
      { outcome: 'passed', code: 'BIOMETRIC_MISMATCH', sim: 0.42, live: 0.88 }, // fails threshold < 0.78
    ]) {
      const ch = await request(app)
        .post('/api/v1/auth/face/challenge')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ attemptType: 'login_verify' });
      const res = await request(app)
        .post('/api/v1/auth/face/verify')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          challengeNonce: ch.body.data.challengeNonce,
          outcome: outcomeCase.outcome,
          similarityScore: outcomeCase.sim,
          livenessScore: outcomeCase.live,
          challengesPassed: ch.body.data.steps,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(outcomeCase.code);
    }

    // 2b. Passing without server-issued challengeNonce MUST be rejected (anti-replay/bypass)
    const bypassRes = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        outcome: 'passed',
        similarityScore: 0.99,
        livenessScore: 0.99,
        challengesPassed: ['LOOK_LEFT', 'BLINK_BOTH_EYES', 'SMILE'],
      });
    expect(bypassRes.status).toBe(400);
    expect(bypassRes.body.error.code).toBe('FACE_CHALLENGE_REQUIRED');

    // 3. Valid live pass -> succeeds and sets face_last_verified_at
    const chalOk = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ attemptType: 'login_verify' });
    const passRes = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        challengeNonce: chalOk.body.data.challengeNonce,
        outcome: 'passed',
        similarityScore: 0.91,
        livenessScore: 0.89,
        challengesPassed: chalOk.body.data.steps,
      });
    expect(passRes.status).toBe(200);
    expect(passRes.body.data.verified).toBe(true);
    const profVerified = await store.getProfileById(userId);
    expect(profVerified.face_consent_at).toBeTruthy();
    expect(profVerified.face_last_verified_at).toBeTruthy();

    // 4. Delete template honors student deletion rights
    const delRes = await request(app)
      .delete('/api/v1/auth/face/template')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);
    const profAfter = await store.getProfileById(userId);
    expect(profAfter.face_enrolled).toBe(false);
    expect(profAfter.face_consent_granted).toBe(false);
  });
});
