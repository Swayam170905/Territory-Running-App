import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildHeroRunnerScene } from './heroRunnerSceneBuilder.js';

export default function HeroRunnerCanvas({
  targetProgressRef,
  reducedMotion = false,
  isMobile = false,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const currentProgressRef = useRef(0);
  const pointerRef = useRef({ x: 0, y: 0 });
  const isVisibleRef = useRef(true);
  const tabVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden);
  const [webglReady, setWebglReady] = useState(true);
  const [modelLoaded, setModelLoaded] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      setWebglReady(false);
      return undefined;
    }

    let renderer = null;
    let sceneApi = null;
    let rafId = 0;
    let disposed = false;

    const mobileCheck = () =>
      typeof window !== 'undefined' ? window.innerWidth < 768 : isMobile;

    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return undefined;
    }

    if (!renderer || !renderer.getContext()) {
      setWebglReady(false);
      return undefined;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initMobile = mobileCheck();
    sceneApi = buildHeroRunnerScene(renderer, {
      isMobile: initMobile,
      onModelLoaded: () => {
        if (!disposed) setModelLoaded(true);
      },
    });
    sceneApi.resize(
      container.clientWidth || window.innerWidth || 1280,
      container.clientHeight || window.innerHeight || 800,
      initMobile
    );

    let lastTime = performance.now();
    let elapsed = 0;

    const tick = (now) => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(tick);

      if (!isVisibleRef.current || !tabVisibleRef.current) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (!reducedMotion) elapsed += dt;

      const target = targetProgressRef?.current ?? 0;
      const prev = currentProgressRef.current;
      const damping = reducedMotion ? 1 : 1 - Math.exp(-8.5 * dt);
      const next = prev + (target - prev) * damping;
      currentProgressRef.current = Math.abs(target - next) < 0.0004 ? target : next;

      sceneApi.update(currentProgressRef.current, elapsed, dt, {
        reducedMotion: Boolean(reducedMotion),
        mobile: mobileCheck(),
        pointerX: pointerRef.current.x,
        pointerY: pointerRef.current.y,
      });
      renderer.render(sceneApi.scene, sceneApi.camera);
    };

    const onPointerMove = (e) => {
      if (reducedMotion || mobileCheck()) return;
      pointerRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointerRef.current.y = (e.clientY / window.innerHeight - 0.5) * -2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    sceneApi.update(currentProgressRef.current, 0, 0.016, {
      reducedMotion: Boolean(reducedMotion),
      mobile: initMobile,
    });
    renderer.render(sceneApi.scene, sceneApi.camera);
    rafId = window.requestAnimationFrame(tick);

    const resizeObserver =
      typeof window.ResizeObserver === 'function'
        ? new window.ResizeObserver(() => {
            if (!container || !sceneApi || !renderer) return;
            const m = mobileCheck();
            sceneApi.resize(container.clientWidth, container.clientHeight, m);
            renderer.render(sceneApi.scene, sceneApi.camera);
          })
        : null;
    if (resizeObserver) resizeObserver.observe(container);

    const intersectionObserver =
      typeof window.IntersectionObserver === 'function'
        ? new window.IntersectionObserver(
            ([entry]) => {
              isVisibleRef.current = Boolean(entry?.isIntersecting);
            },
            { rootMargin: '120px 0px' }
          )
        : null;
    if (intersectionObserver) intersectionObserver.observe(container);

    const onVisibility = () => {
      tabVisibleRef.current = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (resizeObserver) resizeObserver.disconnect();
      if (intersectionObserver) intersectionObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
      if (sceneApi) sceneApi.dispose();
      if (renderer) renderer.dispose();
    };
  }, [targetProgressRef, reducedMotion, isMobile]);

  if (!webglReady) return null;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: '100%',
          height: '100%',
          display: 'block',
          opacity: modelLoaded ? 1 : 0.65,
          transition: 'opacity 320ms ease',
        }}
      />
    </div>
  );
}
