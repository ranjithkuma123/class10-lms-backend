import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { hmacSha256Hex, sha256Hex } from '../utils/crypto.js';
import { AppError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export class LoginChallengeService {
  constructor({ store, config }) {
    this.store = store;
    this.config = config;
  }

  hashDeviceId(rawDeviceId) {
    return hmacSha256Hex(this.config.DEVICE_HASH_SECRET, String(rawDeviceId || '').trim(), {
      secretName: 'DEVICE_HASH_SECRET',
      minLength: 32,
    });
  }

  async createChallenge({
    userId,
    rawDeviceId,
    deviceKeyFingerprint = null,
    simStatus = 'pending',
    faceStatus = 'pending',
    deviceStatus = 'pending',
    subscriptionStatus = 'pending',
    ipAddress = null,
  }) {
    const ttlSeconds = Number(this.config.LOGIN_CHALLENGE_TTL_SECONDS || 600);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const nonce = crypto.randomBytes(24).toString('hex');
    const tokenSecret = crypto.randomBytes(32).toString('hex');
    const deviceIdHash = this.hashDeviceId(rawDeviceId);

    const row = await this.store.createLoginChallenge({
      user_id: userId,
      challenge_token_hash: sha256Hex(tokenSecret),
      nonce,
      device_id_hash: deviceIdHash,
      device_key_fingerprint: deviceKeyFingerprint || null,
      sim_status: simStatus,
      face_status: faceStatus,
      device_status: deviceStatus,
      subscription_status: subscriptionStatus,
      overall_status: 'in_progress',
      request_ip: ipAddress,
      expires_at: expiresAt,
    });

    const loginChallengeToken = jwt.sign(
      {
        sub: userId,
        cid: row.id,
        nonce,
        sec: tokenSecret,
        didh: deviceIdHash,
        dkf: deviceKeyFingerprint || null,
        typ: 'login_challenge',
      },
      this.config.JWT_ACCESS_SECRET,
      { expiresIn: ttlSeconds }
    );

    return {
      challenge: row,
      loginChallengeToken,
      expiresAt,
    };
  }

  async verifyChallengeToken({ token, rawDeviceId = null, deviceKeyFingerprint = null }) {
    if (!token) {
      throw new UnauthorizedError('Login verification challenge token is required.', 'LOGIN_CHALLENGE_REQUIRED');
    }

    let payload;
    try {
      payload = jwt.verify(token, this.config.JWT_ACCESS_SECRET);
    } catch {
      throw new UnauthorizedError('Login verification challenge expired or invalid.', 'LOGIN_CHALLENGE_EXPIRED');
    }

    if (payload.typ !== 'login_challenge' || !payload.cid || !payload.sub || !payload.sec) {
      throw new UnauthorizedError('Invalid pre-authentication challenge token.', 'INVALID_LOGIN_CHALLENGE');
    }

    const challenge = await this.store.getLoginChallengeById(payload.cid);
    if (!challenge || challenge.user_id !== payload.sub) {
      throw new UnauthorizedError('Login challenge not found.', 'LOGIN_CHALLENGE_NOT_FOUND');
    }

    if (challenge.challenge_token_hash !== sha256Hex(payload.sec)) {
      throw new UnauthorizedError('Login challenge token mismatch.', 'INVALID_LOGIN_CHALLENGE');
    }

    if (challenge.consumed_at || challenge.overall_status === 'completed') {
      throw new UnauthorizedError('Login challenge has already been completed.', 'LOGIN_CHALLENGE_ALREADY_USED');
    }

    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      await this.store.updateLoginChallenge(challenge.id, { overall_status: 'expired' });
      throw new UnauthorizedError('Login verification session expired. Please sign in again.', 'LOGIN_CHALLENGE_EXPIRED');
    }

    if (rawDeviceId) {
      const incomingHash = this.hashDeviceId(rawDeviceId);
      if (incomingHash !== challenge.device_id_hash) {
        throw new ForbiddenError(
          'Device identifier changed during verification. Restart login on your registered device.',
          'CHALLENGE_DEVICE_MISMATCH'
        );
      }
    }

    if (
      challenge.device_key_fingerprint &&
      deviceKeyFingerprint &&
      challenge.device_key_fingerprint !== deviceKeyFingerprint
    ) {
      throw new ForbiddenError(
        'Device Keystore fingerprint changed during verification.',
        'CHALLENGE_DEVICE_KEY_MISMATCH'
      );
    }

    return challenge;
  }

  async issueAssertion({
    userId,
    loginChallengeId,
    verificationType,
    deviceKeyFingerprint = null,
    providerReference = null,
    ttlSeconds = 300,
  }) {
    const assertionNonce = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    return this.store.createIdentityAssertion({
      user_id: userId,
      login_challenge_id: loginChallengeId,
      verification_type: verificationType,
      assertion_nonce: assertionNonce,
      device_key_fingerprint: deviceKeyFingerprint || null,
      provider_reference: providerReference || null,
      status: 'issued',
      verified_at: new Date().toISOString(),
      expires_at: expiresAt,
    });
  }

  async validateAndConsumeAssertion({
    assertionId,
    userId,
    loginChallengeId,
    allowedTypes = [],
    deviceKeyFingerprint = null,
  }) {
    const assertion = await this.store.getIdentityAssertionById(assertionId);
    if (!assertion || assertion.user_id !== userId || assertion.login_challenge_id !== loginChallengeId) {
      throw new ForbiddenError('Required verification assertion is missing or bound to another session.', 'ASSERTION_INVALID');
    }
    if (allowedTypes.length > 0 && !allowedTypes.includes(assertion.verification_type)) {
      throw new ForbiddenError('Verification assertion type mismatch.', 'ASSERTION_TYPE_MISMATCH');
    }
    if (assertion.status !== 'issued' || assertion.consumed_at) {
      throw new AppError('Verification assertion has already been used.', 400, 'ASSERTION_REPLAYED');
    }
    if (new Date(assertion.expires_at).getTime() <= Date.now()) {
      throw new AppError('Verification assertion expired. Please re-verify.', 400, 'ASSERTION_EXPIRED');
    }
    if (
      assertion.device_key_fingerprint &&
      deviceKeyFingerprint &&
      assertion.device_key_fingerprint !== deviceKeyFingerprint
    ) {
      throw new ForbiddenError('Verification assertion bound to a different device key.', 'ASSERTION_DEVICE_MISMATCH');
    }
    const consumed = await this.store.consumeIdentityAssertion(assertion.id);
    if (!consumed) {
      throw new AppError('Verification assertion replay rejected.', 400, 'ASSERTION_REPLAYED');
    }
    return consumed;
  }
}
