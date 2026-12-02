import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import * as m from 'motion/react-m';
import ThemeToggle from './ThemeToggle.jsx';
import usePresentationMotion from '../hooks/usePresentationMotion.js';
import {
  confirmEmailVerification,
  confirmPasswordReset,
  formatAuthErrorMessage,
  normalizeEmail,
  requestPasswordReset,
  takeRedirectError,
  validateActionToken,
  validateDisplayName,
  validatePassword,
  validatePhone,
} from '../services/authService.js';

const AuthAthleteCanvas = lazy(() => import('./auth3d/AuthAthleteCanvas.jsx'));

const LEGAL_COPY = {
  terms: 'Terms: Run & Conquer records GPS workout routes to assign H3 resolution-11 cells (~50 m) under fair-play speed and cooldown rules.',
  privacy: 'Privacy: Location coordinates are only recorded during active runs you start, with stealth home-area hiding and account erasure controls.',
};

const RECOVERY_MODES = new Set(['forgot', 'reset', 'verify']);

function readInitialActionToken() {
  if (typeof window === 'undefined') return '';
  const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
  const fromHash = new URLSearchParams(hashQuery).get('token');
  const fromSearch = new URLSearchParams(window.location.search).get('token');
  return fromHash || fromSearch || '';
}

function PasswordInputWithToggle({
  id,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  visible,
  onToggleVisible,
  toggleLabelShow,
  toggleLabelHide,
  disabled,
}) {
  return (
    <div className="form-group">
      <label htmlFor={id} className="form-label">
        {label} <span className="required-star">*</span>
      </label>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          className="form-input"
          style={{ paddingRight: 48 }}
          placeholder={placeholder}
          value={value}
          onChange={onChange}
          autoComplete={autoComplete}
          required
          disabled={disabled}
        />
        <button
          type="button"
          className="font-mono"
          onClick={onToggleVisible}
          aria-label={visible ? toggleLabelHide : toggleLabelShow}
          style={{
            position: 'absolute',
            right: 8,
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary)',
            fontSize: 10,
            fontWeight: 700,
            padding: '4px 6px',
          }}
        >
          {visible ? 'HIDE' : 'SHOW'}
        </button>
      </div>
    </div>
  );
}

function AuthStageStaticFallback({ isMobile, privacyActive }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        overflow: 'hidden',
        background: 'radial-gradient(circle at 52% 42%, rgba(182,255,0,0.08) 0%, #050705 64%)',
      }}
    >
      <img
        src="/assets/athlete-standing.jpg"
        alt=""
        style={{
          height: isMobile ? '100%' : '88%',
          width: 'auto',
          objectFit: 'contain',
          opacity: privacyActive ? 0.72 : 0.94,
          transform: privacyActive
            ? 'perspective(900px) rotateY(-14deg) translateX(-14px)'
            : 'perspective(900px) rotateY(0deg)',
          transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease',
          maskImage: 'radial-gradient(ellipse 68% 82% at 50% 50%, #000 56%, transparent 96%)',
          WebkitMaskImage: 'radial-gradient(ellipse 68% 82% at 50% 50%, #000 56%, transparent 96%)',
        }}
      />
    </div>
  );
}

