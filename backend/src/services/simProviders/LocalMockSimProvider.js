import crypto from 'node:crypto';
import { SimVerificationProvider } from './SimVerificationProvider.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';

const UNSUPPORTED_CARRIERS = new Set(['bsnl', 'mtnl', 'bsnl_unsupported']);

/**
 * Local Development / Automated Testing Mock SIM SNA Provider.
 * Strictly forbidden in production (`NODE_ENV === 'production'` or `LMS_ENVIRONMENT === 'production'`).
 * Exercises real HMAC-SHA256 callback signing, replay protection, E.164 comparison,
 * and every Indian carrier / network failure mode without touching live telecom networks.
 */
export class LocalMockSimProvider extends SimVerificationProvider {
  constructor({ config = {} } = {}) {
    super({ name: 'local_test_mock', isMock: true });
    this.config = config;
    this._sessions = new Map();
  }

  _assertNotProduction() {
    const lmsEnv = String(this.config.LMS_ENVIRONMENT || this.config.NODE_ENV || '').toLowerCase();
    if (lmsEnv === 'production') {
      throw new Error('LocalMockSimProvider is strictly forbidden in production');
    }
  }

  _getHmacSecret() {
    return (
      String(this.config.SIM_CALLBACK_HMAC_SECRET || '').trim() ||
      String(this.config.JWT_ACCESS_SECRET || '').trim()
    );
  }

  isProviderAvailable() {
    const lmsEnv = String(this.config.LMS_ENVIRONMENT || this.config.NODE_ENV || '').toLowerCase();
    if (lmsEnv === 'production') {
      return {
        available: false,
        productionReady: false,
        isMock: true,
        providerName: this.name,
        reason: 'Mock SIM provider is blocked in production.',
      };
    }
    return {
      available: true,
      productionReady: false,
      isMock: true,
      providerName: this.name,
      supportedCarriers: ['Reliance Jio (Mock)', 'Bharti Airtel (Mock)', 'Vodafone Idea (Mock)'],
      unsupportedCarriers: ['BSNL / MTNL'],
      reason: 'Development/Test Mock SNA Provider active (NOT PRODUCTION READY).',
    };
  }

  signMockCallbackPayload(payload) {
    const bodyStr = JSON.stringify(payload);
    return crypto.createHmac('sha256', this._getHmacSecret()).update(bodyStr).digest('hex');
  }

