import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera, CheckCircle2, Info, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';
import {
  deleteNativeFaceTemplate,
  getFaceAuthCapabilities,
  requestCameraPermissionForFace,
  startNativeFaceSession,
} from '../services/nativeBridge.js';

export function FaceEnrollmentPage() {
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [capabilities, setCapabilities] = useState(null);
  const [statusInfo, setStatusInfo] = useState(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      getFaceAuthCapabilities().catch(() => null),
      lmsApi.getFaceStatus().catch(() => null),
    ]).then(([cap, st]) => {
      if (!mounted) return;
      setCapabilities(cap);
      setStatusInfo(st);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleEnroll = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!consentChecked) {
      setError('Please provide explicit opt-in consent before starting face enrollment.');
      return;
    }

    setBusy(true);
    try {
      const challenge = await lmsApi.requestFaceChallenge({ attemptType: 'enrollment' });

      if (capabilities?.permissionState !== 'granted') {
        const perm = await requestCameraPermissionForFace();
        if (!perm?.granted) {
          await lmsApi
            .enrollFacePrototype({
              challengeNonce: challenge.challengeNonce,
              consentGranted: true,
              outcome: perm?.state === 'camera_unavailable' ? 'camera_unavailable' : 'permission_denied',
              failureReason: 'Camera permission not granted or front camera unavailable.',
            })
            .catch(() => {});
          navigate('/face-failed', {
            replace: true,
            state: {
              outcome: perm?.state === 'camera_unavailable' ? 'camera_unavailable' : 'permission_denied',
              reason:
                perm?.state === 'camera_unavailable'
                  ? 'CameraX front-facing camera is unavailable on this device.'
                  : 'Camera permission was denied. Enable Camera access in Android Settings or continue using OTP verification.',
              returnTo: '/face-enrollment',
            },
          });
          return;
        }
      }

      const captureResult = await startNativeFaceSession({
        mode: 'enroll',
        userId: user?.id || '',
        steps: challenge.steps,
      });

      if (captureResult.outcome !== 'passed') {
        await lmsApi
          .enrollFacePrototype({
            challengeNonce: challenge.challengeNonce,
            consentGranted: true,
            outcome: captureResult.outcome,
            livenessScore: captureResult.livenessScore || 0,
            challengesPassed: captureResult.challengesPassed || [],
            failureReason: captureResult.failureReason || '',
          })
          .catch(() => {});
        navigate('/face-failed', {
          replace: true,
          state: {
            outcome: captureResult.outcome,
            reason: captureResult.failureReason || 'Face enrollment check did not pass.',
            returnTo: '/face-enrollment',
          },
        });
        return;
      }

      await lmsApi.enrollFacePrototype({
        challengeNonce: challenge.challengeNonce,
        consentGranted: true,
        consentVersion: 'face_proto_v1',
        encryptedTemplateB64: captureResult.encryptedTemplateB64,
        templateSha256: captureResult.templateSha256,
        modelVersion: captureResult.modelVersion || 'mlkit_geometric_prototype_v1',
        livenessModelVersion: captureResult.livenessModelVersion || 'passive_yuv_and_active_pose_v1',
        qualityScore: captureResult.qualityScore || 0.9,
        livenessScore: captureResult.livenessScore || 0.85,
        sampleCount: captureResult.sampleCount || 3,
        challengesPassed: captureResult.challengesPassed || challenge.steps,
        outcome: 'passed',
      });

      await refreshProfile();
      setSuccessMsg('Face prototype template encrypted & enrolled on this device.');
    } catch (err) {
      setError(err.message || 'Face enrollment failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await deleteNativeFaceTemplate();
      await lmsApi.deleteFaceTemplate();
      await refreshProfile();
      setStatusInfo((s) => (s ? { ...s, enrolled: false } : s));
      setSuccessMsg('Your encrypted face prototype template has been permanently erased.');
    } catch (err) {
      setError(err.message || 'Failed to delete face template.');
    } finally {
      setBusy(false);
    }
  };

  const isEnrolled = Boolean(statusInfo?.enrolled || user?.faceEnrolled);

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 460 }}>
        <div className="signup-top-row">
          <button
            type="button"
            className="icon-btn"
            style={{ background: '#ffffff', color: '#0f214d', boxShadow: 'var(--shadow-sm)' }}
            onClick={() => navigate('/profile')}
            aria-label="Back to Profile"
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b45309' }}>
              PROTOTYPE · FEASIBILITY ONLY
            </div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              Face Authentication Setup
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 800, color: '#0f214d' }}>
            Face Verification Prototype
          </h1>
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#526586' }}>
            Optional prototype testing active liveness (head movement + blink) and on-device Keystore
            AES-256-GCM vector protection.
          </p>
        </div>

        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: '0.78rem',
            color: '#92400e',
            marginBottom: 14,
            display: 'flex',
            gap: 8,
          }}
        >
          <Info size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            <strong>Prototype &amp; Privacy Disclosure:</strong> Experimental feasibility mode only — it
            does <strong>not</strong> replace Mobile OTP or Device Binding. Zero raw photos are stored
            or uploaded to the server.
          </span>
        </div>

        {error && (
          <div role="alert" className="auth-error-banner">
            {error}
          </div>
        )}
        {successMsg && (
          <div
            role="status"
            style={{
              background: '#e6f9f1',
              color: '#047857',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.84rem',
              fontWeight: 700,
              marginBottom: 12,
            }}
          >
            {successMsg}
          </div>
        )}

        <div className="signup-form-card">
          <div style={{ fontSize: '0.82rem', color: '#334155', marginBottom: 12 }}>
            <div>
              <strong>Camera Status:</strong>{' '}
              {capabilities?.available ? 'Android CameraX + ML Kit Ready' : 'Not available on current host'}
            </div>
            <div>
              <strong>Enrollment State:</strong>{' '}
              <span style={{ color: isEnrolled ? '#047857' : '#64748b', fontWeight: 700 }}>
                {isEnrolled ? 'Enrolled (Encrypted On-Device)' : 'Not Enrolled'}
              </span>
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: '0.8rem',
              color: '#0f214d',
              marginBottom: 14,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              style={{ marginTop: 3 }}
            />
            <span>
              I explicitly consent to local prototype face-template extraction on this Android device
              and understand I can delete this biometric template at any time.
            </span>
          </label>

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={busy}
            onClick={handleEnroll}
            style={{ minHeight: 46, marginBottom: 10 }}
          >
            <Camera size={18} />
            <span>{busy ? 'Running Liveness Capture...' : isEnrolled ? 'Re-Enroll Face Prototype' : 'Start Face Enrollment'}</span>
          </button>

          {isEnrolled && (
            <>
              <button
                type="button"
                className="btn btn-outline btn-block"
                disabled={busy}
                onClick={() => navigate('/face-verify')}
                style={{ minHeight: 42, marginBottom: 10 }}
              >
                <CheckCircle2 size={16} />
                <span>Test Live Face Verification</span>
              </button>

              <button
                type="button"
                className="btn btn-soft-danger btn-block"
                disabled={busy}
                onClick={handleDelete}
                style={{ minHeight: 42 }}
              >
                <Trash2 size={16} />
                <span>Delete Biometric Prototype Data</span>
              </button>
            </>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.73rem',
              color: '#64748b',
              marginTop: 12,
            }}
          >
            <ShieldCheck size={14} color="#10b981" />
            <span>AES-256-GCM hardware wrapped locally · Zero raw images leave device</span>
          </div>
        </div>
      </div>
    </div>
  );
}
