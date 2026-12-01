import { useState } from 'react';
import * as m from 'motion/react-m';
import usePresentationMotion from '../hooks/usePresentationMotion.js';

const PILLARS = [
  {
    code: '01',
    name: 'GPS Running',
    tag: 'LIVE TELEMETRY',
    metric: '1s FIX',
    metricLabel: 'ROUTE CADENCE',
    preview: '4:18 /km · 5.42 km · Elevation +64 m',
    desc: 'Foreground GPS tracking with continuous distance, live pace, splits and exact terrain path geometry.',
  },
  {
    code: '02',
    name: 'Territory Conquest',
    tag: 'H3-RES11 GRID',
    metric: '~50m HEX',
    metricLabel: 'CELL OWNERSHIP',
    preview: '15 Hexes Claimed · 4h Cooldown Shield',
    desc: 'Every valid run illuminates hexagonal zones in real time and locks ownership until rival cooldowns expire.',
  },
  {
    code: '03',
    name: 'Activities',
    tag: 'RUN HISTORY',
    metric: '100% SYNC',
    metricLabel: 'ROUTE REPLAY',
    preview: 'Last Run · +8 Captured · Verified GPS',
    desc: 'Inspect past runs, split telemetry, captured hex polygons and verified pace logs in one feed.',
  },
  {
    code: '04',
    name: 'Communities',
    tag: 'SQUAD OPS',
    metric: 'TEAM ZONES',
    metricLabel: 'CREW DEFENSE',
    preview: 'Apex Pacers · 312 Sector Hexes Held',
    desc: 'Build local running squads, coordinate turf defense runs and expand shared team territory.',
  },
  {
    code: '05',
    name: 'Challenges',
    tag: 'SECTOR BLITZ',
    metric: 'SEASONS',
    metricLabel: 'LIVE GOALS',
    preview: '7-Day Capture Streak · 4 / 5 Goals Cleared',
    desc: 'Enter distance sprints, capture streaks and seasonal turf campaigns built for competitive runners.',
  },
  {
    code: '06',
    name: 'Leaderboards',
    tag: 'CITY RANKING',
    metric: 'TOP 100',
    metricLabel: 'SEASON SCORE',
    preview: '#03 Metro Rank · 1,420 Defended Points',
    desc: 'Climb neighborhood and citywide rankings by defended hexes, capture velocity and run consistency.',
  },
];

