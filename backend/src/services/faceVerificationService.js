import crypto from 'node:crypto';
import { AppError, ConflictError, ForbiddenError, ValidationError } from '../utils/errors.js';

export const FACE_HEAD_MOVEMENT_POOL = [
  'LOOK_LEFT',
  'LOOK_RIGHT',
  'LOOK_UP_SLIGHTLY',
  'LOOK_DOWN_SLIGHTLY',
];

export const FACE_CHALLENGE_POOL = [
  ...FACE_HEAD_MOVEMENT_POOL,
  'BLINK_BOTH_EYES',
  'SMILE',
];

const RAW_BIOMETRIC_FORBIDDEN_KEYS = [
  'image',
  'photo',
  'rawImage',
  'frameBase64',
  'jpeg',
  'png',
  'bitmap',
  'selfie',
];

const ALLOWED_FACE_OUTCOMES = new Set([
  'passed',
  'mismatch',
  'liveness_failed',
  'poor_lighting',
  'multiple_faces',
  'camera_unavailable',
  'permission_denied',
  'spoof_suspected',
  'unsupported_device',
]);

export function assertNoRawBiometricImage(body = {}) {
  for (const key of RAW_BIOMETRIC_FORBIDDEN_KEYS) {
    if (body && body[key] !== undefined && body[key] !== null && body[key] !== '') {
      throw new AppError(
        `Raw biometric image field '${key}' is forbidden. Process templates on-device only.`,
        400,
        'RAW_BIOMETRIC_IMAGE_FORBIDDEN'
      );
    }
  }
}

export class FaceVerificationService {
  constructor({ store, config = {} }) {
    this.store = store;
    this.config = config;
    this.challenges = new Map();
  }

  issueChallenge({ userId, attemptType = 'login_verify' }) {
    if (!['enrollment', 'login_verify', 'device_replacement'].includes(attemptType)) {
      throw new ValidationError('Invalid face verification attempt type');
    }

    // Cryptographically select 3 distinct challenges guaranteeing multi-pose head movement + blink (never blink alone)
    const headPool = [...FACE_HEAD_MOVEMENT_POOL];
    for (let i = headPool.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [headPool[i], headPool[j]] = [headPool[j], headPool[i]];
    }
    const chosen = [headPool[0], headPool[1], 'BLINK_BOTH_EYES'];
    for (let i = chosen.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [chosen[i], chosen[j]] = [chosen[j], chosen[i]];
    }
    const steps = chosen;
    const challengeNonce = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + 90 * 1000).toISOString();

    this.challenges.set(challengeNonce, {
      userId,
      attemptType,
      steps,
      expiresAt,
      consumedAt: null,
    });

