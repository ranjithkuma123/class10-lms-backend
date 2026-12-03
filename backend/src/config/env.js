import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LMS_ENVIRONMENT: z.enum(['development', 'test', 'staging', 'production']).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  ALLOWED_ORIGINS: z
    .string()
    .default(
      'https://localhost,https://app.class10lms.in,http://localhost:5173,http://127.0.0.1:5173,http://10.0.2.2:5173,http://localhost:5174,http://127.0.0.1:5174'
    ),
  CORS_ALLOWED_ORIGINS: z.string().optional().default(''),

  SUPABASE_URL: z.string().url('SUPABASE_URL must be a valid HTTPS URL'),
  SUPABASE_ANON_KEY: z.string().min(20, 'SUPABASE_ANON_KEY is required'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, 'SUPABASE_SERVICE_ROLE_KEY is required'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  DEVICE_HASH_SECRET: z.string().min(32, 'DEVICE_HASH_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),

  SUBSCRIPTION_PLAN_CODE: z.string().default('CLASS10_ANNUAL_499'),
  MAX_DEVICES_PER_STUDENT: z.coerce.number().int().min(1).max(5).default(1),
  CONCURRENT_SESSION_WINDOW_MINUTES: z.coerce.number().int().min(1).max(120).default(10),

  RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  STAGING_PAYMENT_PROVIDER: z.enum(['razorpay', 'mock']).default('razorpay'),
  STAGING_MOCK_ALLOWED_EMAILS: z.string().optional().default(''),

  GOOGLE_PLAY_PACKAGE_NAME: z.string().default('in.class10lms.ssc'),
  GOOGLE_CLOUD_PROJECT_NUMBER: z.string().optional().default(''),
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional().default(''),
  INTEGRITY_DISTRIBUTION_MODE: z.enum(['sideload', 'play_store']).default('sideload'),
  INTEGRITY_ENFORCEMENT_MODE: z.enum(['monitor', 'enforce']).default('monitor'),

  // Optional Bunny Stream / CDN Token Signing for private_stream lessons (zero YouTube branding/redirects)
  PRIVATE_STREAM_TOKEN_KEY: z.string().optional().default(''),
  PRIVATE_STREAM_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(14400).default(1800),

  // Own-Player Video Storage Provider (server-local/self-hosted only; third-party cloud object storage prohibited):
  // - 'none': disabled
  // - 'pikpak_local': local personal testing adapter ONLY
  VIDEO_STORAGE_PROVIDER: z.enum(['none', 'pikpak_local']).default('none'),
  PIKPAK_CLI_PATH: z.string().optional().default(''),
  PUBLIC_API_BASE_URL: z.string().optional().default(''),
  STREAM_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(7200).default(900),

  // Authorized Offline Video Source & Local Android Vault Policy:
  // Server source MUST remain private local disk (no R2 / S3 / Supabase Storage / Firebase Storage);
  // Student downloads live exclusively in Android `context.noBackupFilesDir/offline_lessons/`.
  OFFLINE_VIDEO_STORAGE_PROVIDER: z
    .enum(['persistent_disk', 'pikpak_local'])
    .default('persistent_disk'),
  OFFLINE_VIDEO_STORAGE_DIR: z.string().optional().default(''),
  OFFLINE_VIDEO_TEMP_DIR: z.string().optional().default(''),
  RESOURCES_UPLOAD_DIR: z.string().optional().default(''),
  OFFLINE_DOWNLOAD_TOKEN_TTL_SECONDS: z.coerce.number().int().min(120).max(14400).default(1800),
  OFFLINE_LEASE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  OFFLINE_MAX_UPLOAD_MB: z.coerce.number().int().min(10).max(4096).default(1024),
  OFFLINE_RETENTION_POLICY: z
    .enum(['wipe_on_logout', 'keep_encrypted_bound_to_student'])
    .default('wipe_on_logout'),
  FFMPEG_PATH: z.string().optional().default(''),
  FFPROBE_PATH: z.string().optional().default(''),

  // Frenzine Downly Admin-Only Video URL Import Worker Config:
  VIDEO_STORAGE_ROOT: z.string().optional().default(''),
  FRENZINE_WORKER_URL: z.string().optional().default(''),
  FRENZINE_BASE_URL: z.string().optional().default(''),
  FRENZINE_WORKER_HOSTPORT: z.string().optional().default(''),
  BACKEND_INTERNAL_URL: z.string().optional().default(''),
  FRENZINE_WORKER_SECRET: z.string().optional().default(''),
  FRENZINE_INTERNAL_SECRET: z.string().optional().default(''),
  FRENZINE_ALLOWED_DOMAINS: z.string().optional().default('facebook.com,fb.watch,fb.com'),
  FRENZINE_MAX_IMPORT_MB: z.coerce.number().int().min(10).max(2048).default(512),
  FRENZINE_MAX_DURATION_SECONDS: z.coerce.number().int().min(30).max(14400).default(7200),
  FRENZINE_JOB_TIMEOUT_SECONDS: z.coerce.number().int().min(30).max(1800).default(600),
  FRENZINE_MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).max(5).default(2),
  OFFLINE_DISK_MIN_FREE_BYTES: z.coerce.number().int().min(0).default(50 * 1024 * 1024),

  // Student Identity & Mobile OTP Verification Controls
  OTP_PROVIDER: z
    .enum(['local_test_sandbox', 'supabase_phone', 'msg91', 'twilio'])
    .optional(),
  OTP_HASH_SALT: z.string().optional().default(''),
  ALLOW_SANDBOX_OTP_IN_PROD: z.preprocess(
    (v) => String(v || '').toLowerCase() === 'true',
    z.boolean().default(false)
  ),
  ENFORCE_MOBILE_OTP_GATE: z.preprocess(
    (v) => (v === undefined ? undefined : String(v).toLowerCase() === 'true'),
    z.boolean().optional()
  ),
  ENFORCE_STRICT_DEVICE_HEADER: z.preprocess(
    (v) => (v === undefined ? undefined : String(v).toLowerCase() === 'true'),
    z.boolean().optional()
  ),
  MSG91_AUTH_KEY: z.string().optional().default(''),
  MSG91_TEMPLATE_ID: z.string().optional().default(''),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_FROM_NUMBER: z.string().optional().default(''),

  // Integrated Login Challenge, SIM Verification & Face Auth Enforcement
  ENFORCE_LOGIN_IDENTITY_CHALLENGE: z.preprocess(
    (v) => (v === undefined ? undefined : String(v).toLowerCase() === 'true'),
    z.boolean().optional()
  ),
  SIM_VERIFICATION_PROVIDER: z
    .enum(['none', 'camara_gateway', 'vonage_sna', 'local_test_mock'])
    .default('none'),
  SIM_CALLBACK_HMAC_SECRET: z.string().optional().default(''),
  CAMARA_API_BASE_URL: z.string().optional().default(''),
  CAMARA_TOKEN_URL: z.string().optional().default(''),
  CAMARA_VERIFY_URL: z.string().optional().default(''),
  CAMARA_CLIENT_ID: z.string().optional().default(''),
  CAMARA_CLIENT_SECRET: z.string().optional().default(''),
  CAMARA_WEBHOOK_SECRET: z.string().optional().default(''),
  VONAGE_APPLICATION_ID: z.string().optional().default(''),
  VONAGE_API_KEY: z.string().optional().default(''),
  VONAGE_API_SECRET: z.string().optional().default(''),
  VONAGE_WEBHOOK_SECRET: z.string().optional().default(''),
  LOGIN_CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(120).max(1800).default(600),
  SIM_CHALLENGE_TTL_SECONDS: z.coerce.number().int().min(30).max(600).default(120),
  FACE_LOGIN_ENFORCEMENT: z
    .enum(['required_if_enrolled', 'always_required', 'optional'])
    .default('required_if_enrolled'),

  // Zero-Cost Ephemeral Demo Feature Gating (all false by default for normal/paid deployments)
  DISABLE_VIDEO_INGESTION: z.preprocess(
    (v) => String(v || '').toLowerCase() === 'true',
    z.boolean().default(false)
  ),
  DISABLE_OFFLINE_VIDEO_DOWNLOADS: z.preprocess(
    (v) => String(v || '').toLowerCase() === 'true',
    z.boolean().default(false)
  ),
  DISABLE_LOCAL_FILE_UPLOADS: z.preprocess(
    (v) => String(v || '').toLowerCase() === 'true',
    z.boolean().default(false)
  ),
});

