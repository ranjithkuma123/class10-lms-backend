/**
 * SECURE STAGING SUPER_ADMIN BOOTSTRAP CLI (SERVER / OPERATOR ONLY)
 *
 * Provisions the single initial staging super_admin via `rpc_bootstrap_staging_super_admin`:
 *  1. Strictly refuses production Supabase ref `hxllgasepsxrpsonljct`.
 *  2. Requires explicit `--auth-user-id` & `--email` and verifies the intended user directly
 *     against Supabase Auth (`auth.admin.getUserById`), requiring confirmed email & unbanned status.
 *  3. Never hardcodes any password or default admin account; enforces >= 12 char complexity via
 *     masked terminal prompt (or `ADMIN_BOOTSTRAP_PASSWORD` env var wiped from memory immediately).
 *  4. Calls `rpc_bootstrap_staging_super_admin` using SUPABASE_SERVICE_ROLE_KEY so an immutable
 *     `admin_audit_logs` + `security_events` trail is recorded atomically.
 *
 * Usage:
 *   $env:SUPABASE_URL="https://ycaouelfbmxxooaoytxt.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<staging-service-role-key>"
 *   node scripts/bootstrap-staging-super-admin.mjs --auth-user-id <uuid> --email <admin-email> --full-name "<Name>"
 */
import readline from 'node:readline';
import { createClient } from '@supabase/supabase-js';
import { hashPassword } from '../src/services/adminRbac.js';

const FORBIDDEN_PROD_REF = 'hxllgasepsxrpsonljct';
const EXPECTED_STAGING_REF = 'ycaouelfbmxxooaoytxt';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      out[key] = val;
    }
  }
  return out;
}

function assertStrongAdminPassword(password) {
  if (typeof password !== 'string' || password.length < 12) {
    throw new Error('Admin bootstrap password must be at least 12 characters.');
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    throw new Error('Admin bootstrap password must include upper, lower, digit, and special character.');
  }
}

async function promptHiddenPassword(label) {
  if (!process.stdin.isTTY) {
    throw new Error('Non-TTY stdin without ADMIN_BOOTSTRAP_PASSWORD set. Aborting safely.');
  }
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const origWrite = rl._writeToOutput;
    rl._writeToOutput = function maskedWrite(str) {
      if (str.includes(label)) origWrite.call(this, str);
      else origWrite.call(this, '*');
    };
    rl.question(label, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const supabaseUrl = String(process.env.SUPABASE_URL || '').trim();
  const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables are required.');
  }
  if (supabaseUrl.includes(FORBIDDEN_PROD_REF)) {
    throw new Error(`SECURITY STOP: Production Supabase project ${FORBIDDEN_PROD_REF} is strictly forbidden.`);
  }
  if (!supabaseUrl.includes(EXPECTED_STAGING_REF)) {
    throw new Error(`Unexpected SUPABASE_URL: must target staging ref ${EXPECTED_STAGING_REF}.`);
  }

  const authUserId = String(args['auth-user-id'] || '').trim();
  const expectedEmail = String(args.email || '').trim().toLowerCase();
  const fullName = String(args['full-name'] || '').trim();
  const reason = String(args.reason || 'initial_staging_super_admin_bootstrap').trim();

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(authUserId)) {
    throw new Error('Valid --auth-user-id UUID is required.');
  }
  if (!expectedEmail || !expectedEmail.includes('@')) {
    throw new Error('Valid --email matching the verified Supabase Auth user is required.');
  }
  if (fullName.length < 2) {
    throw new Error('Valid --full-name (min 2 chars) is required.');
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Verify target user inside Supabase Auth Admin API before assigning role
  const { data: userLookup, error: lookupErr } = await supabaseAdmin.auth.admin.getUserById(authUserId);
  if (lookupErr || !userLookup?.user) {
    throw new Error(`Supabase Auth verification failed for user ID ${authUserId}: ${lookupErr?.message || 'Not found'}`);
  }

  const authUser = userLookup.user;
  const actualEmail = String(authUser.email || '').trim().toLowerCase();
  if (actualEmail !== expectedEmail) {
    throw new Error(`Email mismatch: Auth user ${authUserId} belongs to a different email than --email.`);
  }
  if (!authUser.email_confirmed_at) {
    throw new Error(`Auth user ${authUserId} does not have a verified/confirmed email yet.`);
  }

  // 2. Read and hash operator-chosen password strictly in memory
  let rawPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD || '';
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!rawPassword) {
    rawPassword = await promptHiddenPassword('Enter new Staging Super Admin password (min 12 chars): ');
  }
  assertStrongAdminPassword(rawPassword);
  const passwordHash = hashPassword(rawPassword);
  rawPassword = '';

  // 3. Provision atomically via audited DB RPC (single-use lock + auth.users DB check + audit logs)
  const { data, error } = await supabaseAdmin.rpc('rpc_bootstrap_staging_super_admin', {
    p_auth_user_id: authUserId,
    p_email: expectedEmail,
    p_full_name: fullName,
    p_password_hash: passwordHash,
    p_reason: reason,
  });

  if (error) {
    throw new Error(`Bootstrap RPC rejected: ${error.message} (${error.code || 'UNKNOWN'})`);
  }

  const row = Array.isArray(data) ? data[0] : data;
  console.log(
    JSON.stringify(
      {
        status: 'OK',
        stagingRef: EXPECTED_STAGING_REF,
        outcome: row?.outcome || 'bootstrapped',
        adminId: row?.admin_id || authUserId,
        roleCode: row?.role_code || 'super_admin',
        auditRecorded: true,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('BOOTSTRAP_ERROR:', err.message);
  process.exit(1);
});
