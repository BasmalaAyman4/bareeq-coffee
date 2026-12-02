import { useEffect, useRef, type RefObject } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

declare const __ASSET_VERSION__: string;

interface GrindHandle {
  setActive: (active: boolean) => void;
  dispose: () => void;
}

/** Stages 0-5 (grind → pour → drip) are 3D; stage 6 is the bean package. */
const LAST_3D_STAGE = 5;

function canRunWebgl() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Photoreal 3D grind scene, loaded on demand. Nothing 3D ships with the page:
 * the Three.js bundle and the ~4 MB of models/HDR are fetched only when the
 * section is about to scroll into view on a device that can run them. On any
 * failure the existing editorial layout simply stays as it was.
 */
export function V60Grind({
  stage,
  sectionRef,
  onLive,
}: {
  stage: number;
  sectionRef: RefObject<HTMLElement | null>;
  onLive: (live: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<GrindHandle | null>(null);
  const visible = useRef(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  // Once the bag is showing and the canvas has faded, stop rendering.
  const settled = useRef(false);
  const wanted = () =>
    visible.current &&
    !document.hidden &&
    !(settled.current && stageRef.current > LAST_3D_STAGE);

  useEffect(() => {
    const section = sectionRef.current;
    const container = host.current;
    if (!section || !container) return;

    const motionOk = matchMedia(
      '(prefers-reduced-motion: no-preference) and (min-height: 500px)',
    );
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
        deviceMemory?: number;
      }
    ).connection;
    const memory = (navigator as Navigator & { deviceMemory?: number })
      .deviceMemory;
    const constrained =
      Boolean(connection?.saveData) ||
      /(^|-)2g$/.test(connection?.effectiveType ?? '') ||
      (memory !== undefined && memory < 2);
    if (!motionOk.matches || constrained || !canRunWebgl()) return;

    const small = matchMedia('(max-width: 700px)').matches;
    const lite =
      small ||
      (navigator.hardwareConcurrency || 8) <= 4 ||
      (memory !== undefined && memory <= 4);

    let cancelled = false;
    let loading = false;
    const fail = () => {
      handle.current?.dispose();
      handle.current = null;
      onLive(false);
    };

    const load = async () => {
      if (loading || handle.current || cancelled) return;
      loading = true;
      try {
        // Variable specifier keeps esbuild from inlining the lazy bundle.
        const url = `/assets/ritual/v60-grind.js?v=${__ASSET_VERSION__}`;
        const mod = (await import(/* @vite-ignore */ url)) as {
          mount: (
            el: HTMLElement,
            options: Record<string, unknown>,
          ) => GrindHandle;
        };
        if (cancelled) return;
        const stageEl = section.querySelector<HTMLElement>('.v60-stage');
        if (!stageEl) return;
        handle.current = mod.mount(container, {
          gsap,
          ScrollTrigger,
          section,
          stage: stageEl,
          lite,
          assetBase: '/assets/ritual/',
          onReady: () => onLive(true),
          onFail: fail,
        });
        handle.current.setActive(wanted());
      } catch (error) {
        console.warn('[v60-grind] could not load 3D scene:', error);
        loading = false;
        onLive(false);
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible.current = entry.isIntersecting;
        if (entry.isIntersecting) void load();
        handle.current?.setActive(wanted());
      },
      { rootMargin: '700px 0px' },
    );
    observer.observe(section);

    const sync = () => handle.current?.setActive(wanted());
    document.addEventListener('visibilitychange', sync);
    // Leaving motion mode (e.g. reduced-motion toggled) tears the scene down.
    const onMotionChange = () => {
      if (!motionOk.matches) fail();
    };
    motionOk.addEventListener('change', onMotionChange);

    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motionOk.removeEventListener('change', onMotionChange);
      handle.current?.dispose();
      handle.current = null;
      onLive(false);
    };
  }, []);

  useEffect(() => {
    settled.current = false;
    handle.current?.setActive(wanted());
    if (stage <= LAST_3D_STAGE) return;
    const timer = window.setTimeout(() => {
      settled.current = true;
      handle.current?.setActive(wanted());
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [stage]);

  return (
    <div
      ref={host}
      className="v60-grind"
      data-phase={stage <= LAST_3D_STAGE ? 'grind' : 'after'}
      aria-hidden="true"
    />
  );
}
