import { useState, useEffect, useCallback } from 'react';
import ThemeToggle from './ThemeToggle.jsx';
import DashboardMap from './DashboardMap.jsx';
import LocationSelectorModal from './LocationSelectorModal.jsx';
import AccountSecurityPanel from './AccountSecurityPanel.jsx';
import AppUnlockGate from './AppUnlockGate.jsx';
import {
  LiveChallengesPanel,
  LiveCommunitiesPanel,
  LiveLeaderboardPanel,
  LiveHistoryPanel,
} from './AppUnlockedPanels.jsx';
import useRelease, { apiOrigin } from '../hooks/useRelease.js';
import { getSession } from '../services/sessionStore.js';
import {
  checkAndroidAppActivation,
  fetchDashboardLiveBundle,
  fetchLeaderboardBoard,
  createRunnerTeam,
  joinTeamByCode,
  leaveRunnerTeam,
  joinChallengeById,
  leaveChallengeById,
} from '../services/dashboardService.js';

export default function Dashboard({
  theme,
  onToggleTheme,
  onNavigateLanding,
  onNavigateInstall,
  onLogout,
  user,
  profile,
}) {
  const { state: releaseState } = useRelease();
  const isAuthenticatedMode = Boolean(user?.id) || Boolean(getSession());
  const [activeTab, setActiveTab] = useState('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);

  // Android App Activation & live synced state (authenticated users unlock app-linked tabs once logged in on Android)
  const [appActivation, setAppActivation] = useState(() => ({
    checked: !isAuthenticatedMode,
    activated: !isAuthenticatedMode,
    checking: isAuthenticatedMode,
    message: '',
    latestAndroidDevice: null,
  }));
  const [liveBundle, setLiveBundle] = useState(null);
  const [lbFilter, setLbFilter] = useState({ metric: 'hexes', scope: 'global' });
  const [communityBusy, setCommunityBusy] = useState(false);
  const [communityError, setCommunityError] = useState('');
  const [challengeBusyId, setChallengeBusyId] = useState('');

  const loadLiveBundle = useCallback(async () => {
    try {
      const data = await fetchDashboardLiveBundle();
      setLiveBundle(data);
    } catch {
      // Keep UI resilient if individual dashboard endpoints are unavailable
    }
  }, []);

  const verifyAppActivation = useCallback(async (manual = false) => {
    if (!isAuthenticatedMode) return;
    setAppActivation((prev) => ({
      ...prev,
      checking: true,
      message: manual ? 'Checking your account sessions for Android app login...' : prev.message,
    }));
    try {
      const status = await checkAndroidAppActivation();
      setAppActivation({
        checked: true,
        activated: status.activated,
        checking: false,
        latestAndroidDevice: status.latestAndroidDevice,
        message: status.activated
          ? manual
            ? `Unlocked! Verified ${status.latestAndroidDevice || 'Android app activity'} on your account.`
            : ''
          : manual
            ? 'No Android app login found yet. Sign into the APK on your phone, then click Verify App Login.'
            : '',
      });
      if (status.activated) {
        await loadLiveBundle();
      }
    } catch {
      setAppActivation((prev) => ({
        ...prev,
        checked: true,
        checking: false,
        message: manual ? 'Could not verify app session right now. Please try again.' : '',
      }));
    }
  }, [isAuthenticatedMode, loadLiveBundle]);

  useEffect(() => {
    if (!isAuthenticatedMode) return;
    verifyAppActivation(false);
  }, [isAuthenticatedMode, verifyAppActivation]);

  const handleLeaderboardFilter = async ({ metric, scope }) => {
    setLbFilter({ metric, scope });
    try {
      const board = await fetchLeaderboardBoard({ metric, period: 'all', scope, limit: 20 });
      setLiveBundle((prev) => ({ ...(prev || {}), leaderboard: board }));
    } catch {
      // Keep current board on transient error
    }
  };

  const handleLiveCreateTeam = async ({ name }) => {
    setCommunityBusy(true);
    setCommunityError('');
    try {
      const res = await createRunnerTeam({ name });
      setLiveBundle((prev) => ({ ...(prev || {}), team: res.team }));
      await loadLiveBundle();
    } catch (err) {
      setCommunityError(err?.message || 'Could not create team.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleLiveJoinTeam = async (code) => {
    setCommunityBusy(true);
    setCommunityError('');
    try {
      const res = await joinTeamByCode(code);
      setLiveBundle((prev) => ({ ...(prev || {}), team: res.team }));
      await loadLiveBundle();
    } catch (err) {
      setCommunityError(err?.message || 'Could not join team with that code.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleLiveLeaveTeam = async () => {
    setCommunityBusy(true);
    setCommunityError('');
    try {
      await leaveRunnerTeam();
      setLiveBundle((prev) => ({ ...(prev || {}), team: null }));
      await loadLiveBundle();
    } catch (err) {
      setCommunityError(err?.message || 'Could not leave team.');
    } finally {
      setCommunityBusy(false);
    }
  };

  const handleLiveJoinChallenge = async (id) => {
    setChallengeBusyId(id);
    try {
      const res = await joinChallengeById(id);
      setLiveBundle((prev) => ({
        ...(prev || {}),
        challenges: (prev?.challenges || []).map((c) => (c.id === id ? res.challenge : c)),
      }));
    } finally {
      setChallengeBusyId('');
    }
  };

  const handleLiveLeaveChallenge = async (id) => {
    setChallengeBusyId(id);
    try {
      const res = await leaveChallengeById(id);
      setLiveBundle((prev) => ({
        ...(prev || {}),
        challenges: (prev?.challenges || []).map((c) => (c.id === id ? res.challenge : c)),
      }));
    } finally {
      setChallengeBusyId('');
    }
  };

  // Tactical sub-view states
  const [mapFilter, setMapFilter] = useState('all');
  const [challengeFilter, setChallengeFilter] = useState('all');
  const [claimedChallenges, setClaimedChallenges] = useState(new Set());
  const [claimToast, setClaimToast] = useState(null);
  const [joinedClanId, setJoinedClanId] = useState('vajra');
  const [clanToast, setClanToast] = useState(null);
  const [leaderboardScope, setLeaderboardScope] = useState('local');
  const [gpxDownloaded, setGpxDownloaded] = useState(null);
  const [settingsSaved, setSettingsSaved] = useState(false);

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

  // Settings form state
  const [settingsState, setSettingsState] = useState(() => {
    try {
      const saved = localStorage.getItem('run_conquer_settings');
      if (saved) return JSON.parse(saved);
    } catch {
      // Ignore
    }
    return {
      runnerName: currentUserName,
      callsign: '@prashant_runner',
      sectorCity: currentLocation.city || 'Bengaluru',
      bio: 'Conquering sectors one run at a time.',
      ghostMode: false,
      publicProfile: true,
      zoneWarnings: true,
      audioPaceCues: true,
      hapticFeedback: true,
    };
  });

  // Community dispatch feed
  const [newPostText, setNewPostText] = useState('');
  const [clanFeed, setClanFeed] = useState([
    {
      id: 1,
      runner: 'Aarya S.',
      avatar: 'AS',
      clan: 'Vajra Clan',
      message: 'Recaptured Kasturba Road sector from Indiranagar Pacers! 14 hexes secured.',
      time: '14m ago',
      isUser: false,
    },
    {
      id: 2,
      runner: 'Rohan P.',
      avatar: 'RP',
      clan: 'Vajra Clan',
      message: 'Fortified Vidhana Soudha zone with 8 hexes on dawn patrol. Cooldown active.',
      time: '1h ago',
      isUser: false,
    },
    {
      id: 3,
      runner: currentUserName,
      avatar: userInitials,
      clan: 'Vajra Clan',
      message: 'Locked down Cubbon Park North sector. 268 total hexes held by allied vanguard.',
      time: '2h ago',
      isUser: true,
    },
    {
      id: 4,
      runner: 'Meera K.',
      avatar: 'MK',
      clan: 'Bengaluru Striders',
      message: 'Coordinating evening sweep near Indiranagar 100ft road. Be ready for counter-claims.',
      time: '3h ago',
      isUser: false,
    },
  ]);

  const locationLabel = currentLocation?.city
    ? `${currentLocation.city}, ${currentLocation.country === 'India' ? 'IN' : currentLocation.country}`
    : (currentLocation?.coords ? `${currentLocation.coords.latitude.toFixed(2)}, ${currentLocation.coords.longitude.toFixed(2)}` : 'Bengaluru, IN');

  const needsAppUnlock = isAuthenticatedMode && !appActivation.activated;

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: 'home' },
    { id: 'run', label: 'Run & Track', icon: 'run', locked: true },
    { id: 'map', label: 'Map & Territories', icon: 'map' },
    { id: 'challenges', label: 'Challenges', icon: 'trophy', locked: needsAppUnlock },
    { id: 'communities', label: 'Communities', icon: 'group', locked: needsAppUnlock },
    { id: 'leaderboard', label: 'Leaderboard', icon: 'chart', locked: needsAppUnlock },
    { id: 'history', label: 'Activity History', icon: 'clock', locked: needsAppUnlock },
  ];

  const leaderboardUsers = [
    { rank: 1, name: 'Aarya S.', clan: 'Vajra Clan', distance: '186.4 km', hexes: 412, pace: '4:05', avatar: 'AS', isUser: false },
    { rank: 2, name: 'Rohan P.', clan: 'Vajra Clan', distance: '172.1 km', hexes: 354, pace: '4:12', avatar: 'RP', isUser: false },
    { rank: 3, name: currentUserName, clan: 'Vajra Clan', distance: '124.8 km', hexes: 268, pace: '4:18', avatar: userInitials, isUser: true },
    { rank: 4, name: 'Meera K.', clan: 'Bengaluru Striders', distance: '118.3 km', hexes: 245, pace: '4:26', avatar: 'MK', isUser: false },
    { rank: 5, name: 'Nishant V.', clan: 'Indiranagar Pacers', distance: '112.6 km', hexes: 220, pace: '4:30', avatar: 'NV', isUser: false },
    { rank: 6, name: 'Vikram R.', clan: 'Bengaluru Striders', distance: '104.2 km', hexes: 198, pace: '4:35', avatar: 'VR', isUser: false },
    { rank: 7, name: 'Ananya D.', clan: 'Vajra Clan', distance: '98.7 km', hexes: 182, pace: '4:40', avatar: 'AD', isUser: false },
    { rank: 8, name: 'Karthik M.', clan: 'Whitefield Sprint', distance: '92.4 km', hexes: 165, pace: '4:45', avatar: 'KM', isUser: false },
    { rank: 9, name: 'Sneha B.', clan: 'Indiranagar Pacers', distance: '86.1 km', hexes: 148, pace: '4:52', avatar: 'SB', isUser: false },
    { rank: 10, name: 'Dev T.', clan: 'Bengaluru Striders', distance: '81.5 km', hexes: 136, pace: '4:58', avatar: 'DT', isUser: false },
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

  // Past run history records
  const pastRuns = [
    {
      id: 'run-36',
      title: 'Evening Sector Conquest',
      date: 'Today, 18:24',
      distance: '5.42 km',
      duration: '23:18',
      pace: '4:18 /km',
      hexes: 14,
      xp: 420,
      sector: 'Cubbon Park → MG Road',
      status: 'Verified GPS',
    },
    {
      id: 'run-35',
      title: 'Morning Campus Recon',
      date: 'Yesterday, 07:12',
      distance: '3.10 km',
      duration: '13:28',
      pace: '4:21 /km',
      hexes: 6,
      xp: 210,
      sector: 'Central College → KR Circle Loop',
      status: 'Verified GPS',
    },
    {
      id: 'run-34',
      title: 'Territory Defense Patrol',
      date: 'Nov 27, 17:45',
      distance: '6.28 km',
      duration: '27:32',
      pace: '4:23 /km',
      hexes: 18,
      xp: 540,
      sector: 'Vidhana Soudha → Raj Bhavan',
      status: 'Verified GPS',
    },
    {
      id: 'run-33',
      title: 'Dawn Raid - Sector 4',
      date: 'Nov 25, 06:15',
      distance: '8.15 km',
      duration: '35:40',
      pace: '4:22 /km',
      hexes: 22,
      xp: 680,
      sector: 'Sampangi Rama Nagar → Hudson Circle',
      status: 'Verified GPS',
    },
    {
      id: 'run-32',
      title: 'Maiden Territory Run',
      date: 'Nov 22, 19:00',
      distance: '4.20 km',
      duration: '18:45',
      pace: '4:28 /km',
      hexes: 10,
      xp: 300,
      sector: 'Cubbon Park Perimeter Loop',
      status: 'Verified GPS',
    },
  ];

  // Tactical operational challenges
  const challengesList = [
    {
      id: 'c-daily-1',
      type: 'daily',
      title: 'Conquer 5 Hexes Today',
      desc: 'Traverse and claim at least 5 resolution-11 hexes in your operational sector.',
      progress: '3 / 5 hexes',
      percent: 60,
      reward: '250 XP · Scout Badge',
      xp: 250,
      isCompleted: false,
    },
    {
      id: 'c-daily-2',
      type: 'daily',
      title: 'Morning Recon Sprint',
      desc: 'Complete a continuous run of 3.0 km before 09:00 AM local time.',
      progress: '3.2 / 3.0 km',
      percent: 100,
      reward: '300 XP · Velocity Token',
      xp: 300,
      isCompleted: true,
    },
    {
      id: 'c-weekly-1',
      type: 'weekly',
      title: 'Conquer 25 Hexes',
      desc: 'Claim or defend 25 tactical territory hexes before weekly sector reset.',
      progress: '14 / 25 hexes',
      percent: 56,
      reward: '1,500 XP · Sector Defender Ribbon',
      xp: 1500,
      isCompleted: false,
      deadline: '3 days left',
    },
    {
      id: 'c-weekly-2',
      type: 'weekly',
      title: 'High Speed Sector Patrol',
      desc: 'Log a verified 5.0 km run maintaining an average pace faster than 4:30 /km.',
      progress: '5.42 km @ 4:18 /km',
      percent: 100,
      reward: '1,000 XP · Swift Stride Crest',
      xp: 1000,
      isCompleted: true,
      deadline: '4 days left',
    },
    {
      id: 'c-clan-1',
      type: 'clan',
      title: 'Vajra Clan: Sector Lockdown',
      desc: 'Clan vanguard objective: hold 100 cumulative hexes across Bengaluru Central.',
      progress: '78 / 100 hexes',
      percent: 78,
      reward: '2,500 XP Clan War Chest',
      xp: 2500,
      isCompleted: false,
    },
    {
      id: 'c-clan-2',
      type: 'clan',
      title: 'Perimeter Shielding',
      desc: 'Maintain sovereign control over designated 50 hexes without loss for 48 hours.',
      progress: '36h / 48h active hold',
      percent: 75,
      reward: 'Clan Defense Trophy · +10% Buff',
      xp: 1800,
      isCompleted: false,
    },
  ];

  // Tactical clans list
  const clansList = [
    {
      id: 'vajra',
      name: 'Vajra Clan',
      rank: 1,
      members: 142,
      hexes: 1420,
      tag: 'VAJRA',
      motto: 'Swift as lightning, unyielding as stone.',
      buff: '+15% XP on Dawn Patrols',
      color: '#b5ff14',
    },
    {
      id: 'striders',
      name: 'Bengaluru Striders',
      rank: 2,
      members: 210,
      hexes: 1180,
      tag: 'STRIDE',
      motto: 'Pacing the silicon valley corridors.',
      buff: '+10% Cooldown Defense',
      color: '#38bdf8',
    },
    {
      id: 'pacers',
      name: 'Indiranagar Pacers',
      rank: 3,
      members: 88,
      hexes: 740,
      tag: 'PACE',
      motto: 'Urban sprinters dominating eastern sectors.',
      buff: '+5% Speed Multiplier',
      color: '#f59e0b',
    },
    {
      id: 'whitefield',
      name: 'Whitefield Sprint Squad',
      rank: 4,
      members: 64,
      hexes: 520,
      tag: 'WHITE',
      motto: 'Vanguard defense of tech corridor perimeters.',
      buff: '+8% Hex Traversal XP',
      color: '#ec4899',
    },
  ];

  // GPX Download generator
  const handleDownloadGpx = (run) => {
    const gpxContent = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Run & Conquer" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${run.title}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${run.title}</name>
    <trkseg>
      <trkpt lat="12.9716" lon="77.5946"><ele>920</ele><time>2026-11-29T10:00:00Z</time></trkpt>
      <trkpt lat="12.9730" lon="77.5960"><ele>922</ele><time>2026-11-29T10:05:00Z</time></trkpt>
      <trkpt lat="12.9750" lon="77.5980"><ele>925</ele><time>2026-11-29T10:15:00Z</time></trkpt>
      <trkpt lat="12.9716" lon="77.5946"><ele>920</ele><time>2026-11-29T10:23:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;
    const blob = new Blob([gpxContent], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${run.id}-${run.title.toLowerCase().replace(/\s+/g, '-')}.gpx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setGpxDownloaded(run.title);
    setTimeout(() => setGpxDownloaded(null), 3000);
  };

  // Claim reward handler
  const handleClaimReward = (id, xp) => {
    setClaimedChallenges((prev) => new Set([...prev, id]));
    setClaimToast(`Claimed +${xp} XP! Tactical reward unlocked.`);
    setTimeout(() => setClaimToast(null), 3500);
  };

  // Join clan handler
  const handleJoinClan = (id, name) => {
    setJoinedClanId(id);
    setClanToast(`Enlisted into ${name}! Territory buffs activated.`);
    setTimeout(() => setClanToast(null), 3500);
  };

  // Post clan dispatch handler
  const handlePostDispatch = (e) => {
    e.preventDefault();
    if (!newPostText.trim()) return;
    const activeClanObj = clansList.find((c) => c.id === joinedClanId);
    const newDispatch = {
      id: Date.now(),
      runner: currentUserName,
      avatar: userInitials,
      clan: activeClanObj ? activeClanObj.name : 'Vajra Clan',
      message: newPostText.trim(),
      time: 'Just now',
      isUser: true,
    };
    setClanFeed([newDispatch, ...clanFeed]);
    setNewPostText('');
  };

  // Save settings handler
  const handleSaveSettings = (e) => {
    e.preventDefault();
    try {
      localStorage.setItem('run_conquer_settings', JSON.stringify(settingsState));
    } catch {
      // Ignore
    }
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 3000);
  };

  // Filtered challenges
  const filteredChallenges = challengesList.filter((c) => {
    if (challengeFilter === 'daily') return c.type === 'daily';
    if (challengeFilter === 'weekly') return c.type === 'weekly';
    if (challengeFilter === 'clan') return c.type === 'clan';
    if (challengeFilter === 'completed') return c.isCompleted || claimedChallenges.has(c.id);
    return true;
  });

  // Style constants for tactical sub-views
  const tStyles = {
    header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
    title: { fontSize: '1.25rem', margin: 0, color: 'var(--text-primary)', letterSpacing: '-0.02em' },
    subtitle: { fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 2 },
    pillBar: { display: 'flex', gap: 6, flexWrap: 'wrap' },
    pill: (active) => ({
      padding: '6px 12px',
      fontSize: '0.8rem',
      fontWeight: 600,
      borderRadius: 9999,
      background: active ? 'var(--accent-lime)' : 'var(--bg-card)',
      border: active ? '1px solid var(--accent-lime)' : '1px solid var(--border-subtle)',
      color: active ? '#070907' : 'var(--text-secondary)',
      cursor: 'pointer',
    }),
    grid2: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 16 },
    card: { background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 10, padding: 16 },
    tableWrap: { overflowX: 'auto', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', borderRadius: 10 },
    table: { width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' },
    th: { padding: '12px 14px', color: 'var(--text-muted)', fontWeight: 600, borderBottom: '1px solid var(--border-subtle)', textTransform: 'uppercase', fontSize: '0.72rem', letterSpacing: '0.05em' },
    td: { padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)' },
  };

  // Mobile detection for responsive nav bar
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 768);
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <div className="dashboard-layout">
      {/* LEFT SIDEBAR (DESKTOP) */}
      <aside className="dashboard-sidebar">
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
              onClick={() => setActiveTab(item.id)}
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
              {item.locked && (
                <svg
                  viewBox="0 0 24 24"
                  width="13"
                  height="13"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                  style={{ marginLeft: 'auto', opacity: 0.7 }}
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              )}
            </button>
          ))}
        </nav>

        {/* Large Athletic Runner Silhouette */}
        <div className="sidebar-athlete-stage" aria-hidden="true">
          <div className="sidebar-athlete-glow" />
          <img
            src={theme === 'dark' ? '/assets/sidebar-runner-dark.png' : '/assets/sidebar-runner-light.png'}
            alt="Sprinter silhouette"
            className="sidebar-athlete-photo"
          />
        </div>

        {/* Sidebar Actions at the Bottom */}
        <div className="sidebar-footer-actions">
          <button
            type="button"
            className={`sidebar-action-btn ${activeTab === 'settings' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span>Settings</span>
          </button>
          <button
            type="button"
            className="sidebar-action-btn text-destructive"
            onClick={onLogout || onNavigateLanding}
          >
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
          <div className="dashboard-welcome">
            <h1 className="welcome-title font-heading">Welcome back, {firstName} 👋</h1>
            <p className="welcome-subtitle">Continue your conquest. New territory awaits.</p>
          </div>

          <div className="dashboard-top-actions">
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

        {/* MOBILE NAVIGATION STRIP (VISIBLE ON SMALL SCREENS) */}
        {isMobile && (
          <div style={{
            display: 'flex',
            gap: 6,
            overflowX: 'auto',
            padding: '8px 0 12px 0',
            marginBottom: 12,
            scrollbarWidth: 'none',
          }}>
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                style={{
                  flexShrink: 0,
                  padding: '7px 12px',
                  fontSize: '0.78rem',
                  fontWeight: activeTab === item.id ? 700 : 600,
                  borderRadius: 8,
                  background: activeTab === item.id ? 'var(--accent-lime)' : 'var(--bg-card)',
                  border: activeTab === item.id ? '1px solid var(--accent-lime)' : '1px solid var(--border-subtle)',
                  color: activeTab === item.id ? '#070907' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
                onClick={() => setActiveTab(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              style={{
                flexShrink: 0,
                padding: '7px 12px',
                fontSize: '0.78rem',
                fontWeight: activeTab === 'settings' ? 700 : 600,
                borderRadius: 8,
                background: activeTab === 'settings' ? 'var(--accent-lime)' : 'var(--bg-card)',
                border: activeTab === 'settings' ? '1px solid var(--accent-lime)' : '1px solid var(--border-subtle)',
                color: activeTab === 'settings' ? '#070907' : 'var(--text-secondary)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              onClick={() => setActiveTab('settings')}
            >
              Settings
            </button>
            <button
              type="button"
              style={{
                flexShrink: 0,
                padding: '7px 12px',
                fontSize: '0.78rem',
                fontWeight: 600,
                borderRadius: 8,
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#f87171',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              onClick={onLogout || onNavigateLanding}
            >
              Log Out
            </button>
          </div>
        )}

        {/* NOTIFICATION TOASTS */}
        {claimToast && (
          <div style={{
            background: 'var(--accent-lime-bg)',
            border: '1px solid var(--accent-lime)',
            color: 'var(--accent-lime)',
            padding: '10px 16px',
            borderRadius: 8,
            marginBottom: 16,
            fontSize: '0.88rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}>
            <span>⚡</span> {claimToast}
          </div>
        )}
        {clanToast && (
          <div style={{
            background: 'rgba(56, 189, 248, 0.15)',
            border: '1px solid #38bdf8',
            color: '#38bdf8',
            padding: '10px 16px',
            borderRadius: 8,
            marginBottom: 16,
            fontSize: '0.88rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}>
            <span>🛡️</span> {clanToast}
          </div>
        )}
        {gpxDownloaded && (
          <div style={{
            background: 'var(--accent-lime-bg)',
            border: '1px solid var(--accent-lime)',
            color: 'var(--accent-lime)',
            padding: '10px 16px',
            borderRadius: 8,
            marginBottom: 16,
            fontSize: '0.88rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}>
            <span>📁</span> Exported GPX file for &ldquo;{gpxDownloaded}&rdquo;!
          </div>
        )}

        {/* 1. DEFAULT OVERVIEW / DASHBOARD TAB */}
        {activeTab === 'dashboard' && (
          <>
            {isAuthenticatedMode && !appActivation.activated && (
              <div
                role="region"
                aria-label="Android App Activation"
                style={{
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-highlight)',
                  borderRadius: 12,
                  padding: '14px 18px',
                  marginBottom: 16,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ flex: '1 1 280px' }}>
                  <div className="font-mono" style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--accent-lime)', textTransform: 'uppercase' }}>
                    LOCKED · SIGN IN ON ANDROID APP TO UNLOCK
                  </div>
                  <div className="font-heading" style={{ fontSize: '1.02rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
                    Communities, Leaderboard, Challenges &amp; History unlock after mobile login
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {appActivation.message ||
                      'Download the APK and log in with this account on Android, then click Verify App Login.'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {releaseState.kind === 'release' ? (
                    <a
                      href={`${apiOrigin}${releaseState.release.apkUrl}`}
                      download
                      style={{
                        padding: '9px 14px',
                        borderRadius: 8,
                        background: 'var(--accent-lime)',
                        color: '#070907',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        textDecoration: 'none',
                      }}
                    >
                      Download App (v{releaseState.release.versionName})
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={onNavigateInstall || onNavigateLanding}
                      style={{
                        padding: '9px 14px',
                        borderRadius: 8,
                        background: 'var(--accent-lime)',
                        color: '#070907',
                        border: 'none',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      Download App
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => verifyAppActivation(true)}
                    disabled={appActivation.checking}
                    style={{
                      padding: '9px 14px',
                      borderRadius: 8,
                      background: 'transparent',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-subtle)',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: appActivation.checking ? 'wait' : 'pointer',
                    }}
                  >
                    {appActivation.checking ? 'Checking...' : 'Verify App Login'}
                  </button>
                </div>
              </div>
            )}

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
                  <div className="stat-value font-heading">
                    {isAuthenticatedMode
                      ? `${(((liveBundle?.overview?.lifetime?.distanceM) ?? 0) / 1000).toFixed(2)} km`
                      : '124.8 km'}
                  </div>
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
                  <div className="stat-value font-heading">
                    {isAuthenticatedMode ? String(liveBundle?.overview?.lifetime?.runs ?? 0) : '36'}
                  </div>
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
                  <div className="stat-value font-heading">
                    {isAuthenticatedMode
                      ? String(
                          liveBundle?.territory?.hexes?.length ??
                            liveBundle?.territory?.totalHexes ??
                            liveBundle?.territory?.count ??
                            0
                        )
                      : '268'}
                  </div>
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
                  <div className="stat-value font-heading">
                    {isAuthenticatedMode
                      ? needsAppUnlock
                        ? 'Locked'
                        : liveBundle?.leaderboard?.me?.rank
                          ? `#${liveBundle.leaderboard.me.rank}`
                          : '—'
                      : '#3'}
                  </div>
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

            {/* MIDDLE SECTION: MAP + CHALLENGE + RECENT ACTIVITY */}
            <div className="dashboard-middle-grid">
              <div className="middle-map-column">
                <DashboardMap
                  theme={theme}
                  locationLabel={locationLabel}
                  onOpenLocationSelector={() => setIsLocationModalOpen(true)}
                />
              </div>

              <div className="middle-right-column">
                <div
                  className="challenge-card"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setActiveTab('challenges')}
                  role="button"
                  tabIndex={0}
                >
                  <div className="challenge-card-header">
                    <span className="challenge-tag font-mono">
                      {needsAppUnlock ? '🔒 Challenges Locked' : '⚡ Active Challenge'}
                    </span>
                  </div>
                  <div className="challenge-body">
                    {isAuthenticatedMode ? (
                      needsAppUnlock ? (
                        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '6px 0' }}>
                          Download and sign into the Android app to join and track active challenges.
                        </p>
                      ) : liveBundle?.challenges?.[0] ? (
                        <>
                          <div className="challenge-title-row">
                            <span className="challenge-title font-heading">{liveBundle.challenges[0].title}</span>
                            <span className="challenge-progress-count font-mono">
                              {liveBundle.challenges[0].progress ?? 0} / {liveBundle.challenges[0].targetValue}
                            </span>
                          </div>
                          <div className="challenge-progress-track">
                            <div
                              className="challenge-progress-bar"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(
                                    ((liveBundle.challenges[0].progress || 0) /
                                      Math.max(1, liveBundle.challenges[0].targetValue)) *
                                      100
                                  )
                                )}%`,
                              }}
                            />
                          </div>
                        </>
                      ) : (
                        <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '6px 0' }}>
                          Open Challenges to join an active community objective.
                        </p>
                      )
                    ) : (
                      <>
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
                      </>
                    )}
                  </div>
                </div>

                <div className="recent-activity-card">
                  <div className="recent-activity-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="recent-title font-heading">
                      {needsAppUnlock ? '🔒 Recent Activity' : '🏃 Recent Activity'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      style={{ background: 'none', border: 'none', color: 'var(--accent-lime)', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 600 }}
                    >
                      {needsAppUnlock ? 'Unlock →' : 'View All →'}
                    </button>
                  </div>
                  <div className="recent-activity-list">
                    {isAuthenticatedMode ? (
                      needsAppUnlock ? (
                        <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          Your verified GPS runs will appear here once you log in on the Android app.
                        </div>
                      ) : (liveBundle?.runs || []).length > 0 ? (
                        liveBundle.runs.slice(0, 3).map((run) => (
                          <div
                            key={run.id}
                            className="activity-item"
                            onClick={() => setActiveTab('history')}
                            style={{ cursor: 'pointer' }}
                          >
                            <div className="activity-details">
                              <div className="activity-name font-heading">{run.title || 'Verified GPS Run'}</div>
                              <div className="activity-stats font-mono">
                                {((run.distanceM || 0) / 1000).toFixed(2)} km · {run.status || 'VALID'}
                              </div>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                          No runs recorded yet. Record your first run on the Android app!
                        </div>
                      )
                    ) : (
                      <>
                        <div className="activity-item" onClick={() => setActiveTab('history')} style={{ cursor: 'pointer' }}>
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

                        <div className="activity-item" onClick={() => setActiveTab('history')} style={{ cursor: 'pointer' }}>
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

                        <div className="activity-item" onClick={() => setActiveTab('history')} style={{ cursor: 'pointer' }}>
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
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* BOTTOM ROW: 4 CARDS */}
            <div className="dashboard-bottom-grid">
              <div className="bottom-card leaderboard-card">
                <div className="bottom-card-header">
                  <span className="bottom-card-title font-heading">
                    {needsAppUnlock ? '🔒 Leaderboard' : 'Leaderboard'} <small>(This Week)</small>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('leaderboard')}
                    className="card-link font-mono"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    {needsAppUnlock ? 'Unlock →' : 'View All →'}
                  </button>
                </div>
                <div className="leaderboard-list">
                  {isAuthenticatedMode ? (
                    needsAppUnlock ? (
                      <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        Log into the Android app to view live sector &amp; global leaderboards.
                      </div>
                    ) : (liveBundle?.leaderboard?.entries || []).length > 0 ? (
                      liveBundle.leaderboard.entries.slice(0, 5).map((u, idx) => (
                        <div key={`${u.id || idx}-${u.rank}`} className={`leaderboard-row ${u.isMe ? 'is-current-user' : ''}`}>
                          <span className={`rank-badge rank-${u.rank}`}>{u.rank}</span>
                          <div className="user-cell">
                            <span className="user-name">{u.displayName || 'Runner'}</span>
                          </div>
                          <span className="user-distance font-mono">{u.value} hexes</span>
                        </div>
                      ))
                    ) : (
                      <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        No leaderboard entries yet.
                      </div>
                    )
                  ) : (
                    leaderboardUsers.slice(0, 5).map((u) => (
                      <div key={u.rank} className={`leaderboard-row ${u.isUser ? 'is-current-user' : ''}`}>
                        <span className={`rank-badge rank-${u.rank}`}>{u.rank}</span>
                        <div className="user-cell">
                          <span className="user-avatar-tiny">{u.avatar}</span>
                          <span className="user-name">{u.name}</span>
                        </div>
                        <span className="user-distance font-mono">{u.distance}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bottom-card activity-chart-card">
                <div className="bottom-card-header">
                  <span className="bottom-card-title font-heading">Your Activity <small>(This Week)</small></span>
                </div>
                <div className="activity-stats-summary">
                  <span className="activity-total font-heading">
                    {isAuthenticatedMode
                      ? `${(((liveBundle?.overview?.totals?.distanceM) ?? 0) / 1000).toFixed(2)} km`
                      : '28.4 km'}
                  </span>
                  {!isAuthenticatedMode && <span className="activity-trend-badge font-mono">↑ +12%</span>}
                </div>
                <div className="weekly-bar-chart">
                  {weeklyActivity.map((w) => (
                    <div key={w.day} className="chart-bar-col">
                      <div className="chart-bar-track">
                        <div
                          className={`chart-bar-fill ${w.isPeak ? 'is-peak' : ''}`}
                          style={{ height: isAuthenticatedMode ? '8%' : w.height }}
                          title={isAuthenticatedMode ? `${w.day}: synced from app` : `${w.day}: ${w.dist} km`}
                        />
                      </div>
                      <span className="chart-bar-label font-mono">{w.day}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bottom-card communities-card">
                <div className="bottom-card-header">
                  <span className="bottom-card-title font-heading">
                    {needsAppUnlock ? '🔒 Your Communities' : 'Your Communities'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('communities')}
                    className="card-link font-mono"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    {needsAppUnlock ? 'Unlock →' : 'View All →'}
                  </button>
                </div>
                <div className="communities-list">
                  {isAuthenticatedMode ? (
                    needsAppUnlock ? (
                      <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        Download &amp; sign into the Android app to unlock runner clans &amp; team invite codes.
                      </div>
                    ) : liveBundle?.team ? (
                      <div className="community-item" onClick={() => setActiveTab('communities')} style={{ cursor: 'pointer' }}>
                        <div className="community-info">
                          <div className="community-name font-heading">{liveBundle.team.name}</div>
                          <div className="community-members">{liveBundle.team.memberCount} Members</div>
                        </div>
                        <span className="community-arrow">→</span>
                      </div>
                    ) : (
                      <div style={{ padding: '12px 4px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                        Not in a team yet. Open Communities to create or join one.
                      </div>
                    )
                  ) : (
                    <>
                      <div className="community-item" onClick={() => setActiveTab('communities')} style={{ cursor: 'pointer' }}>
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

                      <div className="community-item" onClick={() => setActiveTab('communities')} style={{ cursor: 'pointer' }}>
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
                    </>
                  )}
                </div>
              </div>

              <div className="bottom-card achievements-card">
                <div className="bottom-card-header">
                  <span className="bottom-card-title font-heading">Achievements</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('challenges')}
                    className="card-link font-mono"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    View All →
                  </button>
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
        )}

        {/* 2. APP-LOCKED RUN & TRACK TAB */}
        {activeTab === 'run' && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 'calc(100vh - 180px)',
            padding: '20px 8px',
          }}>
            <div style={{
              ...tStyles.card,
              maxWidth: 560,
              width: '100%',
              padding: '36px 28px',
              textAlign: 'center',
              border: '1px solid var(--border-highlight)',
              background: theme === 'dark'
                ? 'radial-gradient(circle at 50% 0%, rgba(181, 255, 20, 0.1), var(--bg-card) 65%)'
                : 'radial-gradient(circle at 50% 0%, rgba(132, 204, 22, 0.14), var(--bg-card) 65%)',
              boxShadow: 'var(--card-shadow)',
            }}>
              <div
                aria-hidden="true"
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  background: 'var(--accent-lime-bg)',
                  border: '1px solid var(--border-highlight)',
                  color: 'var(--accent-lime)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 18px auto',
                }}
              >
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>

              <div
                className="font-mono"
                style={{
                  display: 'inline-block',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: 'var(--accent-lime)',
                  background: 'var(--accent-lime-bg)',
                  padding: '4px 12px',
                  borderRadius: 9999,
                  marginBottom: 14,
                }}
              >
                Mobile App Exclusive
              </div>

              <h2
                className="font-heading"
                style={{
                  fontSize: '1.6rem',
                  color: 'var(--text-primary)',
                  margin: '0 0 12px 0',
                  lineHeight: 1.1,
                }}
              >
                UNLOCK LIVE RUNS ON THE MOBILE APP
              </h2>

              <p
                style={{
                  color: 'var(--text-secondary)',
                  fontSize: '0.94rem',
                  lineHeight: 1.6,
                  maxWidth: '46ch',
                  margin: '0 auto 22px auto',
                }}
              >
                Live GPS route tracking, instant H3 hex claims, and real-time territory battles run on your phone&rsquo;s GPS sensors. Download the Run &amp; Conquer app to hit the streets and start conquering your neighborhood!
              </p>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 26,
                }}
              >
                {['Real-Time GPS Route', 'Resolution-11 Hex Claims', 'Anti-Cheat Verified'].map((item) => (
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

              <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 10 }}>
                {releaseState.kind === 'release' ? (
                  <>
                    <a
                      href={`${apiOrigin}${releaseState.release.apkUrl}`}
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
                        fontSize: '0.92rem',
                        textDecoration: 'none',
                        boxShadow: '0 2px 12px var(--accent-lime-glow)',
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
                      </svg>
                      <span>Download App (v{releaseState.release.versionName})</span>
                    </a>
                    <button
                      type="button"
                      onClick={onNavigateInstall || onNavigateLanding}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--border-card)',
                        color: 'var(--text-primary)',
                        padding: '12px 18px',
                        borderRadius: 8,
                        fontWeight: 600,
                        fontSize: '0.88rem',
                        cursor: 'pointer',
                      }}
                    >
                      Install Guide →
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onNavigateInstall || onNavigateLanding}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      background: 'var(--accent-lime)',
                      color: '#070907',
                      border: 'none',
                      padding: '12px 24px',
                      borderRadius: 8,
                      fontWeight: 800,
                      fontSize: '0.92rem',
                      cursor: 'pointer',
                      boxShadow: '0 2px 12px var(--accent-lime-glow)',
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
                    </svg>
                    <span>Download App</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 3. MAP & TERRITORIES TAB */}
        {activeTab === 'map' && (
          <div>
            <div style={tStyles.header}>
              <div>
                <h2 style={tStyles.title} className="font-heading">TACTICAL SECTOR MAP & TERRITORY CONQUEST</h2>
                <p style={tStyles.subtitle}>Resolution-11 Hex Grid · Sovereign Boundaries & Contested Perimeter</p>
              </div>
              <div style={tStyles.pillBar}>
                <button
                  type="button"
                  style={tStyles.pill(mapFilter === 'all')}
                  onClick={() => setMapFilter('all')}
                >
                  All Hexes (268)
                </button>
                <button
                  type="button"
                  style={tStyles.pill(mapFilter === 'allied')}
                  onClick={() => setMapFilter('allied')}
                >
                  Allied (184)
                </button>
                <button
                  type="button"
                  style={tStyles.pill(mapFilter === 'contested')}
                  onClick={() => setMapFilter('contested')}
                >
                  Contested (52)
                </button>
                <button
                  type="button"
                  style={tStyles.pill(mapFilter === 'rival')}
                  onClick={() => setMapFilter('rival')}
                >
                  Rival (32)
                </button>
              </div>
            </div>

            <div style={tStyles.grid2}>
              <div style={{ ...tStyles.card, display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>268 Hexes</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Controlled Sovereign Cells</div>
                </div>
              </div>

              <div style={{ ...tStyles.card, display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>14 Vulnerable</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Cooldown expiring in &lt; 2h</div>
                </div>
              </div>

              <div style={{ ...tStyles.card, display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                    <polyline points="17 6 23 6 23 12" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>+18 Today</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Allied Vanguard Expansion</div>
                </div>
              </div>

              <div style={{ ...tStyles.card, display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: 'rgba(56, 189, 248, 0.15)', color: '#38bdf8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                </div>
                <div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--text-primary)' }}>1.5x Shield</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Active Clan Defense Multiplier</div>
                </div>
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <DashboardMap
                theme={theme}
                locationLabel={locationLabel}
                onOpenLocationSelector={() => setIsLocationModalOpen(true)}
              />
            </div>
          </div>
        )}

        {/* 4. CHALLENGES TAB */}
        {activeTab === 'challenges' &&
          (isAuthenticatedMode ? (
            needsAppUnlock ? (
              <AppUnlockGate
                featureTitle="Unlock Operational Challenges"
                featureSummary="Join daily sprint objectives, weekly hex raids, and clan challenges by downloading and signing into the Territory Run Android app."
                userEmail={user?.email}
                releaseState={releaseState}
                onNavigateInstall={onNavigateInstall || onNavigateLanding}
                onCheckActivation={() => verifyAppActivation(true)}
                isChecking={appActivation.checking}
                activationMessage={appActivation.message}
              />
            ) : (
              <LiveChallengesPanel
                challenges={liveBundle?.challenges || []}
                onJoin={handleLiveJoinChallenge}
                onLeave={handleLiveLeaveChallenge}
                busyId={challengeBusyId}
                styles={tStyles}
              />
            )
          ) : (
            <div>
              <div style={tStyles.header}>
                <div>
                  <h2 style={tStyles.title} className="font-heading">OPERATIONAL CHALLENGES & OBJECTIVES</h2>
                  <p style={tStyles.subtitle}>Conquer hexes, patrol tactical sectors, and claim XP and clan tokens</p>
                </div>
              <div style={tStyles.pillBar}>
                <button
                  type="button"
                  style={tStyles.pill(challengeFilter === 'all')}
                  onClick={() => setChallengeFilter('all')}
                >
                  All Ops ({challengesList.length})
                </button>
                <button
                  type="button"
                  style={tStyles.pill(challengeFilter === 'daily')}
                  onClick={() => setChallengeFilter('daily')}
                >
                  Daily Ops
                </button>
                <button
                  type="button"
                  style={tStyles.pill(challengeFilter === 'weekly')}
                  onClick={() => setChallengeFilter('weekly')}
                >
                  Weekly Blitz
                </button>
                <button
                  type="button"
                  style={tStyles.pill(challengeFilter === 'clan')}
                  onClick={() => setChallengeFilter('clan')}
                >
                  Clan Ops
                </button>
                <button
                  type="button"
                  style={tStyles.pill(challengeFilter === 'completed')}
                  onClick={() => setChallengeFilter('completed')}
                >
                  Claimed / Ready
                </button>
              </div>
            </div>

            <div style={tStyles.grid2}>
              {filteredChallenges.map((c) => {
                const isClaimed = claimedChallenges.has(c.id);
                return (
                  <div key={c.id} style={{ ...tStyles.card, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <span style={{
                          fontSize: '0.72rem',
                          textTransform: 'uppercase',
                          fontWeight: 700,
                          letterSpacing: '0.05em',
                          color: c.type === 'daily' ? 'var(--accent-lime)' : c.type === 'weekly' ? '#38bdf8' : '#f59e0b',
                          background: 'rgba(255, 255, 255, 0.05)',
                          padding: '3px 8px',
                          borderRadius: 4,
                        }}>
                          {c.type === 'daily' ? '⚡ Daily Recon' : c.type === 'weekly' ? '🎯 Weekly Blitz' : '🛡️ Clan Objective'}
                        </span>
                        {c.deadline && (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{c.deadline}</span>
                        )}
                      </div>

                      <h3 style={{ fontSize: '1.05rem', color: 'var(--text-primary)', marginBottom: 6 }} className="font-heading">{c.title}</h3>
                      <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 12, lineHeight: 1.4 }}>{c.desc}</p>

                      <div style={{ marginBottom: 12 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 4 }}>
                          <span style={{ color: 'var(--text-muted)' }}>Progress</span>
                          <span className="font-mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{c.progress}</span>
                        </div>
                        <div style={{ height: 6, background: 'rgba(255, 255, 255, 0.1)', borderRadius: 3, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${c.percent}%`, background: 'var(--accent-lime)' }} />
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--border-subtle)', marginTop: 8 }}>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                        🎁 {c.reward}
                      </span>
                      {c.isCompleted && !isClaimed ? (
                        <button
                          type="button"
                          onClick={() => handleClaimReward(c.id, c.xp)}
                          style={{
                            background: 'var(--accent-lime)',
                            color: '#070907',
                            border: 'none',
                            padding: '6px 14px',
                            borderRadius: 6,
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                          }}
                        >
                          Claim {c.xp} XP
                        </button>
                      ) : isClaimed ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--accent-lime)', fontWeight: 700 }}>
                          ✓ Claimed
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          In Progress
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          ))}

        {/* 5. COMMUNITIES TAB */}
        {activeTab === 'communities' &&
          (isAuthenticatedMode ? (
            needsAppUnlock ? (
              <AppUnlockGate
                featureTitle="Unlock Runner Communities & Clans"
                featureSummary="Create or join tactical runner squads, share invite codes, and see teammates' territory runs after logging into the Android app."
                userEmail={user?.email}
                releaseState={releaseState}
                onNavigateInstall={onNavigateInstall || onNavigateLanding}
                onCheckActivation={() => verifyAppActivation(true)}
                isChecking={appActivation.checking}
                activationMessage={appActivation.message}
              />
            ) : (
              <LiveCommunitiesPanel
                team={liveBundle?.team || null}
                teamLeaderboard={liveBundle?.teamLeaderboard || []}
                feed={liveBundle?.feed || []}
                onCreateTeam={handleLiveCreateTeam}
                onJoinTeam={handleLiveJoinTeam}
                onLeaveTeam={handleLiveLeaveTeam}
                busy={communityBusy}
                errorMessage={communityError}
                styles={tStyles}
              />
            )
          ) : (
            <div>
              <div style={tStyles.header}>
                <div>
                  <h2 style={tStyles.title} className="font-heading">TACTICAL CLANS & RUNNER GUILDS</h2>
                  <p style={tStyles.subtitle}>Enlist in regional runner clans, coordinate territory blitzes, and share live dispatch</p>
                </div>
              </div>

            {/* ACTIVE CLAN HERO BANNER */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(181, 255, 20, 0.12), rgba(7, 9, 7, 0.95))',
              border: '1px solid var(--border-highlight)',
              borderRadius: 12,
              padding: '20px 24px',
              marginBottom: 20,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 16,
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                  <span style={{ background: 'var(--accent-lime)', color: '#070907', padding: '2px 8px', borderRadius: 4, fontWeight: 800, fontSize: '0.72rem' }}>
                    CURRENT CLAN
                  </span>
                  <span style={{ color: 'var(--accent-lime)', fontWeight: 600, fontSize: '0.85rem' }}>
                    #1 Sector Sovereign
                  </span>
                </div>
                <h3 className="font-heading" style={{ fontSize: '1.6rem', color: 'var(--text-primary)', margin: '0 0 4px 0' }}>
                  {clansList.find((c) => c.id === joinedClanId)?.name || 'Vajra Clan'}
                </h3>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: 0 }}>
                  &ldquo;{clansList.find((c) => c.id === joinedClanId)?.motto}&rdquo;
                </p>
              </div>

              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {clansList.find((c) => c.id === joinedClanId)?.members}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Active Runners</div>
                </div>
                <div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--accent-lime)' }}>
                    {clansList.find((c) => c.id === joinedClanId)?.hexes}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Hexes Controlled</div>
                </div>
                <div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#38bdf8' }}>
                    {clansList.find((c) => c.id === joinedClanId)?.buff}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Active Guild Buff</div>
                </div>
              </div>
            </div>

            {/* CLAN DIRECTORY & LIVE DISPATCH COLUMNS */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
              {/* Clan Directory */}
              <div>
                <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
                  Sector Clan Directory
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {clansList.map((clan) => {
                    const isJoined = joinedClanId === clan.id;
                    return (
                      <div
                        key={clan.id}
                        style={{
                          ...tStyles.card,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderLeft: `4px solid ${clan.color}`,
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.95rem' }}>{clan.name}</span>
                            <span style={{ fontSize: '0.72rem', background: 'rgba(255, 255, 255, 0.08)', padding: '2px 6px', borderRadius: 4, color: 'var(--text-secondary)' }}>
                              Rank #{clan.rank}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4 }}>
                            {clan.members} Runners · {clan.hexes} Hexes · {clan.buff}
                          </div>
                        </div>

                        <div>
                          {isJoined ? (
                            <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-lime)', background: 'var(--accent-lime-bg)', padding: '6px 12px', borderRadius: 6 }}>
                              ✓ Enlisted
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleJoinClan(clan.id, clan.name)}
                              style={{
                                background: 'transparent',
                                border: '1px solid var(--border-subtle)',
                                color: 'var(--text-primary)',
                                padding: '6px 12px',
                                borderRadius: 6,
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Join Clan
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Live Dispatch Feed */}
              <div>
                <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
                  Live Clan Dispatch & Feed
                </h3>

                <form onSubmit={handlePostDispatch} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                  <input
                    type="text"
                    value={newPostText}
                    onChange={(e) => setNewPostText(e.target.value)}
                    placeholder="Broadcast tactical dispatch to clan..."
                    style={{
                      flex: 1,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 8,
                      padding: '8px 12px',
                      color: 'var(--text-primary)',
                      fontSize: '0.82rem',
                    }}
                  />
                  <button
                    type="submit"
                    style={{
                      background: 'var(--accent-lime)',
                      color: '#070907',
                      border: 'none',
                      borderRadius: 8,
                      padding: '8px 14px',
                      fontWeight: 700,
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                    }}
                  >
                    Broadcast
                  </button>
                </form>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {clanFeed.map((post) => (
                    <div key={post.id} className="tactical-card" style={{ padding: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{
                            width: 26,
                            height: 26,
                            borderRadius: '50%',
                            background: post.isUser ? 'var(--accent-lime-bg)' : 'rgba(255, 255, 255, 0.1)',
                            color: post.isUser ? 'var(--accent-lime)' : 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 700,
                            fontSize: '0.75rem',
                          }}>
                            {post.avatar}
                          </span>
                          <span style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                            {post.runner}
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>[{post.clan}]</span>
                        </div>
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{post.time}</span>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        {post.message}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          ))}

        {/* 6. LEADERBOARD TAB */}
        {activeTab === 'leaderboard' &&
          (isAuthenticatedMode ? (
            needsAppUnlock ? (
              <AppUnlockGate
                featureTitle="Unlock Live Sector Leaderboards"
                featureSummary="Compete globally and against followed runners by hexes held, distance, and verified runs once you sign into the Android app."
                userEmail={user?.email}
                releaseState={releaseState}
                onNavigateInstall={onNavigateInstall || onNavigateLanding}
                onCheckActivation={() => verifyAppActivation(true)}
                isChecking={appActivation.checking}
                activationMessage={appActivation.message}
              />
            ) : (
              <LiveLeaderboardPanel
                board={liveBundle?.leaderboard}
                metric={lbFilter.metric}
                scope={lbFilter.scope}
                onChangeFilter={handleLeaderboardFilter}
                onNavigateSettings={() => setActiveTab('settings')}
                styles={tStyles}
              />
            )
          ) : (
            <div>
              <div style={tStyles.header}>
                <div>
                  <h2 style={tStyles.title} className="font-heading">REGIONAL & GLOBAL LEADERBOARD</h2>
                  <p style={tStyles.subtitle}>Top sector runners ranked by verified distance, territory conquest, and velocity</p>
                </div>
              <div style={tStyles.pillBar}>
                <button
                  type="button"
                  style={tStyles.pill(leaderboardScope === 'local')}
                  onClick={() => setLeaderboardScope('local')}
                >
                  Bengaluru Sector
                </button>
                <button
                  type="button"
                  style={tStyles.pill(leaderboardScope === 'global')}
                  onClick={() => setLeaderboardScope('global')}
                >
                  Global Top 100
                </button>
                <button
                  type="button"
                  style={tStyles.pill(leaderboardScope === 'clans')}
                  onClick={() => setLeaderboardScope('clans')}
                >
                  Clan Rankings
                </button>
              </div>
            </div>

            {/* TOP 3 PODIUM */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 20 }}>
              {leaderboardUsers.slice(0, 3).map((runner) => (
                <div
                  key={runner.rank}
                  style={{
                    ...tStyles.card,
                    textAlign: 'center',
                    border: runner.isUser ? '1px solid var(--accent-lime)' : '1px solid var(--border-subtle)',
                    background: runner.isUser ? 'rgba(181, 255, 20, 0.04)' : 'var(--bg-card)',
                  }}
                >
                  <div style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: runner.rank === 1 ? '#eab308' : runner.rank === 2 ? '#94a3b8' : '#b45309',
                    color: '#070907',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 10px auto',
                  }}>
                    {runner.rank}
                  </div>
                  <h3 className="font-heading" style={{ fontSize: '1.1rem', margin: '0 0 2px 0', color: 'var(--text-primary)' }}>
                    {runner.name} {runner.isUser && <span style={{ color: 'var(--accent-lime)', fontSize: '0.8rem' }}>(You)</span>}
                  </h3>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 10 }}>{runner.clan}</div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--accent-lime)', fontFamily: 'var(--font-mono)' }}>
                    {runner.distance}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    {runner.hexes} Hexes · {runner.pace} /km
                  </div>
                </div>
              ))}
            </div>

            {/* FULL 10-RUNNER TABLE */}
            <div style={tStyles.tableWrap}>
              <table style={tStyles.table}>
                <thead>
                  <tr>
                    <th style={tStyles.th}>Rank</th>
                    <th style={tStyles.th}>Runner</th>
                    <th style={tStyles.th}>Clan</th>
                    <th style={tStyles.th}>Total Distance</th>
                    <th style={tStyles.th}>Hexes Claimed</th>
                    <th style={tStyles.th}>Avg Pace</th>
                    <th style={tStyles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboardUsers.map((u) => (
                    <tr key={u.rank} style={u.isUser ? { background: 'var(--accent-lime-bg)' } : undefined}>
                      <td style={tStyles.td}>
                        <span style={{
                          fontWeight: 700,
                          color: u.rank <= 3 ? 'var(--accent-lime)' : 'var(--text-muted)',
                        }}>
                          #{u.rank}
                        </span>
                      </td>
                      <td style={tStyles.td}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            background: u.isUser ? 'var(--accent-lime-bg)' : 'rgba(255, 255, 255, 0.08)',
                            color: u.isUser ? 'var(--accent-lime)' : 'var(--text-primary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                          }}>
                            {u.avatar}
                          </span>
                          <span style={{ fontWeight: u.isUser ? 700 : 500 }}>
                            {u.name} {u.isUser && <span style={{ color: 'var(--accent-lime)', fontSize: '0.75rem' }}>(You)</span>}
                          </span>
                        </div>
                      </td>
                      <td style={{ ...tStyles.td, color: 'var(--text-secondary)' }}>{u.clan}</td>
                      <td style={tStyles.td} className="font-mono">{u.distance}</td>
                      <td style={tStyles.td} className="font-mono">{u.hexes} hexes</td>
                      <td style={{ ...tStyles.td, color: 'var(--text-secondary)' }} className="font-mono">{u.pace} /km</td>
                      <td style={tStyles.td}>
                        <span style={{
                          fontSize: '0.72rem',
                          padding: '2px 6px',
                          borderRadius: 4,
                          background: 'rgba(181, 255, 20, 0.1)',
                          color: 'var(--accent-lime)',
                          fontWeight: 600,
                        }}>
                          Active Patrol
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          ))}

        {/* 7. ACTIVITY HISTORY TAB */}
        {activeTab === 'history' &&
          (isAuthenticatedMode ? (
            needsAppUnlock ? (
              <AppUnlockGate
                featureTitle="Unlock Verified Run History"
                featureSummary="Inspect pace splits, captured hex counts, and export GPX telemetry routes once your account connects from the Android app."
                userEmail={user?.email}
                releaseState={releaseState}
                onNavigateInstall={onNavigateInstall || onNavigateLanding}
                onCheckActivation={() => verifyAppActivation(true)}
                isChecking={appActivation.checking}
                activationMessage={appActivation.message}
              />
            ) : (
              <LiveHistoryPanel
                runs={liveBundle?.runs || []}
                onDownloadGpx={handleDownloadGpx}
                styles={tStyles}
              />
            )
          ) : (
            <div>
              <div style={tStyles.header}>
                <div>
                  <h2 style={tStyles.title} className="font-heading">VERIFIED RUN TELEMETRY & LOGS</h2>
                  <p style={tStyles.subtitle}>36 completed missions · 124.8 km covered · Full resolution-11 GPS telemetry</p>
                </div>
              </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {pastRuns.map((run) => (
                <div
                  key={run.id}
                  style={{
                    ...tStyles.card,
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 14,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-primary)' }} className="font-heading">
                        {run.title}
                      </span>
                      <span style={{ fontSize: '0.72rem', background: 'var(--accent-lime-bg)', color: 'var(--accent-lime)', padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>
                        {run.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {run.date} · Route: {run.sector}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
                    <div>
                      <div className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--accent-lime)' }}>
                        {run.distance}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Distance</div>
                    </div>

                    <div>
                      <div className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {run.duration}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Duration</div>
                    </div>

                    <div>
                      <div className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {run.pace}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pace</div>
                    </div>

                    <div>
                      <div className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: '#38bdf8' }}>
                        +{run.hexes}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Hexes Claimed</div>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => handleDownloadGpx(run)}
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-subtle)',
                          color: 'var(--text-primary)',
                          padding: '6px 12px',
                          borderRadius: 6,
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
                        </svg>
                        GPX
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('map')}
                        style={{
                          background: 'var(--accent-lime-bg)',
                          border: '1px solid var(--accent-lime)',
                          color: 'var(--accent-lime)',
                          padding: '6px 12px',
                          borderRadius: 6,
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        View Map →
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          ))}

        {/* 8. SETTINGS TAB */}
        {activeTab === 'settings' && (
          <div>
            <div style={tStyles.header}>
              <div>
                <h2 style={tStyles.title} className="font-heading">RUNNER PROFILE & SYSTEM CONFIGURATION</h2>
                <p style={tStyles.subtitle}>Manage callsign identity, privacy stealth mode, telemetry cues, and session control</p>
              </div>
            </div>

            {settingsSaved && (
              <div style={{
                background: 'var(--accent-lime-bg)',
                border: '1px solid var(--accent-lime)',
                color: 'var(--accent-lime)',
                padding: '10px 16px',
                borderRadius: 8,
                marginBottom: 16,
                fontSize: '0.88rem',
                fontWeight: 600,
              }}>
                ✓ Configuration changes saved successfully!
              </div>
            )}

            <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Profile Card */}
              <div style={tStyles.card}>
                <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
                  Tactical Identity & Callsign
                </h3>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                      Runner Full Name
                    </label>
                    <input
                      type="text"
                      value={settingsState.runnerName}
                      onChange={(e) => setSettingsState({ ...settingsState, runnerName: e.target.value })}
                      style={{
                        width: '100%',
                        background: 'var(--bg-card-hover)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '8px 10px',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                      Tactical Callsign
                    </label>
                    <input
                      type="text"
                      value={settingsState.callsign}
                      onChange={(e) => setSettingsState({ ...settingsState, callsign: e.target.value })}
                      style={{
                        width: '100%',
                        background: 'var(--bg-card-hover)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '8px 10px',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                      Operational City / Sector
                    </label>
                    <input
                      type="text"
                      value={settingsState.sectorCity}
                      onChange={(e) => setSettingsState({ ...settingsState, sectorCity: e.target.value })}
                      style={{
                        width: '100%',
                        background: 'var(--bg-card-hover)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 6,
                        padding: '8px 10px',
                        color: 'var(--text-primary)',
                        fontSize: '0.85rem',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <label style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 4 }}>
                    Runner Bio & Conquest Motto
                  </label>
                  <input
                    type="text"
                    value={settingsState.bio}
                    onChange={(e) => setSettingsState({ ...settingsState, bio: e.target.value })}
                    style={{
                      width: '100%',
                      background: 'var(--bg-card-hover)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: 6,
                      padding: '8px 10px',
                      color: 'var(--text-primary)',
                      fontSize: '0.85rem',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {/* Privacy & Stealth Mode */}
              <div style={tStyles.card}>
                <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
                  Privacy & Stealth Controls
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem' }}>Ghost Stealth Mode</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>Hide real-time coordinates from live public sector radar during active runs</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsState.ghostMode}
                      onChange={(e) => setSettingsState({ ...settingsState, ghostMode: e.target.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-lime)' }}
                    />
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem' }}>Public Leaderboard Visibility</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>Display runner stats and clan affiliation on local and global leaderboards</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsState.publicProfile}
                      onChange={(e) => setSettingsState({ ...settingsState, publicProfile: e.target.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-lime)' }}
                    />
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem' }}>Restricted Zone Proximity Warnings</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>Alert audio chime and haptics when within 100 meters of a restricted zone</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsState.zoneWarnings}
                      onChange={(e) => setSettingsState({ ...settingsState, zoneWarnings: e.target.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-lime)' }}
                    />
                  </label>
                </div>
              </div>

              {/* Audio & Cues */}
              <div style={tStyles.card}>
                <h3 className="font-heading" style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 12 }}>
                  Telemetry & Audio Cues
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem' }}>Voice Pace Announcements</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>Voice readout of distance, split pace, and claimed hexes every 1 kilometer</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsState.audioPaceCues}
                      onChange={(e) => setSettingsState({ ...settingsState, audioPaceCues: e.target.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-lime)' }}
                    />
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
                    <div>
                      <div style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '0.85rem' }}>Hex Traversal Haptic Feedback</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.78rem' }}>Dual vibration pulse whenever a new resolution-11 cell is claimed</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={settingsState.hapticFeedback}
                      onChange={(e) => setSettingsState({ ...settingsState, hapticFeedback: e.target.checked })}
                      style={{ width: 18, height: 18, accentColor: 'var(--accent-lime)' }}
                    />
                  </label>
                </div>
              </div>

              {/* Save Settings Button */}
              <div>
                <button
                  type="submit"
                  style={{
                    background: 'var(--accent-lime)',
                    color: '#070907',
                    border: 'none',
                    padding: '10px 20px',
                    borderRadius: 8,
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                  }}
                >
                  Save Configuration
                </button>
              </div>
            </form>

            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <AccountSecurityPanel user={user} cardStyle={tStyles.card} />

              {/* Operational Session Termination Card */}
              <div
                style={{
                  ...tStyles.card,
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  background: 'rgba(239, 68, 68, 0.04)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: '0.95rem' }}>Session Termination</div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: 2 }}>
                      End operational access on this terminal and return to sign in / sign up portal.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onLogout || onNavigateLanding}
                    style={{
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.4)',
                      color: '#f87171',
                      padding: '8px 16px',
                      borderRadius: 8,
                      fontWeight: 600,
                      fontSize: '0.85rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
                    </svg>
                    <span>Log Out</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Location Selection & GPS Modal */}
      <LocationSelectorModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        currentLocation={currentLocation}
        onLocationConfirmed={(newLoc) => setCurrentLocation(newLoc)}
        theme={theme}
      />
    </div>
  );
}
