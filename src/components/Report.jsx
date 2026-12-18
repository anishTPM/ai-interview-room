import { useState } from 'react';
import { Icon, Stamp } from './Marks.jsx';
import { Knots } from './Panels.jsx';
import OwnerLinks from './OwnerLinks.jsx';
import { callFigures } from '../lib/stats.js';

const SIGNAL_RED = { 'lean no': true, no: true };
const STAR = ['situation', 'task', 'action', 'result'];
/** Each list in the report shows at most this many items; the full report is in the PDF. */
const TOP = 3;

const Ticks = ({ n, label }) => (
  <span className="ticks" role="img" aria-label={`${label || 'Score'} ${n} of 5`}>
    {[1, 2, 3, 4, 5].map((i) => (
      <i key={i} className={i <= n ? 'on' : ''} />
    ))}
  </span>
);

/** Text cut to a few lines, with a toggle to read the rest. */
function More({ text, lines = 2, className = '' }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const long = text.length > lines * 90;
  return (
    <p className={`more ${className}`}>
      <span className={open || !long ? '' : `clamp clamp-${lines}`}>{text}</span>
      {long && (
        <button type="button" className="more-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </p>
  );
}

function QuestionCard({ q, plan, jd, rs, followups }) {
  const [open, setOpen] = useState(false);
  const [ideal, setIdeal] = useState(false);
  const used = followups[q.id] || 0;
  return (
    <article className={`qcard ${q.answered ? '' : 'unanswered'}`}>
      <header className="qcard-head">
        <span className="id">{q.id}</span>
        <span className="label">{plan.competency}</span>
        <Ticks n={q.score} label={`${q.id} score`} />
      </header>
      <p className="qcard-q">{plan.question}</p>
      <More className="qcard-a" text={q.answered ? q.answer_summary : 'Not answered in the time available.'} lines={2} />
      <div className="qcard-meta">
        <span className="star" aria-label="STAR structure">
          {STAR.map((k) => (
            <span key={k} className={q.star?.[k] ? 'on' : ''}>
              <i />
              {k[0].toUpperCase()}
            </span>
          ))}
        </span>
        <span className="lookfor">
          <Knots used={used} /> {used} of 2 follow-ups
        </span>
        {q.tone && (
          <span className="tone-tag" title={q.tone_note || undefined}>
            Tone: {q.tone}
          </span>
        )}
      </div>
      {q.better_answer_hint && (
        <div className="hint">
          <b>To make it a 5</b>
          <More text={q.better_answer_hint} lines={2} />
        </div>
      )}
      {q.ideal_answer && (
        <>
          <button type="button" className="more-btn" onClick={() => setIdeal((o) => !o)} aria-expanded={ideal}>
            {ideal ? 'Hide the ideal answer' : 'See an ideal answer'}
          </button>
          {ideal && (
            <blockquote className="ideal">
              <b>Ideal answer</b>
              {q.ideal_answer}
            </blockquote>
          )}
        </>
      )}
      <button type="button" className="more-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Hide details' : 'Why this question, strengths and gaps'}
      </button>
      {open && (
        <div className="qcard-details">
          <div className="prov">
            {jd(plan.jd_point_id) && (
              <span>
                <b>Asked for {plan.jd_point_id}</b> {jd(plan.jd_point_id).text}
              </span>
            )}
            {rs(plan.resume_point_id) && (
              <span>
                <b>Because of {plan.resume_point_id}</b> {rs(plan.resume_point_id).text}
              </span>
            )}
          </div>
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
      )}
    </article>
  );
}

export default function Report({ data, onRestart, owner }) {
  const { report: r, plan, jdPoints, followups = {}, coach, stats, latencies, mode, session, durationMs } = data;
  const [pdfState, setPdfState] = useState('');
  const jd = (id) => jdPoints.find((p) => p.id === id);
  const rs = (id) => plan.resume_highlights.find((p) => p.id === id);
  const qPlan = (id) => plan.questions.find((q) => q.id === id);
  const fuTotal = Object.values(followups).reduce((a, b) => a + b, 0);
  const calls = callFigures({ mode, stats, latencies });
  // Reports saved in the browser before these sections existed have none of them.
  const assessment = r.assessment || [];
  const insights = r.key_insights || [];

  const downloadPdf = async () => {
    setPdfState('busy');
    try {
      const { buildReportPdf } = await import('../lib/reportPdf.js');
      const doc = await buildReportPdf(data, { site: window.location.origin, now: new Date() });
      doc.save(`interview-report-${new Date().toISOString().slice(0, 10)}.pdf`);
      setPdfState('');
    } catch (e) {
      console.error(e);
      setPdfState('The PDF could not be created. Try again, or use your browser’s Print → Save as PDF.');
    }
  };

  return (
    <div className="report">
      <header className="report-bar">
        <a className="wordmark" href="/" aria-label="Interview Room, home">
          <span>Interview Room</span>
        </a>
        <span className="label">Your report</span>
        <div className="acts">
          <button className="btn-line" onClick={downloadPdf} disabled={pdfState === 'busy'}>
            <Icon name="download" />
            {pdfState === 'busy' ? 'Preparing PDF…' : 'Download PDF'}
          </button>
          <button className="btn-ribbon" onClick={onRestart}>
            Practice again
          </button>
        </div>
      </header>
      {pdfState && pdfState !== 'busy' && (
        <p className="error" role="alert">
          {pdfState}
        </p>
      )}

      <section className="verdict">
        <div className="score">
          <span className="figure">{r.overall_score}</span>
          <span className="label">out of 100</span>
        </div>
        <div>
          <h1 className="display">{r.headline}</h1>
          <More text={r.summary} lines={3} />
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
        <Stamp rim="· HIRING SIGNAL · HIRING SIGNAL ·" center={r.hire_signal.toUpperCase()} red={!!SIGNAL_RED[r.hire_signal]} size={140} rotate={-10} label={`Hiring signal: ${r.hire_signal}`} />
      </section>

      <div className="cols3">
        <section>
          <h2 className="tab-head">Assessment scores</h2>
          <ul className="ascores">
            {assessment.map((a) => (
              <li key={a.key}>
                <span className="ascore-name">{a.name}</span>
                <span className="ascore-v tnum">{a.score === null ? '–' : a.score}</span>
                <span className="ascore-bar" aria-hidden="true">
                  <i style={{ width: `${a.score ?? 0}%` }} />
                </span>
                {a.reason && (
                  <span className="clamp clamp-2 note" title={a.reason}>
                    {a.reason}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="note">Your overall score is the average of these six, out of 100.</p>
        </section>
        <section>
          <h2 className="tab-head">Tone and communication</h2>
          {r.communication.tone && (
            <p className="tone-line">
              Overall tone <b>{r.communication.tone}</b>
            </p>
          )}
          <dl className="comm">
            {['clarity', 'structure', 'conciseness', 'confidence'].map((k) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>
                  <Ticks n={r.communication[k]} label={k} />
                </dd>
              </div>
            ))}
            <div>
              <dt>Pace</dt>
              <dd>{coach.wpm ? `${coach.wpm} wpm` : '–'}</dd>
            </div>
            <div>
              <dt>You talking</dt>
              <dd>{Math.round(coach.talkRatio * 100)}%</dd>
            </div>
            <div>
              <dt>Fillers</dt>
              <dd>{coach.fillerPer100} / 100 words</dd>
            </div>
          </dl>
          <More className="note" text={r.communication.notes} lines={2} />
        </section>
        <section>
          {r.sentiment && (
            <>
              <h2 className="tab-head">Sentiment</h2>
              <p className={`sentiment ${r.sentiment.overall}`}>
                <b>{r.sentiment.overall}</b>
                <span>engagement {r.sentiment.engagement}</span>
              </p>
              <More className="note" text={r.sentiment.details} lines={2} />
            </>
          )}
          {insights.length > 0 && (
            <>
              <h2 className="tab-head insights-head">Key insights</h2>
              <ul className="list-next">
                {insights.slice(0, 5).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <h2 className="tab-head">Question by question</h2>
      <div className="qgrid">
        {r.questions.map((q) => {
          const p = qPlan(q.id);
          return p ? <QuestionCard key={q.id} q={q} plan={p} jd={jd} rs={rs} followups={followups} /> : null;
        })}
      </div>

      <div className="cols3">
        <section>
          <h2 className="tab-head">Strengths</h2>
          <ul className="list-plus">
            {r.top_strengths.slice(0, TOP).map((s) => (
              <li key={s} className="clamp clamp-2">
                {s}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="tab-head">Gaps</h2>
          <ul className="list-minus">
            {r.top_improvements.slice(0, TOP).map((s) => (
              <li key={s} className="clamp clamp-2">
                {s}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="tab-head">Practise next</h2>
          <ul className="list-next">
            {r.practice_next.slice(0, TOP).map((s) => (
              <li key={s} className="clamp clamp-2">
                {s}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="cols2">
        <section>
          <h2 className="tab-head">Job description coverage</h2>
          <ul className="cov compact">
            {r.jd_coverage.map((c) => (
              <li key={c.jd_point_id} className={c.status} title={c.note}>
                <span className="line" aria-hidden="true" />
                <span className="id">{c.jd_point_id}</span>
                <span className="clamp clamp-1">{jd(c.jd_point_id)?.text}</span>
                <span className="st">{c.status}</span>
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
          <dl className="call-figures">
            {calls.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd className="tnum">{v}</dd>
              </div>
            ))}
          </dl>
          {mode !== 'live' && <p className="note">Rehearsal mode: response time is the language model round trip. Network and media figures are recorded in live interviews.</p>}
        </section>
      </div>

      {owner?.name && (
        <p className="credit" style={{ marginTop: '2rem' }}>
          Interview Room, designed and built by {owner.name}
          {(owner.url || owner.linkedin) && ' · '}
          <OwnerLinks owner={owner} />
        </p>
      )}
    </div>
  );
}
