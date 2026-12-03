import crypto from 'node:crypto';
import { AppError, ForbiddenError, ValidationError } from '../utils/errors.js';
import { maskPhoneE164, normalizePhoneToE164 } from '../utils/phoneE164.js';
import { createSimVerificationProvider } from './simProviders/index.js';

const UNAVAILABLE_OR_FALLBACK_CODES = new Set([
  'SIM_PROVIDER_NOT_CONFIGURED',
  'UNSUPPORTED_CARRIER',
  'WIFI_ONLY_CONNECTION',
  'MOBILE_DATA_UNAVAILABLE',
  'ROAMING_UNSUPPORTED',
  'PROVIDER_DOWNTIME',
  'PERMISSION_DENIED',
]);

export class SimVerificationService {
  constructor({
    store,
    config = {},
    simProvider = null,
    mobileVerificationService = null,
    loginChallengeService,
    identityAuditService,
  }) {
    this.store = store;
    this.config = config;
    this.provider = simProvider || createSimVerificationProvider({ config });
    this.mobileVerificationService = mobileVerificationService;
    this.loginChallengeService = loginChallengeService;
    this.identityAuditService = identityAuditService;
  }

  getProviderAvailability() {
    return this.provider.isProviderAvailable();
  }

  _resolveRegisteredPhoneE164(profile) {
    const raw = profile?.phone_e164 || profile?.phone || '';
    if (!raw) return null;
    try {
      return normalizePhoneToE164(raw);
    } catch {
      return null;
    }
  }

