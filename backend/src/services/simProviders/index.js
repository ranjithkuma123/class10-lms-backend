import { SimVerificationProvider, UnconfiguredSimProvider } from './SimVerificationProvider.js';
import { CamaraGatewaySimProvider } from './CamaraGatewaySimProvider.js';
import { VonageSnaSimProvider } from './VonageSnaSimProvider.js';
import { LocalMockSimProvider } from './LocalMockSimProvider.js';

export function createSimVerificationProvider({ config = {}, fetchImpl = globalThis.fetch } = {}) {
  const mode = String(config.SIM_VERIFICATION_PROVIDER || 'none').trim().toLowerCase();
  if (mode === 'camara_gateway') {
    return new CamaraGatewaySimProvider({ config, fetchImpl });
  }
  if (mode === 'vonage_sna') {
    return new VonageSnaSimProvider({ config, fetchImpl });
  }
  if (mode === 'local_test_mock') {
    return new LocalMockSimProvider({ config });
  }
  return new UnconfiguredSimProvider();
}

export {
  SimVerificationProvider,
  UnconfiguredSimProvider,
  CamaraGatewaySimProvider,
  VonageSnaSimProvider,
  LocalMockSimProvider,
};
