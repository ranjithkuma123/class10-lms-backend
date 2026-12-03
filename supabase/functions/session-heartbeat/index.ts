import {
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  hashDeviceIdentifierHex,
  isServerConfigError,
  jsonResponse,
  requireAuthenticatedStudent,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const sessionId = String(body?.sessionId || '').trim();
  const deviceId = String(body?.deviceId || req.headers.get('x-device-id') || '').trim();
  const keyFingerprint = String(body?.publicKeyFingerprint || req.headers.get('x-device-key-fingerprint') || '').trim();

  if (!deviceId) {
    return errorResponse('X-Device-Id header is required.', 'DEVICE_HEADER_REQUIRED', 400);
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

  let query = admin
    .from('user_sessions')
    .select('*, user_devices!inner(id, device_id_hash, public_key_fingerprint, keystore_backed, is_active)')
    .eq('user_id', auth.user.id)
    .eq('is_revoked', false);

  if (sessionId) query = query.eq('id', sessionId);
  const { data: session } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();

  if (!session) {
    return errorResponse('Active session has been logged out or revoked.', 'SESSION_REVOKED', 401);
  }
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    return errorResponse('Session expired.', 'SESSION_EXPIRED', 401);
  }
  if (!session.user_devices?.is_active) {
    return errorResponse('Registered device was revoked.', 'DEVICE_REVOKED', 401);
  }
  if (session.user_devices.device_id_hash !== deviceIdHash) {
    return errorResponse('Session belongs to another bound device.', 'DEVICE_SESSION_MISMATCH', 401);
  }
  const requiresHardwareKey = Boolean(
    session.user_devices.keystore_backed && session.user_devices.public_key_fingerprint
  );
  if (
    (requiresHardwareKey && !keyFingerprint) ||
    (session.user_devices.public_key_fingerprint &&
      keyFingerprint &&
      session.user_devices.public_key_fingerprint !== keyFingerprint)
  ) {
    return errorResponse('Hardware key fingerprint mismatch or missing.', 'DEVICE_KEY_MISMATCH', 401);
  }

  // Record IP continuity smoothly without auto-blocking carrier IP changes or hotspots
  const ipChanged = Boolean(session.ip_address && net.ipAddress && session.ip_address !== net.ipAddress);
  const { error: hbErr } = await admin
    .from('user_sessions')
    .update({
      last_activity_at: new Date().toISOString(),
      ...(net.ipAddress ? { ip_address: net.ipAddress } : {}),
      ...(net.networkType !== 'unknown' ? { network_type: net.networkType } : {}),
      ...(ipChanged
        ? {
            ip_change_count: Number(session.ip_change_count || 0) + 1,
            last_ip_changed_at: new Date().toISOString(),
          }
        : {}),
    })
    .eq('id', session.id);

  if (hbErr) {
    return errorResponse('Failed to update active session heartbeat.', 'SESSION_HEARTBEAT_FAILED', 500);
  }

  return jsonResponse({
    success: true,
    data: {
      active: true,
      sessionId: session.id,
      deviceId: session.device_id,
      ipChanged,
    },
  });
});
