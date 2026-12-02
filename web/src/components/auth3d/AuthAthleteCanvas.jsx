import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { buildAuthAthleteScene } from './authAthleteSceneBuilder.js';

export default function AuthAthleteCanvas({
  pointerRef,
  privacyActive = false,
  reducedMotion = false,
  isMobile = false,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const privacyRef = useRef(privacyActive);
  const isVisibleRef = useRef(true);
  const tabVisibleRef = useRef(typeof document === 'undefined' ? true : !document.hidden);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    privacyRef.current = privacyActive;
  }, [privacyActive]);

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
    renderer.toneMappingExposure = 1.1;

    const mobileCheck = () => (typeof window !== 'undefined' ? window.innerWidth < 768 : isMobile);
    sceneApi = buildAuthAthleteScene(renderer, { isMobile: mobileCheck() });
    sceneApi.resize(
      container.clientWidth || 720,
      container.clientHeight || 820,
      mobileCheck()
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

      sceneApi.update(elapsed, dt, {
        pointerX: pointerRef?.current?.x ?? 0,
        pointerY: pointerRef?.current?.y ?? 0,
        privacyActive: privacyRef.current,
        reducedMotion: Boolean(reducedMotion),
        mobile: mobileCheck(),
      });
      renderer.render(sceneApi.scene, sceneApi.camera);
    };

    sceneApi.update(0, 0.016, {
      pointerX: 0,
      pointerY: 0,
      privacyActive: privacyRef.current,
      reducedMotion: Boolean(reducedMotion),
      mobile: mobileCheck(),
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
        ? new window.IntersectionObserver(([entry]) => {
            isVisibleRef.current = Boolean(entry?.isIntersecting);
          })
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
      document.removeEventListener('visibilitychange', onVisibility);
      if (sceneApi) sceneApi.dispose();
      if (renderer) renderer.dispose();
    };
  }, [pointerRef, reducedMotion, isMobile]);

  if (!webglReady) {
    return (
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
          overflow: 'hidden',
          background: 'radial-gradient(circle at 52% 42%, rgba(182,255,0,0.08) 0%, #050705 64%)',
        }}
      >
        <img
          src="/assets/athlete-standing.jpg"
          alt=""
          style={{
            height: isMobile ? '100%' : '88%',
            width: 'auto',
            objectFit: 'contain',
            opacity: privacyActive ? 0.72 : 0.94,
            transform: privacyActive
              ? 'perspective(900px) rotateY(-14deg) translateX(-14px)'
              : 'perspective(900px) rotateY(0deg)',
            transition: 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 320ms ease',
            maskImage: 'radial-gradient(ellipse 68% 82% at 50% 50%, #000 56%, transparent 96%)',
            WebkitMaskImage: 'radial-gradient(ellipse 68% 82% at 50% 50%, #000 56%, transparent 96%)',
          }}
        />
      </div>
    );
  }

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
        }}
      />
    </div>
  );
}
