import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/adminRbac.js';
import { sha256Hex } from '../src/utils/crypto.js';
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

describe('Phase N — Physical Readiness Support & Complete Security Regression (Student A vs Student B)', () => {
  const tmpDirs = [];

  afterEach(() => {
    while (tmpDirs.length > 0) {
      fs.rmSync(tmpDirs.pop(), { recursive: true, force: true });
    }
  });

  function setupTestEnv() {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'c10-phasen-'));
    tmpDirs.push(tmpRoot);
    const offlineDir = path.join(tmpRoot, 'offline_videos');
    const tempDir = path.join(tmpRoot, 'tmp_jobs');
    fs.mkdirSync(offlineDir, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });

    const config = makeTestConfig({
      MAX_DEVICES_PER_STUDENT: 1,
      ENFORCE_MOBILE_OTP_GATE: true,
      ENFORCE_STRICT_DEVICE_HEADER: true,
      OTP_PROVIDER: 'local_test_sandbox',
      OFFLINE_VIDEO_STORAGE_PROVIDER: 'persistent_disk',
      OFFLINE_VIDEO_STORAGE_DIR: offlineDir,
      OFFLINE_VIDEO_TEMP_DIR: tempDir,
      RESOURCES_UPLOAD_DIR: path.join(tmpRoot, 'resources'),
    });
    const store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    const { app, services } = createApp({ config, store, authProvider, disableRateLimit: true });
    return { app, store, services, offlineDir };
  }

  it('validates expired OTP, reused OTP HTTP rejection, expired session blocking, and face no-face telemetry', async () => {
    const { app, store } = setupTestEnv();
    const keyA = genEcP256();
    const devA = {
      deviceId: 'phasen-device-a-001',
      deviceName: 'iQOO Test Device',
      platform: 'android',
      publicKeySpki: keyA.publicKeySpki,
      publicKeyFingerprint: keyA.publicKeyFingerprint,
      keystoreBacked: true,
      hardwareAttestationLevel: 'tee',
    };

    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'QA Student A',
      email: 'qa.student.a+phasen@example.com',
      phone: '9876540001',
      password: 'TestPass@StudentA1',
      board: 'AP',
      device: devA,
    });
    expect(regA.status).toBe(201);
    const tokenA = regA.body.data.tokens.accessToken;
    const refreshA = regA.body.data.tokens.refreshToken;
    const studentAId = regA.body.data.user.id;

    // A.4 Expired OTP MUST reject cleanly without verifying phone
    const otp1 = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ phone: '+919876540001', purpose: 'signup' });
    expect(otp1.status).toBe(200);
    const code1 = otp1.body.data.devSandboxOtp;

    const otpRow1 = store.mobileVerificationOtps[0];
    otpRow1.expires_at = new Date(Date.now() - 10_000).toISOString();
    otpRow1.created_at = new Date(Date.now() - 60_000).toISOString();

    const expiredVerify = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ phone: '+919876540001', otp: code1, purpose: 'signup' });
    expect(expiredVerify.status).toBe(400);
    expect((await store.getProfileById(studentAId)).phone_verified).toBe(false);

    // A.5 Fresh OTP succeeds once, then HTTP replay of exact same OTP is rejected
    const otp2 = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ phone: '+919876540001', purpose: 'signup' });
    expect(otp2.status).toBe(200);
    const code2 = otp2.body.data.devSandboxOtp;

    const okVerify = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ phone: '+919876540001', otp: code2, purpose: 'signup' });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.user.phoneVerified).toBe(true);

    const replayVerify = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ phone: '+919876540001', otp: code2, purpose: 'signup' });
    expect(replayVerify.status).toBe(400);

    // D.8 Before enrollment, /face/verify fails safely with 409 FACE_NOT_ENROLLED; after enrollment, no-face/liveness failure logs telemetry & returns 403
    const unEnrolledVerify = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({
        outcome: 'liveness_failed',
        similarityScore: 0,
        livenessScore: 0,
        challengesPassed: [],
        failureReason: 'Face not detected inside frame before timeout.',
      });
    expect(unEnrolledVerify.status).toBe(409);
    expect(unEnrolledVerify.body.error.code).toBe('FACE_NOT_ENROLLED');

    const enrollChal = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ attemptType: 'enrollment' });
    expect(enrollChal.status).toBe(200);

    const encPayloadB64 = Buffer.from('qa-encrypted-face-template-bytes', 'utf8').toString('base64');
    const enrollRes = await request(app)
      .post('/api/v1/auth/face/enroll')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({
        challengeNonce: enrollChal.body.data.challengeNonce,
        consentGranted: true,
        encryptedTemplateB64: encPayloadB64,
        templateSha256: sha256Hex(encPayloadB64),
        qualityScore: 0.92,
        livenessScore: 0.91,
        sampleCount: 3,
        challengesPassed: enrollChal.body.data.steps,
        outcome: 'passed',
      });
    expect(enrollRes.status).toBe(200);
    expect(enrollRes.body.data.enrolled).toBe(true);

    const verifyChal = await request(app)
      .post('/api/v1/auth/face/challenge')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ attemptType: 'login_verify' });
    expect(verifyChal.status).toBe(200);

    const noFace = await request(app)
      .post('/api/v1/auth/face/verify')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({
        challengeNonce: verifyChal.body.data.challengeNonce,
        outcome: 'liveness_failed',
        similarityScore: 0,
        livenessScore: 0,
        challengesPassed: [],
        failureReason: 'Face not detected inside frame before timeout.',
      });
    expect(noFace.status).toBe(403);
    expect(noFace.body.error.code).toBe('FACE_VERIFICATION_FAILED');

    // C.4 Expired session rejects /auth/me, /auth/session/heartbeat, and /auth/refresh
    const activeSession = [...store.sessions.values()].find((s) => s.user_id === studentAId && !s.is_revoked);
    activeSession.expires_at = new Date(Date.now() - 5_000).toISOString();

    const expMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint);
    expect(expMe.status).toBe(401);
    expect(expMe.body.error.code).toBe('SESSION_EXPIRED');

    const expHb = await request(app)
      .post('/api/v1/auth/session/heartbeat')
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ networkType: 'cellular' });
    expect(expHb.status).toBe(401);
    expect(expHb.body.error.code).toBe('SESSION_EXPIRED');

    const expRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint)
      .send({ refreshToken: refreshA, deviceId: devA.deviceId });
    expect(expRefresh.status).toBe(401);
    expect(expRefresh.body.error.code).toBe('SESSION_REVOKED');
  });

  it('enforces strict Student A vs Student B cross-tenant isolation, RBAC on admin replacement, and subscription expiry on offline lease', async () => {
    const { app, store, offlineDir } = setupTestEnv();
    const keyA = genEcP256();
    const keyB = genEcP256();

    const devA = {
      deviceId: 'phasen-stu-a-dev1',
      deviceName: 'Student A Phone',
      platform: 'android',
      publicKeySpki: keyA.publicKeySpki,
      publicKeyFingerprint: keyA.publicKeyFingerprint,
      keystoreBacked: true,
      hardwareAttestationLevel: 'tee',
    };
    const devB = {
      deviceId: 'phasen-stu-b-dev1',
      deviceName: 'Student B Phone',
      platform: 'android',
      publicKeySpki: keyB.publicKeySpki,
      publicKeyFingerprint: keyB.publicKeyFingerprint,
      keystoreBacked: true,
      hardwareAttestationLevel: 'tee',
    };

    const regA = await request(app).post('/api/v1/auth/register').send({
      fullName: 'QA Student A',
      email: 'qa.student.a.iso@example.com',
      phone: '9876540011',
      password: 'TestPass@StudentA1',
      board: 'AP',
      device: devA,
    });
    const regB = await request(app).post('/api/v1/auth/register').send({
      fullName: 'QA Student B',
      email: 'qa.student.b.iso@example.com',
      phone: '9876540022',
      password: 'TestPass@StudentB1',
      board: 'TS',
      device: devB,
    });
    const stuA = regA.body.data.user.id;
    const stuB = regB.body.data.user.id;
    const tokA = regA.body.data.tokens.accessToken;
    const tokB = regB.body.data.tokens.accessToken;

    // Verify mobile OTP for both test accounts (sandbox)
    for (const [tok, ph, dev, fp] of [
      [tokA, '+919876540011', devA.deviceId, keyA.publicKeyFingerprint],
      [tokB, '+919876540022', devB.deviceId, keyB.publicKeyFingerprint],
    ]) {
      const s = await request(app)
        .post('/api/v1/auth/otp/send')
        .set('Authorization', `Bearer ${tok}`)
        .set('X-Device-Id', dev)
        .set('X-Device-Key-Fingerprint', fp)
        .send({ phone: ph, purpose: 'signup' });
      const v = await request(app)
        .post('/api/v1/auth/otp/verify')
        .set('Authorization', `Bearer ${tok}`)
        .set('X-Device-Id', dev)
        .set('X-Device-Key-Fingerprint', fp)
        .send({ phone: ph, otp: s.body.data.devSandboxOtp, purpose: 'signup' });
      expect(v.status).toBe(200);
    }

    // Bind cryptographic hardware identity for Student B cleanly
    const chB = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint)
      .send({ purpose: 'first_bind', publicKeyFingerprint: keyB.publicKeyFingerprint });
    const sigB = keyB.signDer(
      buildDeviceBindPayload({
        challengeNonce: chB.body.data.challengeNonce,
        userId: stuB,
        deviceId: devB.deviceId,
        publicKeyFingerprint: keyB.publicKeyFingerprint,
      })
    );
    const bindB = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint)
      .send({
        challengeNonce: chB.body.data.challengeNonce,
        ...devB,
        signature: sigB,
        signatureFormat: 'der',
      });
    expect(bindB.status).toBe(200);

    // Seed captured payment, active paid subscription, published lesson, & offline MP4 asset ONLY for Student B
    const paymentB = await store.createPaymentTransaction({
      id: crypto.randomUUID(),
      user_id: stuB,
      order_id: 'order_phasen_qa_001',
      payment_id: 'pay_phasen_qa_001',
      amount_paise: 79900,
      currency: 'INR',
      status: 'captured',
    });
    const subB = await store.createSubscription({
      id: crypto.randomUUID(),
      user_id: stuB,
      plan_code: 'CLASS10_ANNUAL_799',
      status: 'active',
      latest_payment_id: paymentB.id,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    const subjectId = '00000000-0000-4000-8000-000000000100';
    const chapterId = '00000000-0000-4000-8000-000000000101';
    const lessonId = '00000000-0000-4000-8000-000000000102';
    store.subjects.set(subjectId, {
      id: subjectId,
      board: 'BOTH',
      slug: 'mathematics-qa',
      title: 'Mathematics',
      description: 'Class 10 SSC Math',
      icon_key: 'calculator',
      accent_color: '#1D4ED8',
      display_order: 1,
      is_active: true,
    });
    store.chapters.set(chapterId, {
      id: chapterId,
      subject_id: subjectId,
      chapter_number: 1,
      title: 'Real Numbers',
      summary: 'QA Test Chapter',
      display_order: 1,
      is_active: true,
    });
    store.lessons.set(lessonId, {
      id: lessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      lesson_number: 1,
      title: '1.1 QA Security Validation Lesson',
      description: 'Paid Class 10 lesson',
      teacher_name: 'QA Faculty',
      duration_seconds: 120,
      display_order: 1,
      is_premium: true,
      is_active: true,
      status: 'published',
      board_codes: ['AP', 'TS'],
    });

    const relKey = path.join(lessonId, 'sample_lesson.mp4');
    fs.mkdirSync(path.join(offlineDir, lessonId), { recursive: true });
    const sampleMp4 = Buffer.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
      ...Buffer.from('PhaseN-Offline-Test-MP4-Payload-Bytes'),
    ]);
    fs.writeFileSync(path.join(offlineDir, relKey), sampleMp4);
    await store.upsertLessonVideoAsset({
      id: crypto.randomUUID(),
      lesson_id: lessonId,
      storage_provider: 'persistent_disk',
      storage_key: relKey,
      quality_label: '720p',
      file_size_bytes: sampleMp4.length,
      duration_seconds: 120,
      sha256_checksum: sha256Hex(sampleMp4),
      is_downloadable: true,
      is_default: true,
      transcoding_status: 'ready',
    });

    // Student B initiates download cleanly
    const dlB = await request(app)
      .post(`/api/v1/lessons/${lessonId}/download`)
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint)
      .send({ qualityLabel: '720p' });
    expect(dlB.status).toBe(201);
    const dlBId = dlB.body.data.download.id;

    // Cross-student isolation: Student A (unpaid & different user) CANNOT inspect, stream manifest, or delete Student B's download!
    const aGetBStatus = await request(app)
      .get(`/api/v1/downloads/${dlBId}/status`)
      .set('Authorization', `Bearer ${tokA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint);
    expect([403, 404]).toContain(aGetBStatus.status);

    const aGetBManifest = await request(app)
      .get(`/api/v1/downloads/${dlBId}/manifest`)
      .set('Authorization', `Bearer ${tokA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint);
    expect([403, 404]).toContain(aGetBManifest.status);

    const aDelB = await request(app)
      .delete(`/api/v1/downloads/${dlBId}`)
      .set('Authorization', `Bearer ${tokA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint);
    expect([403, 404]).toContain(aDelB.status);

    // Student B submits replacement request -> Student A cannot see it, and Student / teacher Admin CANNOT approve it
    const repB = await request(app)
      .post('/api/v1/devices/replacement-requests')
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint)
      .send({ reason: 'Testing authorized admin replacement gate', newDeviceId: 'phasen-stu-b-dev2' });
    expect(repB.status).toBe(201);
    const reqBId = repB.body.data.request.id;

    const listReqA = await request(app)
      .get('/api/v1/devices/replacement-requests')
      .set('Authorization', `Bearer ${tokA}`)
      .set('X-Device-Id', devA.deviceId)
      .set('X-Device-Key-Fingerprint', keyA.publicKeyFingerprint);
    expect(listReqA.body.data.requests).toHaveLength(0);

    const stuApproveTry = await request(app)
      .post(`/api/v1/admin/device-replacements/${reqBId}/decide`)
      .set('Authorization', `Bearer ${tokA}`)
      .send({ decision: 'approved' });
    expect(stuApproveTry.status).toBe(401);

    await store.createAdminUser({
      id: crypto.randomUUID(),
      email: 'teacher.qa@class10lms.in',
      full_name: 'Teacher QA',
      role_code: 'teacher',
      password_hash: hashPassword('TeacherPass@123'),
      is_active: true,
    });
    const teacherLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'teacher.qa@class10lms.in',
      password: 'TeacherPass@123',
    });
    const teacherApproveTry = await request(app)
      .post(`/api/v1/admin/device-replacements/${reqBId}/decide`)
      .set('Authorization', `Bearer ${teacherLogin.body.data.tokens.accessToken}`)
      .send({ decision: 'approved' });
    expect(teacherApproveTry.status).toBe(403);
    expect(teacherApproveTry.body.error.code).toBe('ADMIN_PERMISSION_DENIED');

    // Subscription expiry immediately blocks Student B offline lease refresh & manifest access
    await store.updateSubscription(subB.id, {
      status: 'expired',
      expires_at: new Date(Date.now() - 60_000).toISOString(),
    });
    const expLease = await request(app)
      .post('/api/v1/downloads/lease/refresh')
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint);
    expect(expLease.status).toBe(403);
    expect(expLease.body.error.code).toBe('SUBSCRIPTION_EXPIRED');

    const expManifest = await request(app)
      .get(`/api/v1/downloads/${dlBId}/manifest`)
      .set('Authorization', `Bearer ${tokB}`)
      .set('X-Device-Id', devB.deviceId)
      .set('X-Device-Key-Fingerprint', keyB.publicKeyFingerprint);
    expect(expManifest.status).toBe(403);
    expect(expManifest.body.error.code).toBe('SUBSCRIPTION_EXPIRED');
  });
});
