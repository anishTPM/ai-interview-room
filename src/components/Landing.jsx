import { useEffect, useRef, useState } from 'react';
import { goTo, load, save } from '../lib/persist.js';
import { api } from '../lib/api.js';
import { useStats } from '../lib/useStats.js';
import { Icon } from './Marks.jsx';
import RibbonStory from './RibbonStory.jsx';
import OwnerLinks from './OwnerLinks.jsx';
import RequestCode from './RequestCode.jsx';
import InterviewerPreview from './InterviewerPreview.jsx';

const SAMPLE_JD = `Technical Program Manager, Payments Platform

About the role
You will drive complex, cross-functional programs across our payments platform, partnering with engineering, product, risk and finance to deliver reliable, secure and scalable payment experiences for millions of customers.

What you'll do
- Own end-to-end delivery of multi-team programs, from planning and scoping through launch and post-launch review
- Build and maintain roadmaps, identify cross-team dependencies and manage risks proactively
- Drive technical discussions on system design trade-offs with senior engineers and architects
- Define program metrics and communicate status clearly to executives and stakeholders
- Improve engineering processes and delivery predictability across Agile teams
- Lead incident follow-ups and reliability initiatives for critical payment flows

What we're looking for
- 8+ years of program or project management in software, with at least 3 years as a TPM
- Strong understanding of distributed systems, APIs and payment gateways
- Proven ability to influence without authority across senior stakeholders
- Data-driven: comfortable with delivery metrics, forecasting and OKRs
- Excellent written and verbal communication`;

const SAMPLE_RIBBON = [
  { k: 'Job post', t: 'Manage cross-team risks', d: 'A line from the job you paste.', state: 'known' },
  { k: 'Your résumé', t: 'Led a project with several teams', d: 'Something you did.', state: 'known' },
  { k: 'Question', t: 'Tell me about a risk that nearly delayed a launch.', d: 'Asked because of both.', state: 'known' },
  { k: 'Follow-up', t: 'What did you do, personally?', d: 'Only if your answer needs more. Two at most.', state: 'inferred' },
  { k: 'Your report', t: 'Score and tips', d: 'For every answer you gave.', state: 'pending' },
];

/** Whether the demo's own video minutes still cover a 90-second trial (with a little slack). */
function demoVideoAvailable(cfg, stats) {
  if (cfg.mode !== 'live' || !cfg.avatar) return false;
  const left = stats?.videoMinutesLeft;
  return left == null || left >= 2;
}

const INTERVIEWERS = {
  video: { title: 'Video interviewer', line: 'A real-looking person on video: a free 90-second trial, or a full interview with your own Anam key.' },
  illustrated: { title: 'Illustrated interviewer', line: 'An animated drawing that speaks, nods and reacts. Free.' },
  voice: { title: 'Voice only', line: 'Her voice and a speaking orb. Lightest on your connection.' },
};

function interviewerKind(cfg, chosen) {
  if (chosen) return INTERVIEWERS[chosen].title.toLowerCase().replace(' interviewer', '');
  return cfg.mode !== 'live' ? 'rehearsal voice' : 'chosen on the next steps';
}

/** A code from the link, e.g. /?code=T10-ABC-DEF, so a shared link fills the code box. */
function codeFromLink() {
  const c = new URLSearchParams(window.location.search).get('code');
  return c ? c.trim().toUpperCase().slice(0, 40) : '';
}

/** How busy the interview rooms are, in plain words, plus how many interviews have been held. */
function RoomStatus({ stats }) {
  if (!stats) return <div className="rooms" aria-busy="true" />;
  const { live, capacity, waiting = 0, total } = stats;
  const free = Math.max(0, capacity - live);
  return (
    <section className="rooms" aria-label="Interview rooms">
      <h2 className="label">Interview rooms</h2>
      <div className="room-slots" role="img" aria-label={`${live} of ${capacity} rooms in use`}>
        {Array.from({ length: capacity }).map((_, i) => (
          <span key={i} className={`slot ${i < live ? 'busy' : ''}`}>
            {i < live ? 'In use' : 'Free'}
          </span>
        ))}
      </div>
      <p className={`rooms-state ${free ? 'ok' : 'full'}`}>
        {free ? `${free === capacity ? 'All rooms free' : `${free} room free`}. You can start now.` : waiting ? `All rooms busy. ${waiting} ${waiting === 1 ? 'person' : 'people'} waiting. You'll join the line.` : "All rooms busy. You'll be first in line."}
      </p>
      <p className="rooms-total">
        <span className="tnum">{total}</span> {total === 1 ? 'interview' : 'interviews'} so far
      </p>
    </section>
  );
}

