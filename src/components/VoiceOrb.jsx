// The voice-only interviewer: no face, just a mark that answers to her voice.
// Rings swell with how loudly she is speaking; a slow breath while she listens; a turning ring while she thinks.

const RINGS = [1, 0.7, 0.45];

/**
 * @param {{ name: string, state: string, level: number }} props
 *   state: speaking | listening | thinking | reading; level: her voice level, 0 to 1
 */
export default function VoiceOrb({ name, state, level }) {
  const speaking = state === 'speaking';
  const loud = speaking ? Math.min(1, level * 3.2) : 0;
  return (
    <div className={`voice-orb ${state}`} role="img" aria-label={`${name} is ${state === 'reading' ? 'reading your résumé' : state}`}>
      <div className="orb-stage">
        {RINGS.map((weight, i) => (
          <span key={i} className="orb-ring" style={{ transform: `scale(${1 + loud * weight * 0.55})`, opacity: speaking ? 0.25 + loud * weight * 0.6 : 0.18 }} />
        ))}
        <span className="orb-core">
          <span className="orb-initial">{name.slice(0, 1).toUpperCase()}</span>
        </span>
        {(state === 'thinking' || state === 'reading') && <span className="orb-think" aria-hidden="true" />}
      </div>
      <p className="orb-label">Voice interview</p>
    </div>
  );
}
