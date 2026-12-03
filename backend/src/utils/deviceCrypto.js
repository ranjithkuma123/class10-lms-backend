import crypto from 'node:crypto';

/**
 * Cryptographic helpers for ECDSA P-256 device binding verification.
 * Supports ASN.1 DER signatures (Android Keystore SHA256withECDSA) and
 * IEEE P1363 64-byte raw signatures (Browser/WebCrypto ECDSA P-256).
 */

export function buildDeviceBindPayload({ challengeNonce, userId, deviceId, publicKeyFingerprint }) {
  return `c10lms:bind:v1:${challengeNonce}:${userId}:${deviceId}:${publicKeyFingerprint}`;
}

export function computePublicKeyFingerprint(publicKeySpkiBase64) {
  if (!publicKeySpkiBase64 || typeof publicKeySpkiBase64 !== 'string') {
    throw new Error('Base64 SPKI public key is required.');
  }
  const derBytes = Buffer.from(publicKeySpkiBase64.trim(), 'base64');
  if (!derBytes.length) {
    throw new Error('Public key SPKI payload is empty or invalid base64.');
  }
  // Validate that bytes parse cleanly as an EC P-256 (prime256v1 / secp256r1) SPKI public key
  const keyObj = crypto.createPublicKey({ key: derBytes, format: 'der', type: 'spki' });
  if (keyObj.asymmetricKeyType !== 'ec') {
    throw new Error('Device public key must be Elliptic Curve (EC P-256).');
  }
  if (keyObj.asymmetricKeyDetails?.namedCurve && keyObj.asymmetricKeyDetails.namedCurve !== 'prime256v1') {
    throw new Error(`Unsupported EC curve '${keyObj.asymmetricKeyDetails.namedCurve}'; expected P-256 (prime256v1).`);
  }
  return crypto.createHash('sha256').update(derBytes).digest('hex');
}

export function verifyDeviceEcdsaSignature({
  publicKeySpkiBase64,
  payload,
  signatureBase64,
  signatureFormat = 'auto',
}) {
  try {
    if (!publicKeySpkiBase64 || !payload || !signatureBase64) return false;
    const spkiBytes = Buffer.from(String(publicKeySpkiBase64).trim(), 'base64');
    const sigBytes = Buffer.from(String(signatureBase64).trim(), 'base64');
    if (!spkiBytes.length || !sigBytes.length) return false;

    const keyObj = crypto.createPublicKey({ key: spkiBytes, format: 'der', type: 'spki' });
    if (keyObj.asymmetricKeyType !== 'ec') return false;
    if (keyObj.asymmetricKeyDetails?.namedCurve && keyObj.asymmetricKeyDetails.namedCurve !== 'prime256v1') {
      return false;
    }

    let dsaEncoding = 'der';
    if (signatureFormat === 'ieee-p1363') {
      dsaEncoding = 'ieee-p1363';
    } else if (signatureFormat === 'der') {
      dsaEncoding = 'der';
    } else if (sigBytes.length === 64 && sigBytes[0] !== 0x30) {
      dsaEncoding = 'ieee-p1363';
    }

    return crypto.verify(
      'sha256',
      Buffer.from(String(payload), 'utf8'),
      { key: keyObj, dsaEncoding },
      sigBytes
    );
  } catch {
    return false;
  }
}
