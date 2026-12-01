/**
 * RUN & CONQUER — Live GPS Tracking Service for Running
 *
 * Implements real-time continuous GPS point collection using watchPosition,
 * rigorous fitness-grade data quality filters, and run metric calculations.
 */

import { createLogger } from '../logger.js';
import { haversineDistance, isValidCoordinate, METRES_PER_KM } from './locationUtils.js';
import { POSITION_ERROR } from './geolocationService.js';

const log = createLogger('gps');

/** Values of `status`. */
export const TRACKING_STATUS = {
  IDLE: 'idle',
  STARTING: 'starting',
  TRACKING: 'tracking',
  PAUSED: 'paused',
  STOPPED: 'stopped',
  SIGNAL_LOST: 'signal_lost',
  ERROR: 'error',
};

/** Tracking defaults; any of them can be overridden per tracker. */
export const DEFAULT_TRACKING_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 10_000,
  maximumAge: 0,
  maxAccuracyThreshold: 35, // Reject GPS readings with error radius > 35m
  minDistanceDelta: 0.5, // Ignore stationary jitter (< 0.5m)
  signalLostTimeoutMs: 20_000, // Signal loss warning if no fix for 20s
};

/** Distance (m) a run must cover before an average pace is reported. */
export const MIN_DISTANCE_FOR_AVERAGE_PACE_M = 10;

/** Device speed (m/s) above which the reported speed is used for the current pace. */
export const MIN_SPEED_FOR_PACE_MPS = 0.5;

/** Below this step (m) the last two fixes are too close to derive a pace from. */
export const MIN_STEP_FOR_PACE_M = 1;

/** Jitter smaller than minDistanceDelta is only dropped when it arrives within this window. */
export const JITTER_WINDOW_MS = 1000;

/** Elapsed-time clock tick. */
export const TICK_MS = 1000;

const MS_PER_SECOND = 1000;

/**
 * Continuous GPS recording for a run: filters poor fixes, accumulates distance, keeps a clock and
 * notifies subscribers with immutable-looking snapshots.
 */
export class GpsTrackingService {
  /**
   * @param {object} [options={}] Overrides for DEFAULT_TRACKING_OPTIONS.
   */
  constructor(options = {}) {
    this.options = { ...DEFAULT_TRACKING_OPTIONS, ...options };
    this.watchId = null;
    this.status = TRACKING_STATUS.IDLE;
    this.points = [];
    this.totalDistanceMetres = 0;
    this.elapsedSeconds = 0;
    this.timerId = null;
    this.signalTimeoutTimer = null;
    this.lastFixTimestamp = 0;
    this.listeners = new Set();
  }

