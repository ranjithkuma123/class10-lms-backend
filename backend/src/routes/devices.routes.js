import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { ForbiddenError } from '../utils/errors.js';
import { ALLOWED_NETWORK_EVENT_KINDS, ALLOWED_NETWORK_TYPES } from '../utils/networkEvents.js';

const registerDeviceSchema = z.object({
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

const challengeSchema = z.object({
  purpose: z
    .enum(['first_bind', 'login_verify', 'device_replace', 'offline_attest'])
    .optional()
    .default('first_bind'),
  publicKeyFingerprint: z.string().regex(/^[a-fA-F0-9]{64}$/).optional().nullable(),
});

const bindDeviceSchema = z.object({
  challengeNonce: z.string().min(16).max(256),
  deviceId: z.string().min(8).max(128),
  publicKeySpki: z.string().min(40).max(1024),
  signature: z.string().min(32).max(512),
  signatureFormat: z.enum(['auto', 'der', 'ieee-p1363']).optional().default('auto'),
  deviceName: z.string().min(2).max(100).default('Android Phone'),
  manufacturer: z.string().max(80).optional().nullable(),
  osVersion: z.string().max(40).optional().nullable(),
  appVersion: z.string().max(32).optional().nullable(),
  platform: z.enum(['android', 'web']).optional().default('android'),
  keystoreBacked: z.boolean().optional().default(false),
  hardwareAttestationLevel: z
    .enum(['strongbox', 'tee', 'software_or_unknown', 'web_ephemeral'])
    .optional()
    .default('software_or_unknown'),
});

const deviceIdParamSchema = z.object({
  deviceId: z.string().uuid('Valid device UUID required'),
});

const replacementRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(500),
  newDeviceId: z.string().min(8).max(128).optional(),
  newDeviceName: z.string().max(100).optional(),
  newManufacturer: z.string().max(80).optional().nullable(),
  newOsVersion: z.string().max(40).optional().nullable(),
  publicKeySpki: z.string().max(1024).optional().nullable(),
  publicKeyFingerprint: z.string().max(128).optional().nullable(),
});

const networkLogSchema = z.object({
  eventKind: z.enum(ALLOWED_NETWORK_EVENT_KINDS).optional().default('ip_change'),
  networkType: z.enum(ALLOWED_NETWORK_TYPES).optional().default('unknown'),
  countryCode: z.string().max(8).optional().nullable(),
});

