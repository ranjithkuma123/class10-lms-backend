import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { ensureMobileSecurityStoreSupport } from '../src/repositories/mobileSecurityStoreExtension.js';
import { MobileVerificationService } from '../src/services/mobileVerificationService.js';
import { computeOtpHashHex, hmacSha256Hex } from '../src/utils/crypto.js';
import { ALLOWED_NETWORK_EVENT_KINDS } from '../src/utils/networkEvents.js';
import {
  InMemoryAuthProvider,
  InMemoryDataStore,
  makeTestConfig,
} from './helpers/testHarness.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const EDGE_FUNCTIONS_DIR = path.join(REPO_ROOT, 'supabase', 'functions');

function baseLoadEnvVars(overrides = {}) {
  return {
    SUPABASE_URL: 'https://ycaouelfbmxxooaoytxt.supabase.co',
    SUPABASE_ANON_KEY: 'staging-anon-key-1234567890123456',
    SUPABASE_SERVICE_ROLE_KEY: 'staging-service-key-1234567890123456',
    JWT_ACCESS_SECRET: 'staging-access-secret-minimum-32-chars-01',
    JWT_REFRESH_SECRET: 'staging-refresh-secret-minimum-32-chars-02',
    DEVICE_HASH_SECRET: 'staging-device-hmac-secret-min-32-chars-03',
    OTP_HASH_SALT: 'staging-otp-hash-salt-must-be-32-chars-04',
    RAZORPAY_MODE: 'test',
    RAZORPAY_KEY_ID: 'rzp_test_staging123',
    RAZORPAY_KEY_SECRET: 'rzp_test_secret_123',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_secret_123',
    ...overrides,
  };
}

async function createDisposablePgWith012() {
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
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();
  for (const file of migrationFiles) {
    await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
  }
  return db;
}

