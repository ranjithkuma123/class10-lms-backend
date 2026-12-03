import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { onServerWakeStatus, wakeUpBackend } from '../services/apiClient.js';
import { lmsApi } from '../services/lmsApi.js';
import {
  executeCellularVerificationRedirect,
  getDeviceMetadata,
  getOrCreateDeviceKeyPair,
  getSimNetworkCapabilities,
  requestCameraPermissionForFace,
  startNativeFaceSession,
} from '../services/nativeBridge.js';

const STEP_BADGES = {
  credentials: 'SCREEN 1 OF 6 · STUDENT LOGIN',
  sim: 'SCREEN 2 OF 6 · SIM VERIFICATION',
  face: 'SCREEN 3 OF 6 · FACE AUTHENTICATION',
  device: 'SCREEN 4 OF 6 · DEVICE VERIFICATION',
  subscription: 'SCREEN 5 OF 6 · SUBSCRIPTION VALIDATION',
  completing: 'SCREEN 6 OF 6 · AUTHENTICATED LOGIN',
};

function formatFaceStepLabel(code) {
  switch (code) {
    case 'LOOK_LEFT':
      return 'Turn head left';
    case 'LOOK_RIGHT':
      return 'Turn head right';
    case 'LOOK_UP_SLIGHTLY':
      return 'Look slightly up';
    case 'LOOK_DOWN_SLIGHTLY':
      return 'Look slightly down';
    case 'BLINK_BOTH_EYES':
      return 'Blink both eyes';
    case 'SMILE':
      return 'Smile naturally';
    default:
      return code;
  }
}