export default function AuthPage({
  theme,
  onToggleTheme,
  onNavigateLanding,
  onSuccess,
  auth,
  initialMode = 'login',
}) {
  const animate = usePresentationMotion();
  const pointerRef = useRef({ x: 0, y: 0 });
  const formRef = useRef(null);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [privacyGazeActive, setPrivacyGazeActive] = useState(false);

  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [actionToken, setActionToken] = useState(readInitialActionToken);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [localError, setLocalError] = useState(() => {
    const err = takeRedirectError();
    return err ? formatAuthErrorMessage(err) : '';
  });
  const [localSuccess, setLocalSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [legalDoc, setLegalDoc] = useState(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    const onResize = () => {
      if (typeof window !== 'undefined') setIsMobile(window.innerWidth < 768);
    };
    const onPointerMove = (e) => {
      if (typeof window === 'undefined' || window.innerWidth < 768 || !animate) return;
      pointerRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerRef.current.y = (e.clientY / window.innerHeight - 0.5) * -2;
    };

    onResize();
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [animate]);

  const handleFormFocusCapture = (e) => {
    if (e.target?.tagName === 'INPUT') {
      setPrivacyGazeActive(true);
    }
  };

  const handleFormBlurCapture = (e) => {
    const next = e.relatedTarget;
    if (!formRef.current || !next || !formRef.current.contains(next) || next.tagName !== 'INPUT') {
      setPrivacyGazeActive(false);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setLocalError('');
    setLocalSuccess('');
    setPrivacyGazeActive(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError('');
    setLocalSuccess('');

    if (mode === 'forgot') {
      const normEmail = normalizeEmail(email);
      if (!normEmail || !normEmail.includes('@')) {
        setLocalError('Please enter a valid email address.');
        return;
      }
      setIsSubmitting(true);
      try {
        const res = await (auth?.requestPasswordReset
          ? auth.requestPasswordReset(normEmail)
          : requestPasswordReset(normEmail));
        setLocalSuccess(
          res?.message || 'If an account exists, a password reset email will arrive shortly.'
        );
      } catch (err) {
        setLocalError(formatAuthErrorMessage(err, 'Could not send reset email.'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (!validateActionToken(actionToken)) {
        setLocalError('Please enter a valid 43-character password reset token.');
        return;
      }
      if (!validatePassword(password) || String(password).length < 10) {
        setLocalError('New password must be 10–128 characters (spaces are allowed).');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match. Please re-enter.');
        return;
      }
      setIsSubmitting(true);
      try {
        await (auth?.confirmPasswordReset
          ? auth.confirmPasswordReset({ token: actionToken.trim(), newPassword: password })
          : confirmPasswordReset({ token: actionToken.trim(), newPassword: password }));
        setPassword('');
        setConfirmPassword('');
        setActionToken('');
        setLocalSuccess('Password reset complete. You can now sign in with your new password.');
      } catch (err) {
        setLocalError(formatAuthErrorMessage(err, 'Password reset failed.'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'verify') {
      if (!validateActionToken(actionToken)) {
        setLocalError('Please enter a valid 43-character email verification token.');
        return;
      }
      setIsSubmitting(true);
      try {
        await (auth?.confirmEmailVerification
          ? auth.confirmEmailVerification(actionToken.trim())
          : confirmEmailVerification(actionToken.trim()));
        setActionToken('');
        setLocalSuccess('Email verified! Your account is ready.');
      } catch (err) {
        setLocalError(formatAuthErrorMessage(err, 'Email verification failed.'));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const normEmail = normalizeEmail(email);
    if (!normEmail || !normEmail.includes('@')) {
      setLocalError('Please enter a valid email address.');
      return;
    }

    if (mode === 'register') {
      if (!validateDisplayName(displayName)) {
        setLocalError('Full name must be between 2 and 60 characters.');
        return;
      }
      if (!validatePhone(phone)) {
        setLocalError('Please enter a valid phone number (at least 10 digits).');
        return;
      }
      if (!validatePassword(password) || String(password).length < 10) {
        setLocalError('Password must be 10–128 characters (spaces are allowed — matches app policy).');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match. Please re-enter.');
        return;
      }

      setIsSubmitting(true);
      try {
        await auth.register({
          email: normEmail,
          password,
          displayName,
          phone,
        });
        onSuccess?.();
      } catch (err) {
        setLocalError(formatAuthErrorMessage(err, 'Registration failed.'));
      } finally {
        setIsSubmitting(false);
      }
    } else {
      if (!password) {
        setLocalError('Please enter your password.');
        return;
      }

      setIsSubmitting(true);
      try {
        await auth.login({ email: normEmail, password });
        onSuccess?.();
      } catch (err) {
        setLocalError(formatAuthErrorMessage(err, 'Invalid email or password.'));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleGoogleAuth = async () => {
    setLocalError('');
    setLocalSuccess('');
    setIsSubmitting(true);
    try {
      await auth.googleLogin(undefined, phone);
      onSuccess?.();
    } catch (err) {
      setLocalError(formatAuthErrorMessage(err, 'Google authentication could not be completed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isDuplicateAccountError = localError.toLowerCase().includes('already exists');
  const isGoogleSetupError =
    localError.toLowerCase().includes('not set up on this site') ||
    localError.toLowerCase().includes('not configured');

  const cardHeading =
    mode === 'forgot'
      ? 'RECOVER ACCESS.'
      : mode === 'reset'
        ? 'SET NEW PASSWORD.'
        : mode === 'verify'
          ? 'VERIFY YOUR EMAIL.'
          : 'WELCOME TO THE BATTLEFIELD.';

  const cardSubtitle =
    mode === 'forgot'
      ? 'Enter your account email and we will send reset instructions.'
      : mode === 'reset'
        ? 'Paste your 43-character reset token and choose a strong password.'
        : mode === 'verify'
          ? 'Paste the 43-character verification token from your inbox.'
          : 'Your next journey starts here.';

  return (
    <div className={`auth-page-container ${theme === 'dark' ? 'theme-dark' : 'theme-light'}`}>
      {/* Slim Header */}
      <header className="auth-topbar">
        <div
          className="auth-brand"
          onClick={onNavigateLanding}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigateLanding?.();
            }
          }}
          role="button"
          tabIndex={0}
          aria-label="Go to Home"
        >
          <span className="brand-logo-mark" aria-hidden="true">
            <svg viewBox="0 0 28 28" width="22" height="22" fill="none">
              <path
                d="M4 22L12 4l6 10 6-10v18"
                stroke="var(--accent-lime)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="brand-title font-heading">RUN &amp; CONQUER</span>
        </div>

        <div className="auth-topbar-actions">
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          <button type="button" className="btn-auth-back" onClick={onNavigateLanding}>
            ← Back to Home
          </button>
        </div>
      </header>

      {/* Desktop Split 55% Left / 45% Right */}
      <main className="auth-split">
        {/* LEFT — Standing Athlete Studio Showcase with Privacy Gaze Response */}
        <m.section
          className="auth-stage"
          aria-label="Run and Conquer Athlete Studio"
          data-privacy-gaze={privacyGazeActive ? 'averted' : 'tracking'}
          initial={!animate ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.55 }}
        >
          <Suspense fallback={<AuthStageStaticFallback isMobile={isMobile} privacyActive={privacyGazeActive} />}>
            <AuthAthleteCanvas
              pointerRef={pointerRef}
              privacyActive={privacyGazeActive}
              reducedMotion={!animate}
              isMobile={isMobile}
            />
          </Suspense>

          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(180deg, rgba(5,7,5,0.28) 0%, rgba(5,7,5,0) 32%, rgba(5,7,5,0.72) 86%, #050705 100%)',
              pointerEvents: 'none',
              zIndex: 2,
            }}
          />

          <div
            style={{
              position: 'relative',
              zIndex: 4,
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <span
              className="font-mono"
              style={{
                fontSize: 11,
                letterSpacing: '0.16em',
                color: privacyGazeActive ? '#B6FF00' : '#9CA3AF',
                transition: 'color 220ms ease',
              }}
            >
              {privacyGazeActive ? 'PRIVACY GAZE // LOOKS AWAY' : 'RUN IT. CLAIM IT. DEFEND IT.'}
            </span>
          </div>
        </m.section>

        {/* RIGHT — Authentication & Recovery Card */}
        <section className="auth-panel-wrap" aria-label="Authentication controls">
          <m.div
            className="auth-card"
            initial={!animate ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42 }}
          >
            <div>
              <span
                className="font-mono"
                style={{
                  fontSize: 11,
                  color: 'var(--accent-lime)',
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  display: 'block',
                  marginBottom: 6,
                }}
              >
                RUN &amp; CONQUER
              </span>
              <h1
                className="font-heading"
                style={{
                  fontSize: 'clamp(24px, 2.3vw, 30px)',
                  lineHeight: 1.0,
                  color: 'var(--text-primary)',
                  margin: 0,
                }}
              >
                {cardHeading}
              </h1>
              <p
                style={{
                  marginTop: 6,
                  marginBottom: 0,
                  fontSize: 13,
                  lineHeight: 1.45,
                  color: 'var(--text-secondary)',
                }}
              >
                {cardSubtitle}
              </p>
            </div>

            {/* Sign In / Create Account Tabs (or Recovery Navigation) */}
            {!RECOVERY_MODES.has(mode) ? (
              <div className="auth-mode-tabs" role="tablist" aria-label="Authentication Mode">
                {[
                  { id: 'login', label: 'SIGN IN' },
                  { id: 'register', label: 'CREATE ACCOUNT' },
                ].map((tab) => {
                  const isSelected = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      className={`auth-mode-tab font-mono ${isSelected ? 'is-active' : ''}`}
                      onClick={() => switchMode(tab.id)}
                    >
                      {isSelected && (
                        <m.span
                          layoutId={animate ? 'authActiveTabPill' : undefined}
                          className="auth-mode-pill"
                          transition={{ type: 'spring', stiffness: 440, damping: 34 }}
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="auth-mode-tabs" role="tablist" aria-label="Account Recovery Mode">
                {[
                  { id: 'forgot', label: 'FORGOT' },
                  { id: 'reset', label: 'RESET' },
                  { id: 'verify', label: 'VERIFY' },
                ].map((tab) => {
                  const isSelected = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      className={`auth-mode-tab font-mono ${isSelected ? 'is-active' : ''}`}
                      onClick={() => switchMode(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Alert & Success Banners */}
            {localError && (
              <div className="auth-alert-banner" role="alert">
                <span aria-hidden="true">!</span>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0 }}>{localError}</p>
                  {isDuplicateAccountError && mode === 'register' && (
                    <button
                      type="button"
                      className="btn-alert-action"
                      onClick={() => switchMode('login')}
                    >
                      Switch to Sign In →
                    </button>
                  )}
                  {isGoogleSetupError && (
                    <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                      Set matching <code>VITE_GOOGLE_CLIENT_ID</code> (or <code>VITE_GOOGLE_WEB_CLIENT_ID</code>) and server <code>GOOGLE_WEB_CLIENT_ID</code> with <code>{typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'}</code> allowed in Google Cloud Console.
                    </p>
                  )}
                </div>
              </div>
            )}

            {localSuccess && (
              <div
                role="status"
                style={{
                  display: 'flex',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  background: 'var(--accent-lime-bg)',
                  border: '1px solid var(--border-highlight)',
                  color: 'var(--accent-lime)',
                  fontSize: 12,
                  marginBottom: 10,
                }}
              >
                <span aria-hidden="true">✓</span>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0 }}>{localSuccess}</p>
                  {mode === 'forgot' && (
                    <button
                      type="button"
                      className="btn-alert-action"
                      onClick={() => switchMode('reset')}
                    >
                      Have your reset token? Enter it now →
                    </button>
                  )}
                  {(mode === 'reset' || mode === 'verify') && (
                    <button
                      type="button"
                      className="btn-alert-action"
                      onClick={() => switchMode('login')}
                    >
                      Proceed to Sign In →
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Google Authentication (Sign In & Create Account) */}
            {!RECOVERY_MODES.has(mode) && (
              <>
                <button
                  type="button"
                  className="btn-google-auth"
                  onClick={handleGoogleAuth}
                  disabled={isSubmitting}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>{mode === 'register' ? 'Sign up with Google' : 'Continue with Google'}</span>
                </button>

                <div className="auth-divider font-mono">
                  <span>OR WITH CREDENTIALS</span>
                </div>
              </>
            )}

            {/* Auth Form with Privacy Focus Capture */}
            <m.form
              ref={formRef}
              key={mode}
              initial={!animate ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleSubmit}
              onFocusCapture={handleFormFocusCapture}
              onBlurCapture={handleFormBlurCapture}
              className="auth-form"
              noValidate
            >
              {mode === 'register' && (
                <div className="auth-form-row">
                  <div className="form-group">
                    <label htmlFor="reg-fullname" className="form-label">
                      Full Name <span className="required-star">*</span>
                    </label>
                    <input
                      id="reg-fullname"
                      type="text"
                      className="form-input"
                      placeholder="e.g. Arjun Sharma"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      autoComplete="name"
                      required
                      disabled={isSubmitting}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="reg-phone" className="form-label">
                      Phone Number <span className="required-star">*</span>
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      className="form-input font-mono"
                      placeholder="+91 98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      autoComplete="tel"
                      required
                      disabled={isSubmitting}
                    />
                  </div>
                </div>
              )}

              {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
                <div className="form-group">
                  <label htmlFor="auth-email" className="form-label">
                    Email Address <span className="required-star">*</span>
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    className="form-input font-mono"
                    placeholder="runner@gmail.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                    disabled={isSubmitting}
                  />
                </div>
              )}

              {(mode === 'reset' || mode === 'verify') && (
                <div className="form-group">
                  <label htmlFor="auth-action-token" className="form-label">
                    {mode === 'reset' ? 'Reset Token' : 'Verification Token'}{' '}
                    <span className="required-star">*</span>
                  </label>
                  <input
                    id="auth-action-token"
                    type="text"
                    className="form-input font-mono"
                    placeholder="43-character token from email"
                    value={actionToken}
                    onChange={(e) => setActionToken(e.target.value)}
                    autoComplete="off"
                    required
                    disabled={isSubmitting}
                  />
                </div>
              )}

              {(mode === 'register' || mode === 'reset') && (
                <>
                  <div className="auth-form-row">
                    <PasswordInputWithToggle
                      id="auth-password"
                      label={mode === 'reset' ? 'New Password' : 'Password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="10+ chars"
                      autoComplete="new-password"
                      visible={showPassword}
                      onToggleVisible={() => setShowPassword((v) => !v)}
                      toggleLabelShow="Show password"
                      toggleLabelHide="Hide password"
                      disabled={isSubmitting}
                    />
                    <PasswordInputWithToggle
                      id="reg-confirm-password"
                      label="Confirm Password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter"
                      autoComplete="new-password"
                      visible={showConfirmPassword}
                      onToggleVisible={() => setShowConfirmPassword((v) => !v)}
                      toggleLabelShow="Show repeated password"
                      toggleLabelHide="Hide repeated password"
                      disabled={isSubmitting}
                    />
                  </div>
                  <p style={{ margin: '-6px 0 10px', fontSize: 11, color: 'var(--text-muted)' }}>
                    Use 10–128 characters. Same account works on both the website and Android app.
                  </p>
                </>
              )}

              {mode === 'login' && (
                <>
                  <PasswordInputWithToggle
                    id="auth-password"
                    label="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    visible={showPassword}
                    onToggleVisible={() => setShowPassword((v) => !v)}
                    toggleLabelShow="Show password"
                    toggleLabelHide="Hide password"
                    disabled={isSubmitting}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                    <button
                      type="button"
                      className="btn-link-switch"
                      onClick={() => switchMode('verify')}
                    >
                      Verify email token
                    </button>
                    <button
                      type="button"
                      className="btn-link-switch"
                      onClick={() => switchMode('forgot')}
                    >
                      Forgot password?
                    </button>
                  </div>
                </>
              )}

              <button
                type="submit"
                className="btn-auth-submit font-heading"
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? 'AUTHENTICATING...'
                  : mode === 'login'
                    ? 'ENTER THE ARENA →'
                    : mode === 'register'
                      ? 'CREATE MY ACCOUNT →'
                      : mode === 'forgot'
                        ? 'SEND RESET EMAIL →'
                        : mode === 'reset'
                          ? 'RESET PASSWORD →'
                          : 'CONFIRM EMAIL →'}
              </button>

              {mode === 'register' && (
                <div>
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
                    By creating an account you agree to our{' '}
                    <button
                      type="button"
                      className="btn-link-switch"
                      onClick={() => setLegalDoc((d) => (d === 'terms' ? null : 'terms'))}
                    >
                      Terms and Conditions
                    </button>{' '}
                    &amp;{' '}
                    <button
                      type="button"
                      className="btn-link-switch"
                      onClick={() => setLegalDoc((d) => (d === 'privacy' ? null : 'privacy'))}
                    >
                      Privacy Policy
                    </button>
                    .
                  </p>
                  {legalDoc && (
                    <div
                      role="region"
                      aria-label="Policy notice"
                      style={{
                        marginTop: 8,
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-subtle)',
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {LEGAL_COPY[legalDoc]}
                    </div>
                  )}
                </div>
              )}
            </m.form>

            {/* Bottom Switch */}
            <div style={{ marginTop: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
              {mode === 'login' ? (
                <p style={{ margin: 0 }}>
                  New to the battlefield?{' '}
                  <button type="button" className="btn-link-switch" onClick={() => switchMode('register')}>
                    Create your account.
                  </button>
                </p>
              ) : mode === 'register' ? (
                <p style={{ margin: 0 }}>
                  Already have an account?{' '}
                  <button type="button" className="btn-link-switch" onClick={() => switchMode('login')}>
                    Sign in.
                  </button>
                </p>
              ) : (
                <p style={{ margin: 0 }}>
                  Remembered your credentials?{' '}
                  <button type="button" className="btn-link-switch" onClick={() => switchMode('login')}>
                    Back to Sign In.
                  </button>
                </p>
              )}
            </div>
          </m.div>
        </section>
      </main>
    </div>
  );
}
