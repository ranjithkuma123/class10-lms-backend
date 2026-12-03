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
  const reason = String(body?.reason || '').trim();
  if (reason.length < 5) {
    return errorResponse('Please provide a reason (at least 5 characters) for device replacement.', 'INVALID_REASON', 400);
  }

  const newDeviceId = String(body?.newDeviceId || req.headers.get('x-device-id') || '').trim();
  if (newDeviceId.length < 8) {
    return errorResponse('Valid requesting device identifier is required.', 'INVALID_DEVICE_ID', 400);
  }

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  const { data: pending } = await admin
    .from('device_replacement_requests')
    .select('id')
    .eq('user_id', auth.user.id)
    .eq('status', 'pending')
    .maybeSingle();
  if (pending) {
    return errorResponse(
      'A pending device replacement request already exists for your account.',
      'REPLACEMENT_ALREADY_PENDING',
      409
    );
  }

  const { data: activeDevice } = await admin
    .from('user_devices')
    .select('id, device_name')
    .eq('user_id', auth.user.id)
    .eq('is_active', true)
    .maybeSingle();

  const { data: profile } = await admin
    .from('profiles')
    .select('phone_verified, face_enrolled')
    .eq('id', auth.user.id)
    .maybeSingle();

  let newDeviceIdHash: string;
  try {
    newDeviceIdHash = await hashDeviceIdentifierHex(newDeviceId);
  } catch (err) {
    if (isServerConfigError(err)) {
      return errorResponse('Device security secret is not configured safely.', 'SERVER_CONFIG_ERROR', 503);
    }
    throw err;
  }

  const { data: inserted, error } = await admin
    .from('device_replacement_requests')
    .insert({
      user_id: auth.user.id,
      old_device_id: activeDevice?.id || null,
      new_device_fingerprint: String(body?.publicKeyFingerprint || req.headers.get('x-device-key-fingerprint') || newDeviceIdHash).slice(0, 128),
      new_device_id_hash: newDeviceIdHash,
      new_public_key_spki: body?.publicKeySpki || null,
      new_device_name: String(body?.newDeviceName || 'Android Device').slice(0, 100),
      new_manufacturer: body?.newManufacturer || null,
      new_os_version: body?.newOsVersion || null,
      reason,
      otp_verified: Boolean(profile?.phone_verified),
      face_reverify_required: Boolean(profile?.face_enrolled),
      status: 'pending',
      request_ip: net.ipAddress,
    })
    .select('*')
    .single();

  if (error || !inserted) {
    return errorResponse('Unable to create device replacement request.', 'REPLACEMENT_CREATE_FAILED', 500);
  }

  await admin.from('security_events').insert({
    user_id: auth.user.id,
    device_id: activeDevice?.id || null,
    event_type: 'DEVICE_REPLACEMENT_REQUESTED',
    severity: 'warning',
    ip_address: net.ipAddress,
    details_json: {
      requestId: inserted.id,
      oldDeviceName: activeDevice?.device_name || null,
      newDeviceName: inserted.new_device_name,
      reason,
    },
  });

  return jsonResponse({
    success: true,
    data: { request: inserted },
  }, 201);
});
