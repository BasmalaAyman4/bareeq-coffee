import { useEffect, useRef } from 'react';

/** One bounded canvas, active only while the brewing chapter is on screen. */
export function BrewingLiquid({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let visible = false;
    let last = 0;
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    // Deterministic positions keep the coffee bed stable through rerenders.
    const random = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const grains = Array.from({ length: 1100 }, (_, i) => ({
      x: 239 + (random(i * 4) * 2 - 1) * 94,
      y: 174 + (random(i * 4 + 1) * 2 - 1) * 18,
      size: 0.25 + random(i * 4 + 2) * 0.65,
      color: ['#35190c', '#6c3619', '#98603a', '#b67b47'][i % 4],
    }));
    const bubbles = Array.from({ length: 46 }, (_, i) => ({
      x: 239 + Math.cos(i * 2.399) * Math.sqrt(random(i + 13)) * 85,
      y: 174 + Math.sin(i * 2.399) * Math.sqrt(random(i + 13)) * 14,
      r: 1.5 + random(i + 71) * 5,
      phase: random(i + 29),
      speed: 0.18 + random(i + 41) * 0.27,
    }));
    const paint = (time: number) => {
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const scale = Math.min(width / 500, height / 600);
      ctx.translate((width - 500 * scale) / 2, (height - 600 * scale) / 2);
      ctx.scale(scale, scale);
      const t = time / 1000;
      const moving = active && !reduced.matches;
      const flow = moving
        ? Math.min(
            1,
            Number(el.closest('.v60-story')?.getAttribute('data-pour') || 0),
          )
        : 0;

      // Wet, textured grounds sit inside the paper filter, never outside the rim.
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(239, 174, 94, 18, 0, 0, Math.PI * 2);
      ctx.clip();
      const bed = ctx.createRadialGradient(238, 170, 2, 239, 174, 95);
      bed.addColorStop(0, '#ad784a');
      bed.addColorStop(0.35, '#734522');
      bed.addColorStop(0.8, '#4e2b16');
      bed.addColorStop(1, '#29160d');
      ctx.fillStyle = bed;
      ctx.fillRect(140, 154, 200, 42);
      for (const grain of grains) {
        ctx.fillStyle = grain.color;
        ctx.fillRect(grain.x, grain.y, grain.size, grain.size * 0.55);
      }
      // Expanding rings from the impact point, foreshortened to the coffee plane.
      for (let i = 0; i < 4; i++) {
        const phase = (t * 0.6 + i / 4) % 1;
        ctx.beginPath();
        ctx.ellipse(
          241,
          172,
          6 + phase * 88,
          1 + phase * 15,
          0,
          0,
          Math.PI * 2,
        );
        ctx.strokeStyle = `rgba(222,177,117,${(1 - phase) * 0.35 * flow})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
      for (const bubble of bubbles) {
        const cycle = moving
          ? (t * bubble.speed + bubble.phase) % 1
          : bubble.phase;
        const growth = Math.sin(cycle * Math.PI);
        const r = bubble.r * (0.25 + growth * 0.75);
        const y = bubble.y - growth * 1.2;
        const foam = ctx.createRadialGradient(
          bubble.x - r * 0.25,
          y - r * 0.25,
          0.1,
          bubble.x,
          y,
          r,
        );
        foam.addColorStop(0, '#442313');
        foam.addColorStop(0.52, '#59301a');
        foam.addColorStop(0.78, '#bd8c55');
        foam.addColorStop(1, '#d3ab70');
        ctx.beginPath();
        ctx.ellipse(bubble.x, y, r, r * 0.48, 0, 0, Math.PI * 2);
        ctx.fillStyle = foam;
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(
          bubble.x - r * 0.13,
          y - r * 0.16,
          r * 0.63,
          r * 0.23,
          -0.15,
          Math.PI,
          Math.PI * 1.8,
        );
        ctx.strokeStyle = 'rgba(255,225,177,.65)';
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
      ctx.restore();

      if (flow > 0) {
        const tipX = 241,
          tipY = 83,
          endY = 172;
        // Clear water: refracted darker edge, translucent core, moving highlights.
        const point = (y: number) =>
          tipX +
          Math.sin((y - tipY) * 0.08 - t * 7) * 0.65 +
          (y - tipY) * 0.012;
        ctx.save();
        ctx.globalAlpha = flow;
        ctx.beginPath();
        for (let y = tipY; y <= endY; y += 2) {
          const x = point(y) - (1.8 - (y - tipY) * 0.007);
          if (y === tipY) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        for (let y = endY; y >= tipY; y -= 2)
          ctx.lineTo(point(y) + (1.8 - (y - tipY) * 0.007), y);
        ctx.closePath();
        const water = ctx.createLinearGradient(238, 0, 246, 0);
        water.addColorStop(0, 'rgba(84,76,62,.6)');
        water.addColorStop(0.25, 'rgba(255,255,248,.88)');
        water.addColorStop(0.6, 'rgba(230,235,222,.28)');
        water.addColorStop(1, 'rgba(106,97,78,.55)');
        ctx.fillStyle = water;
        ctx.fill();
        for (let i = 0; i < 9; i++) {
          const y = tipY + ((t * 100 + i * 11) % (endY - tipY));
          ctx.beginPath();
          ctx.moveTo(point(y) - 0.3, y);
          ctx.lineTo(point(y + 5) - 0.4, Math.min(endY, y + 5));
          ctx.strokeStyle = 'rgba(255,255,255,.85)';
          ctx.lineWidth = 0.75;
          ctx.stroke();
        }
        // Small ballistic droplets return to the coffee bed.
        for (let i = 0; i < 7; i++) {
          const p = (t * 1.7 + i / 7) % 1;
          const x = 242 + (i % 2 ? 1 : -1) * p * (7 + i * 2);
          const y = 172 - Math.sin(p * Math.PI) * (4 + i);
          ctx.beginPath();
          ctx.ellipse(x, y, 0.65, 1, 0, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(244,226,192,${(1 - p) * 0.7})`;
          ctx.fill();
        }
        ctx.restore();
      }
      // Soft steam rises independently of scroll position.
      if (moving)
        for (let i = 0; i < 5; i++) {
          const p = (t * 0.14 + i / 5) % 1;
          const x = 211 + i * 13 + Math.sin(p * 5 + i) * 10;
          const y = 162 - p * 65;
          const steam = ctx.createRadialGradient(x, y, 0, x, y, 8 + p * 15);
          steam.addColorStop(
            0,
            `rgba(255,253,244,${Math.sin(p * Math.PI) * 0.15})`,
          );
          steam.addColorStop(1, 'rgba(255,253,244,0)');
          ctx.fillStyle = steam;
          ctx.fillRect(x - 25, y - 25, 50, 50);
        }
    };
    const loop = (now: number) => {
      frame = 0;
      if (!active || !visible || document.hidden || reduced.matches) return;
      if (now - last >= 1000 / 30) {
        paint(now);
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      paint(performance.now());
      if (active && visible && !document.hidden && !reduced.matches)
        frame = requestAnimationFrame(loop);
    };
    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      pixelRatio = Math.min(devicePixelRatio || 1, 1.5);
      el.width = Math.round(width * pixelRatio);
      el.height = Math.round(height * pixelRatio);
      sync();
    });
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    resize.observe(el);
    intersection.observe(el);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [active]);
  return <canvas ref={canvas} className="v60-liquid" aria-hidden="true" />;
}
