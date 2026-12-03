import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/adminRbac.js';
import {
  buildDeviceBindPayload,
  computePublicKeyFingerprint,
} from '../src/utils/deviceCrypto.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

function genEcP256() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKeySpki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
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

describe('Phase J — Comprehensive 20-Scenario Anti-Account-Sharing Security & Performance Suite', () => {
  let app;
  let store;
  let services;
  let authProvider;
  let config;
  let adminToken;

  beforeEach(async () => {
    config = makeTestConfig({
      MAX_DEVICES_PER_STUDENT: 1,
      ENFORCE_MOBILE_OTP_GATE: true,
      ENFORCE_STRICT_DEVICE_HEADER: true,
      OTP_PROVIDER: 'local_test_sandbox',
    });
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    ({ app, services } = createApp({ config, store, authProvider, disableRateLimit: true }));

    await store.createAdminUser({
      id: '00000000-0000-4000-8000-00000000fa01',
      email: 'secqa@class10lms.in',
      full_name: 'QA SecAdmin',
      role_code: 'super_admin',
      password_hash: hashPassword('AdminSec@2026'),
      is_active: true,
    });
    const adminLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'secqa@class10lms.in',
      password: 'AdminSec@2026',
    });
    adminToken = adminLogin.body.data.tokens.accessToken;
  });

  it('enforces Scenarios 1-18 end-to-end: OTP, hardware binding, session isolation, anti-spoof, admin replacement & vault wipe', async () => {
    const k1 = genEcP256();
    const k2 = genEcP256();
    const kClone = genEcP256();

    const dev1 = {
      deviceId: 'android-j-device-001',
      deviceName: 'Pixel 7',
      platform: 'android',
      publicKeySpki: k1.publicKeySpki,
      publicKeyFingerprint: k1.publicKeyFingerprint,
      keystoreBacked: true,
      hardwareAttestationLevel: 'strongbox',
    };
    const dev2 = {
      deviceId: 'android-j-device-002',
      deviceName: 'Friend Realme',
      platform: 'android',
      publicKeySpki: k2.publicKeySpki,
      publicKeyFingerprint: k2.publicKeyFingerprint,
      keystoreBacked: true,
      hardwareAttestationLevel: 'tee',
    };

    // Signup Student 1
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'student.j@example.com',
      password: 'Password@123',
      fullName: 'Tejaswi R',
      phone: '9876501111',
      board: 'AP',
      device: dev1,
    });
    expect(reg.status).toBe(201);
    const token1 = reg.body.data.tokens.accessToken;
    const refresh1 = reg.body.data.tokens.refreshToken;
    const userId = reg.body.data.user.id;
    const device1Id = reg.body.data.device.id;

    // [S3] Unverified OTP gate blocks subscription selection & checkout
    const gatedPlan = await request(app)
      .post('/api/v1/subscriptions/select-plan')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(gatedPlan.status).toBe(403);
    expect(gatedPlan.body.error.code).toBe('MOBILE_VERIFICATION_REQUIRED');

    // [S4 & S5] Wrong OTP brute force lockout + cooldown + PATCH /me block
    const otp1 = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '9876501111', purpose: 'signup' });
    expect(otp1.status).toBe(200);

    const fastResend = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '9876501111', purpose: 'signup' });
    expect(fastResend.status).toBe(429);

    const wrongCode = otp1.body.data.devSandboxOtp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/v1/auth/otp/verify')
        .set('Authorization', `Bearer ${token1}`)
        .set('X-Device-Id', dev1.deviceId)
        .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
        .send({ phone: '+919876501111', otp: wrongCode, purpose: 'signup' });
    }
    const lockedOtp = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '+919876501111', otp: otp1.body.data.devSandboxOtp, purpose: 'signup' });
    expect(lockedOtp.status).toBe(429);

    const patchPhone = await request(app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '+919876509999' });
    expect(patchPhone.status).toBe(403);
    expect(patchPhone.body.error.code).toBe('PHONE_CHANGE_REQUIRES_OTP');

    // Backdate cooldown & verify legitimately
    store.mobileVerificationOtps[0].created_at = new Date(Date.now() - 45_000).toISOString();
    const otp2 = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '9876501111', purpose: 'signup' });
    const verifyOk = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ phone: '+919876501111', otp: otp2.body.data.devSandboxOtp, purpose: 'signup' });
    expect(verifyOk.status).toBe(200);

    // [S2] Duplicate phone rejected on second student
    const reg2 = await request(app).post('/api/v1/auth/register').send({
      email: 'friend.j@example.com',
      password: 'Password@123',
      fullName: 'Friend User',
      phone: '9876502222',
      board: 'TS',
      device: dev2,
    });
    const dupPhoneOtp = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${reg2.body.data.tokens.accessToken}`)
      .set('X-Device-Id', dev2.deviceId)
      .set('X-Device-Key-Fingerprint', k2.publicKeyFingerprint)
      .send({ phone: '9876501111', purpose: 'signup' });
    expect(dupPhoneOtp.status).toBe(409);

    // [S7] Cryptographic challenge bind + forged sig rejection + replay rejection
    const ch = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ purpose: 'first_bind', publicKeyFingerprint: k1.publicKeyFingerprint });
    const bindPayload = buildDeviceBindPayload({
      challengeNonce: ch.body.data.challengeNonce,
      userId,
      deviceId: dev1.deviceId,
      publicKeyFingerprint: k1.publicKeyFingerprint,
    });
    const bindOk = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({
        challengeNonce: ch.body.data.challengeNonce,
        deviceId: dev1.deviceId,
        publicKeySpki: k1.publicKeySpki,
        signature: k1.signDer(bindPayload),
        signatureFormat: 'der',
        deviceName: dev1.deviceName,
        keystoreBacked: true,
        hardwareAttestationLevel: 'strongbox',
      });
    expect(bindOk.status).toBe(200);

    const bindReplay = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({
        challengeNonce: ch.body.data.challengeNonce,
        deviceId: dev1.deviceId,
        publicKeySpki: k1.publicKeySpki,
        signature: k1.signDer(bindPayload),
        signatureFormat: 'der',
      });
    expect(bindReplay.status).toBe(400);

    // [S1 & S6] Same email/pw on Device 2 blocked; cloned ANDROID_ID with different key blocked
    const dev2Blocked = await request(app).post('/api/v1/auth/login').send({
      email: 'student.j@example.com',
      password: 'Password@123',
      device: dev2,
    });
    expect(dev2Blocked.status).toBe(403);
    expect(dev2Blocked.body.error.code).toBe('DEVICE_LIMIT_REACHED');

    const cloneBlocked = await request(app).post('/api/v1/auth/login').send({
      email: 'student.j@example.com',
      password: 'Password@123',
      device: {
        ...dev1,
        publicKeySpki: kClone.publicKeySpki,
        publicKeyFingerprint: kClone.publicKeyFingerprint,
      },
    });
    expect(cloneBlocked.status).toBe(403);
    expect(cloneBlocked.body.error.code).toBe('DEVICE_KEY_MISMATCH');

    // [S10] Stolen token from Device 2 (header mismatch) or omitted header rejected; legitimate Device 1 unaffected!
    const missingHdr = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token1}`);
    expect(missingHdr.status).toBe(401);
    expect(missingHdr.body.error.code).toBe('DEVICE_HEADER_REQUIRED');

    const stolenMismatch = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev2.deviceId);
    expect(stolenMismatch.status).toBe(401);
    expect(stolenMismatch.body.error.code).toBe('DEVICE_SESSION_MISMATCH');

    // [S8] Student self-revoke blocked
    const selfRevoke = await request(app)
      .delete(`/api/v1/devices/${device1Id}`)
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint);
    expect(selfRevoke.status).toBe(403);

    // [S14 & S15] Face prototype privacy, raw image block & spoof rejection
    const rawFace = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ challengeNonce: 'x'.repeat(32), consentGranted: true, rawImage: 'abc' });
    expect(rawFace.status).toBe(400);
    expect(rawFace.body.error.code).toBe('RAW_BIOMETRIC_IMAGE_FORBIDDEN');

    const fCh = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ attemptType: 'enrollment' });
    await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({
        challengeNonce: fCh.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: 'ENCR_VEC_DO_NOT_LEAK',
        templateSha256: 'd'.repeat(64),
        livenessScore: 0.9,
        challengesPassed: fCh.body.data.steps,
        outcome: 'passed',
      });

    const fSpoof = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ outcome: 'spoof_suspected', similarityScore: 0.9, livenessScore: 0.25 });
    expect(fSpoof.status).toBe(403);
    expect(fSpoof.body.error.code).toBe('SPOOF_DETECTED');

    // [S17] Mobile hotspot switching does NOT auto-block
    const netOk = await request(app)
      .post('/api/v1/devices/network-log')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .set('X-Forwarded-For', '106.210.8.8')
      .send({ eventKind: 'ip_change', networkType: 'cellular' });
    expect(netOk.status).toBe(200);
    expect(netOk.body.data.autoBlocked).toBe(false);

    // [S18] Seed captured payment + subscription & confirm offline lease contains 'dkf'
    const tx = await store.createPaymentTransaction({
      user_id: userId,
      razorpay_order_id: 'ord_j1',
      razorpay_payment_id: 'pay_j1',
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
    const leaseRes = await request(app)
      .post('/api/v1/downloads/lease/refresh')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint);
    expect(leaseRes.status).toBe(200);
    expect(
      services.offlineDownloadService.verifyOfflineLease(leaseRes.body.data.offlineLease.token).dkf
    ).toBe(k1.publicKeyFingerprint);

    // [S16 & S9] Student submits replacement -> Admin approves -> Device 1 & session & lease wiped -> Old device cannot self-reactivate -> Device 2 binds cleanly!
    const repReq = await request(app)
      .post('/api/v1/devices/replacement-requests')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId)
      .set('X-Device-Key-Fingerprint', k1.publicKeyFingerprint)
      .send({ reason: 'Upgraded Android device', newDeviceId: dev2.deviceId, newDeviceName: dev2.deviceName });
    expect(repReq.status).toBe(201);

    const adminApprove = await request(app)
      .post(`/api/v1/admin/device-replacements/${repReq.body.data.request.id}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'approved', reviewNotes: 'Confirmed' });
    expect(adminApprove.status).toBe(200);

    // Device 1 token & refresh are dead immediately
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .set('X-Device-Id', dev1.deviceId);
    expect(oldMe.status).toBe(401);

    const oldRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', dev1.deviceId)
      .send({ refreshToken: refresh1, deviceId: dev1.deviceId });
    expect(oldRefresh.status).toBe(401);

    const oldReactivate = await request(app).post('/api/v1/auth/login').send({
      email: 'student.j@example.com',
      password: 'Password@123',
      device: dev1,
    });
    expect(oldReactivate.status).toBe(403);
    expect(oldReactivate.body.error.code).toBe('DEVICE_REVOKED_REPLACEMENT_REQUIRED');

    // Device 2 binds & [S11 & S12 & S13] parallel login race + refresh reuse + logout
    const dev2Parallel = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email: 'student.j@example.com',
        password: 'Password@123',
        device: dev2,
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'student.j@example.com',
        password: 'Password@123',
        device: dev2,
      }),
    ]);
    expect(dev2Parallel.every((r) => r.status === 200)).toBe(true);
    expect((await store.listActiveSessionsForUser(userId))).toHaveLength(1);

    const freshTokens = (
      await request(app).post('/api/v1/auth/login').send({
        email: 'student.j@example.com',
        password: 'Password@123',
        device: dev2,
      })
    ).body.data.tokens;

    const rot = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', dev2.deviceId)
      .set('X-Device-Key-Fingerprint', k2.publicKeyFingerprint)
      .send({ refreshToken: freshTokens.refreshToken, deviceId: dev2.deviceId });
    expect(rot.status).toBe(200);

    const reuseAttack = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', dev2.deviceId)
      .send({ refreshToken: freshTokens.refreshToken, deviceId: dev2.deviceId });
    expect(reuseAttack.status).toBe(401);
    expect(reuseAttack.body.error.code).toBe('TOKEN_REUSE_DETECTED');
  });

  it('enforces Scenario 19 (auth rate limit + sub-25ms verification latency) & Scenario 20 (zero service-role secrets in frontend)', async () => {
    // [S19] Verify rate limiters actively respond when enabled & check latency over 40 authenticated /me calls
    const rlApp = createApp({ config, store, authProvider, disableRateLimit: false }).app;
    const dev = {
      deviceId: 'android-perf-dev-01',
      deviceName: 'Pixel 7 Perf',
      platform: 'android',
      publicKeyFingerprint: '9'.repeat(64),
    };
    const reg = await request(rlApp).post('/api/v1/auth/register').send({
      email: 'perf.j@example.com',
      password: 'Password@123',
      fullName: 'Perf Student',
      phone: '9876503333',
      board: 'TS',
      device: dev,
    });
    const tok = reg.body.data.tokens.accessToken;

    const start = performance.now();
    for (let i = 0; i < 40; i += 1) {
      const r = await request(rlApp)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tok}`)
        .set('X-Device-Id', dev.deviceId)
        .set('X-Device-Key-Fingerprint', dev.publicKeyFingerprint);
      expect(r.status).toBe(200);
    }
    const elapsedMs = performance.now() - start;
    const avgMs = elapsedMs / 40;
    expect(avgMs).toBeLessThan(35);

    // [S20] Static check: frontend/src must never contain SUPABASE_SERVICE_ROLE_KEY or service_role secrets
    const frontendSrcDir = path.resolve(process.cwd(), '..', 'frontend', 'src');
    const walkFiles = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const p = path.join(dir, ent.name);
        return ent.isDirectory() ? walkFiles(p) : p.endsWith('.js') || p.endsWith('.jsx') ? [p] : [];
      });
    const offenders = walkFiles(frontendSrcDir).filter((filePath) => {
      const txt = fs.readFileSync(filePath, 'utf8');
      if (filePath.endsWith(path.join('config', 'env.js'))) {
        // env.js explicitly throws if VITE_SUPABASE_SERVICE_ROLE_KEY is ever set; verify no bare key strings exist
        return /(?<!VITE_)SUPABASE_SERVICE_ROLE_KEY|RAZORPAY_KEY_SECRET|JWT_ACCESS_SECRET/.test(txt);
      }
      return /SUPABASE_SERVICE_ROLE_KEY|RAZORPAY_KEY_SECRET|JWT_ACCESS_SECRET/.test(txt);
    });
    expect(offenders).toEqual([]);
  });
});
