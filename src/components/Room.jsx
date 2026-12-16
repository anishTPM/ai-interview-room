import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { coachMetrics } from '../lib/coach.js';
import { load, save } from '../lib/persist.js';
import IllustratedInterviewer from './IllustratedInterviewer.jsx';
import VoiceOrb from './VoiceOrb.jsx';
import { useDeviceCheck } from '../lib/useDeviceCheck.js';
import ResumeHandoff from './ResumeHandoff.jsx';
import { AgoraStats, CoachPanel, Knots, QuestionRibbon, TranscriptPanel } from './Panels.jsx';
import { Icon } from './Marks.jsx';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TABS = [
  ['transcript', 'Transcript'],
  ['questions', 'Questions'],
  ['agora', 'Call'],
  ['coach', 'Delivery'],
];
const PERMISSION_WORD = { idle: 'Not checked', asking: 'Asking…', ok: 'Allowed', blocked: 'Blocked' };
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** The countdown, stamped into the room bar. Under a minute it turns red and says so in words. */
function Countdown({ seconds, total, started }) {
  const low = started && seconds <= 60;
  const frac = started ? Math.max(0, seconds) / total : 1;
  const C = 2 * Math.PI * 18;
  return (
    <div className={`clock ${low ? 'low' : ''}`} role="timer" aria-live={low ? 'assertive' : 'off'} aria-label={`${Math.floor(seconds / 60)} minutes ${seconds % 60} seconds left`}>
      <svg className="clock-ring" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--rule)" strokeWidth="1.5" strokeDasharray="2 3" />
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--ribbon)" strokeWidth="3" strokeDasharray={`${C * frac} ${C}`} transform="rotate(-90 22 22)" style={{ transition: 'stroke-dasharray 1s linear' }} />
      </svg>
      <div>
        <div className="time">{clock(Math.max(0, seconds))}</div>
        <div className="state">{!started ? 'Starts when you press Start' : seconds <= 0 ? 'Time is up' : low ? 'Wrapping up' : 'Left'}</div>
      </div>
    </div>
  );
}

