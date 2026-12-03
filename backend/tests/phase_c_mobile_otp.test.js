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
  normalizePhoneToE164,
  isValidE164Phone,
  maskPhoneE164,
} from '../src/utils/phoneE164.js';

function createOtpTestApp(configOverrides = {}) {
  const store = new InMemoryDataStore();
  const authProvider = new InMemoryAuthProvider();
  const config = makeTestConfig({
    ENFORCE_MOBILE_OTP_GATE: true,
    OTP_PROVIDER: 'local_test_sandbox',
    ...configOverrides,
  });
  const { app, services } = createApp({ config, store, authProvider, disableRateLimit: true });
  return { app, services, store, authProvider, config };
}

describe('Phase C — E.164 Phone Normalization & OTP Verification Gate', () => {
  let ctx;

  beforeEach(() => {
    ctx = createOtpTestApp();
  });

  it('normalizes valid Indian & international numbers to E.164 and rejects invalid strings', () => {
    expect(normalizePhoneToE164('9876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164('09876543210')).toBe('+919876543210');
    expect(normalizePhoneToE164('91 98765-43210')).toBe('+919876543210');
    expect(normalizePhoneToE164('0014155552671')).toBe('+14155552671');
    expect(isValidE164Phone('+919876543210')).toBe(true);
    expect(isValidE164Phone('+911234567890')).toBe(false);
    expect(isValidE164Phone('12345')).toBe(false);
    expect(maskPhoneE164('+919876543210')).toBe('+91 ******3210');
  });

  it('requires OTP verification on signup before plan selection, checkout order, playback, or offline download', async () => {
    const reg = await request(ctx.app).post('/api/v1/auth/register').send({
      fullName: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '9876543210',
      password: 'Password@123',
      board: 'AP',
      device: {
        deviceId: 'android-device-phase-c-001',
        deviceName: 'Pixel 7',
        platform: 'android',
      },
    });

    expect(reg.status).toBe(201);
    const { accessToken } = reg.body.data.tokens;
    expect(reg.body.data.user.phoneE164).toBe('+919876543210');
    expect(reg.body.data.user.phoneVerified).toBe(false);
    expect(reg.body.data.user.phoneVerificationMethod).toBe('unverified');

    // Gate blocks subscription plan selection
    const planRes = await request(ctx.app)
      .post('/api/v1/subscriptions/select-plan')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(planRes.status).toBe(403);
    expect(planRes.body.error.code).toBe('MOBILE_VERIFICATION_REQUIRED');

    // Gate blocks Razorpay order creation
    const orderRes = await request(ctx.app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(orderRes.status).toBe(403);
    expect(orderRes.body.error.code).toBe('MOBILE_VERIFICATION_REQUIRED');

    // Even if an active subscription row exists, unverified phone blocks playback & offline download
    const userId = reg.body.data.user.id;
    await ctx.store.createSubscription({
      id: crypto.randomUUID(),
      user_id: userId,
      plan_code: 'CLASS10_ANNUAL_799',
      status: 'active',
      starts_at: new Date(Date.now() - 60000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
    });
    const lessonId = '00000000-0000-4000-8000-000000000101';

    const playRes = await request(ctx.app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ lessonId });
    expect(playRes.status).toBe(403);
    expect(playRes.body.error.code).toBe('MOBILE_VERIFICATION_REQUIRED');

    const dlRes = await request(ctx.app)
      .post(`/api/v1/lessons/${lessonId}/download`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ qualityLabel: '720p' });
    expect(dlRes.status).toBe(403);
    expect(dlRes.body.error.code).toBe('MOBILE_VERIFICATION_REQUIRED');

    // Send & verify OTP unlocks subscription plan selection & order creation
    const otpSend = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ phone: '9876543210', purpose: 'signup' });

    expect(otpSend.status).toBe(200);
    expect(otpSend.body.data.phoneE164).toBe('+919876543210');
    expect(otpSend.body.data.simPresenceVerified).toBe(false);
    expect(otpSend.body.data.verificationBasis).toBe('otp_number_possession');
    expect(otpSend.body.data.devSandboxOtp).toMatch(/^[0-9]{6}$/);

    const otpVerify = await request(ctx.app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        phone: '+919876543210',
        otp: otpSend.body.data.devSandboxOtp,
        purpose: 'signup',
      });

    expect(otpVerify.status).toBe(200);
    expect(otpVerify.body.data.verified).toBe(true);
    expect(otpVerify.body.data.simPresenceVerified).toBe(false);
    expect(otpVerify.body.data.user.phoneVerified).toBe(true);

    // Clear the synthetic active subscription row used to test playback/download gating so plan selection is testable cleanly
    ctx.store.subscriptions.clear();

    const unlockedPlan = await request(ctx.app)
      .post('/api/v1/subscriptions/select-plan')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planCode: 'CLASS10_ANNUAL_799' });
    expect(unlockedPlan.status).toBe(200);
  });

  it('enforces wrong-OTP 5-attempt lockout, resend cooldown, 5/15m rate limit, duplicate rejection, and PATCH /me block', async () => {
    const u1 = await request(ctx.app).post('/api/v1/auth/register').send({
      fullName: 'Student One',
      email: 'one@example.com',
      phone: '9123456780',
      password: 'Password@123',
      board: 'TS',
      device: {
        deviceId: 'android-device-phase-c-101',
        deviceName: 'Pixel 7',
        platform: 'android',
      },
    });
    const token1 = u1.body.data.tokens.accessToken;

    const send1 = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '9123456780', purpose: 'signup' });
    expect(send1.status).toBe(200);
    const validOtp = send1.body.data.devSandboxOtp;

    // Resend within 30s cooldown blocked
    const fastResend = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '9123456780', purpose: 'signup' });
    expect(fastResend.status).toBe(429);
    expect(fastResend.body.error.code).toBe('OTP_COOLDOWN_ACTIVE');

    // 5 failed OTP verifications -> 6th attempt gets locked out with OTP_ATTEMPTS_EXCEEDED
    const badOtp = validOtp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1) {
      const fail = await request(ctx.app)
        .post('/api/v1/auth/otp/verify')
        .set('Authorization', `Bearer ${token1}`)
        .send({ phone: '+919123456780', otp: badOtp, purpose: 'signup' });
      expect(fail.status).toBe(400);
    }
    const locked = await request(ctx.app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '+919123456780', otp: validOtp, purpose: 'signup' });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('OTP_ATTEMPTS_EXCEEDED');

    // Backdate existing OTP record past 30s cooldown to test 5/15m limit & fresh verify
    const user1Id = u1.body.data.user.id;
    const recentOtps = ctx.store.mobileVerificationOtps;
    recentOtps[0].created_at = new Date(Date.now() - 40_000).toISOString();

    const send2 = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '9123456780', purpose: 'signup' });
    expect(send2.status).toBe(200);

    // Attempt unverified phone update via PATCH /me -> forbidden
    const patchRes = await request(ctx.app)
      .patch('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '+919999988888' });
    expect(patchRes.status).toBe(403);
    expect(patchRes.body.error.code).toBe('PHONE_CHANGE_REQUIRES_OTP');

    // Verify u1 with fresh OTP
    const verify1 = await request(ctx.app)
      .post('/api/v1/auth/otp/verify')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '+919123456780', otp: send2.body.data.devSandboxOtp, purpose: 'signup' });
    expect(verify1.status).toBe(200);

    // Second user cannot hijack already-verified mobile number
    const u2 = await request(ctx.app).post('/api/v1/auth/register').send({
      fullName: 'Student Two',
      email: 'two@example.com',
      phone: '9888777666',
      password: 'Password@123',
      board: 'AP',
      device: {
        deviceId: 'android-device-phase-c-102',
        deviceName: 'Pixel 7',
        platform: 'android',
      },
    });
    const dupOtp = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${u2.body.data.tokens.accessToken}`)
      .send({ phone: '9123456780', purpose: 'signup' });
    expect(dupOtp.status).toBe(409);
    expect(dupOtp.body.error.code).toBe('PHONE_ALREADY_IN_USE');

    // Enforce 5 OTP requests / 15m window on u1 (u1 already has 2; add 3 backdated rows -> total 5)
    for (let k = 0; k < 3; k += 1) {
      await ctx.store.createMobileOtp({
        user_id: user1Id,
        phone_e164: '+919123456780',
        purpose: 'profile_phone_change',
        otp_hash: '0'.repeat(64),
        provider_mode: 'local_test_sandbox',
        attempt_count: 0,
        max_attempts: 5,
        expires_at: new Date(Date.now() + 60_000).toISOString(),
        created_at: new Date(Date.now() - 120_000).toISOString(),
      });
    }
    for (const row of ctx.store.mobileVerificationOtps) {
      if (row.user_id === user1Id) {
        row.created_at = new Date(Date.now() - 45_000).toISOString();
      }
    }
    const sixthSend = await request(ctx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${token1}`)
      .send({ phone: '9123456781', purpose: 'profile_phone_change' });
    expect(sixthSend.status).toBe(429);
    expect(sixthSend.body.error.code).toBe('OTP_RATE_LIMITED');
  });

  it('fails clearly with OTP_PROVIDER_NOT_CONFIGURED when unconfigured SMS adapter is selected & supports login with profile email resolution', async () => {
    const unconfigured = createOtpTestApp({ OTP_PROVIDER: 'msg91' });
    const reg = await request(unconfigured.app).post('/api/v1/auth/register').send({
      fullName: 'SMS Test Student',
      email: 'sms@example.com',
      phone: '9876501234',
      password: 'Password@123',
      board: 'AP',
      device: {
        deviceId: 'android-device-phase-c-201',
        deviceName: 'Pixel 7',
        platform: 'android',
      },
    });
    const otpRes = await request(unconfigured.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${reg.body.data.tokens.accessToken}`)
      .send({ phone: '9876501234', purpose: 'signup' });

    expect(otpRes.status).toBe(503);
    expect(otpRes.body.error.code).toBe('OTP_PROVIDER_NOT_CONFIGURED');

    // Verify concurrent duplicate consumeMobileOtp calls cannot both consume same challenge
    const raceCtx = createOtpTestApp();
    const rReg = await request(raceCtx.app).post('/api/v1/auth/register').send({
      fullName: 'Race User',
      email: 'race@example.com',
      phone: '9876509988',
      password: 'Password@123',
      board: 'TS',
      device: { deviceId: 'android-device-phase-c-race', deviceName: 'Pixel 7', platform: 'android' },
    });
    const rSend = await request(raceCtx.app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${rReg.body.data.tokens.accessToken}`)
      .send({ phone: '9876509988', purpose: 'signup' });
    expect(rSend.status).toBe(200);
    const activeId = raceCtx.store.mobileVerificationOtps[0].id;
    const first = await raceCtx.store.consumeMobileOtp(activeId);
    const second = await raceCtx.store.consumeMobileOtp(activeId);
    expect(first?.id).toBe(activeId);
    expect(second).toBeNull();

    // Verify login works cleanly without ReferenceError even when profile is missing/sparse
    unconfigured.store.profiles.delete(reg.body.data.user.id);
    const loginRes = await request(unconfigured.app).post('/api/v1/auth/login').send({
      email: 'sms@example.com',
      password: 'Password@123',
      device: {
        deviceId: 'android-device-phase-c-201',
        deviceName: 'Pixel 7',
        platform: 'android',
      },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.user.email).toBe('sms@example.com');
  });
});
