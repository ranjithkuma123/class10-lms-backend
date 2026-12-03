import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Phone, ShieldCheck, Info } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { normalizePhoneToE164, tryNormalizePhoneToE164 } from '../utils/phoneE164.js';

export function MobileVerificationPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};
  const purpose = state.purpose || (user?.phoneVerified ? 'profile_phone_change' : 'signup');

  const [phone, setPhone] = useState(state.phone || user?.phoneE164 || user?.phone || '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const normalizedPreview = tryNormalizePhoneToE164(phone);

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError(null);
    let phoneE164;
    try {
      phoneE164 = normalizePhoneToE164(phone);
    } catch (err) {
      setError(err.message);
      return;
    }

    setSending(true);
    try {
      const res = await lmsApi.sendMobileOtp({ phone: phoneE164, purpose });
      navigate('/verify-otp', {
        replace: true,
        state: {
          phoneE164: res.phoneE164 || phoneE164,
          purpose,
          challengeId: res.challengeId,
          providerMode: res.providerMode,
          devSandboxOtp: res.devSandboxOtp || null,
          returnTo: state.returnTo || '/subscription',
        },
      });
    } catch (err) {
      setError(err.message || 'Unable to send OTP right now. Please try again.');
    } finally {
      setSending(false);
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
            onClick={() => (purpose === 'profile_phone_change' ? navigate('/profile') : logout())}
            aria-label="Back"
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--primary)' }}>
              IDENTITY VERIFICATION
            </div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              Mobile Number Check
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: '1.45rem', fontWeight: 800, color: '#0f214d' }}>
            Verify Your Mobile Number
          </h1>
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#526586' }}>
            We send a one-time verification code to protect your Class 10 subscription and prevent
            unauthorized account sharing.
          </p>
        </div>

        {error && (
          <div role="alert" className="auth-error-banner">
            {error}
          </div>
        )}

        <form onSubmit={handleSendOtp} className="signup-form-card" noValidate>
          <div className="input-group">
            <label className="input-label" htmlFor="verify-mobile-input">
              Student Mobile Number (India +91 or E.164)
            </label>
            <div className="pill-input-wrap">
              <Phone size={18} color="#10b981" />
              <input
                id="verify-mobile-input"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="10-digit number (e.g. 9876543210)"
                autoComplete="tel"
                required
              />
            </div>
            {normalizedPreview && (
              <div style={{ fontSize: '0.78rem', color: '#047857', fontWeight: 700, marginTop: 4 }}>
                Formatted E.164 Number: {normalizedPreview}
              </div>
            )}
          </div>

          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.78rem',
              color: '#1e3a8a',
              marginBottom: 14,
              display: 'flex',
              gap: 8,
            }}
          >
            <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Privacy Guarantee:</strong> We never ask for SMS inbox, Call Log, or SIM
              permission. Enter your OTP manually on the next screen.
            </span>
          </div>

          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '9px 12px',
              fontSize: '0.76rem',
              color: '#475569',
              marginBottom: 16,
              display: 'flex',
              gap: 8,
            }}
          >
            <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              OTP confirms possession of your mobile number; it does not read your physical SIM card.
            </span>
          </div>

          <button
            className="btn btn-primary btn-block"
            type="submit"
            disabled={sending}
            style={{ minHeight: 48, fontSize: '0.96rem' }}
          >
            <span>{sending ? 'Sending OTP...' : 'Send 6-Digit OTP'}</span>
            <ArrowRight size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
