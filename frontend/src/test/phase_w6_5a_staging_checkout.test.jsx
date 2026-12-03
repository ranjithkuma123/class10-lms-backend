import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../config/env.js';
import { lmsApi } from '../services/lmsApi.js';

describe('Phase W6.5A — Frontend Staging Mock Payment Guard', () => {
  it('sets VITE_APP_ENV=staging in .env.staging.example and disables staging mock in non-staging production config', async () => {
    const stagingExamplePath = path.resolve(process.cwd(), '.env.staging.example');
    const stagingExample = fs.readFileSync(stagingExamplePath, 'utf8');
    const activeLines = stagingExample
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));

    expect(activeLines.some((l) => l === 'VITE_APP_ENV=staging')).toBe(true);
    expect(activeLines.some((l) => l.includes('RAZORPAY'))).toBe(false);

    const prevStaging = APP_CONFIG.isStaging;
    const prevDev = APP_CONFIG.isDevelopment;
    try {
      APP_CONFIG.isStaging = false;
      APP_CONFIG.isDevelopment = false;

      await expect(
        lmsApi.completeStagingMockPayment({ orderId: 'order_stg_mock_1234', outcome: 'captured' })
      ).rejects.toThrow(/strictly restricted to staging builds/i);
    } finally {
      APP_CONFIG.isStaging = prevStaging;
      APP_CONFIG.isDevelopment = prevDev;
      vi.restoreAllMocks();
    }
  });
});
