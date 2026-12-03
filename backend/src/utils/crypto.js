import crypto from 'node:crypto';
import { AppError } from './errors.js';

export const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function isValidYouTubeVideoId(videoId) {
  return typeof videoId === 'string' && YOUTUBE_VIDEO_ID_REGEX.test(videoId.trim());
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function requireSecretValue(secret, name = 'SECURITY_SECRET', minLength = 32) {
  if (typeof secret !== 'string' || secret.trim().length < minLength) {
    throw new AppError(
      `${name} must be explicitly configured (min ${minLength} characters).`,
      503,
      'SERVER_CONFIG_ERROR'
    );
  }
  return secret.trim();
}

export function hmacSha256Hex(secret, value, options = {}) {
  const { secretName = 'HMAC_SECRET', minLength = 8 } = options;
  const validSecret = requireSecretValue(secret, secretName, minLength);
  return crypto.createHmac('sha256', validSecret).update(String(value)).digest('hex');
}

export function computeDeviceHashHex(deviceHashSecret, rawDeviceId) {
  return hmacSha256Hex(deviceHashSecret, rawDeviceId, {
    secretName: 'DEVICE_HASH_SECRET',
    minLength: 32,
  });
}

/**
 * Canonical OTP hash input shared bit-for-bit across Express backend & Supabase Edge Functions.
 */
export function computeOtpHashHex({ otpSalt, userId, phoneE164, otp }) {
  const validSalt = requireSecretValue(otpSalt, 'OTP_HASH_SALT');
  return crypto
    .createHmac('sha256', validSalt)
    .update(`c10lms:otp:v1:${userId}:${phoneE164}:${otp}`)
    .digest('hex');
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateRandomId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateStudentCode(board = 'AP') {
  const prefix = board === 'TS' ? 'TS10' : 'AP10';
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${rand}`;
}

export function maskPhoneOrEmail(phone, email) {
  if (phone && phone.length >= 6) {
    const trimmed = String(phone).trim();
    const displayNum = trimmed.startsWith('+91') && trimmed.length === 13 ? trimmed.slice(3) : trimmed;
    return `${displayNum.slice(0, 2)}******${displayNum.slice(-2)}`;
  }
  if (email && email.includes('@')) {
    const [local, domain] = email.split('@');
    const safeLocal = local.length > 2 ? `${local.slice(0, 2)}***` : `${local[0] || '*'}***`;
    return `${safeLocal}@${domain}`;
  }
  return 'STUDENT';
}
