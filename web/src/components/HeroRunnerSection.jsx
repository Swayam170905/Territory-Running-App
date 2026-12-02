import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import * as m from 'motion/react-m';
import DownloadControl from './DownloadControl.jsx';
import { releaseDate, releaseErrorMessage } from '../hooks/useRelease.js';
import usePresentationMotion from '../hooks/usePresentationMotion.js';

const HeroRunnerCanvas = lazy(() => import('./hero3d/HeroRunnerCanvas.jsx'));

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getHeroPhase(p) {
  if (p < 0.24) return { code: '01 / STANCE', label: 'ATHLETE READY · 3/4 HERO LOCK' };
  if (p < 0.68) return { code: '02 / SPRINT', label: 'LEFT → RIGHT · CLAIMING H3 HEXES' };
  return { code: '03 / CONQUEST', label: 'TERRAIN REVEALED · GPS ROUTE ACTIVE' };
}

export default function HeroRunnerSection({
  theme,
  control,
  state,
  device,
  heroRef,
  onNavigate,
  isAuthenticated,
}) {
  const sectionRef = useRef(null);
  const targetProgressRef = useRef(0);
  const animate = usePresentationMotion();

  const [scrollPct, setScrollPct] = useState(0);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const onResize = () => {
      if (typeof window !== 'undefined') setIsMobile(window.innerWidth < 768);
    };
    const onScroll = () => {
      const el = sectionRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = clamp(-rect.top / scrollable, 0, 1);
      targetProgressRef.current = raw;
      const pct = Math.round(raw * 100);
      setScrollPct(pct);
      setPhaseIdx(raw < 0.24 ? 0 : raw < 0.68 ? 1 : 2);
    };
    onResize();
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const phase = getHeroPhase(phaseIdx === 0 ? 0.1 : phaseIdx === 1 ? 0.45 : 0.85);
  const hexesClaimed = 14 + Math.round((scrollPct / 100) * 18);
  const copyFadeOut = scrollPct > 84 ? Math.max(0.25, 1 - (scrollPct - 84) / 22) : 1;
  const lines = ['RUN IT.', 'CLAIM IT.', 'DEFEND IT.'];

  return (
    <section
      id="top"
      ref={sectionRef}
      aria-labelledby="hero-title"
      style={{
        position: 'relative',
        height: isMobile ? '170vh' : '185vh',
        background: '#050705',
        color: '#ffffff',
        padding: 0,
        margin: 0,
        maxWidth: 'none',
        width: '100%',
      }}
    >
      {/* Full-Viewport Sticky 3D Sports-Game Stage */}
      <div
        style={{
          position: 'sticky',
          top: 0,
          height: '100vh',
          minHeight: 560,
          width: '100%',
          overflow: 'hidden',
          background:
            'radial-gradient(circle at 68% 45%, #0A100B 0%, #050705 64%)',
        }}
      >
        {/* Real-Time 3D Rigged Athlete + Terrain + Hexes WebGL Scene */}
        <Suspense fallback={null}>
          <HeroRunnerCanvas
            targetProgressRef={targetProgressRef}
            reducedMotion={!animate}
            isMobile={isMobile}
          />
        </Suspense>

        {/* Cinematic Framing Gradient Scrim */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: isMobile
              ? 'linear-gradient(180deg, rgba(5,7,5,0.62) 0%, rgba(5,7,5,0.12) 34%, rgba(5,7,5,0.88) 76%, #050705 100%)'
              : 'linear-gradient(90deg, rgba(5,7,5,0.92) 0%, rgba(5,7,5,0.68) 38%, rgba(5,7,5,0.12) 68%, rgba(5,7,5,0.38) 100%)',
            pointerEvents: 'none',
          }}
        />

        {/* Editorial Hero Overlay Container */}
        <div
          style={{
            position: 'relative',
            zIndex: 5,
            width: 'min(100% - 32px, 1248px)',
            height: '100%',
            marginInline: 'auto',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: isMobile ? 'flex-end' : 'center',
            paddingTop: isMobile ? 76 : 64,
            paddingBottom: isMobile ? 24 : 42,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              maxWidth: isMobile ? '100%' : 580,
              opacity: copyFadeOut,
              transition: 'opacity 140ms linear',
              pointerEvents: 'auto',
            }}
          >
            {/* Telemetry Kicker */}
            <m.p
              className="eyebrow hero-kicker font-mono"
              initial={!animate ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                color: '#B6FF00',
                fontSize: isMobile ? 11 : 12,
                fontWeight: 700,
                letterSpacing: '0.16em',
                marginBottom: isMobile ? 10 : 18,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: '#B6FF00',
                  boxShadow: '0 0 10px #B6FF00',
                }}
              />
              GPS RUNNING // TERRITORY CONQUEST
            </m.p>

            {/* Word-by-Word / Line-by-Line Staggered Display Headline */}
            <h1
              id="hero-title"
              aria-label="Run it. Claim it. Defend it."
              style={{
                fontSize: isMobile ? 'clamp(46px, 12vw, 62px)' : 'clamp(64px, 7.2vw, 108px)',
                lineHeight: 0.9,
                letterSpacing: '-0.025em',
                margin: 0,
              }}
            >
              {lines.map((line, index) => {
                const isDefend = line === 'DEFEND IT.';
                return (
                  <m.span
                    key={line}
                    className={
                      isDefend
                        ? theme === 'light'
                          ? 'hero-headline-defend brush-highlight'
                          : 'hero-headline-defend glow-defend'
                        : 'hero-headline-line'
                    }
                    aria-hidden="true"
                    initial={!animate ? false : { opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.55, delay: 0.08 + index * 0.11 }}
                    style={{
                      display: 'block',
                      color: isDefend ? '#B6FF00' : '#FFFFFF',
                      textShadow: isDefend ? '0 0 32px rgba(182, 255, 0, 0.45)' : 'none',
                    }}
                  >
                    {line}
                  </m.span>
                );
              })}
            </h1>

            <m.p
              className="hero-description"
              initial={!animate ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.36 }}
              style={{
                marginTop: isMobile ? 12 : 20,
                maxWidth: '44ch',
                fontSize: isMobile ? 14 : 18,
                lineHeight: 1.5,
                color: '#9CA3AF',
              }}
            >
              Turn your everyday runs into a battle for territory. Track your routes, claim real-world areas and compete with runners around you.
            </m.p>

            {/* Primary & Secondary CTAs */}
            <m.div
              className="hero-cta-group"
              initial={!animate ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.46 }}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 12,
                marginTop: isMobile ? 16 : 26,
              }}
            >
              <button
                type="button"
                className="hero-btn-primary"
                onClick={() => onNavigate(isAuthenticated ? 'dashboard' : 'auth')}
                style={{
                  background: '#B6FF00',
                  color: '#050705',
                  border: '1px solid #B6FF00',
                  padding: isMobile ? '12px 20px' : '14px 28px',
                  fontSize: isMobile ? 13 : 15,
                  fontWeight: 800,
                  borderRadius: 6,
                  boxShadow: '0 0 24px rgba(182, 255, 0, 0.35)',
                }}
              >
                GET STARTED <span aria-hidden="true">→</span>
              </button>
              <a
                className="hero-btn-secondary"
                href="#install"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(10, 16, 11, 0.85)',
                  color: '#FFFFFF',
                  border: '1px solid #2A3B2A',
                  padding: isMobile ? '12px 18px' : '14px 24px',
                  fontSize: isMobile ? 13 : 15,
                  fontWeight: 700,
                  borderRadius: 6,
                  textDecoration: 'none',
                }}
              >
                Download App
              </a>
            </m.div>

            {/* Live Scroll Telemetry Strip */}
            <div
              className="font-mono"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: isMobile ? 12 : 20,
                marginTop: isMobile ? 16 : 28,
                padding: isMobile ? '10px 12px' : '12px 16px',
                borderRadius: 8,
                background: 'rgba(10, 16, 11, 0.78)',
                border: '1px solid rgba(182, 255, 0, 0.2)',
                maxWidth: 460,
              }}
            >
              <div>
                <div style={{ fontSize: 10, color: '#9CA3AF', letterSpacing: '0.12em' }}>PACE</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>4:18 /KM</div>
              </div>
              <div style={{ width: 1, height: 24, background: '#1E2A1F' }} />
              <div>
                <div style={{ fontSize: 10, color: '#9CA3AF', letterSpacing: '0.12em' }}>CLAIMED</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#B6FF00' }}>+{hexesClaimed} HEXES</div>
              </div>
              <div style={{ width: 1, height: 24, background: '#1E2A1F' }} />
              <div style={{ flex: 1, minWidth: 120 }}>
                <div style={{ fontSize: 10, color: '#B6FF00', letterSpacing: '0.12em' }}>{phase.code}</div>
                <div style={{ fontSize: 11, color: '#9CA3AF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {phase.label}
                </div>
              </div>
            </div>

            {/* Accessible slots for release download tests and intersection observers */}
            <div className="sr-only">
              <div className="hero-download" ref={heroRef}><DownloadControl {...control} /></div>
              <div
                className={`hero-release${state.kind === 'loading' ? ' release-placeholder' : ''}`}
                aria-live="polite"
                aria-busy={state.kind === 'loading'}
              >
                {state.kind === 'release' && (
                  <>
                    <span className="version-chip">v{state.release.versionName} · Android · early build</span>
                    <time dateTime={state.release.publishedAt}>Released {releaseDate(state.release.publishedAt)}</time>
                  </>
                )}
                {state.kind === 'loading' && <p role="status">Checking for the latest version…</p>}
                {state.kind === 'empty' && <p role="status">The first version is coming soon.</p>}
                {state.kind === 'error' && <p role="alert">{releaseErrorMessage}</p>}
              </div>
              {device === 'desktop' && (
                <p
                  className="desktop-note"
                  data-ready={state.kind === 'release'}
                  aria-hidden={state.kind !== 'release'}
                >
                  Open this page on your Android phone to install.
                </p>
              )}
              <div className="hero-footnote font-mono"><span>ANDROID / EARLY ACCESS</span></div>
            </div>
          </div>

          {/* Scroll Guidance Bar at Bottom Right */}
          {!isMobile && (
            <div
              className="font-mono"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 34,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                pointerEvents: 'auto',
              }}
            >
              <span style={{ fontSize: 11, letterSpacing: '0.14em', color: '#9CA3AF' }}>
                SCROLL RUN SEQUENCE · {String(scrollPct).padStart(2, '0')}%
              </span>
              <a
                href="#how-it-works"
                aria-label="Scroll to how it works"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: '1px solid rgba(182, 255, 0, 0.4)',
                  color: '#B6FF00',
                  background: 'rgba(10, 16, 11, 0.8)',
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </a>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
