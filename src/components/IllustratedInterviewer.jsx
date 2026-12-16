// A hand-built SVG interviewer with natural idle behaviour: breathing, blinking, nodding while you talk,
// lip movement and hand gestures while talking, hand-on-chin while thinking, holding your resume while reading.
// Used in rehearsal mode or when no Anam video avatar is configured.
import { useEffect, useRef, useState } from 'react';

export default function IllustratedInterviewer({ state = 'listening', level = 0, userLevel = 0, mood = 0.4 }) {
  const [blink, setBlink] = useState(false);
  const [brow, setBrow] = useState(0);
  const mouthRef = useRef(0);
  const [mouth, setMouth] = useState(0);
  const [nodding, setNodding] = useState(false);

  // Blink at human-ish random intervals, sometimes double.
  useEffect(() => {
    let t;
    const loop = () => {
      t = setTimeout(() => {
        setBlink(true);
        setTimeout(() => setBlink(false), 130);
        if (Math.random() < 0.2) setTimeout(() => { setBlink(true); setTimeout(() => setBlink(false), 120); }, 320);
        loop();
      }, 2200 + Math.random() * 3200);
    };
    loop();
    return () => clearTimeout(t);
  }, []);

  // Smooth mouth opening from the voice level.
  useEffect(() => {
    let raf;
    const tick = () => {
      const target = state === 'speaking' ? Math.min(1, level * 1.6) : 0;
      mouthRef.current += (target - mouthRef.current) * 0.35;
      setMouth(mouthRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, level]);

  // Eyebrow raises while speaking (emphasis), occasional while listening (interest).
  useEffect(() => {
    const id = setInterval(() => {
      const p = state === 'speaking' ? 0.35 : 0.12;
      if (Math.random() < p) {
        setBrow(1);
        setTimeout(() => setBrow(0), 600);
      }
    }, 1500);
    return () => clearInterval(id);
  }, [state]);

  // Nod when the candidate is actually talking.
  useEffect(() => {
    if (state !== 'listening' || userLevel < 0.08 || nodding) return;
    if (Math.random() < 0.04) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-off animation; the timeout below ends it
      setNodding(true);
      setTimeout(() => setNodding(false), 1400);
    }
  }, [userLevel, state, nodding]);

  const smile = state === 'thinking' ? 0.15 : mood + (state === 'listening' ? 0.1 : 0);
  const mouthOpen = 2 + mouth * 13;
  const cls = `ill ill-${state}${nodding ? ' nod' : ''}`;
  const lookY = state === 'reading' ? 5 : state === 'thinking' ? -4 : 0;
  const lookX = state === 'thinking' ? 4 : 0;

  return (
    <svg className={cls} viewBox="0 0 400 420" role="img" aria-label={`Interviewer is ${state}`}>
      <defs>
        <linearGradient id="blazer" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#2F4858" />
          <stop offset="1" stopColor="#1F3240" />
        </linearGradient>
        <linearGradient id="skin" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#D9A07A" />
          <stop offset="1" stopColor="#C68A64" />
        </linearGradient>
        <radialGradient id="cheek" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#E07A6A" stopOpacity="0.35" />
          <stop offset="1" stopColor="#E07A6A" stopOpacity="0" />
        </radialGradient>
      </defs>

      <g className="ill-body">
        {/* torso */}
        <path d="M60 420 C64 340 110 300 160 292 L240 292 C290 300 336 340 340 420 Z" fill="url(#blazer)" />
        <path d="M172 292 L200 352 L228 292 Z" fill="#F2EDE4" />
        <path d="M160 292 L200 360 L184 300 Z M240 292 L200 360 L216 300 Z" fill="#26404F" />
        {/* neck */}
        <path d="M180 240 L180 296 Q200 310 220 296 L220 240 Z" fill="#BF825C" />

        {/* arms: left one rests, right one gestures while talking */}
        <g className="arm arm-l">
          <path d="M84 420 C86 386 100 366 120 356" stroke="#24394A" strokeWidth="38" strokeLinecap="round" fill="none" />
          <ellipse cx="128" cy="396" rx="19" ry="15" fill="url(#skin)" />
        </g>
        <g className="arm arm-r">
          <path d="M316 420 C314 386 300 366 280 356" stroke="#24394A" strokeWidth="38" strokeLinecap="round" fill="none" />
          <g className="hand-r">
            <ellipse cx="272" cy="396" rx="19" ry="15" fill="url(#skin)" />
            <path d="M262 384 q-2 -16 4 -18 M270 382 q0 -18 6 -19 M278 383 q2 -16 8 -15" stroke="#C68A64" strokeWidth="7" strokeLinecap="round" fill="none" className="fingers" />
          </g>
        </g>

        {/* resume held while reading */}
        <g className="paper">
          <rect x="128" y="318" width="144" height="100" rx="4" fill="#FBFAF7" transform="rotate(-4 200 360)" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect key={i} x={142} y={334 + i * 12} width={i % 3 === 0 ? 70 : 112} height="5" rx="2" fill={i === 0 ? '#2F4858' : '#C9CED6'} transform="rotate(-4 200 360)" />
          ))}
          <ellipse cx="132" cy="384" rx="16" ry="13" fill="url(#skin)" />
          <ellipse cx="268" cy="378" rx="16" ry="13" fill="url(#skin)" />
        </g>
      </g>

      <g className="ill-head">
        {/* hair back */}
        <path d="M128 176 C120 92 172 66 204 68 C252 70 288 104 278 182 C276 214 268 236 262 246 L140 246 C132 230 128 206 128 176 Z" fill="#2A1E1A" />
        {/* face */}
        <ellipse cx="200" cy="172" rx="62" ry="76" fill="url(#skin)" />
        <ellipse cx="139" cy="178" rx="9" ry="14" fill="#C68A64" />
        <ellipse cx="261" cy="178" rx="9" ry="14" fill="#C68A64" />
        {/* hair front */}
        <path d="M138 150 C142 104 176 92 206 94 C238 96 262 118 264 150 C248 128 222 116 196 118 C172 120 150 132 138 150 Z" fill="#2A1E1A" />
        <ellipse cx="170" cy="200" rx="16" ry="10" fill="url(#cheek)" />
        <ellipse cx="230" cy="200" rx="16" ry="10" fill="url(#cheek)" />

        {/* brows */}
        <g style={{ transform: `translateY(${-brow * 5}px)`, transition: 'transform .25s ease' }}>
          <path d="M162 146 Q176 138 190 145" stroke="#2A1E1A" strokeWidth="4" strokeLinecap="round" fill="none" />
          <path d="M210 145 Q224 138 238 146" stroke="#2A1E1A" strokeWidth="4" strokeLinecap="round" fill="none" />
        </g>

        {/* eyes */}
        <g style={{ transform: `scaleY(${blink ? 0.08 : 1})`, transformOrigin: '200px 166px', transition: 'transform .06s' }}>
          <ellipse cx="176" cy="166" rx="10" ry="7.5" fill="#fff" />
          <ellipse cx="224" cy="166" rx="10" ry="7.5" fill="#fff" />
          <g style={{ transform: `translate(${lookX}px, ${lookY}px)`, transition: 'transform .5s ease' }}>
            <circle cx="176" cy="166" r="5" fill="#3B2A22" />
            <circle cx="224" cy="166" r="5" fill="#3B2A22" />
            <circle cx="178" cy="164" r="1.6" fill="#fff" />
            <circle cx="226" cy="164" r="1.6" fill="#fff" />
          </g>
        </g>
        {/* glasses */}
        <g stroke="#3A3A3A" strokeWidth="2.2" fill="none" opacity="0.9">
          <rect x="158" y="153" width="36" height="27" rx="9" />
          <rect x="206" y="153" width="36" height="27" rx="9" />
          <path d="M194 164 Q200 160 206 164" />
        </g>

        {/* nose */}
        <path d="M200 172 Q194 194 200 198 Q204 199 207 196" stroke="#A86F4C" strokeWidth="2.5" fill="none" strokeLinecap="round" />

        {/* mouth */}
        <g transform="translate(200 220)">
          <path d={`M-20 0 Q0 ${8 + smile * 14} 20 0`} stroke="#8E3B3B" strokeWidth="3" fill="none" strokeLinecap="round" opacity={mouth > 0.08 ? 0 : 1} />
          <ellipse cx="0" cy={2 + smile * 2} rx={14 - mouth * 3} ry={mouthOpen / 2} fill="#6B2430" opacity={mouth > 0.08 ? 1 : 0} />
          <rect x="-8" y={2 + smile * 2 - mouthOpen / 2} width="16" height={Math.min(4, mouthOpen / 3)} rx="1" fill="#F4EEE8" opacity={mouth > 0.2 ? 1 : 0} />
        </g>

        {/* hand on chin while thinking */}
        <g className="chin-hand">
          <path d="M250 420 C258 340 250 296 236 262" stroke="#24394A" strokeWidth="34" strokeLinecap="round" fill="none" />
          <ellipse cx="226" cy="252" rx="20" ry="16" fill="url(#skin)" />
          <path d="M212 246 q8 -10 20 -8" stroke="#C68A64" strokeWidth="7" strokeLinecap="round" fill="none" />
        </g>
      </g>
    </svg>
  );
}