/** People on the site now and page views so far, from PostHog. Hidden when the server has no counts. */
function SiteVisitors({ visitors }) {
  if (!visitors) return null;
  const { live, pageViews } = visitors;
  const fmt = (n) => n.toLocaleString('en');
  return (
    <section className="site-visitors" aria-label="Visitors">
      <h2 className="label">On the site</h2>
      <p className="visitors-live">
        <span className={`live-dot ${live ? 'on' : ''}`} aria-hidden="true" />
        <span className="tnum">{fmt(live)}</span> {live === 1 ? 'person' : 'people'} here now
      </p>
      <p className="rooms-total">
        <span className="tnum">{fmt(pageViews)}</span> {pageViews === 1 ? 'page view' : 'page views'} so far
      </p>
    </section>
  );
}

const PATHS = { code: '/', jd: '/job', ready: '/ready' };

/** The step the address asks for, if the visitor has got that far; otherwise the furthest step they reached. */
function stepFromPath(terms, session) {
  const p = window.location.pathname.replace(/\/$/, '');
  if (p === '/ready' && terms && session) return 'ready';
  if ((p === '/job' || p === '/ready') && terms) return 'jd';
  if (p === '/room' || p === '/report') return session && terms ? 'ready' : terms ? 'jd' : 'code';
  return 'code';
}

