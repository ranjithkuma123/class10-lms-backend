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
    signP1363(payload) {
      return crypto
        .sign('sha256', Buffer.from(payload, 'utf8'), {
          key: privateKey,
          dsaEncoding: 'ieee-p1363',
        })
        .toString('base64');
    },
  };
}

describe('Phase D — Android Keystore Hardware-Backed Device Binding (MAX=1)', () => {
  let app;
  let store;
  let services;
  let authProvider;
  let config;

  beforeEach(() => {
    config = makeTestConfig({ MAX_DEVICES_PER_STUDENT: 1 });
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    ({ app, services } = createApp({ config, store, authProvider, disableRateLimit: true }));
  });

  it('binds hardware-backed ECDSA P-256 key (DER & WebCrypto P1363), prevents replay & clone attacks', async () => {
    const key1 = createEcdsaP256Identity();
    const attackerKey = createEcdsaP256Identity();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'bind.student@example.com',
      password: 'Password1234',
      fullName: 'Ananya Rao',
      phone: '9876543201',
      board: 'AP',
      device: {
        deviceId: 'android-hw-id-0001',
        deviceName: 'Pixel 7 Pro',
        manufacturer: 'Google',
        osVersion: '14',
        platform: 'android',
      },
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.tokens.accessToken;
    const userId = reg.body.data.user.id;

    // 1. Issue cryptographic challenge
    const chal1 = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${token}`)
      .send({ purpose: 'first_bind', publicKeyFingerprint: key1.publicKeyFingerprint });
    expect(chal1.status).toBe(200);
    const nonce1 = chal1.body.data.challengeNonce;

    // Wrong signature must fail cleanly
    const badBind = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({
        challengeNonce: nonce1,
        deviceId: 'android-hw-id-0001',
        publicKeySpki: key1.publicKeySpki,
        signature: Buffer.from('not-a-valid-signature-payload-bytes-0000').toString('base64'),
        signatureFormat: 'der',
        deviceName: 'Pixel 7 Pro',
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      });
    expect(badBind.status).toBe(401);
    expect(badBind.body.error.code).toBe('INVALID_DEVICE_SIGNATURE');

    // Replay of consumed challenge must fail
    const payloadReplay = buildDeviceBindPayload({
      challengeNonce: nonce1,
      userId,
      deviceId: 'android-hw-id-0001',
      publicKeyFingerprint: key1.publicKeyFingerprint,
    });
    const replayBind = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({
        challengeNonce: nonce1,
        deviceId: 'android-hw-id-0001',
        publicKeySpki: key1.publicKeySpki,
        signature: key1.signDer(payloadReplay),
        signatureFormat: 'der',
        deviceName: 'Pixel 7 Pro',
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      });
    expect(replayBind.status).toBe(400);
    expect(replayBind.body.error.code).toBe('CHALLENGE_ALREADY_USED');

    // Fresh challenge + valid Android ASN.1 DER signature -> succeeds & binds StrongBox/TEE metadata
    const chal2 = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${token}`)
      .send({ purpose: 'first_bind', publicKeyFingerprint: key1.publicKeyFingerprint });
    const nonce2 = chal2.body.data.challengeNonce;
    const payload2 = buildDeviceBindPayload({
      challengeNonce: nonce2,
      userId,
      deviceId: 'android-hw-id-0001',
      publicKeyFingerprint: key1.publicKeyFingerprint,
    });
    const okBind = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({
        challengeNonce: nonce2,
        deviceId: 'android-hw-id-0001',
        publicKeySpki: key1.publicKeySpki,
        signature: key1.signDer(payload2),
        signatureFormat: 'der',
        deviceName: 'Pixel 7 Pro',
        platform: 'android',
        keystoreBacked: true,
        hardwareAttestationLevel: 'strongbox',
      });
    expect(okBind.status).toBe(200);
    expect(okBind.body.data.device.keystoreBacked).toBe(true);
    expect(okBind.body.data.device.hardwareAttestationLevel).toBe('strongbox');
    expect(okBind.body.data.device.publicKeyFingerprint).toBe(key1.publicKeyFingerprint);

    // IEEE P1363 (WebCrypto format) re-verification with same key succeeds too
    const chal3 = await request(app)
      .post('/api/v1/devices/challenge')
      .set('Authorization', `Bearer ${token}`)
      .send({ purpose: 'login_verify' });
    const nonce3 = chal3.body.data.challengeNonce;
    const payload3 = buildDeviceBindPayload({
      challengeNonce: nonce3,
      userId,
      deviceId: 'android-hw-id-0001',
      publicKeyFingerprint: key1.publicKeyFingerprint,
    });
    const p1363Bind = await request(app)
      .post('/api/v1/devices/bind')
      .set('Authorization', `Bearer ${token}`)
      .send({
        challengeNonce: nonce3,
        deviceId: 'android-hw-id-0001',
        publicKeySpki: key1.publicKeySpki,
        signature: key1.signP1363(payload3),
        signatureFormat: 'ieee-p1363',
        deviceName: 'Pixel 7 Pro',
        keystoreBacked: true,
        hardwareAttestationLevel: 'strongbox',
      });
    expect(p1363Bind.status).toBe(200);

    // Attack: Clone raw ANDROID_ID ('android-hw-id-0001') onto Device 2 with attackerKey -> BLOCKED!
    const cloneLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bind.student@example.com',
      password: 'Password1234',
      device: {
        deviceId: 'android-hw-id-0001',
        deviceName: 'Cloned Emulator',
        platform: 'android',
        publicKeySpki: attackerKey.publicKeySpki,
        publicKeyFingerprint: attackerKey.publicKeyFingerprint,
        keystoreBacked: false,
        hardwareAttestationLevel: 'software_or_unknown',
      },
    });
    expect(cloneLogin.status).toBe(403);
    expect(cloneLogin.body.error.code).toBe('DEVICE_KEY_MISMATCH');
    expect(
      store.securityEvents.some((e) => e.event_type === 'DEVICE_KEY_MISMATCH_CLONE_SUSPECT')
    ).toBe(true);
  });

  it('blocks second device login/bind without hurting Device 1, blocks self-revoke, and blocks revoked device self-reactivation', async () => {
    const key1 = createEcdsaP256Identity();
    const key2 = createEcdsaP256Identity();

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'single.dev@example.com',
      password: 'Password1234',
      fullName: 'Rohan Verma',
      phone: '9876543202',
      board: 'TS',
      device: {
        deviceId: 'android-primary-dev-1',
        deviceName: 'OnePlus Nord',
        platform: 'android',
        publicKeySpki: key1.publicKeySpki,
        publicKeyFingerprint: key1.publicKeyFingerprint,
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      },
    });
    const token1 = reg.body.data.tokens.accessToken;
    const userId = reg.body.data.user.id;
    const device1Id = reg.body.data.device.id;

    // Device 2 attempt via login fails with replacementRequired: true & boundDeviceName
    const dev2Login = await request(app).post('/api/v1/auth/login').send({
      email: 'single.dev@example.com',
      password: 'Password1234',
      device: {
        deviceId: 'android-second-dev-2',
        deviceName: 'Friend Phone',
        platform: 'android',
        publicKeySpki: key2.publicKeySpki,
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      },
    });
    expect(dev2Login.status).toBe(403);
    expect(dev2Login.body.error.code).toBe('DEVICE_LIMIT_REACHED');
    expect(dev2Login.body.error.details.boundDeviceName).toBe('OnePlus Nord');
    expect(dev2Login.body.error.details.replacementRequired).toBe(true);

    // Legitimate Device 1 session MUST remain untouched and valid!
    const meStillValid = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    expect(meStillValid.status).toBe(200);

    // Student cannot self-revoke Device 1
    const selfDel = await request(app)
      .delete(`/api/v1/devices/${device1Id}`)
      .set('Authorization', `Bearer ${token1}`);
    expect(selfDel.status).toBe(403);
    expect(selfDel.body.error.code).toBe('DEVICE_SELF_REVOKE_DISABLED');

    // Seed an Admin user and revoke Device 1 via official Admin route
    const adminUser = {
      id: '00000000-0000-4000-8000-00000000a001',
      email: 'secadmin@class10lms.in',
      full_name: 'Security Admin',
      role: 'super_admin',
      is_active: true,
    };
    const { tokens: adminTokens } = await (async () => {
      const adminAuth = services;
      void adminAuth;
      await store.createAdminUser({
        ...adminUser,
        password_hash: 'ignored',
      });
      // Use DeviceService admin helper or generate admin JWT cleanly via AdminAuthService? Use deviceService for route parity + verify audit
      return { tokens: null };
    })();
    void adminTokens;

    await services.adminOperationsService.revokeStudentDevice({
      admin: adminUser,
      studentId: userId,
      deviceId: device1Id,
      reason: 'student_lost_handset',
      ipAddress: '127.0.0.1',
    });

    // Old Device 1 CANNOT self-reactivate!
    const reactivateAttempt = await request(app).post('/api/v1/auth/login').send({
      email: 'single.dev@example.com',
      password: 'Password1234',
      device: {
        deviceId: 'android-primary-dev-1',
        deviceName: 'OnePlus Nord',
        platform: 'android',
        publicKeySpki: key1.publicKeySpki,
      },
    });
    expect(reactivateAttempt.status).toBe(403);
    expect(reactivateAttempt.body.error.code).toBe('DEVICE_REVOKED_REPLACEMENT_REQUIRED');

    // Approved replacement Device 2 can bind cleanly now
    const dev2ApprovedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'single.dev@example.com',
      password: 'Password1234',
      device: {
        deviceId: 'android-second-dev-2',
        deviceName: 'New Redmi 13',
        platform: 'android',
        publicKeySpki: key2.publicKeySpki,
        keystoreBacked: true,
        hardwareAttestationLevel: 'tee',
      },
    });
    expect(dev2ApprovedLogin.status).toBe(200);
    expect(dev2ApprovedLogin.body.data.device.deviceName).toBe('New Redmi 13');
  });
});
