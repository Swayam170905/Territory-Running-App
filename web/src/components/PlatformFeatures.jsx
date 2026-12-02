import { useState } from 'react';
import * as m from 'motion/react-m';
import usePresentationMotion from '../hooks/usePresentationMotion.js';

const PILLARS = [
  {
    code: '01',
    name: 'GPS Running',
    tag: 'LIVE TELEMETRY',
    metric: '1s FIX',
    preview: '4:18 /km · 5.42 km · +64 m',
    desc: 'Continuous 1s route tracking with live pace, splits and altitude.',
  },
  {
    code: '02',
    name: 'Territory Conquest',
    tag: 'H3-RES11',
    metric: '~50M HEX',
    preview: '15 Hexes Claimed · 4h Shield',
    desc: 'Claim hexagonal turf cells in real time until rival cooldowns expire.',
  },
  {
    code: '03',
    name: 'Activities',
    tag: 'RUN LOGS',
    metric: '100% SYNC',
    preview: 'Last Run · +8 Captured · Verified',
    desc: 'Inspect route replays, pace splits and captured hex ownership.',
  },
  {
    code: '04',
    name: 'Communities',
    tag: 'SQUAD OPS',
    metric: 'TEAM ZONES',
    preview: 'Apex Pacers · 312 Hexes Held',
    desc: 'Form local running crews to coordinate sector runs and shared defense.',
  },
  {
    code: '05',
    name: 'Challenges',
    tag: 'SECTOR BLITZ',
    metric: 'SEASONS',
    preview: '7-Day Streak · 4 / 5 Cleared',
    desc: 'Compete in seasonal distance sprints and capture-streak objectives.',
  },
  {
    code: '06',
    name: 'Leaderboards',
    tag: 'RANKINGS',
    metric: 'TOP 100',
    preview: '#03 Metro Rank · 1,420 Pts',
    desc: 'Climb citywide tables by defended cells and conquest consistency.',
  },
];

function PillarIcon({ code, active }) {
  const stroke = active ? '#B6FF00' : '#9CA3AF';
  const paths = {
    '01': 'M4 17l5-5 4 3 7-8M16 7h4v4',
    '02': 'M12 3l7.5 4.3v8.6L12 20.2l-7.5-4.3V7.3L12 3z',
    '03': 'M4 15h3l2.5-6 3.5 9 2.5-5H20',
    '04': 'M12 3l7 3v5c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z',
    '05': 'M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4M15 5l4-1-1 4',
    '06': 'M5 17h14M6 14l2-7 4 4 4-4 2 7',
  };
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={paths[code]}
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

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
        paddingBlock: 'clamp(64px, 8vw, 104px)',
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
                marginBottom: 10,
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
                fontSize: 'clamp(36px, 4.8vw, 62px)',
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
              flexDirection: 'column',
              gap: 4,
              padding: '12px 16px',
              borderRadius: 10,
              background: 'linear-gradient(135deg, rgba(182, 255, 0, 0.08) 0%, #0A100B 72%)',
              border: '1px solid rgba(182, 255, 0, 0.25)',
              minWidth: 260,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 10, letterSpacing: '0.14em', color: '#B6FF00' }}>
              <span>MODULE {active.code} // {active.name.toUpperCase()}</span>
              <span style={{ color: '#9CA3AF' }}>06 MODULES</span>
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#FFFFFF' }}>
              {active.preview}
            </div>
          </div>
        </div>

        {/* Clean Responsive 3x2 / 2x3 / 1x6 Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: 20,
          }}
        >
          {PILLARS.map((item, idx) => {
            const isActive = selectedIdx === idx;
            return (
              <m.article
                key={item.code}
                initial={!animate ? false : { opacity: 0, y: 16 }}
                whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.05 }}
                transition={{ duration: 0.38, delay: idx * 0.04 }}
                onMouseEnter={() => setSelectedIdx(idx)}
                onFocus={() => setSelectedIdx(idx)}
                onClick={() => onExplore?.()}
                style={{
                  position: 'relative',
                  padding: '24px 24px 20px',
                  borderRadius: 12,
                  background: isActive
                    ? 'linear-gradient(155deg, rgba(182, 255, 0, 0.09) 0%, #0A100B 68%)'
                    : '#0A100B',
                  border: isActive ? '1px solid rgba(182, 255, 0, 0.85)' : '1px solid #1B271C',
                  transform: isActive ? 'translateY(-3px)' : 'none',
                  boxShadow: isActive
                    ? '0 16px 34px rgba(0, 0, 0, 0.6), 0 0 22px rgba(182, 255, 0, 0.14)'
                    : '0 8px 22px rgba(0, 0, 0, 0.36)',
                  transition: 'transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease, background 180ms ease',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 18,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 16,
                    }}
                  >
                    <span
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 8,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: isActive ? 'rgba(182, 255, 0, 0.14)' : '#050705',
                        border: isActive ? '1px solid rgba(182, 255, 0, 0.5)' : '1px solid #1E2C1F',
                      }}
                    >
                      <PillarIcon code={item.code} active={isActive} />
                    </span>

                    <span
                      className="font-mono"
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: '0.14em',
                        padding: '4px 9px',
                        borderRadius: 4,
                        background: isActive ? 'rgba(182, 255, 0, 0.12)' : '#050705',
                        border: isActive ? '1px solid rgba(182, 255, 0, 0.36)' : '1px solid #1B271C',
                        color: isActive ? '#B6FF00' : '#9CA3AF',
                      }}
                    >
                      {item.code} · {item.metric}
                    </span>
                  </div>

                  <h3
                    className="font-heading"
                    style={{
                      fontSize: 24,
                      lineHeight: 1.05,
                      color: '#FFFFFF',
                      margin: 0,
                    }}
                  >
                    {item.name}
                  </h3>
                  <p
                    style={{
                      marginTop: 8,
                      marginBottom: 0,
                      fontSize: 14,
                      lineHeight: 1.5,
                      color: '#9CA3AF',
                    }}
                  >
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
                    borderTop: '1px solid #162017',
                    fontSize: 11,
                    letterSpacing: '0.1em',
                    color: isActive ? '#B6FF00' : '#6E7A70',
                  }}
                >
                  <span>{item.tag}</span>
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
