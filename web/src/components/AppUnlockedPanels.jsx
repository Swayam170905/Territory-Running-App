import { useState } from 'react';

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatPace(secPerKm) {
  if (!Number.isFinite(secPerKm) || secPerKm <= 0) return '--:-- /km';
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')} /km`;
}

function formatMetricValue(metric, value) {
  const n = Number(value || 0);
  if (metric === 'distance') return `${(n / 1000).toFixed(2)} km`;
  if (metric === 'runs') return `${n} runs`;
  return `${n} hexes`;
}

/**
 * Live Challenges view backed by `/api/challenges` once the user is unlocked via Android app login.
 */
export function LiveChallengesPanel({ challenges = [], onJoin, onLeave, busyId = '', styles }) {
  const [filter, setFilter] = useState('all');

  const visible = challenges.filter((c) => {
    if (filter === 'joined') return c.joined;
    if (filter === 'completed') return c.completed;
    return true;
  });

  return (
    <div>
      <div style={styles.header}>
        <div>
          <h2 style={styles.title} className="font-heading">
            OPERATIONAL CHALLENGES &amp; OBJECTIVES
          </h2>
          <p style={styles.subtitle}>
            Synced live from your runner account · Join objectives and track verified mobile runs
          </p>
        </div>
        <div style={styles.pillBar}>
          <button type="button" style={styles.pill(filter === 'all')} onClick={() => setFilter('all')}>
            All ({challenges.length})
          </button>
          <button type="button" style={styles.pill(filter === 'joined')} onClick={() => setFilter('joined')}>
            Joined ({challenges.filter((c) => c.joined).length})
          </button>
          <button type="button" style={styles.pill(filter === 'completed')} onClick={() => setFilter('completed')}>
            Completed ({challenges.filter((c) => c.completed).length})
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div style={{ ...styles.card, textAlign: 'center', padding: 32 }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No challenges match this filter yet. Check back or record a run on the Android app to update progress.
          </p>
        </div>
      ) : (
        <div style={styles.grid2}>
          {visible.map((c) => {
            const target = Math.max(1, Number(c.targetValue || 1));
            const prog = Number(c.progress || 0);
            const pct = Math.min(100, Math.round((prog / target) * 100));
            const targetText =
              c.metric === 'DISTANCE' ? `${(target / 1000).toFixed(1)} km` : `${target} ${c.metric?.toLowerCase() || ''}`;
            const progText =
              c.metric === 'DISTANCE' ? `${(prog / 1000).toFixed(2)} km` : String(prog);

            return (
              <div key={c.id} style={{ ...styles.card, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: 'var(--accent-lime)',
                        background: 'var(--accent-lime-bg)',
                        padding: '3px 8px',
                        borderRadius: 4,
                      }}
                    >
                      {c.teamOnly ? `Team · ${c.teamName || 'Clan'}` : c.status || 'ACTIVE'}
                    </span>
                    <span className="font-mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {c.participantCount ?? 0} runners
                    </span>
                  </div>
                  <h3 className="font-heading" style={{ fontSize: '1.05rem', margin: '0 0 6px 0', color: 'var(--text-primary)' }}>
                    {c.title}
                  </h3>
                  <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', margin: '0 0 12px 0', lineHeight: 1.45 }}>
                    {c.description}
                  </p>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', marginBottom: 5 }}>
                    <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                      {c.joined ? `${progText} / ${targetText}` : `Target: ${targetText}`}
                    </span>
                    <span className="font-mono" style={{ fontWeight: 700, color: 'var(--accent-lime)' }}>
                      {c.joined ? `${pct}%` : 'Open'}
                    </span>
                  </div>
                  <div style={{ height: 6, background: 'rgba(255,255,255,0.08)', borderRadius: 99, overflow: 'hidden', marginBottom: 12 }}>
                    <div style={{ width: `${c.joined ? pct : 0}%`, height: '100%', background: 'var(--accent-lime)' }} />
                  </div>

                  {c.completed ? (
                    <span className="font-mono" style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-lime)' }}>
                      ✓ Completed
                    </span>
                  ) : c.joined ? (
                    <button
                      type="button"
                      onClick={() => onLeave?.(c.id)}
                      disabled={busyId === c.id}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        background: 'transparent',
                        color: 'var(--text-secondary)',
                        fontWeight: 600,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      {busyId === c.id ? 'Updating...' : 'Leave Challenge'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onJoin?.(c.id)}
                      disabled={busyId === c.id}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: 6,
                        border: 'none',
                        background: 'var(--accent-lime)',
                        color: '#070907',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      {busyId === c.id ? 'Joining...' : 'Join Challenge'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Live Communities & Runner Teams panel backed by `/api/teams/me`, `/api/community/team-leaderboard`, and `/api/community/feed`.
 */
export function LiveCommunitiesPanel({
  team,
  teamLeaderboard = [],
  feed = [],
  onCreateTeam,
  onJoinTeam,
  onLeaveTeam,
  busy = false,
  errorMessage = '',
  styles,
}) {
  const [teamName, setTeamName] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!teamName.trim()) return;
    await onCreateTeam?.({ name: teamName.trim() });
    setTeamName('');
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!inviteCode.trim()) return;
    await onJoinTeam?.(inviteCode.trim());
    setInviteCode('');
  };

  return (
    <div>
      <div style={styles.header}>
        <div>
          <h2 style={styles.title} className="font-heading">
            COMMUNITIES &amp; RUNNER TEAMS
          </h2>
          <p style={styles.subtitle}>
            Unlocked via Android App · Create or join a runner squad and follow live territory feed
          </p>
        </div>
      </div>

      {errorMessage && (
        <div role="alert" className="auth-alert-banner" style={{ marginBottom: 14 }}>
          <span aria-hidden="true">!</span>
          <p style={{ margin: 0 }}>{errorMessage}</p>
        </div>
      )}

      {team ? (
        <div
          style={{
            background: 'linear-gradient(135deg, rgba(181, 255, 20, 0.12), rgba(7, 9, 7, 0.92))',
            border: '1px solid var(--border-highlight)',
            borderRadius: 12,
            padding: '20px 22px',
            marginBottom: 18,
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div>
            <span
              className="font-mono"
              style={{
                background: 'var(--accent-lime)',
                color: '#070907',
                padding: '2px 8px',
                borderRadius: 4,
                fontWeight: 800,
                fontSize: '0.72rem',
              }}
            >
              YOUR TEAM · {team.role || 'MEMBER'}
            </span>
            <h3 className="font-heading" style={{ fontSize: '1.5rem', margin: '8px 0 4px', color: 'var(--text-primary)' }}>
              {team.name}
            </h3>
            <div className="font-mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Invite Code: <strong>{team.inviteCode || 'Active'}</strong> · {team.memberCount ?? 1} / {team.maxMembers ?? 50} members
            </div>
          </div>

          <button
            type="button"
            onClick={onLeaveTeam}
            disabled={busy}
            style={{
              padding: '9px 14px',
              borderRadius: 8,
              border: '1px solid rgba(248, 113, 113, 0.45)',
              background: 'rgba(248, 113, 113, 0.1)',
              color: '#f87171',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer',
            }}
          >
            {busy ? 'Updating...' : 'Leave Team'}
          </button>
        </div>
      ) : (
        <div style={styles.grid2}>
          <form onSubmit={handleJoin} style={styles.card}>
            <h3 className="font-heading" style={{ fontSize: '1rem', margin: '0 0 8px' }}>
              Join Team by Invite Code
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Enter a 10-character squad invite code shared by your captain.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="form-input font-mono"
                placeholder="ABCD1234EF"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                disabled={busy}
              />
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '0 14px',
                  borderRadius: 6,
                  border: 'none',
                  background: 'var(--accent-lime)',
                  color: '#070907',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Join Team
              </button>
            </div>
          </form>

          <form onSubmit={handleCreate} style={styles.card}>
            <h3 className="font-heading" style={{ fontSize: '1rem', margin: '0 0 8px' }}>
              Create New Team
            </h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 10px' }}>
              Start your own squad and get an instant invite code for teammates.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="form-input"
                placeholder="Team name (e.g. Campus Pacers)"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                disabled={busy}
              />
              <button
                type="submit"
                disabled={busy}
                style={{
                  padding: '0 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border-highlight)',
                  background: 'var(--accent-lime-bg)',
                  color: 'var(--accent-lime)',
                  fontWeight: 800,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      <div style={styles.grid2}>
        <div style={styles.card}>
          <h3 className="font-heading" style={{ fontSize: '1rem', margin: '0 0 12px' }}>
            Team Standings ({teamLeaderboard.length})
          </h3>
          {teamLeaderboard.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: 0 }}>
              No public team standings recorded yet.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {teamLeaderboard.slice(0, 8).map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: t.isMine ? '1px solid var(--accent-lime)' : '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <span className="font-mono" style={{ color: 'var(--accent-lime)', marginRight: 8 }}>
                      #{t.rank}
                    </span>
                    <strong style={{ color: 'var(--text-primary)' }}>{t.name}</strong>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginLeft: 8 }}>
                      ({t.members} members)
                    </span>
                  </div>
                  <span className="font-mono" style={{ fontWeight: 700, color: 'var(--accent-lime)' }}>
                    {t.hexes} hexes
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={styles.card}>
          <h3 className="font-heading" style={{ fontSize: '1rem', margin: '0 0 12px' }}>
            Following Activity Feed ({feed.length})
          </h3>
          {feed.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: 0 }}>
              Follow runners in the Android app to see their completed runs and captured hexes here.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {feed.slice(0, 8).map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>{item.runner?.displayName || 'Runner'}</strong>
                    <span className="font-mono" style={{ color: 'var(--accent-lime)' }}>
                      {((item.distanceM || 0) / 1000).toFixed(2)} km · +{item.captured ?? 0} hexes
                    </span>
                  </div>
                  {item.title && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>{item.title}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Live Leaderboard panel backed by `/api/community/leaderboard`.
 */
export function LiveLeaderboardPanel({
  board,
  metric = 'hexes',
  scope = 'global',
  onChangeFilter,
  onNavigateSettings,
  styles,
}) {
  const entries = Array.isArray(board?.entries) ? board.entries : [];

  return (
    <div>
      <div style={styles.header}>
        <div>
          <h2 style={styles.title} className="font-heading">
            REGIONAL &amp; GLOBAL LEADERBOARD
          </h2>
          <p style={styles.subtitle}>
            Live rankings derived from verified runs &amp; current resolution-11 hex ownership
          </p>
        </div>

        <div style={styles.pillBar}>
          <button
            type="button"
            style={styles.pill(metric === 'hexes')}
            onClick={() => onChangeFilter?.({ metric: 'hexes', scope })}
          >
            Hexes Held
          </button>
          <button
            type="button"
            style={styles.pill(metric === 'distance')}
            onClick={() => onChangeFilter?.({ metric: 'distance', scope })}
          >
            Distance
          </button>
          <button
            type="button"
            style={styles.pill(metric === 'runs')}
            onClick={() => onChangeFilter?.({ metric: 'runs', scope })}
          >
            Runs
          </button>
          <button
            type="button"
            style={styles.pill(scope === 'global')}
            onClick={() => onChangeFilter?.({ metric, scope: 'global' })}
          >
            Global
          </button>
          <button
            type="button"
            style={styles.pill(scope === 'following')}
            onClick={() => onChangeFilter?.({ metric, scope: 'following' })}
          >
            Following
          </button>
        </div>
      </div>

      {board && board.optedIn === false && (
        <div
          style={{
            ...styles.card,
            marginBottom: 14,
            borderColor: 'var(--border-highlight)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Your profile is currently hidden from public leaderboards by your privacy settings.
          </span>
          {onNavigateSettings && (
            <button
              type="button"
              onClick={onNavigateSettings}
              style={{
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid var(--accent-lime)',
                background: 'var(--accent-lime-bg)',
                color: 'var(--accent-lime)',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              Privacy Settings →
            </button>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <div style={{ ...styles.card, textAlign: 'center', padding: 32 }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            No opted-in runners appear on this board yet. Complete a run on the Android app to claim your rank.
          </p>
        </div>
      ) : (
        <div style={styles.tableWrap}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Rank</th>
                <th style={styles.th}>Runner</th>
                <th style={styles.th}>Score</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, idx) => (
                <tr key={`${entry.id || 'anon'}-${entry.rank}-${idx}`}>
                  <td style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)', fontWeight: 700 }} className="font-mono">
                    #{entry.rank}
                  </td>
                  <td style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}>
                    {entry.displayName || 'Runner'}{' '}
                    {entry.isMe && (
                      <span className="font-mono" style={{ color: 'var(--accent-lime)', fontSize: '0.76rem' }}>
                        (You)
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-subtle)', fontWeight: 700, color: 'var(--accent-lime)' }} className="font-mono">
                    {formatMetricValue(metric, entry.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/**
 * Live Activity History panel backed by `/api/runs`.
 */
export function LiveHistoryPanel({ runs = [], onDownloadGpx, styles }) {
  return (
    <div>
      <div style={styles.header}>
        <div>
          <h2 style={styles.title} className="font-heading">
            VERIFIED RUN TELEMETRY &amp; LOGS
          </h2>
          <p style={styles.subtitle}>
            {runs.length} synced {runs.length === 1 ? 'run' : 'runs'} recorded from the Territory Run Android app
          </p>
        </div>
      </div>

      {runs.length === 0 ? (
        <div style={{ ...styles.card, textAlign: 'center', padding: 32 }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            Your Android app is connected! Head outside and finish your first GPS run to view pace splits and GPX logs here.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {runs.map((run) => (
            <div
              key={run.id}
              style={{
                ...styles.card,
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 14,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <span className="font-heading" style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-primary)' }}>
                    {run.title || 'Verified GPS Run'}
                  </span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      background: 'var(--accent-lime-bg)',
                      color: 'var(--accent-lime)',
                      padding: '2px 6px',
                      borderRadius: 4,
                      fontWeight: 600,
                    }}
                  >
                    {run.status || 'VALID'}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {run.startedAt ? new Date(run.startedAt).toLocaleString() : 'Recent'}
                  {run.region ? ` · ${run.region}` : ''}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                <div>
                  <div className="font-mono" style={{ fontWeight: 700, color: 'var(--accent-lime)' }}>
                    {((run.distanceM || 0) / 1000).toFixed(2)} km
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Distance</div>
                </div>
                <div>
                  <div className="font-mono" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                    {formatDuration(run.durationS)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Duration</div>
                </div>
                <div>
                  <div className="font-mono" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                    {formatPace(run.paceSecondsPerKm)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Pace</div>
                </div>
                {onDownloadGpx && (
                  <button
                    type="button"
                    onClick={() =>
                      onDownloadGpx({
                        id: run.id,
                        title: run.title || 'Verified GPS Run',
                        sector: run.region || 'Android GPS',
                      })
                    }
                    style={{
                      padding: '7px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-subtle)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      fontWeight: 600,
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                    }}
                  >
                    GPX
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
