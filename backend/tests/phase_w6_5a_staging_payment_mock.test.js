import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { StagingMockPaymentProvider } from '../src/services/stagingMockPaymentProvider.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

function stagingEnvBase(overrides = {}) {
  return {
    NODE_ENV: 'production',
    LMS_ENVIRONMENT: 'staging',
    SUPABASE_URL: 'https://ycaouelfbmxxooaoytxt.supabase.co',
    SUPABASE_ANON_KEY: 'staging-anon-key-1234567890123456',
    SUPABASE_SERVICE_ROLE_KEY: 'staging-service-key-1234567890123456',
    JWT_ACCESS_SECRET: 'staging-access-secret-minimum-32-chars-01',
    JWT_REFRESH_SECRET: 'staging-refresh-secret-minimum-32-chars-02',
    DEVICE_HASH_SECRET: 'staging-device-hmac-secret-min-32-chars-03',
    OTP_HASH_SALT: 'staging-otp-hash-salt-must-be-32-chars-04',
    OTP_PROVIDER: 'local_test_sandbox',
    STAGING_PAYMENT_PROVIDER: 'mock',
    ...overrides,
  };
}

describe('Phase W6.5A: Safe Staging Payment Mock (staging_mock)', () => {
  let store;
  let authProvider;
  let config;
  let app;

  const subjectId = crypto.randomUUID();
  const chapterId = crypto.randomUUID();
  const lessonId = crypto.randomUUID();

  async function registerVerifiedStudent({ email, username, phone, deviceId }) {
    const signup = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Staging Mock Student',
        username,
        email,
        phone,
        board: 'AP',
        password: 'StrongPassword1',
        confirmPassword: 'StrongPassword1',
        device: {
          deviceId,
          deviceName: 'Pixel Staging QA',
          platform: 'android',
        },
      });
    expect(signup.status).toBe(201);
    const token = signup.body.data.tokens.accessToken;

    const sendOtp = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ phone, purpose: 'signup' });
    expect(sendOtp.status).toBe(200);

    const verifyOtp = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        phone,
        otp: sendOtp.body.data.devSandboxOtp,
        purpose: 'signup',
      });
    expect(verifyOtp.status).toBe(200);

    return { token, deviceId, userId: signup.body.data.user.id };
  }

  beforeEach(() => {
    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();
    store.subjects.set(subjectId, {
      id: subjectId,
      board: 'BOTH',
      slug: 'science',
      title: 'Physical Science',
      description: 'Class 10 SSC',
      icon_key: 'atom',
      accent_color: '#0284c7',
      display_order: 1,
      is_active: true,
    });
    store.chapters.set(chapterId, {
      id: chapterId,
      subject_id: subjectId,
      chapter_number: 1,
      title: 'Heat',
      summary: 'Heat chapter',
      display_order: 1,
      is_active: true,
    });
    store.lessons.set(lessonId, {
      id: lessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      title: '1.1 Specific Heat',
      description: 'Paid lesson',
      duration_seconds: 600,
      is_premium: true,
      display_order: 1,
      is_active: true,
    });
    store.videoSources.set(lessonId, {
      lesson_id: lessonId,
      provider: 'private_stream',
      stream_url: 'https://cdn.class10lms.in/science/ch1-l1.m3u8',
    });

    config = makeTestConfig({
      NODE_ENV: 'production',
      LMS_ENVIRONMENT: 'staging',
      OTP_PROVIDER: 'local_test_sandbox',
      ENFORCE_MOBILE_OTP_GATE: true,
      ENFORCE_STRICT_DEVICE_HEADER: true,
      STAGING_PAYMENT_PROVIDER: 'mock',
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      RAZORPAY_WEBHOOK_SECRET: '',
    });

    ({ app } = createApp({
      config,
      store,
      authProvider,
      disableRateLimit: true,
    }));
  });

  it('permits STAGING_PAYMENT_PROVIDER=mock in staging without Razorpay secrets and strictly rejects production/development', () => {
    const validStaging = loadEnv(stagingEnvBase());
    expect(validStaging.LMS_ENVIRONMENT).toBe('staging');
    expect(validStaging.NODE_ENV).toBe('production');
    expect(validStaging.STAGING_PAYMENT_PROVIDER).toBe('mock');
    expect(validStaging.RAZORPAY_KEY_ID).toBe('');

    // Production must ALWAYS reject STAGING_PAYMENT_PROVIDER=mock
    expect(() =>
      loadEnv(stagingEnvBase({ LMS_ENVIRONMENT: 'production' }))
    ).toThrow(/forbidden in production/i);

    // Omitted LMS_ENVIRONMENT with NODE_ENV=production resolves to production -> rejected
    expect(() =>
      loadEnv(stagingEnvBase({ LMS_ENVIRONMENT: undefined }))
    ).toThrow(/forbidden in production/i);

    // Development without safe staging config must reject STAGING_PAYMENT_PROVIDER=mock
    expect(() =>
      loadEnv(stagingEnvBase({ NODE_ENV: 'development', LMS_ENVIRONMENT: 'development' }))
    ).toThrow(/permitted only when LMS_ENVIRONMENT=staging/i);

    // Production without mock still requires real Razorpay secrets (zero weakening)
    expect(() =>
      loadEnv(stagingEnvBase({ LMS_ENVIRONMENT: 'production', STAGING_PAYMENT_PROVIDER: 'razorpay' }))
    ).toThrow(/RAZORPAY_KEY_ID is required/i);

    // Direct provider instantiation also fails closed outside staging
    expect(
      () =>
        new StagingMockPaymentProvider({
          config: { LMS_ENVIRONMENT: 'production', STAGING_PAYMENT_PROVIDER: 'mock' },
        })
    ).toThrow(/permitted only when LMS_ENVIRONMENT=staging/i);
  });

  it('completes staging mock checkout, records staging_mock provider, prevents duplicate subscriptions, and unlocks content', async () => {
    const { token, deviceId } = await registerVerifiedStudent({
      email: 'stg-success@class10lms.in',
      username: 'stg.success.1',
      phone: '9876541001',
      deviceId: 'android-stg-mock-001',
    });

    const createRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ planCode: 'CLASS10_ANNUAL_799' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.provider).toBe('staging_mock');
    expect(createRes.body.data.isStagingMock).toBe(true);
    expect(createRes.body.data.orderId).toMatch(/^order_stg_mock_/);
    expect(createRes.body.data.razorpayKeyId).toBeNull();

    // Still locked before verified mock completion
    const prePlay = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ lessonId, deviceId });
    expect(prePlay.status).toBe(403);

    // Client-forged /payments/verify must NEVER activate a staging_mock order
    const forgedVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        razorpayOrderId: createRes.body.data.orderId,
        razorpayPaymentId: 'pay_forged_12345',
        razorpaySignature: 'a'.repeat(64),
      });
    expect(forgedVerify.status).toBe(403);
    expect(forgedVerify.body.error.code).toBe('MOCK_CLIENT_PROOF_REJECTED');

    // Complete payment cleanly via server-validated staging mock route
    const completeRes = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        orderId: createRes.body.data.orderId,
        outcome: 'captured',
        method: 'upi',
        amountPaise: createRes.body.data.amountPaise,
      });

    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.verified).toBe(true);
    expect(completeRes.body.data.alreadyProcessed).toBe(false);
    expect(completeRes.body.data.status).toBe('captured');
    expect(completeRes.body.data.provider).toBe('staging_mock');
    expect(completeRes.body.data.transaction.provider).toBe('staging_mock');
    expect(completeRes.body.data.subscription.isActive).toBe(true);

    const subCountAfterFirst = store.subscriptions.size;

    // Duplicate callback replay does NOT create a second subscription
    const replayRes = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        orderId: createRes.body.data.orderId,
        outcome: 'captured',
        method: 'upi',
      });

    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.alreadyProcessed).toBe(true);
    expect(replayRes.body.data.subscription.id).toBe(completeRes.body.data.subscription.id);
    expect(store.subscriptions.size).toBe(subCountAfterFirst);

    // Persisted DB row clearly records staging_mock provider
    const dbTx = await store.getPaymentByOrderId(createRes.body.data.orderId);
    expect(dbTx.raw_webhook_payload?.provider).toBe('staging_mock');

    // Lesson is now unlocked cleanly
    const postPlay = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ lessonId, deviceId });
    expect(postPlay.status).toBe(200);
  });

  it('keeps subscription inactive on failed mock payment and blocks replaying success on failed orders', async () => {
    const { token, deviceId } = await registerVerifiedStudent({
      email: 'stg-fail@class10lms.in',
      username: 'stg.fail.1',
      phone: '9876541002',
      deviceId: 'android-stg-mock-002',
    });

    const createRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(createRes.status).toBe(201);

    const failRes = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        orderId: createRes.body.data.orderId,
        outcome: 'failed',
        method: 'card',
      });

    expect(failRes.status).toBe(200);
    expect(failRes.body.data.verified).toBe(false);
    expect(failRes.body.data.status).toBe('failed');
    expect(failRes.body.data.provider).toBe('staging_mock');
    expect(failRes.body.data.subscription.isActive).toBe(false);
    expect(failRes.body.data.subscription.status).toBe('failed');

    // Protected content stays denied
    const lessonRes = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({ lessonId, deviceId });
    expect(lessonRes.status).toBe(403);

    // Replaying captured after failure is rejected
    const replayCapture = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', deviceId)
      .send({
        orderId: createRes.body.data.orderId,
        outcome: 'captured',
        method: 'card',
      });
    expect(replayCapture.status).toBe(409);
    expect(replayCapture.body.error.code).toBe('MOCK_TRANSACTION_TERMINAL_FAILED');
  });

  it('rejects tampered amounts, foreign users, unauthorized accounts, and non-staging requests', async () => {
    const userA = await registerVerifiedStudent({
      email: 'stg-owner@class10lms.in',
      username: 'stg.owner.1',
      phone: '9876541003',
      deviceId: 'android-stg-mock-003',
    });
    const userB = await registerVerifiedStudent({
      email: 'stg-other@class10lms.in',
      username: 'stg.other.1',
      phone: '9876541004',
      deviceId: 'android-stg-mock-004',
    });

    const createRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${userA.token}`)
      .set('X-Device-Id', userA.deviceId)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    const orderId = createRes.body.data.orderId;

    // 1. Unauthenticated caller rejected
    const unauth = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .send({ orderId, outcome: 'captured' });
    expect(unauth.status).toBe(401);

    // 2. Other student cannot complete User A's mock order
    const crossUser = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${userB.token}`)
      .set('X-Device-Id', userB.deviceId)
      .send({ orderId, outcome: 'captured' });
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('ORDER_NOT_FOUND');

    // 3. Invalid/tampered amount rejected and logged
    const tampered = await request(app)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${userA.token}`)
      .set('X-Device-Id', userA.deviceId)
      .send({ orderId, outcome: 'captured', amountPaise: 100 });
    expect(tampered.status).toBe(400);
    expect(
      store.securityEvents.some((e) => e.event_type === 'PAYMENT_AMOUNT_TAMPERING')
    ).toBe(true);

    // 4. Optional STAGING_MOCK_ALLOWED_EMAILS restricts non-test accounts
    const allowlistConfig = makeTestConfig({
      NODE_ENV: 'production',
      LMS_ENVIRONMENT: 'staging',
      STAGING_PAYMENT_PROVIDER: 'mock',
      stagingMockAllowedEmails: ['qa-approved@class10lms.in'],
      OTP_PROVIDER: 'local_test_sandbox',
      ENFORCE_MOBILE_OTP_GATE: false,
      ENFORCE_STRICT_DEVICE_HEADER: false,
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      RAZORPAY_WEBHOOK_SECRET: '',
    });
    const { app: allowlistApp } = createApp({
      config: allowlistConfig,
      store,
      authProvider,
      disableRateLimit: true,
    });
    const deniedUser = await request(allowlistApp)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${userB.token}`)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(deniedUser.status).toBe(403);
    expect(deniedUser.body.error.code).toBe('STAGING_MOCK_ACCOUNT_NOT_AUTHORIZED');

    // 5. Production config rejects /payments/staging-mock/complete even if called directly
    const prodConfig = makeTestConfig({
      NODE_ENV: 'production',
      LMS_ENVIRONMENT: 'production',
      STAGING_PAYMENT_PROVIDER: 'razorpay',
    });
    const { app: prodApp } = createApp({
      config: prodConfig,
      store,
      authProvider,
      disableRateLimit: true,
    });
    const prodMockCall = await request(prodApp)
      .post('/api/v1/payments/staging-mock/complete')
      .set('Authorization', `Bearer ${userA.token}`)
      .set('X-Device-Id', userA.deviceId)
      .send({ orderId, outcome: 'captured' });
    expect(prodMockCall.status).toBe(403);
    expect(prodMockCall.body.error.code).toBe('STAGING_MOCK_DISABLED');
  });
});
