import { apiOrigin } from '../hooks/useRelease.js';

/**
 * Reusable lock screen shown for components that require the Android mobile app.
 */
export default function AppUnlockGate({
  badgeText = 'LOCKED · ANDROID APP REQUIRED',
  featureTitle,
  featureSummary,
  highlights = [],
  userEmail,
  releaseState,
  onRetryRelease,
  onNavigateInstall,
  onCheckActivation,
  isChecking = false,
  activationMessage = '',
  showUnlockCheck = true,
}) {
  const readyRelease = releaseState?.kind === 'release' ? releaseState.release : null;
  const isReleaseLoading = releaseState?.kind === 'loading';
  const canVerifySession = showUnlockCheck && Boolean(onCheckActivation);

  return (
    <div style={{ padding: '16px 0' }}>
      <div
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border-highlight)',
          borderRadius: 16,
          padding: '40px 24px',
          maxWidth: 620,
          margin: '20px auto',
          textAlign: 'center',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 14,
          boxShadow: 'var(--card-shadow)',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: 68,
            height: 68,
            borderRadius: '50%',
            background: 'var(--accent-lime-bg)',
            border: '2px solid var(--border-highlight)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-lime)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="30"
            height="30"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        </div>

        <span
          className="font-mono"
          style={{
            fontSize: '0.72rem',
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'var(--accent-lime)',
            background: 'var(--accent-lime-bg)',
            border: '1px solid var(--border-highlight)',
            padding: '4px 10px',
            borderRadius: 999,
            fontWeight: 700,
          }}
        >
          {badgeText}
        </span>

        <h2
          className="font-heading"
          style={{
            fontSize: '1.55rem',
            fontWeight: 800,
            color: 'var(--text-primary)',
            margin: 0,
            lineHeight: 1.15,
          }}
        >
          {featureTitle}
        </h2>

        <p
          style={{
            fontSize: '0.94rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.55,
            maxWidth: '48ch',
            margin: 0,
          }}
        >
          {featureSummary}
        </p>

        {highlights.length > 0 && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              flexWrap: 'wrap',
              gap: 8,
              marginTop: 2,
            }}
          >
            {highlights.map((item) => (
              <span
                key={item}
                className="font-mono"
                style={{
                  fontSize: '0.74rem',
                  color: 'var(--text-secondary)',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-subtle)',
                  padding: '5px 10px',
                  borderRadius: 6,
                }}
              >
                ✓ {item}
              </span>
            ))}
          </div>
        )}

        {canVerifySession && (
          <div
            style={{
              width: '100%',
              maxWidth: 460,
              textAlign: 'left',
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 10,
              padding: '12px 14px',
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}
          >
            <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
              How to unlock on this dashboard:
            </div>
            <div>1. Download and install the Territory Run Android APK on your phone.</div>
            <div>
              2. Sign in on the mobile app using your account
              {userEmail ? (
                <>
                  {' '}
                  (<span className="font-mono">{userEmail}</span>)
                </>
              ) : null}
              .
            </div>
            <div>
              3. Return here and click <strong>Verify App Login</strong> to unlock your live stats.
            </div>
          </div>
        )}

        {activationMessage && (
          <div
            role="status"
            style={{
              width: '100%',
              maxWidth: 460,
              padding: '10px 12px',
              borderRadius: 8,
              border: '1px solid var(--border-highlight)',
              background: 'var(--accent-lime-bg)',
              color: 'var(--text-primary)',
              fontSize: '0.82rem',
            }}
          >
            {activationMessage}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            justifyContent: 'center',
            marginTop: 6,
          }}
        >
          {readyRelease ? (
            <a
              href={`${apiOrigin}${readyRelease.apkUrl}`}
              download
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                background: 'var(--accent-lime)',
                color: '#070907',
                padding: '12px 22px',
                borderRadius: 8,
                fontWeight: 800,
                fontSize: '0.9rem',
                textDecoration: 'none',
                boxShadow: '0 2px 12px var(--accent-lime-glow)',
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
              </svg>
              <span>Download App (v{readyRelease.versionName})</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={onRetryRelease}
              disabled={isReleaseLoading || !onRetryRelease}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                background: 'var(--accent-lime)',
                color: '#070907',
                border: 'none',
                padding: '12px 22px',
                borderRadius: 8,
                fontWeight: 800,
                fontSize: '0.9rem',
                cursor: isReleaseLoading ? 'wait' : 'pointer',
                opacity: isReleaseLoading ? 0.75 : 1,
                boxShadow: '0 2px 12px var(--accent-lime-glow)',
              }}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
              </svg>
              <span>
                {isReleaseLoading
                  ? 'Checking APK…'
                  : releaseState?.kind === 'error'
                    ? 'Retry APK Download'
                    : 'APK Unavailable (Retry)'}
              </span>
            </button>
          )}

          {canVerifySession && (
            <button
              type="button"
              onClick={onCheckActivation}
              disabled={isChecking}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                background: 'transparent',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
                padding: '12px 18px',
                borderRadius: 8,
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: isChecking ? 'wait' : 'pointer',
              }}
            >
              <span>{isChecking ? 'Checking App Session...' : 'Verify App Login'}</span>
            </button>
          )}

          {onNavigateInstall && (
            <button
              type="button"
              onClick={onNavigateInstall}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'transparent',
                color: 'var(--text-secondary)',
                border: '1px solid var(--border-subtle)',
                padding: '12px 16px',
                borderRadius: 8,
                fontWeight: 600,
                fontSize: '0.86rem',
                cursor: 'pointer',
              }}
            >
              <span>Install Guide →</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
