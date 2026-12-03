import { normalizePhoneToE164 } from '../../utils/phoneE164.js';

/**
 * Documented Indian Telecom Carrier Coverage Matrix for Silent Network Authentication (SNA)
 * / GSMA Open Gateway CAMARA Number Verification.
 *
 * NOTE: No provider supports 100% of Indian subscribers across all network conditions
 * (e.g., BSNL lacks commercial CAMARA/SNA gateway parity; Wi-Fi-only connections cannot
 * carry operator IP/MSISDN enrichment without cellular data routing).
 */
export const INDIAN_CARRIER_SUPPORT_MATRIX = {
  jio: {
    carrier: 'Reliance Jio',
    camaraOpenGateway: true,
    snaSupportedViaAggregators: ['camara_gateway', 'vonage_sna', 'bureau_smv', 'ipification'],
    requiresCellularData: true,
    notes: 'Requires active Jio 4G/5G cellular data session; enterprise onboarding required.',
  },
  airtel: {
    carrier: 'Bharti Airtel',
    camaraOpenGateway: true,
    snaSupportedViaAggregators: ['camara_gateway', 'vonage_sna', 'airtel_iq', 'bureau_smv', 'ipification'],
    requiresCellularData: true,
    notes: 'Requires active Airtel cellular data session; Airtel IQ / Open Gateway commercial approval required.',
  },
  vi: {
    carrier: 'Vodafone Idea (Vi)',
    camaraOpenGateway: true,
    snaSupportedViaAggregators: ['camara_gateway', 'vonage_sna', 'bureau_smv', 'ipification'],
    requiresCellularData: true,
    notes: 'Requires active Vi cellular data session; commercial onboarding required.',
  },
  bsnl: {
    carrier: 'BSNL / MTNL',
    camaraOpenGateway: false,
    snaSupportedViaAggregators: [],
    requiresCellularData: true,
    notes: 'No documented self-serve or standardized CAMARA SNA gateway coverage; must fall back to registered-mobile OTP.',
  },
};

export class SimVerificationProvider {
  constructor({ name, isMock = false } = {}) {
    this.name = name || 'base';
    this.isMock = Boolean(isMock);
  }

  /**
   * Returns provider readiness and commercial/production status.
   */
  isProviderAvailable() {
    return {
      available: false,
      productionReady: false,
      isMock: this.isMock,
      providerName: this.name,
      supportedCarriers: [],
      reason: 'Base SimVerificationProvider is abstract.',
    };
  }

  normalizePhoneNumber(rawPhone) {
    return normalizePhoneToE164(rawPhone);
  }

  async initiateVerification() {
    throw new Error('initiateVerification() must be implemented by SimVerificationProvider subclass');
  }

  async getVerificationStatus() {
    throw new Error('getVerificationStatus() must be implemented by SimVerificationProvider subclass');
  }

  verifyCallback() {
    throw new Error('verifyCallback() must be implemented by SimVerificationProvider subclass');
  }
}

export class UnconfiguredSimProvider extends SimVerificationProvider {
  constructor() {
    super({ name: 'none', isMock: false });
  }

  isProviderAvailable() {
    return {
      available: false,
      productionReady: false,
      isMock: false,
      providerName: 'none',
      supportedCarriers: ['Reliance Jio (pending onboarding)', 'Bharti Airtel (pending onboarding)', 'Vi (pending onboarding)'],
      reason:
        'Carrier-backed SIM verification provider is NOT configured (SIM_VERIFICATION_PROVIDER=none). Real SIM verification is NOT PRODUCTION READY.',
    };
  }

  async initiateVerification() {
    return {
      status: 'unavailable',
      providerName: this.name,
      productionReady: false,
      failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
      failureReason:
        'Carrier-backed SIM verification is not configured on this server. Use verified OTP fallback to your registered mobile number.',
    };
  }

  async getVerificationStatus() {
    return {
      status: 'unavailable',
      verified: false,
      productionReady: false,
      failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
    };
  }

  verifyCallback() {
    return {
      valid: false,
      verified: false,
      reason: 'No SIM provider configured.',
    };
  }
}
