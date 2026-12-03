import jwt from 'jsonwebtoken';
import { hmacSha256Hex } from '../utils/crypto.js';
import { UnauthorizedError } from '../utils/errors.js';

export function createAuthMiddleware({ store, config }) {
  return async function requireAuth(req, _res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing Bearer authentication token', 'MISSING_TOKEN');
      }

      const token = authHeader.slice(7).trim();
      let payload;
      try {
        payload = jwt.verify(token, config.JWT_ACCESS_SECRET);
      } catch {
        throw new UnauthorizedError('Access token is invalid or expired', 'TOKEN_EXPIRED');
      }

      if (payload.typ !== 'access' || !payload.sub || !payload.sid) {
        throw new UnauthorizedError('Malformed access token', 'INVALID_TOKEN');
      }

      const session = await store.getSessionById(payload.sid);
      if (!session || session.user_id !== payload.sub) {
        throw new UnauthorizedError('Session does not exist', 'SESSION_NOT_FOUND');
      }
      if (session.is_revoked) {
        throw new UnauthorizedError('Session has been logged out or revoked', 'SESSION_REVOKED');
      }
      if (new Date(session.expires_at).getTime() <= Date.now()) {
        throw new UnauthorizedError('Session expired. Please log in again.', 'SESSION_EXPIRED');
      }
      if (session.token_jti !== payload.jti) {
        throw new UnauthorizedError(
          'Access token superseded by newer session or refresh rotation',
          'TOKEN_SUPERSEDED'
        );
      }

      // Check bound device is active AND enforce X-Device-Id / Keystore binding on every authenticated API call
      if (session.device_id) {
        if (payload.did && payload.did !== session.device_id) {
          throw new UnauthorizedError('Token device claim does not match active session.', 'DEVICE_SESSION_MISMATCH');
        }

        const device = await store.getDeviceById(session.device_id);
        if (!device || !device.is_active) {
          throw new UnauthorizedError('Registered device was revoked', 'DEVICE_REVOKED');
        }

        const rawHeaderDeviceId = String(req.get('x-device-id') || '').trim();
        const headerKeyFingerprint = String(req.get('x-device-key-fingerprint') || '').trim();

        if (!rawHeaderDeviceId && config.ENFORCE_STRICT_DEVICE_HEADER) {
          await store.logSecurityEvent({
            user_id: payload.sub,
            device_id: device.id,
            event_type: 'DEVICE_HEADER_MISSING',
            severity: 'warning',
            ip_address: req.ip,
          });
          throw new UnauthorizedError(
            'Missing registered X-Device-Id header for protected request.',
            'DEVICE_HEADER_REQUIRED'
          );
        }

        if (rawHeaderDeviceId) {
          const incomingHash = hmacSha256Hex(config.DEVICE_HASH_SECRET, rawHeaderDeviceId, {
            secretName: 'DEVICE_HASH_SECRET',
            minLength: 32,
          });
          if (incomingHash !== device.device_id_hash) {
            await store.logSecurityEvent({
              user_id: payload.sub,
              device_id: device.id,
              event_type: 'SESSION_DEVICE_HEADER_MISMATCH',
              severity: 'critical',
              ip_address: req.ip,
              details_json: {
                sessionId: session.id,
                expectedDeviceId: device.id,
                path: req.originalUrl,
              },
            });
            throw new UnauthorizedError(
              'Access token was presented from an unauthorized or different device.',
              'DEVICE_SESSION_MISMATCH'
            );
          }
        }

        if (
          config.ENFORCE_STRICT_DEVICE_HEADER &&
          device.keystore_backed &&
          device.public_key_fingerprint &&
          !headerKeyFingerprint
        ) {
          await store.logSecurityEvent({
            user_id: payload.sub,
            device_id: device.id,
            event_type: 'DEVICE_KEY_HEADER_MISSING',
            severity: 'critical',
            ip_address: req.ip,
            details_json: { sessionId: session.id, path: req.originalUrl },
          });
          throw new UnauthorizedError(
            'Missing registered X-Device-Key-Fingerprint header for Keystore-bound device.',
            'DEVICE_KEY_REQUIRED'
          );
        }

        if (
          headerKeyFingerprint &&
          device.public_key_fingerprint &&
          headerKeyFingerprint !== device.public_key_fingerprint
        ) {
          await store.logSecurityEvent({
            user_id: payload.sub,
            device_id: device.id,
            event_type: 'SESSION_KEY_FINGERPRINT_MISMATCH',
            severity: 'critical',
            ip_address: req.ip,
            details_json: { sessionId: session.id, path: req.originalUrl },
          });
          throw new UnauthorizedError(
            'Hardware Keystore key fingerprint does not match active session device.',
            'DEVICE_KEY_MISMATCH'
          );
        }

        req.device = device;
      }

      const profile = await store.getProfileById(payload.sub);
      if (!profile || !profile.is_active) {
        throw new UnauthorizedError('Student account is unavailable', 'ACCOUNT_DISABLED');
      }

      req.user = profile;
      req.session = session;
      next();
    } catch (err) {
      next(err);
    }
  };
}
