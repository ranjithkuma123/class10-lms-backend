/**
 * Strict E.164 Mobile Number Normalization & Masking (India + International).
 * Never relies on Android READ_PHONE_STATE / SIM reads.
 */

export const E164_REGEX = /^\+[1-9][0-9]{7,14}$/;
const INDIAN_10_DIGIT_REGEX = /^[6-9][0-9]{9}$/;

export function normalizePhoneToE164(rawInput) {
  if (rawInput === null || rawInput === undefined) {
    throw new Error('Mobile number is required.');
  }
  const stripped = String(rawInput).replace(/[\s\-().]/g, '').trim();
  if (!stripped) {
    throw new Error('Mobile number is required.');
  }

  let candidate = stripped;
  if (INDIAN_10_DIGIT_REGEX.test(stripped)) {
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

  if (!E164_REGEX.test(candidate)) {
    throw new Error('Enter a valid 10-digit Indian mobile number or international E.164 number.');
  }

  return candidate;
}

export function isValidE164Phone(value) {
  try {
    normalizePhoneToE164(value);
    return true;
  } catch {
    return false;
  }
}

export function maskPhoneE164(phoneE164) {
  const s = String(phoneE164 || '').trim();
  if (s.length < 6) return '***';
  return `${s.slice(0, 3)} ******${s.slice(-4)}`;
}
