import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'supabase', 'migrations');
const ROLLBACKS_DIR = path.join(MIGRATIONS_DIR, 'rollbacks');

async function createDisposablePgWithSupabaseStubs() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN;
      END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email TEXT UNIQUE
    );
    CREATE OR REPLACE FUNCTION auth.uid()
    RETURNS UUID
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE OR REPLACE FUNCTION auth.role()
    RETURNS TEXT
    LANGUAGE sql
    STABLE
    AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'authenticated');
    $$;
  `);
  return db;
}

function readSql(dir, fileName) {
  return fs.readFileSync(path.join(dir, fileName), 'utf8');
}

async function applyMigrationsThrough012(db) {
  const files = [
    '001_initial_schema.sql',
    '002_rls_policies.sql',
    '003_seed_ap_ts_syllabus_template.sql',
    '004_private_stream_provider.sql',
    '005_video_provider_sync.sql',
    '006_admin_portal_cms.sql',
    '007_gamified_video_mcq.sql',
    '008_offline_video_downloads.sql',
    '009_phase2_registration_and_plans.sql',
    '010_phase4_learning_experience.sql',
    '011_video_import_jobs.sql',
    '012_student_identity_and_anti_sharing.sql',
  ];
  for (const file of files) {
    await db.exec(readSql(MIGRATIONS_DIR, file));
  }
}

describe('Phase B: Supabase Security Schema 012, Transactional RPCs & RLS', () => {
  it('applies 001..012 cleanly, supports idempotent re-run, and executes 012 rollback cleanly', async () => {
    const db = await createDisposablePgWithSupabaseStubs();
    try {
      await applyMigrationsThrough012(db);
      // Idempotent re-run of 012
      await db.exec(readSql(MIGRATIONS_DIR, '012_student_identity_and_anti_sharing.sql'));

      const tables = await db.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN (
            'mobile_verification_otps',
            'device_challenges',
            'device_replacement_requests',
            'student_face_templates',
            'face_verification_attempts',
            'student_network_logs'
          )
        ORDER BY table_name;
      `);
      expect(tables.rows.map((r) => r.table_name)).toEqual([
        'device_challenges',
        'device_replacement_requests',
        'face_verification_attempts',
        'mobile_verification_otps',
        'student_face_templates',
        'student_network_logs',
      ]);

      // Verify E.164 check constraint and verified-phone uniqueness
      const s1 = crypto.randomUUID();
      const s2 = crypto.randomUUID();
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 's1@ap10.in'), ($2, 's2@ap10.in')`, [s1, s2]);
      await db.query(
        `INSERT INTO public.profiles (id, full_name, email, phone_e164, phone_verified, board, student_code)
         VALUES ($1, 'Student One', 's1@ap10.in', '+919876543210', TRUE, 'AP', 'C10-B1')`,
        [s1]
      );

      // Invalid E.164 format must fail CHECK constraint
      await expect(
        db.query(
          `INSERT INTO public.profiles (id, full_name, email, phone_e164, phone_verified, board, student_code)
           VALUES ($1, 'Student Two', 's2@ap10.in', '9876543210', TRUE, 'TS', 'C10-B2')`,
          [s2]
        )
      ).rejects.toThrow();

      // Duplicate verified E.164 phone must fail unique index uq_profiles_phone_e164_verified
      await expect(
        db.query(
          `INSERT INTO public.profiles (id, full_name, email, phone_e164, phone_verified, board, student_code)
           VALUES ($1, 'Student Two', 's2@ap10.in', '+919876543210', TRUE, 'TS', 'C10-B2')`,
          [s2]
        )
      ).rejects.toThrow();

      // Rollback 012 and verify cleanup without breaking core tables
      await db.exec(readSql(ROLLBACKS_DIR, '012_student_identity_and_anti_sharing.rollback.sql'));
      const postTables = await db.query(`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name IN ('mobile_verification_otps', 'device_replacement_requests', 'student_face_templates');
      `);
      expect(postTables.rows).toHaveLength(0);

      const coreProfiles = await db.query(`SELECT id FROM public.profiles WHERE id = $1`, [s1]);
      expect(coreProfiles.rows).toHaveLength(1);

      // Re-apply 012 cleanly after rollback
      await db.exec(readSql(MIGRATIONS_DIR, '012_student_identity_and_anti_sharing.sql'));
    } finally {
      await db.close();
    }
  }, 30000);

  it('enforces single active device (MAX=1), prevents self-reactivation, and enforces single active session + admin replacement', async () => {
    const db = await createDisposablePgWithSupabaseStubs();
    try {
      await applyMigrationsThrough012(db);

      const studentId = crypto.randomUUID();
      const adminId = crypto.randomUUID();
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'ravi@ap10.in')`, [studentId]);
      await db.query(
        `INSERT INTO public.profiles (id, full_name, email, phone_e164, phone_verified, board, student_code)
         VALUES ($1, 'Ravi Kumar', 'ravi@ap10.in', '+919123456789', TRUE, 'AP', 'C10-R001')`,
        [studentId]
      );
      await db.query(
        `INSERT INTO public.admin_users (id, full_name, email, password_hash, role_code)
         VALUES ($1, 'Security Admin', 'sec.admin@class10lms.in', 'scrypt$stub', 'super_admin')`,
        [adminId]
      );

      // 1. Atomic first device registration
      const bind1 = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-1', 'spki-key-1', 'fp-key-1', 'Redmi Note 13', 'Xiaomi', '14', '1.0.0', 'android', TRUE, 'tee', '49.205.10.1'
        );`,
        [studentId]
      );
      expect(bind1.rows[0].outcome).toBe('bound');
      const dev1Id = bind1.rows[0].device_id;

      // 2. Concurrent / direct SQL attempt to insert a second active device MUST fail partial unique index
      await expect(
        db.query(
          `INSERT INTO public.user_devices (user_id, device_id_hash, public_key_fingerprint, device_name, is_active)
           VALUES ($1, 'hash-dev-2', 'fp-key-2', 'Sneaky Phone 2', TRUE);`,
          [studentId]
        )
      ).rejects.toThrow();

      // 3. Second device RPC attempt MUST be denied while preserving Device 1 + logging security event
      const bind2 = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-2', 'spki-key-2', 'fp-key-2', 'Galaxy A15', 'Samsung', '14', '1.0.0', 'android', TRUE, 'tee', '103.50.22.9'
        );`,
        [studentId]
      );
      expect(bind2.rows[0].outcome).toBe('denied_device_bound');
      expect(bind2.rows[0].bound_device_name).toBe('Redmi Note 13');

      // 4. Copied ANDROID_ID (same hash, DIFFERENT Keystore key fingerprint) MUST also be denied!
      const copiedAppAttempt = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-1', 'spki-stolen', 'fp-stolen', 'Copied Phone', 'Redmi', '14', '1.0.0', 'android', TRUE, 'tee', '103.50.22.10'
        );`,
        [studentId]
      );
      expect(copiedAppAttempt.rows[0].outcome).toBe('denied_device_bound');

      // 5. Activate single active session on Device 1
      const sess1 = await db.query(
        `SELECT * FROM public.rpc_activate_single_session_atomic(
          $1, $2, 'jti-1', 'rhash-1', NOW() + INTERVAL '7 days', '49.205.10.1', 'Dalvik/2.1', 'cellular', 'IN', 'sb-1', TRUE
        );`,
        [studentId, dev1Id]
      );
      expect(sess1.rows[0].outcome).toBe('activated');
      const sess1Id = sess1.rows[0].session_id;

      // Direct SQL attempt to insert a second unrevoked active session MUST fail partial unique index
      await expect(
        db.query(
          `INSERT INTO public.user_sessions (user_id, device_id, token_jti, refresh_token_hash, expires_at, is_revoked)
           VALUES ($1, $2, 'jti-race', 'rhash-race', NOW() + INTERVAL '7 days', FALSE);`,
          [studentId, dev1Id]
        )
      ).rejects.toThrow();

      // Re-authenticating on same verified Device 1 rotates session atomically (only 1 unrevoked row)
      const sess2 = await db.query(
        `SELECT * FROM public.rpc_activate_single_session_atomic(
          $1, $2, 'jti-2', 'rhash-2', NOW() + INTERVAL '7 days', '49.205.11.99', 'Dalvik/2.1', 'wifi', 'IN', 'sb-2', TRUE
        );`,
        [studentId, dev1Id]
      );
      expect(sess2.rows[0].outcome).toBe('activated');
      expect(sess2.rows[0].ip_changed).toBe(true);
      expect(sess2.rows[0].flagged_suspicious).toBe(false); // Hotspot/Wi-Fi switch must NOT auto-flag as fraud

      const sess1Row = await db.query(`SELECT is_revoked, revoked_reason FROM public.user_sessions WHERE id = $1`, [sess1Id]);
      expect(sess1Row.rows[0].is_revoked).toBe(true);
      expect(sess1Row.rows[0].revoked_reason).toBe('same_device_reauthenticated');

      // 6. If Device 1 is revoked externally/admin, student CANNOT self-reactivate Device 1 without approved replacement
      await db.query(
        `UPDATE public.user_devices SET is_active = FALSE, revoked_at = NOW(), revocation_reason = 'admin_revoked' WHERE id = $1`,
        [dev1Id]
      );
      const selfReactivate = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-1', 'spki-key-1', 'fp-key-1', 'Redmi Note 13', 'Xiaomi', '14', '1.0.0', 'android', TRUE, 'tee', '49.205.10.1'
        );`,
        [studentId]
      );
      expect(selfReactivate.rows[0].outcome).toBe('denied_revoked_device');

      // Restore Device 1 active to test full admin replacement flow
      await db.query(`UPDATE public.user_devices SET is_active = TRUE, revoked_at = NULL WHERE id = $1`, [dev1Id]);

      const reqInsert = await db.query(
        `INSERT INTO public.device_replacement_requests (
          user_id, old_device_id, new_device_fingerprint, new_device_id_hash, new_public_key_spki, new_device_name, reason, otp_verified
         ) VALUES ($1, $2, 'fp-key-2', 'hash-dev-2', 'spki-key-2', 'Galaxy A15', 'Lost old phone and upgraded handset', TRUE)
         RETURNING id;`,
        [studentId, dev1Id]
      );
      const reqId = reqInsert.rows[0].id;

      // Admin approves replacement -> revokes Device 1 & active sessions
      const decision = await db.query(
        `SELECT * FROM public.rpc_decide_device_replacement($1, 'approved', $2, 'sec.admin@class10lms.in', 'Verified phone ownership', '10.0.0.1');`,
        [reqId, adminId]
      );
      expect(decision.rows[0].outcome).toBe('approved');
      expect(decision.rows[0].revoked_device_id).toBe(dev1Id);

      // Revoked Device 1 (and unrelated Device 3) MUST NOT hijack approved replacement meant for hash-dev-2!
      const hijackOld = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-1', 'spki-key-1', 'fp-key-1', 'Redmi Note 13', 'Xiaomi', '14', '1.0.0', 'android', TRUE, 'tee', '49.205.10.1'
        );`,
        [studentId]
      );
      expect(hijackOld.rows[0].outcome).toBe('denied_revoked_device');

      const hijackThird = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-3', 'spki-key-3', 'fp-key-3', 'Sneaky 3', 'Xiaomi', '14', '1.0.0', 'android', TRUE, 'tee', '49.205.10.1'
        );`,
        [studentId]
      );
      expect(hijackThird.rows[0].outcome).toBe('denied_revoked_device');

      // Now new device binds atomically and marks replacement completed!
      const bindNew = await db.query(
        `SELECT * FROM public.rpc_register_verified_device_atomic(
          $1, 'hash-dev-2', 'spki-key-2', 'fp-key-2', 'Galaxy A15', 'Samsung', '14', '1.0.0', 'android', TRUE, 'strongbox', '103.50.22.9'
        );`,
        [studentId]
      );
      expect(bindNew.rows[0].outcome).toBe('bound');
      expect(bindNew.rows[0].binding_generation).toBe(2);

      const completedReq = await db.query(`SELECT status FROM public.device_replacement_requests WHERE id = $1`, [reqId]);
      expect(completedReq.rows[0].status).toBe('completed');
    } finally {
      await db.close();
    }
  }, 30000);

  it('enforces strict RLS: students cannot access OTPs/face templates or tamper with devices/sessions/profiles', async () => {
    const db = await createDisposablePgWithSupabaseStubs();
    try {
      await applyMigrationsThrough012(db);

      const s1 = crypto.randomUUID();
      const s2 = crypto.randomUUID();
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, 'a@ap10.in'), ($2, 'b@ap10.in')`, [s1, s2]);
      await db.query(
        `INSERT INTO public.profiles (id, full_name, email, phone_e164, phone_verified, board, student_code)
         VALUES ($1, 'Alice', 'a@ap10.in', '+919000000001', TRUE, 'AP', 'C10-A1'),
                ($2, 'Bob', 'b@ap10.in', '+919000000002', FALSE, 'TS', 'C10-B1')`,
        [s1, s2]
      );

      await db.query(
        `INSERT INTO public.mobile_verification_otps (user_id, phone_e164, otp_hash, expires_at)
         VALUES ($1, '+919000000001', $2, NOW() + INTERVAL '5 minutes')`,
        [s1, 'a'.repeat(64)]
      );
      await db.query(
        `INSERT INTO public.student_face_templates (user_id, encrypted_template_b64, template_sha256)
         VALUES ($1, 'enc_blob', $2)`,
        [s1, 'b'.repeat(64)]
      );
      await db.query(
        `INSERT INTO public.face_verification_attempts (user_id, attempt_type, outcome)
         VALUES ($1, 'enrollment', 'passed'), ($2, 'login_verify', 'mismatch')`,
        [s1, s2]
      );

      // Verify identity helper gates unverified accounts
      const v1 = await db.query(`SELECT public.has_verified_identity($1) AS ok`, [s1]);
      const v2 = await db.query(`SELECT public.has_verified_identity($1) AS ok`, [s2]);
      expect(v1.rows[0].ok).toBe(true);
      expect(v2.rows[0].ok).toBe(false);

      // Execute inside transaction as authenticated Student 1
      await db.exec('BEGIN;');
      await db.exec(`SET LOCAL ROLE authenticated;`);
      await db.exec(`SELECT set_config('request.jwt.claim.sub', '${s1}', true);`);

      const expectSqlDenied = async (sql) => {
        await db.exec('SAVEPOINT sp_rls;');
        let failed = false;
        try {
          await db.query(sql);
        } catch {
          failed = true;
        }
        await db.exec('ROLLBACK TO SAVEPOINT sp_rls; RELEASE SAVEPOINT sp_rls;');
        expect(failed).toBe(true);
      };

      // Forbidden tables (must error due to REVOKE ALL)
      await expectSqlDenied(`SELECT * FROM public.mobile_verification_otps`);
      await expectSqlDenied(`SELECT * FROM public.device_challenges`);
      await expectSqlDenied(`SELECT * FROM public.student_face_templates`);
      await expectSqlDenied(`SELECT * FROM public.user_sessions`);
      await expectSqlDenied(`SELECT * FROM public.security_events`);
      await expectSqlDenied(`SELECT public.rpc_decide_device_replacement(gen_random_uuid(), 'approved', gen_random_uuid())`);

      // Cannot mutate own profiles/devices/replacement status
      await expectSqlDenied(`UPDATE public.profiles SET phone_verified = TRUE`);
      await expectSqlDenied(`UPDATE public.user_devices SET is_active = FALSE`);

      // Can read ONLY own face attempts (never Bob's)
      const ownAttempts = await db.query(`SELECT user_id, outcome FROM public.face_verification_attempts`);
      expect(ownAttempts.rows).toHaveLength(1);
      expect(ownAttempts.rows[0].user_id).toBe(s1);
      expect(ownAttempts.rows[0].outcome).toBe('passed');

      await db.exec('COMMIT;');
    } finally {
      await db.close();
    }
  }, 30000);
});