export default function Landing({ cfg, onReady }) {
  const stats = useStats();
  const saved = useState(() => load().landing || {})[0];
  const [code, setCode] = useState(() => codeFromLink() || saved.code || '');
  const [terms, setTerms] = useState(saved.terms || null);
  const [form, setForm] = useState(saved.form || { candidateName: '', role: '', company: '', jd: '' });
  const [session, setSession] = useState(saved.session || null);
  const [step, setStep] = useState(() => (codeFromLink() ? 'code' : stepFromPath(terms, session))); // code | jd | ready
  const [ivName, setIvName] = useState(saved.ivName || 'Maya'); // the illustrated or voice interviewer's name
  const [videoMode, setVideoMode] = useState(saved.videoMode || 'trial'); // trial | own
  // The visitor's own Anam key: kept in memory only, never saved in the browser.
  const [own, setOwn] = useState({ apiKey: '', avatars: /** @type {Array<{ id: string, name: string, variant: string, imageUrl: string }> | null} */ (null), avatarId: '', loading: false });
  const [picked, setPicked] = useState(saved.interviewer || null); // video | illustrated | voice
  const [qType, setQType] = useState(saved.questionType || 'mixed');
  const [resumeFile, setResumeFile] = useState(/** @type {File | null} */ (null)); // a File can't be saved, so a refresh needs it again
  const [prepared, setPrepared] = useState(saved.prepared || null); // { sessionId, questionType, fileName } once the server has the plan
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Each step has its own address, so refresh and Back work. Progress is kept for 30 minutes.
  const demoVideo = demoVideoAvailable(cfg, stats);
  const trialSeconds = cfg.trial?.seconds || 90;
  const trialAvatar = cfg.trial?.avatar || null;
  const videoPossible = cfg.mode === 'live'; // with the demo's minutes, or the visitor's own Anam key
  // The access code decides which modes this visitor may use; codes made before modes existed allow all three.
  const allowedModes = terms?.modes?.length ? terms.modes : ['video', 'illustrated', 'voice'];
  const canUse = (mode) => allowedModes.includes(mode) && (mode !== 'video' || videoPossible);
  const fallback = ['video', 'illustrated', 'voice'].find((m) => canUse(m) && (m !== 'video' || demoVideo)) || allowedModes.find(canUse) || 'illustrated';
  const chosen = picked && canUse(picked) ? picked : fallback;

  // The plan on the server belongs to this session; a new job (new session) needs the résumé again.
  const preparedHere = prepared && session && prepared.sessionId === session.id ? prepared : null;

  const ownAvatar = own.avatars?.find((a) => a.id === own.avatarId) || null;
  const useTrial = videoMode === 'trial' && demoVideo;
  // Who interviews: the avatar's name for video, otherwise the name typed here (also used for a trial avatar with no name set).
  const typedName = ivName.trim() || 'Maya';
  const interviewerName = chosen !== 'video' ? typedName : useTrial ? trialAvatar?.name || typedName : ownAvatar?.name || '';
  const who = interviewerName || 'Your interviewer';
  const askName = chosen !== 'video' || (useTrial && !trialAvatar);

  const showAvatars = async () => {
    setErr('');
    const key = own.apiKey.trim();
    if (key.length < 16) return setErr('Paste your full Anam API key first.');
    setOwn((o) => ({ ...o, loading: true }));
    try {
      const { avatars } = await api.anamAvatars(key);
      setOwn((o) => ({ ...o, loading: false, avatars, avatarId: avatars.some((a) => a.id === o.avatarId) ? o.avatarId : avatars[0]?.id || '' }));
      if (!avatars.length) setErr('That Anam account has no avatars yet. Add one in Anam Lab, then try again.');
    } catch (e) {
      setOwn((o) => ({ ...o, loading: false, avatars: null }));
      setErr(e.message);
    }
  };

  const pickResume = (file) => {
    setErr('');
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return setErr('That file is over 8 MB. Use a smaller PDF or a text file.');
    setResumeFile(file);
  };

  const goToRoom = async () => {
    setErr('');
    /** @type {{ mode: 'trial' } | { mode: 'own', apiKey: string, avatarId: string, avatarName: string } | null} */
    let video = null;
    if (chosen === 'video') {
      if (useTrial) video = { mode: 'trial' };
      else if (!ownAvatar) return setErr(demoVideo ? 'Paste your Anam key, press "Show my avatars" and pick one, or choose the trial.' : 'The free video trials are used up this month. Add your own Anam key and pick an avatar, or choose another interviewer.');
      else video = { mode: 'own', apiKey: own.apiKey.trim(), avatarId: ownAvatar.id, avatarName: ownAvatar.name };
    }
    // Plan the questions now, unless the server already has a plan for this résumé and question type.
    const upToDate = preparedHere && !resumeFile && preparedHere.questionType === qType;
    if (!upToDate) {
      if (!resumeFile) return setErr(preparedHere ? 'Choose your résumé again to change the question type.' : 'Choose your résumé first (PDF or text).');
      setPreparing(true);
      try {
        await api.prepare(session.id, resumeFile, qType);
        setPrepared({ sessionId: session.id, questionType: qType, fileName: resumeFile.name });
        setResumeFile(null);
      } catch (e) {
        setPreparing(false);
        return setErr(e.message);
      }
      setPreparing(false);
    }
    onReady({ ...session, interviewer: chosen, interviewerName, questionType: qType, video, trialSeconds });
  };

  const firstStep = useRef(true);
  useEffect(() => {
    goTo(PATHS[step], !firstStep.current); // the first render only corrects the address, without a history entry
    firstStep.current = false;
  }, [step]);
  useEffect(() => {
    save({ landing: { code, terms, form, session, ivName, videoMode, interviewer: picked, questionType: qType, prepared } });
  }, [code, terms, form, session, ivName, videoMode, picked, qType, prepared]);
  useEffect(() => {
    const onPop = () => setStep(stepFromPath(terms, session));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [terms, session]);

  const checkCode = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const t = await api.checkCode(code);
      setTerms(t);
      setStep('jd');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const submitJd = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const s = await api.createSession({ ...form, code: terms.code });
      setSession({ ...s, ...form, code: terms.code });
      setStep('ready');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  
  return (
    <div className="shell">
      <aside className="rail">
        <a className="wordmark" href="/" aria-label="Interview Room, home">
          <span>
            Interview
            <br />
            Room
          </span>
        </a>

        <dl className="terms" aria-label="Your session">
          <div>
            <dt>Access code</dt>
            <dd className={terms ? 'tnum' : 'pending'}>{terms ? terms.code : 'Not entered yet'}</dd>
          </div>
          <div>
            <dt>Interview length</dt>
            <dd className={terms ? '' : 'pending'}>{terms ? `${terms.minutes} minutes` : 'Set by your code'}</dd>
          </div>
          <div>
            <dt>Questions</dt>
            <dd className={terms ? '' : 'pending'}>{terms ? `${terms.questions}, at most 2 follow-ups each` : 'Set by your code'}</dd>
          </div>
          {step === 'ready' && (
            <div>
              <dt>Question type</dt>
              <dd>{(cfg.questionTypes || []).find((t) => t.id === qType)?.label || 'Mixed'}</dd>
            </div>
          )}
          <div>
            <dt>Interviewer</dt>
            <dd>{step === 'ready' ? `${interviewerName}, ${interviewerKind(cfg, chosen)}` : interviewerKind(cfg, null)}</dd>
          </div>
        </dl>

        <RoomStatus stats={stats} />
        <SiteVisitors visitors={stats?.visitors} />

        <div className="credit">
          {cfg.owner?.name && (
            <p>
              Designed and built by {cfg.owner.name}
              {(cfg.owner.url || cfg.owner.linkedin) && <br />}
              <OwnerLinks owner={cfg.owner} />
            </p>
          )}
          {cfg.version && <p className="version tnum">Version {cfg.version}</p>}
        </div>
      </aside>

      <main className="main">
        <a className="wordmark mobile-mark" href="/" aria-hidden="true" tabIndex={-1}>
          <span>Interview Room</span>
        </a>
        {step === 'code' && (
          <>
            <h1 className="display hero-title">
              <span className="hero-line">Practice the exact interview…</span>
              <span className="hero-line">…you are walking into</span>
            </h1>
            <p className="italic hero-sub">Paste a job post, share your résumé, and talk to a live AI interviewer. Get a scored report when you finish.</p>

            <div className="checkin-row">
              <form className="checkin" onSubmit={checkCode}>
                <label className="sr-only" htmlFor="code">
                  Access code
                </label>
                <input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Your access code" autoComplete="off" spellCheck="false" required />
                <button className="btn-ribbon" disabled={busy || !code.trim()}>
                  {busy ? 'Checking…' : 'Start'}
                  <Icon name="arrow" />
                </button>
              </form>
              {cfg.owner?.linkedin && <RequestCode owner={cfg.owner} />}
            </div>
            {err ? (
              <p className="error" role="alert" style={{ maxWidth: 560, marginTop: '0.9rem' }}>
                {err}
              </p>
            ) : (
              <p className="checkin-help">No code yet? Ask {cfg.owner?.name || 'the site owner'} for one. It sets how long your interview lasts. Use headphones and a mic.</p>
            )}

            <section className="sample" aria-label="How it works">
              <div className="sample-tab">How it works</div>
              <RibbonStory nodes={SAMPLE_RIBBON} />
              <div className="legend">
                <span>
                  <i /> Always
                </span>
                <span>
                  <i className="dash" /> If needed
                </span>
                <span>
                  <i className="gapline" /> At the end
                </span>
              </div>
              <p className="sample-note">Example. Your questions come from your own job post and résumé.</p>
            </section>
          </>
        )}

        {step === 'jd' && (
          <form className="form" onSubmit={submitJd}>
            <div className="step-head">
              <h1 className="display step-title">Paste the job post</h1>
            </div>
            <p className="italic" style={{ marginTop: '-0.6rem', maxWidth: '60ch' }}>
              The interviewer asks questions for this exact role.
            </p>
            <div className="row2">
              <label>
                <span className="label">Your first name</span>
                <input value={form.candidateName} onChange={set('candidateName')} placeholder="So the interviewer can greet you" required autoComplete="given-name" />
              </label>
              <label>
                <span className="label">Role</span>
                <input value={form.role} onChange={set('role')} placeholder="Technical Program Manager" required />
              </label>
            </div>
            <div className="row2">
              <label>
                <span className="label">Company, optional</span>
                <input value={form.company} onChange={set('company')} placeholder="Acme Pay" />
              </label>
            </div>
            <label>
              <span className="label">Job description</span>
              <textarea value={form.jd} onChange={set('jd')} rows={12} placeholder="Paste the full posting: responsibilities and requirements" required />
            </label>
            {err && (
              <p className="error" role="alert">
                {err}
              </p>
            )}
            <div className="form-foot">
              <button className="btn-ribbon" disabled={busy}>
                {busy ? 'Reading…' : 'Continue'}
                <Icon name="arrow" />
              </button>
              <button type="button" className="btn-text" onClick={() => setForm((f) => ({ ...f, jd: SAMPLE_JD, role: f.role || 'Technical Program Manager', company: f.company || 'Acme Pay' }))}>
                Use a sample TPM posting
              </button>
              <button type="button" className="btn-text" onClick={() => { setStep('code'); setTerms(null); setErr(''); }}>
                Use a different code
              </button>
            </div>
          </form>
        )}

        {step === 'ready' && session && (
          <>
            <div className="step-head">
              <h1 className="display step-title">
                {session.role}
                {session.company ? <span className="italic" style={{ fontFamily: 'var(--text)', fontSize: '0.45em', display: 'block', marginTop: '0.6rem' }}>at {session.company}</span> : null}
              </h1>
            </div>
            <h2 className="tab-head">What you'll be asked about</h2>
            <ul className="jd-ledger">
              {session.jdPoints.map((p) => (
                <li key={p.id}>
                  <span className="id">{p.id}</span>
                  <span>{p.text}</span>
                  <span className={`w ${p.weight}`}>{p.weight === 'must' ? 'Must have' : 'Nice to have'}</span>
                </li>
              ))}
            </ul>
            <section className="prep-block" aria-labelledby="resume-head">
              <h2 className="tab-head" id="resume-head">Your résumé</h2>
              <label className={`resume-pick ${resumeFile || preparedHere ? 'has' : ''}`}>
                <input type="file" accept=".pdf,.txt,application/pdf,text/plain" onChange={(e) => pickResume(e.target.files?.[0] || null)} />
                <Icon name="doc" />
                <span className="resume-pick-text">
                  <b>{resumeFile ? resumeFile.name : preparedHere ? prepared.fileName : 'Choose your résumé'}</b>
                  <span>{resumeFile || preparedHere ? 'Choose another file to change it' : 'PDF or text file. Read once to plan your questions, never stored.'}</span>
                </span>
              </label>
            </section>
            <fieldset className="choose-type">
              <legend className="tab-head">Question type</legend>
              <div className="type-chips">
                {(cfg.questionTypes || []).map((t) => (
                  <label key={t.id} className={`type-chip ${qType === t.id ? 'on' : ''}`}>
                    <input type="radio" name="question-type" value={t.id} checked={qType === t.id} onChange={() => setQType(t.id)} />
                    {t.label}
                  </label>
                ))}
              </div>
              <p className="type-hint">{(cfg.questionTypes || []).find((t) => t.id === qType)?.hint}</p>
            </fieldset>
            <fieldset className="choose-interviewer">
              <legend className="tab-head">Choose your interviewer</legend>
              {Object.entries(INTERVIEWERS).map(([key, info]) => {
                const inCode = allowedModes.includes(key);
                const disabled = !canUse(key);
                let note = null;
                if (!inCode) note = 'Not included with your access code.';
                else if (key === 'video' && !videoPossible) note = 'Available in live interviews only.';
                return (
                  <label key={key} className={`pick ${chosen === key ? 'on' : ''} ${disabled ? 'off' : ''}`}>
                    <input type="radio" name="interviewer" value={key} checked={chosen === key} disabled={disabled} onChange={() => setPicked(key)} />
                    <span className="pick-preview" aria-hidden="true">
                      <InterviewerPreview kind={/** @type {'video' | 'illustrated' | 'voice'} */ (key)} image={ownAvatar?.imageUrl || trialAvatar?.imageUrl || ''} name={key === 'video' ? interviewerName : typedName} />
                    </span>
                    <span className="pick-mark" aria-hidden="true" />
                    <span className="pick-body">
                      <b>{info.title}</b>
                      <span>{info.line}</span>
                      {note && <span className="pick-note">{note}</span>}
                    </span>
                  </label>
                );
              })}
            </fieldset>
            {chosen === 'video' && videoPossible && (
              <fieldset className="video-way">
                <legend className="label">How would you like the video interviewer?</legend>
                <label className={`way ${useTrial ? 'on' : ''} ${demoVideo ? '' : 'off'}`}>
                  <input type="radio" name="video-way" checked={useTrial} disabled={!demoVideo} onChange={() => setVideoMode('trial')} />
                  <span className="pick-mark" aria-hidden="true" />
                  <span className="pick-body">
                    <b>Free trial: {trialSeconds} seconds, one question</b>
                    <span>{trialAvatar ? `With ${trialAvatar.name}, the demo's video interviewer.` : "With the demo's video interviewer."} No small talk: one question, then your feedback.</span>
                    {!demoVideo && <span className="pick-note">The free video trials are used up this month.</span>}
                  </span>
                </label>
                <label className={`way ${useTrial ? '' : 'on'}`}>
                  <input type="radio" name="video-way" checked={!useTrial} onChange={() => setVideoMode('own')} />
                  <span className="pick-mark" aria-hidden="true" />
                  <span className="pick-body">
                    <b>Full {terms.minutes}-minute interview with my own Anam key</b>
                    <span>Pick any avatar on your Anam account. The video minutes come from your account.</span>
                  </span>
                </label>
              </fieldset>
            )}
            {chosen === 'video' && videoPossible && !useTrial && (
              <section className="own-key" aria-labelledby="own-key-head">
                <h3 id="own-key-head">Your Anam key</h3>
                <ol className="own-steps">
                  <li>
                    Sign in, or create a free account, at{' '}
                    <a href="https://lab.anam.ai" target="_blank" rel="noreferrer">
                      Anam Lab
                    </a>
                    .
                  </li>
                  <li>Create an API key there and copy it.</li>
                  <li>Paste it here, press Show my avatars, and pick your interviewer.</li>
                </ol>
                <p className="note">Your key is sent over HTTPS to list your avatars and to start this one interview. It is never saved, in your browser or on our server.</p>
                <div className="own-key-row">
                  <label>
                    <span className="label">Anam API key</span>
                    <input type="password" autoComplete="off" value={own.apiKey} onChange={(e) => setOwn((o) => ({ ...o, apiKey: e.target.value, avatars: null, avatarId: '' }))} />
                  </label>
                  <button type="button" className="btn-line" onClick={showAvatars} disabled={own.loading} aria-busy={own.loading}>
                    {own.loading ? 'Looking…' : 'Show my avatars'}
                  </button>
                </div>
                {own.avatars && own.avatars.length > 0 && (
                  <div className="avatar-grid" role="radiogroup" aria-label="Your Anam avatars">
                    {own.avatars.map((a) => (
                      <label key={a.id} className={`avatar-tile ${own.avatarId === a.id ? 'on' : ''}`}>
                        <input type="radio" name="own-avatar" value={a.id} checked={own.avatarId === a.id} onChange={() => setOwn((o) => ({ ...o, avatarId: a.id }))} />
                        {a.imageUrl ? <img src={a.imageUrl} alt="" loading="lazy" /> : <span className="avatar-blank">{a.name.slice(0, 1)}</span>}
                        <b>{a.name}</b>
                        {a.variant && <span>{a.variant}</span>}
                      </label>
                    ))}
                  </div>
                )}
              </section>
            )}
            {askName && (
              <label className="iv-name">
                <span className="label">Interviewer's name</span>
                <input value={ivName} maxLength={30} onChange={(e) => setIvName(e.target.value)} placeholder="Maya" />
              </label>
            )}
            <p className="muted" style={{ maxWidth: '62ch', marginTop: '1.2rem' }}>
              {who} reads your résumé now and prepares your questions, so the interview starts right away. In the room you'll check your microphone and camera, then press Start. The {chosen === 'video' && useTrial ? `${trialSeconds}-second` : `${terms.minutes}-minute`} clock starts only then.
            </p>
            {err && (
              <p className="error busy-note" role="alert">
                {err}
              </p>
            )}
            <div className="form-foot" style={{ marginTop: '1.4rem' }}>
              <button className="btn-ribbon" onClick={goToRoom} disabled={preparing} aria-busy={preparing}>
                {preparing ? `${who} is reading your résumé…` : 'Prepare questions and go to the room'}
                {!preparing && <Icon name="arrow" />}
              </button>
              <button className="btn-text" onClick={() => setStep('jd')}>
                Edit the job
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
