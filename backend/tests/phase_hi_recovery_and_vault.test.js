import crypto from 'node:crypto';
import request from 'supertest';
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/services/adminRbac.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

describe('Phase H & I — Admin Device Replacement, Hotspot Network Telemetry & Offline Vault Coupling', () => {
  let app;
  let store;
  let services;
  let adminToken;
  let studentToken1;
  let studentId;
  let device1Id;

  const device1 = {
    deviceId: 'android-hi-device-001',
    deviceName: 'Redmi Note 12',
    manufacturer: 'Xiaomi',
    osVersion: '13',
    platform: 'android',
    publicKeyFingerprint: '1'.repeat(64),
    keystoreBacked: true,
    hardwareAttestationLevel: 'tee',
  };

  const device2 = {
    deviceId: 'android-hi-device-002',
    deviceName: 'Pixel 8',
    manufacturer: 'Google',
    osVersion: '14',
    platform: 'android',
    publicKeyFingerprint: '2'.repeat(64),
    keystoreBacked: true,
    hardwareAttestationLevel: 'strongbox',
  };

  beforeEach(async () => {
    const config = makeTestConfig({
      MAX_DEVICES_PER_STUDENT: 1,
      ENFORCE_MOBILE_OTP_GATE: true,
      ENFORCE_STRICT_DEVICE_HEADER: true,
    });
    store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    ({ app, services } = createApp({ config, store, authProvider, disableRateLimit: true }));

    // Seed & login Super Admin via real admin login endpoint
    await store.createAdminUser({
      id: '00000000-0000-4000-8000-00000000ad01',
      email: 'secops@class10lms.in',
      full_name: 'SecOps Admin',
      role_code: 'super_admin',
      password_hash: hashPassword('AdminPass@123'),
      is_active: true,
    });
    const adminLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'secops@class10lms.in',
      password: 'AdminPass@123',
    });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.tokens.accessToken;

    // Register student, verify mobile OTP, and seed active subscription
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'replacement.student@example.com',
      password: 'Password@123',
      fullName: 'Pranav Reddy',
      phone: '9876543266',
      board: 'TS',
      device: device1,
    });
    studentToken1 = reg.body.data.tokens.accessToken;
    studentId = reg.body.data.user.id;
    device1Id = reg.body.data.device.id;

    const sendOtp = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .send({ phone: '9876543266', purpose: 'signup' });

    await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .send({ phone: '+919876543266', otp: sendOtp.body.data.devSandboxOtp, purpose: 'signup' });

    const paymentTx = await store.createPaymentTransaction({
      user_id: studentId,
      razorpay_order_id: 'order_hi_001',
      razorpay_payment_id: 'pay_hi_001',
      amount_paise: 79900,
      currency: 'INR',
      status: 'captured',
    });

    await store.createSubscription({
      id: crypto.randomUUID(),
      user_id: studentId,
      plan_code: 'CLASS10_ANNUAL_799',
      status: 'active',
      latest_payment_id: paymentTx.id,
      starts_at: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
  });

  it('executes full student -> admin device replacement approval, revokes old device/offline lease, and protects biometric privacy', async () => {
    // Seed a synthetic encrypted face template + attempt to verify Admin overview never leaks template bytes
    await store.upsertFaceTemplate({
      user_id: studentId,
      device_id: device1Id,
      model_version: 'mlkit_geometric_prototype_v1',
      liveness_model_version: 'passive_yuv_and_active_pose_v1',
      encrypted_template_b64: 'SECRET_TEMPLATE_VECTOR_MUST_NOT_LEAK_TO_ADMIN',
      template_sha256: 'e'.repeat(64),
      quality_score: 0.9,
      liveness_score: 0.88,
      sample_count: 3,
      consent_granted_at: new Date().toISOString(),
      is_active: true,
    });
    await store.logFaceVerificationAttempt({
      user_id: studentId,
      device_id: device1Id,
      attempt_type: 'login_verify',
      outcome: 'passed',
      similarity_score: 0.92,
      liveness_score: 0.88,
      challenges_passed_json: ['LOOK_LEFT'],
      failure_reason: '',
    });

    // 1. Lease refresh on active bound device embeds deviceKeyFingerprint ('dkf') into signed token
    const lease1Res = await request(app)
      .post('/api/v1/downloads/lease/refresh')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint);
    expect(lease1Res.status).toBe(200);
    const decodedLease = services.offlineDownloadService.verifyOfflineLease(
      lease1Res.body.data.offlineLease.token
    );
    expect(decodedLease.dkf).toBe(device1.publicKeyFingerprint);

    // 2. Student submits replacement request -> created pending; duplicate rejected
    const req1 = await request(app)
      .post('/api/v1/devices/replacement-requests')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .send({
        reason: 'Old Redmi phone fell in water and screen stopped working.',
        newDeviceId: device2.deviceId,
        newDeviceName: device2.deviceName,
        publicKeyFingerprint: device2.publicKeyFingerprint,
      });
    expect(req1.status).toBe(201);
    const requestId = req1.body.data.request.id;

    const dupReq = await request(app)
      .post('/api/v1/devices/replacement-requests')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .send({
        reason: 'Duplicate replacement spam attempt',
        newDeviceId: device2.deviceId,
      });
    expect(dupReq.status).toBe(409);
    expect(dupReq.body.error.code).toBe('REPLACEMENT_ALREADY_PENDING');

    // 3. Admin inspects Security Overview & Student Detail (must NEVER contain encrypted_template_b64!)
    const overviewRes = await request(app)
      .get('/api/v1/admin/security-overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.replacementRequests).toHaveLength(1);
    expect(overviewRes.body.data.faceVerificationAttempts[0].outcome).toBe('passed');
    expect(JSON.stringify(overviewRes.body)).not.toContain('SECRET_TEMPLATE_VECTOR_MUST_NOT_LEAK_TO_ADMIN');

    const studentDetailRes = await request(app)
      .get(`/api/v1/admin/students/${studentId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(studentDetailRes.status).toBe(200);
    expect(studentDetailRes.body.data.devices).toHaveLength(1);
    expect(studentDetailRes.body.data.replacementRequests).toHaveLength(1);
    expect(JSON.stringify(studentDetailRes.body)).not.toContain('SECRET_TEMPLATE_VECTOR_MUST_NOT_LEAK_TO_ADMIN');

    // 4. Admin approves replacement request -> revokes Device 1 + sessions + logs audit!
    const decideRes = await request(app)
      .post(`/api/v1/admin/device-replacements/${requestId}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        decision: 'approved',
        reviewNotes: 'Verified OTP ownership and student code',
      });
    expect(decideRes.status).toBe(200);
    expect(decideRes.body.data.outcome).toBe('approved');
    expect(decideRes.body.data.revokedDeviceId).toBe(device1Id);

    // Re-deciding same request must fail
    const redecide = await request(app)
      .post(`/api/v1/admin/device-replacements/${requestId}/decide`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'rejected' });
    expect(redecide.status).toBe(409);
    expect(redecide.body.error.code).toBe('REPLACEMENT_ALREADY_DECIDED');

    // 5. Device 1 token & offline lease refresh immediately fail after approval!
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId);
    expect(oldMe.status).toBe(401);

    const oldLeaseRefresh = await request(app)
      .post('/api/v1/downloads/lease/refresh')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId);
    expect(oldLeaseRefresh.status).toBe(401);

    // Old Device 1 CANNOT self-reactivate
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'replacement.student@example.com',
      password: 'Password@123',
      device: device1,
    });
    expect(oldLogin.status).toBe(403);
    expect(oldLogin.body.error.code).toBe('DEVICE_REVOKED_REPLACEMENT_REQUIRED');

    // 6. New Device 2 logs in cleanly & obtains hardware-bound offline lease with new 'dkf'
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'replacement.student@example.com',
      password: 'Password@123',
      device: device2,
    });
    expect(newLogin.status).toBe(200);
    const token2 = newLogin.body.data.tokens.accessToken;

    const lease2Res = await request(app)
      .post('/api/v1/downloads/lease/refresh')
      .set('Authorization', `Bearer ${token2}`)
      .set('X-Device-Id', device2.deviceId)
      .set('X-Device-Key-Fingerprint', device2.publicKeyFingerprint);
    expect(lease2Res.status).toBe(200);
    const decodedLease2 = services.offlineDownloadService.verifyOfflineLease(
      lease2Res.body.data.offlineLease.token
    );
    expect(decodedLease2.dkf).toBe(device2.publicKeyFingerprint);
  });

  it('tracks Wi-Fi/hotspot IP switches without blocking legitimate students, flagging only extreme IP churn', async () => {
    const ips = ['49.205.1.1', '106.210.2.2', '49.205.3.3'];
    for (const ip of ips) {
      const res = await request(app)
        .post('/api/v1/devices/network-log')
        .set('Authorization', `Bearer ${studentToken1}`)
        .set('X-Device-Id', device1.deviceId)
        .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
        .set('X-Forwarded-For', ip)
        .send({ eventKind: 'ip_change', networkType: 'cellular' });
      expect(res.status).toBe(200);
      expect(res.body.data.isFlagged).toBe(false);
      expect(res.body.data.autoBlocked).toBe(false);
    }

    // 4th and 5th distinct IPs in 30m trigger observation flag ONLY, never blocking student access!
    await request(app)
      .post('/api/v1/devices/network-log')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .set('X-Forwarded-For', '117.192.4.4')
      .send({ eventKind: 'ip_change', networkType: 'wifi' });

    const fifth = await request(app)
      .post('/api/v1/devices/network-log')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint)
      .set('X-Forwarded-For', '157.48.5.5')
      .send({ eventKind: 'ip_change', networkType: 'cellular' });

    expect(fifth.status).toBe(200);
    expect(fifth.body.data.isFlagged).toBe(true);
    expect(fifth.body.data.autoBlocked).toBe(false);
    expect(
      store.securityEvents.some((e) => e.event_type === 'SUSPICIOUS_IP_CHURN_OBSERVED')
    ).toBe(true);

    // Student still works cleanly on Device 1 (no false lockdown on hotspots!)
    const stillWorking = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${studentToken1}`)
      .set('X-Device-Id', device1.deviceId)
      .set('X-Device-Key-Fingerprint', device1.publicKeyFingerprint);
    expect(stillWorking.status).toBe(200);
  });
});
