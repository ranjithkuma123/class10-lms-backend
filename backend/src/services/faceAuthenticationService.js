import { AppError, ConflictError, ForbiddenError } from '../utils/errors.js';
import { assertNoRawBiometricImage } from './faceVerificationService.js';

export class FaceAuthenticationService {
  constructor({
    store,
    faceVerificationService,
    loginChallengeService,
    identityAuditService,
    config = {},
  }) {
    this.store = store;
    this.faceVerificationService = faceVerificationService;
    this.loginChallengeService = loginChallengeService;
    this.identityAuditService = identityAuditService;
    this.config = config;
  }

  async getEnrollmentSummary(userId) {
    return this.faceVerificationService.getStatus(userId);
  }

  async issueLoginFaceChallenge({ user, challenge, ipAddress = null }) {
    const template = await this.store.getFaceTemplateForUser(user.id);
    const hasEnrollment = Boolean(user.face_enrolled && template?.is_active);
    const hasConsent = Boolean(user.face_consent_granted || user.face_consent_at || template?.consent_granted_at);

    if (!hasEnrollment || !hasConsent) {
      throw new ConflictError(
        'Face authentication is not enrolled with explicit consent for this account.',
        'FACE_NOT_ENROLLED'
      );
    }

    const issued = this.faceVerificationService.issueChallenge({
      userId: user.id,
      attemptType: 'login_verify',
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'FACE_LOGIN_CHALLENGE_ISSUED',
      stage: 'face',
      outcome: 'info',
      ipAddress,
      metadata: {
        stepCount: issued.steps.length,
        prototypeMode: issued.prototypeMode,
      },
    });

    return {
      ...issued,
      loginChallengeId: challenge.id,
    };
  }

  async verifyLoginFace({
    user,
    challenge,
    payload = {},
    ipAddress = null,
  }) {
    assertNoRawBiometricImage(payload);

    // Ensure non-blink active pose challenges cannot be bypassed with blink alone
    const challengesPassed = Array.isArray(payload.challengesPassed) ? payload.challengesPassed : [];
    let verifyRes;
    try {
      verifyRes = await this.faceVerificationService.verifyAttempt({
        userId: user.id,
        deviceId: null,
        sessionId: null,
        attemptType: 'login_verify',
        challengeNonce: payload.challengeNonce,
        outcome: payload.outcome,
        similarityScore: payload.similarityScore,
        livenessScore: payload.livenessScore,
        challengesPassed,
        failureReason: payload.failureReason,
        ipAddress,
      });
    } catch (err) {
      await this.store.updateLoginChallenge(challenge.id, { face_status: 'failed' });
      await this.identityAuditService.record({
        userId: user.id,
        loginChallengeId: challenge.id,
        deviceKeyFingerprint: challenge.device_key_fingerprint,
        eventType: err.code === 'SPOOF_DETECTED' ? 'FACE_LOGIN_SPOOF_BLOCKED' : 'FACE_LOGIN_FAILED',
        stage: 'face',
        outcome: 'blocked',
        reasonCode: err.code || 'FACE_VERIFICATION_FAILED',
        ipAddress,
        metadata: {
          outcome: payload.outcome || 'failed',
        },
      });
      throw err;
    }

    const nowIso = new Date().toISOString();
    const assertion = await this.loginChallengeService.issueAssertion({
      userId: user.id,
      loginChallengeId: challenge.id,
      verificationType: 'face_liveness',
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      ttlSeconds: 600,
    });

    await this.store.updateLoginChallenge(challenge.id, {
      face_status: 'verified',
      face_assertion_id: assertion.id,
      face_verified_at: nowIso,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: challenge.device_key_fingerprint,
      eventType: 'FACE_LOGIN_VERIFIED',
      stage: 'face',
      outcome: 'success',
      ipAddress,
      metadata: {
        attemptId: verifyRes.attemptId,
        prototypeMode: verifyRes.prototypeMode,
      },
    });

    return {
      ...verifyRes,
      assertionId: assertion.id,
      verifiedAt: nowIso,
    };
  }
}
