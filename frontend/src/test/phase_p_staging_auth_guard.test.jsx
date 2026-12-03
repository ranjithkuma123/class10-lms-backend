import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG, validateRuntimeConfig } from '../config/env.js';

describe('Phase P (BLK-04) — Unified Auth Routing & Staging Environment Guard', () => {
  it('keeps direct Supabase frontend mode disabled by default so student auth stays unified on Express API', () => {
    expect(APP_CONFIG.isDirectSupabaseEnabled).toBe(false);
    expect(() => validateRuntimeConfig()).not.toThrow();

    const stagingExamplePath = path.resolve(process.cwd(), '.env.staging.example');
    const stagingExample = fs.readFileSync(stagingExamplePath, 'utf8');
    // Ensure active uncommented VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are NOT set yet in staging template
    const activeLines = stagingExample
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));

    expect(activeLines.some((l) => l.startsWith('VITE_SUPABASE_URL='))).toBe(false);
    expect(activeLines.some((l) => l.startsWith('VITE_SUPABASE_ANON_KEY='))).toBe(false);
    expect(activeLines.some((l) => l.includes('SERVICE_ROLE'))).toBe(false);
    expect(activeLines.some((l) => l.startsWith('VITE_API_BASE_URL=https://staging-api.class10lms.in/api/v1'))).toBe(true);
  });
});
