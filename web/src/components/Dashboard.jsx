import { useState, useEffect } from 'react';
import ThemeToggle from './ThemeToggle.jsx';
import DashboardMap from './DashboardMap.jsx';
import LocationSelectorModal from './LocationSelectorModal.jsx';
import LiveRunTracker from './LiveRunTracker.jsx';
import InteractiveMap from './InteractiveMap.jsx';
import useRelease, { apiOrigin } from '../hooks/useRelease.js';

export default function Dashboard({
  theme,
  onToggleTheme,
  onNavigateLanding,
  onLogout,
  user,
  profile,
}) {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [showApkModal, setShowApkModal] = useState(false);
  const [activeLeaderboardTab, setActiveLeaderboardTab] = useState('week');
  const { state: releaseState } = useRelease();
  const [completedRuns, setCompletedRuns] = useState([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('run_conquer_completed_runs') || '[]');
      setCompletedRuns(saved);
    } catch {
      // Ignore
    }
  }, [activeTab]);

  const currentUserName = user?.displayName || 'Prashant C.';
  const firstName = currentUserName.split(' ')[0] || currentUserName;
  const userInitials = currentUserName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'RC';
  const [currentLocation, setCurrentLocation] = useState(() => {
    try {
      const saved = localStorage.getItem('run_conquer_selected_location');
      if (saved) return JSON.parse(saved);
    } catch {
      // Ignore
    }
    return {
      city: 'Bengaluru',
      country: 'India',
      coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 8 },
      source: 'gps',
    };
  });

  const locationLabel = currentLocation?.city
    ? `${currentLocation.city}, ${currentLocation.country === 'India' ? 'IN' : currentLocation.country}`
    : (currentLocation?.coords ? `${currentLocation.coords.latitude.toFixed(2)}, ${currentLocation.coords.longitude.toFixed(2)}` : 'Bengaluru, IN');

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'home' },
    { id: 'run', label: 'Run & Track', icon: 'run' },
    { id: 'map', label: 'Map & Territories', icon: 'map' },
    { id: 'challenges', label: 'Challenges', icon: 'trophy' },
    { id: 'communities', label: 'Communities', icon: 'group' },
    { id: 'leaderboard', label: 'Leaderboard', icon: 'chart' },
    { id: 'history', label: 'Activity History', icon: 'clock' },
  ];

  const leaderboardUsers = [
    { rank: 1, name: 'Aarya S.', distance: '186.4 km', avatar: 'AS', isUser: false },
    { rank: 2, name: 'Rohan P.', distance: '172.1 km', avatar: 'RP', isUser: false },
    { rank: 3, name: currentUserName, distance: '124.8 km', avatar: userInitials, isUser: true },
    { rank: 4, name: 'Meera K.', distance: '118.3 km', avatar: 'MK', isUser: false },
    { rank: 5, name: 'Nishant V.', distance: '112.6 km', avatar: 'NV', isUser: false },
  ];

  const weeklyActivity = [
    { day: 'Mon', dist: 3.2, height: '35%' },
    { day: 'Tue', dist: 4.8, height: '52%' },
    { day: 'Wed', dist: 2.1, height: '24%' },
    { day: 'Thu', dist: 5.6, height: '62%' },
    { day: 'Fri', dist: 3.4, height: '38%' },
    { day: 'Sat', dist: 9.3, height: '100%', isPeak: true },
    { day: 'Sun', dist: 4.2, height: '48%' },
  ];

  return (
    <div className="dashboard-layout">
      {/* MOBILE BACKDROP OVERLAY */}
      {isMobileMenuOpen && (
        <div
          className="dashboard-backdrop"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* LEFT SIDEBAR */}
      <aside className={`dashboard-sidebar ${isMobileMenuOpen ? 'is-mobile-open' : ''}`}>
        <div className="dashboard-brand" onClick={onNavigateLanding} role="button" tabIndex={0}>
          <div className="brand-logo-mark">
            <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
              <path d="M4 22L12 4l6 10 6-10v18" stroke="var(--accent-lime)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-title font-heading">RUN & CONQUER</span>
            <span className="brand-tagline">RUN · CLAIM · DEFEND</span>
          </div>
        </div>

        <nav className="dashboard-nav" aria-label="Dashboard Sidebar">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dashboard-nav-item ${activeTab === item.id ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab(item.id);
                setIsMobileMenuOpen(false);
              }}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon === 'home' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <polyline points="9 22 9 12 15 12 15 22" />
                  </svg>
                )}
                {item.icon === 'run' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="5" r="2" />
                    <path d="M10 22v-6l-2-2 3-5 3 2 3-1" />
                    <path d="M7 11l3-1 2 3 4-2" />
                  </svg>
                )}
                {item.icon === 'map' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
                    <line x1="8" y1="2" x2="8" y2="18" />
                    <line x1="16" y1="6" x2="16" y2="22" />
                  </svg>
                )}
                {item.icon === 'trophy' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M6 9H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h3M18 9h3a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-3" />
                    <path d="M6 2h12v7a6 6 0 0 1-12 0V2zM12 15v5M8 20h8" />
                  </svg>
                )}
                {item.icon === 'group' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                )}
                {item.icon === 'chart' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="18" y1="20" x2="18" y2="10" />
                    <line x1="12" y1="20" x2="12" y2="4" />
                    <line x1="6" y1="20" x2="6" y2="14" />
                  </svg>
                )}
                {item.icon === 'clock' && (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                )}
              </span>
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
        </nav>

        {/* Large Naturally Integrated Athletic Runner */}
        <div className="sidebar-athlete-stage" aria-hidden="true">
          <div className="sidebar-athlete-glow" />
          <img
            src={theme === 'dark' ? '/assets/sidebar-runner-dark.png' : '/assets/sidebar-runner-light.png'}
            alt="Sprinter silhouette"
            className="sidebar-athlete-photo"
          />
        </div>

        {/* Sidebar Actions at the Very Bottom */}
        <div className="sidebar-footer-actions">
          <button
            type="button"
            className="sidebar-action-btn"
            onClick={() => {
              setActiveTab('settings');
              setIsMobileMenuOpen(false);
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span>Settings</span>
          </button>
          <button type="button" className="sidebar-action-btn text-destructive" onClick={onLogout || onNavigateLanding}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            <span>Log Out</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <div className="dashboard-main">
        {/* TOP BAR / WELCOME HEADER */}
        <header className="dashboard-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button
              type="button"
              className="dashboard-hamburger-btn"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Toggle navigation drawer"
              aria-expanded={isMobileMenuOpen}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                {isMobileMenuOpen ? (
                  <path d="M18 6L6 18M6 6l12 12" />
                ) : (
                  <path d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
            <div className="dashboard-welcome">
              <h1 className="welcome-title font-heading">Welcome back, {firstName} 👋</h1>
              <p className="welcome-subtitle">Continue your conquest. New territory awaits.</p>
            </div>
          </div>

          <div className="dashboard-top-actions">
            {/* DOWNLOAD ANDROID APP BUTTON */}
            {releaseState?.kind === 'release' ? (
              <a
                href={`${apiOrigin}${releaseState.release.apkUrl}`}
                className="dashboard-apk-btn"
                download
                aria-label="Download Android App"
                title={`Download Android APK v${releaseState.release.versionName}`}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                  <path d="M12 2a1 1 0 0 1 1 1v10.59l3.3-3.3a1 1 0 0 1 1.4 1.42l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.42L11 13.59V3a1 1 0 0 1 1-1zm-7 16a1 1 0 0 1 1 1v1h12v-1a1 1 0 1 1 2 0v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z" />
                </svg>
                <span>DOWNLOAD APK</span>
              </a>
            ) : (
              <button
                type="button"
                className="dashboard-apk-btn"
                onClick={() => setShowApkModal(true)}
                aria-label="Download Android App"
                title="Download Android APK"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                  <path d="M12 2a1 1 0 0 1 1 1v10.59l3.3-3.3a1 1 0 0 1 1.4 1.42l-5 5a1 1 0 0 1-1.4 0l-5-5a1 1 0 1 1 1.4-1.42L11 13.59V3a1 1 0 0 1 1-1zm-7 16a1 1 0 0 1 1 1v1h12v-1a1 1 0 1 1 2 0v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z" />
                </svg>
                <span>DOWNLOAD APK</span>
              </button>
            )}

            <div className="dashboard-search-wrap">
              <svg className="search-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                placeholder="Search runners, communities, challenges..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="dashboard-search-input"
              />
              <kbd className="search-kbd">Ctrl K</kbd>
            </div>

            <button
              type="button"
              className="dashboard-location-pill-btn"
              onClick={() => setIsLocationModalOpen(true)}
              title="Click to detect or change operational sector"
              aria-label={`Operational sector: ${locationLabel}`}
            >
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
              </svg>
              <span>{locationLabel}</span>
            </button>

            <ThemeToggle theme={theme} onToggle={onToggleTheme} />

            <button type="button" className="dashboard-icon-btn" aria-label="Notifications">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              <span className="notification-dot" />
            </button>

            <div className="user-profile-badge" title={currentUserName}>
              {profile?.avatarUrl ? (
                <img
                  src={profile.avatarUrl}
                  alt={currentUserName}
                  className="user-avatar-img"
                />
              ) : (
                <div
                  className="user-avatar-initials-badge"
                  style={{
                    backgroundColor: profile?.avatarColor || 'var(--accent-lime-bg)',
                    color: profile?.avatarColor ? '#ffffff' : 'var(--accent-lime)',
                  }}
                  aria-label={currentUserName}
                >
                  {userInitials}
                </div>
              )}
            </div>
          </div>
        </header>

        {activeTab === 'run' ? (
          <LiveRunTracker theme={theme} onNavigateMap={() => setActiveTab('map')} />
        ) : activeTab === 'dashboard' ? (
          <>
            {/* 5 TOP METRIC CARDS */}
        <div className="dashboard-stats-grid">
          <div className="stat-card">
            <div className="stat-icon-wrap lime">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="5" r="2" />
                <path d="M10 22v-6l-2-2 3-5 3 2 3-1" />
                <path d="M7 11l3-1 2 3 4-2" />
              </svg>
            </div>
            <div className="stat-content">
              <div className="stat-value font-heading">124.8 km</div>
              <div className="stat-label">Total Distance</div>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrap lime">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
              </svg>
            </div>
            <div className="stat-content">
              <div className="stat-value font-heading">36</div>
              <div className="stat-label">Total Runs</div>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrap lime">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
            </div>
            <div className="stat-content">
              <div className="stat-value font-heading">268</div>
              <div className="stat-label">Territories Owned</div>
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-icon-wrap lime">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M6 9H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h3M18 9h3a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2h-3" />
                <path d="M6 2h12v7a6 6 0 0 1-12 0V2zM12 15v5M8 20h8" />
              </svg>
            </div>
            <div className="stat-content">
              <div className="stat-value font-heading">#3</div>
              <div className="stat-label">Global Rank</div>
            </div>
          </div>

          <div className="stat-card xp-level-card">
            <div className="stat-icon-wrap crown-wrap">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm14 3c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1v-1h14v1z" />
              </svg>
            </div>
            <div className="stat-content full-width">
              <div className="xp-top-row">
                <span className="xp-level-title font-heading">Level 12</span>
                <span className="xp-ratio font-mono">5,420 / 7,000 XP</span>
                <span className="xp-arrow">→</span>
              </div>
              <div className="xp-sub">Territory Runner</div>
              <div className="xp-progress-track">
                <div className="xp-progress-bar" style={{ width: '77.4%' }} />
              </div>
            </div>
          </div>
        </div>

        {/* MIDDLE SECTION: TERRITORY MAP + RIGHT SIDEBAR CARDS */}
        <div className="dashboard-middle-grid">
          {/* Main Map */}
          <div className="middle-map-column">
            <DashboardMap
              theme={theme}
              locationLabel={locationLabel}
              onOpenLocationSelector={() => setIsLocationModalOpen(true)}
            />
          </div>

          {/* Right Column Stack */}
          <div className="middle-right-column">
            {/* Active Challenge Card */}
            <div className="challenge-card">
              <div className="challenge-card-header">
                <span className="challenge-tag font-mono">⚡ Active Challenge</span>
              </div>
              <div className="challenge-body">
                <div className="challenge-title-row">
                  <span className="challenge-title font-heading">Conquer 25 Hexes</span>
                  <span className="challenge-progress-count font-mono">14 / 25</span>
                </div>
                <div className="challenge-progress-track">
                  <div className="challenge-progress-bar" style={{ width: '56%' }} />
                </div>
                <div className="challenge-footer">
                  <span className="challenge-deadline">
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    3 days left
                  </span>
                  <span className="challenge-arrow">→</span>
                </div>
              </div>
            </div>

            {/* Recent Activity Card */}
            <div className="recent-activity-card">
              <div className="recent-activity-header">
                <span className="recent-title font-heading">🏃 Recent Activity</span>
              </div>
              <div className="recent-activity-list">
                <div className="activity-item">
                  <div className="activity-sparkline">
                    <svg viewBox="0 0 40 20" width="40" height="20" fill="none" stroke="var(--accent-lime)" strokeWidth="2">
                      <path d="M0 15 Q10 5 20 12 T40 4" />
                    </svg>
                  </div>
                  <div className="activity-details">
                    <div className="activity-name font-heading">Evening Run</div>
                    <div className="activity-stats font-mono">5.42 km · 4:18 /km</div>
                  </div>
                  <div className="activity-time">2h ago</div>
                </div>

                <div className="activity-item">
                  <div className="activity-sparkline">
                    <svg viewBox="0 0 40 20" width="40" height="20" fill="none" stroke="var(--accent-lime)" strokeWidth="2">
                      <path d="M0 12 Q10 18 20 8 T40 10" />
                    </svg>
                  </div>
                  <div className="activity-details">
                    <div className="activity-name font-heading">Campus Loop</div>
                    <div className="activity-stats font-mono">3.10 km · 4:21 /km</div>
                  </div>
                  <div className="activity-time">Yesterday</div>
                </div>

                <div className="activity-item">
                  <div className="activity-sparkline">
                    <svg viewBox="0 0 40 20" width="40" height="20" fill="none" stroke="var(--accent-lime)" strokeWidth="2">
                      <path d="M0 8 Q10 4 20 14 T40 6" />
                    </svg>
                  </div>
                  <div className="activity-details">
                    <div className="activity-name font-heading">Territory Defense</div>
                    <div className="activity-stats font-mono">6.27 km · Strengthened</div>
                  </div>
                  <div className="activity-time">2 days ago</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM ROW: 4 CARDS */}
        <div className="dashboard-bottom-grid">
          {/* Leaderboard Card */}
          <div className="bottom-card leaderboard-card">
            <div className="bottom-card-header">
              <span className="bottom-card-title font-heading">Leaderboard <small>(This Week)</small></span>
              <a href="#leaderboard" className="card-link font-mono">View All →</a>
            </div>
            <div className="leaderboard-list">
              {leaderboardUsers.map((u) => (
                <div key={u.rank} className={`leaderboard-row ${u.isUser ? 'is-current-user' : ''}`}>
                  <span className={`rank-badge rank-${u.rank}`}>{u.rank}</span>
                  <div className="user-cell">
                    <span className="user-avatar-tiny">{u.avatar}</span>
                    <span className="user-name">{u.name}</span>
                  </div>
                  <span className="user-distance font-mono">{u.distance}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Your Activity Chart Card */}
          <div className="bottom-card activity-chart-card">
            <div className="bottom-card-header">
              <span className="bottom-card-title font-heading">Your Activity <small>(This Week)</small></span>
            </div>
            <div className="activity-stats-summary">
              <span className="activity-total font-heading">28.4 km</span>
              <span className="activity-trend-badge font-mono">↑ +12%</span>
            </div>
            <div className="weekly-bar-chart">
              {weeklyActivity.map((w) => (
                <div key={w.day} className="chart-bar-col">
                  <div className="chart-bar-track">
                    <div
                      className={`chart-bar-fill ${w.isPeak ? 'is-peak' : ''}`}
                      style={{ height: w.height }}
                      title={`${w.day}: ${w.dist} km`}
                    />
                  </div>
                  <span className="chart-bar-label font-mono">{w.day}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Your Communities Card */}
          <div className="bottom-card communities-card">
            <div className="bottom-card-header">
              <span className="bottom-card-title font-heading">Your Communities</span>
              <a href="#communities" className="card-link font-mono">View All →</a>
            </div>
            <div className="communities-list">
              <div className="community-item">
                <div className="community-icon-badge gold">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <polygon points="12 8 10 13 14 13 12 18" fill="currentColor" />
                  </svg>
                </div>
                <div className="community-info">
                  <div className="community-name font-heading">Vajra Clan</div>
                  <div className="community-members">142 Members</div>
                </div>
                <span className="community-arrow">→</span>
              </div>

              <div className="community-item">
                <div className="community-icon-badge green">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <div className="community-info">
                  <div className="community-name font-heading">College Runners</div>
                  <div className="community-members">328 Members</div>
                </div>
                <span className="community-arrow">→</span>
              </div>
            </div>
          </div>

          {/* Achievements Card */}
          <div className="bottom-card achievements-card">
            <div className="bottom-card-header">
              <span className="bottom-card-title font-heading">Achievements</span>
              <a href="#achievements" className="card-link font-mono">View All →</a>
            </div>
            <div className="achievements-badges-row">
              <div className="achievement-badge-pod">
                <div className="achievement-hex-badge">
                  <svg viewBox="0 0 40 46" width="36" height="42" fill="none" stroke="var(--accent-lime)" strokeWidth="1.5">
                    <polygon points="20 1 38 11.5 38 34.5 20 45 2 34.5 2 11.5 20 1" />
                    <circle cx="20" cy="17" r="3" fill="var(--accent-lime)" />
                    <path d="M16 28v-5l2-2 4 1 2-2" stroke="var(--accent-lime)" strokeWidth="1.5" />
                  </svg>
                </div>
                <span className="achievement-label font-mono">10 Runs</span>
              </div>

              <div className="achievement-badge-pod">
                <div className="achievement-hex-badge">
                  <svg viewBox="0 0 40 46" width="36" height="42" fill="none" stroke="var(--accent-lime)" strokeWidth="1.5">
                    <polygon points="20 1 38 11.5 38 34.5 20 45 2 34.5 2 11.5 20 1" />
                    <polygon points="12 30 20 16 28 30" fill="none" stroke="var(--accent-lime)" strokeWidth="1.5" />
                  </svg>
                </div>
                <span className="achievement-label font-mono">50 km</span>
              </div>

              <div className="achievement-badge-pod">
                <div className="achievement-hex-badge">
                  <svg viewBox="0 0 40 46" width="36" height="42" fill="none" stroke="var(--accent-lime)" strokeWidth="1.5">
                    <polygon points="20 1 38 11.5 38 34.5 20 45 2 34.5 2 11.5 20 1" />
                    <path d="M14 28V15s2-1 6 1 6-1 6-1v8s-2 1-6-1-6 1-6 1" stroke="var(--accent-lime)" strokeWidth="1.5" />
                  </svg>
                </div>
                <span className="achievement-label font-mono">First Claim</span>
              </div>

              <div className="achievement-badge-pod">
                <div className="achievement-hex-badge">
                  <svg viewBox="0 0 40 46" width="36" height="42" fill="none" stroke="var(--accent-lime)" strokeWidth="1.5">
                    <polygon points="20 1 38 11.5 38 34.5 20 45 2 34.5 2 11.5 20 1" />
                    <path d="M14 16h12v7a6 6 0 0 1-12 0v-7z" stroke="var(--accent-lime)" strokeWidth="1.5" />
                  </svg>
                </div>
                <span className="achievement-label font-mono">Defender</span>
              </div>
            </div>
          </div>
        </div>
          </>
        ) : activeTab === 'map' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>TACTICAL SECTOR MAP & HEXAGONAL TERRITORIES</h2>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Resolution-11 Cells (50m radius). Claim by GPS traversal, defend against rivals.</p>
              </div>
              <button
                type="button"
                className="dashboard-location-pill-btn"
                onClick={() => setIsLocationModalOpen(true)}
              >
                <span>Sector: {locationLabel}</span>
              </button>
            </div>

            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', overflow: 'hidden', padding: '16px' }}>
              <InteractiveMap
                latitude={currentLocation?.coords?.latitude ?? 12.9716}
                longitude={currentLocation?.coords?.longitude ?? 77.5946}
                accuracy={currentLocation?.coords?.accuracy ?? 8}
                zoom={15}
                height="460px"
                theme={theme}
                markerLabel={`Sector Center: ${locationLabel}`}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>TERRITORIES CONTESTED</div>
                <div className="font-heading" style={{ fontSize: '24px', color: 'var(--accent-contested, #f59e0b)', marginTop: '4px' }}>48 Hexes</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Active skirmishes in your sector</div>
              </div>
              <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>CONTROLLED BY YOU</div>
                <div className="font-heading" style={{ fontSize: '24px', color: 'var(--accent-lime)', marginTop: '4px' }}>268 Hexes</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>64.2% Regional dominance</div>
              </div>
              <div style={{ background: 'var(--bg-card)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>COOLDOWN ACTIVE</div>
                <div className="font-heading" style={{ fontSize: '24px', color: 'var(--text-primary)', marginTop: '4px' }}>12 Hexes</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Protected from rival claims</div>
              </div>
            </div>
          </div>
        ) : activeTab === 'challenges' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="tab-view-header">
              <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>TACTICAL CONQUEST CHALLENGES</h2>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Complete athletic missions to earn territorial XP, clan glory, and tactical medals.</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
              <div className="challenge-card" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="font-mono" style={{ fontSize: '11px', color: 'var(--accent-lime)', fontWeight: 800 }}>⚡ ACTIVE EXPEDITION</span>
                  <span className="font-mono" style={{ fontSize: '11px', color: '#f59e0b' }}>3 days left</span>
                </div>
                <h3 className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)', margin: '10px 0 4px' }}>Conquer 25 Hexes</h3>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Traverse 25 unclaimed or rival resolution-11 cells in your home sector.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '14px 0 6px', fontWeight: 700 }}>
                  <span>Progress</span>
                  <span className="font-mono" style={{ color: 'var(--accent-lime)' }}>14 / 25 Hexes</span>
                </div>
                <div className="challenge-progress-track"><div className="challenge-progress-bar" style={{ width: '56%' }} /></div>
                <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
                  <span>Reward: +500 XP · Silver Crest</span>
                  <span style={{ color: 'var(--accent-lime)', fontWeight: 700 }}>In Progress</span>
                </div>
              </div>

              <div className="challenge-card" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="font-mono" style={{ fontSize: '11px', color: 'var(--accent-lime)', fontWeight: 800 }}>⚡ WEEKEND BLITZ</span>
                  <span className="font-mono" style={{ fontSize: '11px', color: '#f59e0b' }}>2 days left</span>
                </div>
                <h3 className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)', margin: '10px 0 4px' }}>Weekend 10K Surge</h3>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Accumulate 10 kilometres of verified GPS runs across Saturday and Sunday.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '14px 0 6px', fontWeight: 700 }}>
                  <span>Progress</span>
                  <span className="font-mono" style={{ color: 'var(--accent-lime)' }}>6.4 / 10.0 km</span>
                </div>
                <div className="challenge-progress-track"><div className="challenge-progress-bar" style={{ width: '64%' }} /></div>
                <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
                  <span>Reward: +800 XP · Stamina Badge</span>
                  <span style={{ color: 'var(--accent-lime)', fontWeight: 700 }}>In Progress</span>
                </div>
              </div>

              <div className="challenge-card" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="font-mono" style={{ fontSize: '11px', color: 'var(--accent-lime)', fontWeight: 800 }}>⚡ SPEED RECON</span>
                  <span className="font-mono" style={{ fontSize: '11px', color: 'var(--accent-lime)' }}>COMPLETED ✓</span>
                </div>
                <h3 className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)', margin: '10px 0 4px' }}>Sub-4:30 Lightning Pace</h3>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>Sustain a 4:30 min/km pace or faster for at least 3 continuous kilometres.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', margin: '14px 0 6px', fontWeight: 700 }}>
                  <span>Status</span>
                  <span className="font-mono" style={{ color: 'var(--accent-lime)' }}>3.0 / 3.0 km</span>
                </div>
                <div className="challenge-progress-track"><div className="challenge-progress-bar" style={{ width: '100%' }} /></div>
                <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', color: 'var(--text-muted)' }}>
                  <span>Reward: +400 XP · Velocity Star</span>
                  <span style={{ color: 'var(--accent-lime)', fontWeight: 800 }}>CLAIMED</span>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'communities' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="tab-view-header">
              <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>RUNNING COMMUNITIES & CLANS</h2>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Join territory alliances, compete in clan leagues, and defend collective hexes.</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '14px' }}>
              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                  <div className="community-icon-badge gold"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polygon points="12 8 10 13 14 13 12 18" fill="currentColor"/></svg></div>
                  <div>
                    <h3 className="font-heading" style={{ margin: 0, fontSize: '18px', color: 'var(--text-primary)' }}>Vajra Clan</h3>
                    <span style={{ fontSize: '11px', color: 'var(--accent-lime)', fontWeight: 700 }}>● YOUR PRIMARY CLAN</span>
                  </div>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Elite tactical division defending central urban and college corridors.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', margin: '12px 0', fontSize: '12px' }}>
                  <span><strong>142</strong> Members</span>
                  <span><strong>412</strong> Hexes</span>
                  <span>Rank <strong>#1</strong></span>
                </div>
                <button type="button" className="dashboard-apk-btn" style={{ width: '100%', justifyContent: 'center' }}>CLAN HQ / CHAT →</button>
              </div>

              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                  <div className="community-icon-badge green"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg></div>
                  <div>
                    <h3 className="font-heading" style={{ margin: 0, fontSize: '18px', color: 'var(--text-primary)' }}>College Runners</h3>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Campus Athletic Alliance</span>
                  </div>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>University runners claiming campus perimeters and dormitory tracks.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', margin: '12px 0', fontSize: '12px' }}>
                  <span><strong>328</strong> Members</span>
                  <span><strong>290</strong> Hexes</span>
                  <span>Rank <strong>#2</strong></span>
                </div>
                <button type="button" className="btn-auth-back" style={{ width: '100%' }}>JOIN CLAN</button>
              </div>

              <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
                  <div className="community-icon-badge green"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg></div>
                  <div>
                    <h3 className="font-heading" style={{ margin: 0, fontSize: '18px', color: 'var(--text-primary)' }}>Bangalore Striders</h3>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Tech Corridor Division</span>
                  </div>
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Long-distance weekend marathoners conquering arterial boulevards.</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)', margin: '12px 0', fontSize: '12px' }}>
                  <span><strong>210</strong> Members</span>
                  <span><strong>184</strong> Hexes</span>
                  <span>Rank <strong>#3</strong></span>
                </div>
                <button type="button" className="btn-auth-back" style={{ width: '100%' }}>JOIN CLAN</button>
              </div>
            </div>
          </div>
        ) : activeTab === 'leaderboard' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="tab-view-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>SECTOR & GLOBAL LEADERBOARDS</h2>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Rankings derived at query time from validated GPS distance and cooldown-active hexes.</p>
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                {['week', 'season', 'alltime'].map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    className={`loc-tab-btn ${activeLeaderboardTab === filter ? 'is-active' : ''}`}
                    onClick={() => setActiveLeaderboardTab(filter)}
                  >
                    {filter === 'week' ? 'THIS WEEK' : filter === 'season' ? 'SEASON 1' : 'ALL TIME'}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', overflow: 'hidden' }}>
              <div className="leaderboard-list" style={{ padding: '8px' }}>
                {leaderboardUsers.map((u) => (
                  <div key={u.rank} className={`leaderboard-row ${u.isUser ? 'is-current-user' : ''}`} style={{ padding: '14px 16px' }}>
                    <span className={`rank-badge rank-${u.rank}`}>{u.rank}</span>
                    <div className="user-cell">
                      <span className="user-avatar-tiny">{u.avatar}</span>
                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                        <span className="user-name" style={{ fontSize: '14px', fontWeight: 800 }}>{u.name} {u.isUser && '(You)'}</span>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Vajra Clan · 52 Hexes</span>
                      </div>
                    </div>
                    <span className="user-distance font-mono" style={{ fontSize: '15px' }}>{u.distance}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : activeTab === 'history' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div className="tab-view-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>ACTIVITY HISTORY & RUN LOGS</h2>
                <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Verified GPS sessions saved permanently to your PostgreSQL database.</p>
              </div>
              <button
                type="button"
                className="btn-run-action start"
                style={{ padding: '8px 16px', fontSize: '13px' }}
                onClick={() => setActiveTab('run')}
              >
                + RECORD NEW RUN
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {completedRuns.length > 0 ? (
                completedRuns.map((r, i) => (
                  <div
                    key={r.id || i}
                    style={{
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-card)',
                      borderRadius: '10px',
                      padding: '16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '8px', background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        🏃
                      </div>
                      <div>
                        <div className="font-heading" style={{ fontSize: '16px', color: 'var(--text-primary)' }}>
                          GPS Conquest Run #{completedRuns.length - i}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {new Date(r.startedAt).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DISTANCE</div>
                        <div className="font-heading" style={{ fontSize: '18px', color: 'var(--accent-lime)' }}>
                          {(r.distanceM / 1000).toFixed(2)} km
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DURATION</div>
                        <div className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)' }}>
                          {Math.floor(r.durationS / 60)}:{String(r.durationS % 60).padStart(2, '0')}
                        </div>
                      </div>
                      <span className="gps-pill locked font-mono">✓ VERIFIED GPS</span>
                    </div>
                  </div>
                ))
              ) : (
                <>
                  <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '8px', background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🏃</div>
                      <div>
                        <div className="font-heading" style={{ fontSize: '16px', color: 'var(--text-primary)' }}>Evening Run</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Yesterday · 6:30 PM</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
                      <div><div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DISTANCE</div><div className="font-heading" style={{ fontSize: '18px', color: 'var(--accent-lime)' }}>5.42 km</div></div>
                      <div><div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DURATION</div><div className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)' }}>23:18</div></div>
                      <span className="gps-pill locked font-mono">✓ VERIFIED GPS</span>
                    </div>
                  </div>

                  <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '10px', padding: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{ width: '42px', height: '42px', borderRadius: '8px', background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>🏃</div>
                      <div>
                        <div className="font-heading" style={{ fontSize: '16px', color: 'var(--text-primary)' }}>Campus Loop</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>2 days ago · 7:15 AM</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '20px', alignItems: 'center' }}>
                      <div><div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DISTANCE</div><div className="font-heading" style={{ fontSize: '18px', color: 'var(--accent-lime)' }}>3.10 km</div></div>
                      <div><div style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 800 }}>DURATION</div><div className="font-heading" style={{ fontSize: '18px', color: 'var(--text-primary)' }}>13:28</div></div>
                      <span className="gps-pill locked font-mono">✓ VERIFIED GPS</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : activeTab === 'settings' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '640px' }}>
            <div className="tab-view-header">
              <h2 className="font-heading" style={{ fontSize: '20px', margin: 0, color: 'var(--text-primary)' }}>RUNNER SETTINGS & CONTROLS</h2>
              <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '2px 0 0' }}>Account preferences, GPS tracking calibration, and security settings.</p>
            </div>

            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 className="font-heading" style={{ fontSize: '16px', color: 'var(--text-primary)', margin: 0 }}>Authenticated Profile</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
                <div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>FULL NAME</div><div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{currentUserName}</div></div>
                <div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>AUTHENTICATED GMAIL</div><div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{user?.email || 'saubhagyasharma7407@gmail.com'}</div></div>
                <div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>PHONE NUMBER</div><div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{user?.phone || '7894561230'}</div></div>
                <div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>OPERATIONAL SECTOR</div><div style={{ fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>{locationLabel}</div></div>
              </div>
            </div>

            <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-card)', borderRadius: '12px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 className="font-heading" style={{ fontSize: '16px', color: 'var(--text-primary)', margin: 0 }}>App & Hardware Settings</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div><div style={{ fontWeight: 700, fontSize: '13px' }}>Theme Appearance</div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Toggle between Tactical Warfare and Clean Athletic themes</div></div>
                <ThemeToggle theme={theme} onToggle={onToggleTheme} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                <div><div style={{ fontWeight: 700, fontSize: '13px' }}>GPS Precision Threshold</div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Strict fitness-grade gating (error radius ≤ 35 m)</div></div>
                <span className="gps-pill locked font-mono">STRICT (35m)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                <div><div style={{ fontWeight: 700, fontSize: '13px' }}>Distance Units</div><div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Metric (Kilometres, min/km)</div></div>
                <span className="font-mono" style={{ fontWeight: 700, color: 'var(--accent-lime)' }}>METRIC (KM)</span>
              </div>
            </div>

            <button
              type="button"
              className="btn-auth-back text-destructive"
              style={{ borderColor: 'rgba(239, 68, 68, 0.4)', color: '#ef4444', padding: '12px', fontWeight: 800 }}
              onClick={onLogout || onNavigateLanding}
            >
              SIGN OUT OF SESSION
            </button>
          </div>
        ) : null}
      </div>

      {/* APK Information Modal */}
      {showApkModal && (
        <div className="location-modal-overlay" role="dialog" aria-modal="true" aria-label="Android App Information">
          <div className="location-modal-card" style={{ maxWidth: '540px' }}>
            <div className="location-modal-header">
              <div className="loc-header-title-wrap">
                <span style={{ fontSize: '20px' }}>📱</span>
                <h2>ANDROID APPLICATION PACKAGE (APK)</h2>
              </div>
              <button
                type="button"
                className="loc-close-btn"
                onClick={() => setShowApkModal(false)}
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div style={{ background: 'var(--bg-card)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-card)', fontSize: '13px', lineHeight: 1.5 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', marginBottom: '12px' }}>
                <div><span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>APPLICATION ID</span><div className="font-mono" style={{ fontWeight: 700 }}>com.territoryrunning.app</div></div>
                <div><span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>VERSION</span><div className="font-mono" style={{ fontWeight: 700 }}>0.1.0 (debug)</div></div>
                <div><span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>PERMISSIONS</span><div style={{ fontWeight: 700, color: 'var(--accent-lime)', fontSize: '11px' }}>FINE & COARSE GPS, INTERNET</div></div>
                <div><span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>TARGET PLATFORM</span><div style={{ fontWeight: 700, fontSize: '11px' }}>Android 14+ (SDK 36)</div></div>
              </div>

              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                To compile and register the official Android APK for real devices:
              </div>
              <pre className="font-mono" style={{ background: 'var(--bg-secondary)', padding: '10px', borderRadius: '6px', fontSize: '11px', overflowX: 'auto', marginTop: '6px' }}>
                cd mobile &amp;&amp; npm run apk:debug
              </pre>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                Output path: <code>mobile/android/app/build/outputs/apk/debug/app-debug.apk</code>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn-loc-confirm"
                onClick={() => setShowApkModal(false)}
              >
                GOT IT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Location Selection & GPS Modal */}
      <LocationSelectorModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        currentLocation={currentLocation}
        onLocationConfirmed={(newLoc) => setCurrentLocation(newLoc)}
        theme={theme}
      />

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Bottom Navigation">
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'dashboard' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          </svg>
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'run' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('run')}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="5" r="2" />
            <path d="M10 22v-6l-2-2 3-5 3 2 3-1" />
          </svg>
          <span>Run</span>
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'map' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('map')}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" />
          </svg>
          <span>Map</span>
        </button>
        <button
          type="button"
          className={`mobile-bottom-nav-item ${activeTab === 'history' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <span>History</span>
        </button>
        <button
          type="button"
          className="mobile-bottom-nav-item"
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label="Open menu drawer"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}
