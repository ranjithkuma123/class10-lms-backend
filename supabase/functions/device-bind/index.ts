import {
  buildDeviceBindPayload,
  computeSpkiFingerprintHex,
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  hashDeviceIdentifierHex,
  isServerConfigError,
  jsonResponse,
  requireAuthenticatedStudent,
  verifyDeviceEcdsaP256Signature,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const challengeNonce = String(body?.challengeNonce ?? '').trim();
  const deviceId = String(body?.deviceId ?? '').trim();
  const publicKeySpki = String(body?.publicKeySpki ?? '').trim();
  const signature = String(body?.signature ?? '').trim();
  const signatureFormat = String(body?.signatureFormat ?? 'auto').trim();

  if (!challengeNonce || deviceId.length < 8 || !publicKeySpki || !signature) {
    return errorResponse(
      'challengeNonce, deviceId, publicKeySpki, and signature are required.',
      'INVALID_BIND_PAYLOAD',
      400
    );
  }

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  const nowIso = new Date().toISOString();
  const { data: challenge } = await admin
    .from('device_challenges')
    .update({ consumed_at: nowIso })
    .eq('challenge_nonce', challengeNonce)
    .eq('user_id', auth.user.id)
    .is('consumed_at', null)
    .select('*')
    .maybeSingle();

  if (!challenge) {
    return errorResponse('Device challenge was not found or already used.', 'CHALLENGE_NOT_FOUND', 400);
  }
  if (new Date(challenge.expires_at).getTime() <= Date.now()) {
    return errorResponse('Device challenge expired. Request a new challenge.', 'CHALLENGE_EXPIRED', 400);
  }

  let publicKeyFingerprint: string;
  try {
    publicKeyFingerprint = await computeSpkiFingerprintHex(publicKeySpki);
  } catch {
    return errorResponse('Malformed ECDSA P-256 SPKI public key.', 'INVALID_PUBLIC_KEY', 400);
  }

  const expectedPayload = buildDeviceBindPayload({
    challengeNonce: challenge.challenge_nonce,
    userId: auth.user.id,
    deviceId,
    publicKeyFingerprint,
  });

  const verification = await verifyDeviceEcdsaP256Signature({
    publicKeySpkiBase64: publicKeySpki,
    payload: expectedPayload,
    signatureBase64: signature,
    signatureFormat,
  });

  if (!verification.valid) {
    await admin.from('security_events').insert({
      user_id: auth.user.id,
      event_type: 'DEVICE_SIGNATURE_INVALID',
      severity: 'high',
      ip_address: net.ipAddress,
      details_json: {
        deviceName: body?.deviceName || 'Android Device',
        publicKeyFingerprint: verification.publicKeyFingerprint,
      },
    });
    return errorResponse('Device cryptographic signature verification failed.', 'INVALID_DEVICE_SIGNATURE', 401);
  }

  let deviceIdHash: string;
  try {
    deviceIdHash = await hashDeviceIdentifierHex(deviceId);
  } catch (err) {
    if (isServerConfigError(err)) {
      return errorResponse('Device security secret is not configured safely.', 'SERVER_CONFIG_ERROR', 503);
    }
    throw err;
  }

  const attestation = ['strongbox', 'tee', 'software_or_unknown', 'web_ephemeral'].includes(
    body?.hardwareAttestationLevel
  )
    ? body.hardwareAttestationLevel
    : 'software_or_unknown';

  const { data: rpcRows, error: rpcError } = await admin.rpc('rpc_register_verified_device_atomic', {
    p_user_id: auth.user.id,
    p_device_id_hash: deviceIdHash,
    p_public_key_spki: publicKeySpki,
    p_public_key_fingerprint: verification.publicKeyFingerprint,
    p_device_name: String(body?.deviceName || 'Android Device').slice(0, 100),
    p_manufacturer: body?.manufacturer ? String(body.manufacturer).slice(0, 80) : null,
    p_os_version: body?.osVersion ? String(body.osVersion).slice(0, 40) : null,
    p_app_version: body?.appVersion ? String(body.appVersion).slice(0, 32) : null,
    p_platform: body?.platform === 'web' ? 'web' : 'android',
    p_keystore_backed: Boolean(body?.keystoreBacked),
    p_hardware_attestation_level: attestation,
    p_ip_address: net.ipAddress,
  });

  if (rpcError || !rpcRows || !rpcRows.length) {
    return errorResponse(
      `Atomic device registration failed: ${rpcError?.message || 'unknown error'}`,
      'DEVICE_BIND_FAILED',
      500
    );
  }

  const result = rpcRows[0];
  if (result.outcome === 'denied_device_bound') {
    return errorResponse(
      `Account is already bound to "${result.bound_device_name}". Request admin device replacement to switch devices.`,
      'DEVICE_LIMIT_REACHED',
      403,
      {
        maxDevices: 1,
        boundDeviceName: result.bound_device_name,
        replacementRequired: true,
      }
    );
  }
  if (result.outcome === 'denied_revoked_device') {
    return errorResponse(
      'This device was previously revoked and cannot self-reactivate. Submit an admin device replacement request.',
      'DEVICE_REVOKED_REPLACEMENT_REQUIRED',
      403,
      {
        boundDeviceName: result.bound_device_name,
        replacementRequired: true,
      }
    );
  }
  if (result.outcome === 'account_disabled') {
    return errorResponse('Student account is suspended or inactive.', 'ACCOUNT_DISABLED', 403);
  }

  return jsonResponse({
    success: true,
    data: {
      outcome: result.outcome,
      device: {
        id: result.device_id,
        deviceName: result.device_name,
        isActive: true,
        keystoreBacked: Boolean(body?.keystoreBacked),
        hardwareAttestationLevel: attestation,
        publicKeyFingerprint: verification.publicKeyFingerprint,
        bindingGeneration: result.binding_generation,
      },
    },
  });
});
