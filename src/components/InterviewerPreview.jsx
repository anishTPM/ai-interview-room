// A small live preview of each interviewer on the ready step: the video avatar's picture, the illustrated
// interviewer and the speaking orb, both "talking" to a made-up voice so the visitor sees how they move.
import { useEffect, useState } from 'react';
import IllustratedInterviewer from './IllustratedInterviewer.jsx';
import SpeakingOrb from './SpeakingOrb.jsx';

const SPEAK_MS = 3600;
const LISTEN_MS = 2200;

/**
 * A pretend voice: a few seconds of syllable-like bursts, then a pause to listen. Still when the visitor
 * prefers reduced motion.
 * @returns {{ state: 'speaking' | 'listening', level: number }}
 */
function usePretendVoice() {
  const [voice, setVoice] = useState(/** @type {{ state: 'speaking' | 'listening', level: number }} */ ({ state: 'listening', level: 0 }));
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const start = performance.now();
    const id = setInterval(() => {
      const ms = (performance.now() - start) % (SPEAK_MS + LISTEN_MS);
      if (ms > SPEAK_MS) return setVoice((v) => (v.state === 'listening' && v.level === 0 ? v : { state: 'listening', level: 0 }));
      const t = ms / 1000;
      const syllable = Math.max(0, Math.sin(t * 11)) ** 2;
      const phrase = 0.55 + 0.45 * Math.sin(t * 1.7);
      setVoice({ state: 'speaking', level: 0.08 + syllable * phrase * 0.28 });
    }, 70);
    return () => clearInterval(id);
  }, []);
  return voice;
}

/** A plain head-and-shoulders mark for the video card when there is no avatar picture yet. */
const Silhouette = () => (
  <svg viewBox="0 0 120 90" className="preview-silhouette" aria-hidden="true">
    <circle cx="60" cy="36" r="17" />
    <path d="M24 90c4-22 18-32 36-32s32 10 36 32z" />
  </svg>
);

/**
 * @param {{ kind: 'video' | 'illustrated' | 'voice', image?: string, name: string }} props
 */
export default function InterviewerPreview({ kind, image = '', name }) {
  if (kind === 'video') {
    return <span className="preview preview-video">{image ? <img src={image} alt="" loading="lazy" /> : <Silhouette />}</span>;
  }
  return <Animated kind={kind} name={name} />;
}

/** @param {{ kind: 'illustrated' | 'voice', name: string }} props */
function Animated({ kind, name }) {
  const voice = usePretendVoice();
  if (kind === 'illustrated') {
    return (
      <span className="preview preview-illustrated">
        <IllustratedInterviewer state={voice.state} level={voice.level} />
      </span>
    );
  }
  return (
    <span className="preview preview-voice">
      <SpeakingOrb name={name || 'Maya'} state={voice.state} level={voice.level} size={120} label={null} decorative />
    </span>
  );
}
