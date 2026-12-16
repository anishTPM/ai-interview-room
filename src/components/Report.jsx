import { Icon, Stamp } from './Marks.jsx';
import { Knots } from './Panels.jsx';

const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
const med = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const SIGNAL_RED = { 'lean no': true, no: true };

const Ticks = ({ n, label }) => (
  <span className="ticks" role="img" aria-label={`${label || 'Score'} ${n} of 5`}>
    {[1, 2, 3, 4, 5].map((i) => (
      <i key={i} className={i <= n ? 'on' : ''} />
    ))}
  </span>
);

export default function Report({ data, onRestart, owner }) {
  const { report: r, plan, jdPoints, followups = {}, transcript, coach, stats, latencies, mode, session, durationMs } = data;
  const jd = (id) => jdPoints.find((p) => p.id === id);
  const rs = (id) => plan.resume_highlights.find((p) => p.id === id);
  const qPlan = (id) => plan.questions.find((q) => q.id === id);
  const fuTotal = Object.values(followups).reduce((a, b) => a + b, 0);

  const download = () => {
    const lines = transcript.map((t) => `[${t.questionId || '-'}] ${t.role === 'user' ? session.candidateName : session.interviewerName}: ${t.text}`);
    const blob = new Blob([JSON.stringify({ session: { role: session.role, company: session.company }, plan, report: r, transcript: lines, coach }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `interview-record-${Date.now()}.json`;
    a.click();
  };

  return (
    <div className="report">
      <header className="report-bar">
        <a className="wordmark" href="/" aria-label="Interview Room, home">
          <span>Interview Room</span>
        </a>
        <span className="label">Your report</span>
        <div className="acts">
          <button className="btn-line" onClick={download}>
            <Icon name="download" />
            Download report
          </button>
          <button className="btn-ribbon" onClick={onRestart}>
            Practice again
          </button>
        </div>
      </header>

      <section className="verdict">
        <div>
          <div className="score">
            <span className="figure">{r.overall_score}</span>
            <span className="label">out of 100</span>
          </div>
          <h1 className="display">{r.headline}</h1>
          <p>{r.summary}</p>
          <div className="meta-line">
            <span>
              {session.role}
              {session.company ? `, ${session.company}` : ''}
            </span>
            <span>{Math.max(1, Math.round(durationMs / 60000))} min</span>
            <span>{plan.questions.length} questions</span>
            <span>{fuTotal} follow-ups</span>
            <span>Interviewed by {session.interviewerName}</span>
          </div>
        </div>
        <Stamp rim="· HIRING SIGNAL · HIRING SIGNAL ·" center={r.hire_signal.toUpperCase()} red={!!SIGNAL_RED[r.hire_signal]} size={210} rotate={-10} label={`Hiring signal: ${r.hire_signal}`} />
      </section>

      <div className="cols3">
        <section>
          <h2 className="tab-head">Competencies</h2>
          <table className="ledger">
            <tbody>
              {r.competencies.map((c) => (
                <tr key={c.name}>
                  <td>
                    {c.name}
                    <div className="note" style={{ marginTop: '0.2rem' }}>
                      {c.evidence}
                    </div>
                  </td>
                  <td className="v">
                    <Ticks n={c.score} label={c.name} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2 className="tab-head">Communication</h2>
          <table className="ledger">
            <tbody>
              {['clarity', 'structure', 'conciseness', 'confidence'].map((k) => (
                <tr key={k}>
                  <td style={{ textTransform: 'capitalize' }}>{k}</td>
                  <td className="v">
                    <Ticks n={r.communication[k]} label={k} />
                  </td>
                </tr>
              ))}
              <tr>
                <td>Speaking pace</td>
                <td className="v">{coach.wpm ? `${coach.wpm} wpm` : '–'}</td>
              </tr>
              <tr>
                <td>You talking</td>
                <td className="v">{Math.round(coach.talkRatio * 100)}%</td>
              </tr>
              <tr>
                <td>Filler words</td>
                <td className="v">{coach.fillerPer100} per 100</td>
              </tr>
            </tbody>
          </table>
          <p className="note">{r.communication.notes}</p>
        </section>
        <section>
          <h2 className="tab-head">Strengths and gaps</h2>
          <ul className="list-plus">
            {r.top_strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <ul className="list-minus">
            {r.top_improvements.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <h3>Practise next</h3>
          <ul className="list-next">
            {r.practice_next.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      </div>

      <h2 className="tab-head">Question by question</h2>
      <div style={{ marginBottom: '3.5rem' }}>
        {r.questions.map((q) => {
          const p = qPlan(q.id);
          if (!p) return null;
          return (
            <article key={q.id} className={`record ${q.answered ? '' : 'unanswered'}`}>
              <div className="record-side">
                <div className="id">{q.id}</div>
                <div className="label meta">{p.competency}</div>
                <Ticks n={q.score} label={`${q.id} score`} />
                <div className="lookfor" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.8rem' }}>
                  <Knots used={followups[q.id] || 0} />
                  <span>{followups[q.id] || 0} of 2 follow-ups</span>
                </div>
              </div>
              <div>
                <p className="record-q">{p.question}</p>
                <div className="prov">
                  {jd(p.jd_point_id) && (
                    <span>
                      <b>Asked for {p.jd_point_id}</b>
                      {jd(p.jd_point_id).text}
                    </span>
                  )}
                  {rs(p.resume_point_id) && (
                    <span>
                      <b>Because of {p.resume_point_id}</b>
                      {rs(p.resume_point_id).text}
                    </span>
                  )}
                </div>
                <div className="record-answer">{q.answered ? q.answer_summary : 'Not answered in the time available.'}</div>
                <div className="star" aria-label="STAR structure">
                  {['situation', 'task', 'action', 'result'].map((k) => (
                    <span key={k} className={q.star?.[k] ? 'on' : ''}>
                      <i />
                      {k}
                    </span>
                  ))}
                </div>
                <div className={q.strengths.length && q.gaps.length ? 'two' : ''}>
                  {q.strengths.length > 0 && (
                    <ul className="list-plus">
                      {q.strengths.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                  {q.gaps.length > 0 && (
                    <ul className="list-minus">
                      {q.gaps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <p className="hint">
                  <b>To make it a 5</b>
                  {q.better_answer_hint}
                </p>
              </div>
            </article>
          );
        })}
      </div>

      <div className="cols2">
        <section>
          <h2 className="tab-head">Job description coverage</h2>
          <ul className="cov">
            {r.jd_coverage.map((c) => (
              <li key={c.jd_point_id} className={c.status}>
                <span className="line" aria-hidden="true" />
                <span className="id">{c.jd_point_id}</span>
                <span>
                  {jd(c.jd_point_id)?.text}
                  <span className="st">{c.status}</span>
                  <span className="nt">{c.note}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="legend">
            <span>
              <i /> Covered
            </span>
            <span>
              <i className="dash" style={{ borderTopColor: 'var(--ribbon)' }} /> Partial
            </span>
            <span>
              <i className="gapline" /> Missing
            </span>
          </div>
        </section>
        <section>
          <h2 className="tab-head">The call, measured by Agora</h2>
          <table className="ledger">
            <tbody>
              <tr>
                <td>Median response time</td>
                <td className="v">{latencies.length ? `${(med(latencies) / 1000).toFixed(2)} s` : '–'}</td>
              </tr>
              <tr>
                <td>Slowest turn</td>
                <td className="v">{latencies.length ? `${(Math.max(...latencies) / 1000).toFixed(2)} s` : '–'}</td>
              </tr>
              <tr>
                <td>Average round trip</td>
                <td className="v">{mode === 'live' && stats.length ? `${avg(stats.map((s) => s.rtt || 0))} ms` : '–'}</td>
              </tr>
              <tr>
                <td>Average interviewer audio delay</td>
                <td className="v">{mode === 'live' && stats.length ? `${avg(stats.map((s) => s.agentAudioDelay || 0))} ms` : '–'}</td>
              </tr>
              <tr>
                <td>Average avatar frame rate</td>
                <td className="v">{mode === 'live' && stats.length ? `${avg(stats.map((s) => s.avatarFps || 0))} fps` : '–'}</td>
              </tr>
            </tbody>
          </table>
          {mode !== 'live' && <p className="note">Rehearsal mode: response time is the language model round trip. Network and media figures are recorded in live interviews.</p>}
        </section>
      </div>

      {owner?.name && (
        <p className="credit" style={{ marginTop: '2rem' }}>
          Interview Room, designed and built by {owner.name}
          {owner.url && (
            <>
              {' · '}
              <a href={owner.url} target="_blank" rel="noreferrer">
                {owner.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
