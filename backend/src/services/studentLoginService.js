import { ForbiddenError, UnauthorizedError, ValidationError } from '../utils/errors.js';
import { maskPhoneE164, normalizePhoneToE164 } from '../utils/phoneE164.js';

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export class StudentLoginService {
  constructor({
    store,
    authProvider,
    authService,
    loginChallengeService,
    simVerificationService,
    faceAuthenticationService,
    deviceBindingService,
    subscriptionValidationService,
    identityAuditService,
    mobileVerificationService = null,
    config = {},
  }) {
    this.store = store;
    this.authProvider = authProvider;
    this.authService = authService;
    this.loginChallengeService = loginChallengeService;
    this.simVerificationService = simVerificationService;
    this.faceAuthenticationService = faceAuthenticationService;
    this.deviceBindingService = deviceBindingService;
    this.subscriptionValidationService = subscriptionValidationService;
    this.identityAuditService = identityAuditService;
    this.mobileVerificationService = mobileVerificationService;
    this.config = config;
  }

  async _resolveProfileByIdentifier(identifier) {
    const raw = String(identifier || '').trim();
    if (!raw) return null;

    if (raw.includes('@')) {
      if (typeof this.store.getProfileByEmail === 'function') {
        const byEmail = await this.store.getProfileByEmail(raw.toLowerCase());
        if (byEmail) return byEmail;
      }
      return { email: raw.toLowerCase(), _unresolvedProfile: true };
    }

    if (typeof this.store.getProfileByStudentCode === 'function') {
      const byCode = await this.store.getProfileByStudentCode(raw);
      if (byCode) return byCode;
    }

    if (typeof this.store.getProfileByUsername === 'function') {
      const byUsername = await this.store.getProfileByUsername(raw.toLowerCase());
      if (byUsername) return byUsername;
    }

    return { email: raw.toLowerCase(), _unresolvedProfile: true };
  }

  async startLogin({ identifier, password, device, ipAddress = null }) {
    const resolved = await this._resolveProfileByIdentifier(identifier);
    const resolvedEmail = String(resolved?.email || identifier || '').trim().toLowerCase();

    if (resolved && !resolved._unresolvedProfile) {
      if (resolved.login_locked_until && new Date(resolved.login_locked_until).getTime() > Date.now()) {
        await this.identityAuditService.record({
          userId: resolved.id,
          deviceKeyFingerprint: device?.publicKeyFingerprint || null,
          eventType: 'LOGIN_LOCKED_OUT',
          stage: 'credentials',
          outcome: 'blocked',
          reasonCode: 'ACCOUNT_TEMPORARILY_LOCKED',
          ipAddress,
        });
        throw new ForbiddenError(
          'Too many failed login attempts. Your account is temporarily locked for 15 minutes.',
          'ACCOUNT_TEMPORARILY_LOCKED'
        );
      }
      if (resolved.is_active === false) {
        throw new ForbiddenError('Student account is deactivated. Contact support.', 'ACCOUNT_DISABLED');
      }
    }

    let authUser;
    try {
      authUser = await this.authProvider.verifyCredentials({
        email: resolvedEmail,
        password,
      });
    } catch (err) {
      if (resolved && !resolved._unresolvedProfile) {
        const nextFails = Number(resolved.failed_login_attempts || 0) + 1;
        const patch = { failed_login_attempts: nextFails };
        if (nextFails >= MAX_FAILED_LOGIN_ATTEMPTS) {
          patch.login_locked_until = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString();
        }
        await this.store.updateProfile(resolved.id, patch);
        await this.identityAuditService.record({
          userId: resolved.id,
          deviceKeyFingerprint: device?.publicKeyFingerprint || null,
          eventType: 'LOGIN_INVALID_CREDENTIALS',
          stage: 'credentials',
          outcome: 'failure',
          reasonCode: 'INVALID_CREDENTIALS',
          ipAddress,
          metadata: { failedAttempts: nextFails },
        });
      }
      throw err;
    }

    const profile =
      (resolved && !resolved._unresolvedProfile ? resolved : null) ||
      (await this.store.getProfileById(authUser.id));

    if (!profile || profile.is_active === false) {
      throw new ForbiddenError('Student account is unavailable.', 'ACCOUNT_DISABLED');
    }

    if (Number(profile.failed_login_attempts || 0) > 0 || profile.login_locked_until) {
      await this.store.updateProfile(profile.id, {
        failed_login_attempts: 0,
        login_locked_until: null,
      });
    }

    // Check face enrollment status & subscription status (without issuing any JWT yet)
    const faceTpl = await this.store.getFaceTemplateForUser(profile.id);
    const faceEnrolled = Boolean(profile.face_enrolled && faceTpl?.is_active);
    const facePolicy = String(this.config.FACE_LOGIN_ENFORCEMENT || 'required_if_enrolled');
    const faceRequired =
      facePolicy === 'always_required' || (facePolicy === 'required_if_enrolled' && faceEnrolled);

    const hasRegisteredPhone = Boolean(profile.phone_e164 || profile.phone);
    const simRequired = hasRegisteredPhone;
    const subCheck = await this.subscriptionValidationService.validateForStudent(profile);

    const { challenge, loginChallengeToken, expiresAt } =
      await this.loginChallengeService.createChallenge({
        userId: profile.id,
        rawDeviceId: device.deviceId,
        deviceKeyFingerprint: device.publicKeyFingerprint || null,
        simStatus: simRequired ? 'pending' : 'skipped',
        faceStatus: faceRequired ? (faceEnrolled ? 'pending' : 'not_enrolled') : 'skipped',
        deviceStatus: 'pending',
        subscriptionStatus: subCheck.subscriptionStatus,
        ipAddress,
      });

    let maskedPhone = null;
    if (hasRegisteredPhone) {
      try {
        maskedPhone = maskPhoneE164(normalizePhoneToE164(profile.phone_e164 || profile.phone));
      } catch {
        maskedPhone = null;
      }
    }

    const simProviderInfo = this.simVerificationService.getProviderAvailability();

    await this.identityAuditService.record({
      userId: profile.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: device.publicKeyFingerprint || null,
      eventType: 'LOGIN_CHALLENGE_STARTED',
      stage: 'credentials',
      outcome: 'success',
      ipAddress,
      metadata: {
        simRequired,
        faceRequired,
        faceEnrolled,
        subscriptionStatus: subCheck.subscriptionStatus,
      },
    });

    return {
      challengeRequired: true,
      challengeId: challenge.id,
      loginChallengeToken,
      expiresAt,
      student: {
        id: profile.id,
        fullName: profile.full_name,
        studentCode: profile.student_code,
        board: profile.board,
        maskedPhone,
        phoneVerified: Boolean(profile.phone_verified),
        faceEnrolled,
      },
      requirements: {
        simRequired,
        faceRequired,
        faceEnrolled,
        faceEnrollmentNeeded: facePolicy === 'always_required' && !faceEnrolled,
        deviceRequired: true,
      },
      simProvider: simProviderInfo,
      subscription: subCheck.subscription,
      verificationState: {
        simStatus: challenge.sim_status,
        faceStatus: challenge.face_status,
        deviceStatus: challenge.device_status,
        subscriptionStatus: challenge.subscription_status,
      },
    };
  }

  async getVerificationStatus({ user, challenge }) {
    const subCheck = await this.subscriptionValidationService.validateForStudent(user);
    return {
      challengeId: challenge.id,
      overallStatus: challenge.overall_status,
      expiresAt: challenge.expires_at,
      simStatus: challenge.sim_status,
      faceStatus: challenge.face_status,
      deviceStatus: challenge.device_status,
      subscriptionStatus: subCheck.subscriptionStatus,
      subscription: subCheck.subscription,
      simProvider: this.simVerificationService.getProviderAvailability(),
      canCompleteLogin:
        ['verified', 'otp_fallback_verified', 'skipped'].includes(challenge.sim_status) &&
        ['verified', 'skipped'].includes(challenge.face_status) &&
        challenge.device_status === 'verified',
    };
  }

  async completeLogin({ user, challenge, device, ipAddress = null, userAgent = null }) {
    if (
      !device?.deviceId ||
      this.loginChallengeService.hashDeviceId(device.deviceId) !== challenge.device_id_hash
    ) {
      throw new ForbiddenError(
        'Device identifier does not match the active login challenge.',
        'CHALLENGE_DEVICE_MISMATCH'
      );
    }

    // Enforce every mandatory verification gate server-side
    const simOk = ['verified', 'otp_fallback_verified', 'skipped'].includes(challenge.sim_status);
    if (!simOk) {
      throw new ForbiddenError(
        'SIM or registered mobile verification must be completed before signing in.',
        'SIM_VERIFICATION_REQUIRED'
      );
    }

    const faceOk = ['verified', 'skipped'].includes(challenge.face_status);
    if (!faceOk) {
      throw new ForbiddenError(
        challenge.face_status === 'recovery_pending'
          ? 'Your face recovery request is pending administrator verification.'
          : 'Face liveness authentication must be completed before signing in.',
        'FACE_VERIFICATION_REQUIRED'
      );
    }

    if (challenge.device_status !== 'verified') {
      throw new ForbiddenError(
        'Device verification must be completed before signing in.',
        'DEVICE_VERIFICATION_REQUIRED'
      );
    }

    // Validate & consume bound assertions atomically (prevents replay / cross-challenge forgery)
    if (challenge.sim_status !== 'skipped' && challenge.sim_assertion_id) {
      await this.loginChallengeService.validateAndConsumeAssertion({
        assertionId: challenge.sim_assertion_id,
        userId: user.id,
        loginChallengeId: challenge.id,
        allowedTypes: ['sim_sna', 'otp_fallback'],
        deviceKeyFingerprint: device?.publicKeyFingerprint || challenge.device_key_fingerprint,
      });
    } else if (challenge.sim_status !== 'skipped') {
      throw new ForbiddenError('SIM verification assertion missing.', 'SIM_VERIFICATION_REQUIRED');
    }

    if (challenge.face_status === 'verified') {
      if (!challenge.face_assertion_id) {
        throw new ForbiddenError('Face verification assertion missing.', 'FACE_VERIFICATION_REQUIRED');
      }
      await this.loginChallengeService.validateAndConsumeAssertion({
        assertionId: challenge.face_assertion_id,
        userId: user.id,
        loginChallengeId: challenge.id,
        allowedTypes: ['face_liveness'],
        deviceKeyFingerprint: device?.publicKeyFingerprint || challenge.device_key_fingerprint,
      });
    }

    const consumedChallenge = await this.store.consumeLoginChallenge(challenge.id);
    if (!consumedChallenge) {
      throw new UnauthorizedError('Login challenge already completed.', 'LOGIN_CHALLENGE_ALREADY_USED');
    }

    const subCheck = await this.subscriptionValidationService.validateForStudent(user);
    const sessionData = await this.authService._createAuthenticatedSession({
      profile: user,
      device,
      ipAddress,
      userAgent,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: device?.publicKeyFingerprint || null,
      eventType: 'LOGIN_COMPLETED',
      stage: 'session',
      outcome: 'success',
      ipAddress,
      metadata: {
        simStatus: challenge.sim_status,
        faceStatus: challenge.face_status,
        deviceStatus: challenge.device_status,
        subscriptionStatus: subCheck.subscriptionStatus,
      },
    });

    return {
      ...sessionData,
      verificationSummary: {
        simStatus: challenge.sim_status,
        faceStatus: challenge.face_status,
        deviceStatus: challenge.device_status,
        subscriptionStatus: subCheck.subscriptionStatus,
      },
    };
  }

  async submitRecovery({
    user,
    challenge,
    recoveryType,
    reason,
    otpCode = null,
    ipAddress = null,
  }) {
    const allowedTypes = new Set([
      'face_camera_unavailable',
      'face_appearance_changed',
      'face_permission_denied',
      'face_liveness_failed',
      'device_damaged',
      'sim_carrier_unsupported',
    ]);
    if (!allowedTypes.has(recoveryType)) {
      throw new ValidationError('Invalid recovery type.');
    }
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
      throw new ValidationError('Please describe your recovery reason (at least 5 characters).');
    }

    // Require verified identity (OTP to registered number) so recovery cannot be abused unauthenticated
    let otpVerified = false;
    const registeredPhone = user.phone_e164 || user.phone;
    if (otpCode && registeredPhone && this.mobileVerificationService) {
      await this.mobileVerificationService.verifyOtp({
        userId: user.id,
        rawPhone: registeredPhone,
        otp: otpCode,
        purpose: 'login_step_up',
        ipAddress,
      });
      otpVerified = true;
    }

    if (!otpVerified) {
      throw new ForbiddenError(
        'Identity recovery requires verifying the 6-digit OTP sent to your registered mobile number.',
        'RECOVERY_OTP_REQUIRED'
      );
    }

    const row = await this.store.createIdentityRecoveryRequest({
      user_id: user.id,
      recovery_type: recoveryType,
      reason: cleanReason,
      otp_verified: true,
      device_key_fingerprint: challenge.device_key_fingerprint || null,
      status: 'pending',
      request_ip: ipAddress,
    });

    if (recoveryType.startsWith('face_')) {
      await this.store.updateLoginChallenge(challenge.id, { face_status: 'recovery_pending' });
    }

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'IDENTITY_RECOVERY_REQUESTED',
      stage: 'recovery',
      outcome: 'info',
      ipAddress,
      metadata: { recoveryType, requestId: row.id, otpVerified: true },
    });

    return {
      submitted: true,
      autoBypassed: false,
      requestId: row.id,
      recoveryType,
      status: row.status,
      message:
        'Recovery request recorded with verified mobile OTP. An administrator will review and authorize face re-enrollment or device recovery.',
    };
  }
}
