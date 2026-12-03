import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext.jsx';
import { NetworkProvider } from '../context/NetworkContext.jsx';
import { AppRoutes } from '../App.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { clearTokens, saveTokens } from '../services/apiClient.js';

function renderWithRoute(initialEntries = ['/signup']) {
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

describe('Phase C — Mobile Number E.164 Normalization & OTP Verification Flow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearTokens();
    localStorage.clear();
  });

  it('normalizes phone to E.164 on signup, auto-sends OTP, verifies OTP, and unlocks subscription', async () => {
    let verifiedFlag = false;
    const baseUser = {
      id: 'stu-otp-1',
      fullName: 'Kiran Kumar',
      username: 'kiran_ssc10',
      email: 'kiran@example.com',
      phone: '+919876543210',
      phoneE164: '+919876543210',
      phoneVerified: false,
      board: 'AP',
    };

    vi.spyOn(lmsApi, 'checkUsername').mockResolvedValue({ available: true });
    vi.spyOn(lmsApi, 'register').mockResolvedValue({
      user: { ...baseUser, phoneVerified: false },
      tokens: { accessToken: 'tok-access-1', refreshToken: 'tok-refresh-1' },
    });
    vi.spyOn(lmsApi, 'sendMobileOtp').mockResolvedValue({
      challengeId: 'chal-1',
      phoneE164: '+919876543210',
      maskedPhone: '+91 ******3210',
      cooldownSeconds: 30,
      providerMode: 'local_test_sandbox',
      devSandboxOtp: '482913',
      simPresenceVerified: false,
    });
    vi.spyOn(lmsApi, 'verifyMobileOtp').mockImplementation(async () => {
      verifiedFlag = true;
      return {
        verified: true,
        phoneE164: '+919876543210',
        user: { ...baseUser, phoneVerified: true },
      };
    });
    vi.spyOn(lmsApi, 'getMe').mockImplementation(async () => ({
      user: { ...baseUser, phoneVerified: verifiedFlag },
      subscription: { status: 'none', isActive: false },
    }));
    vi.spyOn(lmsApi, 'getPlans').mockResolvedValue([
      {
        code: 'CLASS10_ANNUAL_799',
        name: 'Annual Plan',
        priceInr: 799,
        durationDays: 365,
      },
    ]);
    vi.spyOn(lmsApi, 'getSubscriptionStatus').mockResolvedValue({
      status: 'none',
      isActive: false,
    });

    renderWithRoute(['/signup']);

    fireEvent.change(await screen.findByLabelText(/Full Name/i), {
      target: { value: 'Kiran Kumar' },
    });
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'kiran@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Username$/i), {
      target: { value: 'kiran_ssc10' },
    });
    expect(await screen.findByText(/Username is available/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/District/i), { target: { value: 'Guntur' } });
    fireEvent.change(screen.getByLabelText(/School Name/i), {
      target: { value: 'ZPHS Guntur' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'Password@123' } });
    fireEvent.change(screen.getByLabelText(/^Confirm Password$/i), {
      target: { value: 'Password@123' },
    });

    expect(await screen.findByText(/Formatted: \+919876543210/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Account & Choose Plan/i }));

    expect(await screen.findByText(/Enter 6-Digit Code/i)).toBeInTheDocument();
    expect(lmsApi.register).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '+919876543210' })
    );
    expect(screen.getByTestId('sandbox-otp-notice')).toHaveTextContent('482913');
    expect(screen.getByRole('button', { name: /Resend OTP in 30s/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/6-Digit Verification Code/i), {
      target: { value: '482913' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify Mobile Number/i }));

    expect(await screen.findByText(/Choose Your Plan/i)).toBeInTheDocument();
    expect(lmsApi.verifyMobileOtp).toHaveBeenCalledWith({
      phone: '+919876543210',
      otp: '482913',
      purpose: 'signup',
    });
  });

  it('redirects unverified authenticated students from /subscription to /verify-mobile', async () => {
    saveTokens({ accessToken: 'tok-access-unverified', refreshToken: 'tok-refresh-2' });

    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-otp-2',
        fullName: 'Sneha Reddy',
        email: 'sneha@example.com',
        phone: '+919876500001',
        phoneE164: '+919876500001',
        phoneVerified: false,
        board: 'TS',
      },
      subscription: { status: 'none', isActive: false },
    });

    renderWithRoute(['/subscription']);

    expect(await screen.findByText(/Verify Your Mobile Number/i)).toBeInTheDocument();
    expect(
      screen.getByText(/never ask for SMS inbox, Call Log, or SIM permission/i)
    ).toBeInTheDocument();
  });

  it('keeps profile phone updates OTP-gated via Change via OTP button', async () => {
    saveTokens({ accessToken: 'tok-access-verified', refreshToken: 'tok-refresh-3' });

    vi.spyOn(lmsApi, 'getMe').mockResolvedValue({
      user: {
        id: 'stu-otp-3',
        fullName: 'Sneha Reddy',
        email: 'sneha@example.com',
        phone: '+919876500001',
        phoneE164: '+919876500001',
        phoneVerified: true,
        board: 'TS',
      },
      subscription: { status: 'active', isActive: true, planCode: 'CLASS10_ANNUAL_799' },
    });
    vi.spyOn(lmsApi, 'listDevices').mockResolvedValue([]);
    vi.spyOn(lmsApi, 'getPaymentHistory').mockResolvedValue([]);

    renderWithRoute(['/profile']);

    expect(await screen.findByText('Sneha Reddy')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Profile' }));
    expect(await screen.findByText(/OTP Verified/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Change via OTP/i })).toBeInTheDocument();
  });
});
