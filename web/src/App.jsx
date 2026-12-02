import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';
import Logo from './components/Logo.jsx';
import DownloadControl from './components/DownloadControl.jsx';
import HeroRunnerSection from './components/HeroRunnerSection.jsx';
import HowItWorks from './components/HowItWorks.jsx';
import InstallGuide from './components/InstallGuide.jsx';
import FAQ from './components/FAQ.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import useRelease from './hooks/useRelease.js';
import useDownloadVisibility, { getDevice } from './hooks/useDownloadVisibility.js';
import useScrolled from './hooks/useScrolled.js';
import useStickyPresence from './hooks/useStickyPresence.js';
import { loadMotion } from './hooks/usePresentationMotion.js';
import { useTheme } from './hooks/useTheme.js';
import { useAuth } from './hooks/useAuth.js';

const Dashboard = lazy(() => import('./components/Dashboard.jsx'));
const AuthPage = lazy(() => import('./components/AuthPage.jsx'));
const TerritoryExplodedShowcase = lazy(() => import('./components/TerritoryExplodedShowcase.jsx'));
const PlatformFeatures = lazy(() => import('./components/PlatformFeatures.jsx'));
const FinalCtaSection = lazy(() => import('./components/FinalCtaSection.jsx'));

function LandingPage({ theme, toggleTheme, onNavigate, isAuthenticated }) {
  const { state, retry } = useRelease();
  const [device] = useState(getDevice);
  const heroRef = useRef(null);
  const installRef = useRef(null);
  const showSticky = useDownloadVisibility(heroRef, installRef, device === 'android');
  const sticky = useStickyPresence(showSticky);
  const scrolled = useScrolled();
  const control = { state, retry, device };

  const openExperience = () => onNavigate(isAuthenticated ? 'dashboard' : 'register');
  const openLogin = () => onNavigate(isAuthenticated ? 'dashboard' : 'login');

  return (
    <div className={sticky.present ? 'landing-page has-sticky' : 'landing-page'}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar" data-scrolled={scrolled}>
        <nav className="container topbar-inner" aria-label="Main">
          <a className="brand-link" href="#top" aria-label="Territory Run home">
            <span className="brand-logo-mark" aria-hidden="true">
              <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
                <path
                  d="M4 22L12 4l6 10 6-10v18"
                  stroke="var(--accent-lime)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="brand-text-block">
              <span className="brand-title font-heading">RUN &amp; CONQUER</span>
              <span className="brand-tagline">RUN · CLAIM · DEFEND</span>
            </span>
          </a>
          <div className="topbar-links">
            <a href="#top" className="topbar-nav-link active">Home</a>
            <a href="#activities" className="topbar-nav-link" onClick={(e) => { e.preventDefault(); onNavigate('dashboard'); }}>Activities</a>
            <a href="#communities" className="topbar-nav-link" onClick={(e) => { e.preventDefault(); onNavigate('dashboard'); }}>Communities</a>
            <a href="#map" className="topbar-nav-link" onClick={(e) => { e.preventDefault(); onNavigate('dashboard'); }}>Map</a>
            <a href="#challenges" className="topbar-nav-link" onClick={(e) => { e.preventDefault(); onNavigate('dashboard'); }}>Challenges</a>
            <a href="#leaderboard" className="topbar-nav-link" onClick={(e) => { e.preventDefault(); onNavigate('dashboard'); }}>Leaderboard</a>
          </div>
          <div className="topbar-actions">
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
            <button type="button" className="btn-nav-login" onClick={openLogin}>Log In</button>
            <button type="button" className="btn-nav-get-started" onClick={openExperience}>Get Started →</button>
            <div className="sr-only"><DownloadControl {...control} compact /></div>
          </div>
        </nav>
      </header>

      <main id="main" tabIndex={-1}>
        {/* SECTION 01 — CINEMATIC 3D HERO */}
        <HeroRunnerSection
          theme={theme}
          control={control}
          state={state}
          device={device}
          heroRef={heroRef}
          onNavigate={onNavigate}
          isAuthenticated={isAuthenticated}
        />

        {/* SECTION 02 — HOW TERRITORY WORKS */}
        <HowItWorks />

        {/* SECTION 03 — 3D TERRITORY ENGINE */}
        <Suspense fallback={null}>
          <TerritoryExplodedShowcase onExplore={openExperience} />
        </Suspense>

        {/* SECTION 04 — PLATFORM FEATURES */}
        <Suspense fallback={null}>
          <PlatformFeatures onExplore={openExperience} />
        </Suspense>

        {/* SECTION 05 — ANDROID DOWNLOAD */}
        <InstallGuide control={control} sectionRef={installRef} />

        {/* SECTION 06 — FINAL CTA & FAQ */}
        <Suspense fallback={null}>
          <FinalCtaSection onStart={openExperience} />
        </Suspense>
        <FAQ />
      </main>

      <footer className="footer">
        <div className="container footer-grid">
          <a className="brand-link" href="#top" aria-label="Territory Run home"><Logo /></a>
          <p className="copyright font-mono">© 2026 Territory Run</p>
          <nav className="footer-links" aria-label="Footer">
            <DownloadControl {...control} text />
            <a href="#how-it-works">How it works</a>
            <a href="#install">Install</a>
            <a href="#faq">FAQ</a>
            <a href="#top">Back to top</a>
          </nav>
        </div>
      </footer>

      {sticky.present && (
        <aside
          className="mobile-download"
          data-visible={sticky.entered}
          aria-label="Android download"
          aria-hidden={!showSticky}
          inert={!showSticky}
        >
          <span>
            TERRITORY RUN
            <br />
            <small>{state.kind === 'release' ? `v${state.release.versionName} · Early build` : 'Android early build'}</small>
          </span>
          <DownloadControl {...control} compact />
        </aside>
      )}
    </div>
  );
}

