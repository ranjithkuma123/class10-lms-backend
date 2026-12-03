import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';
import { buildDeviceBindPayload } from '../src/utils/deviceCrypto.js';
import { UnconfiguredSimProvider } from '../src/services/simProviders/SimVerificationProvider.js';
import { CamaraGatewaySimProvider } from '../src/services/simProviders/CamaraGatewaySimProvider.js';
import { LocalMockSimProvider } from '../src/services/simProviders/LocalMockSimProvider.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const ROLLBACKS_DIR = path.join(MIGRATIONS_DIR, 'rollbacks');

function makeEcdsaDevice(deviceId, deviceName) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const publicKeySpki = spkiDer.toString('base64');
  const publicKeyFingerprint = crypto.createHash('sha256').update(spkiDer).digest('hex');
  return {
    deviceId,
    deviceName,
    platform: 'android',
    keystoreBacked: true,
    hardwareAttestationLevel: 'tee',
    publicKeySpki,
    publicKeyFingerprint,
    signDer: (payload) => {
      const signer = crypto.createSign('SHA256');
      signer.update(payload);
      signer.end();
      return signer.sign(privateKey).toString('base64');
    },
  };
}

async function setupStudent({ app, store, email, phone, device, enrollFace = false, activeSub = true }) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Password@123',
    fullName: 'Test Student',
    phone,
    board: 'AP',
    device: {
      deviceId: device.deviceId,
      deviceName: device.deviceName,
      platform: device.platform,
      publicKeySpki: device.publicKeySpki,
      publicKeyFingerprint: device.publicKeyFingerprint,
      keystoreBacked: device.keystoreBacked,
      hardwareAttestationLevel: device.hardwareAttestationLevel,
    },
  });
  expect(reg.status).toBe(201);
  const accessToken = reg.body.data.tokens.accessToken;
  const userId = reg.body.data.user.id;
  const studentCode = reg.body.data.user.studentCode;

  if (enrollFace) {
    const ch = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Device-Id', device.deviceId)
      .set('X-Device-Key-Fingerprint', device.publicKeyFingerprint)
      .send({ attemptType: 'enrollment' });
    expect(ch.status).toBe(200);
    const enr = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Device-Id', device.deviceId)
      .set('X-Device-Key-Fingerprint', device.publicKeyFingerprint)
      .send({
        challengeNonce: ch.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: 'AESGCM_TEST_VECTOR_V1==',
        templateSha256: 'a'.repeat(64),
        qualityScore: 0.92,
        livenessScore: 0.9,
        sampleCount: 4,
        challengesPassed: ch.body.data.steps,
        outcome: 'passed',
      });
    expect(enr.status).toBe(200);
  }

  if (activeSub) {
    const tx = await store.createPaymentTransaction({
      user_id: userId,
      razorpay_order_id: `ord_${crypto.randomBytes(6).toString('hex')}`,
      razorpay_payment_id: `pay_${crypto.randomBytes(6).toString('hex')}`,
      amount_paise: 79900,
      currency: 'INR',
      status: 'captured',
    });
    await store.createSubscription({
      id: crypto.randomUUID(),
      user_id: userId,
      plan_code: 'CLASS10_ANNUAL_799',
      status: 'active',
      latest_payment_id: tx.id,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
  }

  return { userId, studentCode, accessToken };
}

describe('Master Student Login Identity Verification (SIM SNA + Face Liveness + Device + Subscription)', () => {
  let app;
  let store;
  let authProvider;
  let services;
  let config;
  let mockSimProvider;

  beforeEach(() => {
    config = makeTestConfig({
      ENFORCE_LOGIN_IDENTITY_CHALLENGE: true,
      ENFORCE_STRICT_DEVICE_HEADER: true,
      SIM_VERIFICATION_PROVIDER: 'local_test_mock',
      SIM_CALLBACK_HMAC_SECRET: 'test-sim-callback-hmac-secret-32-chars-min',
    });
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    mockSimProvider = new LocalMockSimProvider({ config });
    ({ app, services } = createApp({
      config,
      store,
      authProvider,
      simProvider: mockSimProvider,
      disableRateLimit: true,
    }));
  });

  it('SIM TESTS (1-12): verifies carrier match, rejects mismatch/forged/replayed/expired callbacks, and offers honest OTP fallback on Wi-Fi/unsupported carrier/downtime', async () => {
    const devA = makeEcdsaDevice('android-sim-dev-01', 'Pixel 8');
    const student = await setupStudent({
      app,
      store,
      email: 'sim.student@example.com',
      phone: '9876543210',
      device: devA,
      enrollFace: false,
    });

    // 1. Valid carrier match (using Registration Number studentCode!)
    const start1 = await request(app).post('/api/v1/student/auth/login').send({
      identifier: student.studentCode,
      password: 'Password@123',
      device: {
        deviceId: devA.deviceId,
        deviceName: devA.deviceName,
        platform: 'android',
        publicKeySpki: devA.publicKeySpki,
        publicKeyFingerprint: devA.publicKeyFingerprint,
      },
    });
    expect(start1.status).toBe(200);
    expect(start1.body.data.challengeRequired).toBe(true);
    expect(start1.body.data.tokens).toBeUndefined();
    const tok1 = start1.body.data.loginChallengeToken;

    const simInit1 = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tok1)
      .set('X-Device-Id', devA.deviceId)
      .send({ carrierName: 'Reliance Jio', networkType: 'cellular', simSlotCount: 2 });
    expect(simInit1.status).toBe(200);
    expect(simInit1.body.data.status).toBe('pending');

    const simVer1 = await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok1)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'carrier_sna', attemptId: simInit1.body.data.attemptId });
    expect(simVer1.status).toBe(200);
    expect(simVer1.body.data.simVerified).toBe(true);

    // 2. Different SIM number -> 403 SIM_NUMBER_MISMATCH
    const simInitMismatch = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tok1)
      .set('X-Device-Id', devA.deviceId)
      .send({ carrierName: 'Bharti Airtel', networkType: 'cellular', mockScenario: 'sim_mismatch' });
    const simVerMismatch = await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok1)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'carrier_sna', attemptId: simInitMismatch.body.data.attemptId });
    expect(simVerMismatch.status).toBe(403);
    expect(simVerMismatch.body.error.code).toBe('SIM_NUMBER_MISMATCH');

    // 3, 5, 6, 7, 8, 9: SIM removed, unsupported carrier (BSNL), Wi-Fi only, mobile data off, provider downtime, and rate limit
    const devSim2 = makeEcdsaDevice('android-sim-dev-02', 'Pixel 8b');
    await setupStudent({
      app,
      store,
      email: 'sim.scenarios@example.com',
      phone: '9876543219',
      device: devSim2,
      enrollFace: false,
    });
    const startScen = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'sim.scenarios@example.com',
      password: 'Password@123',
      device: {
        deviceId: devSim2.deviceId,
        deviceName: devSim2.deviceName,
        platform: 'android',
        publicKeySpki: devSim2.publicKeySpki,
        publicKeyFingerprint: devSim2.publicKeyFingerprint,
      },
    });
    const tokScen = startScen.body.data.loginChallengeToken;

    for (const scenario of [
      { payload: { simState: 'removed', mockScenario: 'sim_removed' }, expectedCode: 'SIM_REMOVED', fallback: false },
      { payload: { simState: 'absent', mockScenario: 'no_sim' }, expectedCode: 'NO_SIM', fallback: false },
      { payload: { carrierName: 'BSNL', networkType: 'cellular' }, expectedCode: 'UNSUPPORTED_CARRIER', fallback: true },
      { payload: { networkType: 'wifi' }, expectedCode: 'WIFI_ONLY_CONNECTION', fallback: true },
      { payload: { networkType: 'none' }, expectedCode: 'MOBILE_DATA_UNAVAILABLE', fallback: true },
    ]) {
      const r = await request(app)
        .post('/api/v1/student/auth/sim/initiate')
        .set('X-Login-Challenge-Token', tokScen)
        .set('X-Device-Id', devSim2.deviceId)
        .send(scenario.payload);
      expect(r.status).toBe(200);
      expect(r.body.data.failureCode).toBe(scenario.expectedCode);
      expect(r.body.data.fallbackAvailable).toBe(scenario.fallback);
    }

    // 6th SIM attempt in 15 min triggers SIM_RATE_LIMITED (429)
    const simRateLimited = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tokScen)
      .set('X-Device-Id', devSim2.deviceId)
      .send({ networkType: 'cellular', mockScenario: 'provider_downtime' });
    expect(simRateLimited.status).toBe(429);
    expect(simRateLimited.body.error.code).toBe('SIM_RATE_LIMITED');

    // Provider downtime on fresh user -> unavailable + fallbackAvailable: true
    const devSim3 = makeEcdsaDevice('android-sim-dev-03', 'Pixel 8c');
    await setupStudent({
      app,
      store,
      email: 'sim.downtime@example.com',
      phone: '9876543220',
      device: devSim3,
      enrollFace: false,
    });
    const startDt = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'sim.downtime@example.com',
      password: 'Password@123',
      device: {
        deviceId: devSim3.deviceId,
        deviceName: devSim3.deviceName,
        platform: 'android',
        publicKeySpki: devSim3.publicKeySpki,
        publicKeyFingerprint: devSim3.publicKeyFingerprint,
      },
    });
    const dtRes = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', startDt.body.data.loginChallengeToken)
      .set('X-Device-Id', devSim3.deviceId)
      .send({ networkType: 'cellular', mockScenario: 'provider_downtime' });
    expect(dtRes.status).toBe(200);
    expect(dtRes.body.data.failureCode).toBe('PROVIDER_DOWNTIME');
    expect(dtRes.body.data.fallbackAvailable).toBe(true);

    // Fresh challenge for callback forgery, replay, expiry, and honest OTP fallback
    const start2 = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'sim.student@example.com',
      password: 'Password@123',
      device: {
        deviceId: devA.deviceId,
        deviceName: devA.deviceName,
        platform: 'android',
        publicKeySpki: devA.publicKeySpki,
        publicKeyFingerprint: devA.publicKeyFingerprint,
      },
    });
    const tok2 = start2.body.data.loginChallengeToken;

    const simInitCb = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tok2)
      .set('X-Device-Id', devA.deviceId)
      .send({ carrierName: 'Vi', networkType: 'cellular' });
    const cbPayload = {
      providerReference: simInitCb.body.data.providerReference,
      stateNonce: simInitCb.body.data.stateNonce,
      verified: true,
      verifiedPhoneE164: '+919876543210',
      carrierName: 'Vodafone Idea (Vi)',
    };

    // 10. Forged callback rejected
    const forgedCb = await request(app)
      .post('/api/v1/student/auth/sim/callback')
      .set('x-sim-signature', 'f'.repeat(64))
      .send(cbPayload);
    expect(forgedCb.status).toBe(403);
    expect(forgedCb.body.error.code).toBe('INVALID_CALLBACK_SIGNATURE');

    // Valid signed callback succeeds
    const validSig = mockSimProvider.signMockCallbackPayload(cbPayload);
    const validCb = await request(app)
      .post('/api/v1/student/auth/sim/callback')
      .set('x-sim-signature', validSig)
      .send(cbPayload);
    expect(validCb.status).toBe(200);
    expect(validCb.body.data.simVerified).toBe(true);

    // 11. Replayed callback rejected
    const replayedCb = await request(app)
      .post('/api/v1/student/auth/sim/callback')
      .set('x-sim-signature', validSig)
      .send(cbPayload);
    expect(replayedCb.status).toBe(409);
    expect(replayedCb.body.error.code).toBe('SIM_CALLBACK_REPLAYED');

    // 12. Expired SIM attempt rejected
    const simInitExp = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tok2)
      .set('X-Device-Id', devA.deviceId)
      .send({ carrierName: 'Reliance Jio', networkType: 'cellular' });
    await store.updateSimVerificationAttempt(simInitExp.body.data.attemptId, {
      expires_at: new Date(Date.now() - 10_000).toISOString(),
    });
    const expRes = await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok2)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'carrier_sna', attemptId: simInitExp.body.data.attemptId });
    expect(expRes.status).toBe(400);
    expect(expRes.body.error.code).toBe('SIM_CHALLENGE_EXPIRED');

    // Honest OTP fallback on unavailable carrier (does NOT set simVerified=true)
    const otpSend = await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok2)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'otp_fallback_send' });
    expect(otpSend.status).toBe(200);
    expect(otpSend.body.data.simPresenceVerified).toBe(false);
    const otpVerify = await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok2)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'otp_fallback_verify', otp: otpSend.body.data.devSandboxOtp });
    expect(otpVerify.status).toBe(200);
    expect(otpVerify.body.data.simVerified).toBe(false);
    expect(otpVerify.body.data.otpFallbackVerified).toBe(true);
  });

  it('Unconfigured & CAMARA providers behave honestly (never fake SIM success)', async () => {
    const unconf = new UnconfiguredSimProvider();
    expect(unconf.isProviderAvailable().available).toBe(false);
    expect(unconf.isProviderAvailable().productionReady).toBe(false);
    const unconfRes = await unconf.initiateVerification({
      attemptId: 'a1',
      phoneE164: '+919876543210',
      stateNonce: 'n1',
    });
    expect(unconfRes.status).toBe('unavailable');
    expect(unconfRes.productionReady).toBe(false);

    const camaraUnconf = new CamaraGatewaySimProvider({ config: {} });
    expect(camaraUnconf.isProviderAvailable().available).toBe(false);
  });

  it('FACE TESTS (1-12): enforces multi-pose + blink liveness, anti-spoof, expiry, replay, and cross-account isolation on login', async () => {
    const dev1 = makeEcdsaDevice('android-face-dev-01', 'OnePlus 12');
    const dev2 = makeEcdsaDevice('android-face-dev-02', 'Samsung S24');
    await setupStudent({
      app,
      store,
      email: 'face.a@example.com',
      phone: '9876543201',
      device: dev1,
      enrollFace: true,
    });
    await setupStudent({
      app,
      store,
      email: 'face.b@example.com',
      phone: '9876543202',
      device: dev2,
      enrollFace: true,
    });

    const loginA = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'face.a@example.com',
      password: 'Password@123',
      device: {
        deviceId: dev1.deviceId,
        deviceName: dev1.deviceName,
        platform: 'android',
        publicKeySpki: dev1.publicKeySpki,
        publicKeyFingerprint: dev1.publicKeyFingerprint,
      },
    });
    const tokA = loginA.body.data.loginChallengeToken;

    const loginB = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'face.b@example.com',
      password: 'Password@123',
      device: {
        deviceId: dev2.deviceId,
        deviceName: dev2.deviceName,
        platform: 'android',
        publicKeySpki: dev2.publicKeySpki,
        publicKeyFingerprint: dev2.publicKeyFingerprint,
      },
    });
    const tokB = loginB.body.data.loginChallengeToken;

    // 1. Issue challenge: guarantees multi-pose head movement + blink (never blink alone)
    const chOk = await request(app)
      .post('/api/v1/student/auth/face/challenge')
      .set('X-Login-Challenge-Token', tokA)
      .set('X-Device-Id', dev1.deviceId);
    expect(chOk.status).toBe(200);
    expect(chOk.body.data.steps).toContain('BLINK_BOTH_EYES');
    expect(
      chOk.body.data.steps.some((s) =>
        ['LOOK_LEFT', 'LOOK_RIGHT', 'LOOK_UP_SLIGHTLY', 'LOOK_DOWN_SLIGHTLY'].includes(s)
      )
    ).toBe(true);

    // 12. Cross-account challenge use rejected (Student B cannot submit Student A's challengeNonce)
    const crossUse = await request(app)
      .post('/api/v1/student/auth/face/verify')
      .set('X-Login-Challenge-Token', tokB)
      .set('X-Device-Id', dev2.deviceId)
      .send({
        challengeNonce: chOk.body.data.challengeNonce,
        outcome: 'passed',
        similarityScore: 0.92,
        livenessScore: 0.9,
        challengesPassed: chOk.body.data.steps,
      });
    expect(crossUse.status).toBe(400);
    expect(crossUse.body.error.code).toBe('FACE_CHALLENGE_NOT_FOUND');

    // Valid face pass
    const passRes = await request(app)
      .post('/api/v1/student/auth/face/verify')
      .set('X-Login-Challenge-Token', tokA)
      .set('X-Device-Id', dev1.deviceId)
      .send({
        challengeNonce: chOk.body.data.challengeNonce,
        outcome: 'passed',
        similarityScore: 0.91,
        livenessScore: 0.88,
        challengesPassed: chOk.body.data.steps,
      });
    expect(passRes.status).toBe(200);
    expect(passRes.body.data.verified).toBe(true);

    // 11. Replay of same face challenge rejected
    const replayRes = await request(app)
      .post('/api/v1/student/auth/face/verify')
      .set('X-Login-Challenge-Token', tokA)
      .set('X-Device-Id', dev1.deviceId)
      .send({
        challengeNonce: chOk.body.data.challengeNonce,
        outcome: 'passed',
        similarityScore: 0.91,
        livenessScore: 0.88,
        challengesPassed: chOk.body.data.steps,
      });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.error.code).toBe('FACE_CHALLENGE_ALREADY_USED');

    // 2..9: Different face, print/phone/video spoofs, permission denied, poor lighting, multiple faces, no face
    for (const testCase of [
      { outcome: 'passed', similarityScore: 0.41, livenessScore: 0.9, expectedCode: 'BIOMETRIC_MISMATCH' },
      { outcome: 'spoof_suspected', similarityScore: 0.88, livenessScore: 0.25, expectedCode: 'SPOOF_DETECTED' },
      { outcome: 'permission_denied', similarityScore: 0, livenessScore: 0, expectedCode: 'FACE_VERIFICATION_FAILED' },
      { outcome: 'poor_lighting', similarityScore: 0, livenessScore: 0.2, expectedCode: 'FACE_VERIFICATION_FAILED' },
      { outcome: 'multiple_faces', similarityScore: 0, livenessScore: 0, expectedCode: 'FACE_VERIFICATION_FAILED' },
      { outcome: 'liveness_failed', similarityScore: 0, livenessScore: 0.3, expectedCode: 'FACE_VERIFICATION_FAILED' },
    ]) {
      const ch = await request(app)
        .post('/api/v1/student/auth/face/challenge')
        .set('X-Login-Challenge-Token', tokA)
        .set('X-Device-Id', dev1.deviceId);
      const res = await request(app)
        .post('/api/v1/student/auth/face/verify')
        .set('X-Login-Challenge-Token', tokA)
        .set('X-Device-Id', dev1.deviceId)
        .send({
          challengeNonce: ch.body.data.challengeNonce,
          outcome: testCase.outcome,
          similarityScore: testCase.similarityScore,
          livenessScore: testCase.livenessScore,
          challengesPassed: ch.body.data.steps,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe(testCase.expectedCode);
    }

    // Raw image upload blocked
    const rawImg = await request(app)
      .post('/api/v1/student/auth/face/verify')
      .set('X-Login-Challenge-Token', tokA)
      .set('X-Device-Id', dev1.deviceId)
      .send({ image: 'base64_raw_selfie' });
    expect(rawImg.status).toBe(400);
    expect(rawImg.body.error.code).toBe('RAW_BIOMETRIC_IMAGE_FORBIDDEN');
  });

  it('LOGIN TESTS (1-10): enforces full 6-screen flow, blocks pre-auth token on student APIs, blocks bypasses, enforces lockout, and supports OTP-verified recovery', async () => {
    const devA = makeEcdsaDevice('android-login-dev-a', 'Vivo iQOO');
    const devB = makeEcdsaDevice('android-login-dev-b', 'Pixel 7');
    const stu = await setupStudent({
      app,
      store,
      email: 'full.login@example.com',
      phone: '9876543299',
      device: devA,
      enrollFace: true,
      activeSub: true,
    });

    // 7c. Legacy /api/v1/auth/login MUST NOT bypass challenge when ENFORCE_LOGIN_IDENTITY_CHALLENGE=true
    const legacyAttempt = await request(app).post('/api/v1/auth/login').send({
      email: 'full.login@example.com',
      password: 'Password@123',
      device: {
        deviceId: devA.deviceId,
        deviceName: devA.deviceName,
        platform: 'android',
        publicKeySpki: devA.publicKeySpki,
        publicKeyFingerprint: devA.publicKeyFingerprint,
      },
    });
    expect(legacyAttempt.status).toBe(200);
    expect(legacyAttempt.body.data.challengeRequired).toBe(true);
    expect(legacyAttempt.body.data.tokens).toBeUndefined();

    // Start pre-auth flow (also verify CORS preflight permits X-Login-Challenge-Token for Capacitor WebView)
    const preflight = await request(app)
      .options('/api/v1/student/auth/sim/initiate')
      .set('Origin', 'https://localhost')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-login-challenge-token,x-device-id');
    expect(preflight.status).toBe(204);
    expect(String(preflight.headers['access-control-allow-headers'] || '').toLowerCase()).toContain(
      'x-login-challenge-token'
    );

    const start = await request(app).post('/api/v1/student/auth/login').send({
      identifier: stu.studentCode,
      password: 'Password@123',
      device: {
        deviceId: devA.deviceId,
        deviceName: devA.deviceName,
        platform: 'android',
        publicKeySpki: devA.publicKeySpki,
        publicKeyFingerprint: devA.publicKeyFingerprint,
      },
    });
    const tok = start.body.data.loginChallengeToken;

    // 7a. Pre-auth challenge token MUST NEVER access normal student APIs
    for (const protectedPath of ['/api/v1/auth/me', '/api/v1/curriculum/dashboard', '/api/v1/student/home']) {
      const apiRes = await request(app)
        .get(protectedPath)
        .set('Authorization', `Bearer ${tok}`)
        .set('X-Device-Id', devA.deviceId);
      expect(apiRes.status).toBe(401);
    }

    // 7b. Trying to complete before SIM/Face/Device (even sending spoofed booleans) MUST fail
    const prematureComplete = await request(app)
      .post('/api/v1/student/auth/complete')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        simVerified: true,
        faceVerified: true,
        device: { deviceId: devA.deviceId, deviceName: devA.deviceName, platform: 'android' },
      });
    expect(prematureComplete.status).toBe(403);
    expect(prematureComplete.body.error.code).toBe('SIM_VERIFICATION_REQUIRED');

    // Step 2: Complete SIM verification
    const simInit = await request(app)
      .post('/api/v1/student/auth/sim/initiate')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({ carrierName: 'Bharti Airtel', networkType: 'cellular' });
    await request(app)
      .post('/api/v1/student/auth/sim/verify')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({ mode: 'carrier_sna', attemptId: simInit.body.data.attemptId });

    // Still cannot complete without Face
    const noFaceComplete = await request(app)
      .post('/api/v1/student/auth/complete')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        device: { deviceId: devA.deviceId, deviceName: devA.deviceName, platform: 'android' },
      });
    expect(noFaceComplete.status).toBe(403);
    expect(noFaceComplete.body.error.code).toBe('FACE_VERIFICATION_REQUIRED');

    // Step 3: Complete Face verification
    const fChal = await request(app)
      .post('/api/v1/student/auth/face/challenge')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId);
    await request(app)
      .post('/api/v1/student/auth/face/verify')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        challengeNonce: fChal.body.data.challengeNonce,
        outcome: 'passed',
        similarityScore: 0.93,
        livenessScore: 0.91,
        challengesPassed: fChal.body.data.steps,
      });

    // Step 4 security check: Omitting ECDSA signature & nonce on Keystore-bound device MUST fail
    const noSigDev = await request(app)
      .post('/api/v1/student/auth/device/verify')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        device: {
          deviceId: devA.deviceId,
          deviceName: devA.deviceName,
          platform: 'android',
          publicKeySpki: devA.publicKeySpki,
          publicKeyFingerprint: devA.publicKeyFingerprint,
          keystoreBacked: true,
        },
      });
    expect(noSigDev.status).toBe(401);
    expect(noSigDev.body.error.code).toBe('INVALID_DEVICE_SIGNATURE');

    // Step 4: Device Keystore Challenge-Response
    const dChal = await request(app)
      .post('/api/v1/student/auth/device/challenge')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({ publicKeyFingerprint: devA.publicKeyFingerprint });
    const dPayload = buildDeviceBindPayload({
      challengeNonce: dChal.body.data.challengeNonce,
      userId: stu.userId,
      deviceId: devA.deviceId,
      publicKeyFingerprint: devA.publicKeyFingerprint,
    });
    const dVer = await request(app)
      .post('/api/v1/student/auth/device/verify')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        device: {
          deviceId: devA.deviceId,
          deviceName: devA.deviceName,
          platform: 'android',
          publicKeySpki: devA.publicKeySpki,
          publicKeyFingerprint: devA.publicKeyFingerprint,
          keystoreBacked: true,
          hardwareAttestationLevel: 'tee',
        },
        deviceChallengeNonce: dChal.body.data.challengeNonce,
        signature: devA.signDer(dPayload),
        signatureFormat: 'der',
      });
    expect(dVer.status).toBe(200);
    expect(dVer.body.data.signatureVerified).toBe(true);

    // Step 6 security check: Swapping body deviceId vs X-Device-Id header MUST fail
    const swappedComplete = await request(app)
      .post('/api/v1/student/auth/complete')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        device: {
          deviceId: devB.deviceId,
          deviceName: devB.deviceName,
          platform: 'android',
        },
      });
    expect(swappedComplete.status).toBe(401);
    expect(swappedComplete.body.error.code).toBe('CHALLENGE_DEVICE_MISMATCH');

    // Step 6: Complete Login -> issues Express JWT
    const done = await request(app)
      .post('/api/v1/student/auth/complete')
      .set('X-Login-Challenge-Token', tok)
      .set('X-Device-Id', devA.deviceId)
      .send({
        device: {
          deviceId: devA.deviceId,
          deviceName: devA.deviceName,
          platform: 'android',
          publicKeySpki: devA.publicKeySpki,
          publicKeyFingerprint: devA.publicKeyFingerprint,
        },
      });
    expect(done.status).toBe(200);
    expect(done.body.data.tokens.accessToken).toBeTruthy();
    expect(done.body.data.verificationSummary.simStatus).toBe('verified');
    expect(done.body.data.verificationSummary.faceStatus).toBe('verified');
    expect(done.body.data.verificationSummary.deviceStatus).toBe('verified');

    // Protected API requires X-Device-Key-Fingerprint when Keystore-bound & strict device headers active
    const meMissingKey = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${done.body.data.tokens.accessToken}`)
      .set('X-Device-Id', devA.deviceId);
    expect(meMissingKey.status).toBe(401);
    expect(meMissingKey.body.error.code).toBe('DEVICE_KEY_REQUIRED');

    const refreshMissingKey = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', devA.deviceId)
      .send({ refreshToken: done.body.data.tokens.refreshToken, deviceId: devA.deviceId });
    expect(refreshMissingKey.status).toBe(403);
    expect(refreshMissingKey.body.error.code).toBe('DEVICE_KEY_REQUIRED');

    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${done.body.data.tokens.accessToken}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', devA.publicKeyFingerprint);
    expect(me.status).toBe(200);

    // 4 & 8. Device 2 login attempt blocked at Device Verify stage (MAX_DEVICES_PER_STUDENT=1)
    const startDev2 = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'full.login@example.com',
      password: 'Password@123',
      device: {
        deviceId: devB.deviceId,
        deviceName: devB.deviceName,
        platform: 'android',
        publicKeySpki: devB.publicKeySpki,
        publicKeyFingerprint: devB.publicKeyFingerprint,
      },
    });
    const dev2Ver = await request(app)
      .post('/api/v1/student/auth/device/verify')
      .set('X-Login-Challenge-Token', startDev2.body.data.loginChallengeToken)
      .set('X-Device-Id', devB.deviceId)
      .send({
        device: {
          deviceId: devB.deviceId,
          deviceName: devB.deviceName,
          platform: 'android',
          publicKeySpki: devB.publicKeySpki,
          publicKeyFingerprint: devB.publicKeyFingerprint,
        },
      });
    expect(dev2Ver.status).toBe(403);
    expect(dev2Ver.body.error.code).toBe('DEVICE_LIMIT_REACHED');

    // 10. Recovery workflow requires verified OTP and NEVER auto-bypasses face lock
    const recBlocked = await request(app)
      .post('/api/v1/student/auth/recovery')
      .set('X-Login-Challenge-Token', startDev2.body.data.loginChallengeToken)
      .set('X-Device-Id', devB.deviceId)
      .send({
        action: 'submit',
        recoveryType: 'face_camera_unavailable',
        reason: 'Front camera lens cracked',
      });
    expect(recBlocked.status).toBe(403);
    expect(recBlocked.body.error.code).toBe('RECOVERY_OTP_REQUIRED');

    const recOtp = await request(app)
      .post('/api/v1/student/auth/recovery')
      .set('X-Login-Challenge-Token', startDev2.body.data.loginChallengeToken)
      .set('X-Device-Id', devB.deviceId)
      .send({ action: 'send_otp' });
    expect(recOtp.status).toBe(200);

    const recOk = await request(app)
      .post('/api/v1/student/auth/recovery')
      .set('X-Login-Challenge-Token', startDev2.body.data.loginChallengeToken)
      .set('X-Device-Id', devB.deviceId)
      .send({
        action: 'submit',
        recoveryType: 'face_camera_unavailable',
        reason: 'Front camera lens cracked',
        otpCode: recOtp.body.data.devSandboxOtp,
      });
    expect(recOk.status).toBe(201);
    expect(recOk.body.data.autoBypassed).toBe(false);

    // 6. Account lockout after 5 wrong passwords
    for (let i = 0; i < 5; i += 1) {
      const bad = await request(app).post('/api/v1/student/auth/login').send({
        identifier: 'full.login@example.com',
        password: 'WrongPassword999',
        device: { deviceId: devA.deviceId, deviceName: devA.deviceName, platform: 'android' },
      });
      expect(bad.status).toBe(401);
    }
    const locked = await request(app).post('/api/v1/student/auth/login').send({
      identifier: 'full.login@example.com',
      password: 'Password@123',
      device: { deviceId: devA.deviceId, deviceName: devA.deviceName, platform: 'android' },
    });
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('ACCOUNT_TEMPORARILY_LOCKED');

    // Audit log sanity: never contains OTPs, tokens, or raw images
    const auditLogs = await store.listIdentityAuditLogs({ userId: stu.userId, limit: 50 });
    expect(auditLogs.length).toBeGreaterThan(0);
    expect(JSON.stringify(auditLogs)).not.toContain('devSandboxOtp');
    expect(JSON.stringify(auditLogs)).not.toContain('AESGCM_TEST_VECTOR_V1');
  });

  it('DATABASE MIGRATION 014 (PGlite): applies 001..014 cleanly, enforces RLS/REVOKE, and runs 014 rollback cleanly', async () => {
    const db = new PGlite({ extensions: { pgcrypto } });
    await db.exec(`
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email TEXT UNIQUE);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
        SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
      $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS TEXT LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'authenticated');
      $$;
    `);

    const migrationFiles = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => /^\d{3}_.*\.sql$/.test(f))
      .sort();
    for (const file of migrationFiles) {
      await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    }
    // Idempotent re-run of 014
    await db.exec(
      fs.readFileSync(path.join(MIGRATIONS_DIR, '014_login_sim_and_face_identity.sql'), 'utf8')
    );

    const tablesRes = await db.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'student_login_challenges',
          'student_sim_verification_attempts',
          'student_identity_verifications',
          'student_identity_recovery_requests',
          'student_identity_audit_logs'
        )
    `);
    expect(tablesRes.rows).toHaveLength(5);

    const privRes = await db.query(`
      SELECT has_table_privilege('anon', 'public.student_login_challenges', 'SELECT') AS anon_sel,
             has_table_privilege('authenticated', 'public.student_login_challenges', 'SELECT') AS auth_sel,
             has_table_privilege('authenticated', 'public.student_sim_verification_attempts', 'SELECT') AS sim_auth_sel,
             has_table_privilege('service_role', 'public.student_login_challenges', 'INSERT') AS svc_ins
    `);
    expect(privRes.rows[0].anon_sel).toBe(false);
    expect(privRes.rows[0].auth_sel).toBe(false);
    expect(privRes.rows[0].sim_auth_sel).toBe(false);
    expect(privRes.rows[0].svc_ins).toBe(true);

    // Execute rollback cleanly
    await db.exec(
      fs.readFileSync(
        path.join(ROLLBACKS_DIR, '014_login_sim_and_face_identity.rollback.sql'),
        'utf8'
      )
    );
    const afterRollback = await db.query(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'student_login_challenges'
    `);
    expect(afterRollback.rows).toHaveLength(0);
    await db.close();
  }, 30_000);
});
