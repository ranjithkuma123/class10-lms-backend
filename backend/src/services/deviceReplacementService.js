import { hmacSha256Hex } from '../utils/crypto.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../utils/errors.js';
import { ALLOWED_NETWORK_EVENT_KIND_SET, normalizeNetworkType } from '../utils/networkEvents.js';

export class DeviceReplacementService {
  constructor({ store, config, adminAuthService = null }) {
    this.store = store;
    this.config = config;
    this.adminAuthService = adminAuthService;
  }

  async listForStudent(userId) {
    return this.store.listDeviceReplacementRequests({ userId });
  }

  async submitStudentRequest({
    user,
    rawNewDeviceId,
    newDeviceName = 'Android Device',
    newManufacturer = null,
    newOsVersion = null,
    publicKeySpki = null,
    publicKeyFingerprint = null,
    reason,
    ipAddress = null,
  }) {
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 5) {
      throw new ValidationError('Please explain why you need to replace your registered device (at least 5 characters).');
    }
    if (!rawNewDeviceId || String(rawNewDeviceId).trim().length < 8) {
      throw new ValidationError('Valid requesting device identifier is required.');
    }

    const existingList = await this.store.listDeviceReplacementRequests({
      userId: user.id,
      status: 'pending',
    });
    if (existingList.length > 0) {
      throw new ConflictError(
        'A pending device replacement request is already awaiting Admin approval.',
        'REPLACEMENT_ALREADY_PENDING'
      );
    }

    const activeDevices = await this.store.listUserDevices(user.id, { activeOnly: true });
    const currentPrimary = activeDevices[0] || null;
    const newDeviceIdHash = hmacSha256Hex(
      this.config.DEVICE_HASH_SECRET,
      String(rawNewDeviceId).trim(),
      { secretName: 'DEVICE_HASH_SECRET', minLength: 32 }
    );

    const created = await this.store.createDeviceReplacementRequest({
      user_id: user.id,
      old_device_id: currentPrimary?.id || null,
      new_device_fingerprint: publicKeyFingerprint || newDeviceIdHash,
      new_device_id_hash: newDeviceIdHash,
      new_public_key_spki: publicKeySpki || null,
      new_device_name: String(newDeviceName || 'Android Device').slice(0, 100),
      new_manufacturer: newManufacturer,
      new_os_version: newOsVersion,
      reason: cleanReason,
      otp_verified: Boolean(user.phone_verified),
      face_reverify_required: Boolean(user.face_enrolled),
      status: 'pending',
      request_ip: ipAddress,
    });

    await this.store.logSecurityEvent({
      user_id: user.id,
      device_id: currentPrimary?.id || null,
      event_type: 'DEVICE_REPLACEMENT_REQUESTED',
      severity: 'warning',
      ip_address: ipAddress,
      details_json: {
        requestId: created.id,
        oldDeviceName: currentPrimary?.device_name || null,
        newDeviceName: created.new_device_name,
        reason: cleanReason,
      },
    });

