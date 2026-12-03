import {
  computeOtpHashHex,
  corsHeaders,
  createServiceRoleClient,
  dispatchOtpViaConfiguredAdapter,
  errorResponse,
  extractClientNetworkContext,
  generateSixDigitOtp,
  isServerConfigError,
  jsonResponse,
  normalizePhoneToE164,
  requireAuthenticatedStudent,
} from '../_shared/security.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const purpose = ['signup', 'profile_phone_change', 'device_replacement', 'login_step_up'].includes(body?.purpose)
    ? body.purpose
    : 'signup';

  let phoneE164: string;
  try {
    phoneE164 = normalizePhoneToE164(body?.phone);
  } catch (err) {
    return errorResponse((err as Error).message, 'INVALID_MOBILE_NUMBER', 400);
  }

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  // Enforce 1 verified student account per E.164 phone number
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

  // Enforce 30s resend cooldown and max 5 OTP sends per 15 minutes
  const windowCutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data: recentOtps } = await admin
    .from('mobile_verification_otps')
    .select('id, created_at')
    .eq('user_id', auth.user.id)
    .gte('created_at', windowCutoff)
    .order('created_at', { ascending: false });

  const latest = (recentOtps || [])[0];
  if (latest && Date.now() - new Date(latest.created_at).getTime() < 30_000) {
    return errorResponse('Please wait 30 seconds before requesting another OTP.', 'OTP_COOLDOWN_ACTIVE', 429);
  }
  if ((recentOtps || []).length >= 5) {
    return errorResponse('Too many OTP requests. Please try again after 15 minutes.', 'OTP_RATE_LIMITED', 429);
  }

  const otp = generateSixDigitOtp();
  let otpHash: string;
  try {
    otpHash = await computeOtpHashHex({ userId: auth.user.id, phoneE164, otp });
  } catch (err) {
    if (isServerConfigError(err)) {
      return errorResponse('OTP verification secret is not configured safely.', 'SERVER_CONFIG_ERROR', 503);
    }
    throw err;
  }

  let dispatch;
  try {
    dispatch = await dispatchOtpViaConfiguredAdapter({ phoneE164, otp });
  } catch (err) {
    const msg = (err as Error).message || 'OTP delivery unavailable';
    const isMissingConfig = msg.includes('PROVIDER_NOT_CONFIGURED');
    return errorResponse(msg, isMissingConfig ? 'OTP_PROVIDER_NOT_CONFIGURED' : 'OTP_DELIVERY_FAILED', 503);
  }

  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  const { data: inserted, error: insertErr } = await admin
    .from('mobile_verification_otps')
    .insert({
      user_id: auth.user.id,
      phone_e164: phoneE164,
      purpose,
      otp_hash: otpHash,
      provider_mode: dispatch.providerMode,
      expires_at: expiresAt,
      request_ip: net.ipAddress,
    })
    .select('id, expires_at')
    .single();

  if (insertErr || !inserted) {
    return errorResponse('Failed to issue OTP verification challenge.', 'OTP_STORAGE_FAILED', 500);
  }

  await admin.from('security_events').insert({
    user_id: auth.user.id,
    event_type: 'MOBILE_OTP_SENT',
    severity: 'info',
    ip_address: net.ipAddress,
    details_json: {
      purpose,
      providerMode: dispatch.providerMode,
      simPresenceVerified: false,
    },
  });

  return jsonResponse({
    success: true,
    data: {
      challengeId: inserted.id,
      phoneE164,
      expiresAt: inserted.expires_at,
      cooldownSeconds: 30,
      providerMode: dispatch.providerMode,
      simPresenceVerified: false,
      verificationBasis: 'otp_number_possession',
      ...(dispatch.devSandboxOtp ? { devSandboxOtp: dispatch.devSandboxOtp } : {}),
    },
  });
});