export function LoginPage() {
  const { login, completePreAuthSession, sessionAlert, clearSessionAlert } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const navState = location.state || {};

  // Screen 1 state
  const [email, setEmail] = useState(navState.email || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [wakeNotice, setWakeNotice] = useState('');

  useEffect(() => {
    wakeUpBackend().catch(() => {});
    return onServerWakeStatus((s) => {
      setWakeNotice(s.waking ? s.message : '');
    });
  }, []);
  const [infoNotice, setInfoNotice] = useState(
    navState.fromPaymentSuccess
      ? 'Payment verified! Sign in with your student credentials to access your Class 10 dashboard.'
      : null
  );

  // Screens 2-6 Pre-Auth Challenge State
  const [stage, setStage] = useState('credentials'); // credentials | sim | face | device | subscription | completing
  const [challengeData, setChallengeData] = useState(null);

  // Screen 2: SIM Verification State
  const [simBusy, setSimBusy] = useState(false);
  const [simState, setSimState] = useState({
    status: 'idle',
    attemptId: null,
    failureReason: null,
    fallbackAvailable: false,
    otpSent: false,
    devSandboxOtp: null,
    carrierName: null,
    isMock: false,
    productionReady: false,
  });
  const [fallbackOtp, setFallbackOtp] = useState('');

  // Screen 3: Face Auth & Recovery State
  const [faceBusy, setFaceBusy] = useState(false);
  const [faceState, setFaceState] = useState({
    status: 'idle',
    steps: [],
    outcome: null,
    failureReason: null,
    similarityScore: null,
    livenessScore: null,
  });
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryType, setRecoveryType] = useState('face_camera_unavailable');
  const [recoveryReason, setRecoveryReason] = useState('');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryOtpSent, setRecoveryOtpSent] = useState(false);
  const [recoverySandboxOtp, setRecoverySandboxOtp] = useState(null);
  const [recoveryResult, setRecoveryResult] = useState(null);

  // Screen 4: Device Verification State
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceDetails, setDeviceDetails] = useState(null);
  const [deviceVerifiedInfo, setDeviceVerifiedInfo] = useState(null);

  // Screen 5: Subscription Validation State
  const [subValidation, setSubValidation] = useState(null);

  const challengeToken = challengeData?.loginChallengeToken || '';

  const finishAuthenticatedNavigation = (res) => {
    if (res?.user?.phoneVerified === false) {
      navigate('/verify-mobile', { replace: true });
      return;
    }
    const sub = res?.subscription;
    if (sub?.isActive) {
      navigate('/dashboard', { replace: true });
    } else if (sub?.status === 'expired') {
      navigate('/renewal', { replace: true });
    } else {
      navigate('/subscription', { replace: true });
    }
  };

  const resetToCredentials = () => {
    setStage('credentials');
    setChallengeData(null);
    setError(null);
    setSimState({
      status: 'idle',
      attemptId: null,
      failureReason: null,
      fallbackAvailable: false,
      otpSent: false,
      devSandboxOtp: null,
      carrierName: null,
      isMock: false,
      productionReady: false,
    });
    setFaceState({
      status: 'idle',
      steps: [],
      outcome: null,
      failureReason: null,
      similarityScore: null,
      livenessScore: null,
    });
    setShowRecovery(false);
    setRecoveryResult(null);
    setDeviceVerifiedInfo(null);
    setSubValidation(null);
  };

  const enterDeviceStage = async (activeChallengeData = challengeData) => {
    setStage('device');
    setError(null);
    try {
      const [meta, kp] = await Promise.all([
        getDeviceMetadata().catch(() => null),
        getOrCreateDeviceKeyPair().catch(() => null),
      ]);
      setDeviceDetails({ meta, kp });
    } catch {
      // Non-fatal preview
    }
    if (activeChallengeData?.subscription) {
      setSubValidation(activeChallengeData.subscription);
    }
  };

  // SCREEN 1 SUBMIT
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    clearSessionAlert();
    setLoading(true);
    try {
      const res = await login({ email: email.trim(), password });

      // Backward-compatible path when legacy direct-token mock is used in unit tests
      if (!res?.challengeRequired) {
        finishAuthenticatedNavigation(res);
        return;
      }

      setChallengeData(res);
      setSubValidation(res.subscription || null);

      if (res.requirements?.simRequired) {
        setStage('sim');
        // Automatically kick off SIM check on Screen 2 mount
        await runSimVerification(res.loginChallengeToken);
      } else if (res.requirements?.faceRequired || res.requirements?.faceEnrolled) {
        setStage('face');
      } else {
        await enterDeviceStage(res);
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
            boundDeviceName: err.details?.deviceName || err.details?.boundDeviceName,
            message: err.message,
          },
        });
        return;
      }
      setError(err.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  // SCREEN 2 — SIM VERIFICATION
  const runSimVerification = async (tokenOverride = null) => {
    const tok = tokenOverride || challengeToken;
    if (!tok) return;
    setError(null);
    setSimBusy(true);
    setSimState((s) => ({ ...s, status: 'checking', failureReason: null }));
    try {
      const netCaps = await getSimNetworkCapabilities().catch(() => ({
        networkType: 'unknown',
        isRoaming: false,
      }));
      const initRes = await lmsApi.initiateLoginSimVerification(tok, {
        networkType: netCaps.networkType || 'unknown',
        isRoaming: Boolean(netCaps.isRoaming),
      });

      if (initRes.status === 'unavailable' || initRes.status === 'failed') {
        setSimState({
          status: initRes.status,
          attemptId: initRes.attemptId,
          failureReason:
            initRes.failureReason ||
            'Carrier SIM verification is unavailable for your current connection or carrier.',
          fallbackAvailable: Boolean(initRes.fallbackAvailable),
          otpSent: false,
          devSandboxOtp: null,
          carrierName: null,
          isMock: Boolean(initRes.isMock),
          productionReady: Boolean(initRes.productionReady),
        });
        return;
      }

      let accessCode = null;
      if (initRes.verificationUrl) {
        const redirectRes = await executeCellularVerificationRedirect(initRes.verificationUrl);
        accessCode = redirectRes?.accessCode || null;
      }

      const verifyRes = await lmsApi.verifyLoginSimStatus(tok, {
        mode: 'carrier_sna',
        attemptId: initRes.attemptId,
        accessCode,
      });

      if (verifyRes.verified) {
        setSimState({
          status: 'verified',
          attemptId: initRes.attemptId,
          failureReason: null,
          fallbackAvailable: false,
          otpSent: false,
          devSandboxOtp: null,
          carrierName: verifyRes.carrierName || 'Carrier Network',
          isMock: Boolean(initRes.isMock),
          productionReady: Boolean(initRes.productionReady),
        });
      } else {
        setSimState({
          status: verifyRes.status || 'unavailable',
          attemptId: initRes.attemptId,
          failureReason:
            verifyRes.failureReason || 'Carrier SIM verification could not be completed.',
          fallbackAvailable: Boolean(verifyRes.fallbackAvailable),
          otpSent: false,
          devSandboxOtp: null,
          carrierName: verifyRes.carrierName || null,
          isMock: Boolean(initRes.isMock),
          productionReady: Boolean(initRes.productionReady),
        });
      }
    } catch (err) {
      setSimState((s) => ({
        ...s,
        status: 'failed',
        failureReason: err.message || 'SIM verification failed.',
        fallbackAvailable: err.code !== 'SIM_NUMBER_MISMATCH',
      }));
    } finally {
      setSimBusy(false);
    }
  };

  const handleSendSimFallbackOtp = async () => {
    setError(null);
    setSimBusy(true);
    try {
      const res = await lmsApi.verifyLoginSimStatus(challengeToken, { mode: 'otp_fallback_send' });
      setSimState((s) => ({
        ...s,
        otpSent: true,
        devSandboxOtp: res.devSandboxOtp || null,
      }));
    } catch (err) {
      setError(err.message || 'Unable to send fallback OTP.');
    } finally {
      setSimBusy(false);
    }
  };

  const handleVerifySimFallbackOtp = async (e) => {
    e.preventDefault();
    setError(null);
    const cleanOtp = fallbackOtp.replace(/\D/g, '').trim();
    if (!/^[0-9]{6}$/.test(cleanOtp)) {
      setError('Enter the 6-digit OTP sent to your registered mobile number.');
      return;
    }
    setSimBusy(true);
    try {
      await lmsApi.verifyLoginSimStatus(challengeToken, {
        mode: 'otp_fallback_verify',
        otp: cleanOtp,
      });
      setSimState((s) => ({
        ...s,
        status: 'otp_fallback_verified',
        failureReason: null,
      }));
      if (challengeData?.requirements?.faceRequired || challengeData?.requirements?.faceEnrolled) {
        setStage('face');
      } else {
        await enterDeviceStage();
      }
    } catch (err) {
      setError(err.message || 'OTP verification failed.');
    } finally {
      setSimBusy(false);
    }
  };

  const advanceAfterSim = async () => {
    if (challengeData?.requirements?.faceRequired || challengeData?.requirements?.faceEnrolled) {
      setStage('face');
    } else {
      await enterDeviceStage();
    }
  };

  // SCREEN 3 — FACE AUTHENTICATION
  const handleRunFaceVerification = async () => {
    setError(null);
    setFaceBusy(true);
    setFaceState({
      status: 'checking',
      steps: [],
      outcome: null,
      failureReason: null,
      similarityScore: null,
      livenessScore: null,
    });
    try {
      const chal = await lmsApi.requestLoginFaceChallenge(challengeToken);
      setFaceState((s) => ({ ...s, steps: chal.steps || [] }));

      const perm = await requestCameraPermissionForFace();
      if (!perm?.granted) {
        const failOutcome =
          perm?.state === 'camera_unavailable' ? 'camera_unavailable' : 'permission_denied';
        await lmsApi
          .verifyLoginFaceAttempt(challengeToken, {
            challengeNonce: chal.challengeNonce,
            outcome: failOutcome,
            failureReason: 'Camera access unavailable or denied.',
          })
          .catch(() => {});
        setFaceState({
          status: 'failed',
          steps: chal.steps || [],
          outcome: failOutcome,
          failureReason:
            failOutcome === 'camera_unavailable'
              ? 'Front camera is unavailable on this browser/device. Use Verified Recovery below.'
              : 'Camera permission is required for live face authentication.',
          similarityScore: null,
          livenessScore: null,
        });
        return;
      }

      const capture = await startNativeFaceSession({
        mode: 'verify',
        userId: challengeData?.student?.id || '',
        steps: chal.steps,
      });

      const verifyRes = await lmsApi.verifyLoginFaceAttempt(challengeToken, {
        challengeNonce: chal.challengeNonce,
        outcome: capture.outcome,
        similarityScore: capture.similarityScore || 0,
        livenessScore: capture.livenessScore || 0,
        challengesPassed: capture.challengesPassed || [],
        failureReason: capture.failureReason || '',
      });

      setFaceState({
        status: 'verified',
        steps: chal.steps || [],
        outcome: 'passed',
        failureReason: null,
        similarityScore: verifyRes.similarityScore,
        livenessScore: verifyRes.livenessScore,
      });
    } catch (err) {
      setFaceState((s) => ({
        ...s,
        status: 'failed',
        outcome: err.details?.outcome || 'liveness_failed',
        failureReason: err.message || 'Face verification did not pass.',
      }));
    } finally {
      setFaceBusy(false);
    }
  };

  const handleSendRecoveryOtp = async () => {
    setError(null);
    setFaceBusy(true);
    try {
      const res = await lmsApi.submitLoginRecovery(challengeToken, { action: 'send_otp' });
      setRecoveryOtpSent(true);
      setRecoverySandboxOtp(res.devSandboxOtp || null);
    } catch (err) {
      setError(err.message || 'Unable to send recovery OTP.');
    } finally {
      setFaceBusy(false);
    }
  };

  const handleSubmitRecovery = async (e) => {
    e.preventDefault();
    setError(null);
    setFaceBusy(true);
    try {
      const res = await lmsApi.submitLoginRecovery(challengeToken, {
        action: 'submit',
        recoveryType,
        reason: recoveryReason.trim(),
        otpCode: recoveryOtp.replace(/\D/g, '').trim(),
      });
      setRecoveryResult(res);
    } catch (err) {
      setError(err.message || 'Recovery request could not be submitted.');
    } finally {
      setFaceBusy(false);
    }
  };

  // SCREEN 4 — DEVICE VERIFICATION
  const handleVerifyDevice = async () => {
    setError(null);
    setDeviceBusy(true);
    try {
      const res = await lmsApi.verifyLoginDeviceWithKeystore(challengeToken, {
        userId: challengeData?.student?.id,
      });
      setDeviceVerifiedInfo(res);
      const statusSnap = await lmsApi.getStudentLoginVerificationStatus(challengeToken);
      setSubValidation(statusSnap.subscription || challengeData?.subscription || null);
      setStage('subscription');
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
            boundDeviceName: err.details?.deviceName || err.details?.boundDeviceName,
            message: err.message,
          },
        });
        return;
      }
      setError(err.message || 'Device verification failed.');
    } finally {
      setDeviceBusy(false);
    }
  };

  // SCREEN 5 -> SCREEN 6 COMPLETE LOGIN
  const handleCompleteAuthenticatedLogin = async () => {
    setError(null);
    setStage('completing');
    setLoading(true);
    try {
      const sessionData = await lmsApi.completeStudentLogin(challengeToken);
      const fullRes = await completePreAuthSession(sessionData);
      finishAuthenticatedNavigation(fullRes);
    } catch (err) {
      setStage('subscription');
      setError(err.message || 'Could not finalize authenticated session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: 'linear-gradient(180deg, #ddeeff 0%, #f5f9ff 38%, #edf4ff 100%)',
        padding: '22px 18px 28px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div style={{ width: '100%', maxWidth: 420 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          {stage === 'credentials' ? (
            <Link
              to="/welcome"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                color: '#1152d4',
                fontWeight: 700,
                fontSize: '0.84rem',
                textDecoration: 'none',
              }}
            >
              <ArrowLeft size={16} />
              <span>Welcome Screen</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={resetToCredentials}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                border: 'none',
                background: 'transparent',
                color: '#1152d4',
                fontWeight: 700,
                fontSize: '0.84rem',
                cursor: 'pointer',
                padding: 0,
              }}
            >
              <ArrowLeft size={16} />
              <span>Restart Sign-In</span>
            </button>
          )}
          <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#1e40af' }}>
            {STEP_BADGES[stage]}
          </span>
        </div>

        {stage === 'credentials' && (
          <>
            <div style={{ textAlign: 'center', marginBottom: 14 }}>
              <img
                src="/illustrations/login-books-trophy.jpg"
                alt="Books and trophy illustration"
                style={{
                  width: 196,
                  height: 132,
                  objectFit: 'contain',
                  mixBlendMode: 'multiply',
                  marginBottom: 4,
                }}
              />
              <h1
                style={{
                  margin: '0 0 4px',
                  fontSize: '1.6rem',
                  fontWeight: 800,
                  color: '#0f214d',
                  letterSpacing: '-0.02em',
                }}
              >
                Welcome Back!
              </h1>
              <div style={{ fontSize: '0.9rem', color: '#526586', fontWeight: 500 }}>
                Sign in with your Registration Number, Email, or Username
              </div>
            </div>

            {sessionAlert && (
              <div
                role="alert"
                style={{
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  padding: '10px 12px',
                  borderRadius: 12,
                  fontSize: '0.84rem',
                  marginBottom: 12,
                  display: 'flex',
                  gap: 8,
                }}
              >
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{sessionAlert}</span>
              </div>
            )}

            {wakeNotice && (
              <div
                role="status"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {wakeNotice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#991b1b',
                  padding: '10px 14px',
                  borderRadius: 12,
                  fontSize: '0.85rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {error}
              </div>
            )}

            {infoNotice && (
              <div
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {infoNotice}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="pill-input-wrap">
                <User size={18} color="#1e40af" />
                <label className="sr-only" htmlFor="email">
                  Registration Number, Email Address or Username
                </label>
                <input
                  id="email"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Registration No., Email, or Username"
                  required
                />
              </div>

              <div className="pill-input-wrap">
                <Lock size={18} color="#1e40af" />
                <label className="sr-only" htmlFor="password">
                  Password
                </label>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide secret' : 'Toggle visibility'}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#64748b',
                    display: 'inline-flex',
                    cursor: 'pointer',
                    padding: 4,
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  margin: '4px 4px 16px',
                  fontSize: '0.82rem',
                }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    color: '#334155',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    style={{ accentColor: '#1152d4', width: 16, height: 16 }}
                  />
                  Remember Me
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNotice(
                      'To reset your password, contact your school administrator or support@class10lms.in.'
                    )
                  }
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#1152d4',
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontSize: '0.82rem',
                  }}
                >
                  Forgot Password?
                </button>
              </div>

              <button
                className="btn btn-primary btn-block"
                type="submit"
                disabled={loading}
                aria-label="Sign In Securely"
                style={{ minHeight: 50, fontSize: '1rem' }}
              >
                {loading ? (
                  'Verifying Credentials...'
                ) : (
                  <>
                    <span>Login</span>
                    <ArrowRight size={19} />
                  </>
                )}
              </button>
            </form>

            <div
              style={{
                textAlign: 'center',
                fontSize: '0.86rem',
                color: '#526586',
                fontWeight: 600,
                marginTop: 18,
              }}
            >
              New student?{' '}
              <Link to="/signup" style={{ color: '#1152d4', fontWeight: 800, textDecoration: 'none' }}>
                Create Account
              </Link>
            </div>

            <div className="welcome-legal-links" style={{ marginTop: 14, justifyContent: 'center' }}>
              <Link to="/terms">Terms &amp; Conditions</Link>
              <span aria-hidden="true">&bull;</span>
              <Link to="/privacy">Privacy Policy</Link>
            </div>
          </>
        )}

        {/* SCREEN 2 — SIM VERIFICATION */}
        {stage === 'sim' && (
          <div className="signup-form-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <Phone size={22} color="#1152d4" />
              <h1 style={{ margin: 0, fontSize: '1.28rem', fontWeight: 800, color: '#0f214d' }}>
                Verifying your registered mobile number
              </h1>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: '0.86rem', color: '#475569' }}>
              Registered Mobile: <strong>{challengeData?.student?.maskedPhone || '***'}</strong>
            </p>

            {wakeNotice && (
              <div
                role="status"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {wakeNotice}
              </div>
            )}

            {error && (
              <div role="alert" className="auth-error-banner">
                {error}
              </div>
            )}

            <div
              style={{
                background:
                  simState.status === 'verified' || simState.status === 'otp_fallback_verified'
                    ? '#e6f9f1'
                    : simState.status === 'unavailable'
                      ? '#fffbeb'
                      : '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '12px 14px',
                marginBottom: 14,
                fontSize: '0.82rem',
                color: '#0f214d',
              }}
            >
              <div>
                <strong>Status:</strong>{' '}
                {simBusy
                  ? 'Checking carrier network...'
                  : simState.status === 'verified'
                    ? `SIM Verified (${simState.carrierName || 'Carrier SNA'})`
                    : simState.status === 'otp_fallback_verified'
                      ? 'Verified via Registered Mobile OTP Fallback'
                      : simState.status === 'unavailable'
                        ? 'Carrier Verification Unavailable'
                        : simState.status === 'failed'
                          ? 'SIM Verification Failed'
                          : 'Waiting for SIM verification'}
              </div>
              {simState.failureReason && (
                <div style={{ marginTop: 6, color: '#92400e' }}>{simState.failureReason}</div>
              )}
              {!challengeData?.simProvider?.productionReady && (
                <div style={{ marginTop: 6, fontSize: '0.75rem', color: '#64748b' }}>
                  Provider posture: {challengeData?.simProvider?.providerName || 'none'} (
                  {challengeData?.simProvider?.isMock
                    ? 'Development Mock — Not Production Ready'
                    : 'Not Production Ready'}
                  )
                </div>
              )}
            </div>

            {simState.status === 'verified' || simState.status === 'otp_fallback_verified' ? (
              <button
                type="button"
                className="btn btn-primary btn-block"
                onClick={advanceAfterSim}
                style={{ minHeight: 46 }}
              >
                <span>Continue to Identity Verification</span>
                <ArrowRight size={18} />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={simBusy}
                  onClick={() => runSimVerification()}
                  style={{ minHeight: 46, marginBottom: 10 }}
                >
                  <RefreshCw size={16} />
                  <span>{simBusy ? 'Checking SIM...' : 'Retry SIM Verification'}</span>
                </button>

                {simState.fallbackAvailable && (
                  <div
                    style={{
                      borderTop: '1px solid #e2e8f0',
                      paddingTop: 12,
                      marginTop: 8,
                    }}
                  >
                    <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: 8 }}>
                      Carrier-backed SIM verification is unavailable on this network/carrier. You can
                      verify possession using an OTP sent strictly to your registered number (
                      {challengeData?.student?.maskedPhone}).
                    </div>

                    {!simState.otpSent ? (
                      <button
                        type="button"
                        className="btn btn-outline btn-block"
                        disabled={simBusy}
                        onClick={handleSendSimFallbackOtp}
                        style={{ minHeight: 42 }}
                      >
                        <KeyRound size={16} />
                        <span>Send OTP to Registered Number</span>
                      </button>
                    ) : (
                      <form onSubmit={handleVerifySimFallbackOtp}>
                        {simState.devSandboxOtp && (
                          <div
                            data-testid="login-sim-sandbox-otp"
                            style={{
                              background: '#fffbeb',
                              border: '1px solid #fde68a',
                              color: '#92400e',
                              borderRadius: 10,
                              padding: '8px 10px',
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              marginBottom: 8,
                            }}
                          >
                            Sandbox OTP: {simState.devSandboxOtp}
                          </div>
                        )}
                        <div className="pill-input-wrap" style={{ marginBottom: 10 }}>
                          <KeyRound size={17} color="#1152d4" />
                          <label className="sr-only" htmlFor="sim-fallback-otp">
                            Registered Mobile Fallback OTP
                          </label>
                          <input
                            id="sim-fallback-otp"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={fallbackOtp}
                            onChange={(e) => setFallbackOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Enter 6-digit OTP"
                            required
                          />
                        </div>
                        <button
                          type="submit"
                          className="btn btn-primary btn-block"
                          disabled={simBusy}
                          style={{ minHeight: 44 }}
                        >
                          Verify Registered Mobile OTP
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* SCREEN 3 — FACE AUTHENTICATION */}
        {stage === 'face' && (
          <div className="signup-form-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Camera size={22} color="#1152d4" />
              <h1 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#0f214d' }}>
                Verify your identity
              </h1>
            </div>

            {wakeNotice && (
              <div
                role="status"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {wakeNotice}
              </div>
            )}

            {error && (
              <div role="alert" className="auth-error-banner">
                {error}
              </div>
            )}

            {!challengeData?.requirements?.faceRequired && !challengeData?.requirements?.faceEnrolled ? (
              <>
                <p style={{ fontSize: '0.86rem', color: '#475569', margin: '0 0 14px' }}>
                  Face authentication is not enrolled on this student profile yet. You can continue to
                  device verification now and enroll your face anytime from Security Settings.
                </p>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() => enterDeviceStage()}
                  style={{ minHeight: 46 }}
                >
                  <span>Continue to Device Verification</span>
                  <ArrowRight size={18} />
                </button>
              </>
            ) : (
              <>
                {/* Face Alignment Guide & Lighting Instructions */}
                <div
                  style={{
                    border: '2px dashed #93c5fd',
                    borderRadius: 16,
                    padding: '16px 14px',
                    background: '#eff6ff',
                    textAlign: 'center',
                    marginBottom: 12,
                  }}
                >
                  <div
                    style={{
                      width: 96,
                      height: 118,
                      borderRadius: '50%',
                      border: '3px solid #1d4ed8',
                      margin: '0 auto 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: '#ffffff',
                    }}
                  >
                    <Camera size={32} color="#1d4ed8" />
                  </div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f214d' }}>
                    Face Alignment Guide
                  </div>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.76rem',
                      color: '#334155',
                      marginTop: 4,
                    }}
                  >
                    <Sun size={14} color="#f59e0b" />
                    <span>Use bright, even front lighting. Avoid glare or multiple faces.</span>
                  </div>
                </div>

                {faceState.steps.length > 0 && (
                  <div
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderRadius: 10,
                      padding: '8px 12px',
                      fontSize: '0.8rem',
                      marginBottom: 12,
                    }}
                  >
                    <strong>Liveness Challenge:</strong>{' '}
                    {faceState.steps.map(formatFaceStepLabel).join(' -> ')}
                  </div>
                )}

                {faceState.status === 'failed' && faceState.failureReason && (
                  <div
                    role="alert"
                    style={{
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      color: '#991b1b',
                      borderRadius: 10,
                      padding: '10px 12px',
                      fontSize: '0.82rem',
                      marginBottom: 12,
                    }}
                  >
                    {faceState.failureReason}
                  </div>
                )}

                {faceState.status === 'verified' ? (
                  <>
                    <div
                      role="status"
                      style={{
                        background: '#e6f9f1',
                        border: '1px solid #a7f3d0',
                        color: '#047857',
                        borderRadius: 10,
                        padding: '10px 12px',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        marginBottom: 12,
                      }}
                    >
                      Face &amp; Liveness Verified! Match:{' '}
                      {Math.round((faceState.similarityScore || 0) * 100)}%, Liveness:{' '}
                      {Math.round((faceState.livenessScore || 0) * 100)}%.
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-block"
                      onClick={() => enterDeviceStage()}
                      style={{ minHeight: 46 }}
                    >
                      <span>Continue to Device Verification</span>
                      <ArrowRight size={18} />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary btn-block"
                      disabled={faceBusy}
                      onClick={handleRunFaceVerification}
                      style={{ minHeight: 46, marginBottom: 10 }}
                    >
                      <Camera size={17} />
                      <span>
                        {faceBusy
                          ? 'Analyzing Liveness...'
                          : faceState.status === 'failed'
                            ? 'Retry Live Face Check'
                            : 'Start Live Face Check'}
                      </span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-outline btn-block"
                      onClick={() => setShowRecovery((v) => !v)}
                      style={{ minHeight: 40, fontSize: '0.82rem' }}
                    >
                      Camera or Appearance Issue? Request Verified Recovery
                    </button>
                  </>
                )}

                {showRecovery && (
                  <form
                    onSubmit={handleSubmitRecovery}
                    style={{
                      borderTop: '1px solid #e2e8f0',
                      marginTop: 12,
                      paddingTop: 12,
                    }}
                  >
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, marginBottom: 8 }}>
                      Verified Identity Recovery (Admin Review Required)
                    </div>
                    {recoveryResult?.submitted ? (
                      <div
                        role="status"
                        style={{
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          color: '#1e3a8a',
                          borderRadius: 10,
                          padding: '10px 12px',
                          fontSize: '0.8rem',
                        }}
                      >
                        {recoveryResult.message}
                      </div>
                    ) : (
                      <>
                        <select
                          className="input-field"
                          value={recoveryType}
                          onChange={(e) => setRecoveryType(e.target.value)}
                          style={{ marginBottom: 8 }}
                        >
                          <option value="face_camera_unavailable">Camera unavailable / broken</option>
                          <option value="face_appearance_changed">Changed appearance</option>
                          <option value="face_permission_denied">Camera permission denied</option>
                          <option value="face_liveness_failed">Unable to complete liveness</option>
                          <option value="device_damaged">Damaged device</option>
                        </select>
                        <textarea
                          className="input-field"
                          rows={2}
                          placeholder="Explain recovery reason (min 5 characters)"
                          value={recoveryReason}
                          onChange={(e) => setRecoveryReason(e.target.value)}
                          required
                          style={{ marginBottom: 8 }}
                        />
                        {!recoveryOtpSent ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-block"
                            disabled={faceBusy}
                            onClick={handleSendRecoveryOtp}
                            style={{ minHeight: 40 }}
                          >
                            Send Recovery OTP to Registered Number
                          </button>
                        ) : (
                          <>
                            {recoverySandboxOtp && (
                              <div style={{ fontSize: '0.78rem', color: '#92400e', marginBottom: 6 }}>
                                Sandbox Recovery OTP: {recoverySandboxOtp}
                              </div>
                            )}
                            <div className="pill-input-wrap" style={{ marginBottom: 8 }}>
                              <KeyRound size={16} color="#1152d4" />
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                placeholder="Enter 6-digit Recovery OTP"
                                value={recoveryOtp}
                                onChange={(e) =>
                                  setRecoveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                                }
                                required
                              />
                            </div>
                            <button
                              type="submit"
                              className="btn btn-primary btn-block"
                              disabled={faceBusy}
                              style={{ minHeight: 42 }}
                            >
                              Submit Verified Recovery Request
                            </button>
                          </>
                        )}
                      </>
                    )}
                  </form>
                )}
              </>
            )}
          </div>
        )}

        {/* SCREEN 4 — DEVICE VERIFICATION */}
        {stage === 'device' && (
          <div className="signup-form-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <Smartphone size={22} color="#1152d4" />
              <h1 style={{ margin: 0, fontSize: '1.28rem', fontWeight: 800, color: '#0f214d' }}>
                Device Verification
              </h1>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: '0.85rem', color: '#475569' }}>
              Verifying Android Keystore ECDSA P-256 identity and single-device-per-student policy.
            </p>

            {wakeNotice && (
              <div
                role="status"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {wakeNotice}
              </div>
            )}

            {error && (
              <div role="alert" className="auth-error-banner">
                {error}
              </div>
            )}

            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '12px 14px',
                fontSize: '0.8rem',
                color: '#334155',
                marginBottom: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div>
                <strong>Device:</strong> {deviceDetails?.meta?.deviceName || 'Detecting device...'}
              </div>
              <div>
                <strong>Keystore Level:</strong>{' '}
                {deviceDetails?.kp?.hardwareAttestationLevel || 'Checking...'}
              </div>
              <div>
                <strong>Key Fingerprint:</strong>{' '}
                <span style={{ fontFamily: 'monospace' }}>
                  {deviceDetails?.kp?.publicKeyFingerprint
                    ? `${deviceDetails.kp.publicKeyFingerprint.slice(0, 14)}...`
                    : 'Generating...'}
                </span>
              </div>
              <div>
                <strong>Policy:</strong> One active device per student
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={deviceBusy}
              onClick={handleVerifyDevice}
              style={{ minHeight: 46 }}
            >
              <ShieldCheck size={17} />
              <span>{deviceBusy ? 'Verifying Device Key...' : 'Verify Registered Device'}</span>
            </button>
          </div>
        )}

        {/* SCREEN 5 & 6 — SUBSCRIPTION VALIDATION & AUTHENTICATED LOGIN */}
        {(stage === 'subscription' || stage === 'completing') && (
          <div className="signup-form-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <CreditCard size={22} color="#1152d4" />
              <h1 style={{ margin: 0, fontSize: '1.28rem', fontWeight: 800, color: '#0f214d' }}>
                Subscription Validation
              </h1>
            </div>

            {wakeNotice && (
              <div
                role="status"
                style={{
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '9px 12px',
                  borderRadius: 12,
                  fontSize: '0.8rem',
                  marginBottom: 12,
                  fontWeight: 600,
                }}
              >
                {wakeNotice}
              </div>
            )}

            {error && (
              <div role="alert" className="auth-error-banner">
                {error}
              </div>
            )}

            <div
              style={{
                background: subValidation?.isActive ? '#e6f9f1' : '#fffbeb',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '12px 14px',
                fontSize: '0.82rem',
                color: '#0f214d',
                marginBottom: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div>
                <strong>Account Status:</strong> Active ({challengeData?.student?.studentCode})
              </div>
              <div>
                <strong>Subscription:</strong>{' '}
                {subValidation?.isActive
                  ? 'Active Class 10 Pass'
                  : subValidation?.status === 'expired'
                    ? 'Expired — Renewal Eligible'
                    : 'Unpaid — Eligible for Plan Checkout'}
              </div>
              {subValidation?.expiresAt && (
                <div>
                  <strong>Expires At:</strong>{' '}
                  {new Date(subValidation.expiresAt).toLocaleDateString()}
                </div>
              )}
              {deviceVerifiedInfo && (
                <div>
                  <strong>Device Check:</strong> Passed ({deviceVerifiedInfo.deviceName})
                </div>
              )}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={loading}
              onClick={handleCompleteAuthenticatedLogin}
              style={{ minHeight: 48 }}
            >
              <CheckCircle2 size={18} />
              <span>
                {loading
                  ? 'Issuing Authenticated Session...'
                  : subValidation?.isActive
                    ? 'Complete Sign-In & Open Dashboard'
                    : 'Complete Sign-In & View Plans'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
