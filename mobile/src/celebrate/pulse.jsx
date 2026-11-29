// Live overtake pulse (lazy chunk): when the live-loss banner fires on the Run screen, a small hex mini-map
// shows the lost cell, which pulses in Ember for PULSE_MS, and one short "thwump" haptic plays. Never a sound.
// Reduced motion: the cell is Ember with no pulse (and haptics.js stays silent).
import { useEffect, useMemo, useState } from 'react';
import { haptic, prefersReducedMotion } from '../ui/index.jsx';
import { miniMap } from './geo.js';
import './pulse.css';

export const PULSE_MS = 1200;

export default function OvertakePulse({ cell, duration = PULSE_MS }) {
  const view = useMemo(() => miniMap(cell), [cell]), [pulsing, setPulsing] = useState(() => !prefersReducedMotion());
  useEffect(() => {
    haptic('thwump');
    if (!pulsing) return undefined;
    const t = setTimeout(() => setPulsing(false), duration);
    return () => clearTimeout(t);
    // Runs once per banner: the parent remounts this component (key) for every new banner.
  }, []);
  if (!view) return null;
  const [lost, ...around] = view.hexes;
  return <svg className={`overtake-map${pulsing ? ' is-pulsing' : ''}`} viewBox={`0 0 ${view.width} ${view.height}`} role="img" aria-label="Mini-map: the hex you just lost is marked" style={{ '--pulse-ms': `${duration}ms` }}>
    {around.map(h => <polygon key={h.cell} className="overtake-cell" points={h.points}/>)}
    <polygon className="overtake-lost" points={lost.points}/>
  </svg>;
}