  /**
   * Registers a state-change subscriber.
   * @param {(snapshot: object) => void} callback Receives getSnapshot() after every change.
   * @returns {() => boolean} Unsubscribe function.
   */
  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  /**
   * Sends the current snapshot to every subscriber.
   * @returns {void} A throwing subscriber is logged (in development) and does not stop the others.
   */
  notify() {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        // Prevent subscriber errors from disrupting GPS stream
        log.error('GPS tracker subscriber failed:', err);
      }
    }
  }

  /**
   * Current tracking state with derived paces.
   * @returns {{status:string, points:Array, pointCount:number, currentPoint:object|null, totalDistance:number,
   *   elapsedSeconds:number, currentPace:number|null, averagePace:number|null, lastFixTimestamp:number}}
   *   Paces are seconds per km; null until there is enough distance or speed to compute them.
   */
  getSnapshot() {
    const currentPoint = this.points.length > 0 ? this.points[this.points.length - 1] : null;
    let avgPaceSec = null;
    if (this.totalDistanceMetres > MIN_DISTANCE_FOR_AVERAGE_PACE_M && this.elapsedSeconds > 0) {
      avgPaceSec = this.elapsedSeconds / (this.totalDistanceMetres / METRES_PER_KM);
    }

    let currentPaceSec = null;
    if (currentPoint && typeof currentPoint.speed === 'number' && currentPoint.speed > MIN_SPEED_FOR_PACE_MPS) {
      currentPaceSec = METRES_PER_KM / currentPoint.speed;
    } else if (this.points.length >= 2) {
      const p1 = this.points[this.points.length - 2];
      const p2 = this.points[this.points.length - 1];
      const dt = (p2.timestamp - p1.timestamp) / MS_PER_SECOND;
      const d = haversineDistance(p1.latitude, p1.longitude, p2.latitude, p2.longitude);
      if (dt > 0 && d > MIN_STEP_FOR_PACE_M) {
        currentPaceSec = (dt / d) * METRES_PER_KM;
      }
    }

    return {
      status: this.status,
      points: this.points,
      pointCount: this.points.length,
      currentPoint,
      totalDistance: this.totalDistanceMetres,
      elapsedSeconds: this.elapsedSeconds,
      currentPace: currentPaceSec,
      averagePace: avgPaceSec,
      lastFixTimestamp: this.lastFixTimestamp,
    };
  }

  /**
   * Starts a new recording (clears earlier points) and begins watching the position.
   * @returns {void} No-op while already tracking. Throws (after setting status ERROR) when geolocation is unsupported.
   */
  start() {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      this.status = TRACKING_STATUS.ERROR;
      this.notify();
      throw new Error('Geolocation is not supported by your browser.');
    }

    if (this.status === TRACKING_STATUS.TRACKING) {
      return;
    }

    this.points = [];
    this.totalDistanceMetres = 0;
    this.elapsedSeconds = 0;
    this.status = TRACKING_STATUS.STARTING;
    this.notify();

    this.startTimer();
    this.resetSignalLossTimer();

    this.watchId = navigator.geolocation.watchPosition(
      (position) => this.handlePositionUpdate(position),
      (error) => this.handlePositionError(error),
      {
        enableHighAccuracy: this.options.enableHighAccuracy,
        timeout: this.options.timeout,
        maximumAge: this.options.maximumAge,
      }
    );
  }

  /**
   * Accepts or rejects one GPS fix.
   * @param {GeolocationPosition} position Browser fix.
   * @returns {void} Ignored while paused or stopped, or when invalid, less accurate than maxAccuracyThreshold,
   *   or stationary jitter.
   */
  handlePositionUpdate(position) {
    if (this.status === TRACKING_STATUS.PAUSED || this.status === TRACKING_STATUS.STOPPED) {
      return;
    }

    const { latitude, longitude, accuracy, altitude, speed } = position.coords;
    const timestamp = position.timestamp || Date.now();

    // 1. Coordinates validity check
    if (!isValidCoordinate(latitude, longitude)) {
      return;
    }

    // 2. Accuracy threshold check (reject low-accuracy degraded fixes)
    if (accuracy > this.options.maxAccuracyThreshold) {
      // Degraded signal - notify but don't add to run route
      return;
    }

    // 3. Duplicate / jitter check
    let delta = 0;
    if (this.points.length > 0) {
      const lastPoint = this.points[this.points.length - 1];
      delta = haversineDistance(lastPoint.latitude, lastPoint.longitude, latitude, longitude);

      // Filter out stationary micro-jitter
      if (delta < this.options.minDistanceDelta && timestamp - lastPoint.timestamp < JITTER_WINDOW_MS) {
        return;
      }
    }

    // Valid GPS point accepted
    const acceptedPoint = {
      latitude,
      longitude,
      accuracy,
      altitude: altitude ?? null,
      // Strictly preserve missing speed as null (do NOT interpret missing speed as zero)
      speed: typeof speed === 'number' && !Number.isNaN(speed) ? speed : null,
      timestamp,
      distanceFromPrevious: delta,
    };

    this.points.push(acceptedPoint);
    this.totalDistanceMetres += delta;
    this.lastFixTimestamp = timestamp;

    if (this.status !== TRACKING_STATUS.TRACKING) {
      this.status = TRACKING_STATUS.TRACKING;
    }

    this.resetSignalLossTimer();
    this.notify();
  }

  /**
   * Reacts to a watchPosition error.
   * @param {GeolocationPositionError} error Browser error.
   * @returns {void} Timeout → SIGNAL_LOST; permission denied → ERROR and stop; other codes are ignored.
   */
  handlePositionError(error) {
    if (this.status === TRACKING_STATUS.PAUSED || this.status === TRACKING_STATUS.STOPPED) {
      return;
    }

    if (error.code === POSITION_ERROR.TIMEOUT) {
      // Timeout - check for signal loss
      this.status = TRACKING_STATUS.SIGNAL_LOST;
      this.notify();
    } else if (error.code === POSITION_ERROR.PERMISSION_DENIED) {
      // Permission denied
      this.status = TRACKING_STATUS.ERROR;
      this.stop();
      this.notify();
    }
  }

  /**
   * Restarts the countdown after which a silent GPS marks the signal as lost.
   * @returns {void}
   */
  resetSignalLossTimer() {
    if (this.signalTimeoutTimer) {
      clearTimeout(this.signalTimeoutTimer);
    }
    this.signalTimeoutTimer = setTimeout(() => {
      if (this.status === TRACKING_STATUS.TRACKING) {
        this.status = TRACKING_STATUS.SIGNAL_LOST;
        this.notify();
      }
    }, this.options.signalLostTimeoutMs);
  }

  /**
   * Starts the one-second elapsed-time clock (counts only while starting or tracking).
   * @returns {void} Any previous clock is stopped first.
   */
  startTimer() {
    this.stopTimer();
    this.timerId = setInterval(() => {
      if (this.status === TRACKING_STATUS.TRACKING || this.status === TRACKING_STATUS.STARTING) {
        this.elapsedSeconds += 1;
        this.notify();
      }
    }, TICK_MS);
  }

  /**
   * Stops the elapsed-time clock.
   * @returns {void} Safe to call when not running.
   */
  stopTimer() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  /**
   * Pauses: the clock stops counting and fixes are ignored.
   * @returns {void} Only acts while starting or tracking.
   */
  pause() {
    if (this.status === TRACKING_STATUS.TRACKING || this.status === TRACKING_STATUS.STARTING) {
      this.status = TRACKING_STATUS.PAUSED;
      if (this.signalTimeoutTimer) clearTimeout(this.signalTimeoutTimer);
      this.notify();
    }
  }

  /**
   * Resumes a paused recording.
   * @returns {void} Only acts while paused.
   */
  resume() {
    if (this.status === TRACKING_STATUS.PAUSED) {
      this.status = TRACKING_STATUS.TRACKING;
      this.resetSignalLossTimer();
      this.notify();
    }
  }

  /**
   * Stops recording and releases the GPS watch and every timer; points are kept.
   * @returns {void} Keeps status ERROR if the stop was caused by an error.
   */
  stop() {
    this.clearWatch();
    this.stopTimer();
    if (this.signalTimeoutTimer) {
      clearTimeout(this.signalTimeoutTimer);
      this.signalTimeoutTimer = null;
    }
    if (this.status !== TRACKING_STATUS.ERROR) {
      this.status = TRACKING_STATUS.STOPPED;
    }
    this.notify();
  }

  /**
   * Cancels the browser's watchPosition.
   * @returns {void} Safe to call when nothing is being watched.
   */
  clearWatch() {
    if (this.watchId != null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
  }

  /**
   * Stops and discards the recording, returning to IDLE.
   * @returns {void}
   */
  reset() {
    this.stop();
    this.points = [];
    this.totalDistanceMetres = 0;
    this.elapsedSeconds = 0;
    this.lastFixTimestamp = 0;
    this.status = TRACKING_STATUS.IDLE;
    this.notify();
  }
}
