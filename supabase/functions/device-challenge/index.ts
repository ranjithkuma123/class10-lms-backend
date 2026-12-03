import {
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  jsonResponse,
  requireAuthenticatedStudent,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const purpose = ['first_bind', 'login_verify', 'device_replace', 'offline_attest'].includes(body?.purpose)
    ? body.purpose
    : 'first_bind';
  const publicKeyFingerprint =
    typeof body?.publicKeyFingerprint === 'string' && /^[a-fA-F0-9]{64}$/.test(body.publicKeyFingerprint)
      ? body.publicKeyFingerprint.toLowerCase()
      : null;

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  const nonceBytes = new Uint8Array(32);
  crypto.getRandomValues(nonceBytes);
  const challengeNonce = Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();

  const { data, error } = await admin
    .from('device_challenges')
    .insert({
      user_id: auth.user.id,
      challenge_nonce: challengeNonce,
      purpose,
      public_key_fingerprint: publicKeyFingerprint,
      expires_at: expiresAt,
      request_ip: net.ipAddress,
    })
    .select('id, challenge_nonce, purpose, expires_at')
    .single();

  if (error || !data) {
    return errorResponse('Unable to issue device cryptographic challenge.', 'CHALLENGE_ISSUE_FAILED', 500);
  }

  return jsonResponse({
    success: true,
    data: {
      challengeId: data.id,
      challengeNonce: data.challenge_nonce,
      purpose: data.purpose,
      expiresAt: data.expires_at,
    },
  });
});
