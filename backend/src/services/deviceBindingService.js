import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import {
  buildDeviceBindPayload,
  computePublicKeyFingerprint,
  verifyDeviceEcdsaSignature,
} from '../utils/deviceCrypto.js';

export class DeviceBindingService {
  constructor({ store, deviceService, loginChallengeService, identityAuditService, config }) {
    this.store = store;
    this.deviceService = deviceService;
    this.loginChallengeService = loginChallengeService;
    this.identityAuditService = identityAuditService;
    this.config = config;
  }

  async issueLoginDeviceChallenge({ userId, publicKeyFingerprint = null, ipAddress = null }) {
    return this.deviceService.createDeviceChallenge({
      userId,
      purpose: 'login_verify',
      publicKeyFingerprint,
      ipAddress,
    });
  }

  /**
   * Verifies device eligibility & Keystore ECDSA P-256 signature during pre-auth login.
   * Enforces ONE ACTIVE DEVICE PER STUDENT and rejects revoked/cloned devices.
   */
  async verifyDeviceForLogin({
    user,
    challenge,
    device,
    deviceChallengeNonce = null,
    signature = null,
    signatureFormat = 'auto',
    ipAddress = null,
  }) {
    const rawDeviceId = String(device?.deviceId || '').trim();
    if (rawDeviceId.length < 8) {
      throw new ForbiddenError('Valid Android device identifier is required.', 'DEVICE_ID_REQUIRED');
    }

    if (this.loginChallengeService.hashDeviceId(rawDeviceId) !== challenge.device_id_hash) {
      throw new ForbiddenError(
        'Device identifier does not match the active login verification challenge.',
        'CHALLENGE_DEVICE_MISMATCH'
      );
    }

    const deviceIdHash = this.deviceService.hashDeviceId(rawDeviceId);
    const existing = await this.store.getDeviceByUserAndHash(user.id, deviceIdHash);

    let resolvedFingerprint = device?.publicKeyFingerprint || null;
    if (device?.publicKeySpki) {
      resolvedFingerprint = computePublicKeyFingerprint(device.publicKeySpki);
    }

    // 1. Revoked device cannot self-reactivate
    if (existing && !existing.is_active) {
      await this.store.updateLoginChallenge(challenge.id, { device_status: 'blocked_revoked' });
      await this.identityAuditService.record({
        userId: user.id,
        loginChallengeId: challenge.id,
        deviceKeyFingerprint: resolvedFingerprint,
        eventType: 'LOGIN_DEVICE_REVOKED_BLOCKED',
        stage: 'device',
        outcome: 'blocked',
        reasonCode: 'DEVICE_REVOKED_REPLACEMENT_REQUIRED',
        ipAddress,
        metadata: { deviceName: existing.device_name },
      });
      throw new ForbiddenError(
        'This device was previously revoked and cannot self-reactivate. Submit an admin device replacement request.',
        'DEVICE_REVOKED_REPLACEMENT_REQUIRED',
        { existingDeviceId: existing.id, deviceName: existing.device_name, replacementRequired: true }
      );
    }

    // 2. Clone / Keystore key mismatch detection
    if (
      existing &&
      existing.is_active &&
      existing.public_key_fingerprint &&
      resolvedFingerprint &&
      existing.public_key_fingerprint !== resolvedFingerprint
    ) {
      await this.store.updateLoginChallenge(challenge.id, { device_status: 'failed' });
      await this.identityAuditService.record({
        userId: user.id,
        loginChallengeId: challenge.id,
        deviceKeyFingerprint: resolvedFingerprint,
        eventType: 'LOGIN_DEVICE_KEY_MISMATCH',
        stage: 'device',
        outcome: 'blocked',
        reasonCode: 'DEVICE_KEY_MISMATCH',
        ipAddress,
      });
      throw new ForbiddenError(
        'Hardware Keystore identity does not match the registered device.',
        'DEVICE_KEY_MISMATCH'
      );
    }

    // 3. Enforce MAX_DEVICES_PER_STUDENT = 1 before allowing login on a new device
    if (!existing) {
      const activeDevices = await this.store.listUserDevices(user.id, { activeOnly: true });
      if (activeDevices.length >= this.config.MAX_DEVICES_PER_STUDENT) {
        const primary = activeDevices[0];
        await this.store.updateLoginChallenge(challenge.id, { device_status: 'blocked_limit' });
        await this.identityAuditService.record({
          userId: user.id,
          loginChallengeId: challenge.id,
          deviceKeyFingerprint: resolvedFingerprint,
          eventType: 'LOGIN_SECOND_DEVICE_BLOCKED',
          stage: 'device',
          outcome: 'blocked',
          reasonCode: 'DEVICE_LIMIT_REACHED',
          ipAddress,
          metadata: { boundDeviceName: primary?.device_name || null },
        });
        throw new ForbiddenError(
          `This account is already locked to "${primary?.device_name || 'your registered Android device'}". Only 1 active device is allowed. Request admin device replacement to switch phones.`,
          'DEVICE_LIMIT_REACHED',
          {
            maxDevices: this.config.MAX_DEVICES_PER_STUDENT,
            boundDeviceName: primary?.device_name || null,
            replacementRequired: true,
          }
        );
      }
    }

    // 4. Optional/Required cryptographic ECDSA challenge-response when Keystore key + signature provided
    let signatureVerified = false;
    if (deviceChallengeNonce && signature && device?.publicKeySpki) {
      const dChal = await this.store.getDeviceChallengeByNonce(String(deviceChallengeNonce).trim());
      if (!dChal || dChal.user_id !== user.id) {
        throw new UnauthorizedError('Device verification challenge not found.', 'CHALLENGE_NOT_FOUND');
      }
      if (dChal.consumed_at) {
        throw new UnauthorizedError('Device verification challenge already used.', 'CHALLENGE_ALREADY_USED');
      }
      if (new Date(dChal.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError('Device verification challenge expired.', 'CHALLENGE_EXPIRED');
      }
      const consumed = await this.store.consumeDeviceChallenge(dChal.id);
      if (!consumed) {
        throw new UnauthorizedError('Device verification challenge replay rejected.', 'CHALLENGE_ALREADY_USED');
      }

      const expectedPayload = buildDeviceBindPayload({
        challengeNonce: dChal.challenge_nonce,
        userId: user.id,
        deviceId: rawDeviceId,
        publicKeyFingerprint: resolvedFingerprint,
      });
      const ok = verifyDeviceEcdsaSignature({
        publicKeySpkiBase64: device.publicKeySpki,
        payload: expectedPayload,
        signatureBase64: signature,
        signatureFormat,
      });
      if (!ok) {
        await this.store.updateLoginChallenge(challenge.id, { device_status: 'failed' });
        throw new UnauthorizedError('Device ECDSA challenge-response signature invalid.', 'INVALID_DEVICE_SIGNATURE');
      }
      signatureVerified = true;
    } else if (
      (existing?.keystore_backed && existing?.public_key_spki) ||
      (device?.keystoreBacked && device?.publicKeySpki)
    ) {
      await this.store.updateLoginChallenge(challenge.id, { device_status: 'failed' });
      throw new UnauthorizedError(
        'Cryptographic ECDSA signature and challenge nonce are required for Keystore-bound device verification.',
        'INVALID_DEVICE_SIGNATURE'
      );
    }

    const nowIso = new Date().toISOString();
    const assertion = await this.loginChallengeService.issueAssertion({
      userId: user.id,
      loginChallengeId: challenge.id,
      verificationType: 'device_ecdsa',
      deviceKeyFingerprint: resolvedFingerprint || challenge.device_key_fingerprint,
      ttlSeconds: 600,
    });

    await this.store.updateLoginChallenge(challenge.id, {
      device_status: 'verified',
      device_verified_at: nowIso,
      device_key_fingerprint: resolvedFingerprint || challenge.device_key_fingerprint,
    });

    await this.identityAuditService.record({
      userId: user.id,
      loginChallengeId: challenge.id,
      deviceKeyFingerprint: resolvedFingerprint,
      eventType: 'LOGIN_DEVICE_VERIFIED',
      stage: 'device',
      outcome: 'success',
      ipAddress,
      metadata: {
        deviceName: existing?.device_name || device?.deviceName || 'Android Device',
        signatureVerified,
        keystoreBacked: Boolean(existing?.keystore_backed ?? device?.keystoreBacked),
        hardwareAttestationLevel:
          existing?.hardware_attestation_level || device?.hardwareAttestationLevel || 'software_or_unknown',
      },
    });

    return {
      verified: true,
      assertionId: assertion.id,
      signatureVerified,
      deviceName: existing?.device_name || device?.deviceName || 'Android Device',
      keystoreBacked: Boolean(existing?.keystore_backed ?? device?.keystoreBacked),
      hardwareAttestationLevel:
        existing?.hardware_attestation_level || device?.hardwareAttestationLevel || 'software_or_unknown',
      publicKeyFingerprint: resolvedFingerprint,
      policy: 'MAX_1_DEVICE_PER_STUDENT',
    };
  }
}
