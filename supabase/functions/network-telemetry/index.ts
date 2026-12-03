import {
  ALLOWED_NETWORK_EVENT_KINDS,
  corsHeaders,
  createServiceRoleClient,
  errorResponse,
  extractClientNetworkContext,
  jsonResponse,
  requireAuthenticatedStudent,
} from '../_shared/security.ts';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return errorResponse('Method not allowed', 'METHOD_NOT_ALLOWED', 405);

  const auth = await requireAuthenticatedStudent(req);
  if ('error' in auth && auth.error) return auth.error;

  const body = await req.json().catch(() => ({}));
  const rawEventKind = body?.eventKind;
  if (rawEventKind !== undefined && rawEventKind !== null && !ALLOWED_NETWORK_EVENT_KINDS.has(String(rawEventKind))) {
    return errorResponse(
      `Unsupported network telemetry eventKind '${String(rawEventKind).slice(0, 40)}'.`,
      'INVALID_EVENT_KIND',
      400
    );
  }
  const eventKind = rawEventKind ? String(rawEventKind) : 'ip_change';

  const admin = createServiceRoleClient();
  const net = extractClientNetworkContext(req, body?.networkType);

  let verifiedDeviceId: string | null = null;
  if (typeof body?.deviceId === 'string' && UUID_REGEX.test(body.deviceId.trim())) {
    const { data: ownedDevice } = await admin
      .from('user_devices')
      .select('id')
      .eq('id', body.deviceId.trim())
      .eq('user_id', auth.user.id)
      .maybeSingle();
    verifiedDeviceId = ownedDevice?.id || null;
  }

  const windowCutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data: recentLogs, error: recentErr } = await admin
    .from('student_network_logs')
    .select('ip_address, country_code')
    .eq('user_id', auth.user.id)
    .gte('created_at', windowCutoff);

  if (recentErr) {
    console.error('[network-telemetry] Failed querying recent logs:', { code: recentErr.code || 'QUERY_ERROR' });
  }

  const distinctIps = new Set(
    (recentLogs || []).map((r) => r.ip_address).filter(Boolean)
  );
  if (net.ipAddress) distinctIps.add(net.ipAddress);

  const distinctCountries = new Set(
    (recentLogs || []).map((r) => r.country_code).filter(Boolean)
  );
  if (net.countryCode) distinctCountries.add(net.countryCode);

  const prevIp = recentLogs && recentLogs.length > 0 ? recentLogs[0].ip_address : null;

  // Important Policy: NEVER auto-block Wi-Fi / 4G / 5G hotspot switching.
  // Flag only unusually rapid multi-IP/country churn in 30 minutes for admin inspection.
  let isFlagged = false;
  let flagReason: string | null = null;
  if (distinctIps.size >= 5) {
    isFlagged = true;
    flagReason = 'rapid_multi_ip_churn_30m';
  } else if (distinctCountries.size >= 2) {
    isFlagged = true;
    flagReason = 'cross_country_ip_shift_30m';
  }

  const { error: insertErr } = await admin.from('student_network_logs').insert({
    user_id: auth.user.id,
    device_id: verifiedDeviceId,
    session_id: typeof body?.sessionId === 'string' && UUID_REGEX.test(body.sessionId.trim())
      ? body.sessionId.trim()
      : null,
    event_kind: eventKind,
    ip_address: net.ipAddress,
    country_code: net.countryCode,
    network_type: net.networkType,
    previous_ip: prevIp,
    is_flagged: isFlagged,
    flag_reason: flagReason,
  });

  if (insertErr) {
    console.error('[network-telemetry] Database insert failed cleanly:', {
      code: insertErr.code || 'INSERT_ERROR',
      eventKind,
    });
    return errorResponse(
      'Unable to persist network telemetry event safely.',
      'NETWORK_TELEMETRY_FAILED',
      500
    );
  }

  if (isFlagged) {
    const { error: secErr } = await admin.from('security_events').insert({
      user_id: auth.user.id,
      device_id: verifiedDeviceId,
      event_type: 'SUSPICIOUS_IP_CHURN_OBSERVED',
      severity: 'warning',
      ip_address: net.ipAddress,
      details_json: {
        distinctIpCount30m: distinctIps.size,
        countries30m: [...distinctCountries],
        flagReason,
        autoBlocked: false,
      },
    });
    if (secErr) {
      console.error('[network-telemetry] Security event insert warning:', {
        code: secErr.code || 'SECURITY_EVENT_ERROR',
      });
    }
  }

  return jsonResponse({
    success: true,
    data: {
      logged: true,
      eventKind,
      networkType: net.networkType,
      isFlagged,
      autoBlocked: false,
    },
  });
});