export default function PlatformFeatures({ onExplore }) {
  const animate = usePresentationMotion();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const active = PILLARS[selectedIdx];

  return (
    <section
      id="platform-features"
      aria-labelledby="platform-features-title"
      style={{
        background: '#050705',
        color: '#FFFFFF',
        paddingBlock: 'clamp(72px, 9vw, 116px)',
        borderTop: '1px solid #162017',
      }}
    >
      <div style={{ width: 'min(100% - 32px, 1248px)', marginInline: 'auto' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            gap: 24,
            marginBottom: 32,
          }}
        >
          <div>
            <m.p
              className="eyebrow font-mono"
              initial={!animate ? false : { opacity: 0, y: 10 }}
              whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.05 }}
              transition={{ duration: 0.4 }}
              style={{
                color: '#B6FF00',
                fontSize: 12,
                letterSpacing: '0.16em',
                marginBottom: 12,
              }}
            >
              04 &nbsp; PLATFORM ECOSYSTEM
            </m.p>
            <m.h2
              id="platform-features-title"
              className="font-heading"
              initial={!animate ? false : { opacity: 0, y: 16 }}
              whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.05 }}
              transition={{ duration: 0.5 }}
              style={{
                fontSize: 'clamp(38px, 5vw, 66px)',
                lineHeight: 0.94,
                color: '#FFFFFF',
                margin: 0,
              }}
            >
              ENGINEERED FOR
              <br />
              COMPETITIVE CONQUEST.
            </m.h2>
          </div>

          <div
            className="font-mono"
            style={{
              display: 'flex',
              gap: 22,
              padding: '14px 20px',
              borderRadius: 10,
              background: '#0A100B',
              border: '1px solid #1E2C1F',
            }}
          >
            <div>
              <div style={{ fontSize: 10, color: '#9CA3AF', letterSpacing: '0.12em' }}>HEX GRID</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#B6FF00' }}>RES-11</div>
            </div>
            <div style={{ width: 1, background: '#1E2C1F' }} />
            <div>
              <div style={{ fontSize: 10, color: '#9CA3AF', letterSpacing: '0.12em' }}>CELL SPAN</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#FFFFFF' }}>~50 M</div>
            </div>
            <div style={{ width: 1, background: '#1E2C1F' }} />
            <div>
              <div style={{ fontSize: 10, color: '#9CA3AF', letterSpacing: '0.12em' }}>MODULES</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#FFFFFF' }}>06</div>
            </div>
          </div>
        </div>

        {/* Live Interactive Module Telemetry Readout Bar */}
        <div
          className="font-mono"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '12px 18px',
            marginBottom: 24,
            borderRadius: 8,
            background: 'linear-gradient(90deg, rgba(182, 255, 0, 0.12) 0%, #0A100B 65%)',
            border: '1px solid rgba(182, 255, 0, 0.3)',
            fontSize: 12,
          }}
        >
          <span style={{ color: '#B6FF00', fontWeight: 700, letterSpacing: '0.12em' }}>
            ACTIVE MODULE // {active.name.toUpperCase()}
          </span>
          <span style={{ color: '#FFFFFF' }}>{active.preview}</span>
        </div>

        {/* 6 Interactive 3D-Hover Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 18,
          }}
        >
          {PILLARS.map((item, idx) => {
            const isActive = selectedIdx === idx;
            return (
              <m.article
                key={item.code}
                initial={!animate ? false : { opacity: 0, y: 18 }}
                whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.05 }}
                transition={{ duration: 0.42, delay: idx * 0.05 }}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => onExplore?.()}
                style={{
                  position: 'relative',
                  padding: '24px 22px',
                  borderRadius: 12,
                  background: isActive
                    ? 'linear-gradient(155deg, rgba(182, 255, 0, 0.11) 0%, #0A100B 62%)'
                    : '#0A100B',
                  border: isActive ? '1px solid #B6FF00' : '1px solid #1B271C',
                  transform: isActive ? 'perspective(900px) translateY(-4px) rotateX(1.5deg)' : 'none',
                  boxShadow: isActive
                    ? '0 18px 40px rgba(0, 0, 0, 0.65), 0 0 24px rgba(182, 255, 0, 0.16)'
                    : '0 10px 28px rgba(0, 0, 0, 0.45)',
                  transition: 'all 220ms ease',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 16,
                }}
              >
                <div>
                  <div
                    className="font-mono"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11,
                      letterSpacing: '0.14em',
                      color: '#B6FF00',
                      marginBottom: 14,
                    }}
                  >
                    <span>{item.code} // {item.tag}</span>
                    <span style={{ color: '#9CA3AF' }}>{item.metric}</span>
                  </div>
                  <h3 className="font-heading" style={{ fontSize: 26, color: '#FFFFFF', margin: 0 }}>
                    {item.name}
                  </h3>
                  <p style={{ marginTop: 10, marginBottom: 0, fontSize: 14, lineHeight: 1.5, color: '#9CA3AF' }}>
                    {item.desc}
                  </p>
                </div>

                <div
                  className="font-mono"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingTop: 12,
                    borderTop: '1px solid #182319',
                    fontSize: 11,
                    letterSpacing: '0.12em',
                    color: isActive ? '#B6FF00' : '#9CA3AF',
                  }}
                >
                  <span>{item.metricLabel}</span>
                  <span aria-hidden="true">→</span>
                </div>
              </m.article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
