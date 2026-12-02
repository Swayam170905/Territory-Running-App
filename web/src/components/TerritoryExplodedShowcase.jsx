import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import * as THREE from 'three';
import { buildTerritoryScene } from './territory3d/territorySceneBuilder.js';

export const STORY_STAGES = [
  {
    id: 'assembled',
    range: [0, 0.15],
    targetProgress: 0.06,
    index: '01',
    tag: 'ASSEMBLED SYSTEM',
    title: 'YOUR CITY. YOUR TERRITORY.',
    copy: 'Every run is an opportunity to claim new ground.',
    activeLayers: ['TERRAIN', 'H3 HEXES', 'GPS ROUTE'],
  },
  {
    id: 'separation',
    range: [0.15, 0.3],
    targetProgress: 0.24,
    index: '02',
    tag: 'TERRITORY REVEAL',
    title: 'EVERY STEP CLAIMS GROUND.',
    copy: 'Your GPS route determines which territories you conquer.',
    activeLayers: ['H3 HEXES', 'GPS ROUTE', 'CHECKPOINTS'],
  },
  {
    id: 'engineering',
    range: [0.3, 0.55],
    targetProgress: 0.44,
    index: '03',
    tag: 'ENGINEERING REVEAL',
    title: 'POWERED BY MOVEMENT.',
    copy: 'Real-world routes. Dynamic territory ownership. Competitive running.',
    activeLayers: ['TERRAIN', 'H3 HEXES', 'OWNERSHIP', 'GPS ROUTE', 'CHECKPOINTS', 'DATA HUD'],
  },
  {
    id: 'exploded',
    range: [0.55, 0.75],
    targetProgress: 0.65,
    index: '04',
    tag: 'EXPLODED ARCHITECTURE',
    title: 'THE BATTLEFIELD IS YOURS.',
    copy: 'Explore the technology behind every territory.',
    activeLayers: ['TOPOGRAPHY', 'HEX MATRIX', 'CONQUEST CELLS', 'TRAJECTORY', 'BEACONS', 'TELEMETRY'],
  },
  {
    id: 'reassembly',
    range: [0.75, 1.0],
    targetProgress: 0.96,
    index: '05',
    tag: 'SYSTEM LOCKED',
    title: 'RUN IT. CLAIM IT. DEFEND IT.',
    copy: 'All telemetry layers synchronized. Ready for your next run.',
    cta: 'EXPLORE THE PLATFORM',
    activeLayers: ['SYNCED', 'H3-RES11 READY'],
  },
];

