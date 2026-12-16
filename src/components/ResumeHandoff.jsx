// Handing the résumé across the table: the page slides over, then the interviewer visibly reads it,
// circles facts in red and maps them to the job.
import { useEffect, useState } from 'react';

const STEPS = ['Received', 'Reading your experience', 'Matching it to the job', 'Preparing questions'];

export default function ResumeHandoff({ phase, fileName, interviewerName, highlights = [], jdCount = 0, questionCount = 0 }) {
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState(0);
  const [prevPhase, setPrevPhase] = useState(phase);

  // Reset the checklist when the phase changes, during render rather than in an effect.
  if (phase !== prevPhase) {
    setPrevPhase(phase);
    if (phase === 'reading') setStep(0);
    if (phase === 'noted') {
      setStep(4);
      setShown(0);
    }
  }

  useEffect(() => {
    if (phase !== 'reading') return;
    const ids = [800, 2600, 4600].map((ms, i) => setTimeout(() => setStep(i + 1), ms));
    return () => ids.forEach(clearTimeout);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'noted') return;
    const id = setInterval(() => setShown((n) => (n >= highlights.length ? n : n + 1)), 380);
    return () => clearInterval(id);
  }, [phase, highlights.length]);

  if (phase === 'idle' || phase === 'done') return null;

  return (
    <div className="handoff">
      {phase === 'flying' && (
        <div className="flying">
          <div className="n">{fileName}</div>
          {[70, 100, 90, 60, 95, 80].map((w, i) => (
            <div key={i} className="l" style={{ width: `${w}%` }} />
          ))}
        </div>
      )}

      {(phase === 'reading' || phase === 'noted') && (
        <div className="reading" role="status">
          <div className="reading-head">
            <h3 className="tab-head" style={{ margin: 0 }}>
              {phase === 'reading' ? `${interviewerName} is reading your résumé` : `${interviewerName} noted ${highlights.length} things`}
            </h3>
          </div>
          <div className="reading-body">
            <div className="doc" aria-hidden="true">
              <div className="n">{fileName}</div>
              {Array.from({ length: 11 }).map((_, i) => (
                <div key={i} className={`l ${phase === 'noted' && i % 3 === 1 ? 'hit' : ''}`} style={{ width: `${55 + ((i * 37) % 45)}%` }} />
              ))}
              {phase === 'reading' && <div className="scan" />}
            </div>
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''}>
                  <span className="dot" />
                  <span>
                    {s}
                    {i === 2 && jdCount ? <em> · {jdCount} job points</em> : null}
                    {i === 3 && questionCount ? <em> · {questionCount} questions</em> : null}
                  </span>
                </li>
              ))}
            </ol>
          </div>
          {phase === 'noted' && (
            <div className="notes">
              {highlights.slice(0, shown).map((h) => (
                <span key={h.id}>
                  <b>{h.id}</b>
                  {h.text}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
