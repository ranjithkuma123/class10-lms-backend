import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Cpu, KeyRound, ShieldCheck, Smartphone, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { getDeviceMetadata, getOrCreateDeviceKeyPair } from '../services/nativeBridge.js';

export function DeviceRegistrationPage() {
  const { user, subscription, refreshProfile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const [deviceMeta, setDeviceMeta] = useState(null);
  const [keyInfo, setKeyInfo] = useState(null);
  const [binding, setBinding] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([getDeviceMetadata().catch(() => null), getOrCreateDeviceKeyPair().catch(() => null)]).then(
      ([meta, kp]) => {
        if (!active) return;
        setDeviceMeta(meta);
        setKeyInfo(kp);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  const handleBindDevice = async () => {
    setError(null);
    setBinding(true);
    try {
      const purpose = state.purpose || 'first_bind';
      await lmsApi.bindCurrentDevice({ userId: user?.id, purpose });
      await refreshProfile();
      if (subscription?.isActive) {
        navigate('/dashboard', { replace: true });
      } else {
        navigate(state.returnTo || '/subscription', { replace: true });
      }
    } catch (err) {
      if (err.code === 'DEVICE_LIMIT_REACHED') {
        navigate('/existing-device-warning', {
          replace: true,
          state: {
            boundDeviceName: err.details?.boundDeviceName || 'your registered device',
            message: err.message,
          },
        });
        return;
      }
      if (err.code === 'DEVICE_REVOKED_REPLACEMENT_REQUIRED' || err.code === 'DEVICE_KEY_MISMATCH') {
        navigate('/device-mismatch', {
          replace: true,
          state: {
            reasonCode: err.code,
            message: err.message,
            boundDeviceName: err.details?.deviceName || err.details?.boundDeviceName,
          },
        });
        return;
      }
      setError(err.message || 'Device binding failed. Please try again.');
    } finally {
      setBinding(false);
    }
  };

  const levelLabel =
    keyInfo?.hardwareAttestationLevel === 'strongbox'
      ? 'StrongBox Hardware Security Module'
      : keyInfo?.hardwareAttestationLevel === 'tee'
        ? 'Android TEE Hardware Keystore'
        : keyInfo?.hardwareAttestationLevel === 'web_ephemeral'
          ? 'Browser WebCrypto P-256 (Dev/Web)'
          : 'Software ECDSA Keystore';

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 460 }}>
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--primary)' }}>
            ONE STUDENT · ONE DEVICE SECURITY
          </div>
          <h1 style={{ margin: '4px 0 6px', fontSize: '1.45rem', fontWeight: 800, color: '#0f214d' }}>
            Bind This Android Device
          </h1>
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#526586' }}>
            Your Class 10 LMS account links cryptographically to this single device to protect your
            subscription from credential sharing.
          </p>
        </div>

        {error && (
          <div role="alert" className="auth-error-banner">
            {error}
          </div>
        )}

        <div className="signup-form-card">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 18 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <Smartphone size={18} color="#1e64f0" />
              <div>
                <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Device Model</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700, color: '#0f214d' }}>
                  {deviceMeta?.deviceName || 'Detecting device...'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <Cpu size={18} color="#10b981" />
              <div>
                <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>Key Storage Protection</div>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#047857' }}>{levelLabel}</div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <KeyRound size={18} color="#6366f1" />
              <div style={{ overflow: 'hidden' }}>
                <div style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: 600 }}>
                  ECDSA P-256 Key Fingerprint
                </div>
                <div
                  style={{
                    fontSize: '0.75rem',
                    fontFamily: 'monospace',
                    color: '#334155',
                    wordBreak: 'break-all',
                  }}
                >
                  {keyInfo?.publicKeyFingerprint
                    ? `${keyInfo.publicKeyFingerprint.slice(0, 16)}...${keyInfo.publicKeyFingerprint.slice(-12)}`
                    : 'Preparing cryptographic key...'}
                </div>
              </div>
            </div>
          </div>

          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.78rem',
              color: '#1e3a8a',
              marginBottom: 16,
              display: 'flex',
              gap: 8,
            }}
          >
            <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Policy Notice:</strong> Only 1 active phone can access this account. Switching
              phones later requires Admin Device Replacement approval.
            </span>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={handleBindDevice}
            disabled={binding}
            style={{ minHeight: 48, marginBottom: 10 }}
          >
            <span>{binding ? 'Verifying Hardware Key...' : 'Bind This Device Securely'}</span>
            <ArrowRight size={18} />
          </button>

          <button
            type="button"
            className="btn btn-outline btn-block"
            onClick={() => logout()}
            style={{ minHeight: 42 }}
          >
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
}
