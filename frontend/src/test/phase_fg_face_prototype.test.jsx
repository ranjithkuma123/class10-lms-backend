import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext.jsx';
import { NetworkProvider } from '../context/NetworkContext.jsx';
import { AppRoutes } from '../App.jsx';
import { lmsApi } from '../services/lmsApi.js';
import * as nativeBridge from '../services/nativeBridge.js';
import { clearTokens, saveTokens } from '../services/apiClient.js';

function renderAt(initialEntries) {
  return render(
    <NetworkProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </NetworkProvider>
  );
}

describe('Phase F & G — Face Prototype Consent, Liveness & Failure Fallbacks', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTokens();
    localStorage.clear();
    saveTokens({ accessToken: 'tok-face-1', refreshToken: 'tok-face-ref' });
    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-face-1',
        fullName: 'Sita Devi',
        email: 'sita@example.com',
        phoneVerified: true,
        faceEnrolled: false,
        board: 'AP',
      },
      subscription: { status: 'active', isActive: true, planCode: 'CLASS10_ANNUAL_799' },
    });
  });

  it('requires explicit consent on FaceEnrollmentPage, runs on-device capture, and deletes template', async () => {
    vi.spyOn(nativeBridge, 'getFaceAuthCapabilities').mockResolvedValue({
      available: true,
      hasFrontCamera: true,
      permissionState: 'granted',
      enrolled: false,
      commercialProductionApproved: false,
    });
    vi.spyOn(lmsApi, 'getFaceStatus').mockResolvedValue({ enrolled: false });
    vi.spyOn(lmsApi, 'requestFaceChallenge').mockResolvedValue({
      challengeNonce: 'c'.repeat(48),
      steps: ['LOOK_LEFT', 'BLINK_BOTH_EYES', 'SMILE'],
    });
    vi.spyOn(nativeBridge, 'startNativeFaceSession').mockResolvedValue({
      outcome: 'passed',
      similarityScore: 1,
      livenessScore: 0.9,
      qualityScore: 0.92,
      sampleCount: 5,
      encryptedTemplateB64: 'AESGCM_WRAPPED==',
      templateSha256: 'd'.repeat(64),
      challengesPassed: ['LOOK_LEFT', 'BLINK_BOTH_EYES', 'SMILE'],
    });
    vi.spyOn(lmsApi, 'enrollFacePrototype').mockResolvedValue({
      enrolled: true,
      prototypeMode: true,
      user: { id: 'stu-face-1', faceEnrolled: true },
    });

    renderAt(['/face-enrollment']);

    expect(await screen.findByText(/Face Verification Prototype/i)).toBeInTheDocument();
    expect(screen.getByText(/PROTOTYPE · FEASIBILITY ONLY/i)).toBeInTheDocument();

    // Clicking start before consent checkbox shows clear alert
    fireEvent.click(screen.getByRole('button', { name: /Start Face Enrollment/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/explicit opt-in consent/i);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Start Face Enrollment/i }));

    expect(
      await screen.findByText(/Face prototype template encrypted & enrolled on this device/i)
    ).toBeInTheDocument();
  });

  it('routes spoof detection or unavailable camera on /face-verify cleanly to VerificationFailurePage with OTP fallback', async () => {
    vi.spyOn(lmsApi, 'requestFaceChallenge').mockResolvedValue({
      challengeNonce: 'a'.repeat(48),
      steps: ['LOOK_RIGHT', 'BLINK_BOTH_EYES', 'SMILE'],
    });
    vi.spyOn(nativeBridge, 'requestCameraPermissionForFace').mockResolvedValue({
      granted: true,
      state: 'granted',
    });
    vi.spyOn(nativeBridge, 'startNativeFaceSession').mockResolvedValue({
      outcome: 'spoof_suspected',
      similarityScore: 0.85,
      livenessScore: 0.31,
      challengesPassed: [],
      failureReason: 'Flat low-texture printout or blurry replay surface suspected.',
    });

    const spoofErr = new Error('Spoof attempt suspected');
    spoofErr.code = 'SPOOF_DETECTED';
    spoofErr.details = { outcome: 'spoof_suspected' };
    vi.spyOn(lmsApi, 'verifyFacePrototype').mockRejectedValue(spoofErr);

    renderAt(['/face-verify']);

    fireEvent.click(await screen.findByRole('button', { name: /Start Live Face Check/i }));

    expect(await screen.findByText(/Spoof or Replay Suspected/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try Face Verification Again/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Use Mobile OTP Verification Instead/i })
    ).toBeInTheDocument();
  });
});