function resolveHashRoute(hash) {
  if (hash === '#dashboard') return { view: 'dashboard' };
  if (hash === '#register') return { view: 'auth', mode: 'register' };
  if (hash === '#forgot' || hash === '#forgot-password') return { view: 'auth', mode: 'forgot' };
  if (hash.startsWith('#reset-password')) return { view: 'auth', mode: 'reset' };
  if (hash.startsWith('#verify-email')) return { view: 'auth', mode: 'verify' };
  if (hash === '#auth' || hash === '#login') return { view: 'auth', mode: 'login' };
  if (hash === '#home' || hash === '#top' || hash === '#install' || hash === '#how-it-works' || hash === '#faq' || hash === '') {
    return { view: 'landing' };
  }
  return null;
}

export default function App() {
  const auth = useAuth();
  const [view, setView] = useState(() => {
    if (typeof window === 'undefined') return 'landing';
    return resolveHashRoute(window.location.hash)?.view || 'landing';
  });
  const [authInitialMode, setAuthInitialMode] = useState(() => {
    if (typeof window === 'undefined') return 'login';
    return resolveHashRoute(window.location.hash)?.mode || 'login';
  });
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    const handleHash = () => {
      const next = resolveHashRoute(window.location.hash);
      if (!next) return;
      if (next.mode) setAuthInitialMode(next.mode);
      setView(next.view);
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const handleNavigate = (newView) => {
    if (newView === 'install') {
      setView('landing');
      window.location.hash = '#install';
      requestAnimationFrame(() => {
        document.getElementById('install')?.scrollIntoView({ behavior: 'smooth' });
      });
      return;
    }
    if (newView === 'register') {
      setAuthInitialMode('register');
      setView('auth');
      window.location.hash = '#register';
      return;
    }
    if (newView === 'login' || newView === 'auth') {
      setAuthInitialMode('login');
      setView('auth');
      window.location.hash = newView === 'login' ? '#login' : '#auth';
      return;
    }
    setView(newView);
    if (newView === 'dashboard') {
      window.location.hash = '#dashboard';
    } else {
      window.location.hash = '#top';
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotion} strict>
        {view === 'auth' ? (
          <Suspense fallback={<div className="dashboard-loading font-mono">Loading Authentication...</div>}>
            <AuthPage
              theme={theme}
              onToggleTheme={toggleTheme}
              onNavigateLanding={() => handleNavigate('landing')}
              onSuccess={() => handleNavigate('dashboard')}
              auth={auth}
              initialMode={authInitialMode}
            />
          </Suspense>
        ) : view === 'dashboard' ? (
          <Suspense fallback={<div className="dashboard-loading font-mono">Loading Tactical Dashboard...</div>}>
            <Dashboard
              theme={theme}
              onToggleTheme={toggleTheme}
              onNavigateLanding={() => handleNavigate('landing')}
              onNavigateInstall={() => handleNavigate('install')}
              onLogout={async () => {
                await auth.logout();
                handleNavigate('auth');
              }}
              user={auth.user}
              profile={auth.profile}
            />
          </Suspense>
        ) : (
          <LandingPage
            theme={theme}
            toggleTheme={toggleTheme}
            onNavigate={handleNavigate}
            isAuthenticated={auth.isAuthenticated}
          />
        )}
      </LazyMotion>
    </MotionConfig>
  );
}
