import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ShieldAlert, Smartphone, RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

export function DeviceMismatchPage() {
  const { status, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const message =
    state.message ||
    'This phone does not match the registered hardware-bound Android device on your Class 10 LMS account.';
  const boundDeviceName = state.boundDeviceName || null;

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 460 }}>
        <div className="signup-form-card" style={{ textAlign: 'center', padding: '26px 20px' }}>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: '50%',
              background: '#fef2f2',
              color: '#dc2626',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 14,
            }}
          >
            <ShieldAlert size={28} />
          </div>

          <h1 style={{ margin: '0 0 8px', fontSize: '1.35rem', fontWeight: 800, color: '#0f214d' }}>
            Unrecognized or Revoked Device
          </h1>
          <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
            {message}
          </p>

          {boundDeviceName && (
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '10px 12px',
                fontSize: '0.82rem',
                color: '#0f214d',
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                marginBottom: 16,
              }}
            >
              <Smartphone size={16} color="#1e64f0" />
              Registered Device: {boundDeviceName}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => navigate('/device-replacement')}
              style={{ minHeight: 46 }}
            >
              <RefreshCw size={16} />
              <span>Request Admin Device Replacement</span>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => (status === 'authenticated' ? logout() : navigate('/login', { replace: true }))}
              style={{ minHeight: 42 }}
            >
              <LogOut size={16} />
              <span>{status === 'authenticated' ? 'Sign Out' : 'Back to Sign In'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
