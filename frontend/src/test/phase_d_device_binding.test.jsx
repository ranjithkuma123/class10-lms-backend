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

function renderAt(initialEntries = ['/']) {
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

describe('Phase D — Cryptographic Device Binding UI & Replacement Warnings', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTokens();
    localStorage.clear();
  });

  it('binds hardware-backed device from /device-binding and navigates to /subscription', async () => {
    saveTokens({ accessToken: 'tok-bind-1', refreshToken: 'tok-ref-1' });
    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-bind-1',
        fullName: 'Meera Nair',
        email: 'meera@example.com',
        phoneVerified: true,
        board: 'AP',
      },
      subscription: { status: 'none', isActive: false },
    });
    vi.spyOn(nativeBridge, 'getDeviceMetadata').mockResolvedValue({
      deviceId: 'android-tee-001',
      deviceName: 'Pixel 8',
      manufacturer: 'Google',
      osVersion: '14',
      appVersion: '1.0.0',
      platform: 'android',
    });
    vi.spyOn(nativeBridge, 'getOrCreateDeviceKeyPair').mockResolvedValue({
      alias: 'class10_lms_device_identity_ecdsa_v1',
      algorithm: 'ECDSA_P256_SHA256',
      publicKeySpki: 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE',
      publicKeyFingerprint: 'a'.repeat(64),
      keystoreBacked: true,
      hardwareAttestationLevel: 'tee',
    });
    vi.spyOn(lmsApi, 'bindCurrentDevice').mockResolvedValue({
      outcome: 'bound',
      device: { id: 'dev-1', deviceName: 'Pixel 8', isActive: true },
    });
    vi.spyOn(lmsApi, 'getPlans').mockResolvedValue([
      { code: 'CLASS10_ANNUAL_799', name: 'Annual Plan', priceInr: 799, durationDays: 365 },
    ]);
    vi.spyOn(lmsApi, 'getSubscriptionStatus').mockResolvedValue({ status: 'none', isActive: false });

    renderAt(['/device-binding']);

    expect(await screen.findByText(/Bind This Android Device/i)).toBeInTheDocument();
    expect(await screen.findByText(/Pixel 8/i)).toBeInTheDocument();
    expect(screen.getByText(/Android TEE Hardware Keystore/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Bind This Device Securely/i }));

    expect(await screen.findByText(/Choose Your Plan/i)).toBeInTheDocument();
    expect(lmsApi.bindCurrentDevice).toHaveBeenCalledWith({
      userId: 'stu-bind-1',
      purpose: 'first_bind',
    });
  });

  it('navigates to ExistingDeviceWarningPage on DEVICE_LIMIT_REACHED during login', async () => {
    const limitErr = new Error('Account already bound to Pixel 7');
    limitErr.code = 'DEVICE_LIMIT_REACHED';
    limitErr.details = { boundDeviceName: 'Pixel 7', replacementRequired: true };
    vi.spyOn(lmsApi, 'login').mockRejectedValue(limitErr);

    renderAt(['/login']);

    fireEvent.change(await screen.findByLabelText(/Email Address or Username/i), {
      target: { value: 'student@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'Password@123' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    expect(await screen.findByText(/Single-Device Protection Active/i)).toBeInTheDocument();
    expect(screen.getByText(/Authorized Device: Pixel 7/i)).toBeInTheDocument();
  });

  it('removes student self-revoke button on ProfileSettingsPage and links to admin replacement request', async () => {
    saveTokens({ accessToken: 'tok-prof-1', refreshToken: 'tok-prof-ref' });
    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-prof-1',
        fullName: 'Arjun Verma',
        email: 'arjun@example.com',
        phoneE164: '+919876543210',
        phoneVerified: true,
        board: 'TS',
      },
      device: { id: 'dev-active-1', deviceName: 'Pixel 7' },
      subscription: { status: 'active', isActive: true, planCode: 'CLASS10_ANNUAL_799' },
    });
    vi.spyOn(lmsApi, 'listDevices').mockResolvedValue({
      devices: [
        {
          id: 'dev-active-1',
          deviceName: 'Pixel 7',
          platform: 'android',
          osVersion: '14',
          isActive: true,
          keystoreBacked: true,
          hardwareAttestationLevel: 'strongbox',
          publicKeyFingerprint: 'b'.repeat(64),
        },
      ],
      currentDeviceId: 'dev-active-1',
    });
    vi.spyOn(lmsApi, 'getPaymentHistory').mockResolvedValue([]);

    renderAt(['/profile']);

    expect(await screen.findByText(/Registered Device/i)).toBeInTheDocument();
    expect(await screen.findByText(/Keystore Hardware Locked/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Revoke/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Request Change/i })).toBeInTheDocument();
  });
});