function normalizeInternalHttpUrl(raw) {
  const val = String(raw || '').trim().replace(/\/+$/, '');
  if (!val) return '';
  return /^https?:\/\//i.test(val) ? val : `http://${val}`;
}

export function loadEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid backend environment configuration: ${details}`);
  }

  const data = parsed.data;
  const resolvedLmsEnvironment =
    data.LMS_ENVIRONMENT ||
    (data.NODE_ENV === 'production' ? 'production' : data.NODE_ENV);
  const explicitOtpProvider =
    rawEnv.OTP_PROVIDER !== undefined && String(rawEnv.OTP_PROVIDER).trim() !== ''
      ? data.OTP_PROVIDER
      : undefined;
  const resolvedOtpProvider =
    explicitOtpProvider ||
    (resolvedLmsEnvironment === 'production' ? 'msg91' : 'local_test_sandbox');
  const trimmedOtpSalt = String(data.OTP_HASH_SALT || '').trim();

  if (trimmedOtpSalt && trimmedOtpSalt.length < 32) {
    throw new Error(
      'Invalid backend environment configuration: OTP_HASH_SALT must be at least 32 characters'
    );
  }
  if (resolvedLmsEnvironment === 'staging' && trimmedOtpSalt.length < 32) {
    throw new Error(
      'Invalid backend environment configuration: OTP_HASH_SALT (min 32 chars) is required in staging'
    );
  }

  const resolvedPaymentProvider = data.STAGING_PAYMENT_PROVIDER || 'razorpay';
  if (resolvedPaymentProvider === 'mock') {
    if (resolvedLmsEnvironment === 'production') {
      throw new Error(
        'Invalid backend environment configuration: STAGING_PAYMENT_PROVIDER=mock is strictly forbidden in production'
      );
    }
    const allowInTest =
      resolvedLmsEnvironment === 'test' &&
      data.NODE_ENV === 'test' &&
      String(rawEnv.ALLOW_STAGING_PAYMENT_MOCK_IN_TEST || '').toLowerCase() === 'true';
    if (resolvedLmsEnvironment !== 'staging' && !allowInTest) {
      throw new Error(
        'Invalid backend environment configuration: STAGING_PAYMENT_PROVIDER=mock is permitted only when LMS_ENVIRONMENT=staging'
      );
    }
  } else {
    const missingRzp = [];
    if (String(data.RAZORPAY_KEY_ID || '').trim().length < 8) {
      missingRzp.push('RAZORPAY_KEY_ID is required');
    }
    if (String(data.RAZORPAY_KEY_SECRET || '').trim().length < 8) {
      missingRzp.push('RAZORPAY_KEY_SECRET is required');
    }
    if (String(data.RAZORPAY_WEBHOOK_SECRET || '').trim().length < 8) {
      missingRzp.push('RAZORPAY_WEBHOOK_SECRET is required');
    }
    if (missingRzp.length > 0) {
      throw new Error(`Invalid backend environment configuration: ${missingRzp.join('; ')}`);
    }
  }

  if (resolvedLmsEnvironment === 'production') {
    if (explicitOtpProvider === 'local_test_sandbox') {
      throw new Error(
        'Invalid backend environment configuration: OTP_PROVIDER=local_test_sandbox is forbidden in production'
      );
    }
    if (data.ALLOW_SANDBOX_OTP_IN_PROD) {
      throw new Error(
        'Invalid backend environment configuration: ALLOW_SANDBOX_OTP_IN_PROD is forbidden in production; use LMS_ENVIRONMENT=staging for sandbox testing'
      );
    }
    if (data.SIM_VERIFICATION_PROVIDER === 'local_test_mock') {
      throw new Error(
        'Invalid backend environment configuration: SIM_VERIFICATION_PROVIDER=local_test_mock is forbidden in production'
      );
    }
  }

  const root = String(data.VIDEO_STORAGE_ROOT || '').trim().replace(/[\\/]+$/, '');
  const hasExplicitAllowedOrigins =
    rawEnv.ALLOWED_ORIGINS !== undefined && String(rawEnv.ALLOWED_ORIGINS).trim() !== '';
  const hasCorsAlias =
    rawEnv.CORS_ALLOWED_ORIGINS !== undefined && String(rawEnv.CORS_ALLOWED_ORIGINS).trim() !== '';
  const resolvedAllowedOrigins =
    !hasExplicitAllowedOrigins && hasCorsAlias ? data.CORS_ALLOWED_ORIGINS : data.ALLOWED_ORIGINS;

  return {
    ...data,
    LMS_ENVIRONMENT: resolvedLmsEnvironment,
    OTP_PROVIDER: resolvedOtpProvider,
    OTP_HASH_SALT: trimmedOtpSalt,
    STAGING_PAYMENT_PROVIDER: resolvedPaymentProvider,
    stagingMockAllowedEmails: String(data.STAGING_MOCK_ALLOWED_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    ALLOW_SANDBOX_OTP_IN_PROD: false,
    ENFORCE_MOBILE_OTP_GATE:
      data.ENFORCE_MOBILE_OTP_GATE !== undefined
        ? data.ENFORCE_MOBILE_OTP_GATE
        : data.NODE_ENV === 'production',
    ENFORCE_STRICT_DEVICE_HEADER:
      data.ENFORCE_STRICT_DEVICE_HEADER !== undefined
        ? data.ENFORCE_STRICT_DEVICE_HEADER
        : data.NODE_ENV === 'production',
    ENFORCE_LOGIN_IDENTITY_CHALLENGE:
      data.ENFORCE_LOGIN_IDENTITY_CHALLENGE !== undefined
        ? data.ENFORCE_LOGIN_IDENTITY_CHALLENGE
        : resolvedLmsEnvironment === 'production' || resolvedLmsEnvironment === 'staging',
    OFFLINE_VIDEO_STORAGE_DIR:
      data.OFFLINE_VIDEO_STORAGE_DIR || (root ? `${root}/offline_videos` : ''),
    OFFLINE_VIDEO_TEMP_DIR:
      data.OFFLINE_VIDEO_TEMP_DIR || (root ? `${root}/tmp_jobs` : ''),
    RESOURCES_UPLOAD_DIR:
      data.RESOURCES_UPLOAD_DIR || (root ? `${root}/resources` : ''),
    FRENZINE_WORKER_URL: normalizeInternalHttpUrl(
      data.FRENZINE_WORKER_URL || data.FRENZINE_BASE_URL || data.FRENZINE_WORKER_HOSTPORT || ''
    ),
    BACKEND_INTERNAL_URL: normalizeInternalHttpUrl(data.BACKEND_INTERNAL_URL || ''),
    FRENZINE_WORKER_SECRET: data.FRENZINE_WORKER_SECRET || data.FRENZINE_INTERNAL_SECRET || '',
    ALLOWED_ORIGINS: resolvedAllowedOrigins,
    allowedOrigins: resolvedAllowedOrigins
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
