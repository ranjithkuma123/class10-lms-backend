import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext.jsx';
import { NetworkProvider } from '../context/NetworkContext.jsx';
import { AppRoutes } from '../App.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { offlineDownloadService } from '../services/offlineDownloadService.js';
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

describe('Phase H & I — Device Replacement UI, Security Center & Offline Vault Revocation Coupling', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTokens();
    localStorage.clear();
    saveTokens({ accessToken: 'tok-hi-1', refreshToken: 'tok-hi-ref' });
    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-hi-1',
        fullName: 'Lavanya Rao',
        email: 'lavanya@example.com',
        phoneE164: '+919876543299',
        phoneVerified: true,
        faceEnrolled: true,
        board: 'AP',
      },
      device: { id: 'dev-hi-1', deviceName: 'Redmi Note 13' },
      subscription: { status: 'active', isActive: true, planCode: 'CLASS10_ANNUAL_799' },
    });
  });

  it('submits device replacement request on /device-replacement and renders SecuritySettingsPage', async () => {
    vi.spyOn(lmsApi, 'listReplacementRequests').mockResolvedValue({ requests: [] });
    vi.spyOn(lmsApi, 'submitReplacementRequest').mockResolvedValue({
      request: {
        id: 'req-hi-1',
        new_device_name: 'Samsung Galaxy A54',
        reason: 'Old handset touchscreen damaged permanently',
        status: 'pending',
      },
    });
    vi.spyOn(lmsApi, 'listDevices').mockResolvedValue({
      devices: [{ id: 'dev-hi-1', deviceName: 'Redmi Note 13', isActive: true }],
      currentDeviceId: 'dev-hi-1',
    });

    renderAt(['/device-replacement']);

    expect(await screen.findByText(/Request Device Replacement/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Reason for Device Change/i), {
      target: { value: 'Old handset touchscreen damaged permanently' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Replacement Request/i }));

    expect(
      await screen.findByText(/Device replacement request submitted! Admin approval/i)
    ).toBeInTheDocument();
    expect(await screen.findByText(/PENDING/i)).toBeInTheDocument();
  });

  it('wipes local offline vault on server DEVICE_REVOKED while preserving playback when genuinely offline', async () => {
    const clearSpy = vi.spyOn(offlineDownloadService, 'clearDownloadsOnLogout').mockResolvedValue({ cleared: true });
    const expireSpy = vi.spyOn(offlineDownloadService, 'expireLocalOfflineLease').mockResolvedValue();

    // 1. Offline network outage (status 0) must NOT wipe or expire legitimate student vault
    const netErr = new Error('Offline');
    netErr.status = 0;
    netErr.code = 'NETWORK_OFFLINE';
    vi.spyOn(lmsApi, 'refreshOfflineLease').mockRejectedValueOnce(netErr);

    await offlineDownloadService.refreshOfflineLease({ studentId: 'stu-hi-1' });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(expireSpy).not.toHaveBeenCalled();

    // 2. Server revocation (401 DEVICE_REVOKED) MUST wipe local vault & expire lease immediately
    const revokeErr = new Error('Device was revoked by Admin');
    revokeErr.status = 401;
    revokeErr.code = 'DEVICE_REVOKED';
    vi.spyOn(lmsApi, 'refreshOfflineLease').mockRejectedValueOnce(revokeErr);

    await offlineDownloadService.refreshOfflineLease({ studentId: 'stu-hi-1' });
    expect(clearSpy).toHaveBeenCalledWith({ studentId: 'stu-hi-1' });
    expect(expireSpy).toHaveBeenCalledWith({ studentId: 'stu-hi-1' });
  });
});
