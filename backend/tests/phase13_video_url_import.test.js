import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { validateAndNormalizeImportUrl } from '../src/services/videoImportService.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const ROLLBACKS_DIR = path.join(MIGRATIONS_DIR, 'rollbacks');
const FRENZINE_APP_PATH = path.join(REPO_ROOT, 'frenzine downly', 'frenzine downly', 'app.py');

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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function createDisposablePgWithStubs() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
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
  return db;
}

describe('Phase 13 — Admin Video URL Import (Facebook -> Frenzine Downly -> Private Storage -> Student Download)', () => {
  const TEST_TMP_ROOT = path.join(REPO_ROOT, '.tmp', 'phase13-tests');
  const ff = findWindowsFfmpegBin();

  let tempRoot;
  let storageDir;
  let tempJobsDir;
  let resourcesDir;
  let workerTempDir;
  let store;
  let authProvider;
  let subjectId;
  let chapterId;
  let lessonId;
  let freeLessonId;

  const deviceA = {
    deviceId: 'android-phase13-dev-001',
    deviceName: 'Pixel 8 Pro',
    manufacturer: 'Google',
    osVersion: '15',
    appVersion: '1.0.0',
    platform: 'android',
  };

  beforeEach(() => {
    fs.mkdirSync(TEST_TMP_ROOT, { recursive: true });
    tempRoot = fs.mkdtempSync(path.join(TEST_TMP_ROOT, 'run-'));
    storageDir = path.join(tempRoot, 'offline_videos');
    tempJobsDir = path.join(tempRoot, 'tmp_jobs');
    resourcesDir = path.join(tempRoot, 'resources');
    workerTempDir = path.join(tempRoot, 'worker_tmp');
    fs.mkdirSync(storageDir, { recursive: true });
    fs.mkdirSync(tempJobsDir, { recursive: true });
    fs.mkdirSync(resourcesDir, { recursive: true });
    fs.mkdirSync(workerTempDir, { recursive: true });

    store = new InMemoryDataStore();
    authProvider = new InMemoryAuthProvider();

    subjectId = crypto.randomUUID();
    chapterId = crypto.randomUUID();
    lessonId = crypto.randomUUID();
    freeLessonId = crypto.randomUUID();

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
    store.lessons.set(lessonId, {
      id: lessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      lesson_number: 1,
      title: 'Total Internal Reflection Demo',
      description: 'Premium lesson imported via authorized URL',
      duration_seconds: 10,
      display_order: 1,
      is_premium: true,
      is_active: true,
      status: 'published',
      board_codes: ['AP', 'TS'],
    });
    store.lessons.set(freeLessonId, {
      id: freeLessonId,
      subject_id: subjectId,
      chapter_id: chapterId,
      lesson_number: 2,
      title: 'Free Demo Lesson',
      description: 'Free preview lesson',
      duration_seconds: 7,
      display_order: 2,
      is_premium: false,
      is_active: true,
      status: 'published',
      board_codes: ['AP', 'TS'],
    });
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  function makeEnvConfig(extra = {}) {
    return makeTestConfig({
      OFFLINE_VIDEO_STORAGE_PROVIDER: 'persistent_disk',
      OFFLINE_VIDEO_STORAGE_DIR: storageDir,
      OFFLINE_VIDEO_TEMP_DIR: tempJobsDir,
      RESOURCES_UPLOAD_DIR: resourcesDir,
      FFMPEG_PATH: ff.ffmpeg,
      FFPROBE_PATH: ff.ffprobe,
      FRENZINE_MAX_IMPORT_MB: 256,
      FRENZINE_MAX_DURATION_SECONDS: 3600,
      FRENZINE_JOB_TIMEOUT_SECONDS: 120,
      ...extra,
    });
  }

  async function loginAdmin(app, email = 'admin@class10lms.in', password = 'Admin@1234') {
    const res = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ email, password });
    expect(res.status).toBe(200);
    return res.body.data.tokens.accessToken;
  }

  async function createVerifiedStudent(app, { username, email, paid = true }) {
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: `Student ${username}`,
      username,
      phone: paid ? '9849012345' : '9849054321',
      email,
      password: 'StrongPassword123',
      confirmPassword: 'StrongPassword123',
      board: 'AP',
      device: deviceA,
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
    return { user, token: tokens.accessToken };
  }

  it('Migration 011 applies cleanly on PostgreSQL, enforces RLS hiding source_url from students/anon, and rolls back safely', async () => {
    const db = await createDisposablePgWithStubs();
    try {
      const migrationFiles = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => /^\d+_.*\.sql$/i.test(f))
        .sort();
      expect(migrationFiles).toContain('011_video_import_jobs.sql');

      for (const file of migrationFiles) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
        await db.exec(sql);
      }

      // Check video_import_jobs RLS enabled and anon/authenticated lack privileges
      const rlsCheck = await db.query(
        `SELECT relrowsecurity,
                has_table_privilege('anon', 'public.video_import_jobs', 'SELECT') AS anon_sel,
                has_table_privilege('authenticated', 'public.video_import_jobs', 'SELECT') AS auth_sel,
                has_table_privilege('authenticated', 'public.video_import_jobs', 'INSERT') AS auth_ins
         FROM pg_class WHERE relname = 'video_import_jobs'`
      );
      expect(rlsCheck.rows[0]?.relrowsecurity).toBe(true);
      expect(rlsCheck.rows[0]?.anon_sel).toBe(false);
      expect(rlsCheck.rows[0]?.auth_sel).toBe(false);
      expect(rlsCheck.rows[0]?.auth_ins).toBe(false);

      // Verify inside an explicit transaction that SET LOCAL ROLE authenticated is denied
      await db.exec('BEGIN;');
      await db.exec('SET LOCAL ROLE authenticated;');
      let studentDenied = false;
      try {
        await db.query('SELECT source_url FROM public.video_import_jobs');
      } catch (err) {
        studentDenied = /permission denied/i.test(err.message);
      }
      expect(studentDenied).toBe(true);
      await db.exec('ROLLBACK;');

      // Verify rollback 011 drops table cleanly and re-apply works
      const rb011 = fs.readFileSync(path.join(ROLLBACKS_DIR, '011_video_import_jobs.rollback.sql'), 'utf8');
      await db.exec(rb011);
      const afterRb = await db.query(`SELECT to_regclass('public.video_import_jobs') AS reg`);
      expect(afterRb.rows[0].reg).toBeNull();

      const apply011 = fs.readFileSync(path.join(MIGRATIONS_DIR, '011_video_import_jobs.sql'), 'utf8');
      await db.exec(apply011);
      const reApplied = await db.query(`SELECT to_regclass('public.video_import_jobs') AS reg`);
      expect(reApplied.rows[0].reg).toBe('video_import_jobs');
    } finally {
      await db.close();
    }
  }, 30_000);

  it('enforces admin RBAC, domain allowlist, invalid URL rejection, and DNS/IP SSRF blocking', async () => {
    const { app } = createApp({
      config: makeEnvConfig(),
      store,
      authProvider,
      disableRateLimit: true,
      videoImportDnsLookup: async () => [{ address: '157.240.1.35', family: 4 }],
    });
    const adminToken = await loginAdmin(app);
    const { token: studentToken } = await createVerifiedStudent(app, {
      username: 'p13student',
      email: 'p13student@ap10.in',
      paid: true,
    });

    // 1. Unauthenticated / Student requests blocked
    const noAuth = await request(app).post('/api/v1/admin/video-imports').send({
      lessonId,
      sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
    });
    expect(noAuth.status).toBe(401);

    const asStudent = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ lessonId, sourceUrl: 'https://fb.watch/LaaiZTzoVs/' });
    expect(asStudent.status).toBe(401);

    // 2. Role without videos:manage (teacher) blocked with 403
    const createTeacher = await request(app)
      .post('/api/v1/admin/admins')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Physics Teacher',
        email: 'p13teacher@class10lms.in',
        password: 'Teacher@12345',
        roleCode: 'teacher',
      });
    expect(createTeacher.status).toBe(201);
    const teacherToken = await loginAdmin(app, 'p13teacher@class10lms.in', 'Teacher@12345');
    const asTeacher = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ lessonId, sourceUrl: 'https://fb.watch/LaaiZTzoVs/' });
    expect(asTeacher.status).toBe(403);

    // 3. Invalid URL / Unauthorized domain / SSRF host rejections
    const invalidInputs = [
      'not-a-valid-url',
      'file:///C:/Windows/win.ini',
      'https://user:secret@www.facebook.com/watch/?v=123',
      'https://evil.example.com/video.mp4',
      'http://localhost:5000/api/info',
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
    ];
    for (const badUrl of invalidInputs) {
      const res = await request(app)
        .post('/api/v1/admin/video-imports')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ lessonId, sourceUrl: badUrl });
      expect(res.status).toBe(400);
    }

    // 4. DNS rebinding / private IP resolution rejection
    await expect(
      validateAndNormalizeImportUrl('https://www.facebook.com/watch/?v=123', {
        allowedDomains: ['facebook.com', 'fb.watch'],
        dnsLookup: async () => [{ address: '10.0.0.5', family: 4 }],
      })
    ).rejects.toThrow(/private or reserved IP/i);

    await expect(
      validateAndNormalizeImportUrl('https://fb.watch/abc/', {
        allowedDomains: ['facebook.com', 'fb.watch'],
        dnsLookup: async () => [{ address: '::1', family: 6 }],
      })
    ).rejects.toThrow(/private or reserved IP/i);
  });

  it('rejects worker auth failures, download errors, FFmpeg errors, invalid non-MP4, corrupted/no-audio MP4s, supports timeout + cancel + cleanup, and prevents duplicates', async () => {
    // Generate a real video-only (no audio stream) MP4 using ffmpeg for strict stream validation test
    const videoOnlyMp4 = path.join(tempRoot, 'video_only.mp4');
    await execFileAsync(ff.ffmpeg, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=320x240:d=1',
      '-c:v',
      'libx264',
      videoOnlyMp4,
    ]);
    const incompatibleCodecMp4 = path.join(tempRoot, 'incompatible_codec.mp4');
    await execFileAsync(ff.ffmpeg, [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=red:s=320x240:d=1',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=48000:duration=1',
      '-filter:a',
      'volume=0.1',
      '-shortest',
      '-c:v',
      'mpeg4',
      '-c:a',
      'aac',
      incompatibleCodecMp4,
    ]);

    let mode = 'worker_auth_fail';
    const mockWorker = {
      submitCalls: 0,
      deletedIds: [],
      cancelledIds: [],
      async submitJob(payload) {
        this.submitCalls += 1;
        if (mode === 'worker_auth_fail') {
          const e = new Error('Unauthorized worker request.');
          e.statusCode = 401;
          throw e;
        }
        if (mode === 'slow_cancel') {
          return { job_id: `w_${payload.job_id}`, status: 'downloading', progress_percent: 25 };
        }
        return { job_id: `w_${payload.job_id}`, status: 'ready', progress_percent: 95 };
      },
      async getJobStatus(wId) {
        if (mode === 'worker_fail') {
          return {
            job_id: wId,
            status: 'failed',
            error_code: 'FFMPEG_FAILED',
            error_message: 'FFmpeg failed while muxing video and audio.',
          };
        }
        if (mode === 'slow_cancel') {
          return { job_id: wId, status: 'downloading', progress_percent: 45 };
        }
        return { job_id: wId, status: 'ready', progress_percent: 95 };
      },
      async streamJobFileToPath(_wId, destPath) {
        if (mode === 'invalid_non_mp4') {
          const fakeHtml = '<html><body>Not an MP4 video file payload</body></html>'.repeat(3);
          fs.writeFileSync(destPath, fakeHtml);
          return { bytesReceived: Buffer.byteLength(fakeHtml), workerSha256: '' };
        }
        if (mode === 'corrupted_mp4') {
          const bad = Buffer.alloc(128, 0);
          bad.writeUInt32BE(24, 0);
          bad.write('ftypisom', 4, 'ascii');
          fs.writeFileSync(destPath, bad);
          return { bytesReceived: 128, workerSha256: '' };
        }
        if (mode === 'missing_audio') {
          fs.copyFileSync(videoOnlyMp4, destPath);
          return { bytesReceived: fs.statSync(videoOnlyMp4).size, workerSha256: '' };
        }
        if (mode === 'incompatible_codec') {
          fs.copyFileSync(incompatibleCodecMp4, destPath);
          return { bytesReceived: fs.statSync(incompatibleCodecMp4).size, workerSha256: '' };
        }
        throw new Error(`Unexpected mode: ${mode}`);
      },
      async cancelJob(wId) {
        this.cancelledIds.push(wId);
        return { job_id: wId, status: 'cancelled' };
      },
      async deleteJob(wId) {
        this.deletedIds.push(wId);
      },
    };

    const { app } = createApp({
      config: makeEnvConfig(),
      store,
      authProvider,
      disableRateLimit: true,
      videoImportWorkerClient: mockWorker,
      videoImportDnsLookup: async () => [{ address: '157.240.1.35', family: 4 }],
    });
    const adminToken = await loginAdmin(app);

    const waitJobTerminal = async (jobId) => {
      for (let i = 0; i < 40; i += 1) {
        const res = await request(app)
          .get(`/api/v1/admin/video-imports/${jobId}`)
          .set('Authorization', `Bearer ${adminToken}`);
        const job = res.body.data.job;
        if (['ready', 'failed', 'cancelled'].includes(job.status)) return job;
        await new Promise((r) => setTimeout(r, 60));
      }
      throw new Error('Timed out waiting for job terminal state');
    };

    // Case 1: Worker authentication error + retry test
    mode = 'worker_auth_fail';
    const r1 = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1001' });
    expect(r1.status).toBe(202);
    const job1Failed = await waitJobTerminal(r1.body.data.job.id);
    expect(job1Failed.status).toBe('failed');
    expect(job1Failed.errorMessage).toMatch(/Unauthorized worker/i);

    // Case 2: Invalid non-MP4 file rejected + temp dir cleaned up
    mode = 'invalid_non_mp4';
    const retryRes = await request(app)
      .post(`/api/v1/admin/video-imports/${job1Failed.id}/retry`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ replaceExisting: true });
    expect(retryRes.status).toBe(202);
    const job1NonMp4 = await waitJobTerminal(job1Failed.id);
    expect(job1NonMp4.status).toBe('failed');
    expect(job1NonMp4.errorCode).toBe('INVALID_MP4_FILE');
    expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

    // Case 3: Corrupted MP4 rejected by FFprobe
    mode = 'corrupted_mp4';
    const r3 = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1002' });
    const jobCorrupt = await waitJobTerminal(r3.body.data.job.id);
    expect(jobCorrupt.status).toBe('failed');
    expect(jobCorrupt.errorCode).toBe('CORRUPTED_MP4_FILE');
    expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

    // Case 4: Video-only MP4 (missing audio stream) rejected by strict FFprobe validation
    mode = 'missing_audio';
    const r4 = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1003' });
    const jobNoAudio = await waitJobTerminal(r4.body.data.job.id);
    expect(jobNoAudio.status).toBe('failed');
    expect(jobNoAudio.errorCode).toBe('MISSING_AUDIO_STREAM');
    expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

    // Case 5: Unsupported video codecs and quiet audio are prepared for playback before registration
    mode = 'incompatible_codec';
    const r5Compatible = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1005' });
    const jobPlayable = await waitJobTerminal(r5Compatible.body.data.job.id);
    expect(jobPlayable.status).toBe('ready');
    const [playableAsset] = await store.listLessonVideoAssets(lessonId, { onlyReady: true });
    const playablePath = path.join(storageDir, playableAsset.storage_key);
    const probeResult = await execFileAsync(ff.ffprobe, [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name',
      '-of',
      'json',
      playablePath,
    ]);
    const streamCodecs = JSON.parse(probeResult.stdout).streams;
    expect(streamCodecs.find((stream) => stream.codec_type === 'video')?.codec_name).toBe('h264');
    expect(streamCodecs.find((stream) => stream.codec_type === 'audio')?.codec_name).toBe('aac');
    const [sourceLoudness, preparedLoudness] = await Promise.all(
      [incompatibleCodecMp4, playablePath].map(async (filePath) => {
        const result = await execFileAsync(ff.ffmpeg, [
          '-hide_banner',
          '-nostats',
          '-i',
          filePath,
          '-map',
          '0:a:0',
          '-af',
          'loudnorm=I=-14:TP=-1:LRA=8:print_format=json',
          '-f',
          'null',
          'NUL',
        ]);
        const metrics = result.stderr.match(/\{\s*"input_i"[\s\S]*?\}/);
        if (!metrics) throw new Error(`FFmpeg did not report loudness metrics for ${filePath}`);
        return JSON.parse(metrics[0]);
      })
    );
    expect(Number(preparedLoudness.input_i)).toBeGreaterThan(Number(sourceLoudness.input_i) + 3);
    expect(Number(preparedLoudness.input_tp)).toBeLessThan(-1);
    expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

    // Case 6: Active duplicate prevention & cancellation
    mode = 'slow_cancel';
    const r5 = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1004' });
    expect(r5.status).toBe(202);

    const dup = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=1004' });
    expect(dup.status).toBe(200);
    expect(dup.body.data.duplicatePrevented).toBe(true);
    expect(dup.body.data.job.id).toBe(r5.body.data.job.id);

    const cancelRes = await request(app)
      .post(`/api/v1/admin/video-imports/${r5.body.data.job.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.cancelled).toBe(true);
    expect(cancelRes.body.data.job.status).toBe('cancelled');
    expect(await store.listLessonVideoAssets(freeLessonId, { onlyReady: false })).toHaveLength(0);
    expect(fs.readdirSync(storageDir)).toEqual([lessonId]);
  }, 30_000);

  it('LIVE END-TO-END: Admin imports real Facebook URL via Frenzine Downly -> private storage -> asset registration -> student authorized encrypted download stream (no secret/URL leaks)', async () => {
    const workerPort = await getFreePort();
    const workerSecret = 'live-phase13-worker-secret-32chars';

    const workerProc = spawn(process.env.PYTHON || 'python', [FRENZINE_APP_PATH], {
      env: {
        ...process.env,
        FRENZINE_HOST: '127.0.0.1',
        FRENZINE_PORT: String(workerPort),
        FRENZINE_WORKER_SECRET: workerSecret,
        FRENZINE_WORKER_TEMP_DIR: workerTempDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const waitWorkerReady = async () => {
      for (let i = 0; i < 40; i += 1) {
        try {
          const res = await fetch(`http://127.0.0.1:${workerPort}/api/internal/health`, {
            headers: { 'X-Worker-Token': workerSecret, Connection: 'close' },
          });
          await res.body?.cancel().catch(() => {});
          if (res.ok) return;
        } catch {
          // Retry until Flask listens
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      throw new Error('Frenzine Downly Flask worker did not start in time');
    };

    try {
      await waitWorkerReady();

      const { app } = createApp({
        config: makeEnvConfig({
          FRENZINE_WORKER_URL: `http://127.0.0.1:${workerPort}`,
          FRENZINE_WORKER_SECRET: workerSecret,
        }),
        store,
        authProvider,
        disableRateLimit: true,
      });

      const adminToken = await loginAdmin(app);
      const { token: paidToken } = await createVerifiedStudent(app, {
        username: 'paid.ssc.student',
        email: 'paid.ssc@ap10.in',
        paid: true,
      });
      const { token: unpaidToken } = await createVerifiedStudent(app, {
        username: 'unpaid.ssc.student',
        email: 'unpaid.ssc@ap10.in',
        paid: false,
      });

      // 1. Admin initiates import of real Facebook video
      const importRes = await request(app)
        .post('/api/v1/admin/video-imports')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          lessonId,
          sourceType: 'facebook',
          sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
          qualityLabel: 'best',
        });
      expect(importRes.status).toBe(202);
      const jobId = importRes.body.data.job.id;

      // 2. Poll until Ready
      let finalJob = null;
      for (let i = 0; i < 90; i += 1) {
        const pollRes = await request(app)
          .get(`/api/v1/admin/video-imports/${jobId}`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(pollRes.status).toBe(200);
        finalJob = pollRes.body.data.job;
        if (['ready', 'failed', 'cancelled'].includes(finalJob.status)) break;
        await new Promise((r) => setTimeout(r, 500));
      }

      expect(finalJob?.status).toBe('ready');
      expect(finalJob.fileSizeBytes).toBe(2382750);
      expect(finalJob.resolution).toBe('1080x1920');
      expect(finalJob.sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(finalJob.videoAssetId).toBeTruthy();

      // 3. Verify asset registered in lesson_video_assets & stored ONLY in private OFFLINE_VIDEO_STORAGE_DIR
      const assets = await store.listLessonVideoAssets(lessonId, { onlyReady: true });
      expect(assets).toHaveLength(1);
      expect(assets[0].storage_provider).toBe('persistent_disk');
      expect(assets[0].sha256_checksum).toBe(finalJob.sha256);
      expect(fs.readdirSync(resourcesDir)).toHaveLength(0);
      expect(fs.readdirSync(tempJobsDir)).toHaveLength(0);

      // 4. Verify idempotency: re-submitting same URL reports existing asset without creating duplicate
      const repeatSameUrl = await request(app)
        .post('/api/v1/admin/video-imports')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          lessonId,
          sourceType: 'facebook',
          sourceUrl: 'https://fb.watch/LaaiZTzoVs/',
          qualityLabel: 'best',
        });
      expect(repeatSameUrl.status).toBe(200);
      expect(repeatSameUrl.body.data.alreadyRegistered).toBe(true);
      expect((await store.listLessonVideoAssets(lessonId, { onlyReady: false })).length).toBe(1);

      // 5. Verify existing-asset guard: different URL without replaceExisting=true returns 409 Conflict
      const diffUrlNoReplace = await request(app)
        .post('/api/v1/admin/video-imports')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          lessonId,
          sourceType: 'facebook',
          sourceUrl: 'https://www.facebook.com/watch/?v=999999999',
          qualityLabel: '1920p',
          replaceExisting: false,
        });
      expect(diffUrlNoReplace.status).toBe(409);

      // 6. Unpaid student CANNOT download premium imported lesson
      const unpaidInit = await request(app)
        .post(`/api/v1/lessons/${lessonId}/download`)
        .set('Authorization', `Bearer ${unpaidToken}`)
        .set('x-device-id', deviceA.deviceId)
        .send({ deviceId: deviceA.deviceId });
      expect(unpaidInit.status).toBe(403);

      // 7. Paid student downloads through LMS offline API -> zero leak of Facebook URL, Frenzine URL, or server path
      const lessonDetail = await request(app)
        .get(`/api/v1/lessons/${lessonId}`)
        .set('Authorization', `Bearer ${paidToken}`)
        .set('x-device-id', deviceA.deviceId);
      expect(lessonDetail.status).toBe(200);
      expect(lessonDetail.body.data.playbackCapabilities.hasDownloadableAsset).toBe(true);

      const paidInit = await request(app)
        .post(`/api/v1/lessons/${lessonId}/download`)
        .set('Authorization', `Bearer ${paidToken}`)
        .set('x-device-id', deviceA.deviceId)
        .send({ deviceId: deviceA.deviceId });
      expect(paidInit.status).toBe(201);
      const dlId = paidInit.body.data.download.id;

      const manifestRes = await request(app)
        .get(`/api/v1/downloads/${dlId}/manifest`)
        .set('Authorization', `Bearer ${paidToken}`)
        .set('x-device-id', deviceA.deviceId);
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.body.data.sha256Checksum).toBe(finalJob.sha256);
      expect(manifestRes.body.data.fileSize).toBe(2382750);
      expect(manifestRes.body.data.offlineLease.token).toBeTruthy();

      const leakedSurface = JSON.stringify({
        lessonDetail: lessonDetail.body,
        paidInit: paidInit.body,
        manifest: manifestRes.body,
      });
      expect(leakedSurface).not.toContain('fb.watch');
      expect(leakedSurface).not.toContain('facebook.com');
      expect(leakedSurface).not.toContain('LaaiZTzoVs');
      expect(leakedSurface).not.toContain(workerSecret);
      expect(leakedSurface).not.toContain('offline_videos');
      expect(leakedSurface).not.toContain(assets[0].storage_key);

      // 8. Verify HTTP 206 resumable chunk Range streaming + full SHA-256 verification
      const streamUrlObj = new URL(manifestRes.body.data.streamUrl);
      const streamPathWithToken = `${streamUrlObj.pathname}${streamUrlObj.search}`;

      const rangeRes = await request(app)
        .get(streamPathWithToken)
        .set('Range', 'bytes=0-65535')
        .buffer(true)
        .parse((res, cb) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers['content-range']).toBe('bytes 0-65535/2382750');
      expect(rangeRes.body.subarray(4, 8).toString('ascii')).toBe('ftyp');

      const fullStreamRes = await request(app)
        .get(streamPathWithToken)
        .buffer(true)
        .parse((res, cb) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(fullStreamRes.status).toBe(200);
      expect(fullStreamRes.body.length).toBe(2382750);
      const downloadedSha = crypto.createHash('sha256').update(fullStreamRes.body).digest('hex');
      expect(downloadedSha).toBe(finalJob.sha256);

      // Verify PATCH /status completion check enforces SHA-256
      const syncOk = await request(app)
        .patch(`/api/v1/downloads/${dlId}/status`)
        .set('Authorization', `Bearer ${paidToken}`)
        .send({
          status: 'completed',
          bytesDownloaded: 2382750,
          fileSize: 2382750,
          verifiedChecksum: downloadedSha,
        });
      expect(syncOk.status).toBe(200);
      expect(syncOk.body.data.download.downloadStatus).toBe('completed');
    } finally {
      workerProc.kill();
    }
  }, 60_000);

  it('reports worker restart losses clearly, reconciles orphaned active jobs on backend restart, and exposes safe disk telemetry without leaking host paths', async () => {
    const mockWorker = {
      async submitJob(payload) {
        return { job_id: `w_${payload.job_id}`, status: 'downloading', progress_percent: 20 };
      },
      async getJobStatus() {
        const err = new Error('Worker import job not found.');
        err.code = 'JOB_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      },
      async deleteJob() {},
    };

    const { app, services } = createApp({
      config: makeEnvConfig(),
      store,
      authProvider,
      disableRateLimit: true,
      videoImportWorkerClient: mockWorker,
      videoImportDnsLookup: async () => [{ address: '157.240.1.35', family: 4 }],
    });
    const adminToken = await loginAdmin(app);

    // 1. Storage summary exposes safe disk bytes without exposing raw filesystem paths
    const summaryRes = await request(app)
      .get(`/api/v1/admin/lessons/${freeLessonId}/offline-assets`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.storage.provider).toBe('persistent_disk');
    expect(summaryRes.body.data.storage.resourcesUploadDirIsolated).toBe(true);
    expect(summaryRes.body.data.storage.diskTotalBytes).toBeGreaterThan(0);
    expect(summaryRes.body.data.storage.diskAvailableBytes).toBeGreaterThan(0);
    expect(JSON.stringify(summaryRes.body)).not.toContain(storageDir);
    expect(JSON.stringify(summaryRes.body)).not.toContain(resourcesDir);

    // 2. Worker losing in-memory job (404 JOB_NOT_FOUND) produces clear WORKER_RESTARTED_OR_LOST error
    const created = await request(app)
      .post('/api/v1/admin/video-imports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ lessonId: freeLessonId, sourceUrl: 'https://www.facebook.com/watch/?v=8888' });
    expect(created.status).toBe(202);
    const jobId = created.body.data.job.id;

    let lostJob = null;
    for (let i = 0; i < 40; i += 1) {
      const r = await request(app)
        .get(`/api/v1/admin/video-imports/${jobId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      lostJob = r.body.data.job;
      if (lostJob.status === 'failed') break;
      await new Promise((res) => setTimeout(res, 50));
    }
    expect(lostJob.status).toBe('failed');
    expect(lostJob.errorCode).toBe('WORKER_RESTARTED_OR_LOST');

    // 3. Backend restart stale-job reconciliation marks orphaned in-progress rows cleanly as INTERRUPTED_BY_RESTART
    const orphan = await store.createVideoImportJob({
      lesson_id: freeLessonId,
      source_type: 'facebook',
      source_url: 'https://www.facebook.com/watch/?v=7777',
      normalized_url: 'https://www.facebook.com/watch/?v=7777',
      status: 'downloading',
      progress_percent: 45,
      processing_stage: 'Downloading video',
    });
    const reconciled = await services.videoImportService.reconcileStaleActiveJobs();
    expect(reconciled).toBeGreaterThanOrEqual(1);
    const afterRestart = await store.getVideoImportJobById(orphan.id);
    expect(afterRestart.status).toBe('failed');
    expect(afterRestart.error_code).toBe('INTERRUPTED_BY_RESTART');
  });
});
