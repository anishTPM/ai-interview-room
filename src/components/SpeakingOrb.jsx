// The voice-only interviewer: a sphere of points that answers to her voice.
// It swells and sends out a ring with each syllable while she speaks, breathes and follows your
// microphone while she listens, and turns faster while she thinks or reads. Drawn on a canvas;
// with reduced motion it is drawn once and stays still.
import { useEffect, useRef } from 'react';

const POINTS = 360;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** Points spread evenly over a unit sphere (a Fibonacci sphere). */
const SPHERE = Array.from({ length: POINTS }, (_, i) => {
  const y = 1 - (i / (POINTS - 1)) * 2;
  const r = Math.sqrt(1 - y * y);
  const a = GOLDEN * i;
  return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, seed: (i * 12.9898) % (Math.PI * 2) };
});

/** A colour from the page's palette, so the orb follows the site's colours. */
function cssColour(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** "#a3161a" -> "163, 22, 26" for rgba(). */
function rgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/**
 * @param {{ name: string, state: string, level: number, userLevel?: number, size?: number, label?: string | null, decorative?: boolean }} props
 *   state: speaking | listening | thinking | reading; level: her voice level 0 to 1; userLevel: the visitor's;
 *   decorative: a preview with no meaning of its own, hidden from screen readers
 */
export default function SpeakingOrb({ name, state, level, userLevel = 0, size = 240, label = 'Voice interview', decorative = false }) {
  const canvasRef = useRef(/** @type {HTMLCanvasElement | null} */ (null));
  const live = useRef({ state, level, userLevel });
  // The drawing loop reads the latest voice level without restarting.
  useEffect(() => {
    live.current = { state, level, userLevel };
  }, [state, level, userLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const front = rgb(cssColour('--ribbon', '#a3161a'));
    const back = rgb(cssColour('--taupe', '#2e2823'));
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const centre = size / 2;
    const base = size * 0.27;
    /** @type {Array<{ born: number }>} */
    const rings = [];
    let smooth = 0;
    let lastRing = 0;
    let spin = 0;
    let lastT = performance.now();
    let raf = 0;

    const draw = (now) => {
      const t = now / 1000;
      const dt = Math.min(0.05, (now - lastT) / 1000);
      lastT = now;
      const { state: st, level: lv, userLevel: ul } = live.current;
      const speaking = st === 'speaking';
      const busy = st === 'thinking' || st === 'reading';
      const target = speaking ? Math.min(1, lv * 3.2) : st === 'listening' ? Math.min(1, ul * 2.5) * 0.35 : 0;
      const rising = target - smooth;
      smooth += rising * (rising > 0 ? 0.45 : 0.12);

      // A new ring at the start of each syllable: the voice jumps up after a dip.
      if (speaking && rising > 0.08 && now - lastRing > 160) {
        rings.push({ born: now });
        lastRing = now;
      }

      spin += dt * (busy ? 1.4 : speaking ? 0.5 : 0.22);
      const breath = 0.025 * Math.sin(t * 1.7);
      const radius = base * (1 + breath + smooth * 0.2);
      const cy = Math.cos(spin);
      const sy = Math.sin(spin);
      const tilt = 0.38;
      const ct = Math.cos(tilt);
      const stl = Math.sin(tilt);

      ctx.clearRect(0, 0, size, size);

      // Rings first, so the sphere sits over them.
      for (let i = rings.length - 1; i >= 0; i--) {
        const age = (now - rings[i].born) / 1100;
        if (age >= 1) {
          rings.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(centre, centre, radius * (1.05 + age * 0.85), 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${front}, ${0.45 * (1 - age) ** 1.6})`;
        ctx.lineWidth = 1.6 * (1 - age) + 0.4;
        ctx.stroke();
      }

      // A soft glow that brightens with her voice.
      const glow = ctx.createRadialGradient(centre, centre, radius * 0.2, centre, centre, radius * 1.5);
      glow.addColorStop(0, `rgba(${front}, ${0.1 + smooth * 0.16})`);
      glow.addColorStop(1, `rgba(${front}, 0)`);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);

      for (const p of SPHERE) {
        // Points ripple outward with the voice, each a little differently.
        const ripple = 1 + smooth * 0.12 * Math.sin(p.seed * 3 + t * 9);
        const x1 = p.x * cy - p.z * sy;
        const z1 = p.x * sy + p.z * cy;
        const y2 = p.y * ct - z1 * stl;
        const z2 = p.y * stl + z1 * ct;
        const depth = (z2 + 1) / 2; // 0 at the back, 1 at the front
        const px = centre + x1 * radius * ripple;
        const py = centre + y2 * radius * ripple;
        ctx.beginPath();
        ctx.arc(px, py, 0.6 + depth * (1.5 + smooth * 0.8), 0, Math.PI * 2);
        ctx.fillStyle = depth > 0.45 ? `rgba(${front}, ${0.35 + depth * 0.6})` : `rgba(${back}, ${0.12 + depth * 0.35})`;
        ctx.fill();
      }

      // While she thinks or reads, a short arc travels around the sphere.
      if (busy) {
        const a = t * 2.4;
        ctx.beginPath();
        ctx.arc(centre, centre, radius * 1.22, a, a + 1.1);
        ctx.strokeStyle = `rgba(${front}, 0.7)`;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      if (!still) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  const doing = state === 'reading' ? 'reading your résumé' : state;
  return (
    <div className={`speaking-orb ${state}`} {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `${name} is ${doing}` })}>
      <canvas ref={canvasRef} style={{ width: size, height: size }} />
      {label && <p className="orb-label">{label}</p>}
    </div>
  );
}