    return {
      challengeNonce,
      attemptType,
      steps,
      expiresAt,
      prototypeMode: true,
      commercialProductionApproved: false,
      licenseNotice:
        'Prototype & Feasibility ONLY: MiniFASNet Apache-2.0; InsightFace MobileFaceNet pretrained weights restricted to non-commercial research.',
    };
  }

  _consumeChallenge({ userId, challengeNonce, expectedAttemptType }) {
    const challenge = this.challenges.get(String(challengeNonce || '').trim());
    if (!challenge || challenge.userId !== userId) {
      throw new AppError('Face challenge was not found for this student.', 400, 'FACE_CHALLENGE_NOT_FOUND');
    }
    if (challenge.consumedAt) {
      throw new AppError('Face challenge replay rejected (already consumed).', 400, 'FACE_CHALLENGE_ALREADY_USED');
    }
    if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
      throw new AppError('Face liveness challenge expired. Please retry.', 400, 'FACE_CHALLENGE_EXPIRED');
    }
    if (expectedAttemptType && challenge.attemptType !== expectedAttemptType) {
      throw new AppError('Challenge attempt type mismatch.', 400, 'FACE_CHALLENGE_MISMATCH');
    }
    challenge.consumedAt = new Date().toISOString();
    return challenge;
  }

  async enrollTemplate({
    userId,
    deviceId = null,
    challengeNonce,
    consentGranted,
    consentVersion = 'face_proto_v1',
    encryptedTemplateB64,
    templateSha256,
    modelVersion = 'mlkit_geometric_prototype_v1',
    livenessModelVersion = 'passive_yuv_and_active_pose_v1',
    qualityScore = 0,
    livenessScore = 0,
    sampleCount = 3,
    challengesPassed = [],
    outcome = 'passed',
    failureReason = '',
    ipAddress = null,
  }) {
    if (consentGranted !== true) {
      throw new ForbiddenError(
        'Explicit biometric prototype consent is required before enrollment.',
        'FACE_CONSENT_REQUIRED'
      );
    }

    const challenge = this._consumeChallenge({
      userId,
      challengeNonce,
      expectedAttemptType: 'enrollment',
    });

    if (!ALLOWED_FACE_OUTCOMES.has(outcome)) {
      throw new ValidationError('Invalid face verification outcome code');
    }

    const allStepsPassed = challenge.steps.every((s) => challengesPassed.includes(s));

    // Record attempt for every outcome (spoof, lighting, permission_denied, etc.)
    const recordedOutcome =
      outcome === 'passed' && (Number(livenessScore) < 0.65 || !allStepsPassed)
        ? 'liveness_failed'
        : outcome;

    await this.store.logFaceVerificationAttempt({
      user_id: userId,
      device_id: deviceId,
      attempt_type: 'enrollment',
      outcome: recordedOutcome,
      similarity_score: recordedOutcome === 'passed' ? 1 : 0,
      liveness_score: Number(livenessScore || 0),
      challenges_passed_json: challengesPassed,
      failure_reason: failureReason || (recordedOutcome !== 'passed' ? 'Challenge/liveness check failed' : ''),
      ip_address: ipAddress,
    });

    if (recordedOutcome === 'spoof_suspected') {
      await this.store.logSecurityEvent({
        user_id: userId,
        device_id: deviceId,
        event_type: 'FACE_ENROLL_SPOOF_BLOCKED',
        severity: 'critical',
        ip_address: ipAddress,
        details_json: { livenessScore, failureReason },
      });
      throw new ForbiddenError(
        failureReason || 'Potential photo/video spoof detected during face enrollment.',
        'SPOOF_DETECTED',
        { outcome: recordedOutcome }
      );
    }

    if (recordedOutcome !== 'passed') {
      throw new ForbiddenError(
        failureReason || `Face enrollment could not be completed (${recordedOutcome}).`,
        'FACE_ENROLLMENT_FAILED',
        { outcome: recordedOutcome }
      );
    }

    if (!encryptedTemplateB64 || !/^[a-fA-F0-9]{64}$/.test(String(templateSha256 || ''))) {
      throw new ValidationError('Encrypted face template payload and SHA-256 hash are required.');
    }

    const nowIso = new Date().toISOString();
    const templateRow = await this.store.upsertFaceTemplate({
      user_id: userId,
      device_id: deviceId,
      model_version: modelVersion,
      liveness_model_version: livenessModelVersion,
      encrypted_template_b64: encryptedTemplateB64,
      template_sha256: templateSha256.toLowerCase(),
      quality_score: Number(qualityScore || 0),
      liveness_score: Number(livenessScore || 0),
      sample_count: Math.max(1, Number(sampleCount || 3)),
      consent_granted_at: nowIso,
      is_active: true,
    });

    const updatedProfile = await this.store.updateProfile(userId, {
      face_enrolled: true,
      face_enrolled_at: nowIso,
      face_consent_granted: true,
      face_consent_at: nowIso,
      face_consent_version: consentVersion,
    });

    await this.store.logSecurityEvent({
      user_id: userId,
      device_id: deviceId,
      event_type: 'FACE_PROTOTYPE_ENROLLED',
      severity: 'info',
      ip_address: ipAddress,
      details_json: {
        modelVersion,
        livenessModelVersion,
        sampleCount,
        prototypeOnly: true,
      },
    });

    return {
      enrolled: true,
      prototypeMode: true,
      templateId: templateRow.id,
      faceEnrolledAt: nowIso,
      profile: updatedProfile,
    };
  }

  async verifyAttempt({
    userId,
    deviceId = null,
    sessionId = null,
    attemptType = 'login_verify',
    challengeNonce,
    outcome = 'passed',
    similarityScore = 0,
    livenessScore = 0,
    challengesPassed = [],
    failureReason = '',
    ipAddress = null,
  }) {
    if (!ALLOWED_FACE_OUTCOMES.has(outcome)) {
      throw new ValidationError('Invalid face verification outcome code');
    }

    let challenge = null;
    if (challengeNonce) {
      challenge = this._consumeChallenge({
        userId,
        challengeNonce,
        expectedAttemptType: attemptType,
      });
    } else if (outcome === 'passed') {
      throw new AppError(
        'Face liveness challenge nonce is required for verification.',
        400,
        'FACE_CHALLENGE_REQUIRED'
      );
    }

    const existingTemplate = await this.store.getFaceTemplateForUser(userId);
    const nonCameraFailure = ['camera_unavailable', 'permission_denied', 'unsupported_device'].includes(
      outcome
    );

    if (!existingTemplate || !existingTemplate.is_active) {
      if (!nonCameraFailure) {
        throw new ConflictError(
          'No active enrolled face template found. Enroll first or use Mobile OTP fallback.',
          'FACE_NOT_ENROLLED'
        );
      }
    }

    const minSim = Number(this.config.FACE_SIMILARITY_THRESHOLD || 0.78);
    const minLive = Number(this.config.FACE_LIVENESS_THRESHOLD || 0.65);

    let effectiveOutcome = outcome;
    if (effectiveOutcome === 'passed') {
      const stepsOk = challenge ? challenge.steps.every((s) => challengesPassed.includes(s)) : true;
      if (!stepsOk || Number(livenessScore) < minLive) {
        effectiveOutcome = 'liveness_failed';
      } else if (Number(similarityScore) < minSim) {
        effectiveOutcome = 'mismatch';
      }
    }

    const attemptRow = await this.store.logFaceVerificationAttempt({
      user_id: userId,
      device_id: deviceId,
      session_id: sessionId,
      attempt_type: attemptType,
      outcome: effectiveOutcome,
      similarity_score: Number(similarityScore || 0),
      liveness_score: Number(livenessScore || 0),
      challenges_passed_json: challengesPassed,
      failure_reason: failureReason || '',
      ip_address: ipAddress,
    });

    if (effectiveOutcome === 'spoof_suspected') {
      await this.store.logSecurityEvent({
        user_id: userId,
        device_id: deviceId,
        event_type: 'FACE_SPOOF_ATTACK_DETECTED',
        severity: 'critical',
        ip_address: ipAddress,
        details_json: { livenessScore, similarityScore, failureReason },
      });
      throw new ForbiddenError(
        failureReason || 'Spoof attempt suspected (flat printout/screen replay). Fallback to OTP or admin review.',
        'SPOOF_DETECTED',
        { outcome: effectiveOutcome, attemptId: attemptRow.id }
      );
    }

    if (effectiveOutcome !== 'passed') {
      throw new ForbiddenError(
        failureReason || `Face verification did not pass (${effectiveOutcome}).`,
        effectiveOutcome === 'mismatch' ? 'BIOMETRIC_MISMATCH' : 'FACE_VERIFICATION_FAILED',
        { outcome: effectiveOutcome, attemptId: attemptRow.id }
      );
    }

    await this.store.updateProfile(userId, {
      face_last_verified_at: new Date().toISOString(),
    });

    return {
      verified: true,
      attemptId: attemptRow.id,
      similarityScore: Number(similarityScore),
      livenessScore: Number(livenessScore),
      prototypeMode: true,
    };
  }

  async getStatus(userId) {
    const [profile, template, attempts] = await Promise.all([
      this.store.getProfileById(userId),
      this.store.getFaceTemplateForUser(userId),
      this.store.listFaceVerificationAttempts({ userId, limit: 10 }),
    ]);

    return {
      enrolled: Boolean(profile?.face_enrolled && template?.is_active),
      consentGranted: Boolean(profile?.face_consent_granted || profile?.face_consent_at),
      consentVersion: profile?.face_consent_version || null,
      modelVersion: template?.model_version || null,
      livenessModelVersion: template?.liveness_model_version || null,
      enrolledAt: profile?.face_enrolled_at || null,
      prototypeMode: true,
      commercialProductionApproved: false,
      recentAttempts: attempts.map((a) => ({
        id: a.id,
        attemptType: a.attempt_type,
        outcome: a.outcome,
        similarityScore: Number(a.similarity_score || 0),
        livenessScore: Number(a.liveness_score || 0),
        createdAt: a.created_at,
      })),
    };
  }

  async deleteTemplate({ userId, deviceId = null, ipAddress = null }) {
    await this.store.deleteFaceTemplateForUser(userId, 'student_requested_deletion');
    await this.store.updateProfile(userId, {
      face_enrolled: false,
      face_enrolled_at: null,
      face_consent_granted: false,
      face_consent_at: null,
      face_consent_version: null,
    });
    await this.store.logSecurityEvent({
      user_id: userId,
      device_id: deviceId,
      event_type: 'FACE_TEMPLATE_DELETED',
      severity: 'info',
      ip_address: ipAddress,
    });
    return { deleted: true, enrolled: false };
  }
}
