import * as m from 'motion/react-m';
import usePresentationMotion from '../hooks/usePresentationMotion.js';

const HEADLINE_LINES = ['YOUR CITY.', 'YOUR TERRITORY.', 'YOUR LEGACY.'];

export default function FinalCtaSection({ onStart }) {
  const animate = usePresentationMotion();

  return (
    <section
      id="final-cta"
      aria-labelledby="final-cta-title"
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: 'radial-gradient(circle at 50% 50%, #0A100B 0%, #050705 72%)',
        color: '#FFFFFF',
        paddingBlock: 'clamp(88px, 11vw, 148px)',
        borderTop: '1px solid #162017',
      }}
    >
      {/* Floating Concentric Hexagons + Animated GPS Route Path */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 420"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0.34,
          pointerEvents: 'none',
        }}
      >
        <g fill="none" stroke="#B6FF00" strokeWidth="1">
          <polygon points="400,20 570,115 570,305 400,400 230,305 230,115" strokeOpacity="0.25" />
          <polygon points="400,65 530,138 530,282 400,355 270,282 270,138" strokeOpacity="0.45" strokeDasharray="6 8" />
          <polygon points="400,115 488,164 488,256 400,305 312,256 312,164" strokeOpacity="0.65" />
          <polygon points="110,90 142,108 142,144 110,162 78,144 78,108" strokeOpacity="0.35" />
          <polygon points="690,260 722,278 722,314 690,332 658,314 658,278" strokeOpacity="0.35" />
        </g>
        <m.path
          d="M 40,340 Q 210,210 390,220 T 760,95"
          fill="none"
          stroke="#B6FF00"
          strokeWidth="2.5"
          strokeOpacity="0.7"
          initial={!animate ? false : { pathLength: 0 }}
          whileInView={!animate ? undefined : { pathLength: 1 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 1.2 }}
        />
      </svg>

      <div
        style={{
          position: 'relative',
          zIndex: 2,
          width: 'min(100% - 32px, 960px)',
          marginInline: 'auto',
          textAlign: 'center',
        }}
      >
        <m.p
          className="font-mono"
          initial={!animate ? false : { opacity: 0, y: 10 }}
          whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.4 }}
          style={{
            fontSize: 12,
            letterSpacing: '0.18em',
            color: '#B6FF00',
            marginBottom: 18,
          }}
        >
          READY TO DEPLOY
        </m.p>

        <h2
          id="final-cta-title"
          aria-label="YOUR CITY. YOUR TERRITORY. YOUR LEGACY."
          className="font-heading"
          style={{
            fontSize: 'clamp(42px, 6.2vw, 82px)',
            lineHeight: 0.94,
            letterSpacing: '-0.02em',
            color: '#FFFFFF',
            margin: 0,
          }}
        >
          {HEADLINE_LINES.map((line, i) => (
            <m.span
              key={line}
              aria-hidden="true"
              initial={!animate ? false : { opacity: 0, y: 20 }}
              whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.45, delay: i * 0.1 }}
              style={{
                display: 'block',
                color: i === 2 ? '#B6FF00' : '#FFFFFF',
                textShadow: i === 2 ? '0 0 28px rgba(182, 255, 0, 0.42)' : 'none',
              }}
            >
              {line}
            </m.span>
          ))}
        </h2>

        <m.div
          initial={!animate ? false : { opacity: 0, y: 14 }}
          whileInView={!animate ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.45, delay: 0.3 }}
          style={{ marginTop: 34 }}
        >
          <button
            type="button"
            onClick={() => onStart?.()}
            className="font-heading"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              padding: '16px 34px',
              borderRadius: 6,
              background: '#B6FF00',
              color: '#050705',
              border: '1px solid #B6FF00',
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              boxShadow: '0 0 32px rgba(182, 255, 0, 0.42)',
            }}
          >
            START CONQUERING →
          </button>
        </m.div>
      </div>
    </section>
  );
}
