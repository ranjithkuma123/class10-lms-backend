import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext.jsx';
import { NetworkProvider } from '../context/NetworkContext.jsx';
import { AppRoutes } from '../App.jsx';
import { lmsApi } from '../services/lmsApi.js';
import * as nativeBridge from '../services/nativeBridge.js';
import { clearTokens } from '../services/apiClient.js';

function renderLogin() {
  return render(
    <NetworkProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </NetworkProvider>
  );
}

describe('Integrated 6-Screen Student Login Flow (SIM + Face + Device + Subscription)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    await clearTokens();
  });

  it('walks through Screen 1 (Credentials) -> Screen 2 (SIM + Honest Fallback) -> Screen 3 (Face Liveness) -> Screen 4 (Device) -> Screen 5 (Subscription) -> Screen 6 (Dashboard)', async () => {
    vi.spyOn(lmsApi, 'login').mockResolvedValue({
      challengeRequired: true,
      challengeId: 'chal-1',
      loginChallengeToken: 'preauth.jwt.token',
      student: {
        id: 'stu-1',
        fullName: 'Ananya Rao',
        studentCode: 'AP10-1234',
        maskedPhone: '+91 ******3210',
        phoneVerified: true,
        faceEnrolled: true,
      },
      requirements: {
        simRequired: true,
        faceRequired: true,
        faceEnrolled: true,
        deviceRequired: true,
      },
      simProvider: {
        providerName: 'none',
        available: false,
        productionReady: false,
        isMock: false,
      },
      subscription: {
        status: 'active',
        isActive: true,
        expiresAt: '2027-06-01T00:00:00Z',
      },
    });

    vi.spyOn(nativeBridge, 'getSimNetworkCapabilities').mockResolvedValue({
      networkType: 'wifi',
      hasCellularTransport: false,
      isWifiActive: true,
      isRoaming: false,
    });

    vi.spyOn(lmsApi, 'initiateLoginSimVerification').mockResolvedValue({
      attemptId: 'att-sim-1',
      status: 'unavailable',
      maskedPhone: '+91 ******3210',
      providerName: 'none',
      productionReady: false,
      isMock: false,
      failureCode: 'SIM_PROVIDER_NOT_CONFIGURED',
      failureReason: 'Carrier SIM verification unavailable on Wi-Fi/unconfigured server.',
      fallbackAvailable: true,
      fallbackMethod: 'otp_registered_mobile',
    });

    vi.spyOn(lmsApi, 'verifyLoginSimStatus')
      .mockResolvedValueOnce({
        challengeId: 'otp-ch-1',
        maskedPhone: '+91 ******3210',
        devSandboxOtp: '654321',
        simPresenceVerified: false,
      })
      .mockResolvedValueOnce({
        verified: true,
        simVerified: false,
        otpFallbackVerified: true,
      });

    vi.spyOn(lmsApi, 'requestLoginFaceChallenge').mockResolvedValue({
      challengeNonce: 'f'.repeat(48),
      steps: ['LOOK_LEFT', 'BLINK_BOTH_EYES', 'LOOK_UP_SLIGHTLY'],
    });
    vi.spyOn(nativeBridge, 'requestCameraPermissionForFace').mockResolvedValue({
      granted: true,
      state: 'granted',
    });
    vi.spyOn(nativeBridge, 'startNativeFaceSession').mockResolvedValue({
      outcome: 'passed',
      similarityScore: 0.92,
      livenessScore: 0.89,
      challengesPassed: ['LOOK_LEFT', 'BLINK_BOTH_EYES', 'LOOK_UP_SLIGHTLY'],
    });
    vi.spyOn(lmsApi, 'verifyLoginFaceAttempt').mockResolvedValue({
      verified: true,
      similarityScore: 0.92,
      livenessScore: 0.89,
    });

    vi.spyOn(nativeBridge, 'getDeviceMetadata').mockResolvedValue({
      deviceId: 'android-dev-01',
      deviceName: 'iQOO Test Phone',
      platform: 'android',
    });
    vi.spyOn(nativeBridge, 'getOrCreateDeviceKeyPair').mockResolvedValue({
      publicKeyFingerprint: 'a'.repeat(64),
      hardwareAttestationLevel: 'tee',
    });
    vi.spyOn(lmsApi, 'verifyLoginDeviceWithKeystore').mockResolvedValue({
      verified: true,
      deviceName: 'iQOO Test Phone',
      signatureVerified: true,
    });
    vi.spyOn(lmsApi, 'getStudentLoginVerificationStatus').mockResolvedValue({
      subscription: {
        status: 'active',
        isActive: true,
        expiresAt: '2027-06-01T00:00:00Z',
      },
    });
    vi.spyOn(lmsApi, 'completeStudentLogin').mockResolvedValue({
      user: {
        id: 'stu-1',
        fullName: 'Ananya Rao',
        email: 'ananya@ap10.in',
        phoneVerified: true,
        board: 'AP',
        studentCode: 'AP10-1234',
      },
      device: { id: 'd1', deviceName: 'iQOO Test Phone' },
      tokens: { accessToken: 'acc-final', refreshToken: 'ref-final' },
      subscription: { status: 'active', isActive: true, expiresAt: '2027-06-01T00:00:00Z' },
    });
    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-1',
        fullName: 'Ananya Rao',
        email: 'ananya@ap10.in',
        phoneVerified: true,
        board: 'AP',
        studentCode: 'AP10-1234',
      },
      device: { id: 'd1', deviceName: 'iQOO Test Phone' },
      subscription: { status: 'active', isActive: true, expiresAt: '2027-06-01T00:00:00Z' },
    });
    vi.spyOn(lmsApi, 'getDashboard').mockResolvedValue({
      student: { fullName: 'Ananya Rao', board: 'AP', studentCode: 'AP10-1234' },
      subscription: { status: 'active', isActive: true, daysRemaining: 360, expiresAt: '2027-06-01T00:00:00Z' },
      stats: { totalSubjects: 1, completedLessons: 2, inProgressLessons: 1 },
      subjects: [],
      recentProgress: [],
    });
    vi.spyOn(lmsApi, 'getStudentHome').mockResolvedValue({
      student: { fullName: 'Ananya Rao', board: 'AP', studentCode: 'AP10-1234' },
      subscription: { status: 'active', isActive: true, daysRemaining: 360, expiresAt: '2027-06-01T00:00:00Z' },
      stats: { totalSubjects: 1, completedLessons: 2, inProgressLessons: 1 },
      subjects: [],
      recentProgress: [],
      upcomingExams: [],
      notificationsUnread: 0,
      appConfig: {},
    });

    renderLogin();

    // SCREEN 1
    fireEvent.change(await screen.findByLabelText(/Registration Number/i), {
      target: { value: 'AP10-1234' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'Password@123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign In Securely/i }));

    // SCREEN 2 — SIM Verification + Honest OTP Fallback
    expect(await screen.findByText(/Verifying your registered mobile number/i)).toBeInTheDocument();
    expect((await screen.findAllByText(/\+91 \*\*\*\*\*\*3210/)).length).toBeGreaterThan(0);
    const sendOtpBtn = await screen.findByRole('button', { name: /Send OTP to Registered Number/i });
    fireEvent.click(sendOtpBtn);
    expect(await screen.findByTestId('login-sim-sandbox-otp')).toHaveTextContent('654321');
    fireEvent.change(screen.getByLabelText(/Registered Mobile Fallback OTP/i), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify Registered Mobile OTP/i }));

    // SCREEN 3 — Face Authentication
    expect(await screen.findByText(/Verify your identity/i)).toBeInTheDocument();
    expect(screen.getByText(/Face Alignment Guide/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Start Live Face Check/i }));
    expect(await screen.findByText(/Face & Liveness Verified!/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue to Device Verification/i }));

    // SCREEN 4 — Device Verification
    expect(await screen.findByRole('heading', { name: /Device Verification/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Verify Registered Device/i }));

    // SCREEN 5 — Subscription Validation
    expect(await screen.findByRole('heading', { name: /Subscription Validation/i })).toBeInTheDocument();
    expect(screen.getByText(/Active Class 10 Pass/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Complete Sign-In & Open Dashboard/i }));

    // SCREEN 6 — Authenticated Dashboard
    expect(await screen.findByText(/Hello, Ananya/i)).toBeInTheDocument();
  });
});
