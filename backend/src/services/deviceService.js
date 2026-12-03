import crypto from 'node:crypto';
import { hmacSha256Hex } from '../utils/crypto.js';
import {
  buildDeviceBindPayload,
  computePublicKeyFingerprint,
  verifyDeviceEcdsaSignature,
} from '../utils/deviceCrypto.js';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../utils/errors.js';

const ALLOWED_ATTESTATION_LEVELS = new Set([
  'strongbox',
  'tee',
  'software_or_unknown',
  'web_ephemeral',
]);

export function sanitizeAttestationLevel(level) {
  return ALLOWED_ATTESTATION_LEVELS.has(level) ? level : 'software_or_unknown';
}

export class DeviceService {
  constructor({ store, config }) {
    this.store = store;
    this.config = config;
  }

  hashDeviceId(rawDeviceId) {
    return hmacSha256Hex(this.config.DEVICE_HASH_SECRET, rawDeviceId.trim(), {
      secretName: 'DEVICE_HASH_SECRET',
      minLength: 32,
    });
  }

  async createDeviceChallenge({ userId, purpose = 'first_bind', publicKeyFingerprint = null, ipAddress = null }) {
    const allowedPurposes = new Set(['first_bind', 'login_verify', 'device_replace', 'offline_attest']);
    if (!allowedPurposes.has(purpose)) {
      throw new ValidationError('Invalid device challenge purpose.');
    }

    const challengeNonce = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();

    const row = await this.store.createDeviceChallenge({
      user_id: userId,
      challenge_nonce: challengeNonce,
      purpose,
      public_key_fingerprint: publicKeyFingerprint || null,
      expires_at: expiresAt,
      request_ip: ipAddress,
    });

    return {
      challengeId: row.id,
      challengeNonce: row.challenge_nonce,
      purpose: row.purpose,
      expiresAt: row.expires_at,
    };
  }

  async bindVerifiedDevice({
    userId,
    challengeNonce,
    rawDeviceId,
    publicKeySpki,
    signature,
    signatureFormat = 'auto',
    deviceName = 'Android Device',
    manufacturer = null,
    osVersion = null,
    appVersion = null,
    platform = 'android',
    keystoreBacked = false,
    hardwareAttestationLevel = 'software_or_unknown',
    ipAddress = null,
  }) {
    if (!challengeNonce || !rawDeviceId || !publicKeySpki || !signature) {
      throw new ValidationError('challengeNonce, deviceId, publicKeySpki, and signature are required.');
    }

    const challenge = await this.store.getDeviceChallengeByNonce(challengeNonce.trim());
    if (!challenge || challenge.user_id !== userId) {
      throw new AppError('Device binding challenge was not found.', 400, 'CHALLENGE_NOT_FOUND');
    }
    if (challenge.consumed_at) {
      throw new AppError('Device binding challenge has already been consumed.', 400, 'CHALLENGE_ALREADY_USED');
    }
    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      throw new AppError('Device binding challenge has expired. Request a new challenge.', 400, 'CHALLENGE_EXPIRED');
    }

    let computedFingerprint;
    try {
      computedFingerprint = computePublicKeyFingerprint(publicKeySpki);
    } catch (err) {
      throw new AppError(err.message || 'Invalid ECDSA P-256 public key SPKI.', 400, 'INVALID_PUBLIC_KEY');
    }

    if (
      challenge.public_key_fingerprint &&
      challenge.public_key_fingerprint !== computedFingerprint
    ) {
      await this.store.logSecurityEvent({
        user_id: userId,
        event_type: 'DEVICE_KEY_CHALLENGE_MISMATCH',
        severity: 'critical',
        ip_address: ipAddress,
        details_json: { expected: challenge.public_key_fingerprint, got: computedFingerprint },
      });
      throw new UnauthorizedError('Public key does not match issued challenge.', 'INVALID_DEVICE_SIGNATURE');
    }

    const consumed = await this.store.consumeDeviceChallenge(challenge.id);
    if (!consumed) {
      throw new AppError('Device binding challenge was already used.', 400, 'CHALLENGE_ALREADY_USED');
    }

    const expectedPayload = buildDeviceBindPayload({
      challengeNonce: challenge.challenge_nonce,
      userId,
      deviceId: rawDeviceId.trim(),
      publicKeyFingerprint: computedFingerprint,
    });

    const sigValid = verifyDeviceEcdsaSignature({
      publicKeySpkiBase64: publicKeySpki,
      payload: expectedPayload,
      signatureBase64: signature,
      signatureFormat,
    });

    if (!sigValid) {
      await this.store.logSecurityEvent({
        user_id: userId,
        event_type: 'DEVICE_SIGNATURE_INVALID',
        severity: 'critical',
        ip_address: ipAddress,
        details_json: {
          deviceName,
          publicKeyFingerprint: computedFingerprint,
        },
      });
      throw new UnauthorizedError('Device cryptographic signature verification failed.', 'INVALID_DEVICE_SIGNATURE');
    }

