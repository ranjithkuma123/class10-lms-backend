import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Phone, ShieldCheck, Smartphone } from 'lucide-react';
import { APP_CONFIG } from '../config/env.js';

export function RecoveryInstructionsPage() {
  const navigate = useNavigate();

  const steps = [
    {
      icon: Phone,
      title: '1. Verify Registered Mobile Number',
      desc: 'Have your verified Class 10 student mobile number ready for OTP verification.',
    },
    {
      icon: Smartphone,
      title: '2. Submit Admin Replacement Request',
      desc: 'Explain briefly why your previous Android device was lost, damaged, or factory reset.',
    },
    {
      icon: ShieldCheck,
      title: '3. Admin Deactivates Old Handset',
      desc: 'When Admin approves your request, old tokens and offline video keys on the old phone stop working immediately.',
    },
    {
      icon: CheckCircle2,
      title: '4. Bind New Device & Re-Download Videos',
      desc: 'Sign in on the new Android phone, bind its hardware Keystore key, and re-download any offline lessons.',
    },
  ];

  return (
    <div className="signup-page">
      <div className="signup-container" style={{ maxWidth: 480 }}>
        <div className="signup-top-row">
          <button
            type="button"
            className="icon-btn"
            style={{ background: '#ffffff', color: '#0f214d', boxShadow: 'var(--shadow-sm)' }}
            onClick={() => navigate(-1)}
            aria-label="Back"
          >
            <ArrowLeft size={20} />
          </button>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary)' }}>
            ACCOUNT RECOVERY GUIDE
          </span>
        </div>

        <h1 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 800, color: '#0f214d' }}>
          Switching or Recovering Your Phone
        </h1>
        <p style={{ margin: '0 0 16px', fontSize: '0.88rem', color: '#526586' }}>
          Ramu Tech Academy enforces one active phone per subscription. Follow these steps whenever
          moving to a replacement Android device:
        </p>

        <div className="signup-form-card" style={{ marginBottom: 14 }}>
          {steps.map((s) => {
            const StepIcon = s.icon;
            return (
              <div key={s.title} style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                <StepIcon size={20} color="#1e64f0" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f214d' }}>{s.title}</div>
                  <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: 2 }}>{s.desc}</div>
                </div>
              </div>
            );
          })}

          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: 10,
              padding: '10px 12px',
              fontSize: '0.8rem',
              color: '#1e3a8a',
            }}
          >
            <strong>Need Help Unbinding an Inaccessible Old Phone?</strong> Email{' '}
            <strong>{APP_CONFIG.supportEmail || 'support@class10lms.in'}</strong> from your registered
            student email with your Student Code.
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => navigate('/device-replacement')}
          style={{ minHeight: 46 }}
        >
          Go to Replacement Request
        </button>
      </div>
    </div>
  );
}
