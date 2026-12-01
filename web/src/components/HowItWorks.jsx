import { lazy, Suspense, useState } from 'react';
import * as m from 'motion/react-m';
import { hexPoints } from './Logo.jsx';
import usePresentationMotion from '../hooks/usePresentationMotion.js';

const AnimatedOutline = lazy(() =>
  import('../motion-features.js').then((module) => ({ default: module.StepOutline }))
);
function StaticOutline() {
  return <polygon points={hexPoints} fill="none" stroke="currentColor" strokeWidth="1" />;
}

const how = [
  [
    'Run',
    'Record a GPS run through your local streets.',
    '01 // RECORD',
    'Continuous 1s GPS location fixes map every stride and turn.',
  ],
  [
    'Claim',
    'Each hex your valid run passes through becomes yours. The route determines which cells you claim.',
    '02 // CONQUER',
    'Resolution-11 hexagons lock to your profile with neon-lime ownership.',
  ],
  [
    'Defend',
    'After a cooldown, another runner can claim those streets. Run through those hexes again to reclaim them.',
    '03 // HOLD',
    'Re-run sectors before cooldown expiration to reinforce territory.',
  ],
];

export default function HowItWorks() {
  const animate = usePresentationMotion();
  const [activeStep, setActiveStep] = useState(0);

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-title"
      style={{
        background: 'linear-gradient(180deg, #050705 0%, #0A100B 100%)',
        borderTop: '1px solid #162017',
        paddingBlock: 'clamp(72px, 8vw, 112px)',
      }}
    >
      <div className="container grid-12" style={{ alignItems: 'center', rowGap: 36 }}>
        <div className="section-intro">
          <m.p
            className="eyebrow font-mono"
            initial={!animate ? false : { opacity: 0, y: 10 }}
            whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.05 }}
            transition={{ duration: 0.4 }}
            style={{ color: '#B6FF00', letterSpacing: '0.16em' }}
          >
            02 &nbsp; HOW TERRITORY WORKS
          </m.p>

          <m.h2
            id="how-title"
            initial={!animate ? false : { opacity: 0, y: 18 }}
            whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.05 }}
            transition={{ duration: 0.5, delay: 0.06 }}
          >
            HOW TERRITORY
            <br />
            WORKS.
          </m.h2>

          {/* Interactive RUN -> CLAIM -> DEFEND Flow Indicator */}
          <div
            className="font-mono"
            role="group"
            aria-label="Territory cycle steps"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
              marginTop: 18,
              padding: '6px',
              borderRadius: 8,
              background: '#050705',
              border: '1px solid #1E2C1F',
            }}
          >
            {how.map(([title], i) => {
              const active = i === activeStep;
              return (
                <button
                  key={title}
                  type="button"
                  onClick={() => setActiveStep(i)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 6,
                    border: active ? '1px solid #B6FF00' : '1px solid transparent',
                    background: active ? 'rgba(182, 255, 0, 0.14)' : 'transparent',
                    color: active ? '#B6FF00' : '#9CA3AF',
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: '0.14em',
                    textTransform: 'uppercase',
                  }}
                >
                  {title}
                  {i < how.length - 1 ? ' →' : ''}
                </button>
              );
            })}
          </div>

          <p>Run tracking and territory claiming are in development.</p>
          <p className="hex-size">Each hex represents an area about 50 m across.</p>

          {/* Animated GPS Hex Progression Graphic */}
          <div
            aria-hidden="true"
            style={{
              marginTop: 22,
              padding: '14px 16px',
              borderRadius: 10,
              background: '#050705',
              border: '1px solid #1A261B',
              maxWidth: 340,
            }}
          >
            <svg viewBox="0 0 280 56" width="100%" height="52" fill="none">
              <path d="M26 28 H254" stroke="#1E2C1F" strokeWidth="2" strokeDasharray="4 4" />
              <m.path
                d="M26 28 H254"
                stroke="#B6FF00"
                strokeWidth="2.5"
                initial={!animate ? false : { pathLength: 0 }}
                animate={{ pathLength: (activeStep + 1) / 3 }}
                transition={{ duration: 0.45 }}
              />
              {[26, 140, 254].map((cx, i) => (
                <g key={cx} transform={`translate(${cx} 28)`}>
                  <polygon
                    points="0,-16 14,-8 14,8 0,16 -14,8 -14,-8"
                    fill={i <= activeStep ? '#B6FF00' : '#0A100B'}
                    fillOpacity={i <= activeStep ? 0.22 : 1}
                    stroke={i <= activeStep ? '#B6FF00' : '#263628'}
                    strokeWidth="1.5"
                  />
                  <circle r="3.5" fill={i <= activeStep ? '#B6FF00' : '#4B5563'} />
                </g>
              ))}
            </svg>
            <div
              className="font-mono"
              style={{ fontSize: 11, color: '#9CA3AF', marginTop: 4 }}
            >
              {how[activeStep][3]}
            </div>
          </div>
        </div>

        <div className="how-list">
          <ol style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {how.map(([title, copy, tag], i) => {
              const active = i === activeStep;
              return (
                <m.li
                  key={title}
                  initial={!animate ? false : { opacity: 0, x: 20 }}
                  whileInView={!animate ? undefined : { opacity: 1, x: 0 }}
                  viewport={{ once: true, amount: 0.05 }}
                  transition={{ duration: 0.45, delay: i * 0.09 }}
                  onMouseEnter={() => setActiveStep(i)}
                  style={{
                    padding: '22px 24px',
                    borderRadius: 12,
                    background: active ? 'rgba(182, 255, 0, 0.07)' : '#050705',
                    border: active ? '1px solid #B6FF00' : '1px solid #1B271C',
                    boxShadow: active ? '0 0 28px rgba(182, 255, 0, 0.14)' : 'none',
                    transition: 'all 220ms ease',
                  }}
                >
                  <span className="step-hex" aria-hidden="true">
                    <svg viewBox="-32 -32 64 64">
                      {animate ? (
                        <Suspense fallback={<StaticOutline />}>
                          <AnimatedOutline />
                        </Suspense>
                      ) : (
                        <StaticOutline />
                      )}
                    </svg>
                    <span>{String(i + 1).padStart(2, '0')}</span>
                  </span>
                  <div>
                    <span
                      className="font-mono"
                      style={{
                        display: 'block',
                        fontSize: 10,
                        letterSpacing: '0.14em',
                        color: '#B6FF00',
                        marginBottom: 4,
                      }}
                    >
                      {tag}
                    </span>
                    <h3 style={{ color: '#FFFFFF' }}>{title}</h3>
                    <p style={{ color: '#9CA3AF' }}>{copy}</p>
                  </div>
                </m.li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}
