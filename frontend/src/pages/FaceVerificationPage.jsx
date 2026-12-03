import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Camera, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';
import { requestCameraPermissionForFace, startNativeFaceSession } from '../services/nativeBridge.js';

export function FaceVerificationPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};

  const [verifying, setVerifying] = useState(false);
  const [challengeSteps, setChallengeSteps] = useState([]);
  const [error, setError] = useState(null);
  const [verifiedInfo, setVerifiedInfo] = useState(null);

  const handleStartVerification = async () => {
    setError(null);
    setVerifiedInfo(null);
    setVerifying(true);
    try {
      const challenge = await lmsApi.requestFaceChallenge({
        attemptType: state.attemptType || 'login_verify',
      });
      setChallengeSteps(challenge.steps || []);

      const perm = await requestCameraPermissionForFace();
      if (!perm?.granted) {
        const failOutcome = perm?.state === 'camera_unavailable' ? 'camera_unavailable' : 'permission_denied';
        await lmsApi
          .verifyFacePrototype({
            challengeNonce: challenge.challengeNonce,
            attemptType: state.attemptType || 'login_verify',
            outcome: failOutcome,
            failureReason: 'Camera access unavailable or denied by user.',
          })
          .catch(() => {});
        navigate('/face-failed', {
          replace: true,
          state: {
            outcome: failOutcome,
            reason:
              failOutcome === 'camera_unavailable'
                ? 'Front camera is unavailable on this platform/device.'
                : 'Camera permission is required for live liveness verification.',
            returnTo: '/face-verify',
          },
        });
        return;
      }

      const captureResult = await startNativeFaceSession({
        mode: 'verify',
        userId: user?.id || '',
        steps: challenge.steps,
      });

      const serverRes = await lmsApi.verifyFacePrototype({
        challengeNonce: challenge.challengeNonce,
        attemptType: state.attemptType || 'login_verify',
        outcome: captureResult.outcome,
        similarityScore: captureResult.similarityScore || 0,
        livenessScore: captureResult.livenessScore || 0,
        challengesPassed: captureResult.challengesPassed || [],
        failureReason: captureResult.failureReason || '',
      });

      setVerifiedInfo(serverRes);
    } catch (err) {
      if (['SPOOF_DETECTED', 'BIOMETRIC_MISMATCH', 'FACE_VERIFICATION_FAILED'].includes(err.code)) {
        navigate('/face-failed', {
          replace: true,
          state: {
            outcome: err.details?.outcome || (err.code === 'SPOOF_DETECTED' ? 'spoof_suspected' : 'mismatch'),
            reason: err.message,
            returnTo: '/face-verify',
          },
        });
        return;
      }
      setError(err.message || 'Face verification could not complete.');
    } finally {
      setVerifying(false);
    }
  };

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
              PROTOTYPE LIVENESS CHECK
            </div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
              Active Multi-Pose Check
            </div>
          </div>
        </div>

        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 800, color: '#0f214d' }}>
          Live Face &amp; Anti-Spoof Check
        </h1>
        <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: '#526586' }}>
          Complete a randomized active pose sequence in good lighting. Flat printed photos and screen
          replays are rejected.
        </p>

        {error && (
          <div role="alert" className="auth-error-banner">
            {error}
          </div>
        )}

        {verifiedInfo?.verified && (
          <div
            role="status"
            style={{
              background: '#e6f9f1',
              border: '1px solid #a7f3d0',
              color: '#047857',
              borderRadius: 12,
              padding: '12px',
              fontSize: '0.86rem',
              fontWeight: 700,
              marginBottom: 14,
            }}
          >
            Prototype Liveness &amp; Match Passed! Similarity:{' '}
            {(verifiedInfo.similarityScore * 100).toFixed(0)}%, Liveness:{' '}
            {(verifiedInfo.livenessScore * 100).toFixed(0)}%.
          </div>
        )}

        <div className="signup-form-card">
          {challengeSteps.length > 0 && (
            <div style={{ marginBottom: 14, fontSize: '0.82rem', color: '#0f214d' }}>
              <strong>Issued Challenges:</strong> {challengeSteps.join(' -> ')}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={verifying}
            onClick={handleStartVerification}
            style={{ minHeight: 48, marginBottom: 10 }}
          >
            <Camera size={18} />
            <span>{verifying ? 'Analyzing Liveness...' : 'Start Live Face Check'}</span>
          </button>

          <button
            type="button"
            className="btn btn-outline btn-block"
            onClick={() => navigate('/verify-mobile', { state: { purpose: 'login_step_up', returnTo: '/profile' } })}
            style={{ minHeight: 42 }}
          >
            <KeyRound size={16} />
            <span>Fallback to Mobile OTP Verification</span>
          </button>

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
            <span>Prototype only — no raw photos uploaded</span>
          </div>
        </div>
      </div>
    </div>
  );
}