export function createDeviceRoutes({
  deviceService,
  deviceReplacementService = null,
  requireAuth,
}) {
  const router = Router();

  router.get('/', requireAuth, async (req, res, next) => {
    try {
      const devices = await deviceService.listDevices(req.user.id);
      res.json({
        success: true,
        data: {
          devices,
          currentDeviceId: req.device?.id || null,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/challenge',
    requireAuth,
    validate({ body: challengeSchema }),
    async (req, res, next) => {
      try {
        const challenge = await deviceService.createDeviceChallenge({
          userId: req.user.id,
          purpose: req.body.purpose,
          publicKeyFingerprint: req.body.publicKeyFingerprint || null,
          ipAddress: req.ip,
        });
        res.status(200).json({ success: true, data: challenge });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/bind',
    requireAuth,
    validate({ body: bindDeviceSchema }),
    async (req, res, next) => {
      try {
        const result = await deviceService.bindVerifiedDevice({
          userId: req.user.id,
          challengeNonce: req.body.challengeNonce,
          rawDeviceId: req.body.deviceId,
          publicKeySpki: req.body.publicKeySpki,
          signature: req.body.signature,
          signatureFormat: req.body.signatureFormat,
          deviceName: req.body.deviceName,
          manufacturer: req.body.manufacturer ?? null,
          osVersion: req.body.osVersion ?? null,
          appVersion: req.body.appVersion ?? null,
          platform: req.body.platform,
          keystoreBacked: req.body.keystoreBacked,
          hardwareAttestationLevel: req.body.hardwareAttestationLevel,
          ipAddress: req.ip,
        });
        res.status(200).json({
          success: true,
          data: {
            outcome: result.outcome,
            device: {
              id: result.device.id,
              deviceName: result.device.device_name,
              isActive: result.device.is_active,
              keystoreBacked: Boolean(result.device.keystore_backed),
              hardwareAttestationLevel: result.device.hardware_attestation_level,
              publicKeyFingerprint: result.device.public_key_fingerprint,
              bindingGeneration: result.device.binding_generation || 1,
              lastSeenAt: result.device.last_seen_at,
            },
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/register',
    requireAuth,
    validate({ body: registerDeviceSchema }),
    async (req, res, next) => {
      try {
        const device = await deviceService.registerOrTouchDevice({
          userId: req.user.id,
          rawDeviceId: req.body.deviceId,
          deviceName: req.body.deviceName,
          manufacturer: req.body.manufacturer,
          osVersion: req.body.osVersion,
          appVersion: req.body.appVersion,
          platform: req.body.platform,
          publicKeySpki: req.body.publicKeySpki,
          publicKeyFingerprint: req.body.publicKeyFingerprint,
          keystoreBacked: req.body.keystoreBacked,
          hardwareAttestationLevel: req.body.hardwareAttestationLevel,
          ipAddress: req.ip,
        });
        res.status(200).json({
          success: true,
          data: {
            device: {
              id: device.id,
              deviceName: device.device_name,
              isActive: device.is_active,
              keystoreBacked: Boolean(device.keystore_backed),
              hardwareAttestationLevel: device.hardware_attestation_level,
              publicKeyFingerprint: device.public_key_fingerprint || null,
              lastSeenAt: device.last_seen_at,
            },
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Student self-revocation is disabled to prevent trivial single-device sharing bypass.
  router.delete(
    '/:deviceId',
    requireAuth,
    validate({ params: deviceIdParamSchema }),
    async (req, res, next) => {
      try {
        await deviceService.store.logSecurityEvent({
          user_id: req.user.id,
          device_id: req.params.deviceId,
          event_type: 'STUDENT_SELF_REVOKE_ATTEMPT_BLOCKED',
          severity: 'warning',
          ip_address: req.ip,
        });
        throw new ForbiddenError(
          'Self-revoking registered devices is disabled to prevent account sharing. Request a device change from Security Settings.',
          'DEVICE_SELF_REVOKE_DISABLED',
          { replacementRequired: true }
        );
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/replacement-requests', requireAuth, async (req, res, next) => {
    try {
      const requests = deviceReplacementService
        ? await deviceReplacementService.listForStudent(req.user.id)
        : [];
      res.json({ success: true, data: { requests } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/replacement-requests',
    requireAuth,
    validate({ body: replacementRequestSchema }),
    async (req, res, next) => {
      try {
        if (!deviceReplacementService) {
          throw new ForbiddenError('Device replacement service unavailable');
        }
        const requestRow = await deviceReplacementService.submitStudentRequest({
          user: req.user,
          rawNewDeviceId: req.body.newDeviceId || req.get('x-device-id'),
          newDeviceName: req.body.newDeviceName || 'Android Device',
          newManufacturer: req.body.newManufacturer || null,
          newOsVersion: req.body.newOsVersion || null,
          publicKeySpki: req.body.publicKeySpki || null,
          publicKeyFingerprint:
            req.body.publicKeyFingerprint || req.get('x-device-key-fingerprint') || null,
          reason: req.body.reason,
          ipAddress: req.ip,
        });
        res.status(201).json({ success: true, data: { request: requestRow } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/network-log',
    requireAuth,
    validate({ body: networkLogSchema }),
    async (req, res, next) => {
      try {
        if (!deviceReplacementService) {
          return res.json({ success: true, data: { logged: false } });
        }
        const result = await deviceReplacementService.logNetworkTelemetry({
          userId: req.user.id,
          deviceId: req.device?.id || null,
          sessionId: req.session?.id || null,
          eventKind: req.body.eventKind,
          ipAddress: req.ip,
          countryCode: req.body.countryCode || req.get('cf-ipcountry') || null,
          networkType: req.body.networkType,
        });
        res.json({ success: true, data: result });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
