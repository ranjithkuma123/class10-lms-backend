import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, HelpCircle, Send, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { lmsApi } from '../services/lmsApi.js';

export function DeviceReplacementRequestPage() {
  const { status } = useAuth();
  const navigate = useNavigate();

  const [reason, setReason] = useState('');
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [submittedMsg, setSubmittedMsg] = useState(null);

  useEffect(() => {
    if (status !== 'authenticated') return;
    setLoading(true);
    lmsApi
      .listReplacementRequests()
      .then((res) => setRequests(res.requests || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [status]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmittedMsg(null);
    if (reason.trim().length < 5) {
      setError('Please describe why you need to move to this device (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await lmsApi.submitReplacementRequest({ reason: reason.trim() });
      setRequests((prev) => [res.request, ...prev]);
      setReason('');
      setSubmittedMsg(
        'Device replacement request submitted! Admin approval will deactivate your previous handset so this new phone can bind.'
      );
    } catch (err) {
      setError(err.message || 'Unable to submit device replacement request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 480 }}>
        <div className="signup-top-row">
          <button
            type="button"
            className="icon-btn"
            style={{ background: '#ffffff', color: '#0f214d', boxShadow: 'var(--shadow-sm)' }}
            onClick={() => navigate(-1)}
            aria-label="Go Back"
          >
            <ArrowLeft size={20} />
          </button>
          <button
            type="button"
            className="btn btn-outline"
            style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.76rem' }}
            onClick={() => navigate('/recovery-instructions')}
          >
            <HelpCircle size={14} /> Recovery Steps
          </button>
        </div>

        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 800, color: '#0f214d' }}>
          Request Device Replacement
        </h1>
        <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: '#526586' }}>
          To stop unauthorized account sharing, students cannot unbind devices directly. Submit a
          request for Admin review if you lost your handset or upgraded devices.
        </p>

        {status !== 'authenticated' ? (
          <div className="signup-form-card">
            <div style={{ display: 'flex', gap: 10, marginBottom: 14, color: '#92400e', fontSize: '0.85rem' }}>
              <ShieldAlert size={20} style={{ flexShrink: 0 }} />
              <span>
                Your new device is blocked from automatic login because another Android phone holds
                your active account binding. Review our step-by-step recovery guide or contact support
                from your registered mobile number.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => navigate('/recovery-instructions')}
              style={{ minHeight: 46, marginBottom: 10 }}
            >
              View Lost / New Phone Recovery Guide
            </button>
            <button
              type="button"
              className="btn btn-outline btn-block"
              onClick={() => navigate('/login')}
              style={{ minHeight: 42 }}
            >
              Back to Sign In
            </button>
          </div>
        ) : (
          <>
            {error && (
              <div role="alert" className="auth-error-banner">
                {error}
              </div>
            )}
            {submittedMsg && (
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
                {submittedMsg}
              </div>
            )}

            <form onSubmit={handleSubmit} className="signup-form-card" style={{ marginBottom: 16 }}>
              <div className="input-group">
                <label className="input-label" htmlFor="replacement-reason">
                  Reason for Device Change
                </label>
                <textarea
                  id="replacement-reason"
                  rows={3}
                  className="input-field"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Example: Old phone screen broke and I upgraded to a new Android phone."
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={submitting}
                style={{ minHeight: 46 }}
              >
                <Send size={16} />
                <span>{submitting ? 'Submitting Request...' : 'Submit Replacement Request'}</span>
              </button>
            </form>

            <div className="signup-form-card">
              <h3 style={{ margin: '0 0 10px', fontSize: '0.94rem', fontWeight: 800, color: '#0f214d' }}>
                Previous Replacement Requests
              </h3>
              {loading ? (
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>Loading requests...</div>
              ) : requests.length === 0 ? (
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>No requests submitted yet.</div>
              ) : (
                requests.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      marginBottom: 8,
                      fontSize: '0.82rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>{r.new_device_name || r.newDeviceName || 'Android Device'}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        {r.status === 'approved' ? <CheckCircle2 size={14} color="#10b981" /> : <Clock size={14} color="#f59e0b" />}
                        {String(r.status || 'pending').toUpperCase()}
                      </span>
                    </div>
                    <div style={{ color: '#475569', marginTop: 4 }}>{r.reason}</div>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
