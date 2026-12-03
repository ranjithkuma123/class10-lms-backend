import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, KeyRound, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { maskPhoneE164, normalizePhoneToE164 } from '../utils/phoneE164.js';

export function OtpVerificationPage() {
  const { user, subscription, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const initialPhone = state.phoneE164 || user?.phoneE164 || user?.phone || '';
  const purpose = state.purpose || (user?.phoneVerified ? 'profile_phone_change' : 'signup');

  const [phoneE164] = useState(() => {
    try {
      return initialPhone ? normalizePhoneToE164(initialPhone) : '';
    } catch {
      return initialPhone;
    }
  });
  const [otp, setOtp] = useState('');
  const [devSandboxOtp, setDevSandboxOtp] = useState(state.devSandboxOtp || null);
  const [cooldown, setCooldown] = useState(state.phoneE164 ? 30 : 0);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || !phoneE164) return;
    setError(null);
    setStatusMsg(null);
    setResending(true);
    try {
      const res = await lmsApi.sendMobileOtp({ phone: phoneE164, purpose });
      setCooldown(res.cooldownSeconds || 30);
      setDevSandboxOtp(res.devSandboxOtp || null);
      setStatusMsg(`A new 6-digit OTP was sent to ${maskPhoneE164(phoneE164)}.`);
    } catch (err) {
      setError(err.message || 'Unable to resend OTP.');
    } finally {
      setResending(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    const cleanedOtp = otp.replace(/\D/g, '').trim();
    if (!/^[0-9]{6}$/.test(cleanedOtp)) {
      setError('Please enter the 6-digit numeric verification code.');
      return;
    }

    setVerifying(true);
    try {
      await lmsApi.verifyMobileOtp({ phone: phoneE164, otp: cleanedOtp, purpose });
      await refreshProfile();
      if (purpose === 'profile_phone_change') {
        navigate('/profile', { replace: true });
      } else if (subscription?.isActive) {
        navigate('/dashboard', { replace: true });
      } else {
        navigate(state.returnTo || '/subscription', {
          replace: true,
          state: { justVerifiedPhone: true },
        });
      }
    } catch (err) {
      setError(err.message || 'OTP verification failed. Please check the code.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 440 }}>
        <div className="signup-top-row">
          <button
            type="button"
            className="icon-btn"
            style={{ background: '#ffffff', color: '#0f214d', boxShadow: 'var(--shadow-sm)' }}
            onClick={() => navigate('/verify-mobile', { state: { phone: phoneE164, purpose } })}
            aria-label="Change Mobile Number"
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--primary)' }}>
              ENTER OTP CODE
            </div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              {phoneE164 ? maskPhoneE164(phoneE164) : 'Mobile Check'}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: '1.45rem', fontWeight: 800, color: '#0f214d' }}>
            Enter 6-Digit Code
          </h1>
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#526586' }}>
            Enter the verification code sent to{' '}
            <strong>{phoneE164 ? maskPhoneE164(phoneE164) : 'your mobile number'}</strong>.
          </p>
        </div>

        {error && (
          <div role="alert" className="auth-error-banner">
            {error}
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            style={{
              background: '#e6f9f1',
              color: '#047857',
              borderRadius: 12,
              padding: '9px 12px',
              fontWeight: 700,
              fontSize: '0.82rem',
              marginBottom: 12,
            }}
          >
            {statusMsg}
          </div>
        )}

        {devSandboxOtp && (
          <div
            data-testid="sandbox-otp-notice"
            style={{
              background: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#92400e',
              borderRadius: 12,
              padding: '9px 12px',
              fontSize: '0.82rem',
              fontWeight: 700,
              marginBottom: 12,
            }}
          >
            Local Test Sandbox OTP: <span style={{ letterSpacing: 2 }}>{devSandboxOtp}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="signup-form-card" noValidate>
          <div className="input-group">
            <label className="input-label" htmlFor="otp-code-input">
              6-Digit Verification Code
            </label>
            <div className="pill-input-wrap">
              <KeyRound size={18} color="#1152d4" />
              <input
                id="otp-code-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit OTP"
                autoComplete="one-time-code"
                style={{ letterSpacing: '0.2em', fontWeight: 700 }}
                required
              />
            </div>
          </div>

          <button
            className="btn btn-primary btn-block"
            type="submit"
            disabled={verifying || !phoneE164}
            style={{ minHeight: 48, fontSize: '0.96rem', marginBottom: 12 }}
          >
            <CheckCircle2 size={18} />
            <span>{verifying ? 'Verifying...' : 'Verify Mobile Number'}</span>
          </button>

          <button
            type="button"
            className="btn btn-outline btn-block"
            disabled={cooldown > 0 || resending || !phoneE164}
            onClick={handleResend}
            style={{ minHeight: 42, fontSize: '0.86rem' }}
          >
            <RefreshCw size={15} />
            <span>
              {cooldown > 0
                ? `Resend OTP in ${cooldown}s`
                : resending
                  ? 'Resending...'
                  : 'Resend OTP'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
