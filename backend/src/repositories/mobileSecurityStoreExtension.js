import crypto from 'node:crypto';
import { AppError } from '../utils/errors.js';

function throwIfError(error, context) {
  if (error) {
    throw new AppError(`${context}: ${error.message}`, 500, 'DATABASE_ERROR');
  }
}

/**
 * Adds Mobile OTP, Cryptographic Device Challenge, Device Replacement,
 * Protected Face Metadata, and IP/Network Observation store methods
 * cleanly onto both SupabaseDataStore and InMemoryDataStore.
 */
export function ensureMobileSecurityStoreSupport(store) {
  if (!store || store.__mobileSecuritySupported) return store;

  const isSupabase = Boolean(store.db);

  if (!isSupabase) {
    if (!store.mobileVerificationOtps) store.mobileVerificationOtps = [];
    if (!store.deviceChallenges) store.deviceChallenges = [];
    if (!store.deviceReplacementRequests) store.deviceReplacementRequests = [];
    if (!store.studentFaceTemplates) store.studentFaceTemplates = new Map();
    if (!store.faceVerificationAttempts) store.faceVerificationAttempts = [];
    if (!store.studentNetworkLogs) store.studentNetworkLogs = [];
    if (!store.studentLoginChallenges) store.studentLoginChallenges = [];
    if (!store.studentSimVerificationAttempts) store.studentSimVerificationAttempts = [];
    if (!store.studentIdentityVerifications) store.studentIdentityVerifications = [];
    if (!store.studentIdentityRecoveryRequests) store.studentIdentityRecoveryRequests = [];
    if (!store.studentIdentityAuditLogs) store.studentIdentityAuditLogs = [];
  }

  if (typeof store.getProfileByVerifiedPhoneE164 !== 'function') {
    store.getProfileByVerifiedPhoneE164 = async (phoneE164, { excludeUserId = null } = {}) => {
      if (!phoneE164) return null;
      if (isSupabase) {
        let query = store.db
          .from('profiles')
          .select('*')
          .eq('phone_e164', phoneE164)
          .eq('phone_verified', true);
        if (excludeUserId) query = query.neq('id', excludeUserId);
        const { data, error } = await query.maybeSingle();
        throwIfError(error, 'getProfileByVerifiedPhoneE164');
        return data;
      }
      for (const p of store.profiles.values()) {
        if (p.phone_e164 === phoneE164 && p.phone_verified === true && p.id !== excludeUserId) {
          return p;
        }
      }
      return null;
    };
  }

  if (typeof store.listRecentOtpsForUser !== 'function') {
    store.listRecentOtpsForUser = async (userId, sinceIso) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('mobile_verification_otps')
          .select('*')
          .eq('user_id', userId)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false });
        throwIfError(error, 'listRecentOtpsForUser');
        return data || [];
      }
      const cutoff = new Date(sinceIso).getTime();
      return store.mobileVerificationOtps
        .filter((r) => r.user_id === userId && new Date(r.created_at).getTime() >= cutoff)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    };
  }

  if (typeof store.createMobileOtp !== 'function') {
    store.createMobileOtp = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('mobile_verification_otps')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createMobileOtp');
        return data;
      }
      const row = {
        id: crypto.randomUUID(),
        attempt_count: 0,
        max_attempts: 5,
        consumed_at: null,
        created_at: new Date().toISOString(),
        ...entry,
      };
      store.mobileVerificationOtps.push(row);
      return row;
    };
  }

  if (typeof store.getLatestActiveOtp !== 'function') {
    store.getLatestActiveOtp = async ({ userId, phoneE164, purpose }) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('mobile_verification_otps')
          .select('*')
          .eq('user_id', userId)
          .eq('phone_e164', phoneE164)
          .eq('purpose', purpose)
          .is('consumed_at', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        throwIfError(error, 'getLatestActiveOtp');
        return data;
      }
      return (
        store.mobileVerificationOtps
          .filter(
            (r) =>
              r.user_id === userId &&
              r.phone_e164 === phoneE164 &&
              r.purpose === purpose &&
              !r.consumed_at
          )
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null
      );
    };
  }

  if (typeof store.consumeMobileOtp !== 'function') {
    store.consumeMobileOtp = async (otpId) => {
      const nowIso = new Date().toISOString();
      if (isSupabase) {
        const { data, error } = await store.db
          .from('mobile_verification_otps')
          .update({ consumed_at: nowIso })
          .eq('id', otpId)
          .is('consumed_at', null)
          .select('*')
          .maybeSingle();
        throwIfError(error, 'consumeMobileOtp');
        return data;
      }
      const found = store.mobileVerificationOtps.find((r) => r.id === otpId && !r.consumed_at);
      if (!found) return null;
      found.consumed_at = nowIso;
      return found;
    };
  }

  if (typeof store.updateMobileOtp !== 'function') {
    store.updateMobileOtp = async (otpId, patch) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('mobile_verification_otps')
          .update(patch)
          .eq('id', otpId)
          .select('*')
          .single();
        throwIfError(error, 'updateMobileOtp');
        return data;
      }
      const found = store.mobileVerificationOtps.find((r) => r.id === otpId);
      if (!found) return null;
      Object.assign(found, patch);
      return found;
    };
  }

  // ---- Cryptographic Device Challenges ----
  if (typeof store.createDeviceChallenge !== 'function') {
    store.createDeviceChallenge = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_challenges')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createDeviceChallenge');
        return data;
      }
      const row = {
        id: crypto.randomUUID(),
        consumed_at: null,
        created_at: new Date().toISOString(),
        ...entry,
      };
      store.deviceChallenges.push(row);
      return row;
    };
  }

  if (typeof store.getDeviceChallengeByNonce !== 'function') {
    store.getDeviceChallengeByNonce = async (nonce) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_challenges')
          .select('*')
          .eq('challenge_nonce', nonce)
          .maybeSingle();
        throwIfError(error, 'getDeviceChallengeByNonce');
        return data;
      }
      return store.deviceChallenges.find((c) => c.challenge_nonce === nonce) || null;
    };
  }

  if (typeof store.consumeDeviceChallenge !== 'function') {
    store.consumeDeviceChallenge = async (challengeId) => {
      const nowIso = new Date().toISOString();
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_challenges')
          .update({ consumed_at: nowIso })
          .eq('id', challengeId)
          .is('consumed_at', null)
          .select('*')
          .maybeSingle();
        throwIfError(error, 'consumeDeviceChallenge');
        return data;
      }
      const row = store.deviceChallenges.find((c) => c.id === challengeId && !c.consumed_at);
      if (!row) return null;
      row.consumed_at = nowIso;
      return row;
    };
  }

  // ---- Device Replacement Requests ----
  if (typeof store.createDeviceReplacementRequest !== 'function') {
    store.createDeviceReplacementRequest = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_replacement_requests')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createDeviceReplacementRequest');
        return data;
      }
      const row = {
        id: crypto.randomUUID(),
        status: 'pending',
        otp_verified: false,
        face_reverify_required: false,
        reviewed_by: null,
        reviewed_by_email: null,
        review_notes: '',
        reviewed_at: null,
        completed_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...entry,
      };
      store.deviceReplacementRequests.push(row);
      return row;
    };
  }

  if (typeof store.listDeviceReplacementRequests !== 'function') {
    store.listDeviceReplacementRequests = async ({ userId = null, status = null } = {}) => {
      if (isSupabase) {
        let query = store.db
          .from('device_replacement_requests')
          .select('*')
          .order('created_at', { ascending: false });
        if (userId) query = query.eq('user_id', userId);
        if (status) query = query.eq('status', status);
        const { data, error } = await query;
        throwIfError(error, 'listDeviceReplacementRequests');
        return data || [];
      }
      return store.deviceReplacementRequests
        .filter((r) => (!userId || r.user_id === userId) && (!status || r.status === status))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    };
  }

  if (typeof store.getDeviceReplacementRequestById !== 'function') {
    store.getDeviceReplacementRequestById = async (requestId) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_replacement_requests')
          .select('*')
          .eq('id', requestId)
          .maybeSingle();
        throwIfError(error, 'getDeviceReplacementRequestById');
        return data;
      }
      return store.deviceReplacementRequests.find((r) => r.id === requestId) || null;
    };
  }

  if (typeof store.updateDeviceReplacementRequest !== 'function') {
    store.updateDeviceReplacementRequest = async (requestId, patch) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('device_replacement_requests')
          .update(patch)
          .eq('id', requestId)
          .select('*')
          .single();
        throwIfError(error, 'updateDeviceReplacementRequest');
        return data;
      }
      const row = store.deviceReplacementRequests.find((r) => r.id === requestId);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      return row;
    };
  }

  // ---- Face Templates & Attempt Logs ----
  if (typeof store.upsertFaceTemplate !== 'function') {
    store.upsertFaceTemplate = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_face_templates')
          .upsert(entry, { onConflict: 'user_id' })
          .select('id, user_id, device_id, model_version, liveness_model_version, quality_score, liveness_score, sample_count, consent_granted_at, is_active, created_at, updated_at')
          .single();
        throwIfError(error, 'upsertFaceTemplate');
        return data;
      }
      const prev = store.studentFaceTemplates.get(entry.user_id);
      const row = {
        id: prev?.id || crypto.randomUUID(),
        created_at: prev?.created_at || new Date().toISOString(),
        ...prev,
        ...entry,
        updated_at: new Date().toISOString(),
      };
      store.studentFaceTemplates.set(entry.user_id, row);
      return row;
    };
  }

  if (typeof store.getFaceTemplateForUser !== 'function') {
    store.getFaceTemplateForUser = async (userId) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_face_templates')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();
        throwIfError(error, 'getFaceTemplateForUser');
        return data;
      }
      return store.studentFaceTemplates.get(userId) || null;
    };
  }

  if (typeof store.deleteFaceTemplateForUser !== 'function') {
    store.deleteFaceTemplateForUser = async (userId, reason = 'user_deleted') => {
      if (isSupabase) {
        const { error } = await store.db
          .from('student_face_templates')
          .update({ is_active: false, revoked_at: new Date().toISOString(), revoked_reason: reason })
          .eq('user_id', userId);
        throwIfError(error, 'deleteFaceTemplateForUser');
        return true;
      }
      const existing = store.studentFaceTemplates.get(userId);
      if (existing) {
        existing.is_active = false;
        existing.revoked_at = new Date().toISOString();
        existing.revoked_reason = reason;
      }
      return true;
    };
  }

  if (typeof store.logFaceVerificationAttempt !== 'function') {
    store.logFaceVerificationAttempt = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('face_verification_attempts')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'logFaceVerificationAttempt');
        return data;
      }
      const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...entry };
      store.faceVerificationAttempts.push(row);
      return row;
    };
  }

  if (typeof store.listFaceVerificationAttempts !== 'function') {
    store.listFaceVerificationAttempts = async ({ userId = null, limit = 50 } = {}) => {
      if (isSupabase) {
        let query = store.db
          .from('face_verification_attempts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (userId) query = query.eq('user_id', userId);
        const { data, error } = await query;
        throwIfError(error, 'listFaceVerificationAttempts');
        return data || [];
      }
      return store.faceVerificationAttempts
        .filter((a) => !userId || a.user_id === userId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit);
    };
  }

  // ---- IP & Network Logs ----
  if (typeof store.logStudentNetworkEvent !== 'function') {
    store.logStudentNetworkEvent = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_network_logs')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'logStudentNetworkEvent');
        return data;
      }
      const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...entry };
      store.studentNetworkLogs.push(row);
      return row;
    };
  }

  if (typeof store.listStudentNetworkLogs !== 'function') {
    store.listStudentNetworkLogs = async ({ userId = null, flaggedOnly = false, limit = 50 } = {}) => {
      if (isSupabase) {
        let query = store.db
          .from('student_network_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (userId) query = query.eq('user_id', userId);
        if (flaggedOnly) query = query.eq('is_flagged', true);
        const { data, error } = await query;
        throwIfError(error, 'listStudentNetworkLogs');
        return data || [];
      }
      return store.studentNetworkLogs
        .filter((l) => (!userId || l.user_id === userId) && (!flaggedOnly || l.is_flagged))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit);
    };
  }

  // ---- Student Login Challenges (Pre-Auth State Machine) ----
  if (typeof store.createLoginChallenge !== 'function') {
    store.createLoginChallenge = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_login_challenges')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createLoginChallenge');
        return data;
      }
      const nowIso = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        sim_status: 'pending',
        sim_assertion_id: null,
        sim_verified_at: null,
        face_status: 'pending',
        face_assertion_id: null,
        face_verified_at: null,
        device_status: 'pending',
        device_verified_at: null,
        subscription_status: 'pending',
        overall_status: 'in_progress',
        consumed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
        ...entry,
      };
      store.studentLoginChallenges.push(row);
      return row;
    };
  }

  if (typeof store.getLoginChallengeById !== 'function') {
    store.getLoginChallengeById = async (challengeId) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_login_challenges')
          .select('*')
          .eq('id', challengeId)
          .maybeSingle();
        throwIfError(error, 'getLoginChallengeById');
        return data;
      }
      return store.studentLoginChallenges.find((c) => c.id === challengeId) || null;
    };
  }

  if (typeof store.getLoginChallengeByTokenHash !== 'function') {
    store.getLoginChallengeByTokenHash = async (tokenHash) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_login_challenges')
          .select('*')
          .eq('challenge_token_hash', tokenHash)
          .maybeSingle();
        throwIfError(error, 'getLoginChallengeByTokenHash');
        return data;
      }
      return store.studentLoginChallenges.find((c) => c.challenge_token_hash === tokenHash) || null;
    };
  }

  if (typeof store.updateLoginChallenge !== 'function') {
    store.updateLoginChallenge = async (challengeId, patch) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_login_challenges')
          .update(patch)
          .eq('id', challengeId)
          .select('*')
          .single();
        throwIfError(error, 'updateLoginChallenge');
        return data;
      }
      const row = store.studentLoginChallenges.find((c) => c.id === challengeId);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      return row;
    };
  }

  if (typeof store.consumeLoginChallenge !== 'function') {
    store.consumeLoginChallenge = async (challengeId) => {
      const nowIso = new Date().toISOString();
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_login_challenges')
          .update({ consumed_at: nowIso, overall_status: 'completed' })
          .eq('id', challengeId)
          .is('consumed_at', null)
          .select('*')
          .maybeSingle();
        throwIfError(error, 'consumeLoginChallenge');
        return data;
      }
      const row = store.studentLoginChallenges.find((c) => c.id === challengeId && !c.consumed_at);
      if (!row) return null;
      row.consumed_at = nowIso;
      row.overall_status = 'completed';
      row.updated_at = nowIso;
      return row;
    };
  }

  // ---- SIM Verification Attempts ----
  if (typeof store.createSimVerificationAttempt !== 'function') {
    store.createSimVerificationAttempt = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createSimVerificationAttempt');
        return data;
      }
      const nowIso = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        status: 'initiated',
        failure_reason: '',
        verified_phone_e164: null,
        carrier_name: null,
        network_type: 'unknown',
        sim_slot_count: null,
        is_roaming: null,
        callback_nonce: null,
        assertion_jti: null,
        verified_at: null,
        consumed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
        ...entry,
      };
      store.studentSimVerificationAttempts.push(row);
      return row;
    };
  }

  if (typeof store.getSimVerificationAttemptById !== 'function') {
    store.getSimVerificationAttemptById = async (attemptId) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .select('*')
          .eq('id', attemptId)
          .maybeSingle();
        throwIfError(error, 'getSimVerificationAttemptById');
        return data;
      }
      return store.studentSimVerificationAttempts.find((a) => a.id === attemptId) || null;
    };
  }

  if (typeof store.getSimVerificationAttemptByProviderRef !== 'function') {
    store.getSimVerificationAttemptByProviderRef = async (providerName, providerRef) => {
      if (!providerRef) return null;
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .select('*')
          .eq('provider_name', providerName)
          .eq('provider_reference', providerRef)
          .maybeSingle();
        throwIfError(error, 'getSimVerificationAttemptByProviderRef');
        return data;
      }
      return (
        store.studentSimVerificationAttempts.find(
          (a) => a.provider_name === providerName && a.provider_reference === providerRef
        ) || null
      );
    };
  }

  if (typeof store.updateSimVerificationAttempt !== 'function') {
    store.updateSimVerificationAttempt = async (attemptId, patch) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .update(patch)
          .eq('id', attemptId)
          .select('*')
          .single();
        throwIfError(error, 'updateSimVerificationAttempt');
        return data;
      }
      const row = store.studentSimVerificationAttempts.find((a) => a.id === attemptId);
      if (!row) return null;
      Object.assign(row, patch, { updated_at: new Date().toISOString() });
      return row;
    };
  }

  if (typeof store.consumeSimVerificationAttempt !== 'function') {
    store.consumeSimVerificationAttempt = async (attemptId, patch = {}) => {
      const nowIso = new Date().toISOString();
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .update({ consumed_at: nowIso, ...patch })
          .eq('id', attemptId)
          .is('consumed_at', null)
          .select('*')
          .maybeSingle();
        throwIfError(error, 'consumeSimVerificationAttempt');
        return data;
      }
      const row = store.studentSimVerificationAttempts.find(
        (a) => a.id === attemptId && !a.consumed_at
      );
      if (!row) return null;
      Object.assign(row, { consumed_at: nowIso, ...patch, updated_at: nowIso });
      return row;
    };
  }

  if (typeof store.listRecentSimAttemptsForUser !== 'function') {
    store.listRecentSimAttemptsForUser = async (userId, sinceIso) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_sim_verification_attempts')
          .select('*')
          .eq('user_id', userId)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false });
        throwIfError(error, 'listRecentSimAttemptsForUser');
        return data || [];
      }
      const cutoff = new Date(sinceIso).getTime();
      return store.studentSimVerificationAttempts
        .filter((a) => a.user_id === userId && new Date(a.created_at).getTime() >= cutoff)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    };
  }

  // ---- Identity Assertions ----
  if (typeof store.createIdentityAssertion !== 'function') {
    store.createIdentityAssertion = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_identity_verifications')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createIdentityAssertion');
        return data;
      }
      const nowIso = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        status: 'issued',
        verified_at: nowIso,
        consumed_at: null,
        created_at: nowIso,
        ...entry,
      };
      store.studentIdentityVerifications.push(row);
      return row;
    };
  }

  if (typeof store.getIdentityAssertionById !== 'function') {
    store.getIdentityAssertionById = async (assertionId) => {
      if (!assertionId) return null;
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_identity_verifications')
          .select('*')
          .eq('id', assertionId)
          .maybeSingle();
        throwIfError(error, 'getIdentityAssertionById');
        return data;
      }
      return store.studentIdentityVerifications.find((v) => v.id === assertionId) || null;
    };
  }

  if (typeof store.consumeIdentityAssertion !== 'function') {
    store.consumeIdentityAssertion = async (assertionId) => {
      const nowIso = new Date().toISOString();
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_identity_verifications')
          .update({ status: 'consumed', consumed_at: nowIso })
          .eq('id', assertionId)
          .eq('status', 'issued')
          .is('consumed_at', null)
          .select('*')
          .maybeSingle();
        throwIfError(error, 'consumeIdentityAssertion');
        return data;
      }
      const row = store.studentIdentityVerifications.find(
        (v) => v.id === assertionId && v.status === 'issued' && !v.consumed_at
      );
      if (!row) return null;
      row.status = 'consumed';
      row.consumed_at = nowIso;
      return row;
    };
  }

  // ---- Identity Recovery Requests ----
  if (typeof store.createIdentityRecoveryRequest !== 'function') {
    store.createIdentityRecoveryRequest = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_identity_recovery_requests')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'createIdentityRecoveryRequest');
        return data;
      }
      const nowIso = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        status: 'pending',
        otp_verified: false,
        reviewed_by: null,
        review_notes: '',
        reviewed_at: null,
        created_at: nowIso,
        updated_at: nowIso,
        ...entry,
      };
      store.studentIdentityRecoveryRequests.push(row);
      return row;
    };
  }

  if (typeof store.listIdentityRecoveryRequests !== 'function') {
    store.listIdentityRecoveryRequests = async ({ userId = null, status = null } = {}) => {
      if (isSupabase) {
        let query = store.db
          .from('student_identity_recovery_requests')
          .select('*')
          .order('created_at', { ascending: false });
        if (userId) query = query.eq('user_id', userId);
        if (status) query = query.eq('status', status);
        const { data, error } = await query;
        throwIfError(error, 'listIdentityRecoveryRequests');
        return data || [];
      }
      return store.studentIdentityRecoveryRequests
        .filter((r) => (!userId || r.user_id === userId) && (!status || r.status === status))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    };
  }

  // ---- Identity Audit Logs ----
  if (typeof store.logIdentityAuditEvent !== 'function') {
    store.logIdentityAuditEvent = async (entry) => {
      if (isSupabase) {
        const { data, error } = await store.db
          .from('student_identity_audit_logs')
          .insert(entry)
          .select('*')
          .single();
        throwIfError(error, 'logIdentityAuditEvent');
        return data;
      }
      const row = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        metadata_json: {},
        ...entry,
      };
      store.studentIdentityAuditLogs.push(row);
      return row;
    };
  }

  if (typeof store.listIdentityAuditLogs !== 'function') {
    store.listIdentityAuditLogs = async ({ userId = null, loginChallengeId = null, limit = 50 } = {}) => {
      if (isSupabase) {
        let query = store.db
          .from('student_identity_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (userId) query = query.eq('user_id', userId);
        if (loginChallengeId) query = query.eq('login_challenge_id', loginChallengeId);
        const { data, error } = await query;
        throwIfError(error, 'listIdentityAuditLogs');
        return data || [];
      }
      return store.studentIdentityAuditLogs
        .filter(
          (l) =>
            (!userId || l.user_id === userId) &&
            (!loginChallengeId || l.login_challenge_id === loginChallengeId)
        )
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, limit);
    };
  }

  store.__mobileSecuritySupported = true;
  return store;
}
