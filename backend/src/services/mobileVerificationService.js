import crypto from 'node:crypto';
import { computeOtpHashHex, timingSafeEqualHex } from '../utils/crypto.js';
import { AppError, ConflictError, ForbiddenError, ValidationError } from '../utils/errors.js';
import { maskPhoneE164, normalizePhoneToE164 } from '../utils/phoneE164.js';

export const ALLOWED_OTP_PURPOSES = new Set([
  'signup',
  'profile_phone_change',
  'device_replacement',
  'login_step_up',
]);

export class MobileVerificationService {
  constructor({ store, config = {}, otpDispatcher = null }) {
    this.store = store;
    this.config = config;
    this.otpDispatcher = otpDispatcher;
  }

  _getOtpSecret() {
    const secret = String(this.config.OTP_HASH_SALT || '').trim();
    if (secret.length < 32) {
      throw new AppError(
        'OTP_HASH_SALT must be explicitly configured (min 32 characters).',
        503,
        'SERVER_CONFIG_ERROR'
      );
    }
    return secret;
  }

  _getLmsEnvironment() {
    if (this.config.LMS_ENVIRONMENT) {
      return String(this.config.LMS_ENVIRONMENT).trim().toLowerCase();
    }
    return this.config.NODE_ENV === 'production' ? 'production' : this.config.NODE_ENV || 'development';
  }

  _getProviderMode() {
    const defaultProvider =
      this._getLmsEnvironment() === 'production' ? 'msg91' : 'local_test_sandbox';
    return String(this.config.OTP_PROVIDER || defaultProvider).trim();
  }

