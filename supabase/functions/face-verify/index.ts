import {
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  jsonResponse,
  requireAuthenticatedStudent,
} from '../_shared/security.ts';

const FORBIDDEN_IMAGE_FIELDS = [
  'image',
  'photo',
  'rawImage',
  'frameBase64',
  'jpeg',
  'png',
  'bitmap',
  'selfie',
];

const ALLOWED_OUTCOMES = new Set([
  'passed',
  'mismatch',
  'liveness_failed',
  'poor_lighting',
  'multiple_faces',
  'camera_unavailable',
  'permission_denied',
  'spoof_suspected',
  'unsupported_device',
]);

const FACE_CHALLENGE_POOL = [
  'LOOK_LEFT',
  'LOOK_RIGHT',
  'BLINK_BOTH_EYES',
  'SMILE',
  'LOOK_UP_SLIGHTLY',
];

function issueRandomFaceSteps(): string[] {
  const pool = [...FACE_CHALLENGE_POOL];
  const rand = new Uint32Array(pool.length);
  crypto.getRandomValues(rand);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));

  for (const field of FORBIDDEN_IMAGE_FIELDS) {
    if (body?.[field] !== undefined && body[field] !== null && body[field] !== '') {
      return errorResponse(
        `Raw biometric image field '${field}' is forbidden. Process face vectors on-device only.`,
        'RAW_BIOMETRIC_IMAGE_FORBIDDEN',
        400
      );
    }
  }

  const action = String(body?.action || 'verify').trim(); // 'challenge' | 'enroll' | 'verify' | 'delete'
  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  if (action === 'challenge') {
    const attemptType = ['enrollment', 'login_verify', 'device_replacement'].includes(body?.attemptType)
      ? body.attemptType
      : 'login_verify';
    const steps = issueRandomFaceSteps();
    const nonceBytes = new Uint8Array(24);
    crypto.getRandomValues(nonceBytes);
    const challengeNonce = Array.from(nonceBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const expiresAt = new Date(Date.now() + 90 * 1000).toISOString();
    const dbPurpose = attemptType === 'device_replacement' ? 'device_replace' : 'login_verify';

    const { error: chErr } = await admin.from('device_challenges').insert({
      user_id: auth.user.id,
      challenge_nonce: challengeNonce,
      purpose: dbPurpose,
      expires_at: expiresAt,
      request_ip: net.ipAddress,
    });
    if (chErr) {
      return errorResponse('Unable to issue face liveness challenge.', 'FACE_CHALLENGE_FAILED', 500);
    }

    return jsonResponse({
      success: true,
      data: {
        challengeNonce,
        attemptType,
        steps,
        expiresAt,
        prototypeMode: true,
        commercialProductionApproved: false,
      },
    });
  }

  // Validate active bound device for this authenticated student (prevents spoofed/foreign deviceId)
  const { data: activeDevice } = await admin
    .from('user_devices')
    .select('id')
    .eq('user_id', auth.user.id)
    .eq('is_active', true)
    .maybeSingle();

  const requestedDeviceId = typeof body?.deviceId === 'string' && body.deviceId.trim() ? body.deviceId.trim() : null;
  if (requestedDeviceId && (!activeDevice || activeDevice.id !== requestedDeviceId)) {
    return errorResponse('Face verification device does not match registered active device.', 'DEVICE_NOT_REGISTERED', 403);
  }
  const resolvedDeviceId = activeDevice?.id || null;

  if (action === 'delete') {
    const { error: delTplErr } = await admin
      .from('student_face_templates')
      .update({
        is_active: false,
        revoked_at: new Date().toISOString(),
        revoked_reason: 'student_requested_deletion',
      })
      .eq('user_id', auth.user.id);
    if (delTplErr) {
      return errorResponse('Failed to delete biometric template.', 'FACE_DELETE_FAILED', 500);
    }
    const { error: delProfErr } = await admin
      .from('profiles')
      .update({
        face_enrolled: false,
        face_enrolled_at: null,
        face_consent_granted: false,
        face_consent_at: null,
        face_consent_version: null,
      })
      .eq('id', auth.user.id);
    if (delProfErr) {
      return errorResponse('Failed to clear biometric profile status.', 'FACE_DELETE_FAILED', 500);
    }
    return jsonResponse({ success: true, data: { deleted: true, enrolled: false } });
  }

  const outcome = String(body?.outcome || 'liveness_failed').trim();
  if (!ALLOWED_OUTCOMES.has(outcome)) {
    return errorResponse('Invalid face verification outcome.', 'INVALID_FACE_OUTCOME', 400);
  }

  const similarityScore = Math.max(0, Math.min(1, Number(body?.similarityScore || 0)));
  const livenessScore = Math.max(0, Math.min(1, Number(body?.livenessScore || 0)));
  const challengesPassed = Array.isArray(body?.challengesPassed) ? body.challengesPassed : [];
  const attemptType = action === 'enroll' ? 'enrollment' : 'login_verify';

  if (action === 'enroll' && body?.consentGranted !== true) {
    return errorResponse(
      'Explicit student consent is required before face prototype enrollment.',
      'FACE_CONSENT_REQUIRED',
      403
    );
  }

  const challengeNonce = String(body?.challengeNonce || '').trim();
  if (outcome === 'passed') {
    if (!challengeNonce) {
      return errorResponse('Fresh face liveness challengeNonce is required.', 'FACE_CHALLENGE_REQUIRED', 400);
    }
    const nowChallengeIso = new Date().toISOString();
    const { data: consumedChallenge } = await admin
      .from('device_challenges')
      .update({ consumed_at: nowChallengeIso })
      .eq('challenge_nonce', challengeNonce)
      .eq('user_id', auth.user.id)
      .is('consumed_at', null)
      .select('id, expires_at')
      .maybeSingle();

    if (!consumedChallenge) {
      return errorResponse('Face liveness challenge was not found or already used.', 'FACE_CHALLENGE_ALREADY_USED', 400);
    }
    if (new Date(consumedChallenge.expires_at).getTime() <= Date.now()) {
      return errorResponse('Face liveness challenge expired. Please retry.', 'FACE_CHALLENGE_EXPIRED', 400);
    }

    if (action === 'verify') {
      const { data: enrolledTpl } = await admin
        .from('student_face_templates')
        .select('id, is_active')
        .eq('user_id', auth.user.id)
        .eq('is_active', true)
        .maybeSingle();
      if (!enrolledTpl) {
        return errorResponse('No active enrolled face template found.', 'FACE_NOT_ENROLLED', 409);
      }
    }
  }

  const effectiveOutcome =
    outcome === 'passed' && livenessScore < 0.65
      ? 'liveness_failed'
      : outcome === 'passed' && action === 'verify' && similarityScore < 0.78
        ? 'mismatch'
        : outcome;

  await admin.from('face_verification_attempts').insert({
    user_id: auth.user.id,
    device_id: resolvedDeviceId,
    session_id: null,
    attempt_type: attemptType,
    outcome: effectiveOutcome,
    similarity_score: similarityScore,
    liveness_score: livenessScore,
    challenges_passed_json: challengesPassed,
    failure_reason: String(body?.failureReason || '').slice(0, 300),
    ip_address: net.ipAddress,
  });

  if (effectiveOutcome === 'spoof_suspected') {
    await admin.from('security_events').insert({
      user_id: auth.user.id,
      device_id: resolvedDeviceId,
      event_type: 'FACE_SPOOF_ATTACK_DETECTED',
      severity: 'high',
      ip_address: net.ipAddress,
      details_json: { similarityScore, livenessScore, prototypeMode: true },
    });
    return errorResponse(
      'Spoof attempt suspected. Use live well-lit verification or fallback to OTP.',
      'SPOOF_DETECTED',
      403
    );
  }

  if (effectiveOutcome !== 'passed') {
    return errorResponse(
      String(body?.failureReason || `Face check failed (${effectiveOutcome}).`),
      effectiveOutcome === 'mismatch' ? 'BIOMETRIC_MISMATCH' : 'FACE_VERIFICATION_FAILED',
      403
    );
  }

  const nowIso = new Date().toISOString();
  if (action === 'enroll') {
    const encryptedB64 = String(body?.encryptedTemplateB64 || '').trim();
    const sha256 = String(body?.templateSha256 || '').trim().toLowerCase();
    if (!encryptedB64 || !/^[a-f0-9]{64}$/.test(sha256)) {
      return errorResponse('Encrypted template payload & SHA-256 required.', 'INVALID_TEMPLATE', 400);
    }
    const { error: tplErr } = await admin.from('student_face_templates').upsert(
      {
        user_id: auth.user.id,
        device_id: resolvedDeviceId,
        model_version: String(body?.modelVersion || 'mlkit_geometric_prototype_v1'),
        liveness_model_version: String(body?.livenessModelVersion || 'passive_yuv_and_active_pose_v1'),
        encrypted_template_b64: encryptedB64,
        template_sha256: sha256,
        quality_score: Number(body?.qualityScore || 0.9),
        liveness_score: livenessScore,
        sample_count: Math.max(1, Number(body?.sampleCount || 3)),
        consent_granted_at: nowIso,
        consent_version: String(body?.consentVersion || 'face_proto_v1'),
        is_active: true,
        revoked_at: null,
        revoked_reason: null,
      },
      { onConflict: 'user_id' }
    );
    if (tplErr) {
      return errorResponse('Failed to save encrypted biometric template.', 'TEMPLATE_SAVE_FAILED', 500);
    }
    const { error: profErr } = await admin
      .from('profiles')
      .update({
        face_enrolled: true,
        face_enrolled_at: nowIso,
        face_consent_granted: true,
        face_consent_at: nowIso,
        face_consent_version: String(body?.consentVersion || 'face_proto_v1'),
      })
      .eq('id', auth.user.id);
    if (profErr) {
      return errorResponse('Failed to update biometric consent status.', 'PROFILE_UPDATE_FAILED', 500);
    }
    return jsonResponse({ success: true, data: { enrolled: true, prototypeMode: true } });
  }

  await admin
    .from('profiles')
    .update({ face_last_verified_at: nowIso })
    .eq('id', auth.user.id);

  return jsonResponse({
    success: true,
    data: {
      verified: true,
      similarityScore,
      livenessScore,
      prototypeMode: true,
    },
  });
});
