// The timing and shapes of the "How it works" story: one ribbon, never cut.
// Everything here is a pure function of time, so any moment can be shown, tested or replayed.

export const DURATION = 15;
export const SCORE = 78;
export const OUT_OF = 100;

/** When each step starts, and the moment that explains it best as a still picture. */
export const STEPS = [
  { at: 0, still: 1.9 },
  { at: 2, still: 4.2 },
  { at: 4.4, still: 6.6 },
  { at: 9.3, still: 10.8 },
  { at: 12.8, still: DURATION },
];

/** Parts of an answer and when each is heard. "Action" is missing until the follow-up. */
export const HEARD = [
  { label: 'Situation', at: 8.1 },
  { label: 'Task', at: 8.7 },
  { label: 'Action', at: 11.5 },
  { label: 'Result', at: 12.2 },
];

const POINTS = 200;

export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, p) => a + (b - a) * p;
export const ease = {
  linear: (p) => p,
  move: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
  enter: (p) => 1 - (1 - p) ** 4,
};
/** Progress, 0 to 1, of the part of the story between two times. */
export const seg = (t, from, to, fn = ease.move) => fn(clamp((t - from) / (to - from)));
/** 0 to 1 and back to 0. */
export const bump = (t, from, to) => Math.sin(Math.PI * clamp((t - from) / (to - from)));

export function stepAt(t) {
  let step = 0;
  STEPS.forEach((s, i) => {
    if (t >= s.at) step = i;
  });
  return step;
}

/* Every shape is the same number of points, so any one can turn into any other. */
export const shape = (fn) => Array.from({ length: POINTS }, (_, i) => fn(i / (POINTS - 1)));

export const underline = (x1, x2, y) => shape((p) => ({ x: lerp(x1, x2, p), y: y + Math.sin(p * 9) * 1.3 - p * 2 }));

/** A phrase circled by hand: a little more than one turn, drifting outward. */
export const circled = (cx, cy, rx, ry) =>
  shape((p) => {
    const angle = -2.5 + p * Math.PI * 2.16;
    const drift = 1 + p * 0.07;
    return { x: cx + Math.cos(angle) * rx * drift, y: cy + Math.sin(angle) * ry * drift };
  });

/** An arc from the top, as long as the score. */
export const scoreRing = (cx, cy, r) =>
  shape((p) => {
    const angle = -Math.PI / 2 + p * Math.PI * 2 * (SCORE / OUT_OF);
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  });

/** How loudly the candidate speaks: silent between the first answer and the follow-up. */
export function loudness(t) {
  const first = seg(t, 7.6, 7.9) - seg(t, 9.2, 9.5);
  const second = seg(t, 10.9, 11.2) - seg(t, 12.5, 12.8);
  return Math.max(first, second, 0);
}

export const voice = (t, x1, x2, y) =>
  shape((p) => {
    const swell = Math.sin(Math.PI * p) ** 0.7 * (0.55 + 0.45 * Math.sin(p * 7 - t * 5));
    const tone = Math.sin(p * 58 - t * 15) * 0.65 + Math.sin(p * 91 + t * 11) * 0.35;
    return { x: lerp(x1, x2, p), y: y + tone * swell * 56 * (0.03 + loudness(t)) };
  });

/** Turn one shape into another. The front leaves first and pulls the rest, like thread. */
export function pull(from, to, p) {
  if (p <= 0) return from;
  if (p >= 1) return to;
  return from.map((a, i) => {
    const delay = 0.45 * (1 - i / (POINTS - 1));
    const q = ease.move(clamp((p - delay) / 0.55));
    return { x: lerp(a.x, to[i].x, q), y: lerp(a.y, to[i].y, q) };
  });
}

export const toPath = (points) => (points.length > 1 ? `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}` : '');
