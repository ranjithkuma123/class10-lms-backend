import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

describe('Phase W7 — Zero-Cost Free-Tier Ephemeral Demo Gating', () => {
  let app;
  let store;
  let adminToken;
  let paidStudentToken;
  let unpaidStudentToken;
  let subjectId;
  let chapterId;
  let freeLessonId;
  let premiumLessonId;

  beforeEach(async () => {
    store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    const config = {
      ...makeTestConfig(),
      LMS_ENVIRONMENT: 'staging',
      STAGING_PAYMENT_PROVIDER: 'mock',
      OTP_HASH_SALT: 'StagingOtpHashSaltMinimumLengthThirtyTwoChars99',
      DISABLE_VIDEO_INGESTION: true,
      DISABLE_OFFLINE_VIDEO_DOWNLOADS: true,
      DISABLE_LOCAL_FILE_UPLOADS: true,
    };

    ({ app } = createApp({
      config,
      store,
      authProvider,
      disableRateLimit: true,
    }));

    const adminRes = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@class10lms.in', password: 'Admin@1234' });
    adminToken = adminRes.body.data.tokens.accessToken;

    subjectId = crypto.randomUUID();
    chapterId = crypto.randomUUID();
    freeLessonId = crypto.randomUUID();
    premiumLessonId = crypto.randomUUID();

    store.subjects.set(subjectId, {
      id: subjectId,
      slug: 'mathematics',
      title: 'Mathematics',
      board: 'BOTH',
      board_codes: ['AP', 'TS'],
      is_active: true,
      status: 'published',
      display_order: 1,
    });
    store.chapters.set(chapterId, {
      id: chapterId,
      subject_id: subjectId,
      chapter_number: 1,
      title: 'Real Numbers',
      is_active: true,
      status: 'published',
      display_order: 1,
    });
    store.lessons.set(freeLessonId, {
      id: freeLessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      title: '1.1 Free Demo Lesson',
      duration_seconds: 600,
      is_premium: false,
      is_active: true,
      status: 'published',
      display_order: 1,
    });
    store.lessons.set(premiumLessonId, {
      id: premiumLessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      title: '1.2 Premium Demo Lesson',
      duration_seconds: 900,
      is_premium: true,
      is_active: true,
      status: 'published',
      display_order: 2,
    });

    // Seed an existing asset row (e.g. if metadata exists without ephemeral disk)
    await store.upsertLessonVideoAsset({
      lesson_id: freeLessonId,
      storage_provider: 'persistent_disk',
      storage_key: 'demo/sample.mp4',
      original_file_name: 'sample.mp4',
      quality_label: '720p',
      mime_type: 'video/mp4',
      file_size_bytes: 1024,
      duration_seconds: 60,
      sha256_checksum: 'a'.repeat(64),
      is_downloadable: true,
      is_default: true,
      transcoding_status: 'ready',
    });

    await store.upsertVideoSource(freeLessonId, {
      provider: 'private_asset_stream',
      file_name: 'sample.mp4',
      mime_type: 'video/mp4',
      status: 'published',
    });

    const paidSignup = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'w7.paid@example.com',
        password: 'Password123',
        fullName: 'W7 Paid Student',
        username: 'w7paid01',
        phone: '+919900001122',
        board: 'AP',
        device: { deviceId: 'dev-w7-paid-1234', deviceName: 'Pixel 7' },
      });
    const paidUserId = paidSignup.body.data.user.id;
    paidStudentToken = paidSignup.body.data.tokens.accessToken;
    await store.updateProfile(paidUserId, { phone_verified: true, phone_e164: '+919900001122' });
    const plan = await store.getPlanByCode('CLASS10_ANNUAL_499');
    const capturedPayment = await store.createPaymentTransaction({
      user_id: paidUserId,
      plan_id: plan.id,
      razorpay_order_id: 'order_w7_test_001',
      razorpay_payment_id: 'pay_w7_test_001',
      amount_paise: plan.price_paise,
      currency: 'INR',
      status: 'captured',
      verified_at: new Date().toISOString(),
    });
    await store.createSubscription({
      user_id: paidUserId,
      plan_id: plan.id,
      status: 'active',
      latest_payment_id: capturedPayment.id,
      starts_at: new Date(Date.now() - 3600_000).toISOString(),
      expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    });

    const unpaidSignup = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'w7.unpaid@example.com',
        password: 'Password123',
        fullName: 'W7 Unpaid Student',
        username: 'w7unpaid01',
        phone: '+919900001123',
        board: 'AP',
        device: { deviceId: 'dev-w7-unpaid-12', deviceName: 'Pixel 6' },
      });
    const unpaidUserId = unpaidSignup.body.data.user.id;
    unpaidStudentToken = unpaidSignup.body.data.tokens.accessToken;
    await store.updateProfile(unpaidUserId, { phone_verified: true, phone_e164: '+919900001123' });
  });

  it('disables Frenzine video import creation while reporting capabilities honestly', async () => {
    const listRes = await request(app)
      .get('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.capabilities).toEqual({
      videoIngestionEnabled: false,
      offlineDownloadsEnabled: false,
    });

    const createRes = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        lessonId: freeLessonId,
        sourceType: 'facebook',
        sourceUrl: 'https://www.facebook.com/watch/?v=123456',
      });
    expect(createRes.status).toBe(503);
    expect(createRes.body.error.code).toBe('VIDEO_INGESTION_DISABLED');
  });

  it('blocks ephemeral local MP4 uploads and offline downloads while preserving auth & subscription gates', async () => {
    // 1. Admin binary MP4 upload disabled cleanly
    const upRes = await request(app)
      .post(`/api/v1/admin/lessons/${freeLessonId}/offline-assets/upload`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'video/mp4')
      .send(Buffer.from('000000186674797069736f6d', 'hex'));
    expect(upRes.status).toBe(503);
    expect(upRes.body.error.code).toBe('OFFLINE_DOWNLOADS_DISABLED');

    // 2. Lesson detail hides downloadable capability honestly
    const detailRes = await request(app)
      .get(`/api/v1/lessons/${freeLessonId}`)
      .set('Authorization', `Bearer ${paidStudentToken}`)
      .set('X-Device-Id', 'dev-w7-paid-1234');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.playbackCapabilities.offlineDownloadsEnabled).toBe(false);
    expect(detailRes.body.data.playbackCapabilities.hasDownloadableAsset).toBe(false);
    expect(detailRes.body.data.offlineAsset).toBeNull();

    // 3. Unpaid user still gets 403 SUBSCRIPTION_REQUIRED on premium lesson download
    const unpaidDl = await request(app)
      .post(`/api/v1/lessons/${premiumLessonId}/download`)
      .set('Authorization', `Bearer ${unpaidStudentToken}`)
      .set('X-Device-Id', 'dev-w7-unpaid-12')
      .send({});
    expect(unpaidDl.status).toBe(403);
    expect(unpaidDl.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    // 4. Paid user gets clean 503 OFFLINE_DOWNLOADS_DISABLED instead of broken disk download
    const paidDl = await request(app)
      .post(`/api/v1/lessons/${freeLessonId}/download`)
      .set('Authorization', `Bearer ${paidStudentToken}`)
      .set('X-Device-Id', 'dev-w7-paid-1234')
      .send({});
    expect(paidDl.status).toBe(503);
    expect(paidDl.body.error.code).toBe('OFFLINE_DOWNLOADS_DISABLED');

    // 5. Playback authorize still blocks unpaid premium user with 403 and fails paid private_asset_stream cleanly with 503
    const unpaidPlay = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${unpaidStudentToken}`)
      .set('X-Device-Id', 'dev-w7-unpaid-12')
      .send({ lessonId: premiumLessonId, deviceId: 'dev-w7-unpaid-12' });
    expect(unpaidPlay.status).toBe(403);

    const paidPlay = await request(app)
      .post('/api/v1/playback/authorize')
      .set('Authorization', `Bearer ${paidStudentToken}`)
      .set('X-Device-Id', 'dev-w7-paid-1234')
      .send({ lessonId: freeLessonId, deviceId: 'dev-w7-paid-1234' });
    expect(paidPlay.status).toBe(503);
    expect(paidPlay.body.error.code).toBe('OFFLINE_DOWNLOADS_DISABLED');
  });

  it('blocks base64 local disk resource upload while keeping PostgreSQL markdown resources enabled', async () => {
    const fileRes = await request(app)
      .post('/api/v1/admin/resources')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Demo PDF File',
        subjectId,
        chapterId,
        resourceType: 'chapter_notes',
        mimeType: 'application/pdf',
        fileName: 'notes.pdf',
        contentBase64: Buffer.from('%PDF-1.4\n%test', 'utf8').toString('base64'),
      });
    expect(fileRes.status).toBe(503);
    expect(fileRes.body.error.code).toBe('EPHEMERAL_STORAGE_DISABLED');

    const mdRes = await request(app)
      .post('/api/v1/admin/resources')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Demo Markdown Notes',
        subjectId,
        chapterId,
        resourceType: 'chapter_notes',
        contentMarkdown: '# Euclid Division Lemma\nKey formulas for Class 10.',
      });
    expect(mdRes.status).toBe(201);
  });
});
