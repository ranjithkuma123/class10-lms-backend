import crypto from 'node:crypto';
import { SimVerificationProvider } from './SimVerificationProvider.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';

/**
 * Vonage Number Verification (GSMA Open Gateway / CAMARA-backed) Adapter.
 * Requires VONAGE_APPLICATION_ID, VONAGE_API_KEY, VONAGE_API_SECRET, VONAGE_WEBHOOK_SECRET.
 */
export class VonageSnaSimProvider extends SimVerificationProvider {
  constructor({ config = {}, fetchImpl = globalThis.fetch } = {}) {
    super({ name: 'vonage_sna', isMock: false });
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  _hasCredentials() {
    return Boolean(
      String(this.config.VONAGE_APPLICATION_ID || '').trim() &&
        String(this.config.VONAGE_API_KEY || '').trim() &&
        String(this.config.VONAGE_API_SECRET || '').trim() &&
        String(this.config.VONAGE_WEBHOOK_SECRET || '').trim()
    );
  }

  isProviderAvailable() {
    const ready = this._hasCredentials();
    return {
      available: ready,
      productionReady: ready,
      isMock: false,
      providerName: this.name,
      supportedCarriers: ['Reliance Jio', 'Bharti Airtel', 'Vodafone Idea (Vi)'],
      unsupportedCarriers: ['BSNL / MTNL'],
      reason: ready
        ? 'Vonage Number Verification (India Open Gateway) configured.'
        : 'Vonage Network API credentials are not configured.',
    };
  }

  async initiateVerification({ attemptId, phoneE164, callbackUrl, stateNonce }) {
    if (!this._hasCredentials()) {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
        failureReason: 'Vonage Network API credentials are not configured.',
      };
    }

    const normalized = this.normalizePhoneNumber(phoneE164);
    const params = new URLSearchParams({
      client_id: this.config.VONAGE_APPLICATION_ID,
      redirect_uri: callbackUrl || '',
      response_type: 'code',
      scope: 'openid dpv:FraudPreventionAndDetection#number-verification-verify-read',
      state: stateNonce,
      login_hint: normalized,
    });

    return {
      status: 'pending',
      providerName: this.name,
      productionReady: true,
      providerReference: `vonage_${attemptId}`,
      verificationUrl: `https://oidc.idp.vonage.com/oauth2/auth?${params.toString()}`,
      requiresCellularData: true,
    };
  }

  async getVerificationStatus({ providerReference }) {
    if (!this._hasCredentials()) {
      return {
        status: 'unavailable',
        verified: false,
        failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
      };
    }
    return {
      status: 'pending',
      verified: false,
      providerReference,
    };
  }

  verifyCallback({ rawBody, headers = {}, payload = {}, expectedNonce }) {
    const secret = String(this.config.VONAGE_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return { valid: false, verified: false, reason: 'VONAGE_WEBHOOK_SECRET not configured' };
    }
    const sigHeader = String(headers['x-vonage-signature'] || headers['x-hub-signature-256'] || '')
      .replace(/^sha256=/i, '')
      .trim()
      .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(sigHeader)) {
      return { valid: false, verified: false, reason: 'Missing or malformed Vonage callback signature' };
    }
    const bodyStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(payload || {});
    const expectedSig = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
    if (!timingSafeEqualHex(sigHeader, expectedSig)) {
      return { valid: false, verified: false, reason: 'Vonage callback signature mismatch' };
    }
    if (expectedNonce && payload?.state && payload.state !== expectedNonce) {
      return { valid: false, verified: false, reason: 'Vonage callback state mismatch' };
    }
    const verifiedPhone = payload?.phoneNumber ? this.normalizePhoneNumber(payload.phoneNumber) : null;
    const match = payload?.devicePhoneNumberVerified === true;
    return {
      valid: true,
      verified: match,
      verifiedPhoneE164: verifiedPhone,
      providerReference: payload?.providerReference || null,
      carrierName: payload?.carrierName || null,
      failureCode: match ? null : payload?.failureCode || 'SIM_NUMBER_MISMATCH',
      failureReason: match ? '' : payload?.failureReason || 'Vonage carrier verification failed.',
    };
  }
}