    return created;
  }

  async logNetworkTelemetry({
    userId,
    deviceId = null,
    sessionId = null,
    eventKind = 'ip_change',
    ipAddress = null,
    countryCode = null,
    networkType = 'unknown',
  }) {
    if (!ALLOWED_NETWORK_EVENT_KIND_SET.has(eventKind)) {
      throw new ValidationError(`Unsupported network telemetry eventKind '${String(eventKind).slice(0, 40)}'.`);
    }
    const safeNetworkType = normalizeNetworkType(networkType);
    const windowCutoff = Date.now() - 30 * 60 * 1000;
    let recent = [];
    try {
      const allLogs = await this.store.listStudentNetworkLogs({ userId, limit: 50 });
      recent = allLogs.filter((l) => new Date(l.created_at).getTime() >= windowCutoff);
    } catch (err) {
      console.warn('[network-telemetry] Failed querying recent logs cleanly:', {
        eventKind,
        code: err?.code || 'NETWORK_LOG_QUERY_FAILED',
      });
    }

    const distinctIps = new Set(recent.map((r) => r.ip_address).filter(Boolean));
    if (ipAddress) distinctIps.add(ipAddress);

    const distinctCountries = new Set(recent.map((r) => r.country_code).filter(Boolean));
    if (countryCode) distinctCountries.add(countryCode);

    const prevIp = recent[0]?.ip_address || null;
    // Never auto-block legitimate Wi-Fi / 4G / 5G mobile hotspot IP transitions!
    let isFlagged = false;
    let flagReason = null;
    if (distinctIps.size >= 5) {
      isFlagged = true;
      flagReason = 'rapid_multi_ip_churn_30m';
    } else if (distinctCountries.size >= 2) {
      isFlagged = true;
      flagReason = 'cross_country_ip_shift_30m';
    }

    let row = null;
    try {
      row = await this.store.logStudentNetworkEvent({
        user_id: userId,
        device_id: deviceId,
        session_id: sessionId,
        event_kind: eventKind,
        ip_address: ipAddress,
        country_code: countryCode,
        network_type: safeNetworkType,
        previous_ip: prevIp,
        is_flagged: isFlagged,
        flag_reason: flagReason,
      });
    } catch (err) {
      console.warn('[network-telemetry] Failed persisting network log safely:', {
        eventKind,
        networkType: safeNetworkType,
        code: err?.code || 'NETWORK_LOG_INSERT_FAILED',
      });
      return {
        logged: false,
        id: null,
        eventKind,
        networkType: safeNetworkType,
        isFlagged,
        flagReason,
        autoBlocked: false,
        telemetryError: 'NETWORK_LOG_INSERT_FAILED',
      };
    }

    if (isFlagged) {
      try {
        await this.store.logSecurityEvent({
          user_id: userId,
          device_id: deviceId,
          event_type: 'SUSPICIOUS_IP_CHURN_OBSERVED',
          severity: 'warning',
          ip_address: ipAddress,
          details_json: {
            distinctIpCount30m: distinctIps.size,
            countries30m: [...distinctCountries],
            flagReason,
            autoBlocked: false,
          },
        });
      } catch (secErr) {
        console.warn('[network-telemetry] Failed logging security churn event:', {
          code: secErr?.code || 'SECURITY_EVENT_INSERT_FAILED',
        });
      }
    }

    return {
      logged: true,
      id: row?.id || null,
      eventKind,
      networkType: safeNetworkType,
      isFlagged,
      flagReason,
      autoBlocked: false,
    };
  }

  async adminListRequests({ status = null } = {}) {
    const [requests, profiles, devices] = await Promise.all([
      this.store.listDeviceReplacementRequests({ status }),
      this.store.listProfiles ? this.store.listProfiles() : [],
      [],
    ]);
    void devices;
    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

    const enriched = [];
    for (const r of requests) {
      const prof = profileMap.get(r.user_id) || (await this.store.getProfileById(r.user_id));
      const oldDev = r.old_device_id ? await this.store.getDeviceById(r.old_device_id) : null;
      enriched.push({
        id: r.id,
        userId: r.user_id,
        studentName: prof?.full_name || 'Student',
        studentEmail: prof?.email || '',
        studentPhoneE164: prof?.phone_e164 || prof?.phone || '',
        oldDeviceId: r.old_device_id,
        oldDeviceName: oldDev?.device_name || null,
        newDeviceName: r.new_device_name,
        newDeviceFingerprint: r.new_device_fingerprint,
        reason: r.reason,
        otpVerified: Boolean(r.otp_verified),
        faceReverifyRequired: Boolean(r.face_reverify_required),
        status: r.status,
        reviewNotes: r.review_notes || '',
        reviewedByEmail: r.reviewed_by_email || null,
        reviewedAt: r.reviewed_at || null,
        createdAt: r.created_at,
      });
    }
    return enriched;
  }

  async adminDecideRequest({
    admin,
    requestId,
    decision,
    reviewNotes = '',
    ipAddress = null,
  }) {
    if (!['approved', 'rejected'].includes(decision)) {
      throw new ValidationError("Decision must be 'approved' or 'rejected'.");
    }

    const reqRow = await this.store.getDeviceReplacementRequestById(requestId);
    if (!reqRow) {
      throw new NotFoundError('Device replacement request not found', 'REQUEST_NOT_FOUND');
    }
    if (reqRow.status !== 'pending') {
      throw new ConflictError(
        `Request already ${reqRow.status}.`,
        'REPLACEMENT_ALREADY_DECIDED'
      );
    }

    const nowIso = new Date().toISOString();
    let revokedDeviceId = null;

    if (decision === 'approved') {
      const activeDevices = await this.store.listUserDevices(reqRow.user_id, { activeOnly: true });
      for (const dev of activeDevices) {
        await this.store.updateDevice(dev.id, {
          is_active: false,
          revoked_at: nowIso,
          revoked_by: admin.id,
          revocation_reason: 'approved_device_replacement',
        });
        revokedDeviceId = dev.id;
      }
      await this.store.revokeAllSessionsForUser(reqRow.user_id, 'approved_device_replacement');
    }

    const updated = await this.store.updateDeviceReplacementRequest(reqRow.id, {
      status: decision,
      reviewed_by: admin.id,
      reviewed_by_email: admin.email,
      review_notes: reviewNotes || '',
      reviewed_at: nowIso,
      completed_at: decision === 'approved' ? nowIso : null,
    });

    await this.store.logSecurityEvent({
      user_id: reqRow.user_id,
      device_id: revokedDeviceId || reqRow.old_device_id || null,
      event_type:
        decision === 'approved'
          ? 'ADMIN_DEVICE_REPLACEMENT_APPROVED'
          : 'ADMIN_DEVICE_REPLACEMENT_REJECTED',
      severity: decision === 'approved' ? 'critical' : 'info',
      ip_address: ipAddress,
      details_json: {
        requestId: reqRow.id,
        adminEmail: admin.email,
        reviewNotes,
        revokedDeviceId,
      },
    });

    if (this.adminAuthService) {
      await this.adminAuthService.recordAudit({
        admin,
        action: `student.device_replacement_${decision}`,
        entityType: 'device_replacement_request',
        entityId: reqRow.id,
        summary: `${decision.toUpperCase()} device replacement (${reqRow.new_device_name})`,
        ipAddress,
      });
    }

    return {
      outcome: decision,
      request: updated,
      revokedDeviceId,
    };
  }

  async getAdminSecurityOverview() {
    const [replacementRequests, networkLogs, faceAttempts, securityEvents] = await Promise.all([
      this.adminListRequests(),
      this.store.listStudentNetworkLogs({ limit: 50 }),
      this.store.listFaceVerificationAttempts({ limit: 50 }),
      this.store.listSecurityEvents ? this.store.listSecurityEvents({ limit: 50 }) : [],
    ]);

    return {
      replacementRequests,
      networkLogs,
      flaggedNetworkLogs: networkLogs.filter((l) => l.is_flagged),
      // Strictly non-biometric metadata outcomes only — ZERO templates/images
      faceVerificationAttempts: faceAttempts.map((a) => ({
        id: a.id,
        userId: a.user_id,
        attemptType: a.attempt_type,
        outcome: a.outcome,
        similarityScore: Number(a.similarity_score || 0),
        livenessScore: Number(a.liveness_score || 0),
        failureReason: a.failure_reason || '',
        createdAt: a.created_at,
      })),
      securityEvents,
    };
  }
}