    const device = await this.registerOrTouchDevice({
      userId,
      rawDeviceId,
      deviceName,
      manufacturer,
      osVersion,
      appVersion,
      platform,
      publicKeySpki,
      publicKeyFingerprint: computedFingerprint,
      keystoreBacked: Boolean(keystoreBacked),
      hardwareAttestationLevel: sanitizeAttestationLevel(hardwareAttestationLevel),
      ipAddress,
    });

    await this.store.logSecurityEvent({
      user_id: userId,
      device_id: device.id,
      event_type: 'DEVICE_CRYPTO_BOUND',
      severity: 'info',
      ip_address: ipAddress,
      details_json: {
        deviceName: device.device_name,
        keystoreBacked: Boolean(keystoreBacked),
        hardwareAttestationLevel: sanitizeAttestationLevel(hardwareAttestationLevel),
        publicKeyFingerprint: computedFingerprint,
      },
    });

    return {
      outcome: 'bound',
      device,
    };
  }

  async registerOrTouchDevice({
    userId,
    rawDeviceId,
    deviceName,
    manufacturer = null,
    osVersion = null,
    appVersion = null,
    platform = 'android',
    publicKeySpki = null,
    publicKeyFingerprint = null,
    keystoreBacked = null,
    hardwareAttestationLevel = null,
    ipAddress = null,
  }) {
    const deviceIdHash = this.hashDeviceId(rawDeviceId);
    const existing = await this.store.getDeviceByUserAndHash(userId, deviceIdHash);
    const nowIso = new Date().toISOString();

    let resolvedFingerprint = publicKeyFingerprint || null;
    if (publicKeySpki) {
      try {
        resolvedFingerprint = computePublicKeyFingerprint(publicKeySpki);
      } catch (err) {
        throw new AppError(err.message || 'Malformed ECDSA SPKI key.', 400, 'INVALID_PUBLIC_KEY');
      }
    }

    if (existing && existing.is_active) {
      // Prevent Android ID cloning: active device bound to a hardware key cannot be touched with a different keypair
      if (
        existing.public_key_fingerprint &&
        resolvedFingerprint &&
        existing.public_key_fingerprint !== resolvedFingerprint
      ) {
        await this.store.logSecurityEvent({
          user_id: userId,
          device_id: existing.id,
          event_type: 'DEVICE_KEY_MISMATCH_CLONE_SUSPECT',
          severity: 'critical',
          ip_address: ipAddress,
          details_json: {
            deviceName,
            boundFingerprint: existing.public_key_fingerprint,
            attemptedFingerprint: resolvedFingerprint,
          },
        });
        throw new ForbiddenError(
          'Hardware Keystore identity does not match the registered device. Possible cloned device identifier.',
          'DEVICE_KEY_MISMATCH'
        );
      }

      const patch = {
        device_name: deviceName || existing.device_name,
        manufacturer: manufacturer ?? existing.manufacturer,
        os_version: osVersion ?? existing.os_version,
        app_version: appVersion ?? existing.app_version,
        last_seen_at: nowIso,
      };

      // Allow seamless first-time cryptographic key upgrade on existing active device
      if (!existing.public_key_fingerprint && publicKeySpki && resolvedFingerprint) {
        patch.public_key_spki = publicKeySpki;
        patch.public_key_fingerprint = resolvedFingerprint;
        patch.key_algorithm = 'ECDSA_P256_SHA256';
        patch.keystore_backed = Boolean(keystoreBacked);
        patch.hardware_attestation_level = sanitizeAttestationLevel(hardwareAttestationLevel);
      }

      return this.store.updateDevice(existing.id, patch);
    }

    // Security requirement: A revoked device MUST NOT self-reactivate; require admin replacement approval
    if (existing && !existing.is_active) {
      await this.store.logSecurityEvent({
        user_id: userId,
        device_id: existing.id,
        event_type: 'REVOKED_DEVICE_REBIND_BLOCKED',
        severity: 'critical',
        ip_address: ipAddress,
        details_json: {
          deviceName: deviceName || existing.device_name,
          revocationReason: existing.revocation_reason || 'revoked',
        },
      });
      throw new ForbiddenError(
        'This device was previously revoked and cannot self-reactivate. Submit an admin device replacement request.',
        'DEVICE_REVOKED_REPLACEMENT_REQUIRED',
        {
          existingDeviceId: existing.id,
          deviceName: existing.device_name,
          replacementRequired: true,
        }
      );
    }

    // Also block identical Keystore public key fingerprint from claiming another slot or impersonation
    const activeDevices = await this.store.listUserDevices(userId, { activeOnly: true });
    if (activeDevices.length >= this.config.MAX_DEVICES_PER_STUDENT) {
      await this.store.logSecurityEvent({
        user_id: userId,
        device_id: null,
        event_type: 'DEVICE_LIMIT_EXCEEDED',
        severity: 'warning',
        ip_address: ipAddress,
        details_json: {
          maxAllowed: this.config.MAX_DEVICES_PER_STUDENT,
          activeDeviceCount: activeDevices.length,
          attemptedDeviceName: deviceName,
        },
      });
      const primary = activeDevices[0];
      throw new ForbiddenError(
        `This account is already locked to "${primary?.device_name || 'your registered Android device'}". Only 1 active device is allowed. Request admin device replacement to switch phones.`,
        'DEVICE_LIMIT_REACHED',
        {
          maxDevices: this.config.MAX_DEVICES_PER_STUDENT,
          boundDeviceName: primary?.device_name || null,
          replacementRequired: true,
          activeDevices: activeDevices.map((d) => ({
            id: d.id,
            deviceName: d.device_name,
            lastSeenAt: d.last_seen_at,
          })),
        }
      );
    }

    const userDevicesAll = await this.store.listUserDevices(userId);
    const maxGen = userDevicesAll.reduce((acc, d) => Math.max(acc, Number(d.binding_generation || 1)), 0);

    return this.store.upsertDevice({
      user_id: userId,
      device_id_hash: deviceIdHash,
      device_name: deviceName || 'Android Device',
      manufacturer,
      os_version: osVersion,
      app_version: appVersion,
      platform,
      public_key_spki: publicKeySpki || null,
      public_key_fingerprint: resolvedFingerprint,
      key_algorithm: 'ECDSA_P256_SHA256',
      keystore_backed: Boolean(keystoreBacked),
      hardware_attestation_level: hardwareAttestationLevel
        ? sanitizeAttestationLevel(hardwareAttestationLevel)
        : platform === 'web'
          ? 'web_ephemeral'
          : 'software_or_unknown',
      binding_generation: maxGen + 1,
      is_active: true,
      registered_at: nowIso,
      last_seen_at: nowIso,
    });
  }

  async listDevices(userId) {
    const devices = await this.store.listUserDevices(userId);
    return devices.map((d) => ({
      id: d.id,
      deviceName: d.device_name,
      manufacturer: d.manufacturer,
      osVersion: d.os_version,
      appVersion: d.app_version,
      platform: d.platform,
      isActive: d.is_active,
      keystoreBacked: Boolean(d.keystore_backed),
      hardwareAttestationLevel: d.hardware_attestation_level || 'software_or_unknown',
      publicKeyFingerprint: d.public_key_fingerprint || null,
      bindingGeneration: d.binding_generation || 1,
      integrityVerdict: d.integrity_verdict,
      registeredAt: d.registered_at,
      lastSeenAt: d.last_seen_at,
      revokedAt: d.revoked_at,
      revocationReason: d.revocation_reason || null,
    }));
  }

  async revokeDevice() {
    throw new ForbiddenError(
      'Students cannot self-revoke registered devices. Submit an Admin Device Replacement Request from Security Settings.',
      'DEVICE_SELF_REVOKE_DISABLED',
      { replacementRequired: true }
    );
  }

  async revokeDeviceByAdmin({
    adminId = null,
    userId,
    deviceId,
    reason = 'admin_revoked',
    ipAddress = null,
  }) {
    const device = await this.store.getDeviceById(deviceId);
    if (!device || device.user_id !== userId) {
      throw new NotFoundError('Device not found', 'DEVICE_NOT_FOUND');
    }

    const nowIso = new Date().toISOString();
    const updated = await this.store.updateDevice(device.id, {
      is_active: false,
      revoked_at: nowIso,
      revoked_by: adminId,
      revocation_reason: reason,
    });
    await this.store.revokeSessionsByDevice(userId, device.id, reason || 'admin_device_revoked');
    await this.store.logSecurityEvent({
      user_id: userId,
      device_id: device.id,
      event_type: 'ADMIN_DEVICE_REVOKED',
      severity: 'critical',
      ip_address: ipAddress,
      details_json: { deviceName: device.device_name, adminId, reason },
    });
    return updated;
  }

  async verifyDeviceActive({
    userId,
    rawDeviceId,
    boundDeviceId = null,
    publicKeyFingerprint = null,
  }) {
    const deviceIdHash = this.hashDeviceId(rawDeviceId);
    const device = await this.store.getDeviceByUserAndHash(userId, deviceIdHash);
    if (!device || !device.is_active) {
      throw new ForbiddenError(
        'This device is not registered or has been revoked.',
        'DEVICE_NOT_REGISTERED'
      );
    }
    if (boundDeviceId && device.id !== boundDeviceId) {
      throw new ForbiddenError(
        'Session token is bound to a different registered device.',
        'DEVICE_MISMATCH'
      );
    }
    if (
      this.config.ENFORCE_STRICT_DEVICE_HEADER &&
      device.keystore_backed &&
      device.public_key_fingerprint &&
      !publicKeyFingerprint
    ) {
      throw new ForbiddenError(
        'Device Keystore public key fingerprint header is required.',
        'DEVICE_KEY_REQUIRED'
      );
    }
    if (
      device.public_key_fingerprint &&
      publicKeyFingerprint &&
      device.public_key_fingerprint !== publicKeyFingerprint
    ) {
      throw new ForbiddenError(
        'Device Keystore public key fingerprint mismatch.',
        'DEVICE_KEY_MISMATCH'
      );
    }
    return device;
  }
}
