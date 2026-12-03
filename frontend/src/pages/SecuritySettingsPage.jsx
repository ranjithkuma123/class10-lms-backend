import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, KeyRound, Lock, Phone, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { AppLayout } from '../components/common/AppLayout.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';

export function SecuritySettingsPage() {
  const { user, device, logout } = useAuth();
  const navigate = useNavigate();

  const [devices, setDevices] = useState([]);
  const [requests, setRequests] = useState([]);

  useEffect(() => {
    lmsApi.listDevices().then((d) => setDevices(d.devices || [])).catch(() => {});
    lmsApi.listReplacementRequests().then((r) => setRequests(r.requests || [])).catch(() => {});
  }, []);

  const activeDevice = devices.find((d) => d.isActive) || device;
  const pendingReq = requests.find((r) => r.status === 'pending');

  return (
    <AppLayout title="Security Center" showBack>
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <ShieldCheck size={20} color="#10b981" />
          <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800 }}>Account Identity Posture</h3>
        </div>
        <div style={{ fontSize: '0.82rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Phone size={15} /> Verified Mobile:
            </span>
            <strong>{user?.phoneE164 || user?.phone || 'Unverified'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Smartphone size={15} /> Bound Device (Max 1):
            </span>
            <strong>{activeDevice?.deviceName || 'Registered Handset'}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Lock size={15} /> Active Session Policy:
            </span>
            <strong style={{ color: '#047857' }}>Single Session Enforced</strong>
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: '4px 0', marginBottom: 14 }}>
        <button
          type="button"
          className="profile-menu-row"
          onClick={() => navigate('/verify-mobile', { state: { purpose: 'profile_phone_change', returnTo: '/security-settings' } })}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <KeyRound size={18} color="#1e64f0" /> Update Mobile Number (OTP Verified)
          </span>
        </button>

        <button type="button" className="profile-menu-row" onClick={() => navigate('/device-binding')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <Smartphone size={18} color="#1e64f0" /> Verify Hardware Keystore Binding
          </span>
        </button>

        <button type="button" className="profile-menu-row" onClick={() => navigate('/device-replacement')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <RefreshCw size={18} color="#f59e0b" /> Request Admin Device Replacement{' '}
            {pendingReq ? '(Pending)' : ''}
          </span>
        </button>

        <button type="button" className="profile-menu-row" onClick={() => navigate('/face-enrollment')}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <Camera size={18} color="#10b981" /> Face Auth Prototype {user?.faceEnrolled ? '(Enrolled)' : '(Optional)'}
          </span>
        </button>
      </div>

      <button
        type="button"
        className="btn btn-soft-danger btn-block"
        onClick={() => logout({ allDevices: true })}
      >
        Revoke Session &amp; Sign Out
      </button>
    </AppLayout>
  );
}
