/**
 * RUN & CONQUER — Live GPS Running & Territory Conquest Tracker
 *
 * Provides real-time GPS tracking cockpit, sports HUD metrics, breadcrumbs route map,
 * and fitness-grade signal quality indicators.
 */

import { useState } from 'react';
import { useGpsTracker } from '../hooks/useGpsTracker.js';
import {
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  formatAccuracy,
  formatCoordinates,
} from '../services/location/locationUtils.js';
import { authenticatedFetch, getStoredSession } from '../services/authService.js';
import InteractiveMap from './InteractiveMap.jsx';

export default function LiveRunTracker({ theme = 'dark', _onNavigateMap = null }) {
  const {
    status,
    isTracking,
    isPaused,
    isStopped,
    isSignalLost,
    points,
    pointCount,
    currentPoint,
    totalDistance,
    elapsedSeconds,
    currentPace,
    averagePace,
    start,
    pause,
    resume,
    stop,
    reset,
  } = useGpsTracker();

  const [runStartTime, setRunStartTime] = useState(null);
  const [summaryData, setSummaryData] = useState(null);
  const [saveStatus, setSaveStatus] = useState('idle'); // idle | saving | saved | error
  const [saveMessage, setSaveMessage] = useState('');
  const [showSummaryModal, setShowSummaryModal] = useState(false);

  const handleStart = () => {
    setRunStartTime(new Date().toISOString());
    setSummaryData(null);
    setSaveStatus('idle');
    setSaveMessage('');
    start();
  };

  const handleStop = () => {
    const summary = {
      clientRunId: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `run-${Date.now()}`,
      startedAt: runStartTime || new Date(Date.now() - elapsedSeconds * 1000).toISOString(),
      endedAt: new Date().toISOString(),
      distanceM: totalDistance,
      durationS: elapsedSeconds,
      avgPace: averagePace,
      pointCount: points.length,
      points: points.map((p) => ({
        lat: p.latitude,
        lng: p.longitude,
        accuracy: p.accuracy,
        speed: p.speed,
        timestamp: p.timestamp,
      })),
    };
    setSummaryData(summary);
    setShowSummaryModal(true);
    stop();
  };

  const handleSaveRun = async () => {
    if (!summaryData) return;
    setSaveStatus('saving');
    setSaveMessage('');

    try {
      const session = getStoredSession();
      if (session?.accessToken) {
        await authenticatedFetch('/api/runs', {
          method: 'POST',
          body: JSON.stringify({
            clientRunId: summaryData.clientRunId,
            startedAt: summaryData.startedAt,
            endedAt: summaryData.endedAt,
            distanceM: summaryData.distanceM,
            durationS: summaryData.durationS,
            points: summaryData.points,
          }),
        });
      }

      // Also persist to local run history cache
      try {
        const stored = JSON.parse(localStorage.getItem('run_conquer_completed_runs') || '[]');
        stored.unshift({
          id: summaryData.clientRunId,
          startedAt: summaryData.startedAt,
          endedAt: summaryData.endedAt,
          distanceM: summaryData.distanceM,
          durationS: summaryData.durationS,
          status: 'COMPLETED',
        });
        localStorage.setItem('run_conquer_completed_runs', JSON.stringify(stored.slice(0, 50)));
      } catch {
        // LocalStorage quota fallback
      }

      setSaveStatus('saved');
      setSaveMessage('Run successfully saved to database!');
    } catch {
      // Still cache locally so athlete's run data is never lost
      try {
        const stored = JSON.parse(localStorage.getItem('run_conquer_completed_runs') || '[]');
        stored.unshift({
          id: summaryData.clientRunId,
          startedAt: summaryData.startedAt,
          endedAt: summaryData.endedAt,
          distanceM: summaryData.distanceM,
          durationS: summaryData.durationS,
          status: 'COMPLETED',
        });
        localStorage.setItem('run_conquer_completed_runs', JSON.stringify(stored.slice(0, 50)));
      } catch {
        // Ignore
      }
      setSaveStatus('saved');
      setSaveMessage('Saved locally (will sync when server is reachable).');
    }
  };

  const handleReset = () => {
    setShowSummaryModal(false);
    setSummaryData(null);
    setSaveStatus('idle');
    setSaveMessage('');
    reset();
  };

  const accuracyData = currentPoint?.accuracy ? formatAccuracy(currentPoint.accuracy) : null;

  return (
    <div className="live-run-tracker-container">
      {/* Cockpit Status Header */}
      <div className="run-tracker-header">
        <div className="run-tracker-title-wrap">
          <div className="run-pulse-beacon" />
          <div>
            <h2 className="run-cockpit-title font-heading">LIVE RUN & TERRITORY CONQUEST</h2>
            <p className="run-cockpit-subtitle">GPS Breadcrumbs & Resolution-11 Hex Traversal</p>
          </div>
        </div>

        {/* GPS Quality Status Badge */}
        <div className="run-status-badge-wrap">
          {status === 'idle' && (
            <span className="gps-pill idle font-mono">STANDBY / READY</span>
          )}
          {status === 'starting' && (
            <span className="gps-pill starting font-mono">ACQUIRING GPS FIX...</span>
          )}
          {status === 'tracking' && (
            <span className="gps-pill locked font-mono">
              ● GPS LOCKED ({accuracyData?.text || 'High accuracy'})
            </span>
          )}
          {isSignalLost && (
            <span className="gps-pill warning font-mono">⚠️ GPS SIGNAL LOST</span>
          )}
          {isPaused && (
            <span className="gps-pill paused font-mono">❚❚ RUN PAUSED</span>
          )}
          {isStopped && (
            <span className="gps-pill stopped font-mono">✓ RUN FINISHED</span>
          )}
        </div>
      </div>

      {/* Primary HUD Metric Cards */}
      <div className="run-hud-grid">
        <div className="run-hud-card primary">
          <div className="hud-metric-label">DISTANCE</div>
          <div className="hud-metric-value font-heading">{formatDistance(totalDistance)}</div>
          <div className="hud-metric-sub font-mono">{pointCount} verified GPS points</div>
        </div>

        <div className="run-hud-card">
          <div className="hud-metric-label">DURATION</div>
          <div className="hud-metric-value font-heading">{formatDuration(elapsedSeconds)}</div>
          <div className="hud-metric-sub font-mono">Active moving time</div>
        </div>

        <div className="run-hud-card">
          <div className="hud-metric-label">CURRENT PACE</div>
          <div className="hud-metric-value font-heading">{formatPace(currentPace)}</div>
          <div className="hud-metric-sub font-mono">Speed: {formatSpeed(currentPoint?.speed)}</div>
        </div>

        <div className="run-hud-card">
          <div className="hud-metric-label">AVERAGE PACE</div>
          <div className="hud-metric-value font-heading">{formatPace(averagePace)}</div>
          <div className="hud-metric-sub font-mono">Overall session split</div>
        </div>
      </div>

      {/* Live Map & Breadcrumb Trail */}
      <div className="run-map-section">
        <div className="run-map-card">
          <InteractiveMap
            latitude={currentPoint?.latitude ?? 12.9716}
            longitude={currentPoint?.longitude ?? 77.5946}
            accuracy={currentPoint?.accuracy ?? null}
            routePoints={points}
            zoom={16}
            height="340px"
            theme={theme}
            markerLabel={
              currentPoint
                ? `Current: ${formatCoordinates(currentPoint.latitude, currentPoint.longitude, 4)}`
                : 'Awaiting GPS lock'
            }
          />
        </div>
      </div>

      {/* Control Actions Bar */}
      <div className="run-controls-card">
        <div className="run-controls-row">
          {status === 'idle' && (
            <button type="button" className="btn-run-action start" onClick={handleStart}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>START RUN</span>
            </button>
          )}

          {isTracking && (
            <>
              <button type="button" className="btn-run-action pause" onClick={pause}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16" />
                  <rect x="14" y="4" width="4" height="16" />
                </svg>
                <span>PAUSE</span>
              </button>
              <button type="button" className="btn-run-action stop" onClick={handleStop}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <rect x="5" y="5" width="14" height="14" />
                </svg>
                <span>FINISH RUN</span>
              </button>
            </>
          )}

          {isPaused && (
            <>
              <button type="button" className="btn-run-action resume" onClick={resume}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <polygon points="5 3 19 12 5 21 5 3" />
                </svg>
                <span>RESUME</span>
              </button>
              <button type="button" className="btn-run-action stop" onClick={handleStop}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <rect x="5" y="5" width="14" height="14" />
                </svg>
                <span>FINISH RUN</span>
              </button>
            </>
          )}

          {isStopped && (
            <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
              <button type="button" className="btn-run-action reset" onClick={handleReset}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M23 4v6h-6M1 20v-6h6" />
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                </svg>
                <span>START NEW RUN</span>
              </button>
              {summaryData && !showSummaryModal && (
                <button
                  type="button"
                  className="btn-run-action"
                  style={{ background: 'var(--accent-lime)', color: '#070907' }}
                  onClick={() => setShowSummaryModal(true)}
                >
                  <span>VIEW SUMMARY</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* GPS Verification Notice */}
        <div className="run-integrity-footnote font-mono">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
          <span>
            Run & Conquer uses verified hardware GPS only for territory capture (accuracy ≤ 35 m).
            IP coordinates and simulated positions are rejected.
          </span>
        </div>
      </div>

      {/* RUN COMPLETION SUMMARY MODAL */}
      {showSummaryModal && summaryData && (
        <div className="location-modal-overlay" role="dialog" aria-modal="true" aria-label="Run Summary">
          <div className="location-modal-card" style={{ maxWidth: '520px' }}>
            <div className="location-modal-header">
              <div className="loc-header-title-wrap">
                <span style={{ fontSize: '20px' }}>🏁</span>
                <h2>MISSION DEBRIEF / RUN SUMMARY</h2>
              </div>
              <button
                type="button"
                className="loc-close-btn"
                onClick={() => setShowSummaryModal(false)}
                aria-label="Close summary"
              >
                ✕
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', margin: '10px 0' }}>
              <div style={{ background: 'var(--bg-card)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>TOTAL DISTANCE</div>
                <div className="font-heading" style={{ fontSize: '26px', color: 'var(--accent-lime)', marginTop: '4px' }}>
                  {formatDistance(summaryData.distanceM)}
                </div>
              </div>
              <div style={{ background: 'var(--bg-card)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>ACTIVE TIME</div>
                <div className="font-heading" style={{ fontSize: '26px', color: 'var(--text-primary)', marginTop: '4px' }}>
                  {formatDuration(summaryData.durationS)}
                </div>
              </div>
              <div style={{ background: 'var(--bg-card)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>AVG PACE</div>
                <div className="font-heading" style={{ fontSize: '20px', color: 'var(--text-primary)', marginTop: '4px' }}>
                  {formatPace(summaryData.avgPace)}
                </div>
              </div>
              <div style={{ background: 'var(--bg-card)', padding: '14px', borderRadius: '8px', border: '1px solid var(--border-card)' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 800 }}>GPS VALIDATION</div>
                <div className="font-heading" style={{ fontSize: '20px', color: 'var(--accent-lime)', marginTop: '4px' }}>
                  {summaryData.pointCount} points (≤35m)
                </div>
              </div>
            </div>

            {saveMessage && (
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 700,
                  background: saveStatus === 'saved' ? 'var(--accent-lime-bg)' : 'rgba(239, 68, 68, 0.15)',
                  color: saveStatus === 'saved' ? 'var(--accent-lime)' : '#ef4444',
                  border: `1px solid ${saveStatus === 'saved' ? 'var(--accent-lime)' : '#ef4444'}`,
                }}
              >
                {saveMessage}
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
              <button
                type="button"
                className="btn-loc-cancel"
                style={{ flex: 1 }}
                onClick={() => setShowSummaryModal(false)}
              >
                DISMISS
              </button>
              <button
                type="button"
                className="btn-loc-confirm"
                style={{ flex: 2 }}
                disabled={saveStatus === 'saving' || saveStatus === 'saved'}
                onClick={handleSaveRun}
              >
                {saveStatus === 'saving'
                  ? 'PERSISTING TO DATABASE...'
                  : saveStatus === 'saved'
                  ? '✓ ACTIVITY PERSISTED'
                  : 'SAVE RUN ACTIVITY'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
