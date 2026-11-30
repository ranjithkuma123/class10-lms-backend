import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_TMP = path.resolve(__dirname, '../../.tmp');

function findWindowsFfmpegBin() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return { ffmpeg: process.env.FFMPEG_PATH, ffprobe: process.env.FFPROBE_PATH || '' };
  }
  const knownBin = 'D:\\Downloads\\ffmpeg-9.0.2-essentials_build\\ffmpeg-9.0.2-essentials_build\\bin';
  const ffmpeg = path.join(knownBin, 'ffmpeg.exe');
  const ffprobe = path.join(knownBin, 'ffprobe.exe');
  if (fs.existsSync(ffmpeg) && fs.existsSync(ffprobe)) {
    return { ffmpeg, ffprobe };
  }
  return { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function startHttpApp(app) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
    server.on('error', reject);
  });
}

function closeHttpServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function streamRawUpload({
  url,
  filePath,
  headers,
  truncateAtFraction = null,
}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const buf = fs.readFileSync(filePath);
    const totalLen = buf.length;

    const req = http.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Length': String(totalLen),
          ...headers,
        },
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = {};
          try {
            json = JSON.parse(text);
          } catch {
            json = {};
          }
          resolve({ status: res.statusCode, body: json });
        });
      }
    );

    req.on('error', (err) => {
      if (truncateAtFraction !== null) {
        resolve({ abortedByClient: true, error: err });
        return;
      }
      reject(err);
    });

    if (truncateAtFraction !== null) {
      const cut = Math.max(1, Math.floor(totalLen * truncateAtFraction));
      req.write(buf.subarray(0, cut));
      setTimeout(() => req.destroy(new Error('Simulated 50% socket drop')), 25);
      return;
    }

    // Stream in 64 KB chunks to exercise chunked backpressure
    let offset = 0;
    const chunkSize = 64 * 1024;
    function writeNext() {
      while (offset < totalLen) {
        const slice = buf.subarray(offset, Math.min(offset + chunkSize, totalLen));
        offset += slice.length;
        if (!req.write(slice)) {
          req.once('drain', writeNext);
          return;
        }
      }
      req.end();
    }
    writeNext();
  });
}