  async initiateVerification({ user, challenge, deviceContext = {}, ipAddress = null }) {
    const registeredPhoneE164 = this._resolveRegisteredPhoneE164(user);
    if (!registeredPhoneE164) {
      throw new ValidationError(
        'No registered mobile number found on this student profile. Contact support or complete mobile verification.',
        'REGISTERED_PHONE_MISSING'
      );
    }

    const windowStartIso = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const recent = await this.store.listRecentSimAttemptsForUser(user.id, windowStartIso);
    if (recent.length >= 5) {
      throw new AppError(
        'Too many SIM verification attempts in 15 minutes. Please wait before trying again.',
        429,
        'SIM_RATE_LIMITED'
      );
    }

    const ttlSeconds = Number(this.config.SIM_CHALLENGE_TTL_SECONDS || 120);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const stateNonce = crypto.randomBytes(24).toString('hex');
    const providerInfo = this.provider.isProviderAvailable();

    const attempt = await this.store.createSimVerificationAttempt({
      user_id: user.id,
      login_challenge_id: challenge.id,
      provider_name: providerInfo.providerName,
      registered_phone_e164: registeredPhoneE164,
      carrier_name: deviceContext?.carrierName || null,
      network_type: String(deviceContext?.networkType || 'unknown').toLowerCase(),
      sim_slot_count: deviceContext?.simSlotCount != null ? Number(deviceContext.simSlotCount) : null,
      is_roaming: deviceContext?.isRoaming != null ? Boolean(deviceContext.isRoaming) : null,
      device_key_fingerprint: challenge.device_key_fingerprint || null,
      status: 'initiated',
      callback_nonce: stateNonce,
      expires_at: expiresAt,
      request_ip: ipAddress,
    });

    const providerResult = await this.provider.initiateVerification({
      attemptId: attempt.id,
      phoneE164: registeredPhoneE164,
      callbackUrl: this.config.PUBLIC_API_BASE_URL
        ? `${this.config.PUBLIC_API_BASE_URL.replace(/\/+$/, '')}/api/v1/student/auth/sim/callback`
        : '',
      stateNonce,
      deviceContext,
    });

    const mappedStatus =
      providerResult.status === 'pending'
        ? 'pending'
        : providerResult.status === 'unavailable'
          ? 'unavailable'
          : 'failed';

    await this.store.updateSimVerificationAttempt(attempt.id, {
      provider_reference: providerResult.providerReference || null,
      status: mappedStatus,
      failure_reason: providerResult.failureReason || '',
    });

    if (mappedStatus === 'unavailable') {
      await this.store.updateLoginChallenge(challenge.id, { sim_status: 'unavailable' });
    } else if (mappedStatus === 'failed') {
      await this.store.updateLoginChallenge(challenge.id, { sim_status: 'failed' });
    }

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: `SIM_INITIATE_${mappedStatus.toUpperCase()}`,
      stage: 'sim',
      outcome: mappedStatus === 'pending' ? 'info' : 'failure',
      reasonCode: providerResult.failureCode || null,
      ipAddress,
      metadata: {
        providerName: providerInfo.providerName,
        isMock: providerInfo.isMock,
        productionReady: providerInfo.productionReady,
        maskedPhone: maskPhoneE164(registeredPhoneE164),
        networkType: deviceContext?.networkType || 'unknown',
      },
    });

    const fallbackAvailable =
      mappedStatus === 'unavailable' || UNAVAILABLE_OR_FALLBACK_CODES.has(providerResult.failureCode);

    return {
      attemptId: attempt.id,
      status: mappedStatus,
      maskedPhone: maskPhoneE164(registeredPhoneE164),
      providerName: providerInfo.providerName,
      productionReady: Boolean(providerInfo.productionReady),
      isMock: Boolean(providerInfo.isMock),
      providerReference: providerResult.providerReference || null,
      verificationUrl: providerResult.verificationUrl || null,
      stateNonce: providerInfo.isMock ? stateNonce : undefined,
      expiresAt,
      failureCode: providerResult.failureCode || null,
      failureReason: providerResult.failureReason || null,
      fallbackAvailable,
      fallbackMethod: fallbackAvailable ? 'otp_registered_mobile' : null,
    };
  }

  async verifyStatus({
    user,
    challenge,
    attemptId,
    accessCode = null,
    ipAddress = null,
  }) {
    const attempt = await this.store.getSimVerificationAttemptById(attemptId);
    if (!attempt || attempt.user_id !== user.id || attempt.login_challenge_id !== challenge.id) {
      throw new AppError('SIM verification attempt not found.', 404, 'SIM_ATTEMPT_NOT_FOUND');
    }
    if (attempt.consumed_at) {
      throw new AppError('SIM verification attempt has already been finalized.', 400, 'SIM_ATTEMPT_REPLAYED');
    }
    if (new Date(attempt.expires_at).getTime() <= Date.now()) {
      await this.store.updateSimVerificationAttempt(attempt.id, { status: 'expired' });
      await this.store.updateLoginChallenge(challenge.id, { sim_status: 'failed' });
      throw new AppError('SIM verification request expired. Please retry.', 400, 'SIM_CHALLENGE_EXPIRED');
    }

    if (attempt.status === 'unavailable' || attempt.status === 'failed') {
      return {
        verified: false,
        simVerified: false,
        status: attempt.status,
        maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
        failureReason: attempt.failure_reason || 'Carrier verification could not be completed.',
        fallbackAvailable: attempt.status === 'unavailable',
        fallbackMethod: attempt.status === 'unavailable' ? 'otp_registered_mobile' : null,
      };
    }

    const providerStatus = await this.provider.getVerificationStatus({
      providerReference: attempt.provider_reference,
      accessCode,
      phoneE164: attempt.registered_phone_e164,
    });

    return this._finalizeProviderResult({
      user,
      challenge,
      attempt,
      providerResult: providerStatus,
      ipAddress,
    });
  }

  async verifyCallback({ rawBody, headers = {}, payload = {}, ipAddress = null }) {
    const providerRef = String(payload?.providerReference || '').trim();
    if (!providerRef) {
      throw new ValidationError('providerReference is required in SIM callback.');
    }

    const attempt = await this.store.getSimVerificationAttemptByProviderRef(
      this.provider.name,
      providerRef
    );
    if (!attempt) {
      throw new AppError('SIM verification attempt not found for callback.', 404, 'SIM_ATTEMPT_NOT_FOUND');
    }

    if (attempt.consumed_at) {
      await this.identityAuditService.record({
        userId: attempt.user_id,
        loginChallengeId: attempt.login_challenge_id,
        deviceKeyFingerprint: attempt.device_key_fingerprint,
        eventType: 'SIM_CALLBACK_REPLAY_BLOCKED',
        stage: 'sim',
        outcome: 'blocked',
        reasonCode: 'SIM_CALLBACK_REPLAYED',
        ipAddress,
      });
      throw new AppError('SIM verification callback replay rejected.', 409, 'SIM_CALLBACK_REPLAYED');
    }

    if (new Date(attempt.expires_at).getTime() <= Date.now()) {
      await this.store.updateSimVerificationAttempt(attempt.id, { status: 'expired' });
      throw new AppError('SIM verification challenge expired.', 400, 'SIM_CHALLENGE_EXPIRED');
    }

    const sigCheck = this.provider.verifyCallback({
      rawBody,
      headers,
      payload,
      expectedNonce: attempt.callback_nonce,
      expectedPhoneE164: attempt.registered_phone_e164,
    });

    if (!sigCheck.valid) {
      await this.identityAuditService.record({
        userId: attempt.user_id,
        loginChallengeId: attempt.login_challenge_id,
        deviceKeyFingerprint: attempt.device_key_fingerprint,
        eventType: 'SIM_CALLBACK_FORGERY_BLOCKED',
        stage: 'sim',
        outcome: 'blocked',
        reasonCode: 'INVALID_CALLBACK_SIGNATURE',
        ipAddress,
        metadata: { reason: sigCheck.reason },
      });
      throw new ForbiddenError(
        sigCheck.reason || 'Invalid SIM provider callback signature.',
        'INVALID_CALLBACK_SIGNATURE'
      );
    }

    const user = await this.store.getProfileById(attempt.user_id);
    const challenge = await this.store.getLoginChallengeById(attempt.login_challenge_id);
    if (!user || !challenge) {
      throw new AppError('Associated login challenge not found.', 404, 'LOGIN_CHALLENGE_NOT_FOUND');
    }

    return this._finalizeProviderResult({
      user,
      challenge,
      attempt,
      providerResult: {
        status: sigCheck.verified ? 'verified' : 'mismatch',
        verified: sigCheck.verified,
        verifiedPhoneE164: sigCheck.verifiedPhoneE164,
        carrierName: sigCheck.carrierName,
        failureCode: sigCheck.failureCode,
        failureReason: sigCheck.failureReason,
      },
      ipAddress,
    });
  }

  async _finalizeProviderResult({ user, challenge, attempt, providerResult, ipAddress }) {
    if (providerResult.status === 'pending') {
      return {
        verified: false,
        simVerified: false,
        status: 'pending',
        maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
      };
    }

    let normalizedVerified = null;
    if (providerResult.verifiedPhoneE164) {
      try {
        normalizedVerified = normalizePhoneToE164(providerResult.verifiedPhoneE164);
      } catch {
        normalizedVerified = null;
      }
    }

    const numbersMatch =
      Boolean(providerResult.verified) &&
      Boolean(normalizedVerified) &&
      normalizedVerified === attempt.registered_phone_e164;

    const finalStatus =
      providerResult.status === 'unavailable'
        ? 'unavailable'
        : numbersMatch
          ? 'verified'
          : providerResult.status === 'mismatch' || (providerResult.verified && !numbersMatch)
            ? 'mismatch'
            : 'failed';

    const consumed = await this.store.consumeSimVerificationAttempt(attempt.id, {
      status: finalStatus,
      verified_phone_e164: normalizedVerified,
      carrier_name: providerResult.carrierName || attempt.carrier_name || null,
      failure_reason:
        finalStatus === 'verified'
          ? ''
          : providerResult.failureReason ||
            (finalStatus === 'mismatch'
              ? 'Active SIM number does not match the registered LMS mobile number.'
              : 'Carrier SIM verification failed.'),
      verified_at: finalStatus === 'verified' ? new Date().toISOString() : null,
    });

    if (!consumed) {
      throw new AppError('SIM verification attempt already consumed.', 409, 'SIM_ATTEMPT_REPLAYED');
    }

    if (finalStatus !== 'verified') {
      await this.store.updateLoginChallenge(challenge.id, {
        sim_status: finalStatus === 'unavailable' ? 'unavailable' : 'failed',
      });
      await this.identityAuditService.record({
        userId: user.id,
        loginChallengeId: challenge.id,
        deviceKeyFingerprint: challenge.device_key_fingerprint,
        eventType: finalStatus === 'mismatch' ? 'SIM_NUMBER_MISMATCH' : 'SIM_VERIFICATION_FAILED',
        stage: 'sim',
        outcome: 'blocked',
        reasonCode: providerResult.failureCode || (finalStatus === 'mismatch' ? 'SIM_NUMBER_MISMATCH' : 'SIM_FAILED'),
        ipAddress,
        metadata: {
          carrierName: providerResult.carrierName || attempt.carrier_name || null,
          finalStatus,
        },
      });

      const fallbackAvailable =
        finalStatus === 'unavailable' ||
        UNAVAILABLE_OR_FALLBACK_CODES.has(providerResult.failureCode);

      if (finalStatus === 'mismatch') {
        throw new ForbiddenError(
          'SIM number mismatch: the active SIM on this device does not match your registered LMS mobile number.',
          'SIM_NUMBER_MISMATCH',
          {
            simVerified: false,
            maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
            fallbackAvailable: false,
          }
        );
      }

      return {
        verified: false,
        simVerified: false,
        status: finalStatus,
        maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
        failureCode: providerResult.failureCode || 'SIM_VERIFICATION_FAILED',
        failureReason: consumed.failure_reason,
        fallbackAvailable,
        fallbackMethod: fallbackAvailable ? 'otp_registered_mobile' : null,
      };
    }

    const nowIso = new Date().toISOString();
    const assertion = await this.loginChallengeService.issueAssertion({
      userId: user.id,
      loginChallengeId: challenge.id,
      verificationType: 'sim_sna',
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      providerReference: attempt.provider_reference,
      ttlSeconds: 600,
    });

    await this.store.updateSimVerificationAttempt(attempt.id, { assertion_jti: assertion.id });
    await this.store.updateLoginChallenge(challenge.id, {
      sim_status: 'verified',
      sim_assertion_id: assertion.id,
      sim_verified_at: nowIso,
    });

    await this.store.updateProfile(user.id, {
      sim_verified: true,
      sim_verified_at: nowIso,
      sim_verification_provider: attempt.provider_name,
      last_sim_carrier: providerResult.carrierName || attempt.carrier_name || null,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'SIM_SNA_VERIFIED',
      stage: 'sim',
      outcome: 'success',
      ipAddress,
      metadata: {
        providerName: attempt.provider_name,
        carrierName: providerResult.carrierName || attempt.carrier_name || null,
        maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
      },
    });

    return {
      verified: true,
      simVerified: true,
      verificationBasis: 'carrier_sim_sna',
      assertionId: assertion.id,
      carrierName: providerResult.carrierName || attempt.carrier_name || null,
      maskedPhone: maskPhoneE164(attempt.registered_phone_e164),
      verifiedAt: nowIso,
    };
  }

  /**
   * Honest fallback when carrier SNA is unavailable (e.g., Wi-Fi-only, BSNL, unconfigured provider).
   * Sends OTP strictly to the DB-registered mobile number (never an attacker-supplied number).
   * Records `sim_status = 'otp_fallback_verified'` — NEVER claims SIM ownership proof.
   */
  async sendRegisteredOtpFallback({ user, challenge, ipAddress = null }) {
    if (!this.mobileVerificationService) {
      throw new AppError('Mobile OTP fallback service unavailable.', 503, 'OTP_SERVICE_UNAVAILABLE');
    }
    const registeredPhoneE164 = this._resolveRegisteredPhoneE164(user);
    if (!registeredPhoneE164) {
      throw new ValidationError('No registered mobile number available for OTP fallback.');
    }

    const res = await this.mobileVerificationService.sendOtp({
      userId: user.id,
      rawPhone: registeredPhoneE164,
      purpose: 'login_step_up',
      ipAddress,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'SIM_FALLBACK_OTP_SENT',
      stage: 'sim',
      outcome: 'fallback',
      ipAddress,
      metadata: { maskedPhone: maskPhoneE164(registeredPhoneE164), simPresenceVerified: false },
    });

    return {
      ...res,
      simPresenceVerified: false,
      verificationBasis: 'otp_fallback_registered_number',
    };
  }

  async verifyRegisteredOtpFallback({ user, challenge, otp, ipAddress = null }) {
    if (!this.mobileVerificationService) {
      throw new AppError('Mobile OTP fallback service unavailable.', 503, 'OTP_SERVICE_UNAVAILABLE');
    }
    const registeredPhoneE164 = this._resolveRegisteredPhoneE164(user);
    if (!registeredPhoneE164) {
      throw new ValidationError('No registered mobile number available for OTP fallback.');
    }

    const otpRes = await this.mobileVerificationService.verifyOtp({
      userId: user.id,
      rawPhone: registeredPhoneE164,
      otp,
      purpose: 'login_step_up',
      ipAddress,
    });

    const nowIso = new Date().toISOString();
    const assertion = await this.loginChallengeService.issueAssertion({
      userId: user.id,
      loginChallengeId: challenge.id,
      verificationType: 'otp_fallback',
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      ttlSeconds: 600,
    });

    await this.store.updateLoginChallenge(challenge.id, {
      sim_status: 'otp_fallback_verified',
      sim_assertion_id: assertion.id,
      sim_verified_at: nowIso,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'SIM_FALLBACK_OTP_VERIFIED',
      stage: 'sim',
      outcome: 'fallback',
      ipAddress,
      metadata: {
        maskedPhone: maskPhoneE164(registeredPhoneE164),
        simPresenceVerified: false,
      },
    });

    return {
      verified: true,
      simVerified: false,
      otpFallbackVerified: true,
      verificationBasis: 'otp_fallback_registered_number',
      assertionId: assertion.id,
      maskedPhone: maskPhoneE164(otpRes.phoneE164),
      verifiedAt: nowIso,
    };
  }
}
