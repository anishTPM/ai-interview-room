import { useEffect, useRef } from 'react';

const fmtTime = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------------- Transcript, kept as a ledger ----------------
export function TranscriptPanel({ items, startedAt, names }) {
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [items]);
  if (!items.length) return <p className="empty">The conversation is written down here as you talk.</p>;
  return (
    <div className="transcript" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`entry ${t.role} ${t.final ? '' : 'partial'}`}>
          <span className="when">{startedAt ? fmtTime(t.startedAt - startedAt) : ''}</span>
          <div>
            <div className="who">
              {t.role === 'user' ? names.user : names.agent}
              {t.label?.question_id && (
                <span className={`qtag ${t.label.kind}`}>
                  {t.label.question_id}
                  {t.label.kind === 'followup' ? ` · follow-up ${t.label.followup_index || ''} of 2` : t.label.kind === 'clarification' ? ' · rephrased' : ''}
                </span>
              )}
              {t.label?.kind === 'closing' && <span className="qtag">Wrap-up</span>}
            </div>
            <div className="txt">{t.text}</div>
            {t.label?.note && t.label.kind === 'followup' && <div className="probe">{t.label.note}</div>}
          </div>
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}

// ---------------- The question ribbon: why each question is asked ----------------
function RibbonSegment({ status, last }) {
  // Drawn in CSS so the ring stays round at any row height.
  return (
    <>
      {!last && <span className={`qr-rail ${status === 'done' ? 'known' : ''}`} aria-hidden="true" />}
      <span className={`qr-ring ${status}`} aria-hidden="true" />
    </>
  );
}

export function Knots({ used }) {
  return (
    <span className="knots" role="img" aria-label={`${used} of 2 follow-ups used`}>
      <i className={used >= 1 ? 'on' : ''} />
      <i className={used >= 2 ? 'on' : ''} />
    </span>
  );
}