  async _dispatchOtp({ phoneE164, otp }) {
    if (typeof this.otpDispatcher === 'function') {
      return this.otpDispatcher({ phoneE164, otp, mode: this._getProviderMode() });
    }

    const mode = this._getProviderMode();
    const lmsEnv = this._getLmsEnvironment();
    if (mode === 'local_test_sandbox') {
      if (lmsEnv === 'production' || !['development', 'test', 'staging'].includes(lmsEnv)) {
        throw new AppError(
          'Sandbox OTP delivery is strictly forbidden in production.',
          503,
          'OTP_PROVIDER_NOT_CONFIGURED'
        );
      }
      return {
        delivered: true,
        providerMode: 'local_test_sandbox',
        devSandboxOtp: otp,
      };
    }

    if (mode === 'msg91') {
      const authKey = this.config.MSG91_AUTH_KEY || '';
      const templateId = this.config.MSG91_TEMPLATE_ID || '';
      if (!authKey || !templateId) {
        throw new AppError(
          'MSG91 SMS provider credentials are not configured. Set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID or use local_test_sandbox for testing.',
          503,
          'OTP_PROVIDER_NOT_CONFIGURED'
        );
      }
      const res = await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: { authkey: authKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_id: templateId,
          mobile: phoneE164.replace(/^\+/, ''),
          otp,
        }),
      });
      if (!res.ok) {
        throw new AppError(`MSG91 OTP delivery failed (${res.status})`, 502, 'OTP_DELIVERY_FAILED');
      }
      return { delivered: true, providerMode: 'msg91' };
    }

    if (mode === 'twilio') {
      const sid = this.config.TWILIO_ACCOUNT_SID || '';
      const token = this.config.TWILIO_AUTH_TOKEN || '';
      const from = this.config.TWILIO_FROM_NUMBER || '';
      if (!sid || !token || !from) {
        throw new AppError(
          'Twilio SMS credentials are not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.',
          503,
          'OTP_PROVIDER_NOT_CONFIGURED'
        );
      }
      const basic = Buffer.from(`${sid}:${token}`).toString('base64');
      const form = new URLSearchParams({
        To: phoneE164,
        From: from,
        Body: `Your Ramu Tech Academy Class 10 LMS code is ${otp}. Valid for 5 minutes.`,
      });
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
      });
      if (!res.ok) {
        throw new AppError(`Twilio OTP delivery failed (${res.status})`, 502, 'OTP_DELIVERY_FAILED');
      }
      return { delivered: true, providerMode: 'twilio' };
    }

    throw new AppError(
      `OTP provider '${mode}' is not configured or requires paid onboarding.`,
      503,
      'OTP_PROVIDER_NOT_CONFIGURED'
    );
  }

  async sendOtp({ userId, rawPhone, purpose = 'signup', ipAddress = null }) {
    if (!ALLOWED_OTP_PURPOSES.has(purpose)) {
      throw new ValidationError('Invalid OTP verification purpose');
    }
    const otpSalt = this._getOtpSecret();

    let phoneE164;
    try {
      phoneE164 = normalizePhoneToE164(rawPhone);
    } catch (err) {
      throw new ValidationError(err.message);
    }

    const existingOwner = await this.store.getProfileByVerifiedPhoneE164(phoneE164, {
      excludeUserId: userId,
    });
    if (existingOwner) {
      throw new ConflictError(
        'This mobile number is already verified on another Class 10 LMS student account.',
        'PHONE_ALREADY_IN_USE'
      );
    }

    const windowStartIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const recent = await this.store.listRecentOtpsForUser(userId, windowStartIso);
    const latestSamePurpose = recent.find((r) => r.purpose === purpose) || null;
    if (latestSamePurpose && Date.now() - new Date(latestSamePurpose.created_at).getTime() < 30_000) {
      throw new AppError(
        'Please wait 30 seconds before requesting another OTP.',
        429,
        'OTP_COOLDOWN_ACTIVE'
      );
    }
    if (recent.length >= 5) {
      throw new AppError(
        'Too many OTP requests in 15 minutes. Please wait before trying again.',
        429,
        'OTP_RATE_LIMITED'
      );
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = computeOtpHashHex({ otpSalt, userId, phoneE164, otp });

    const dispatch = await this._dispatchOtp({ phoneE164, otp });
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    const row = await this.store.createMobileOtp({
      user_id: userId,
      phone_e164: phoneE164,
      purpose,
      otp_hash: otpHash,
      provider_mode: dispatch.providerMode,
      attempt_count: 0,
      max_attempts: 5,
      expires_at: expiresAt,
      request_ip: ipAddress,
    });

    await this.store.logSecurityEvent({
      user_id: userId,
      event_type: 'MOBILE_OTP_SENT',
      severity: 'info',
      ip_address: ipAddress,
      details_json: {
        purpose,
        maskedPhone: maskPhoneE164(phoneE164),
        providerMode: dispatch.providerMode,
        simPresenceVerified: false,
      },
    });

    return {
      challengeId: row.id,
      phoneE164,
      maskedPhone: maskPhoneE164(phoneE164),
      expiresAt,
      cooldownSeconds: 30,
      providerMode: dispatch.providerMode,
      simPresenceVerified: false,
      verificationBasis: 'otp_number_possession',
      ...(dispatch.devSandboxOtp ? { devSandboxOtp: dispatch.devSandboxOtp } : {}),
    };
  }

  async verifyOtp({ userId, rawPhone, otp, purpose = 'signup', ipAddress = null }) {
    if (!ALLOWED_OTP_PURPOSES.has(purpose)) {
      throw new ValidationError('Invalid OTP verification purpose');
    }
    const otpSalt = this._getOtpSecret();
    const cleanOtp = String(otp || '').trim();
    if (!/^[0-9]{6}$/.test(cleanOtp)) {
      throw new ValidationError('Enter a valid 6-digit OTP code.');
    }

    let phoneE164;
    try {
      phoneE164 = normalizePhoneToE164(rawPhone);
    } catch (err) {
      throw new ValidationError(err.message);
    }

    const active = await this.store.getLatestActiveOtp({ userId, phoneE164, purpose });
    if (!active) {
      throw new ValidationError('No active OTP challenge found. Request a new code.');
    }
    if (new Date(active.expires_at).getTime() <= Date.now()) {
      throw new ValidationError('This OTP has expired. Please request a fresh code.');
    }
    if (Number(active.attempt_count || 0) >= Number(active.max_attempts || 5)) {
      throw new AppError(
        'Maximum verification attempts exceeded. Please request a new OTP.',
        429,
        'OTP_ATTEMPTS_EXCEEDED'
      );
    }

    const candidateHash = computeOtpHashHex({ otpSalt, userId, phoneE164, otp: cleanOtp });
    if (!timingSafeEqualHex(candidateHash, active.otp_hash)) {
      const nextAttempts = Number(active.attempt_count || 0) + 1;
      await this.store.updateMobileOtp(active.id, { attempt_count: nextAttempts });
      await this.store.logSecurityEvent({
        user_id: userId,
        event_type: 'MOBILE_OTP_FAILED',
        severity: 'warning',
        ip_address: ipAddress,
        details_json: {
          purpose,
          maskedPhone: maskPhoneE164(phoneE164),
          attemptCount: nextAttempts,
        },
      });
      throw new ValidationError(
        `Incorrect OTP code. ${Math.max(0, Number(active.max_attempts || 5) - nextAttempts)} attempt(s) remaining.`
      );
    }

    const existingOwner = await this.store.getProfileByVerifiedPhoneE164(phoneE164, {
      excludeUserId: userId,
    });
    if (existingOwner) {
      throw new ConflictError(
        'This mobile number is already verified on another student account.',
        'PHONE_ALREADY_IN_USE'
      );
    }

    const nowIso = new Date().toISOString();
    if (typeof this.store.consumeMobileOtp === 'function') {
      const consumedOtp = await this.store.consumeMobileOtp(active.id);
      if (!consumedOtp) {
        throw new ConflictError(
          'This OTP has already been used. Request a fresh verification code.',
          'OTP_ALREADY_USED'
        );
      }
    } else {
      await this.store.updateMobileOtp(active.id, { consumed_at: nowIso });
    }

    const verifMethod = active.provider_mode === 'local_test_sandbox' ? 'otp_sandbox' : 'otp_sms';
    const updatedProfile = await this.store.updateProfile(userId, {
      phone: phoneE164,
      phone_e164: phoneE164,
      phone_verified: true,
      phone_verified_at: nowIso,
      phone_verification_method: verifMethod,
    });

    await this.store.logSecurityEvent({
      user_id: userId,
      event_type: 'MOBILE_OTP_VERIFIED',
      severity: 'info',
      ip_address: ipAddress,
      details_json: {
        purpose,
        method: verifMethod,
        maskedPhone: maskPhoneE164(phoneE164),
        simPresenceVerified: false,
      },
    });

    return {
      verified: true,
      phoneE164,
      phoneVerifiedAt: nowIso,
      verificationMethod: verifMethod,
      simPresenceVerified: false,
      profile: updatedProfile,
    };
  }

  assertMobileVerifiedIfRequired(profile) {
    if (!this.config.ENFORCE_MOBILE_OTP_GATE) return true;
    if (!profile || profile.phone_verified !== true || !profile.phone_e164) {
      throw new ForbiddenError(
        'Please complete mobile number OTP verification before activating a plan or accessing protected lessons.',
        'MOBILE_VERIFICATION_REQUIRED'
      );
    }
    return true;
  }
}
