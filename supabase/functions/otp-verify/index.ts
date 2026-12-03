import {
  computeOtpHashHex,
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  isServerConfigError,
  jsonResponse,
  normalizePhoneToE164,
  requireAuthenticatedStudent,
  timingSafeEqualHex,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const otp = String(body?.otp ?? '').trim();
  const purpose = ['signup', 'profile_phone_change', 'device_replacement', 'login_step_up'].includes(body?.purpose)
    ? body.purpose
    : 'signup';

  if (!/^[0-9]{6}$/.test(otp)) {
    return errorResponse('Enter the 6-digit verification code.', 'INVALID_OTP_FORMAT', 400);
  }

  let phoneE164: string;
  try {
    phoneE164 = normalizePhoneToE164(body?.phone);
  } catch (err) {
    return errorResponse((err as Error).message, 'INVALID_MOBILE_NUMBER', 400);
  }

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  const { data: challenge } = await admin
    .from('mobile_verification_otps')
    .select('*')
    .eq('user_id', auth.user.id)
    .eq('phone_e164', phoneE164)
    .eq('purpose', purpose)
    .is('consumed_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!challenge) {
    return errorResponse('No active OTP request found. Request a new code.', 'OTP_NOT_FOUND', 400);
  }
  if (new Date(challenge.expires_at).getTime() <= Date.now()) {
    return errorResponse('This OTP has expired. Please request a fresh code.', 'OTP_EXPIRED', 400);
  }
  if (challenge.attempt_count >= challenge.max_attempts) {
    return errorResponse('Maximum OTP attempts exceeded. Request a new OTP.', 'OTP_ATTEMPTS_EXCEEDED', 429);
  }

  let providedHash: string;
  try {
    providedHash = await computeOtpHashHex({ userId: auth.user.id, phoneE164, otp });
  } catch (err) {
    if (isServerConfigError(err)) {
      return errorResponse('OTP verification secret is not configured safely.', 'SERVER_CONFIG_ERROR', 503);
    }
    throw err;
  }
  if (!timingSafeEqualHex(providedHash, challenge.otp_hash)) {
    const nextAttempts = Number(challenge.attempt_count || 0) + 1;
    await admin
      .from('mobile_verification_otps')
      .update({ attempt_count: nextAttempts })
      .eq('id', challenge.id)
      .lt('attempt_count', challenge.max_attempts);
    await admin.from('security_events').insert({
      user_id: auth.user.id,
      event_type: 'MOBILE_OTP_FAILED',
      severity: 'warning',
      ip_address: net.ipAddress,
      details_json: { attemptCount: nextAttempts, maxAttempts: challenge.max_attempts },
    });
    return errorResponse(
      `Incorrect OTP code. ${Math.max(0, challenge.max_attempts - nextAttempts)} attempt(s) remaining.`,
      'INVALID_OTP_CODE',
      400
    );
  }

  const { data: conflict } = await admin
    .from('profiles')
    .select('id')
    .eq('phone_e164', phoneE164)
    .eq('phone_verified', true)
    .neq('id', auth.user.id)
    .maybeSingle();
  if (conflict) {
    return errorResponse(
      'This mobile number is already verified on another student account.',
      'PHONE_ALREADY_IN_USE',
      409
    );
  }

  const nowIso = new Date().toISOString();
  const { data: consumedOtp, error: consumeErr } = await admin
    .from('mobile_verification_otps')
    .update({ consumed_at: nowIso })
    .eq('id', challenge.id)
    .is('consumed_at', null)
    .select('id')
    .maybeSingle();

  if (consumeErr || !consumedOtp) {
    return errorResponse('This OTP has already been used. Please request a fresh code.', 'OTP_ALREADY_USED', 409);
  }

  const verifMethod = challenge.provider_mode === 'local_test_sandbox' ? 'otp_sandbox' : 'otp_sms';
  const { data: updatedProfile, error: profErr } = await admin
    .from('profiles')
    .update({
      phone: phoneE164,
      phone_e164: phoneE164,
      phone_verified: true,
      phone_verified_at: nowIso,
      phone_verification_method: verifMethod,
    })
    .eq('id', auth.user.id)
    .select('*')
    .single();

  if (profErr || !updatedProfile) {
    if (profErr?.code === '23505') {
      return errorResponse(
        'This mobile number is already verified on another student account.',
        'PHONE_ALREADY_IN_USE',
        409
      );
    }
    return errorResponse('Could not update verification status.', 'PROFILE_UPDATE_FAILED', 500);
  }

  await admin.from('security_events').insert({
    user_id: auth.user.id,
    event_type: 'MOBILE_OTP_VERIFIED',
    severity: 'info',
    ip_address: net.ipAddress,
    details_json: {
      purpose,
      method: verifMethod,
      simPresenceVerified: false,
    },
  });

  return jsonResponse({
    success: true,
    data: {
      verified: true,
      phoneE164,
      phoneVerifiedAt: nowIso,
      verificationMethod: verifMethod,
      simPresenceVerified: false,
    },
  });
});