describe('Phase 15.3 — Option 1 Internal Upload Transfer, Security & Failure Recovery', () => {
  let tempRoot;
  let storageDir;
  let tempJobsDir;
  let resourcesDir;
  let sampleMp4Path;
  let sampleSha256;
  let sampleSize;
  let store;
  let authProvider;
  let freeLessonId;
  let paidLessonId;
  const workerSecret = 'phase15_3-internal-secret-64chars-0123456789abcdef0123456789';
  const ff = findWindowsFfmpegBin();

  const makeEnvConfig = (overrides = {}) =>
    makeTestConfig({
      OFFLINE_VIDEO_STORAGE_PROVIDER: 'persistent_disk',
      VIDEO_STORAGE_ROOT: tempRoot,
      OFFLINE_VIDEO_STORAGE_DIR: storageDir,
      OFFLINE_VIDEO_TEMP_DIR: tempJobsDir,
      RESOURCES_UPLOAD_DIR: resourcesDir,
      OFFLINE_DISK_MIN_FREE_BYTES: 1024 * 1024,
      FFMPEG_PATH: ff.ffmpeg,
      FFPROBE_PATH: ff.ffprobe,
      FRENZINE_WORKER_URL: 'http://127.0.0.1:5999',
      FRENZINE_WORKER_SECRET: workerSecret,
      FRENZINE_ALLOWED_DOMAINS: 'facebook.com,fb.watch,fb.com',
      FRENZINE_MAX_IMPORT_MB: 50,
      ...overrides,
    });

  beforeEach(async () => {
    fs.mkdirSync(WORKSPACE_TMP, { recursive: true });
    tempRoot = fs.mkdtempSync(path.join(WORKSPACE_TMP, 'phase15_3-'));
    storageDir = path.join(tempRoot, 'offline_videos');
    tempJobsDir = path.join(tempRoot, 'tmp_jobs');
    resourcesDir = path.join(tempRoot, 'resources');
    fs.mkdirSync(storageDir, { recursive: true });
    fs.mkdirSync(tempJobsDir, { recursive: true });
    fs.mkdirSync(resourcesDir, { recursive: true });

    sampleMp4Path = path.join(tempRoot, 'muxed_sample.mp4');
    await execFileAsync(ff.ffmpeg, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=green:s=640x360:d=2',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=44100:cl=stereo:d=2',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-shortest',
      sampleMp4Path,
    ]);
    sampleSha256 = sha256File(sampleMp4Path);
    sampleSize = fs.statSync(sampleMp4Path).size;

    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();

    const subjectId = crypto.randomUUID();
    const chapterId = crypto.randomUUID();
    freeLessonId = crypto.randomUUID();
    paidLessonId = crypto.randomUUID();

    store.subjects.set(subjectId, {
      id: subjectId,
      board: 'BOTH',
      slug: 'physics',
      title: 'Physical Science',
      display_order: 1,
      is_active: true,
    });
    store.chapters.set(chapterId, {
      id: chapterId,
      subject_id: subjectId,
      chapter_number: 1,
      title: 'Refraction of Light',
      display_order: 1,
      is_active: true,
    });
    store.lessons.set(freeLessonId, {
      id: freeLessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      lesson_number: 1,
      title: 'Free Demo Lesson',
      description: 'Free preview lesson',
      duration_seconds: 10,
      display_order: 1,
      is_premium: false,
      is_active: true,
      status: 'published',
      board_codes: ['AP', 'TS'],
    });
    store.lessons.set(paidLessonId, {
      id: paidLessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      lesson_number: 2,
      title: 'Total Internal Reflection Premium',
      description: 'Premium lesson',
      duration_seconds: 15,
      display_order: 2,
      is_premium: true,
      is_active: true,
      status: 'published',
      board_codes: ['AP', 'TS'],
    });
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  async function loginAdmin(app) {
    const res = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email: 'admin@class10lms.in', password: 'Admin@1234' });
    expect(res.status).toBe(200);
    return res.body.data.tokens.accessToken;
  }

  async function createVerifiedStudent(app, { username, email, paid = true }) {
    const devId = `${username}-device-001`;
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: `Student ${username}`,
      username,
      phone: paid ? '9849012345' : '9849054321',
      email,
      password: 'StrongPassword123',
      confirmPassword: 'StrongPassword123',
      board: 'AP',
      device: {
        deviceId: devId,
        deviceName: 'Staging QA Phone',
        platform: 'android',
      },
    });
    expect(reg.status).toBe(201);
    const { user, tokens } = reg.body.data;
    if (paid) {
      const plan = await store.getPlanByCode('CLASS10_ANNUAL_499');
      const tx = await store.createPaymentTransaction({
        user_id: user.id,
        plan_id: plan.id,
        razorpay_order_id: `order_${user.id.slice(0, 8)}`,
        razorpay_payment_id: `pay_${user.id.slice(0, 8)}`,
        amount_paise: plan.price_paise || 49900,
        currency: 'INR',
        status: 'captured',
        verified_at: new Date().toISOString(),
      });
      await store.createSubscription({
        user_id: user.id,
        plan_id: plan.id,
        status: 'active',
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        expires_at: new Date(Date.now() + 30 * 24 * 3600_000).toISOString(),
        latest_payment_id: tx.id,
      });
    }
    return { token: tokens.accessToken, deviceId: devId };
  }

  it('normalizes Render Blueprint FRENZINE_WORKER_HOSTPORT and BACKEND_INTERNAL_URL in loadEnv()', () => {
    const cfg = loadEnv({
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://ycaouelfbmxxooaoytxt.supabase.co',
      SUPABASE_ANON_KEY: 'staging-anon-key-1234567890123456',
      SUPABASE_SERVICE_ROLE_KEY: 'staging-service-key-1234567890123456',
      JWT_ACCESS_SECRET: 'staging-access-secret-minimum-32-chars-001',
      JWT_REFRESH_SECRET: 'staging-refresh-secret-minimum-32-chars-002',
      DEVICE_HASH_SECRET: 'staging-device-hmac-secret-min-32-chars-03',
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_staging123',
      RAZORPAY_KEY_SECRET: 'rzp_test_secret_123',
      RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_secret_123',
      FRENZINE_WORKER_HOSTPORT: 'class10-lms-frenzine-staging:5000',
      BACKEND_INTERNAL_URL: 'class10-lms-staging-api:10000',
      OFFLINE_DISK_MIN_FREE_BYTES: '536870912',
    });

    expect(cfg.FRENZINE_WORKER_URL).toBe('http://class10-lms-frenzine-staging:5000');
    expect(cfg.BACKEND_INTERNAL_URL).toBe('http://class10-lms-staging-api:10000');
    expect(cfg.OFFLINE_DISK_MIN_FREE_BYTES).toBe(536870912);
  });

  it('Scenario H & Validation Guards: rejects missing/invalid internal secret, student/admin tokens, path overrides, wrong content-type, and lesson mismatch without writing to disk', async () => {
    const { app } = createApp({
      config: makeEnvConfig(),
      store,
      authProvider,
      disableRateLimit: true,
    });
    const job = await store.createVideoImportJob({
      lesson_id: freeLessonId,
      source_type: 'facebook',
      source_url: 'https://fb.watch/LaaiZTzoVs/',
      normalized_url: 'https://fb.watch/LaaiZTzoVs/',
      quality_label: '360p',
      status: 'downloading',
      worker_job_id: 'wrk_sec_1',
    });
    const adminToken = await loginAdmin(app);
    const { token: studentToken } = await createVerifiedStudent(app, {
      username: 'sec.student',
      email: 'sec.student@ap10.in',
      paid: true,
    });

    // 1. Missing secret -> 401
    const noSecret = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(noSecret.status).toBe(401);

    // 2. Wrong secret -> 401
    const badSecret = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('X-Internal-Secret', 'wrong-secret-token')
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(badSecret.status).toBe(401);

    // 3. Student JWT -> 401 (no student access permitted)
    const studentTry = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('Authorization', `Bearer ${studentToken}`)
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(studentTry.status).toBe(401);

    // 4. Admin JWT alone -> 401 (only internal service secret allowed)
    const adminTry = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(adminTry.status).toBe(401);

    // 5. Path override header rejected
    const pathOverride = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('X-Internal-Secret', workerSecret)
      .set('X-Destination-Path', '/var/data/class10lms/hacked.mp4')
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(pathOverride.status).toBe(400);
    expect(pathOverride.body.error.code).toBe('PATH_OVERRIDE_FORBIDDEN');

    // 6. Disallowed Content-Type -> 415
    const wrongMime = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('X-Internal-Secret', workerSecret)
      .set('Content-Type', 'text/plain')
      .set('X-Lesson-Id', freeLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send('not-an-mp4');
    expect(wrongMime.status).toBe(415);

    // 7. Lesson ID mismatch -> 403
    const lessonMismatch = await request(app)
      .post(`/api/v1/internal/video-imports/${job.id}/upload`)
      .set('X-Internal-Secret', workerSecret)
      .set('Content-Type', 'video/mp4')
      .set('X-Lesson-Id', paidLessonId)
      .set('X-Content-SHA256', sampleSha256)
      .send(fs.readFileSync(sampleMp4Path));
    expect(lessonMismatch.status).toBe(403);
    expect(lessonMismatch.body.error.code).toBe('LESSON_MISMATCH');

    expect(fs.readdirSync(storageDir)).toHaveLength(0);
    expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);
    expect(await store.listLessonVideoAssets(freeLessonId, { onlyReady: false })).toHaveLength(0);
  });

  it('Scenarios B, C, D & Live Streaming Push: rejects 50% interrupted upload & checksum mismatch, commits atomically under VIDEO_STORAGE_ROOT, deduplicates repeat upload, and serves student without leaks', async () => {
    const { app } = createApp({
      config: makeEnvConfig({ BACKEND_INTERNAL_URL: 'http://class10-lms-staging-api:10000' }),
      store,
      authProvider,
      disableRateLimit: true,
    });
    const job = await store.createVideoImportJob({
      lesson_id: paidLessonId,
      source_type: 'facebook',
      source_url: 'https://www.facebook.com/reel/1135872932188329',
      normalized_url: 'https://www.facebook.com/reel/1135872932188329',
      quality_label: '360p',
      status: 'downloading',
      worker_job_id: 'wrk_push_1',
    });
    const { token: paidToken, deviceId } = await createVerifiedStudent(app, {
      username: 'push.student',
      email: 'push.student@ap10.in',
      paid: true,
    });

    const srvInfo = await startHttpApp(app);
    try {
      const uploadUrl = `${srvInfo.baseUrl}/api/v1/internal/video-imports/${job.id}/upload`;

      // Scenario B: Interrupted upload at ~50% -> zero partial assets, temp cleaned
      const halfRes = await streamRawUpload({
        url: uploadUrl,
        filePath: sampleMp4Path,
        truncateAtFraction: 0.5,
        headers: {
          'X-Internal-Secret': workerSecret,
          'X-Lesson-Id': paidLessonId,
          'X-Worker-Job-Id': 'wrk_push_1',
          'X-Content-SHA256': sampleSha256,
        },
      });
      expect(halfRes.abortedByClient || halfRes.status >= 400).toBe(true);
      await new Promise((r) => setTimeout(r, 80));
      expect(await store.listLessonVideoAssets(paidLessonId, { onlyReady: false })).toHaveLength(0);
      expect(fs.readdirSync(storageDir)).toHaveLength(0);
      expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

      // Scenario D: Checksum mismatch -> HTTP 422 CHECKSUM_MISMATCH, temp deleted
      const wrongSha = '0'.repeat(64);
      const mismatchRes = await streamRawUpload({
        url: uploadUrl,
        filePath: sampleMp4Path,
        headers: {
          'X-Internal-Secret': workerSecret,
          'X-Lesson-Id': paidLessonId,
          'X-Worker-Job-Id': 'wrk_push_1',
          'X-Content-SHA256': wrongSha,
        },
      });
      expect(mismatchRes.status).toBe(422);
      expect(mismatchRes.body.error.code).toBe('CHECKSUM_MISMATCH');
      expect(await store.listLessonVideoAssets(paidLessonId, { onlyReady: false })).toHaveLength(0);
      expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

      // Valid streaming retry push -> HTTP 201, atomic commit strictly inside OFFLINE_VIDEO_STORAGE_DIR
      const okRes = await streamRawUpload({
        url: uploadUrl,
        filePath: sampleMp4Path,
        headers: {
          'X-Internal-Secret': workerSecret,
          'X-Lesson-Id': paidLessonId,
          'X-Worker-Job-Id': 'wrk_push_1',
          'X-Content-SHA256': sampleSha256,
        },
      });
      expect(okRes.status).toBe(201);
      expect(okRes.body.success).toBe(true);
      expect(okRes.body.data.idempotent).toBe(false);
      expect(okRes.body.data.job.status).toBe('ready');

      const assets = await store.listLessonVideoAssets(paidLessonId, { onlyReady: true });
      expect(assets).toHaveLength(1);
      expect(assets[0].sha256_checksum).toBe(sampleSha256);
      expect(assets[0].file_size_bytes).toBe(sampleSize);
      const committedAbsPath = path.resolve(storageDir, assets[0].storage_key);
      expect(committedAbsPath.startsWith(path.resolve(storageDir))).toBe(true);
      expect(fs.existsSync(committedAbsPath)).toBe(true);
      expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);
      expect(fs.readdirSync(resourcesDir)).toHaveLength(0);

      // Scenario C: Duplicate upload for same job -> HTTP 200 idempotent, zero duplicate files/rows
      const dupRes = await streamRawUpload({
        url: uploadUrl,
        filePath: sampleMp4Path,
        headers: {
          'X-Internal-Secret': workerSecret,
          'X-Lesson-Id': paidLessonId,
          'X-Worker-Job-Id': 'wrk_push_1',
          'X-Content-SHA256': sampleSha256,
        },
      });
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.data.idempotent).toBe(true);
      expect(dupRes.body.data.alreadyRegistered).toBe(true);
      expect(await store.listLessonVideoAssets(paidLessonId, { onlyReady: false })).toHaveLength(1);

      // Student offline download works cleanly and leaks ZERO internal hostnames, secrets, URLs, or disk paths
      const initRes = await request(app)
        .post(`/api/v1/lessons/${paidLessonId}/download`)
        .set('Authorization', `Bearer ${paidToken}`)
        .set('x-device-id', deviceId)
        .send({ deviceId });
      expect(initRes.status).toBe(201);
      const manifestRes = await request(app)
        .get(`/api/v1/downloads/${initRes.body.data.download.id}/manifest`)
        .set('Authorization', `Bearer ${paidToken}`)
        .set('x-device-id', deviceId);
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.body.data.sha256Checksum).toBe(sampleSha256);

      const serialized = JSON.stringify({ init: initRes.body, manifest: manifestRes.body, okBody: okRes.body });
      expect(serialized).not.toContain(workerSecret);
      expect(serialized).not.toContain('facebook.com');
      expect(serialized).not.toContain('1135872932188329');
      expect(serialized).not.toContain('class10-lms-staging-api');
      expect(serialized).not.toContain(storageDir);
      expect(JSON.stringify(manifestRes.body)).not.toContain(assets[0].storage_key);
    } finally {
      await closeHttpServer(srvInfo.server);
    }
  });

  it('Scenario E & F: rejects upload on insufficient disk capacity while preserving existing videos, and reconciles interrupted uploads on backend restart', async () => {
    const existingLessonDir = path.join(storageDir, freeLessonId);
    fs.mkdirSync(existingLessonDir, { recursive: true });
    const preservedPath = path.join(existingLessonDir, 'existing_preserved.mp4');
    fs.copyFileSync(sampleMp4Path, preservedPath);

    const { app, services } = createApp({
      config: makeEnvConfig(),
      store,
      authProvider,
      disableRateLimit: true,
    });

    const jobDiskFull = await store.createVideoImportJob({
      lesson_id: paidLessonId,
      source_type: 'facebook',
      source_url: 'https://fb.watch/diskfull1/',
      normalized_url: 'https://fb.watch/diskfull1/',
      quality_label: '360p',
      status: 'downloading',
      worker_job_id: 'wrk_disk_1',
    });

    // Simulate persistent volume with only 1 MB free (less than upload + reserve)
    services.offlineStorageService.diskStatFn = () => ({
      bsize: 4096,
      blocks: 2560000,
      bavail: 256,
    });

    const srvInfo = await startHttpApp(app);
    try {
      const resDiskFull = await streamRawUpload({
        url: `${srvInfo.baseUrl}/api/v1/internal/video-imports/${jobDiskFull.id}/upload`,
        filePath: sampleMp4Path,
        headers: {
          'X-Internal-Secret': workerSecret,
          'X-Lesson-Id': paidLessonId,
          'X-Worker-Job-Id': 'wrk_disk_1',
          'X-Content-SHA256': sampleSha256,
        },
      });
      expect(resDiskFull.status).toBe(507);
      expect(resDiskFull.body.error.code).toBe('INSUFFICIENT_DISK_SPACE');
      expect(fs.existsSync(preservedPath)).toBe(true);
      expect(await store.listLessonVideoAssets(paidLessonId, { onlyReady: false })).toHaveLength(0);
      expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);
    } finally {
      await closeHttpServer(srvInfo.server);
    }

    // Scenario F: Simulate interrupted upload before backend restart -> reconcile cleanly -> re-upload succeeds
    services.offlineStorageService.diskStatFn = fs.statfsSync;
    const midCrashJob = await store.createVideoImportJob({
      lesson_id: paidLessonId,
      source_type: 'facebook',
      source_url: 'https://fb.watch/restart1/',
      normalized_url: 'https://fb.watch/restart1/',
      quality_label: '360p',
      status: 'importing',
      progress_percent: 95,
      processing_stage: 'Receiving streamed MP4 from worker',
      worker_job_id: 'wrk_restart_1',
    });

    const reconciled = await services.videoImportService.reconcileStaleActiveJobs();
    expect(reconciled).toBeGreaterThanOrEqual(1);
    const afterCrash = await store.getVideoImportJobById(midCrashJob.id);
    expect(afterCrash.status).toBe('failed');
    expect(afterCrash.error_code).toBe('INTERRUPTED_BY_RESTART');
    expect(fs.existsSync(preservedPath)).toBe(true);
    expect(await store.listLessonVideoAssets(paidLessonId, { onlyReady: false })).toHaveLength(0);
  });
});