export default function Room({ cfg, session, onEnd, onExit }) {
  // Back after a refresh mid-interview: rejoin straight away. Otherwise wait for the device check and Start.
  const [resuming] = useState(() => load().joinedId === session.id);
  const [phase, setPhase] = useState(resuming ? 'connecting' : 'setup'); // setup | queued | connecting | lobby | reading | interview | ending | blocked | over
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState('');
  const [queuePos, setQueuePos] = useState(0);
  const [items, setItems] = useState([]);
  const [agentState, setAgentState] = useState('listening');
  const [levels, setLevels] = useState({ agent: 0, user: 0 });
  const [avatarTrack, setAvatarTrack] = useState(null);
  const [stats, setStats] = useState([]);
  const [latencies, setLatencies] = useState([]);
  const [handoff, setHandoff] = useState('idle');
  const [fileName, setFileName] = useState('');
  const [plan, setPlan] = useState(null);
  const [currentId, setCurrentId] = useState(null);
  const [followups, setFollowups] = useState({});
  const [asked, setAsked] = useState(new Set());
  const [thinkTimes, setThinkTimes] = useState([]);
  const [tab, setTab] = useState('transcript');
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [callStart, setCallStart] = useState(() => Date.now()); // transcript times count from here
  const [speechOk, setSpeechOk] = useState(true);
  const [typed, setTyped] = useState('');
  const [deadline, setDeadline] = useState(null); // local-clock ms when the interview must end

  const engineRef = useRef(null);
  const selfRef = useRef(null);
  const avatarRef = useRef(null);
  const fileRef = useRef(null);
  const itemsRef = useRef([]);
  const planRef = useRef(null);
  const currentRef = useRef(null);
  const agentEndAt = useRef(0);
  const startedAt = useRef(callStart);
  const interviewStartedAt = useRef(null);
  const avatarSeen = useRef(false);
  const endingRef = useRef(false);
  const disposedRef = useRef(false);
  const joinedRef = useRef(false);
  const avatarCheckRef = useRef(null);
  const device = useDeviceCheck(selfRef);
  const interviewer = session.interviewer || 'video';

  const live = cfg.mode === 'live';
  const totalSec = (session.minutes || 10) * 60;
  const names = { user: session.candidateName.split(' ')[0] || 'You', agent: session.interviewerName };

  // ---------- transcript bookkeeping ----------
  const classifyTurn = useCallback(
    async (item) => {
      if (!planRef.current) return;
      const recent = itemsRef.current
        .filter((t) => t.final)
        .slice(-6)
        .map((t) => `${t.role === 'user' ? 'Candidate' : 'Interviewer'}: ${t.text}`)
        .join('\n');
      try {
        const label = await api.classify(session.id, item.text, recent);
        if (label.kind === 'main' && label.question_id) {
          currentRef.current = label.question_id;
          setCurrentId(label.question_id);
          setAsked((s) => new Set(s).add(label.question_id));
        }
        if (label.kind === 'followup' && label.question_id) setFollowups((f) => ({ ...f, [label.question_id]: label.followup_index || (f[label.question_id] || 0) + 1 }));
        if (label.kind === 'closing') {
          currentRef.current = null;
          setCurrentId(null);
        }
        const next = itemsRef.current.map((t) => (t.id === item.id ? { ...t, label, questionId: label.question_id || t.questionId } : t));
        itemsRef.current = next;
        setItems(next);
      } catch {}
    },
    [session.id],
  );

  const onTranscript = useCallback(
    (ev) => {
      const t = Date.now();
      const list = itemsRef.current;
      let finalized = null;
      const i = list.findIndex((x) => x.id === ev.id);
      let next;
      if (i === -1) {
        const it = { id: ev.id, role: ev.role, text: ev.text, final: ev.final, startedAt: t, endedAt: ev.final ? t : null, questionId: ev.role === 'user' ? currentRef.current : null };
        next = [...list, it];
        if (ev.final) finalized = it;
      } else {
        const prev = list[i];
        const it = { ...prev, text: ev.text, final: ev.final || prev.final, endedAt: ev.final ? t : prev.endedAt };
        if (ev.final && !prev.final) finalized = it;
        next = [...list];
        next[i] = it;
      }
      itemsRef.current = next;
      setItems(next);
      if (finalized?.role === 'assistant') {
        agentEndAt.current = Date.now();
        classifyTurn(finalized);
      }
    },
    [classifyTurn],
  );

  // ---------- start the call ----------
  /** Join the interview: wait in line if the rooms are busy, then connect the call. */
  const beginCall = async () => {
    let engine;
    let join;
    // When every room is busy the server puts this visitor in line; keep asking until it is their turn.
    while (!disposedRef.current) {
        try {
          join = await api.join(session.id, { interviewer, anam: session.ownAnam });
          break;
        } catch (e) {
          if (e.busy) {
            setQueuePos(e.position || 1);
            setPhase('queued');
            await wait(5000);
            continue;
          }
          setBlocked(e.message);
          setPhase('blocked');
          return;
        }
      }
      if (disposedRef.current || !join) return;
      joinedRef.current = true;
      save({ joinedId: session.id });
      setPhase('connecting');
      // If the video face never arrives, say so and tell the server (its Anam account may be out of minutes).
      if (join.avatar) {
        avatarCheckRef.current = setTimeout(() => {
          if (avatarSeen.current || disposedRef.current) return;
          api.avatar(session.id, false);
          setError(
            join.ownAnam
              ? 'Your Anam avatar did not join. The key may be wrong, out of minutes, or the avatar ID may belong to another account. The voice interview works as normal.'
              : 'The video interviewer could not join, so you are seeing the illustrated one. The voice interview works as normal.',
          );
        }, 20000);
      }
      setDeadline(join.endsAt - (join.serverNow - Date.now()));
      // Back after a refresh: pick up where the interview was, with the transcript kept in this browser.
      if (join.rejoin && join.plan) {
        const kept = load().roomState;
        const mine = kept?.id === session.id ? kept : null;
        planRef.current = join.plan;
        setPlan(join.plan);
        setHandoff('done');
        interviewStartedAt.current = mine?.interviewStartedAt || Date.now();
        if (mine?.startedAt) {
          startedAt.current = mine.startedAt;
          setCallStart(mine.startedAt);
        }
        currentRef.current = mine?.currentId ?? join.plan.questions[0]?.id;
        setCurrentId(currentRef.current);
        setAsked(new Set(mine?.asked || [currentRef.current]));
        setFollowups(mine?.followups || {});
        setThinkTimes(mine?.thinkTimes || []);
        if (mine?.items?.length) {
          itemsRef.current = mine.items;
          setItems(mine.items);
        }
      }
      try {
        if (join.live) {
          const { LiveSession } = await import('../lib/liveSession.js');
          engine = new LiveSession(join);
        } else {
          const { RehearsalSession } = await import('../lib/rehearsalSession.js');
          engine = new RehearsalSession(session.id);
        }
        engineRef.current = engine;
        setSpeechOk(engine.speechSupported !== false);
        engine.on('transcript', onTranscript);
        engine.on('state', setAgentState);
        engine.on('level', setLevels);
        engine.on('avatar', setAvatarTrack);
        engine.on('warning', setError);
        engine.on('stats', (s) => setStats((a) => [...a.slice(-180), s]));
        engine.on('latency', ({ ms }) => setLatencies((a) => [...a, ms]));
        engine.on('userStart', () => {
          if (planRef.current && agentEndAt.current) {
            const gap = Date.now() - agentEndAt.current;
            if (gap > 0 && gap < 30000) setThinkTimes((a) => [...a, gap]);
            agentEndAt.current = 0;
          }
        });
        await engine.start();
        if (disposedRef.current) return engine.stop();
        if (join.live) engine.cam?.play(selfRef.current, { mirror: true, fit: 'cover' });
        else engine.attachSelfView(selfRef.current);
        if (join.rejoin && join.plan) {
          setPhase('interview');
          setError('You are back in the interview. Carry on where you left off.');
          setTimeout(() => setError(''), 6000);
          return;
        }
        setPhase('lobby');
        if (!join.live && !join.rejoin) {
          await wait(600);
          engine.say(`Hi ${names.user}! I'm ${session.interviewerName}, nice to meet you. Before we get going, could you share your résumé with me? There's a Share résumé button just below.`);
        }
      } catch (e) {
        console.error(e);
        setError(e.message || String(e));
      }
  };

  const startInterview = () => {
    device.stop(); // hand the microphone and camera over to the call
    setCam(device.cam === 'ok');
    setPhase('connecting');
    beginCall();
  };

  useEffect(() => {
    disposedRef.current = false;
    // Back after a refresh: rejoin on the next tick (the call sets state as it connects).
    if (resuming) queueMicrotask(beginCall);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // Closing the tab must stop the agent, or it keeps the avatar session (and billing) running.
    // A refresh also fires pagehide, so the server waits 45 seconds before ending; the reloaded page rejoins in time.
    const leaveSoon = () => joinedRef.current && navigator.sendBeacon(`/api/session/${session.id}/leave?soon=1`);
    const leave = () => joinedRef.current && navigator.sendBeacon(`/api/session/${session.id}/leave`);
    window.addEventListener('pagehide', leaveSoon);
    return () => {
      disposedRef.current = true;
      clearInterval(tick);
      clearTimeout(avatarCheckRef.current);
      window.removeEventListener('pagehide', leaveSoon);
      leave();
      engineRef.current?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the interview's progress in this browser so a refresh can carry on (and the report keeps the whole transcript).
  useEffect(() => {
    if (!plan) return;
    save({
      roomState: {
        id: session.id,
        items: items.filter((t) => t.final).slice(-300),
        asked: [...asked],
        followups,
        currentId,
        thinkTimes,
        interviewStartedAt: interviewStartedAt.current,
        startedAt: startedAt.current,
      },
    });
  }, [plan, items, asked, followups, currentId, thinkTimes, session.id]);

  useEffect(() => {
    if (avatarTrack && !avatarSeen.current) {
      avatarSeen.current = true;
      api.avatar(session.id, true);
    }
    if (avatarTrack && avatarRef.current) avatarTrack.play(avatarRef.current, { fit: 'contain' });
  }, [avatarTrack, session.id]);

  // ---------- résumé handoff ----------
  const onResume = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || endingRef.current) return;
    setFileName(file.name);
    setPhase('reading');
    setHandoff('flying');
    setTab('questions');
    const engine = engineRef.current;
    const upload = api.uploadResume(session.id, file);
    await wait(1100);
    setHandoff('reading');
    if (!live) engine.say('Got it, thank you! Give me a moment to go through this.');
    try {
      const [res] = await Promise.all([upload, wait(5400)]);
      planRef.current = res.plan;
      setPlan(res.plan);
      setHandoff('noted');
      await wait(Math.min(10, res.plan.resume_highlights.length) * 380 + 1800);
      setHandoff('done');
      setPhase('interview');
      // eslint-disable-next-line react-hooks/purity -- runs in the résumé upload handler, not during render
      interviewStartedAt.current = Date.now();
      currentRef.current = res.plan.questions[0]?.id;
      setCurrentId(currentRef.current);
      setAsked(new Set([currentRef.current]));
      if (!live && !endingRef.current) await engine.say(res.openingLine);
      setTab('transcript');
    } catch (err) {
      setHandoff('idle');
      if (err.status === 410 || endingRef.current) {
        if (endingRef.current) setPhase('over');
        else endInterview();
        return;
      }
      setPhase('lobby');
      setError(err.message);
      setTimeout(() => setError(''), 12000);
    }
  };

  // ---------- end ----------
  const coach = useMemo(() => coachMetrics(items.filter((t) => t.final), thinkTimes), [items, thinkTimes]);

  const endInterview = async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    const engine = engineRef.current;
    if (!planRef.current) {
      await engine?.stop();
      setPhase('over');
      return;
    }
    setPhase('ending');
    await engine?.stop();
    const transcript = itemsRef.current.filter((t) => t.final).map(({ role, text, questionId, label, startedAt: s }) => ({ role, text, questionId, kind: label?.kind, t: s }));
    try {
      const res = await api.end(session.id, transcript, coach);
      onEnd({ ...res, transcript: itemsRef.current.filter((t) => t.final), coach, stats, latencies, mode: cfg.mode, session, durationMs: Date.now() - (interviewStartedAt.current || startedAt.current) });
    } catch (e) {
      setError(e.message);
      endingRef.current = false;
      setPhase('over');
    }
  };

  const secondsLeft = deadline ? Math.round((deadline - now) / 1000) : totalSec;
  useEffect(() => {
    // The server stops the interviewer at the deadline; the page follows a moment later so the goodbye can finish.
    if (deadline && now >= deadline + 1500 && !endingRef.current) endInterview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, deadline]);

  const toggleMic = () => {
    engineRef.current?.setMic(!mic);
    setMic(!mic);
  };
  const toggleCam = () => {
    engineRef.current?.setCam(!cam);
    setCam(!cam);
  };
  const sendTyped = (e) => {
    e.preventDefault();
    if (!typed.trim()) return;
    engineRef.current?.sendText?.(typed);
    setTyped('');
  };

  const lastAgent = [...items].reverse().find((t) => t.role === 'assistant');
  const caption = agentState === 'speaking' && lastAgent ? lastAgent.text : '';
  const shownState = handoff === 'reading' || handoff === 'flying' ? 'reading' : agentState;
  const curQ = plan?.questions.find((q) => q.id === currentId);
  const jdOf = (id) => session.jdPoints.find((p) => p.id === id);
  const rsOf = (id) => plan?.resume_highlights.find((p) => p.id === id);
  const userLevel = phase === 'setup' ? device.level : levels.user;
  const showCam = phase === 'setup' ? device.cam === 'ok' : cam;
  const stateWord = shownState === 'speaking' ? 'Speaking' : shownState === 'thinking' ? 'Thinking' : shownState === 'reading' ? 'Reading your résumé' : 'Listening';

  return (
    <div className="room">
      <header className="room-bar">
        <a className="wordmark" href="/" onClick={(e) => e.preventDefault()} aria-label="Interview Room">
          <span>Interview Room</span>
        </a>
        <span className="room-role">
          {session.role}
          {session.company ? `, ${session.company}` : ''}
        </span>
        <Countdown seconds={secondsLeft} total={totalSec} started={!!deadline} />
      </header>

      <main className="room-main">
        <section className="videos" aria-label="Video">
          <div className="plate">
            <div className="plate-inner">
              {avatarTrack ? (
                <div ref={avatarRef} className="avatar-video" />
              ) : interviewer === 'voice' ? (
                <VoiceOrb name={session.interviewerName} state={shownState} level={levels.agent} />
              ) : (
                <div className="illustrated">
                  <IllustratedInterviewer state={shownState} level={levels.agent} userLevel={levels.user} />
                </div>
              )}
              <div className="plate-caption">
                <b>{session.interviewerName}</b>
                <span className="state-word">{stateWord}</span>
                {shownState === 'speaking' && (
                  <span className="speaking-mark" aria-hidden="true">
                    {[0.6, 1, 0.75].map((k, i) => (
                      <i key={i} style={{ height: `${Math.max(20, Math.min(100, levels.agent * 260 * k))}%` }} />
                    ))}
                  </span>
                )}
              </div>
              <ResumeHandoff phase={handoff} fileName={fileName} interviewerName={session.interviewerName} highlights={plan?.resume_highlights} jdCount={session.jdPoints.length} questionCount={plan?.questions.length} />
              {phase === 'setup' && (
                <div className="overlay setup-overlay">
                  <div className="setup">
                    <h2 className="display">Get ready</h2>
                    <p>Allow your microphone{interviewer === 'voice' ? '' : ' and camera'}, say something to see the bar move, then start. Your {session.minutes}-minute clock starts when you press Start.</p>
                    <dl className="setup-checks">
                      <div>
                        <dt>Microphone</dt>
                        <dd className={device.mic === 'ok' ? 'ok' : device.mic === 'blocked' ? 'bad' : ''}>{PERMISSION_WORD[device.mic]}</dd>
                      </div>
                      <div>
                        <dt>Your voice</dt>
                        <dd>
                          <span className="voice-meter" aria-hidden="true">
                            <i style={{ width: `${Math.min(100, device.level * 400)}%` }} />
                          </span>
                        </dd>
                      </div>
                      <div>
                        <dt>Camera</dt>
                        <dd className={device.cam === 'ok' ? 'ok' : ''}>{device.cam === 'blocked' ? 'Off (optional)' : PERMISSION_WORD[device.cam]}</dd>
                      </div>
                    </dl>
                    {device.mic === 'blocked' && (
                      <p className="note">
                        Your browser blocked the microphone. Allow it from the icon at the left of the address bar, then press Check again.
                        {live ? '' : ' In this rehearsal you can also type your answers.'}
                      </p>
                    )}
                    <div className="setup-acts">
                      <button className="btn-line" onClick={device.check} disabled={device.mic === 'asking'}>
                        <Icon name="mic" />
                        {device.mic === 'idle' ? 'Allow microphone and camera' : 'Check again'}
                      </button>
                      <button className="btn-ribbon" onClick={startInterview} disabled={device.mic !== 'ok' && (live || device.mic !== 'blocked')}>
                        Start interview
                        <Icon name="arrow" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {phase === 'connecting' && (
                <div className="overlay">
                  <p className="italic">Connecting you to {session.interviewerName}…</p>
                </div>
              )}
              {phase === 'ending' && (
                <div className="overlay">
                  <p className="italic">Preparing your report…</p>
                </div>
              )}
              {phase === 'queued' && (
                <div className="overlay" role="status" aria-live="polite">
                  <div>
                    <h2 className="display" style={{ fontSize: '2.2rem', marginBottom: '0.8rem' }}>
                      You're number {queuePos} in line
                    </h2>
                    <p style={{ margin: '0 auto 0.6rem' }}>All interview rooms are in use. Keep this page open and your interview starts by itself when a room is free.</p>
                    <p className="note" style={{ margin: '0 auto 1.4rem' }}>Your {session.minutes}-minute timer only starts when you're in.</p>
                    <button className="btn-line" onClick={onExit}>
                      Leave the line
                    </button>
                  </div>
                </div>
              )}
              {phase === 'blocked' && (
                <div className="overlay" role="alert">
                  <div>
                    <h2 className="display" style={{ fontSize: '2.2rem', marginBottom: '0.8rem' }}>
                      Can't start right now.
                    </h2>
                    <p style={{ margin: '0 auto 1.4rem' }}>{blocked}</p>
                    <button className="btn-ribbon" onClick={onExit}>
                      Back to start
                    </button>
                  </div>
                </div>
              )}
              {phase === 'over' && (
                <div className="overlay" role="alert">
                  <div>
                    <h2 className="display" style={{ fontSize: '2.2rem', marginBottom: '0.8rem' }}>
                      {secondsLeft <= 0 ? 'Time is up.' : 'Interview ended.'}
                    </h2>
                    <p style={{ margin: '0 auto 1.4rem' }}>{error || 'The interview ended before any questions were asked, so there is nothing to assess. Enter a code again with a code to start over.'}</p>
                    <button className="btn-ribbon" onClick={onExit}>
                      Back to start
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="you-row">
            <div className={`selftile ${showCam ? '' : 'off'} ${userLevel > 0.08 ? 'talking' : ''}`}>
              <video ref={selfRef} muted playsInline autoPlay />
              <span className="who">{names.user}</span>
              {!showCam && <span className="cam-off-note">Camera off</span>}
            </div>
            <dl className="you-status" aria-label="Your microphone and camera">
              <div>
                <dt>Microphone</dt>
                <dd>{phase === 'setup' ? PERMISSION_WORD[device.mic] : mic ? 'On' : 'Muted'}</dd>
              </div>
              <div>
                <dt>Your voice</dt>
                <dd>
                  <span className="voice-meter" aria-hidden="true">
                    <i style={{ width: `${mic ? Math.min(100, userLevel * 400) : 0}%` }} />
                  </span>
                  <span className="sr-only">{userLevel > 0.08 ? 'Speaking' : 'Quiet'}</span>
                </dd>
              </div>
              <div>
                <dt>Camera</dt>
                <dd>{showCam ? 'On' : 'Off'}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="desk">
          {curQ && phase === 'interview' ? (
            <div className="now-card">
              <span className="qid">{curQ.id}</span>
              <span className="q">{curQ.question}</span>
              <span className="src">
                <b>{curQ.jd_point_id}</b> {jdOf(curQ.jd_point_id)?.text || ''}
                {curQ.resume_point_id && rsOf(curQ.resume_point_id) ? (
                  <>
                    {'  ·  '}
                    <b>{curQ.resume_point_id}</b> {rsOf(curQ.resume_point_id).text}
                  </>
                ) : null}
                {'  ·  '}
                <Knots used={followups[curQ.id] || 0} />
              </span>
            </div>
          ) : (
            <div className={`caption-strip ${caption ? '' : 'idle'}`} aria-live="polite">
              {caption ? (caption.length > 220 ? '…' + caption.slice(-220) : caption) : phase === 'lobby' ? `${session.interviewerName} will ask for your résumé. Use Share résumé when you're ready.` : 'Captions appear here while the interviewer speaks.'}
            </div>
          )}
          {curQ && phase === 'interview' && caption && (
            <div className="caption-strip" aria-live="polite">
              {caption.length > 220 ? '…' + caption.slice(-220) : caption}
            </div>
          )}

          {error && phase !== 'over' && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <div className="controls">
            <button className={`btn-line ${mic ? '' : 'on'}`} onClick={toggleMic} aria-pressed={!mic} disabled={phase === 'setup'}>
              <Icon name={mic ? 'mic' : 'micOff'} />
              {mic ? 'Mute' : 'Unmute'}
            </button>
            <button className={`btn-line ${cam ? '' : 'on'}`} onClick={toggleCam} aria-pressed={!cam} disabled={phase === 'setup'}>
              <Icon name={cam ? 'cam' : 'camOff'} />
              {cam ? 'Camera off' : 'Camera on'}
            </button>
            {phase === 'lobby' ? (
              <button className="btn-ribbon" onClick={() => fileRef.current?.click()}>
                <Icon name="doc" />
                Share résumé
              </button>
            ) : (
              <button className="btn-line" disabled>
                <Icon name="doc" />
                {plan ? 'Résumé shared' : 'Share résumé'}
              </button>
            )}
            <input ref={fileRef} type="file" accept=".pdf,.txt,application/pdf,text/plain" className="sr-file" aria-label="Résumé file, PDF or text" onChange={onResume} tabIndex={-1} />
            <span className="spacer" />
            <button className="btn-line danger" onClick={endInterview} disabled={['setup', 'ending', 'connecting', 'queued', 'blocked', 'over'].includes(phase)}>
              <Icon name="end" />
              End interview
            </button>
          </div>

          {!live && !['setup', 'queued', 'blocked', 'over'].includes(phase) && (
            <form className="typebox" onSubmit={sendTyped}>
              <label className="sr-only" htmlFor="typed">
                Type your answer
              </label>
              <input id="typed" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={!speechOk ? 'Type your answer (speech recognition is not available in this browser)' : 'Speak, or type your answer here'} />
              <button className="btn-line">Send</button>
            </form>
          )}

        <aside className="side" aria-label="Interview details">
          <nav className="tabs" role="tablist">
            {TABS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </nav>
          <div className="tab-body" role="tabpanel">
            {tab === 'transcript' && <TranscriptPanel items={items} startedAt={callStart} names={names} />}
            {tab === 'questions' && <QuestionRibbon plan={plan} jdPoints={session.jdPoints} currentId={currentId} followups={followups} asked={asked} />}
            {tab === 'agora' && <AgoraStats mode={cfg.mode} stats={stats} latencies={latencies} />}
            {tab === 'coach' && <CoachPanel m={coach} plan={plan} />}
          </div>
        </aside>
        </section>
      </main>
    </div>
  );
}