export function QuestionRibbon({ plan, jdPoints, currentId, followups, asked }) {
  if (!plan) {
    return (
      <>
        <p className="empty">Once you share your résumé, each question appears here with the job point and the résumé fact it came from.</p>
        <h3 style={{ marginTop: '1.4rem' }}>What the role is assessed on</h3>
        <ul className="jd-ledger">
          {jdPoints.map((p) => (
            <li key={p.id} style={{ gridTemplateColumns: '3rem 1fr' }}>
              <span className="id">{p.id}</span>
              <span>
                {p.text} <span className={`w ${p.weight}`}>{p.weight === 'must' ? 'Must' : 'Nice'}</span>
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  const jd = (id) => jdPoints.find((p) => p.id === id);
  const rs = (id) => plan.resume_highlights.find((p) => p.id === id);
  return (
    <ol className="qribbon">
      {plan.questions.map((q, i) => {
        const status = q.id === currentId ? 'now' : asked.has(q.id) ? 'done' : 'next';
        return (
          <li key={q.id} className={`qr-item ${status}`}>
            <div className="qr-line">
              <RibbonSegment status={status} last={i === plan.questions.length - 1} />
            </div>
            <div className="qr-body">
              <div className="qr-top">
                <span className="id">{q.id}</span>
                <span className="meta">{q.competency}</span>
                <span className="qr-st">{status === 'now' ? 'Asking now' : status === 'done' ? 'Asked' : 'Planned'}</span>
              </div>
              <p className="qr-q">{q.question}</p>
              <div className="prov">
                {jd(q.jd_point_id) && (
                  <span>
                    <b>{q.jd_point_id}</b>
                    {jd(q.jd_point_id).text}
                  </span>
                )}
                {rs(q.resume_point_id) && (
                  <span>
                    <b>{q.resume_point_id}</b>
                    {rs(q.resume_point_id).text}
                  </span>
                )}
              </div>
              {status !== 'next' && (
                <div className="lookfor" style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Knots used={followups[q.id] || 0} />
                  <span>Listening for {q.look_for.join(', ').toLowerCase()}</span>
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------- Agora call record ----------------
const NQ = ['unknown', 'excellent', 'good', 'poor', 'bad', 'very bad', 'down'];
const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const p90 = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))];
};
const sec = (ms) => (ms ? `${(ms / 1000).toFixed(2)} s` : '–');

function Trace({ values, max = undefined }) {
  const v = values.slice(-60);
  if (v.length < 2) return null;
  const m = max ?? Math.max(1, ...v) * 1.15;
  const w = 200;
  const h = 26;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * w},${h - (Math.min(y, m) / m) * (h - 3) - 1.5}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <polyline points={pts} fill="none" stroke="var(--ribbon)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function AgoraStats({ mode, stats, latencies }) {
  const last = stats[stats.length - 1] || {};
  const series = (k) => stats.map((s) => s[k] || 0);
  return (
    <>
      <div className="block">
        <h3>Interviewer response time</h3>
        <div className="figures">
          <div>
            <span className="figure red">{sec(median(latencies))}</span>
            <span className="label">Median</span>
          </div>
          <div>
            <span className="figure">{sec(p90(latencies))}</span>
            <span className="label">90th percentile</span>
          </div>
          <div>
            <span className="figure">{latencies.length}</span>
            <span className="label">Turns</span>
          </div>
        </div>
        <div className="latency" role="img" aria-label="Response time for each turn">
          {latencies.slice(-28).map((ms, i) => (
            <i key={i} className={ms >= 2500 ? 'slow' : ''} style={{ height: `${Math.min(100, (ms / 4000) * 100)}%` }} title={`${ms} ms`} />
          ))}
        </div>
        <p className="note">From the moment you stop talking until the interviewer starts.{mode !== 'live' ? ' Rehearsal mode measures the language model round trip.' : ''} Hatched bars took longer than 2.5 s.</p>
      </div>

      {mode !== 'live' ? (
        <p className="empty">Network, audio and avatar video measurements from the Agora SDK appear here in a live interview.</p>
      ) : (
        <div className="block">
          <h3>Call quality, from the Agora SDK</h3>
          <table className="ledger">
            <tbody>
              <tr>
                <td>Network up / down</td>
                <td className="sp" />
                <td className="v">
                  {NQ[last.netUp] || '–'} / {NQ[last.netDown] || '–'}
                </td>
              </tr>
              <tr>
                <td>Round-trip time</td>
                <td className="sp">
                  <Trace values={series('rtt')} />
                </td>
                <td className="v">{last.rtt ?? 0} ms</td>
              </tr>
              <tr>
                <td>Interviewer audio delay</td>
                <td className="sp">
                  <Trace values={series('agentAudioDelay')} />
                </td>
                <td className="v">{last.agentAudioDelay ?? 0} ms</td>
              </tr>
              <tr>
                <td>Audio packet loss</td>
                <td className="sp">
                  <Trace values={series('agentAudioLoss')} max={10} />
                </td>
                <td className="v">{(+last.agentAudioLoss || 0).toFixed(1)}%</td>
              </tr>
              <tr>
                <td>Avatar video</td>
                <td className="sp">
                  <Trace values={series('avatarFps')} max={32} />
                </td>
                <td className="v">{last.avatarRes ? `${last.avatarRes}, ${last.avatarFps || 0} fps` : 'No video'}</td>
              </tr>
              <tr>
                <td>Avatar bitrate</td>
                <td className="sp">
                  <Trace values={series('avatarKbps')} />
                </td>
                <td className="v">{last.avatarKbps ?? 0} kbps</td>
              </tr>
              <tr>
                <td>Your microphone uplink</td>
                <td className="sp" />
                <td className="v">{last.micKbps ?? 0} kbps</td>
              </tr>
              <tr>
                <td>Total down / up</td>
                <td className="sp" />
                <td className="v">
                  {last.downlinkKbps ?? 0} / {last.uplinkKbps ?? 0} kbps
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------- Your delivery ----------------
export function CoachPanel({ m, plan }) {
  const ratio = Math.round(m.talkRatio * 100);
  const fillers = Object.entries(m.fillers)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  return (
    <>
      <div className="block">
        <h3>Who's talking</h3>
        <div className="ratio" role="img" aria-label={`You ${ratio} percent, interviewer ${100 - ratio} percent`}>
          <i style={{ width: `${ratio}%` }} />
        </div>
        <div className="ratio-legend">
          <span>You {ratio}%</span>
          <span>Interviewer {100 - ratio}%</span>
        </div>
        <p className="note">In a strong interview you talk for roughly 60 to 75% of the time.</p>
      </div>
      <div className="block">
        <table className="ledger">
          <tbody>
            <tr>
              <td>Speaking pace</td>
              <td className="v">{m.wpm ? `${m.wpm} words / min` : '–'}</td>
            </tr>
            <tr>
              <td>Average answer length</td>
              <td className="v">{m.avgAnswerWords ? `${m.avgAnswerWords} words` : '–'}</td>
            </tr>
            <tr>
              <td>Filler words</td>
              <td className="v">{m.fillerPer100} per 100 words</td>
            </tr>
            <tr>
              <td>Pause before answering</td>
              <td className="v">{m.avgThinkSec ? `${m.avgThinkSec} s` : '–'}</td>
            </tr>
          </tbody>
        </table>
        {fillers.length > 0 && (
          <p className="note">
            Heard most: {fillers.map(([f, n]) => `“${f}” ${n}×`).join(', ')}
          </p>
        )}
      </div>
      {plan && (
        <div className="block">
          <h3>Answer depth, in words</h3>
          {plan.questions.map((q) => {
            const w = m.perQuestion[q.id] || 0;
            return (
              <div key={q.id} className="depth">
                <span className="label red" style={{ fontSize: '0.75rem' }}>
                  {q.id}
                </span>
                <span className="bar">
                  <i style={{ width: `${Math.min(100, (w / 300) * 100)}%` }} />
                </span>
                <em>{w || ''}</em>
              </div>
            );
          })}
          <p className="note">Around 120 to 250 words leaves room for the situation, your action and a measured result.</p>
        </div>
      )}
    </>
  );
}
