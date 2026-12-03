import crypto from 'node:crypto';
import { SimVerificationProvider } from './SimVerificationProvider.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';

/**
 * GSMA Open Gateway / CAMARA Number Verification Adapter.
 * Supports Jio, Airtel, and Vi when connected via an approved Indian Open Gateway
 * aggregator or direct telco OAuth2/OIDC credentials.
 *
 * Requires environment variables:
 *   CAMARA_API_BASE_URL, CAMARA_CLIENT_ID, CAMARA_CLIENT_SECRET, CAMARA_WEBHOOK_SECRET
 */
export class CamaraGatewaySimProvider extends SimVerificationProvider {
  constructor({ config = {}, fetchImpl = globalThis.fetch } = {}) {
    super({ name: 'camara_gateway', isMock: false });
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  _hasCredentials() {
    return Boolean(
      String(this.config.CAMARA_API_BASE_URL || '').trim() &&
        String(this.config.CAMARA_CLIENT_ID || '').trim() &&
        String(this.config.CAMARA_CLIENT_SECRET || '').trim() &&
        String(this.config.CAMARA_WEBHOOK_SECRET || '').trim()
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
        ? 'CAMARA / GSMA Open Gateway Number Verification configured.'
        : 'CAMARA_API_BASE_URL, CAMARA_CLIENT_ID, CAMARA_CLIENT_SECRET, and CAMARA_WEBHOOK_SECRET are required.',
    };
  }

  async _fetchAccessToken() {
    const tokenUrl =
      String(this.config.CAMARA_TOKEN_URL || '').trim() ||
      `${String(this.config.CAMARA_API_BASE_URL).replace(/\/+$/, '')}/oauth2/token`;
    const basic = Buffer.from(
      `${this.config.CAMARA_CLIENT_ID}:${this.config.CAMARA_CLIENT_SECRET}`
    ).toString('base64');
    const res = await this.fetchImpl(tokenUrl, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope: 'dpv:FraudPreventionAndDetection number-verification:verify',
      }).toString(),
    });
    if (!res.ok) {
      throw new Error(`CAMARA token endpoint failed (${res.status})`);
    }
    const json = await res.json();
    if (!json?.access_token) {
      throw new Error('CAMARA token response missing access_token');
    }
    return json.access_token;
  }

  async initiateVerification({ attemptId, phoneE164, callbackUrl, stateNonce }) {
    if (!this._hasCredentials()) {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
        failureReason: 'CAMARA Open Gateway credentials are not configured.',
      };
    }

    const normalized = this.normalizePhoneNumber(phoneE164);
    const baseUrl = String(this.config.CAMARA_API_BASE_URL).replace(/\/+$/, '');
    const authUrl = `${baseUrl}/oauth2/authorize`;
    const providerReference = `camara_${attemptId}`;

    // Build standard OIDC / CAMARA redirect URL for the Android cellular-pinned HTTP client
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.config.CAMARA_CLIENT_ID,
      scope: 'openid dpv:FraudPreventionAndDetection number-verification:verify',
      redirect_uri: callbackUrl || '',
      state: stateNonce,
      nonce: stateNonce,
      login_hint: normalized,
    });

    return {
      status: 'pending',
      providerName: this.name,
      productionReady: true,
      providerReference,
      verificationUrl: `${authUrl}?${params.toString()}`,
      requiresCellularData: true,
    };
  }

  async getVerificationStatus({ providerReference, accessCode = null, phoneE164 }) {
    if (!this._hasCredentials()) {
      return {
        status: 'unavailable',
        verified: false,
        failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
      };
    }
    if (!accessCode) {
      return {
        status: 'pending',
        verified: false,
        providerReference,
      };
    }

    const normalized = this.normalizePhoneNumber(phoneE164);
    const accessToken = await this._fetchAccessToken();
    const verifyUrl =
      String(this.config.CAMARA_VERIFY_URL || '').trim() ||
      `${String(this.config.CAMARA_API_BASE_URL).replace(/\/+$/, '')}/number-verification/v0/verify`;

    const res = await this.fetchImpl(verifyUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        phoneNumber: normalized,
      }),
    });
    if (!res.ok) {
      return {
        status: res.status >= 500 ? 'unavailable' : 'failed',
        verified: false,
        providerReference,
        failureCode: res.status >= 500 ? 'PROVIDER_DOWNTIME' : 'INVALID_PROVIDER_RESPONSE',
      };
    }

    const json = await res.json();
    const devicePhoneNumberVerified = json?.devicePhoneNumberVerified === true;
    return {
      status: devicePhoneNumberVerified ? 'verified' : 'mismatch',
      verified: devicePhoneNumberVerified,
      verifiedPhoneE164: devicePhoneNumberVerified ? normalized : null,
      providerReference,
      carrierName: json?.carrierName || null,
    };
  }

  verifyCallback({ rawBody, headers = {}, payload = {}, expectedNonce }) {
    const secret = String(this.config.CAMARA_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      return { valid: false, verified: false, reason: 'CAMARA_WEBHOOK_SECRET not configured' };
    }
    const sigHeader = String(
      headers['x-camara-signature'] || headers['x-hub-signature-256'] || ''
    )
      .replace(/^sha256=/i, '')
      .trim()
      .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(sigHeader)) {
      return { valid: false, verified: false, reason: 'Missing or malformed provider HMAC signature' };
    }

    const bodyStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(payload || {});
    const expectedSig = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
    if (!timingSafeEqualHex(sigHeader, expectedSig)) {
      return { valid: false, verified: false, reason: 'Provider signature verification failed' };
    }

    if (expectedNonce && payload?.state && payload.state !== expectedNonce) {
      return { valid: false, verified: false, reason: 'Callback state nonce mismatch' };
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
      failureReason: match ? '' : payload?.failureReason || 'Carrier did not confirm registered number.',
    };
  }
}
