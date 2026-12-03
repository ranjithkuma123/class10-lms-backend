import { APP_CONFIG } from '../config/env.js';
import { apiRequest } from './apiClient.js';
import {
  buildDeviceBindPayloadString,
  getDeviceMetadata,
  getOrCreateDeviceKeyPair,
  requestPlayIntegrityToken,
  signDeviceChallenge,
} from './nativeBridge.js';
import { invokeSupabaseEdgeFunction } from './supabaseClient.js';

export const lmsApi = {
  async checkUsername(username) {
    return apiRequest(`/auth/check-username?username=${encodeURIComponent(username)}`, {
      auth: false,
    });
  },

  async register({
    email,
    password,
    confirmPassword,
    fullName,
    username,
    phone,
    state,
    district,
    schoolName,
    className,
    board,
  }) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    return apiRequest('/auth/register', {
      method: 'POST',
      auth: false,
      body: {
        email,
        password,
        ...(confirmPassword !== undefined ? { confirmPassword } : {}),
        fullName,
        ...(username ? { username } : {}),
        phone: phone || undefined,
        ...(state ? { state } : {}),
        ...(district !== undefined ? { district } : {}),
        ...(schoolName !== undefined ? { schoolName } : {}),
        ...(className ? { className } : {}),
        board,
        device,
      },
    });
  },

  async login({ email, password }) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    return apiRequest('/student/auth/login', {
      method: 'POST',
      auth: false,
      body: { identifier: email, email, password, device },
    });
  },

  async getStudentLoginVerificationStatus(challengeToken) {
    return apiRequest('/student/auth/verification-status', {
      method: 'GET',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
    });
  },

  async initiateLoginSimVerification(challengeToken, deviceContext = {}) {
    return apiRequest('/student/auth/sim/initiate', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: deviceContext,
    });
  },

  async verifyLoginSimStatus(challengeToken, payload = {}) {
    return apiRequest('/student/auth/sim/verify', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: payload,
    });
  },

  async requestLoginFaceChallenge(challengeToken) {
    return apiRequest('/student/auth/face/challenge', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: {},
    });
  },

  async verifyLoginFaceAttempt(challengeToken, payload = {}) {
    return apiRequest('/student/auth/face/verify', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: payload,
    });
  },

  async requestLoginDeviceChallenge(challengeToken, { publicKeyFingerprint = null } = {}) {
    return apiRequest('/student/auth/device/challenge', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: { publicKeyFingerprint },
    });
  },

  async verifyLoginDevice(challengeToken, { deviceChallengeNonce = null } = {}) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    let signature = null;
    let signatureFormat = 'auto';
    if (deviceChallengeNonce && device.publicKeyFingerprint) {
      const challengeData = await this.getStudentLoginVerificationStatus(challengeToken).catch(() => null);
      void challengeData;
    }
    return apiRequest('/student/auth/device/verify', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: { device, deviceChallengeNonce, signature, signatureFormat },
    });
  },

  async verifyLoginDeviceWithKeystore(challengeToken, { userId }) {
    const deviceMeta = await getDeviceMetadata(APP_CONFIG.appVersion);
    const keyInfo = await getOrCreateDeviceKeyPair().catch(() => null);
    let deviceChallengeNonce = null;
    let signature = null;
    let signatureFormat = 'auto';

    if (keyInfo?.publicKeySpki && keyInfo?.publicKeyFingerprint && userId) {
      const chal = await this.requestLoginDeviceChallenge(challengeToken, {
        publicKeyFingerprint: keyInfo.publicKeyFingerprint,
      });
      deviceChallengeNonce = chal.challengeNonce;
      const signingPayload = buildDeviceBindPayloadString({
        challengeNonce: chal.challengeNonce,
        userId,
        deviceId: deviceMeta.deviceId,
        publicKeyFingerprint: keyInfo.publicKeyFingerprint,
      });
      const signed = await signDeviceChallenge(signingPayload);
      signature = signed.signature;
      signatureFormat = signed.signatureFormat || 'auto';
    }

    return apiRequest('/student/auth/device/verify', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: {
        device: deviceMeta,
        ...(deviceChallengeNonce ? { deviceChallengeNonce } : {}),
        ...(signature ? { signature, signatureFormat } : {}),
      },
    });
  },

  async completeStudentLogin(challengeToken) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    return apiRequest('/student/auth/complete', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: { device },
    });
  },

  async submitLoginRecovery(challengeToken, payload = {}) {
    return apiRequest('/student/auth/recovery', {
      method: 'POST',
      auth: false,
      headers: { 'X-Login-Challenge-Token': challengeToken },
      body: payload,
    });
  },

  async logout({ allDevices = false } = {}) {
    return apiRequest('/auth/logout', { method: 'POST', body: { allDevices } });
  },

  async sessionHeartbeat({ sessionId = null, networkType = 'unknown' } = {}) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('session-heartbeat', { sessionId, networkType });
    }
    return apiRequest('/auth/session/heartbeat', {
      method: 'POST',
      body: { sessionId, networkType },
    });
  },

  async getMe() {
    return apiRequest('/auth/me');
  },

  async updateProfile(patch) {
    return apiRequest('/auth/me', { method: 'PATCH', body: patch });
  },

  async sendMobileOtp({ phone, purpose = 'signup' }) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('otp-send', { phone, purpose });
    }
    return apiRequest('/auth/otp/send', {
      method: 'POST',
      body: { phone, purpose },
    });
  },

  async verifyMobileOtp({ phone, otp, purpose = 'signup' }) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('otp-verify', { phone, otp, purpose });
    }
    return apiRequest('/auth/otp/verify', {
      method: 'POST',
      body: { phone, otp, purpose },
    });
  },

  async listDevices() {
    return apiRequest('/devices');
  },

  async requestDeviceChallenge({ purpose = 'first_bind', publicKeyFingerprint = null } = {}) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('device-challenge', { purpose, publicKeyFingerprint });
    }
    return apiRequest('/devices/challenge', {
      method: 'POST',
      body: { purpose, publicKeyFingerprint },
    });
  },

  async bindVerifiedDevice(payload) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('device-bind', payload);
    }
    return apiRequest('/devices/bind', {
      method: 'POST',
      body: payload,
    });
  },

  async bindCurrentDevice({ userId, purpose = 'first_bind' } = {}) {
    const deviceMeta = await getDeviceMetadata(APP_CONFIG.appVersion);
    const keyInfo = await getOrCreateDeviceKeyPair();
    if (!keyInfo?.publicKeySpki || !keyInfo?.publicKeyFingerprint) {
      throw new Error('Hardware-backed device keypair could not be generated on this device.');
    }
    const challenge = await this.requestDeviceChallenge({
      purpose,
      publicKeyFingerprint: keyInfo.publicKeyFingerprint,
    });
    const signingPayload = buildDeviceBindPayloadString({
      challengeNonce: challenge.challengeNonce,
      userId,
      deviceId: deviceMeta.deviceId,
      publicKeyFingerprint: keyInfo.publicKeyFingerprint,
    });
    const signed = await signDeviceChallenge(signingPayload);
    return this.bindVerifiedDevice({
      challengeNonce: challenge.challengeNonce,
      deviceId: deviceMeta.deviceId,
      publicKeySpki: signed.publicKeySpki || keyInfo.publicKeySpki,
      signature: signed.signature,
      signatureFormat: signed.signatureFormat || 'auto',
      deviceName: deviceMeta.deviceName,
      manufacturer: deviceMeta.manufacturer,
      osVersion: deviceMeta.osVersion,
      appVersion: deviceMeta.appVersion,
      platform: deviceMeta.platform,
      keystoreBacked: Boolean(signed.keystoreBacked ?? keyInfo.keystoreBacked),
      hardwareAttestationLevel:
        signed.hardwareAttestationLevel || keyInfo.hardwareAttestationLevel || 'software_or_unknown',
    });
  },

  async revokeDevice(deviceId) {
    return apiRequest(`/devices/${deviceId}`, { method: 'DELETE' });
  },

  async getFaceStatus() {
    return apiRequest('/auth/face/status');
  },

  async requestFaceChallenge({ attemptType = 'login_verify' } = {}) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('face-verify', { action: 'challenge', attemptType });
    }
    return apiRequest('/auth/face/challenge', {
      method: 'POST',
      body: { attemptType },
    });
  },

  async enrollFacePrototype(payload) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('face-verify', { ...payload, action: 'enroll' });
    }
    return apiRequest('/auth/face/enroll', {
      method: 'POST',
      body: payload,
    });
  },

  async verifyFacePrototype(payload) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('face-verify', { ...payload, action: 'verify' });
    }
    return apiRequest('/auth/face/verify', {
      method: 'POST',
      body: payload,
    });
  },

  async deleteFaceTemplate() {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('face-verify', { action: 'delete' });
    }
    return apiRequest('/auth/face/template', { method: 'DELETE' });
  },

  async listReplacementRequests() {
    return apiRequest('/devices/replacement-requests');
  },

  async submitReplacementRequest({ reason } = {}) {
    const deviceMeta = await getDeviceMetadata(APP_CONFIG.appVersion);
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('device-replacement', {
        reason,
        newDeviceId: deviceMeta.deviceId,
        newDeviceName: deviceMeta.deviceName,
        newManufacturer: deviceMeta.manufacturer,
        newOsVersion: deviceMeta.osVersion,
        publicKeySpki: deviceMeta.publicKeySpki,
        publicKeyFingerprint: deviceMeta.publicKeyFingerprint,
      });
    }
    return apiRequest('/devices/replacement-requests', {
      method: 'POST',
      body: {
        reason,
        newDeviceId: deviceMeta.deviceId,
        newDeviceName: deviceMeta.deviceName,
        newManufacturer: deviceMeta.manufacturer,
        newOsVersion: deviceMeta.osVersion,
        publicKeySpki: deviceMeta.publicKeySpki,
        publicKeyFingerprint: deviceMeta.publicKeyFingerprint,
      },
    });
  },

  async reportNetworkChange({ eventKind = 'ip_change', networkType = 'unknown' } = {}) {
    if (APP_CONFIG.isDirectSupabaseEnabled) {
      return invokeSupabaseEdgeFunction('network-telemetry', { eventKind, networkType });
    }
    return apiRequest('/devices/network-log', {
      method: 'POST',
      body: { eventKind, networkType },
    });
  },

  async getSubscriptionStatus() {
    return apiRequest('/subscriptions/status');
  },

  async getPlans() {
    return apiRequest('/subscriptions/plans');
  },

  async selectPendingPlan(planCode) {
    return apiRequest('/subscriptions/select-plan', {
      method: 'POST',
      body: { planCode },
    });
  },

  async createPaymentOrder(planCode) {
    return apiRequest('/payments/create-order', {
      method: 'POST',
      body: planCode ? { planCode } : {},
    });
  },

  async verifyPayment({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) {
    return apiRequest('/payments/verify', {
      method: 'POST',
      body: { razorpayOrderId, razorpayPaymentId, razorpaySignature },
    });
  },

  async recordPaymentFailure(payload) {
    return apiRequest('/payments/failure', {
      method: 'POST',
      body: payload,
    });
  },

  async getPaymentOrderStatus(orderId) {
    return apiRequest(`/payments/orders/${encodeURIComponent(orderId)}/status`);
  },

  async getPaymentHistory() {
    return apiRequest('/payments/history');
  },

  async simulateDevRazorpayOutcome({ orderId, outcome, method }) {
    if (!APP_CONFIG.isDevelopment) {
      throw new Error('Local Razorpay simulator is strictly restricted to development mode.');
    }
    return apiRequest('/dev-razorpay/simulate', {
      method: 'POST',
      auth: false,
      body: { orderId, outcome, method },
    });
  },

  async completeStagingMockPayment({ orderId, outcome, method = 'upi', amountPaise } = {}) {
    if (!APP_CONFIG.isStaging && !APP_CONFIG.isDevelopment) {
      throw new Error('Staging mock payment simulator is strictly restricted to staging builds.');
    }
    return apiRequest('/payments/staging-mock/complete', {
      method: 'POST',
      body: {
        orderId,
        outcome,
        method,
        ...(amountPaise !== undefined ? { amountPaise } : {}),
      },
    });
  },

  async getDashboard() {
    return apiRequest('/curriculum/dashboard');
  },

  async syncVideos() {
    return apiRequest('/curriculum/videos/sync', { method: 'POST', body: {} });
  },

  async getSubjects(board) {
    const qs = board ? `?board=${encodeURIComponent(board)}` : '';
    return apiRequest(`/curriculum/subjects${qs}`);
  },

  async getChapters(subjectId) {
    return apiRequest(`/curriculum/subjects/${subjectId}/chapters`);
  },

  async getLessons(chapterId, { page = 1, limit = 50 } = {}) {
    return apiRequest(`/curriculum/chapters/${chapterId}/lessons?page=${page}&limit=${limit}`);
  },

  async getLessonMcqs(lessonId) {
    return apiRequest(`/curriculum/lessons/${lessonId}/mcqs`);
  },

  async submitLessonMcqs(lessonId, answers) {
    return apiRequest(`/curriculum/lessons/${lessonId}/mcqs/submit`, {
      method: 'POST',
      body: { answers },
    });
  },

  async getNotes({ subjectId, chapterId, lessonId, page = 1, limit = 30 }) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (subjectId) params.set('subjectId', subjectId);
    if (chapterId) params.set('chapterId', chapterId);
    if (lessonId) params.set('lessonId', lessonId);
    return apiRequest(`/curriculum/notes?${params.toString()}`);
  },

  async getPyqs({ subjectId, chapterId, board, page = 1, limit = 30 }) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (subjectId) params.set('subjectId', subjectId);
    if (chapterId) params.set('chapterId', chapterId);
    if (board) params.set('board', board);
    return apiRequest(`/curriculum/pyqs?${params.toString()}`);
  },

  async getFormulas({ subjectId, chapterId, page = 1, limit = 50 }) {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (subjectId) params.set('subjectId', subjectId);
    if (chapterId) params.set('chapterId', chapterId);
    return apiRequest(`/curriculum/formulas?${params.toString()}`);
  },

  async authorizePlayback(lessonId) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    let integrityToken = null;
    try {
      const nonceData = await apiRequest('/integrity/nonce', { method: 'POST', body: {} });
      if (nonceData?.nonce) {
        integrityToken = await requestPlayIntegrityToken(nonceData);
      }
    } catch {
      // Integrity token request is optional when running outside Play Services
    }

    return apiRequest('/playback/authorize', {
      method: 'POST',
      body: {
        lessonId,
        deviceId: device.deviceId,
        ...(integrityToken ? { integrityToken } : {}),
      },
    });
  },

  async saveProgress({ lessonId, positionSeconds, durationSeconds, markCompleted = false }) {
    return apiRequest('/playback/progress', {
      method: 'POST',
      body: { lessonId, positionSeconds, durationSeconds, markCompleted },
    });
  },

  // ---- Dynamic Admin-Controlled Student APIs (/api/v1/student/*) ----
  async getStudentHome() {
    return apiRequest('/student/home');
  },

  async getStudentChapters(subjectId) {
    return apiRequest(`/student/subjects/${subjectId}/chapters`);
  },

  async getStudentLessons(chapterId, { page = 1, limit = 50 } = {}) {
    return apiRequest(`/student/chapters/${chapterId}/lessons?page=${page}&limit=${limit}`);
  },

  async getStudentResources({ subjectId, chapterId, lessonId, medium } = {}) {
    const params = new URLSearchParams();
    if (subjectId) params.set('subjectId', subjectId);
    if (chapterId) params.set('chapterId', chapterId);
    if (lessonId) params.set('lessonId', lessonId);
    if (medium) params.set('medium', medium);
    const qs = params.toString();
    return apiRequest(`/student/resources${qs ? `?${qs}` : ''}`);
  },

  async getStudentQuizzes({ subjectId, chapterId } = {}) {
    const params = new URLSearchParams();
    if (subjectId) params.set('subjectId', subjectId);
    if (chapterId) params.set('chapterId', chapterId);
    const qs = params.toString();
    return apiRequest(`/student/quizzes${qs ? `?${qs}` : ''}`);
  },

  async startStudentQuiz(quizId) {
    return apiRequest(`/student/quizzes/${quizId}/start`, { method: 'POST', body: {} });
  },

  async submitStudentQuiz(quizId, { attemptId, answers }) {
    return apiRequest(`/student/quizzes/${quizId}/submit`, {
      method: 'POST',
      body: { attemptId, answers },
    });
  },

  async getStudentExams() {
    return apiRequest('/student/exams');
  },

  async getStudentProgress() {
    return apiRequest('/student/progress');
  },

  async getStudentRecentLessons(limit = 8) {
    return apiRequest(`/student/recent-lessons?limit=${encodeURIComponent(limit)}`);
  },

  async getLessonNotesTab(lessonId) {
    return apiRequest(`/student/lessons/${encodeURIComponent(lessonId)}/notes`);
  },

  async getLessonConceptsTab(lessonId) {
    return apiRequest(`/student/lessons/${encodeURIComponent(lessonId)}/concepts`);
  },

  async getLessonRevisionTab(lessonId) {
    return apiRequest(`/student/lessons/${encodeURIComponent(lessonId)}/revision`);
  },

  async getLessonPyqsTab(lessonId) {
    return apiRequest(`/student/lessons/${encodeURIComponent(lessonId)}/pyqs`);
  },

  async getStudentNotifications() {
    return apiRequest('/student/notifications');
  },

  async markNotificationRead(id) {
    return apiRequest(`/student/notifications/${id}/read`, { method: 'POST', body: {} });
  },

  // ---- Gamified Video-Based MCQ System ----
  async getStudentVideoQuizzes({ lessonId, subjectId } = {}) {
    const params = new URLSearchParams();
    if (lessonId) params.set('lessonId', lessonId);
    if (subjectId) params.set('subjectId', subjectId);
    const qs = params.toString();
    return apiRequest(`/student/video-quizzes${qs ? `?${qs}` : ''}`);
  },

  async startGamifiedVideoQuiz(quizId) {
    return apiRequest(`/student/video-quizzes/${quizId}/start`, { method: 'POST', body: {} });
  },

  async answerGamifiedQuestion(attemptId, { questionId, selectedOptionIndex = null, skipped = false }) {
    return apiRequest(`/student/video-quizzes/attempts/${attemptId}/answer`, {
      method: 'POST',
      body: { questionId, selectedOptionIndex, skipped },
    });
  },

  async completeGamifiedQuiz(attemptId) {
    return apiRequest(`/student/video-quizzes/attempts/${attemptId}/complete`, {
      method: 'POST',
      body: {},
    });
  },

  async getGamificationProfile() {
    return apiRequest('/student/gamification/profile');
  },

  async getGamificationLeaderboard() {
    return apiRequest('/student/gamification/leaderboard');
  },

  // ---- Authorized Offline Video Downloader APIs ----
  async getLessonDetails(lessonId) {
    return apiRequest(`/lessons/${lessonId}`);
  },

  async getLessonDownloadInfo(lessonId) {
    return apiRequest(`/lessons/${lessonId}/download-info`);
  },

  async initiateLessonDownload(lessonId, { qualityLabel, forceRedownload = false } = {}) {
    const device = await getDeviceMetadata(APP_CONFIG.appVersion);
    return apiRequest(`/lessons/${lessonId}/download`, {
      method: 'POST',
      body: {
        ...(qualityLabel ? { qualityLabel } : {}),
        forceRedownload: Boolean(forceRedownload),
        deviceId: device.deviceId,
      },
    });
  },

  async getDownloadStatus(downloadId) {
    return apiRequest(`/downloads/${downloadId}/status`);
  },

  async syncDownloadStatus(downloadId, payload) {
    return apiRequest(`/downloads/${downloadId}/status`, {
      method: 'PATCH',
      body: payload,
    });
  },

  async getDownloadManifest(downloadId) {
    return apiRequest(`/downloads/${downloadId}/manifest`);
  },

  async listMyDownloads() {
    return apiRequest('/downloads');
  },

  async refreshOfflineLease() {
    return apiRequest('/downloads/lease/refresh', { method: 'POST', body: {} });
  },

  async deleteMyDownload(downloadId) {
    return apiRequest(`/downloads/${downloadId}`, { method: 'DELETE' });
  },

  async saveLessonProgress(lessonId, { positionSeconds, durationSeconds, markCompleted = false }) {
    return apiRequest(`/lessons/${lessonId}/progress`, {
      method: 'POST',
      body: { positionSeconds, durationSeconds, markCompleted },
    });
  },
};
