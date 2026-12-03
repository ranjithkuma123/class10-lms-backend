import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { formatStudentProfileDto } from '../services/authService.js';
import { assertNoRawBiometricImage } from '../services/faceVerificationService.js';

const challengeBodySchema = z.object({
  attemptType: z.enum(['enrollment', 'login_verify', 'device_replacement']).optional().default('login_verify'),
});

const enrollBodySchema = z.object({
  challengeNonce: z.string().min(16).max(128),
  consentGranted: z.boolean(),
  consentVersion: z.string().max(40).optional().default('face_proto_v1'),
  encryptedTemplateB64: z.string().max(16384).optional().default(''),
  templateSha256: z.string().max(64).optional().default(''),
  modelVersion: z.string().max(80).optional().default('mlkit_geometric_prototype_v1'),
  livenessModelVersion: z.string().max(80).optional().default('passive_yuv_and_active_pose_v1'),
  qualityScore: z.number().min(0).max(1).optional().default(0),
  livenessScore: z.number().min(0).max(1).optional().default(0),
  sampleCount: z.number().int().min(1).max(30).optional().default(3),
  challengesPassed: z.array(z.string()).optional().default([]),
  outcome: z.string().max(40).optional().default('passed'),
  failureReason: z.string().max(300).optional().default(''),
});

const verifyBodySchema = z.object({
  challengeNonce: z.string().min(16).max(128).optional().nullable(),
  attemptType: z.enum(['enrollment', 'login_verify', 'device_replacement']).optional().default('login_verify'),
  outcome: z.string().max(40),
  similarityScore: z.number().min(0).max(1).optional().default(0),
  livenessScore: z.number().min(0).max(1).optional().default(0),
  challengesPassed: z.array(z.string()).optional().default([]),
  failureReason: z.string().max(300).optional().default(''),
});

export function createFaceRoutes({ faceVerificationService, requireAuth, authLimiter }) {
  const router = Router();

  router.get('/status', requireAuth, async (req, res, next) => {
    try {
      const data = await faceVerificationService.getStatus(req.user.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/challenge',
    requireAuth,
    authLimiter,
    validate({ body: challengeBodySchema }),
    async (req, res, next) => {
      try {
        const data = faceVerificationService.issueChallenge({
          userId: req.user.id,
          attemptType: req.body.attemptType,
        });
        res.json({ success: true, data });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/enroll',
    requireAuth,
    authLimiter,
    async (req, res, next) => {
      try {
        assertNoRawBiometricImage(req.body);
        const parsed = enrollBodySchema.parse(req.body || {});
        const result = await faceVerificationService.enrollTemplate({
          userId: req.user.id,
          deviceId: req.device?.id || null,
          ...parsed,
          ipAddress: req.ip,
        });
        res.json({
          success: true,
          data: {
            enrolled: result.enrolled,
            prototypeMode: result.prototypeMode,
            templateId: result.templateId,
            faceEnrolledAt: result.faceEnrolledAt,
            user: formatStudentProfileDto(result.profile),
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/verify',
    requireAuth,
    authLimiter,
    async (req, res, next) => {
      try {
        assertNoRawBiometricImage(req.body);
        const parsed = verifyBodySchema.parse(req.body || {});
        const result = await faceVerificationService.verifyAttempt({
          userId: req.user.id,
          deviceId: req.device?.id || null,
          sessionId: req.session?.id || null,
          ...parsed,
          ipAddress: req.ip,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  router.delete('/template', requireAuth, async (req, res, next) => {
    try {
      const result = await faceVerificationService.deleteTemplate({
        userId: req.user.id,
        deviceId: req.device?.id || null,
        ipAddress: req.ip,
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
