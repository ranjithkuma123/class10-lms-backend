import { createClient } from '@supabase/supabase-js';
import { APP_CONFIG, validateRuntimeConfig } from '../config/env.js';
import { getSecureItem, removeSecureItem, setSecureItem } from './nativeBridge.js';

const capacitorEncryptedStorage = {
  async getItem(key) {
    return getSecureItem(`sb_${key}`);
  },
  async setItem(key, value) {
    await setSecureItem(`sb_${key}`, value);
  },
  async removeItem(key) {
    await removeSecureItem(`sb_${key}`);
  },
};

let cachedClient = null;

/**
 * Direct Supabase client using public ANON key ONLY (never service-role).
 * Session persistence uses Android Keystore EncryptedSharedPreferences via nativeBridge.
 */
export function getSupabaseClient() {
  validateRuntimeConfig();
  if (!APP_CONFIG.isDirectSupabaseEnabled) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabaseAnonKey, {
      auth: {
        storage: capacitorEncryptedStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return cachedClient;
}

export async function invokeSupabaseEdgeFunction(functionName, body = {}, { headers = {} } = {}) {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Direct Supabase mode is not configured.');
  }
  const { data: sessionData } = await client.auth.getSession();
  const token = sessionData?.session?.access_token || '';
  const response = await fetch(`${APP_CONFIG.supabaseUrl}/functions/v1/${functionName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: APP_CONFIG.supabaseAnonKey,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json?.success === false) {
    const err = new Error(json?.error?.message || `Edge Function failed (${response.status})`);
    err.status = response.status;
    err.code = json?.error?.code || 'EDGE_FUNCTION_ERROR';
    err.details = json?.error?.details || null;
    throw err;
  }
  return json.data ?? json;
}
