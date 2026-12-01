import { useEffect, useRef } from 'react';

/** Isolated liquid footage; no people or rectangular video background. */
export function V60Scene({ stage }: { stage: number }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    const sync = () => {
      if (stage === 3 && visible && !document.hidden && !reduced.matches) {
        if (!el.getAttribute('src')) el.src = '/assets/v60-surface.mp4';
        void el.play().catch(() => {
          /* Poster remains visible if playback is blocked. */
        });
      } else el.pause();
    };
    if (stage === 3) el.currentTime = 0;
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    sync();
    return () => {
      observer.disconnect();
      el.pause();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [stage]);
  return (
    <div className="v60-scene" data-step={stage}>
      <div className="v60-equipment">
        <img
          className="v60-clear-glass"
          src="/assets/v60-glass.webp"
          alt=""
          decoding="async"
          loading="lazy"
        />
        <img
          className="v60-filter"
          src="/assets/v60-filter.webp"
          alt=""
          decoding="async"
          loading="lazy"
        />
        <div className="v60-grounds-fall">
          {Array.from({ length: 28 }, (_, i) => (
            <i
              key={i}
              style={{
                left: `${45 + Math.sin(i * 13) * 6}%`,
                animationDelay: `${-(i % 11) * 0.09}s`,
              }}
            />
          ))}
        </div>
        <div className="v60-coffee-bed" />
        <div className="v60-clear-water" />
        <svg className="v60-carafe-liquid" viewBox="0 0 500 700" fill="none">
          <defs>
            <linearGradient id="v60-amber" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#ad6c33" stopOpacity=".65" />
              <stop offset="1" stopColor="#35190d" stopOpacity=".9" />
            </linearGradient>
          </defs>
          <path
            d="M135 568 Q238 586 340 568 L352 603 Q354 641 240 644 Q124 641 122 608Z"
            fill="url(#v60-amber)"
          />
          <ellipse
            cx="238"
            cy="570"
            rx="102"
            ry="10"
            fill="#864d28"
            fillOpacity=".5"
          />
          <ellipse
            className="v60-impact"
            cx="238"
            cy="570"
            rx="18"
            ry="3"
            stroke="#e6bc88"
            strokeOpacity=".6"
          />
          <g className="v60-falling-drop" fill="#7c461f">
            <ellipse cx="238" cy="392" rx="1.8" ry="3.2" />
          </g>
        </svg>
      </div>
      <div className="v60-overhead">
        <video
          ref={video}
          muted
          playsInline
          preload="none"
          poster="/assets/v60-surface.jpg"
        />
      </div>
    </div>
  );
}
