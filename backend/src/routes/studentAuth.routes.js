import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { UnauthorizedError } from '../utils/errors.js';
import { assertNoRawBiometricImage } from '../services/faceVerificationService.js';

const deviceSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceName: z.string().min(2).max(100).default('Android Phone'),
  manufacturer: z.string().max(80).optional(),
  osVersion: z.string().max(40).optional(),
  appVersion: z.string().max(32).optional(),
  platform: z.enum(['android', 'web']).default('android'),
  publicKeySpki: z.string().min(40).max(1024).optional(),
  publicKeyFingerprint: z.string().regex(/^[a-fA-F0-9]{64}$/).optional(),
  keystoreBacked: z.boolean().optional(),
  hardwareAttestationLevel: z
    .enum(['strongbox', 'tee', 'software_or_unknown', 'web_ephemeral'])
    .optional(),
});

const studentLoginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(150).optional(),
    email: z.string().trim().min(3).max(150).optional(),
    password: z.string().min(1, 'Password is required'),
    device: deviceSchema,
  })
  .refine((d) => Boolean(d.identifier || d.email), {
    message: 'Registration number, email, or username is required.',
    path: ['identifier'],
  });

const simInitiateSchema = z.object({
  carrierName: z.string().max(80).optional().default(''),
  networkType: z.enum(['cellular', 'wifi', 'ethernet', 'none', 'unknown']).optional().default('unknown'),
  simState: z.enum(['present', 'absent', 'removed', 'unknown']).optional().default('present'),
  simSlotCount: z.number().int().min(0).max(4).optional(),
  isRoaming: z.boolean().optional(),
  mockScenario: z.string().max(60).optional(),
  mockVerifiedPhone: z.string().max(24).optional(),
});

const simVerifySchema = z.object({
  mode: z.enum(['carrier_sna', 'otp_fallback_send', 'otp_fallback_verify']).optional().default('carrier_sna'),
  attemptId: z.string().uuid().optional(),
  accessCode: z.string().max(512).optional().nullable(),
  otp: z.string().trim().regex(/^[0-9]{6}$/).optional(),
});

const faceVerifySchema = z.object({
  challengeNonce: z.string().min(16).max(128).optional().nullable(),
  outcome: z.string().max(40),
  similarityScore: z.number().min(0).max(1).optional().default(0),
  livenessScore: z.number().min(0).max(1).optional().default(0),
  challengesPassed: z.array(z.string()).optional().default([]),
  failureReason: z.string().max(300).optional().default(''),
});

const deviceChallengeSchema = z.object({
  publicKeyFingerprint: z.string().regex(/^[a-fA-F0-9]{64}$/).optional().nullable(),
});

const deviceVerifySchema = z.object({
  device: deviceSchema,
  deviceChallengeNonce: z.string().min(16).max(256).optional().nullable(),
  signature: z.string().min(32).max(512).optional().nullable(),
  signatureFormat: z.enum(['auto', 'der', 'ieee-p1363']).optional().default('auto'),
});

const completeLoginSchema = z.object({
  device: deviceSchema,
});

const recoverySchema = z.object({
  action: z.enum(['send_otp', 'submit']).optional().default('submit'),
  recoveryType: z
    .enum([
      'face_camera_unavailable',
      'face_appearance_changed',
      'face_permission_denied',
      'face_liveness_failed',
      'device_damaged',
      'sim_carrier_unsupported',
    ])
    .optional(),
  reason: z.string().trim().max(500).optional(),
  otpCode: z.string().trim().regex(/^[0-9]{6}$/).optional(),
});

