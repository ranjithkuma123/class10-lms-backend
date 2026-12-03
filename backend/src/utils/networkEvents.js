/**
 * Canonical network event kinds shared across Migration 012 SQL constraints,
 * Express API routes/services, and Supabase Edge Functions.
 */
export const ALLOWED_NETWORK_EVENT_KINDS = Object.freeze([
  'login',
  'network_change',
  'ip_change',
  'refresh',
  'heartbeat',
  'playback',
  'suspicious_attempt',
]);

export const ALLOWED_NETWORK_EVENT_KIND_SET = new Set(ALLOWED_NETWORK_EVENT_KINDS);

export const ALLOWED_NETWORK_TYPES = Object.freeze([
  'wifi',
  'cellular',
  'ethernet',
  'unknown',
]);

export const ALLOWED_NETWORK_TYPE_SET = new Set(ALLOWED_NETWORK_TYPES);

export function normalizeNetworkType(rawType) {
  const normalized = String(rawType || 'unknown').trim().toLowerCase();
  return ALLOWED_NETWORK_TYPE_SET.has(normalized) ? normalized : 'unknown';
}
