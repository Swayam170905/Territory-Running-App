import { useCallback, useEffect, useState } from 'react';
import {
  changePassword,
  confirmEmailVerification,
  formatAuthErrorMessage,
  getStoredSession,
  listActiveSessions,
  listAuthIdentities,
  requestEmailVerification,
  revokeActiveSession,
  validateActionToken,
  validatePassword,
} from '../services/authService.js';

const inputStyle = {
  width: '100%',
  background: 'var(--bg-card-hover)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 6,
  padding: '8px 10px',
  color: 'var(--text-primary)',
  fontSize: '0.85rem',
  boxSizing: 'border-box',
};

const secondaryBtnStyle = {
  background: 'transparent',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
  padding: '7px 12px',
  borderRadius: 6,
  fontSize: '0.78rem',
  fontWeight: 600,
  cursor: 'pointer',
};

function formatDateLabel(value) {
  if (!value) return 'Unknown';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return String(value);
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(parsed));
}

export default function AccountSecurityPanel({ user, cardStyle }) {
  const [identities, setIdentities] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loadingSecurity, setLoadingSecurity] = useState(false);
  const [revokingId, setRevokingId] = useState(null);

  const [verifyToken, setVerifyToken] = useState('');
  const [emailVerifiedLocal, setEmailVerifiedLocal] = useState(Boolean(user?.emailVerified));

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [statusNotice, setStatusNotice] = useState(null);
  const [errorNotice, setErrorNotice] = useState('');
  const [busyAction, setBusyAction] = useState('');

  useEffect(() => {
    setEmailVerifiedLocal(Boolean(user?.emailVerified));
  }, [user?.emailVerified]);

  const loadSecurityData = useCallback(async ({ silent = false } = {}) => {
    setLoadingSecurity(true);
    if (!silent) {
      setErrorNotice('');
      setStatusNotice(null);
    }
    try {
      const [idRes, sessRes] = await Promise.all([
        listAuthIdentities(),
        listActiveSessions(),
      ]);
      setIdentities(Array.isArray(idRes?.identities) ? idRes.identities : []);
      setSessions(Array.isArray(sessRes?.sessions) ? sessRes.sessions : []);
    } catch (err) {
      if (!silent) {
        setErrorNotice(formatAuthErrorMessage(err, 'Could not load security details.'));
      }
    } finally {
      setLoadingSecurity(false);
    }
  }, []);

  useEffect(() => {
    if (getStoredSession()) {
      loadSecurityData({ silent: true });
    }
  }, [loadSecurityData]);

  const handleRequestVerifyEmail = async () => {
    setErrorNotice('');
    setStatusNotice(null);
    setBusyAction('verify-request');
    try {
      const res = await requestEmailVerification();
      setStatusNotice(res?.message || 'Verification email requested.');
    } catch (err) {
      setErrorNotice(formatAuthErrorMessage(err, 'Could not request verification email.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleConfirmVerifyEmail = async () => {
    setErrorNotice('');
    setStatusNotice(null);
    if (!validateActionToken(verifyToken)) {
      setErrorNotice('Please enter a valid 43-character verification token.');
      return;
    }
    setBusyAction('verify-confirm');
    try {
      await confirmEmailVerification(verifyToken.trim());
      setEmailVerifiedLocal(true);
      setVerifyToken('');
      setStatusNotice('Email address verified successfully!');
    } catch (err) {
      setErrorNotice(formatAuthErrorMessage(err, 'Verification token could not be confirmed.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleChangePassword = async () => {
    setErrorNotice('');
    setStatusNotice(null);
    if (!currentPassword) {
      setErrorNotice('Please enter your current password.');
      return;
    }
    if (!validatePassword(newPassword)) {
      setErrorNotice('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorNotice('New passwords do not match.');
      return;
    }
    setBusyAction('change-password');
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatusNotice('Password updated cleanly! Other active sessions remain protected.');
    } catch (err) {
      setErrorNotice(formatAuthErrorMessage(err, 'Password change failed.'));
    } finally {
      setBusyAction('');
    }
  };

  const handleRevokeSession = async (sessionId) => {
    setErrorNotice('');
    setStatusNotice(null);
    setRevokingId(sessionId);
    try {
      await revokeActiveSession(sessionId);
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      setStatusNotice('Device session revoked.');
    } catch (err) {
      setErrorNotice(formatAuthErrorMessage(err, 'Could not revoke session.'));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {errorNotice && (
        <div
          role="alert"
          style={{
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#f87171',
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          {errorNotice}
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          style={{
            background: 'var(--accent-lime-bg)',
            border: '1px solid var(--accent-lime)',
            color: 'var(--accent-lime)',
            padding: '10px 14px',
            borderRadius: 8,
            fontSize: '0.84rem',
            fontWeight: 600,
          }}
        >
          ✓ {statusNotice}
        </div>
      )}

      {/* Email Verification */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div>
            <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', margin: 0 }}>
              Email Verification &amp; Identity
            </h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {user?.email || 'No signed-in email loaded'}
            </div>
          </div>
          <span
            className="font-mono"
            style={{
              fontSize: '0.72rem',
              fontWeight: 700,
              padding: '3px 8px',
              borderRadius: 4,
              background: emailVerifiedLocal ? 'var(--accent-lime-bg)' : 'rgba(245, 158, 11, 0.15)',
              color: emailVerifiedLocal ? 'var(--accent-lime)' : '#f59e0b',
            }}
          >
            {emailVerifiedLocal ? '✓ VERIFIED' : 'PENDING VERIFICATION'}
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            onClick={handleRequestVerifyEmail}
            disabled={Boolean(busyAction)}
            style={secondaryBtnStyle}
          >
            {busyAction === 'verify-request' ? 'Sending...' : 'Send Verification Email'}
          </button>

          <input
            type="text"
            aria-label="Verification Token"
            placeholder="Paste 43-char verification token"
            value={verifyToken}
            onChange={(e) => setVerifyToken(e.target.value)}
            style={{ ...inputStyle, flex: '1 1 220px' }}
          />

          <button
            type="button"
            onClick={handleConfirmVerifyEmail}
            disabled={Boolean(busyAction)}
            style={{
              ...secondaryBtnStyle,
              background: 'var(--accent-lime-bg)',
              borderColor: 'var(--accent-lime)',
              color: 'var(--accent-lime)',
            }}
          >
            {busyAction === 'verify-confirm' ? 'Confirming...' : 'Confirm Email'}
          </button>
        </div>
      </div>

      {/* Password Update */}
      <div style={cardStyle}>
        <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
          Update Account Password
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <div>
            <label htmlFor="sec-cur-pw" style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              Current Password
            </label>
            <input
              id="sec-cur-pw"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="sec-new-pw" style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              New Password
            </label>
            <input
              id="sec-new-pw"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="At least 8 characters"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="sec-conf-pw" style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
              Confirm New Password
            </label>
            <input
              id="sec-conf-pw"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              style={inputStyle}
            />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            onClick={handleChangePassword}
            disabled={Boolean(busyAction)}
            style={secondaryBtnStyle}
          >
            {busyAction === 'change-password' ? 'Updating...' : 'Update Password'}
          </button>
        </div>
      </div>

      {/* Linked Identities & Active Sessions */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', margin: 0 }}>
            Linked Login Providers &amp; Active Sessions
          </h3>
          <button
            type="button"
            onClick={() => loadSecurityData({ silent: false })}
            disabled={loadingSecurity}
            style={secondaryBtnStyle}
          >
            {loadingSecurity ? 'Refreshing...' : 'Refresh Security Status'}
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          <div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
              Sign-In Methods ({identities.length})
            </div>
            {identities.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                Sign in with an active API session to view linked Google &amp; password credentials.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {identities.map((ident) => (
                  <div
                    key={ident.id || `${ident.provider}-${ident.emailAtSignup}`}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                        {ident.provider === 'GOOGLE' ? 'Google OAuth' : 'Email & Password'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        {ident.emailAtSignup || user?.email}
                      </div>
                    </div>
                    <span className="font-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {formatDateLabel(ident.lastUsedAt || ident.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>
              Active Sessions ({sessions.length})
            </div>
            {sessions.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                No remote device sessions loaded. Click &ldquo;Refresh Security Status&rdquo; when online.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {sessions.map((sess) => (
                  <div
                    key={sess.id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                          {sess.deviceLabel || 'Device Session'}
                        </span>
                        {sess.current && (
                          <span
                            className="font-mono"
                            style={{
                              fontSize: '0.68rem',
                              padding: '1px 6px',
                              borderRadius: 4,
                              background: 'var(--accent-lime-bg)',
                              color: 'var(--accent-lime)',
                            }}
                          >
                            CURRENT
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                        Active: {formatDateLabel(sess.lastUsedAt || sess.createdAt)}
                      </div>
                    </div>

                    {!sess.current && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(sess.id)}
                        disabled={revokingId === sess.id}
                        style={{
                          ...secondaryBtnStyle,
                          padding: '4px 10px',
                          borderColor: 'rgba(239, 68, 68, 0.4)',
                          color: '#f87171',
                        }}
                      >
                        {revokingId === sess.id ? 'Revoking...' : 'Revoke'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
