const SENSITIVE_META_KEYS = new Set([
  'otp',
  'code',
  'password',
  'accesstoken',
  'refreshtoken',
  'token',
  'secret',
  'encryptedtemplateb64',
  'template',
  'image',
  'photo',
  'rawimage',
  'framebase64',
  'bitmap',
  'selfie',
  'providerrawresponse',
]);

function sanitizeMetadata(meta = {}) {
  if (!meta || typeof meta !== 'object') return {};
  const clean = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_META_KEYS.has(k.toLowerCase())) continue;
    clean[k] = v;
  }
  return clean;
}

export class IdentityAuditService {
  constructor({ store }) {
    this.store = store;
  }

  async record({
    userId = null,
    loginChallengeId = null,
    deviceKeyFingerprint = null,
    eventType,
    stage,
    outcome,
    reasonCode = null,
    ipAddress = null,
    metadata = {},
  }) {
    const safeMeta = sanitizeMetadata(metadata);
    if (typeof this.store.logIdentityAuditEvent === 'function') {
      await this.store.logIdentityAuditEvent({
        user_id: userId,
        login_challenge_id: loginChallengeId,
        device_key_fingerprint: deviceKeyFingerprint,
        event_type: eventType,
        stage,
        outcome,
        reason_code: reasonCode,
        ip_address: ipAddress,
        metadata_json: safeMeta,
      });
    }

    if (outcome === 'blocked' || outcome === 'failure') {
      await this.store.logSecurityEvent({
        user_id: userId,
        device_id: null,
        event_type: eventType,
        severity: outcome === 'blocked' ? 'critical' : 'warning',
        ip_address: ipAddress,
        details_json: {
          stage,
          reasonCode,
          loginChallengeId,
          ...safeMeta,
        },
      });
    }
  }
}
