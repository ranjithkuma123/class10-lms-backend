import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw, KeyRound, Sun, Users, CameraOff } from 'lucide-react';

const FAILURE_GUIDANCE = {
  spoof_suspected: {
    title: 'Spoof or Replay Suspected',
    tips: 'Hold your live Android phone steadily in natural light. Printed photos or video screens are rejected by anti-spoofing.',
  },
  poor_lighting: {
    title: 'Poor Lighting Detected',
    tips: 'Move to a well-lit area facing a lamp or window without strong backlight behind your head.',
  },
  multiple_faces: {
    title: 'Multiple Faces Detected',
    tips: 'Ensure only the registered student is visible inside the camera frame.',
  },
  permission_denied: {
    title: 'Camera Permission Required',
    tips: 'Grant Camera permission in Android App Settings to test live verification, or fall back to Mobile OTP.',
  },
  camera_unavailable: {
    title: 'Camera Unavailable',
    tips: 'Front camera hardware / CameraX is unavailable on this browser or device. Continue with Mobile OTP.',
  },
  mismatch: {
    title: 'Face Did Not Match Template',
    tips: 'Verify only the enrolled student uses this registered handset, or re-enroll in good lighting.',
  },
  liveness_failed: {
    title: 'Liveness Challenge Incomplete',
    tips: 'Follow each on-screen head turn, smile, or blink prompt before the timer expires.',
  },
};

export function VerificationFailurePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const outcome = state.outcome || 'liveness_failed';
  const guidance = FAILURE_GUIDANCE[outcome] || FAILURE_GUIDANCE.liveness_failed;
  const reason = state.reason || guidance.tips;
  const returnTo = state.returnTo || '/face-verify';

  const Icon =
    outcome === 'poor_lighting'
      ? Sun
      : outcome === 'multiple_faces'
        ? Users
        : outcome === 'camera_unavailable' || outcome === 'permission_denied'
          ? CameraOff
          : AlertTriangle;

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 460 }}>
        <div className="signup-form-card" style={{ textAlign: 'center', padding: '26px 20px' }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: '#fef2f2',
              color: '#dc2626',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 12,
            }}
          >
            <Icon size={26} />
          </div>

          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#dc2626', marginBottom: 4 }}>
            VERIFICATION INCOMPLETE ({outcome.toUpperCase()})
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: '1.35rem', fontWeight: 800, color: '#0f214d' }}>
            {guidance.title}
          </h1>
          <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
            {reason}
          </p>

          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.8rem',
              color: '#334155',
              marginBottom: 18,
              textAlign: 'left',
            }}
          >
            <strong>Recovery Tip:</strong> {guidance.tips}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => navigate(returnTo, { replace: true })}
              style={{ minHeight: 46 }}
            >
              <RefreshCw size={16} />
              <span>Try Face Verification Again</span>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => navigate('/verify-mobile', { state: { purpose: 'login_step_up', returnTo: '/profile' } })}
              style={{ minHeight: 42 }}
            >
              <KeyRound size={16} />
              <span>Use Mobile OTP Verification Instead</span>
            </button>

            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => navigate('/profile', { replace: true })}
              style={{ minHeight: 40 }}
            >
              Back to Profile Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