export function createLoginChallengeMiddleware({ store, loginChallengeService }) {
  return async function requireLoginChallenge(req, _res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const token =
        String(req.get('x-login-challenge-token') || '').trim() ||
        bearerToken ||
        String(req.body?.loginChallengeToken || '').trim();

      const headerDeviceId = String(req.get('x-device-id') || '').trim();
      const bodyDeviceId = String(req.body?.device?.deviceId || '').trim();
      if (headerDeviceId && bodyDeviceId && headerDeviceId !== bodyDeviceId) {
        throw new UnauthorizedError(
          'Device identifier in request body does not match X-Device-Id header.',
          'CHALLENGE_DEVICE_MISMATCH'
        );
      }

      const headerFingerprint = String(req.get('x-device-key-fingerprint') || '').trim();
      const bodyFingerprint = String(req.body?.device?.publicKeyFingerprint || '').trim();
      if (headerFingerprint && bodyFingerprint && headerFingerprint !== bodyFingerprint) {
        throw new UnauthorizedError(
          'Device Keystore fingerprint in request body does not match header.',
          'CHALLENGE_DEVICE_KEY_MISMATCH'
        );
      }

      const rawDeviceId = headerDeviceId || bodyDeviceId || null;
      const deviceKeyFingerprint = headerFingerprint || bodyFingerprint || null;

      const challenge = await loginChallengeService.verifyChallengeToken({
        token,
        rawDeviceId,
        deviceKeyFingerprint,
      });

      const user = await store.getProfileById(challenge.user_id);
      if (!user || user.is_active === false) {
        throw new UnauthorizedError('Student account is unavailable.', 'ACCOUNT_DISABLED');
      }

      req.loginChallenge = challenge;
      req.loginUser = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createStudentAuthRoutes({
  store,
  studentLoginService,
  simVerificationService,
  faceAuthenticationService,
  deviceBindingService,
  loginChallengeService,
  authLimiter,
}) {
  const router = Router();
  const requireLoginChallenge = createLoginChallengeMiddleware({ store, loginChallengeService });

  // Screen 1: Verify Registration Number / Email / Username + Password -> issue restricted challenge
  router.post(
    '/login',
    authLimiter,
    validate({ body: studentLoginSchema }),
    async (req, res, next) => {
      try {
        const result = await studentLoginService.startLogin({
          identifier: req.body.identifier || req.body.email,
          password: req.body.password,
          device: req.body.device,
          ipAddress: req.ip,
        });
        res.status(200).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Live pre-auth verification status
  router.get('/verification-status', requireLoginChallenge, async (req, res, next) => {
    try {
      const status = await studentLoginService.getVerificationStatus({
        user: req.loginUser,
        challenge: req.loginChallenge,
      });
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  });

  // Screen 2A: Initiate Carrier SIM-to-Registered-Mobile verification
  router.post(
    '/sim/initiate',
    requireLoginChallenge,
    authLimiter,
    validate({ body: simInitiateSchema }),
    async (req, res, next) => {
      try {
        const result = await simVerificationService.initiateVerification({
          user: req.loginUser,
          challenge: req.loginChallenge,
          deviceContext: req.body,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Screen 2B: Verify SIM status or verified OTP fallback to registered number
  router.post(
    '/sim/verify',
    requireLoginChallenge,
    authLimiter,
    validate({ body: simVerifySchema }),
    async (req, res, next) => {
      try {
        if (req.body.mode === 'otp_fallback_send') {
          const otpSend = await simVerificationService.sendRegisteredOtpFallback({
            user: req.loginUser,
            challenge: req.loginChallenge,
            ipAddress: req.ip,
          });
          return res.json({ success: true, data: otpSend });
        }
        if (req.body.mode === 'otp_fallback_verify') {
          const otpVerify = await simVerificationService.verifyRegisteredOtpFallback({
            user: req.loginUser,
            challenge: req.loginChallenge,
            otp: req.body.otp,
            ipAddress: req.ip,
          });
          return res.json({ success: true, data: otpVerify });
        }

        const result = await simVerificationService.verifyStatus({
          user: req.loginUser,
          challenge: req.loginChallenge,
          attemptId: req.body.attemptId,
          accessCode: req.body.accessCode || null,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Server-to-server signed provider callback for carrier SNA
  router.post('/sim/callback', authLimiter, async (req, res, next) => {
    try {
      const result = await simVerificationService.verifyCallback({
        rawBody: req.rawBody || JSON.stringify(req.body || {}),
        headers: req.headers,
        payload: req.body || {},
        ipAddress: req.ip,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  });

  // Screen 3A: Issue randomized face liveness challenge during login
  router.post(
    '/face/challenge',
    requireLoginChallenge,
    authLimiter,
    async (req, res, next) => {
      try {
        const result = await faceAuthenticationService.issueLoginFaceChallenge({
          user: req.loginUser,
          challenge: req.loginChallenge,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Screen 3B: Verify face liveness & on-device match evidence
  router.post(
    '/face/verify',
    requireLoginChallenge,
    authLimiter,
    async (req, res, next) => {
      try {
        assertNoRawBiometricImage(req.body);
        const parsed = faceVerifySchema.parse(req.body || {});
        const result = await faceAuthenticationService.verifyLoginFace({
          user: req.loginUser,
          challenge: req.loginChallenge,
          payload: parsed,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Screen 4A: Issue cryptographic device challenge during login
  router.post(
    '/device/challenge',
    requireLoginChallenge,
    authLimiter,
    validate({ body: deviceChallengeSchema }),
    async (req, res, next) => {
      try {
        const result = await deviceBindingService.issueLoginDeviceChallenge({
          userId: req.loginUser.id,
          publicKeyFingerprint: req.body.publicKeyFingerprint || null,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Screen 4B: Verify registered device & Keystore ECDSA signature
  router.post(
    '/device/verify',
    requireLoginChallenge,
    authLimiter,
    validate({ body: deviceVerifySchema }),
    async (req, res, next) => {
      try {
        const result = await deviceBindingService.verifyDeviceForLogin({
          user: req.loginUser,
          challenge: req.loginChallenge,
          device: req.body.device,
          deviceChallengeNonce: req.body.deviceChallengeNonce || null,
          signature: req.body.signature || null,
          signatureFormat: req.body.signatureFormat || 'auto',
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Screen 6: Complete login ONLY after all mandatory verification gates pass -> issue Express JWT
  router.post(
    '/complete',
    requireLoginChallenge,
    authLimiter,
    validate({ body: completeLoginSchema }),
    async (req, res, next) => {
      try {
        const result = await studentLoginService.completeLogin({
          user: req.loginUser,
          challenge: req.loginChallenge,
          device: req.body.device,
          ipAddress: req.ip,
          userAgent: req.get('user-agent') || null,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  // Verified Identity Recovery endpoint (requires OTP to registered number)
  router.post(
    '/recovery',
    requireLoginChallenge,
    authLimiter,
    validate({ body: recoverySchema }),
    async (req, res, next) => {
      try {
        if (req.body.action === 'send_otp') {
          const sent = await simVerificationService.sendRegisteredOtpFallback({
            user: req.loginUser,
            challenge: req.loginChallenge,
            ipAddress: req.ip,
          });
          return res.json({ success: true, data: sent });
        }
        const result = await studentLoginService.submitRecovery({
          user: req.loginUser,
          challenge: req.loginChallenge,
          recoveryType: req.body.recoveryType,
          reason: req.body.reason,
          otpCode: req.body.otpCode,
          ipAddress: req.ip,
        });
        res.status(201).json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