  async initiateVerification({ attemptId, phoneE164, stateNonce, deviceContext = {} }) {
    this._assertNotProduction();
    const normalized = this.normalizePhoneNumber(phoneE164);
    const providerReference = `mock_sna_${attemptId}`;

    const scenario = String(deviceContext?.mockScenario || '').trim().toLowerCase();
    const carrierName = String(deviceContext?.carrierName || '').trim();
    const networkType = String(deviceContext?.networkType || 'cellular').trim().toLowerCase();
    const simState = String(deviceContext?.simState || 'present').trim().toLowerCase();
    const isRoaming = Boolean(deviceContext?.isRoaming);

    // Pre-flight deterministic failure conditions observed on device/carrier
    if (scenario === 'provider_downtime') {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'PROVIDER_DOWNTIME',
        failureReason: 'Simulated telecom gateway downtime (HTTP 503).',
      };
    }
    if (simState === 'absent' || scenario === 'no_sim') {
      return {
        status: 'failed',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'NO_SIM',
        failureReason: 'No active SIM card detected in device.',
      };
    }
    if (simState === 'removed' || scenario === 'sim_removed') {
      return {
        status: 'failed',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'SIM_REMOVED',
        failureReason: 'SIM card was removed before verification completed.',
      };
    }
    if (networkType === 'wifi' || scenario === 'wifi_only') {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'WIFI_ONLY_CONNECTION',
        failureReason:
          'Carrier SIM verification requires mobile data (4G/5G). Switch to cellular data or use OTP fallback.',
      };
    }
    if (networkType === 'none' || scenario === 'mobile_data_disabled') {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'MOBILE_DATA_UNAVAILABLE',
        failureReason: 'Mobile data is turned off. Enable cellular data or verify via registered OTP.',
      };
    }
    if (UNSUPPORTED_CARRIERS.has(carrierName.toLowerCase()) || scenario === 'unsupported_carrier') {
      return {
        status: 'unavailable',
        providerName: this.name,
        productionReady: false,
        isMock: true,
        providerReference,
        failureCode: 'UNSUPPORTED_CARRIER',
        failureReason:
          'Your telecom carrier does not support Silent Network Authentication. Verify via OTP sent to your registered number.',
      };
    }

    this._sessions.set(providerReference, {
      attemptId,
      registeredPhoneE164: normalized,
      stateNonce,
      carrierName: carrierName || 'Reliance Jio',
      isRoaming,
      simSlotCount: Number(deviceContext?.simSlotCount || 1),
      mockVerifiedPhone: deviceContext?.mockVerifiedPhone || normalized,
      scenario,
    });

    return {
      status: 'pending',
      providerName: this.name,
      productionReady: false,
      isMock: true,
      providerReference,
      stateNonce,
      requiresCellularData: true,
    };
  }

  async getVerificationStatus({ providerReference }) {
    this._assertNotProduction();
    const sess = this._sessions.get(providerReference);
    if (!sess) {
      return {
        status: 'failed',
        verified: false,
        isMock: true,
        failureCode: 'INVALID_PROVIDER_RESPONSE',
        failureReason: 'Unknown mock SIM verification reference.',
      };
    }
    if (sess.scenario === 'sim_mismatch' || sess.scenario === 'sim_changed') {
      return {
        status: 'mismatch',
        verified: false,
        isMock: true,
        providerReference,
        verifiedPhoneE164: '+919000000000',
        carrierName: sess.carrierName,
        failureCode: 'SIM_NUMBER_MISMATCH',
        failureReason: 'Active SIM mobile number does not match the registered LMS number.',
      };
    }
    if (sess.scenario === 'roaming_unavailable') {
      return {
        status: 'unavailable',
        verified: false,
        isMock: true,
        providerReference,
        carrierName: sess.carrierName,
        failureCode: 'ROAMING_UNSUPPORTED',
        failureReason: 'Carrier silent auth unavailable while roaming. Use OTP fallback.',
      };
    }

    const verifiedPhone = this.normalizePhoneNumber(sess.mockVerifiedPhone);
    const matches = verifiedPhone === sess.registeredPhoneE164;
    return {
      status: matches ? 'verified' : 'mismatch',
      verified: matches,
      isMock: true,
      providerReference,
      verifiedPhoneE164: verifiedPhone,
      carrierName: sess.carrierName,
      isRoaming: sess.isRoaming,
      simSlotCount: sess.simSlotCount,
      failureCode: matches ? null : 'SIM_NUMBER_MISMATCH',
      failureReason: matches ? '' : 'Verified SIM number does not match registered LMS mobile number.',
    };
  }

  verifyCallback({ rawBody, headers = {}, payload = {}, expectedNonce }) {
    this._assertNotProduction();
    const secret = this._getHmacSecret();
    const sig = String(headers['x-sim-signature'] || '')
      .trim()
      .toLowerCase();

    if (!/^[a-f0-9]{64}$/.test(sig)) {
      return { valid: false, verified: false, reason: 'Missing or invalid HMAC callback signature' };
    }
    const bodyStr = typeof rawBody === 'string' ? rawBody : JSON.stringify(payload || {});
    const expectedSig = crypto.createHmac('sha256', secret).update(bodyStr).digest('hex');
    if (!timingSafeEqualHex(sig, expectedSig)) {
      return { valid: false, verified: false, reason: 'Callback HMAC signature verification failed' };
    }
    if (expectedNonce && payload?.stateNonce !== expectedNonce) {
      return { valid: false, verified: false, reason: 'Callback stateNonce mismatch' };
    }
    const verifiedPhone = payload?.verifiedPhoneE164
      ? this.normalizePhoneNumber(payload.verifiedPhoneE164)
      : null;

    return {
      valid: true,
      verified: Boolean(payload?.verified === true && verifiedPhone),
      isMock: true,
      verifiedPhoneE164: verifiedPhone,
      providerReference: payload?.providerReference || null,
      carrierName: payload?.carrierName || 'Mock Carrier',
      failureCode: payload?.verified ? null : payload?.failureCode || 'SIM_NUMBER_MISMATCH',
      failureReason: payload?.failureReason || '',
    };
  }
}