export function stageIndexForProgress(progress) {
  const p = Math.max(0, Math.min(1, progress));
  for (let i = STORY_STAGES.length - 1; i >= 0; i--) {
    if (p >= STORY_STAGES[i].range[0]) return i;
  }
  return 0;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export default function TerritoryExplodedShowcase({ onExplore }) {
  const sectionRef = useRef(null);
  const stageViewportRef = useRef(null);
  const canvasRef = useRef(null);
  const reducedMotion = useReducedMotion();

  const targetProgressRef = useRef(0);
  const currentProgressRef = useRef(0);
  const activeStageRef = useRef(0);
  const isVisibleRef = useRef(true);
  const tabVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden);

  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [displayProgress, setDisplayProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [webglReady, setWebglReady] = useState(true);

  const activeStage = STORY_STAGES[activeStageIdx] || STORY_STAGES[0];

  const handleStageSelect = useCallback(
    (idx) => {
      const stage = STORY_STAGES[idx];
      if (!stage) return;
      const section = sectionRef.current;
      if (section && typeof window !== 'undefined') {
        const scrollable = Math.max(1, section.offsetHeight - window.innerHeight);
        const sectionTop = window.scrollY + section.getBoundingClientRect().top;
        const targetScrollY = sectionTop + stage.targetProgress * scrollable;
        window.scrollTo({
          top: targetScrollY,
          behavior: reducedMotion ? 'auto' : 'smooth',
        });
      }
      targetProgressRef.current = stage.targetProgress;
      if (reducedMotion) {
        currentProgressRef.current = stage.targetProgress;
        setDisplayProgress(stage.targetProgress);
      }
      activeStageRef.current = idx;
      setActiveStageIdx(idx);
    },
    [reducedMotion]
  );

  // Scroll listener -> writes continuous normalized progress (0..1) into targetProgressRef
  useEffect(() => {
    const updateScrollTarget = () => {
      const el = sectionRef.current;
      if (!el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const scrollable = Math.max(1, el.offsetHeight - window.innerHeight);
      const raw = clamp(-rect.top / scrollable, 0, 1);
      targetProgressRef.current = raw;

      const nextStage = stageIndexForProgress(raw);
      if (nextStage !== activeStageRef.current) {
        activeStageRef.current = nextStage;
        setActiveStageIdx(nextStage);
      }
      if (reducedMotion) {
        currentProgressRef.current = raw;
        setDisplayProgress(raw);
      }
    };

    updateScrollTarget();
    window.addEventListener('scroll', updateScrollTarget, { passive: true });
    window.addEventListener('resize', updateScrollTarget, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateScrollTarget);
      window.removeEventListener('resize', updateScrollTarget);
    };
  }, [reducedMotion]);

  // Three.js WebGL initialization + smooth animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const viewport = stageViewportRef.current;
    if (!canvas || !viewport) return undefined;

    let renderer = null;
    let sceneApi = null;
    let rafId = 0;
    let disposed = false;

    const mobileCheck = () => viewport.clientWidth < 768;

    function init() {
      if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
        setWebglReady(false);
        return;
      }
      if (disposed) return;

      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
        });
      } catch {
        setWebglReady(false);
        return;
      }

      if (!renderer || !renderer.getContext()) {
        setWebglReady(false);
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      const initialMobile = mobileCheck();
      setIsMobile(initialMobile);

      sceneApi = buildTerritoryScene(renderer, initialMobile);
      sceneApi.resize(viewport.clientWidth || 1200, viewport.clientHeight || 800, initialMobile);

      let lastTime = performance.now();
      let elapsed = 0;
      let lastHudUpdate = 0;

      const renderFrame = (now) => {
        if (disposed) return;
        rafId = window.requestAnimationFrame(renderFrame);

        if (!isVisibleRef.current || !tabVisibleRef.current) {
          lastTime = now;
          return;
        }

        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;
        if (!reducedMotion) elapsed += dt;

        const target = targetProgressRef.current;
        const prev = currentProgressRef.current;
        const damping = reducedMotion ? 1 : 1 - Math.exp(-7.5 * dt);
        const next = prev + (target - prev) * damping;
        currentProgressRef.current = Math.abs(target - next) < 0.0005 ? target : next;

        if (now - lastHudUpdate > 48) {
          lastHudUpdate = now;
          setDisplayProgress(currentProgressRef.current);
        }

        sceneApi.update(currentProgressRef.current, elapsed, {
          reducedMotion: Boolean(reducedMotion),
          mobile: mobileCheck(),
        });
        renderer.render(sceneApi.scene, sceneApi.camera);
      };

      // Render first frame immediately
      sceneApi.update(currentProgressRef.current, 0, {
        reducedMotion: Boolean(reducedMotion),
        mobile: initialMobile,
      });
      renderer.render(sceneApi.scene, sceneApi.camera);
      rafId = window.requestAnimationFrame(renderFrame);
    }

    init();

    const resizeObserver =
      typeof window.ResizeObserver === 'function'
        ? new window.ResizeObserver(() => {
            if (!viewport) return;
            const m = mobileCheck();
            setIsMobile(m);
            if (sceneApi) {
              sceneApi.resize(viewport.clientWidth, viewport.clientHeight, m);
              if (renderer) renderer.render(sceneApi.scene, sceneApi.camera);
            }
          })
        : null;
    if (resizeObserver) resizeObserver.observe(viewport);

    const intersectionObserver =
      typeof window.IntersectionObserver === 'function'
        ? new window.IntersectionObserver(
            ([entry]) => {
              isVisibleRef.current = Boolean(entry?.isIntersecting);
            },
            { rootMargin: '120px 0px' }
          )
        : null;
    if (intersectionObserver && sectionRef.current) {
      intersectionObserver.observe(sectionRef.current);
    }

    const onVisibilityChange = () => {
      tabVisibleRef.current = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      if (intersectionObserver) intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (sceneApi) sceneApi.dispose();
      if (renderer) renderer.dispose();
    };
  }, [reducedMotion]);

  const progressPct = useMemo(() => Math.round(displayProgress * 100), [displayProgress]);

  return (
    <section
      id="territory-3d-showcase"
      ref={sectionRef}
      aria-labelledby="showcase-stage-title"
      style={{
        position: 'relative',
        height: isMobile ? '235vh' : '265vh',
        background: '#050705',
        color: '#ffffff',
        borderTop: '1px solid #162017',
        borderBottom: '1px solid #162017',
      }}
    >
      {/* Sticky Pinned 100vh Stage */}
      <div
        ref={stageViewportRef}
        style={{
          position: 'sticky',
          top: 0,
          height: '100vh',
          minHeight: 560,
          width: '100%',
          overflow: 'hidden',
          background:
            'radial-gradient(circle at 58% 46%, #0A100B 0%, #050705 68%)',
        }}
      >
        {/* Real-Time Three.js WebGL Canvas */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: webglReady ? 'block' : 'none',
            pointerEvents: 'none',
          }}
        />

        {/* Graceful Fallback if WebGL is unavailable (e.g., headless tests or disabled GPU) */}
        {!webglReady && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: 0.32,
              pointerEvents: 'none',
            }}
          >
            <svg viewBox="0 0 600 400" width="600" height="400" fill="none">
              <polygon
                points="300,40 500,145 500,255 300,360 100,255 100,145"
                stroke="#B6FF00"
                strokeWidth="1.5"
                strokeDasharray="4 6"
              />
              <polygon
                points="300,85 450,165 450,235 300,315 150,235 150,165"
                stroke="#B6FF00"
                strokeWidth="2"
              />
              <path d="M160 230 Q260 140 310 195 T445 160" stroke="#B6FF00" strokeWidth="3" />
            </svg>
          </div>
        )}

        {/* Cinematic Gradient Framing Scrim for Editorial Readability */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            background: isMobile
              ? 'linear-gradient(180deg, rgba(5,7,5,0.72) 0%, rgba(5,7,5,0.08) 32%, rgba(5,7,5,0.18) 60%, rgba(5,7,5,0.94) 100%)'
              : 'linear-gradient(90deg, rgba(5,7,5,0.88) 0%, rgba(5,7,5,0.48) 38%, rgba(5,7,5,0.05) 68%, rgba(5,7,5,0.55) 100%)',
            pointerEvents: 'none',
          }}
        />

        {/* Top Technical Telemetry Bar */}
        <div
          style={{
            position: 'absolute',
            top: isMobile ? 74 : 88,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(100% - 32px, 1248px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            zIndex: 10,
            pointerEvents: 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#B6FF00',
                boxShadow: '0 0 12px #B6FF00',
                display: 'inline-block',
              }}
            />
            <span
              className="font-mono"
              style={{
                fontSize: isMobile ? 11 : 12,
                letterSpacing: '0.14em',
                color: '#B6FF00',
                textTransform: 'uppercase',
              }}
            >
              TERRITORY ENGINE // H3-RES11
            </span>
          </div>

          <span
            className="font-mono"
            style={{
              fontSize: isMobile ? 11 : 12,
              letterSpacing: '0.12em',
              color: '#9CA3AF',
            }}
          >
            STAGE {activeStage.index} / 05 · {String(progressPct).padStart(2, '0')}%
          </span>
        </div>

        {/* Main Content & Stage Scrubber Container */}
        <div
          style={{
            position: 'relative',
            zIndex: 10,
            width: 'min(100% - 32px, 1248px)',
            height: '100%',
            marginInline: 'auto',
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            alignItems: isMobile ? 'stretch' : 'flex-end',
            justifyContent: isMobile ? 'flex-end' : 'space-between',
            paddingBottom: isMobile ? 24 : 56,
            paddingTop: isMobile ? 112 : 120,
            pointerEvents: 'none',
          }}
        >
          {/* Left / Bottom Editorial Storytelling Card */}
          <div
            style={{
              maxWidth: isMobile ? '100%' : 500,
              background: isMobile ? 'rgba(10, 16, 11, 0.86)' : 'rgba(10, 16, 11, 0.72)',
              border: '1px solid rgba(182, 255, 0, 0.22)',
              borderRadius: 12,
              padding: isMobile ? '18px 18px 20px' : '28px 30px',
              backdropFilter: 'blur(14px)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.72)',
              pointerEvents: 'auto',
            }}
          >
            <div
              className="font-mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.16em',
                color: '#B6FF00',
                background: 'rgba(182, 255, 0, 0.1)',
                border: '1px solid rgba(182, 255, 0, 0.28)',
                padding: '4px 10px',
                borderRadius: 4,
                marginBottom: isMobile ? 10 : 14,
              }}
            >
              <span>{activeStage.index}</span>
              <span>·</span>
              <span>{activeStage.tag}</span>
            </div>

            <h2
              id="showcase-stage-title"
              className="font-heading"
              style={{
                fontSize: isMobile ? 'clamp(28px, 7.5vw, 38px)' : 'clamp(38px, 3.8vw, 56px)',
                fontWeight: 800,
                lineHeight: 0.96,
                letterSpacing: '-0.02em',
                color: '#FFFFFF',
                margin: 0,
              }}
            >
              {activeStage.title}
            </h2>

            <p
              style={{
                marginTop: isMobile ? 8 : 14,
                marginBottom: 0,
                fontSize: isMobile ? 14 : 17,
                lineHeight: 1.5,
                color: '#9CA3AF',
                maxWidth: '42ch',
              }}
            >
              {activeStage.copy}
            </p>

            {/* Layer Indicators */}
            <div
              aria-label="Visible 3D architecture layers"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                marginTop: isMobile ? 12 : 18,
              }}
            >
              {activeStage.activeLayers.map((layer) => (
                <span
                  key={layer}
                  className="font-mono"
                  style={{
                    fontSize: 10,
                    letterSpacing: '0.1em',
                    padding: '3px 8px',
                    borderRadius: 4,
                    background: '#050705',
                    border: '1px solid #1E2C1F',
                    color: '#E5E7EB',
                  }}
                >
                  {layer}
                </span>
              ))}
            </div>

            {/* Final Stage CTA */}
            {activeStage.cta && (
              <div style={{ marginTop: isMobile ? 14 : 20 }}>
                <button
                  type="button"
                  onClick={() => onExplore?.()}
                  className="font-heading"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: isMobile ? '11px 18px' : '13px 24px',
                    borderRadius: 6,
                    background: '#B6FF00',
                    color: '#050705',
                    border: '1px solid #B6FF00',
                    fontSize: isMobile ? 14 : 15,
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    boxShadow: '0 0 24px rgba(182, 255, 0, 0.38)',
                  }}
                >
                  {activeStage.cta}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </div>

          {/* Right / Bottom Stage Progress & Interactive Scrubber */}
          <div
            role="group"
            aria-label="3D animation stages"
            style={{
              display: 'flex',
              flexDirection: isMobile ? 'row' : 'column',
              alignItems: isMobile ? 'center' : 'flex-end',
              justifyContent: isMobile ? 'space-between' : 'flex-end',
              gap: isMobile ? 8 : 10,
              marginTop: isMobile ? 12 : 0,
              pointerEvents: 'auto',
            }}
          >
            {STORY_STAGES.map((stage, idx) => {
              const isCurrent = idx === activeStageIdx;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => handleStageSelect(idx)}
                  aria-label={`Jump to stage ${stage.index}: ${stage.tag}`}
                  aria-pressed={isCurrent}
                  className="font-mono"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: isMobile ? '6px 10px' : '7px 12px',
                    borderRadius: 6,
                    background: isCurrent ? 'rgba(182, 255, 0, 0.14)' : 'rgba(10, 16, 11, 0.72)',
                    border: isCurrent
                      ? '1px solid #B6FF00'
                      : '1px solid rgba(255, 255, 255, 0.1)',
                    color: isCurrent ? '#B6FF00' : '#9CA3AF',
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.1em',
                    transition: 'all 180ms ease',
                  }}
                >
                  <span>{stage.index}</span>
                  {!isMobile && (
                    <span style={{ color: isCurrent ? '#FFFFFF' : '#9CA3AF', fontSize: 10 }}>
                      {stage.tag}
                    </span>
                  )}
                </button>
              );
            })}

            {!isMobile && (
              <div
                aria-hidden="true"
                style={{
                  width: 168,
                  height: 3,
                  borderRadius: 999,
                  background: 'rgba(255, 255, 255, 0.12)',
                  overflow: 'hidden',
                  marginTop: 6,
                }}
              >
                <div
                  style={{
                    width: `${progressPct}%`,
                    height: '100%',
                    background: '#B6FF00',
                    boxShadow: '0 0 10px #B6FF00',
                    transition: reducedMotion ? 'none' : 'width 80ms linear',
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
