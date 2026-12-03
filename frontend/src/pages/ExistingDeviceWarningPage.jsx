import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lock, Smartphone, ShieldCheck, ArrowLeft } from 'lucide-react';

export function ExistingDeviceWarningPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const boundDeviceName = state.boundDeviceName || 'your primary Android phone';
  const details =
    state.message ||
    `This Class 10 student account is already bound to "${boundDeviceName}". Only one active registered device is permitted per student.`;

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 460 }}>
        <div className="signup-form-card" style={{ padding: '24px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 12,
                background: '#fffbeb',
                color: '#d97706',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Lock size={22} />
            </div>
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b45309' }}>
                ACCOUNT ALREADY BOUND TO ANOTHER DEVICE
              </div>
              <h1 style={{ margin: '2px 0 0', fontSize: '1.25rem', fontWeight: 800, color: '#0f214d' }}>
                Single-Device Protection Active
              </h1>
            </div>
          </div>

          <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: '#475569', lineHeight: 1.55 }}>
            {details}
          </p>

          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 12,
              padding: '12px',
              marginBottom: 14,
              fontSize: '0.82rem',
              color: '#0f214d',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 4 }}>
              <Smartphone size={16} color="#1e64f0" />
              <span>Authorized Device: {boundDeviceName}</span>
            </div>
            <div style={{ color: '#475569', fontSize: '0.78rem' }}>
              Your existing session on that device remains active and protected.
            </div>
          </div>

          <div
            style={{
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.78rem',
              color: '#065f46',
              display: 'flex',
              gap: 8,
              marginBottom: 16,
            }}
          >
            <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Lost your phone or upgraded devices? Contact Ramu Tech Academy support or submit an Admin
              Device Replacement Request.
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => navigate('/device-replacement')}
              style={{ minHeight: 46 }}
            >
              Request Device Replacement
            </button>
            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => navigate('/login', { replace: true })}
              style={{ minHeight: 42 }}
            >
              <ArrowLeft size={16} />
              <span>Return to Sign In</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