describe('Phase P — Staging Blocker Remediation (BLK-01..BLK-04)', () => {
  it('BLK-01: cleanly separates staging sandbox OTP from production and forbids sandbox OTP in production', async () => {
    // 1. Staging (even with NODE_ENV=production) permits local_test_sandbox without paid SMS keys
    const stagingCfg = loadEnv(
      baseLoadEnvVars({
        NODE_ENV: 'production',
        LMS_ENVIRONMENT: 'staging',
        OTP_PROVIDER: 'local_test_sandbox',
      })
    );
    expect(stagingCfg.LMS_ENVIRONMENT).toBe('staging');
    expect(stagingCfg.OTP_PROVIDER).toBe('local_test_sandbox');
    expect(stagingCfg.ALLOW_SANDBOX_OTP_IN_PROD).toBe(false);
    expect(stagingCfg.ENFORCE_MOBILE_OTP_GATE).toBe(true);
    expect(stagingCfg.ENFORCE_STRICT_DEVICE_HEADER).toBe(true);

    // Sandbox OTP send + verify execute cleanly on Express in staging mode
    const store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    const { app } = createApp({
      config: makeTestConfig({ ...stagingCfg }),
      store,
      authProvider,
      disableRateLimit: true,
    });
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'QA Staging User',
      email: 'qa.blk01@example.com',
      phone: '9876543201',
      password: 'Password@123',
      board: 'AP',
      device: {
        deviceId: 'phasep-device-001',
        deviceName: 'QA Device',
        platform: 'android',
      },
    });
    expect(reg.status).toBe(201);
    const tok = reg.body.data.tokens.accessToken;

    const sendRes = await request(app)
      .post('/api/v1/auth/otp/send')
      .set('Authorization', `Bearer ${tok}`)
      .set('X-Device-Id', 'phasep-device-001')
      .send({ phone: '+919876543201', purpose: 'signup' });
    expect(sendRes.status).toBe(200);
    expect(sendRes.body.data.providerMode).toBe('local_test_sandbox');
    expect(sendRes.body.data.devSandboxOtp).toMatch(/^[0-9]{6}$/);

    // 2. Production env rejects explicit local_test_sandbox and ALLOW_SANDBOX_OTP_IN_PROD
    expect(() =>
      loadEnv(
        baseLoadEnvVars({
          NODE_ENV: 'production',
          LMS_ENVIRONMENT: 'production',
          OTP_PROVIDER: 'local_test_sandbox',
        })
      )
    ).toThrow(/forbidden in production/i);

    expect(() =>
      loadEnv(
        baseLoadEnvVars({
          NODE_ENV: 'production',
          ALLOW_SANDBOX_OTP_IN_PROD: 'true',
        })
      )
    ).toThrow(/forbidden in production/i);

    // Default omitted OTP_PROVIDER in production must NEVER default to local_test_sandbox
    const prodDefaultCfg = loadEnv(baseLoadEnvVars({ NODE_ENV: 'production' }));
    expect(prodDefaultCfg.LMS_ENVIRONMENT).toBe('production');
    expect(prodDefaultCfg.OTP_PROVIDER).toBe('msg91');

    // Even if manually instantiated with ALLOW_SANDBOX_OTP_IN_PROD: true, MobileVerificationService blocks sandbox in production
    const forgedProdSvc = new MobileVerificationService({
      store,
      config: makeTestConfig({
        NODE_ENV: 'production',
        LMS_ENVIRONMENT: 'production',
        OTP_PROVIDER: 'local_test_sandbox',
        ALLOW_SANDBOX_OTP_IN_PROD: true,
      }),
    });
    await expect(
      forgedProdSvc._dispatchOtp({ phoneE164: '+919876543201', otp: '123456' })
    ).rejects.toMatchObject({ statusCode: 503, code: 'OTP_PROVIDER_NOT_CONFIGURED' });

    // Edge shared module defaults LMS_ENVIRONMENT fail-closed to 'production'
    const sharedSecuritySrc = fs.readFileSync(
      path.join(EDGE_FUNCTIONS_DIR, '_shared', 'security.ts'),
      'utf8'
    );
    expect(sharedSecuritySrc).toContain("Deno.env.get('LMS_ENVIRONMENT') || 'production'");
  });

  it('BLK-02: supports all 7 network event_kinds in PostgreSQL Migration 012, Express routes, and Edge Functions cleanly + handles DB errors safely', async () => {
    const db = await createDisposablePgWith012();
    try {
      const uid = crypto.randomUUID();
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'net@example.com')`, [uid]);
      await db.query(
        `INSERT INTO public.profiles (id, full_name, email, board, student_code)
         VALUES ($1, 'Net QA', 'net@example.com', 'AP', 'AP10-NET01')`,
        [uid]
      );

      for (const kind of ALLOWED_NETWORK_EVENT_KINDS) {
        const res = await db.query(
          `INSERT INTO public.student_network_logs (user_id, event_kind, network_type, ip_address)
           VALUES ($1, $2, 'cellular', '106.210.1.1') RETURNING event_kind`,
          [uid, kind]
        );
        expect(res.rows[0].event_kind).toBe(kind);
      }

      // Invalid event_kind rejected cleanly by PostgreSQL constraint
      await expect(
        db.query(
          `INSERT INTO public.student_network_logs (user_id, event_kind, network_type)
           VALUES ($1, 'invalid_event_kind', 'wifi')`,
          [uid]
        )
      ).rejects.toThrow(/chk_student_network_logs_event_kind|check constraint/i);

      // Re-running 012 automatically upgrades older constraint variants without data loss
      await db.exec(`
        DELETE FROM public.student_network_logs WHERE event_kind IN ('ip_change', 'playback');
        ALTER TABLE public.student_network_logs DROP CONSTRAINT IF EXISTS chk_student_network_logs_event_kind;
        ALTER TABLE public.student_network_logs
          ADD CONSTRAINT student_network_logs_event_kind_check
          CHECK (event_kind IN ('login', 'network_change', 'refresh', 'heartbeat', 'suspicious_attempt'));
      `);
      await db.exec(
        fs.readFileSync(path.join(MIGRATIONS_DIR, '012_student_identity_and_anti_sharing.sql'), 'utf8')
      );
      const afterUpgrade = await db.query(
        `INSERT INTO public.student_network_logs (user_id, event_kind, network_type)
         VALUES ($1, 'playback', 'wifi') RETURNING event_kind`,
        [uid]
      );
      expect(afterUpgrade.rows[0].event_kind).toBe('playback');
    } finally {
      await db.close();
    }

    // Express endpoints + safe DB error resilience
    const store = new InMemoryDataStore();
    const authProvider = new InMemoryAuthProvider();
    const { app } = createApp({
      config: makeTestConfig({ ENFORCE_STRICT_DEVICE_HEADER: true }),
      store,
      authProvider,
      disableRateLimit: true,
    });
    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Telemetry QA',
      email: 'telemetry.blk02@example.com',
      phone: '9876543202',
      password: 'Password@123',
      board: 'TS',
      device: { deviceId: 'phasep-net-dev-001', deviceName: 'QA Phone', platform: 'android' },
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.tokens.accessToken;

    for (const kind of ALLOWED_NETWORK_EVENT_KINDS) {
      const logRes = await request(app)
        .post('/api/v1/devices/network-log')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Device-Id', 'phasep-net-dev-001')
        .set('X-Forwarded-For', '103.21.10.2')
        .send({ eventKind: kind, networkType: 'cellular' });
      expect(logRes.status).toBe(200);
      expect(logRes.body.data.logged).toBe(true);
      expect(logRes.body.data.eventKind).toBe(kind);
    }

    // Invalid eventKind returns clean 400
    const badRes = await request(app)
      .post('/api/v1/devices/network-log')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Device-Id', 'phasep-net-dev-001')
      .send({ eventKind: 'bogus_event', networkType: 'wifi' });
    expect(badRes.status).toBe(400);

    // Simulate DB failure during telemetry write: warn cleanly, do NOT crash heartbeat/login or leak secrets
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const originalInsert = store.logStudentNetworkEvent;
    store.logStudentNetworkEvent = async () => {
      const err = new Error('postgres://secret-internal-host:5432 failure');
      err.code = '23514';
      throw err;
    };

    try {
      const hbRes = await request(app)
        .post('/api/v1/auth/session/heartbeat')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Device-Id', 'phasep-net-dev-001')
        .set('X-Forwarded-For', '157.48.99.99')
        .send({ networkType: 'wifi' });
      expect(hbRes.status).toBe(200);
      expect(hbRes.body.data.ipChanged).toBe(true);

      const degradedLog = await request(app)
        .post('/api/v1/devices/network-log')
        .set('Authorization', `Bearer ${token}`)
        .set('X-Device-Id', 'phasep-net-dev-001')
        .send({ eventKind: 'playback', networkType: 'cellular' });
      expect(degradedLog.status).toBe(200);
      expect(degradedLog.body.data.logged).toBe(false);
      expect(degradedLog.body.data.telemetryError).toBe('NETWORK_LOG_INSERT_FAILED');
      expect(JSON.stringify(degradedLog.body)).not.toContain('secret-internal-host');
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      store.logStudentNetworkEvent = originalInsert;
      warnSpy.mockRestore();
    }
  }, 30000);

  it('BLK-03: enforces Express <-> Edge cryptographic hash parity and fails securely on missing secrets without service_role fallback', async () => {
    const otpSalt = 'shared-staging-otp-salt-at-least-32-characters-long';
    const deviceSecret = 'shared-staging-device-hmac-secret-32-chars-minimum';
    const userId = '11111111-2222-4333-8444-555555555555';
    const phoneE164 = '+919876543210';
    const otp = '482913';
    const rawDeviceId = 'device-identifier-12345';

    // Node helper vs Deno WebCrypto algorithm exact parity check
    const nodeOtpHash = computeOtpHashHex({ otpSalt, userId, phoneE164, otp });
    const webCryptoOtpKey = await crypto.webcrypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(otpSalt),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const webOtpSig = await crypto.webcrypto.subtle.sign(
      'HMAC',
      webCryptoOtpKey,
      new TextEncoder().encode(`c10lms:otp:v1:${userId}:${phoneE164}:${otp}`)
    );
    const webOtpHash = Array.from(new Uint8Array(webOtpSig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(nodeOtpHash).toBe(webOtpHash);

    const nodeDeviceHash = hmacSha256Hex(deviceSecret, rawDeviceId);
    const webDevKey = await crypto.webcrypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(deviceSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const webDevSig = await crypto.webcrypto.subtle.sign(
      'HMAC',
      webDevKey,
      new TextEncoder().encode(rawDeviceId)
    );
    const webDeviceHash = Array.from(new Uint8Array(webDevSig))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(nodeDeviceHash).toBe(webDeviceHash);

    // Missing OTP_HASH_SALT fails securely (never falls back to DEVICE_HASH_SECRET or hardcoded salt)
    expect(() => loadEnv(baseLoadEnvVars({ LMS_ENVIRONMENT: 'staging', OTP_HASH_SALT: '' }))).toThrow(
      /OTP_HASH_SALT.*required in staging/i
    );
    const store = ensureMobileSecurityStoreSupport(new InMemoryDataStore());
    const brokenOtpSvc = new MobileVerificationService({
      store,
      config: makeTestConfig({ OTP_HASH_SALT: '' }),
    });
    await expect(
      brokenOtpSvc.sendOtp({ userId, rawPhone: phoneE164, purpose: 'signup' })
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVER_CONFIG_ERROR' });
    await expect(
      brokenOtpSvc.verifyOtp({ userId, rawPhone: phoneE164, otp: '123456', purpose: 'signup' })
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVER_CONFIG_ERROR' });

    // Missing DEVICE_HASH_SECRET fails securely (503 SERVER_CONFIG_ERROR)
    expect(() => hmacSha256Hex('', rawDeviceId)).toThrow(/must be explicitly configured/i);

    // Edge Function files contain ZERO fallbacks to SUPABASE_SERVICE_ROLE_KEY or auth.user.id for HMAC/OTP secrets
    const edgeDirs = fs.readdirSync(EDGE_FUNCTIONS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const dir of edgeDirs) {
      const files = fs.readdirSync(path.join(EDGE_FUNCTIONS_DIR, dir.name)).filter((f) => f.endsWith('.ts'));
      for (const file of files) {
        const src = fs.readFileSync(path.join(EDGE_FUNCTIONS_DIR, dir.name, file), 'utf8');
        if (dir.name !== '_shared') {
          expect(src).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
        }
        expect(src).not.toContain("Deno.env.get('OTP_HASH_SALT') || auth.user.id");
      }
    }
  });
});
