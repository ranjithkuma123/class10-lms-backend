import {
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  hashDeviceIdentifierHex,
  isServerConfigError,
  jsonResponse,
  requireAuthenticatedStudent,
  sha256Hex,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const deviceId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
  const keyFingerprint = String(body?.publicKeyFingerprint || req.headers.get('x-device-key-fingerprint') || '').trim();

  if (deviceId.length < 8) {
    return errorResponse('Valid deviceId header or payload is required.', 'DEVICE_HEADER_REQUIRED', 400);
  }

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);
  let deviceIdHash: string;
  try {
    deviceIdHash = await hashDeviceIdentifierHex(deviceId);
  } catch (err) {
    if (isServerConfigError(err)) {
      return errorResponse('Device security secret is not configured safely.', 'SERVER_CONFIG_ERROR', 503);
    }
    throw err;
  }

  const { data: boundDevice } = await admin
    .from('user_devices')
    .select('*')
    .eq('user_id', auth.user.id)
    .eq('device_id_hash', deviceIdHash)
    .eq('is_active', true)
    .maybeSingle();

  if (!boundDevice) {
    return errorResponse(
      'This device is not actively registered on your account.',
      'DEVICE_NOT_REGISTERED',
      403
    );
  }

  const requiresHardwareKey = Boolean(boundDevice.keystore_backed && boundDevice.public_key_fingerprint);
  if (
    (requiresHardwareKey && !keyFingerprint) ||
    (boundDevice.public_key_fingerprint &&
      keyFingerprint &&
      boundDevice.public_key_fingerprint !== keyFingerprint)
  ) {
    await admin.from('security_events').insert({
      user_id: auth.user.id,
      device_id: boundDevice.id,
      event_type: 'SESSION_KEY_FINGERPRINT_MISMATCH',
      severity: 'critical',
      ip_address: net.ipAddress,
    });
    return errorResponse(
      'Hardware key fingerprint mismatch or missing for registered device.',
      'DEVICE_KEY_MISMATCH',
      403
    );
  }

  const jtiBytes = new Uint8Array(16);
  crypto.getRandomValues(jtiBytes);
  const tokenJti = Array.from(jtiBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const refreshHash = await sha256Hex(`${auth.jwt}:${tokenJti}`);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: rpcRows, error: rpcError } = await admin.rpc('rpc_activate_single_session_atomic', {
    p_user_id: auth.user.id,
    p_device_id: boundDevice.id,
    p_token_jti: tokenJti,
    p_refresh_token_hash: refreshHash,
    p_expires_at: expiresAt,
    p_ip_address: net.ipAddress,
    p_user_agent: net.userAgent,
    p_network_type: net.networkType,
    p_country_code: net.countryCode,
    p_supabase_session_id: String(body?.supabaseSessionId || '').trim() || null,
    p_challenge_verified: Boolean(boundDevice.public_key_fingerprint),
  });

  if (rpcError || !rpcRows || !rpcRows.length) {
    return errorResponse(
      `Atomic session activation failed: ${rpcError?.message || 'unknown error'}`,
      'SESSION_ACTIVATE_FAILED',
      500
    );
  }

  const result = rpcRows[0];
  if (result.outcome === 'device_not_active') {
    return errorResponse('Registered device is revoked or inactive.', 'DEVICE_REVOKED', 403);
  }
  if (result.outcome === 'denied_other_device_active') {
    return errorResponse(
      'Another registered device currently holds the single active session.',
      'CONCURRENT_SESSION_DENIED',
      403
    );
  }

  return jsonResponse({
    success: true,
    data: {
      outcome: result.outcome,
      sessionId: result.session_id,
      deviceId: boundDevice.id,
      ipChanged: Boolean(result.ip_changed),
      flaggedSuspicious: Boolean(result.flagged_suspicious),
    },
  });
});
