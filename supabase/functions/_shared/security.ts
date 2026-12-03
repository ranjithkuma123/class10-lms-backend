import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

export const ALLOWED_NETWORK_EVENT_KINDS = new Set([
  'login',
  'network_change',
  'ip_change',
  'refresh',
  'heartbeat',
  'playback',
  'suspicious_attempt',
]);

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-id, x-device-key-fingerprint, x-app-version, x-network-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export function errorResponse(message: string, code: string, status = 400, details: unknown = null) {
  return jsonResponse(
    {
      success: false,
      error: { message, code, ...(details ? { details } : {}) },
    },
    status
  );
}

export function normalizePhoneToE164(rawInput: string): string {
  const stripped = String(rawInput ?? '').replace(/[\s\-().]/g, '').trim();
  if (!stripped) throw new Error('Mobile number is required.');

  let candidate = stripped;
  if (/^[6-9][0-9]{9}$/.test(stripped)) {
    candidate = `+91${stripped}`;
  } else if (/^0[6-9][0-9]{9}$/.test(stripped)) {
    candidate = `+91${stripped.slice(1)}`;
  } else if (/^91[6-9][0-9]{9}$/.test(stripped)) {
    candidate = `+${stripped}`;
  } else if (stripped.startsWith('00')) {
    candidate = `+${stripped.slice(2)}`;
  }

  if (candidate.startsWith('+91') && !/^\+91[6-9][0-9]{9}$/.test(candidate)) {
    throw new Error('Indian mobile numbers (+91) must have 10 digits starting with 6, 7, 8, or 9.');
  }
  if (!/^\+[1-9][0-9]{7,14}$/.test(candidate)) {
    throw new Error('Enter a valid 10-digit Indian mobile number or international E.164 number.');
  }
  return candidate;
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hmacSha256Hex(secret: string, input: string): Promise<string> {
  if (typeof secret !== 'string' || secret.trim().length < 32) {
    throw new Error('SERVER_CONFIG_ERROR: Cryptographic HMAC secret must be configured (min 32 chars).');
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret.trim()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input));
  return Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function requireConfiguredSecret(envName: 'DEVICE_HASH_SECRET' | 'OTP_HASH_SALT'): string {
  const secret = (Deno.env.get(envName) || '').trim();
  if (secret.length < 32) {
    throw new Error(`SERVER_CONFIG_ERROR: ${envName} must be explicitly configured (min 32 chars).`);
  }
  return secret;
}

export async function hashDeviceIdentifierHex(rawDeviceId: string): Promise<string> {
  const secret = requireConfiguredSecret('DEVICE_HASH_SECRET');
  return hmacSha256Hex(secret, rawDeviceId.trim());
}

/**
 * Canonical OTP hash input shared bit-for-bit across Express backend & Supabase Edge Functions.
 */
export async function computeOtpHashHex(params: {
  userId: string;
  phoneE164: string;
  otp: string;
}): Promise<string> {
  const otpSalt = requireConfiguredSecret('OTP_HASH_SALT');
  return hmacSha256Hex(otpSalt, `c10lms:otp:v1:${params.userId}:${params.phoneE164}:${params.otp}`);
}

export function isServerConfigError(err: unknown): boolean {
  return String((err as Error)?.message || '').includes('SERVER_CONFIG_ERROR');
}

export function buildDeviceBindPayload(params: {
  challengeNonce: string;
  userId: string;
  deviceId: string;
  publicKeyFingerprint: string;
}): string {
  return `c10lms:bind:v1:${params.challengeNonce}:${params.userId}:${params.deviceId}:${params.publicKeyFingerprint}`;
}

function derEcdsaToP1363(derBytes: Uint8Array): Uint8Array {
  if (derBytes.length < 8 || derBytes[0] !== 0x30) {
    throw new Error('Invalid ASN.1 DER ECDSA signature');
  }
  let offset = 2;
  if ((derBytes[1] & 0x80) !== 0) {
    const lenBytes = derBytes[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (derBytes[offset] !== 0x02) throw new Error('Expected DER INTEGER for r');
  const rLen = derBytes[offset + 1];
  const rStart = offset + 2;
  const rBytes = derBytes.subarray(rStart, rStart + rLen);
  offset = rStart + rLen;

  if (derBytes[offset] !== 0x02) throw new Error('Expected DER INTEGER for s');
  const sLen = derBytes[offset + 1];
  const sStart = offset + 2;
  const sBytes = derBytes.subarray(sStart, sStart + sLen);

  const out = new Uint8Array(64);
  const copyNormalized = (src: Uint8Array, targetOffset: number) => {
    const trimmed = src.length > 32 ? src.subarray(src.length - 32) : src;
    out.set(trimmed, targetOffset + (32 - trimmed.length));
  };
  copyNormalized(rBytes, 0);
  copyNormalized(sBytes, 32);
  return out;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function computeSpkiFingerprintHex(publicKeySpkiBase64: string): Promise<string> {
  const spkiBytes = decodeBase64(publicKeySpkiBase64);
  if (!spkiBytes.length) throw new Error('Empty SPKI key bytes');
  await crypto.subtle.importKey(
    'spki',
    spkiBytes,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const digest = await crypto.subtle.digest('SHA-256', spkiBytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyDeviceEcdsaP256Signature(params: {
  publicKeySpkiBase64: string;
  payload: string;
  signatureBase64: string;
  signatureFormat?: string;
}): Promise<{ valid: boolean; publicKeyFingerprint: string }> {
  const spkiBytes = decodeBase64(params.publicKeySpkiBase64);
  const digest = await crypto.subtle.digest('SHA-256', spkiBytes);
  const publicKeyFingerprint = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  try {
    const cryptoKey = await crypto.subtle.importKey(
      'spki',
      spkiBytes,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const rawSig = decodeBase64(params.signatureBase64);
    const p1363Sig =
      params.signatureFormat === 'ieee-p1363' || (rawSig.length === 64 && rawSig[0] !== 0x30)
        ? rawSig
        : derEcdsaToP1363(rawSig);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      p1363Sig,
      new TextEncoder().encode(params.payload)
    );
    return { valid, publicKeyFingerprint };
  } catch {
    return { valid: false, publicKeyFingerprint };
  }
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

export function createServiceRoleClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!url || !key) {
    throw new Error('Supabase Edge Function runtime missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireAuthenticatedStudent(req: Request) {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { error: errorResponse('Missing Bearer token', 'UNAUTHORIZED', 401) };
  }
  const jwt = authHeader.slice(7).trim();
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const supabaseAuth = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabaseAuth.auth.getUser(jwt);
  if (error || !data?.user) {
    return { error: errorResponse('Invalid or expired Supabase session', 'UNAUTHORIZED', 401) };
  }
  return { user: data.user, jwt };
}

export function extractClientNetworkContext(req: Request, bodyNetworkType?: string) {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const realIp = req.headers.get('x-real-ip') || req.headers.get('cf-connecting-ip') || '';
  const ipAddress = (forwarded.split(',')[0] || realIp || '').trim() || null;
  const countryCode = (req.headers.get('cf-ipcountry') || req.headers.get('x-vercel-ip-country') || '').trim().toUpperCase() || null;
  const rawType = String(bodyNetworkType || req.headers.get('x-network-type') || 'unknown').toLowerCase();
  const networkType = ['wifi', 'cellular', 'ethernet', 'unknown'].includes(rawType) ? rawType : 'unknown';
  const userAgent = req.headers.get('user-agent') || null;
  return { ipAddress, countryCode, networkType, userAgent };
}

export interface OtpDispatchResult {
  delivered: boolean;
  providerMode: 'local_test_sandbox' | 'supabase_phone' | 'msg91' | 'twilio';
  devSandboxOtp?: string;
}

export async function dispatchOtpViaConfiguredAdapter(params: {
  phoneE164: string;
  otp: string;
}): Promise<OtpDispatchResult> {
  const rawEnv = (Deno.env.get('LMS_ENVIRONMENT') || 'production').trim().toLowerCase();
  const lmsEnv = ['development', 'test', 'staging', 'production'].includes(rawEnv) ? rawEnv : 'production';
  const defaultProvider = lmsEnv === 'production' ? '' : 'local_test_sandbox';
  const mode = (Deno.env.get('OTP_PROVIDER') || defaultProvider).trim() as OtpDispatchResult['providerMode'];

  if (mode === 'local_test_sandbox') {
    if (lmsEnv === 'production' || !['development', 'test', 'staging'].includes(lmsEnv)) {
      throw new Error('PROVIDER_NOT_CONFIGURED: OTP_PROVIDER=local_test_sandbox is forbidden in production.');
    }
    return {
      delivered: true,
      providerMode: 'local_test_sandbox',
      devSandboxOtp: params.otp,
    };
  }

  if (mode === 'msg91') {
    const authKey = Deno.env.get('MSG91_AUTH_KEY') || '';
    const templateId = Deno.env.get('MSG91_TEMPLATE_ID') || '';
    if (!authKey || !templateId) {
      throw new Error('PROVIDER_NOT_CONFIGURED: MSG91 credentials are not configured.');
    }
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: { authkey: authKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        template_id: templateId,
        mobile: params.phoneE164.replace(/^\+/, ''),
        otp: params.otp,
      }),
    });
    if (!res.ok) throw new Error(`MSG91 delivery failed (${res.status})`);
    return { delivered: true, providerMode: 'msg91' };
  }

  if (mode === 'twilio') {
    const sid = Deno.env.get('TWILIO_ACCOUNT_SID') || '';
    const token = Deno.env.get('TWILIO_AUTH_TOKEN') || '';
    const from = Deno.env.get('TWILIO_FROM_NUMBER') || '';
    if (!sid || !token || !from) {
      throw new Error('PROVIDER_NOT_CONFIGURED: Twilio credentials are not configured.');
    }
    const auth = btoa(`${sid}:${token}`);
    const form = new URLSearchParams({
      To: params.phoneE164,
      From: from,
      Body: `Your Ramu Tech Academy Class 10 LMS verification code is ${params.otp}. Valid for 5 minutes.`,
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!res.ok) throw new Error(`Twilio delivery failed (${res.status})`);
    return { delivered: true, providerMode: 'twilio' };
  }

  throw new Error(`PROVIDER_NOT_CONFIGURED: Unsupported or unconfigured OTP provider '${mode}'.`);
}
