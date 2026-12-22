import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFParse } from 'pdf-parse';
import { config, capabilities } from './config.js';
import * as agora from './agora.js';
import { chat, chatJson, detectReasoningControl } from './llm.js';
import * as P from './prompts.js';
import * as mock from './mock.js';
import { normalizeReport } from './report.js';
import { createQuestionMemory, openingLine, pickQuestions, planBrief, QUESTION_TYPES, questionType, questionTypeChoices } from './questionPlan.js';
import * as store from './store.js';
import * as anamKeys from './anamKeys.js';
import { getAvatar, listAvatars, looksLikeAnamKey, looksLikeAvatarId } from './anamAvatars.js';
import { TRIAL_SECONDS, trialClosingLine, trialOpeningLine, trialPlan } from './trial.js';
import { createVisitorCounter, safePosthogSettings } from './visitorStats.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.set('trust proxy', 1); // behind nginx on the VPS: use X-Forwarded-For for the client IP
app.use(express.json({ limit: '2mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

const MAX_LIVE = Number(process.env.MAX_LIVE_SESSIONS || 2); // simultaneous interviews (cost + Anam concurrency)
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();

/** In-memory sessions; codes and counters persist in data/. */
const sessions = new Map();
// Questions already asked per résumé and job (in memory, 24 hours), so practising again brings new ones.
const questionMemory = createQuestionMemory();

// ---------------- agents: never leave one running ----------------
// Agents this server started are recorded on disk, so a restart can stop the ones it orphaned.
// An orphaned agent keeps its Anam avatar session open (and billing).
// Kept in DATA_DIR: in the Docker image the app folder is read-only for the app's user.
const AGENTS_FILE = path.join(process.env.DATA_DIR || path.join(ROOT, 'data'), 'agents.json');
const readAgents = () => {
  try {
    return JSON.parse(fs.readFileSync(AGENTS_FILE, 'utf8'));
  } catch {
    return [];
  }
};
const writeAgents = (ids) => {
  // Only a safety net for restarts: failing to save it must never break an interview.
  try {
    fs.mkdirSync(path.dirname(AGENTS_FILE), { recursive: true });
    fs.writeFileSync(AGENTS_FILE, JSON.stringify(ids));
  } catch (e) {
    console.warn('[agent] could not save the running-agents list:', e.message);
  }
};
const trackAgent = (id) => writeAgents([...new Set([...readAgents(), id])]);
const untrackAgent = (id) => writeAgents(readAgents().filter((x) => x !== id));
async function stopSessionAgent(s) {
  if (!s?.agentId) return;
  const id = s.agentId;
  s.agentId = null;
  await agora.stopAgent(id).catch((e) => console.warn('[leave]', e.message));
  untrackAgent(id);
  console.log(`[agent] stopped ${id}`);
}
if (capabilities().mode === 'live') {
  const orphans = readAgents();
  if (orphans.length) {
    console.log(`[agent] stopping ${orphans.length} agent(s) left from a previous run`);
    Promise.all(orphans.map((id) => agora.stopAgent(id).catch(() => {}))).then(() => writeAgents([]));
  }
}

// ---------------- session lifecycle ----------------
/** A session is "live" from entering the room until it ends, times out, or is abandoned. */
const isLive = (s) => s.joinedAt && !s.endedAt && !s.timeUp && Date.now() < s.endsAt;
const liveCount = () => [...sessions.values()].filter(isLive).length;

// Waiting line: when every room is busy, visitors queue in order and their page polls /join.
// A ticket that has not polled for 20 s is dropped, so a closed tab never blocks the line.
const queue = []; // [{ id, seen }]
function pruneQueue() {
  const now = Date.now();
  for (let i = queue.length - 1; i >= 0; i--) {
    const s = sessions.get(queue[i].id);
    if (!s || s.joinedAt || now - queue[i].seen > 20000) queue.splice(i, 1);
  }
}
function queueTicket(id) {
  pruneQueue();
  let t = queue.find((q) => q.id === id);
  if (!t) queue.push((t = { id, seen: 0 }));
  t.seen = Date.now();
  return queue.indexOf(t) + 1;
}
const waitingCount = () => (pruneQueue(), queue.length);

function finishSession(s, reason) {
  if (s.endedAt) return;
  s.endedAt = Date.now();
  s.endReason = reason;
  s.timers?.forEach(clearTimeout);
  // The avatar runs from the moment the agent joins until it is stopped: charge that time to its Anam key.
  if (s.anamKeyId && s.joinedAt) anamKeys.recordUse(s.anamKeyId, (s.endedAt - s.joinedAt) / 1000);
  stopSessionAgent(s);
  console.log(`[session] ${s.id.slice(0, 8)} ended (${reason})`);
}

/** Time-box the interview: a wrap-up brief one minute out, a goodbye at -20s, hard stop at zero. */
function scheduleClock(s) {
  const left = s.endsAt - Date.now();
  const at = (ms, fn) => s.timers.push(setTimeout(fn, Math.max(0, left - ms)));
  // The 90-second video trial winds down later and closes with its own short line.
  at(s.trial ? 30000 : 60000, () => {
    s.wrapUp = true;
    if (s.agentId && s.plan) agora.updatePrompt(s.agentId, P.interviewerPrompt(s)).catch(() => {});
  });
  at(s.trial ? 8000 : 20000, () => {
    if (s.agentId) {
      const goodbye = s.trial
        ? trialClosingLine(s.candidateName)
        : `We're just about out of time, so let's stop there. Thank you so much, ${s.candidateName.split(' ')[0]}, that was really good to hear. Your feedback report is coming up now.`;
      agora.speak(s.agentId, goodbye, 'INTERRUPT').catch(() => {});
    }
  });
  at(0, () => {
    s.timeUp = true;
    stopSessionAgent(s);
  });
}

// Forget sessions after a few hours so memory stays flat.
setInterval(() => {
  const cutoff = Date.now() - 3 * 3600 * 1000;
  for (const [id, s] of sessions) {
    if (s.joinedAt && !s.endedAt && Date.now() > s.endsAt + 15000) finishSession(s, 'abandoned');
    if (s.createdAt < cutoff) sessions.delete(id);
  }
}, 30000).unref();

// ---------------- helpers ----------------
const getSession = (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) res.status(404).json({ error: 'This interview session has expired. Start again with your access code.' });
  return s;
};
const hasLlm = () => capabilities().llm;
const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('[api]', err.message);
    res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.message });
  });

/** Small per-IP rate limiter for the endpoints that cost money. */
function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const list = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) return res.status(429).json({ error: 'Too many attempts from your network. Wait a few minutes and try again.' });
    list.push(now);
    hits.set(req.ip, list);
    next();
  };
}
/**
 * Lock out a network after too many FAILED attempts, without counting successful ones.
 * Used for the admin token: guessing is limited, while the admin page can refresh as often as it likes.
 * Once locked, every request from that network is refused until the window passes, so a correct guess can't slip through.
 */
function failureLimiter(max, windowMs) {
  const fails = new Map();
  const recent = (ip) => (fails.get(ip) || []).filter((t) => Date.now() - t < windowMs);
  return {
    check: (req, res, next) => {
      if (recent(req.ip).length >= max) return res.status(429).json({ error: 'Too many wrong admin tokens from your network. Wait 15 minutes and try again.' });
      next();
    },
    fail: (req) => fails.set(req.ip, [...recent(req.ip), Date.now()]),
  };
}
const codeCheckLimit = limiter(20, 10 * 60 * 1000);
const sessionLimit = limiter(8, 60 * 60 * 1000);
const prepareLimit = limiter(12, 60 * 60 * 1000); // reading a résumé and planning costs an LLM call
const avatarListLimit = limiter(20, 10 * 60 * 1000); // each lookup is a call to Anam with the visitor's key

const publicCode = (c) => ({ code: c.code, label: c.label, minutes: c.minutes, questions: c.questions, modes: store.codeModes(c) });

// ---------------- public API ----------------
app.get('/api/config', (_req, res) => {
  const t = store.getTrialAvatar();
  const trial = { seconds: TRIAL_SECONDS, avatar: capabilities().avatar && t ? { name: t.name, imageUrl: t.imageUrl } : null };
  res.json({ ...capabilities(), version: config.version, agentUid: config.agora.agentUid, avatarUid: config.agora.avatarUid, owner: config.owner, analytics: posthog.client, questionTypes: questionTypeChoices(), trial });
});

// The avatars a visitor's own Anam key can use, so they can pick their interviewer. The key is used for this
// one request and never stored or logged.
app.post(
  '/api/anam/avatars',
  avatarListLimit,
  wrap(async (req, res) => {
    res.json({ avatars: await listAvatars(String(req.body?.apiKey || '')) });
  }),
);

// PostHog (optional): page analytics in the browser, and visitor counts for the home page.
// visitors is null when the counts are not set up or PostHog has not answered yet.
// A wrong PostHog setting is logged and turns analytics off; it never stops the interview site.
const posthog = safePosthogSettings(process.env);
const readVisitors = posthog.query ? createVisitorCounter(posthog.query) : async () => null;
if (posthog.client) console.log(`[analytics] PostHog page analytics on${posthog.query ? ', with visitor counts' : ''}`);

app.get(
  '/api/stats',
  wrap(async (_req, res) => {
    const st = store.getStats();
    const c = capabilities();
    const visitors = await readVisitors();
    res.json({ live: liveCount(), capacity: MAX_LIVE, waiting: waitingCount(), total: st.totalInterviews, completed: st.completedInterviews, since: st.firstAt, videoMinutesLeft: c.avatar ? anamKeys.videoMinutesLeft() : null, visitors });
  }),
);

app.post('/api/code', codeCheckLimit, (req, res) => {
  const c = store.findCode(req.body.code);
  const problem = store.codeProblem(c);
  if (problem) return res.status(403).json({ error: problem });
  res.json(publicCode(c));
});

// 1) Code + JD: extract the evaluable JD points.
app.post(
  '/api/session',
  sessionLimit,
  wrap(async (req, res) => {
    const { code, candidateName = 'Candidate', role, company = '', jd, interviewerName = 'Maya' } = req.body;
    const c = store.findCode(code);
    const problem = store.codeProblem(c);
    if (problem) return res.status(403).json({ error: problem });
    if (!role || !jd || jd.trim().length < 80) return res.status(400).json({ error: 'Add the role title and paste the full job description (at least a few lines).' });
    const s = {
      id: crypto.randomUUID(),
      code: c.code,
      minutes: c.minutes,
      channel: 'iv-' + crypto.randomBytes(5).toString('hex'),
      candidateName: String(candidateName).trim().slice(0, 60) || 'Candidate',
      role: String(role).trim().slice(0, 120),
      company: String(company).trim().slice(0, 120),
      jd: String(jd).slice(0, 20000),
      numQuestions: c.questions,
      interviewerName: String(interviewerName).trim().slice(0, 30) || 'Maya',
      stage: 'ready', // ready -> prepared (résumé read, questions planned) -> interview
      jdPoints: [],
      plan: null,
      currentQuestionId: null,
      followups: {},
      timers: [],
      createdAt: Date.now(),
    };
    s.interviewerTitle = `hiring manager for the ${s.role} position`;
    s.jdPoints = hasLlm() ? (await chatJson(P.jdPointsMessages(s), { temperature: 0.2, maxTokens: 3000 })).points : mock.mockJdPoints(s.jd);
    sessions.set(s.id, s);
    res.json({ id: s.id, jdPoints: s.jdPoints, interviewerName: s.interviewerName, numQuestions: s.numQuestions, minutes: s.minutes });
  }),
);

// 2) Enter the room: the clock starts, the code is spent, and in live mode the interviewer joins.
app.post(
  '/api/session/:id/join',
  wrap(async (req, res) => {
    const s = getSession(req, res);
    if (!s) return;
    if (s.endedAt) return res.status(410).json({ error: 'This interview has ended. Start again with your access code.', ended: true });
    // A refresh mid-interview: same channel, same uid, a fresh token. The agent is still in the call.
    if (s.joinedAt) {
      clearTimeout(s.leftTimer);
      s.leftTimer = null;
      const live = capabilities().mode === 'live';
      const rtc = live
        ? { appId: config.agora.appId, channel: s.channel, uid: s.userUid, token: agora.rtcToken(s.channel, s.userUid), agentUid: config.agora.agentUid, avatarUid: config.agora.avatarUid }
        : null;
      return res.json({ ...rtc, live, rejoin: true, plan: s.plan || null, interviewer: s.interviewer, interviewerName: s.interviewerName, trial: Boolean(s.trial), avatar: Boolean(s.anamKeyId || s.ownAnam), ownAnam: Boolean(s.ownAnam), endsAt: s.endsAt, serverNow: Date.now(), minutes: s.minutes });
    }
    const interviewer = interviewerType(req.body?.interviewer);
    if (!interviewer) return res.status(400).json({ error: 'Choose the video, illustrated or voice-only interviewer.' });
    if (!s.plan) return res.status(409).json({ error: 'Share your résumé first, so your questions can be prepared before the interview.' });
    const c = store.findCode(s.code);
    const problem = store.codeProblem(c);
    if (problem) return res.status(403).json({ error: problem });
    if (!store.codeModes(c).includes(interviewer)) {
      return res.status(403).json({ error: `Your access code does not include the ${MODE_NAMES[interviewer]}. Choose ${store.codeModes(c).map((m) => MODE_NAMES[m]).join(' or ')}.` });
    }
    pruneQueue();
    const headOfLine = !queue.length || queue[0].id === s.id;
    if (liveCount() >= MAX_LIVE || !headOfLine) {
      const position = queueTicket(s.id);
      return res.status(429).json({ error: `All ${MAX_LIVE} interview rooms are busy. You are number ${position} in line.`, busy: true, position });
    }
    const qi = queue.findIndex((q) => q.id === s.id);
    if (qi !== -1) queue.splice(qi, 1);

    const live = capabilities().mode === 'live';
    // The interviewer's name is chosen on the ready step; a video interviewer is named after the avatar.
    const name = cleanName(req.body?.interviewerName);
    // Video comes two ways: a 90-second, one-question trial on the demo's own Anam minutes, or a full interview on
    // the visitor's own Anam key. Their key is passed straight to Agora, never stored or logged, and none of the
    // demo's minutes are counted. Illustrated and voice-only use no Anam minutes at all.
    let avatar = null;
    let trial = false;
    let anamKeyId = null;
    let avatarName = '';
    if (interviewer === 'video' && live) {
      const own = ownAnamKey(req.body?.video?.mode === 'own' ? req.body.video : req.body?.anam);
      if (own === false) return res.status(400).json({ error: 'That Anam key or avatar does not look right. Check the key and pick an avatar again.' });
      if (own) {
        avatar = { apiKey: own.apiKey, avatarId: own.avatarId };
        avatarName = own.name;
      } else {
        const key = capabilities().avatar ? anamKeys.pickKey(TRIAL_SECONDS / 60) : null;
        if (!key) return res.status(409).json({ error: "The demo's video minutes are used up this month. Add your own Anam key, or choose the illustrated or voice-only interviewer." });
        const t = store.getTrialAvatar();
        avatar = { apiKey: key.apiKey, avatarId: t?.avatarId || key.avatarId };
        avatarName = t?.name || '';
        anamKeyId = key.id;
        trial = true;
      }
    }

    s.interviewer = interviewer;
    s.interviewerName = avatarName || name || s.interviewerName;
    s.trial = trial;
    s.anamKeyId = anamKeyId;
    s.ownAnam = Boolean(avatar && !trial);
    if (trial) s.plan = trialPlan(s.plan);
    // The questions are ready, so the interviewer opens with a warm hello and the first question (the trial: her
    // name, that it is a trial, and its one question).
    s.openingLine = trial ? trialOpeningLine(s, s.plan) : openingLine(s, s.plan);
    s.stage = 'interview';
    s.currentQuestionId = s.plan.questions[0].id;
    let rtc = null;
    if (live) {
      s.userUid = 2000 + Math.floor(Math.random() * 7000);
      const greeting = s.openingLine;
      s.agentId = await agora.startAgent({ channel: s.channel, userUid: s.userUid, systemPrompt: P.interviewerPrompt(s), greeting, avatar });
      trackAgent(s.agentId);
      console.log(`[agent] started ${s.agentId} in ${s.channel}`);
      rtc = {
        appId: config.agora.appId,
        channel: s.channel,
        uid: s.userUid,
        token: agora.rtcToken(s.channel, s.userUid),
        agentUid: config.agora.agentUid,
        avatarUid: config.agora.avatarUid,
        greeting,
      };
    }
    s.joinedAt = Date.now();
    s.startedAt = s.joinedAt;
    s.endsAt = s.joinedAt + (s.trial ? TRIAL_SECONDS * 1000 : s.minutes * 60000);
    scheduleClock(s);
    store.useCode(s.code);
    store.countInterviewStarted();
    res.json({ ...rtc, live, interviewer, interviewerName: s.interviewerName, trial: s.trial, plan: s.plan, openingLine: s.openingLine, avatar: Boolean(s.anamKeyId || s.ownAnam), ownAnam: Boolean(s.ownAnam), endsAt: s.endsAt, serverNow: Date.now(), minutes: s.minutes });
  }),
);

const INTERVIEWER_TYPES = ['video', 'illustrated', 'voice'];
const MODE_NAMES = { video: 'video interviewer', illustrated: 'illustrated interviewer', voice: 'voice-only interview' };
/**
 * Which interviewer the visitor chose. Missing means 'video' (older pages); anything unknown is rejected.
 * @param {unknown} value
 * @returns {'video' | 'illustrated' | 'voice' | null}
 */
function interviewerType(value) {
  if (value == null || value === '') return 'video';
  const type = String(value);
  return INTERVIEWER_TYPES.includes(type) ? /** @type {'video' | 'illustrated' | 'voice'} */ (type) : null;
}

/** A visitor's own Anam key: null when not given, false when malformed, else { apiKey, avatarId, name }. */
function ownAnamKey(given) {
  if (!given || (!given.apiKey && !given.avatarId)) return null;
  const apiKey = String(given.apiKey || '').trim();
  const avatarId = String(given.avatarId || '').trim();
  if (!looksLikeAnamKey(apiKey) || !looksLikeAvatarId(avatarId)) return false;
  return { apiKey, avatarId, name: cleanName(given.avatarName) };
}

/** A name the interviewer can be called by: letters, spaces, dots, apostrophes and hyphens, up to 30 characters. */
function cleanName(value) {
  return String(value ?? '')
    .replace(/[^\p{L}\p{M} .'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

async function readResume(file, text) {
  if (text && text.trim().length > 100) return text.trim();
  if (!file) throw Object.assign(new Error('Upload a PDF or TXT resume.'), { status: 400 });
  if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
    const parser = new PDFParse({ data: file.buffer });
    try {
      return (await parser.getText()).text.trim();
    } finally {
      await parser.destroy();
    }
  }
  return file.buffer.toString('utf8').trim();
}

// 1b) Before the room: read the résumé and plan the questions for the chosen question type, so the interview
// can open with the first question. Can be run again (another résumé or type) until the interview starts.
app.post(
  '/api/session/:id/prepare',
  prepareLimit,
  upload.single('resume'),
  wrap(async (req, res) => {
    const s = getSession(req, res);
    if (!s) return;
    if (s.joinedAt) return res.status(409).json({ error: 'The interview has already started, so its questions are fixed.' });
    const type = questionType(req.body?.questionType);
    if (!type) return res.status(400).json({ error: `Choose a question type: ${Object.values(QUESTION_TYPES).map((t) => t.label).join(', ')}.` });
    const resumeText = (await readResume(req.file, req.body?.text)).slice(0, 20000);
    if (resumeText.length < 100) return res.status(400).json({ error: 'Could not read text from that file. Is it a scanned image PDF? Try a text PDF or a .txt file.' });

    s.resumeText = resumeText;
    s.questionType = type;
    const poolSize = s.numQuestions + 3;
    const memoryKey = crypto.createHash('sha256').update(`${s.role}\n${s.jd}\n${resumeText}`).digest('hex');
    const asked = questionMemory.recent(memoryKey);
    const brief = planBrief(s.jdPoints, poolSize - 1);
    const plan = hasLlm()
      ? await chatJson(P.planMessages(s, poolSize, brief, asked), { model: config.llm.analysisModel, temperature: 0.9, maxTokens: 6000 })
      : mock.mockPlan(s, poolSize, Math.random, brief);
    plan.questions = pickQuestions(plan.questions, s.numQuestions, Math.random, asked);
    questionMemory.remember(memoryKey, plan.questions.map((q) => q.question));
    s.plan = plan;
    s.stage = 'prepared';
    res.json({ questionType: type, questions: plan.questions.length, highlights: plan.resume_highlights.length, resumeChars: resumeText.length });
  }),
);

// Rehearsal mode (no Agora keys): the browser does speech in/out, the server plays the interviewer.
app.post(
  '/api/session/:id/reply',
  wrap(async (req, res) => {
    const s = getSession(req, res);
    if (!s) return;
    if (s.timeUp || s.endedAt) return res.json({ text: "We're out of time, so let's stop there. Thank you, your feedback report is coming up." });
    const messages = (req.body.messages || []).slice(-30);
    if (!hasLlm()) return res.json({ text: mock.mockReply(s, messages) });
    if (s.stage !== 'interview') return res.status(409).json({ error: 'The interview has not started yet.' });
    const system = P.interviewerPrompt(s);
    const text = await chat([{ role: 'system', content: system }, ...messages], { temperature: 0.7, maxTokens: 180 });
    res.json({ text: text.trim() });
  }),
);

// Label each interviewer turn against the plan, so the UI can show provenance and follow-up counts.
app.post(
  '/api/session/:id/classify',
  wrap(async (req, res) => {
    const s = getSession(req, res);
    if (!s) return;
    if (!s.plan) return res.json({ kind: 'smalltalk', question_id: null });
    const { text, recent = '' } = req.body;
    let label;
    try {
      label = hasLlm() ? await chatJson(P.classifyMessages(s, text, recent), { temperature: 0, maxTokens: 800 }) : mock.mockClassify(s, text);
    } catch {
      label = { kind: 'smalltalk', question_id: null, note: '' };
    }
    if (label.kind === 'main' && label.question_id) s.currentQuestionId = label.question_id;
    if (label.kind === 'followup') {
      label.question_id = label.question_id || s.currentQuestionId;
      s.followups[label.question_id] = (s.followups[label.question_id] || 0) + 1;
      label.followup_index = s.followups[label.question_id];
    }
    if (label.kind === 'closing') s.currentQuestionId = null;
    // Re-brief the live agent with the server's count, so it moves on after two follow-ups.
    if (s.agentId && ['main', 'followup', 'closing'].includes(label.kind)) {
      agora.updatePrompt(s.agentId, P.interviewerPrompt(s)).catch((e) => console.warn('[update]', e.message));
    }
    res.json(label);
  }),
);

// Tab closed or navigated away (navigator.sendBeacon).
// The page reports whether the video avatar actually appeared, so a key that is out of minutes gets skipped.
app.post('/api/session/:id/avatar', (req, res) => {
  const s = sessions.get(req.params.id);
  if (s?.anamKeyId && !s.avatarReported) {
    s.avatarReported = true;
    anamKeys.reportAvatar(s.anamKeyId, Boolean(req.body?.ok));
  }
  res.json({ ok: true });
});

app.post('/api/session/:id/leave', (req, res) => {
  const s = sessions.get(req.params.id);
  if (s && !s.endedAt) {
    // A page refresh also fires this. Wait a little: if the page comes back and rejoins, the interview goes on.
    if (req.query.soon) {
      clearTimeout(s.leftTimer);
      s.leftTimer = setTimeout(() => !s.endedAt && finishSession(s, 'left'), 45000);
    } else finishSession(s, 'left');
  }
  res.status(204).end();
});

// 4) End: stop the agent and build the performance report.
app.post(
  '/api/session/:id/end',
  wrap(async (req, res) => {
    const s = getSession(req, res);
    if (!s) return;
    const wasLive = !s.endedAt;
    finishSession(s, s.timeUp ? 'time' : 'ended');
    if (!s.plan) return res.status(400).json({ error: 'The interview ended before it started, so there is nothing to assess.' });
    if (s.report) return res.json({ report: s.report, plan: s.plan, jdPoints: s.jdPoints, followups: s.followups });
    const turns = (req.body.transcript || []).slice(0, 400);
    const transcript = turns.map((t) => `${t.role === 'user' ? s.candidateName : s.interviewerName}${t.questionId ? ` [${t.questionId}${t.kind === 'followup' ? ' follow-up' : ''}]` : ''}: ${t.text}`).join('\n');
    const raw = hasLlm()
      ? await chatJson(P.reportMessages(s, transcript, req.body.coach), { model: config.llm.analysisModel, temperature: 0.3, maxTokens: 9000 })
      : mock.mockReport(s, turns, req.body.coach);
    const report = normalizeReport(raw, s.plan, s.jdPoints);
    s.report = report;
    if (wasLive) store.countInterviewCompleted();
    res.json({ report, plan: s.plan, jdPoints: s.jdPoints, followups: s.followups });
  }),
);

// ---------------- admin API (ADMIN_TOKEN) ----------------
function requireAdmin(req, res, next) {
  const given = String(req.get('x-admin-token') || '');
  const ok = ADMIN_TOKEN && given.length === ADMIN_TOKEN.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(ADMIN_TOKEN));
  if (!ok) {
    adminGuard.fail(req);
    return res.status(401).json({ error: ADMIN_TOKEN ? 'Wrong admin token.' : 'Set ADMIN_TOKEN in .env to enable the admin page.' });
  }
  next();
}
// Only wrong tokens count: the admin page refreshes every 5 seconds and must never be locked out by that.
const adminGuard = failureLimiter(10, 15 * 60 * 1000);
app.use('/api/admin', adminGuard.check, requireAdmin);

app.get('/api/admin/overview', (_req, res) => {
  const now = Date.now();
  const active = [...sessions.values()].filter(isLive).map((s) => ({
    id: s.id,
    code: s.code,
    role: s.role,
    candidate: s.candidateName,
    stage: s.stage,
    secondsLeft: Math.max(0, Math.round((s.endsAt - now) / 1000)),
  }));
  res.json({ codes: store.listCodes().map((c) => ({ ...c, modes: store.codeModes(c) })), stats: store.getStats(), live: active.length, capacity: MAX_LIVE, active, anamKeys: anamKeys.keyReport(), trialAvatar: store.getTrialAvatar() });
});
// The avatar the 90-second video trial uses, looked up with the first Anam key so its name and picture show.
app.get(
  '/api/admin/anam/avatars',
  wrap(async (_req, res) => {
    const key = anamKeys.firstKey();
    if (!key) return res.status(400).json({ error: 'Add an Anam key first.' });
    res.json({ avatars: await listAvatars(key.apiKey) });
  }),
);
app.post(
  '/api/admin/trial-avatar',
  wrap(async (req, res) => {
    const avatarId = String(req.body?.avatarId || '').trim();
    if (!avatarId) return res.json({ ok: true, trialAvatar: store.setTrialAvatar(null) });
    const key = anamKeys.firstKey();
    if (!key) return res.status(400).json({ error: 'Add an Anam key first.' });
    const found = await getAvatar(key.apiKey, avatarId);
    const name = cleanName(req.body?.name) || cleanName(found.name) || 'Interviewer';
    res.json({ ok: true, trialAvatar: store.setTrialAvatar({ avatarId: found.id, name, imageUrl: found.imageUrl }) });
  }),
);

app.post('/api/admin/anam', (req, res) => {
  try {
    res.json({ ok: true, anamKeys: anamKeys.addKey(req.body || {}) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});
app.delete('/api/admin/anam/:id', (req, res) => {
  if (!anamKeys.removeKey(req.params.id)) return res.status(404).json({ error: 'Only keys added on this page can be removed here. Remove .env keys from .env.' });
  res.json({ ok: true, anamKeys: anamKeys.keyReport() });
});
app.post('/api/admin/anam/:id/reset', (req, res) => {
  if (!anamKeys.resetKey(req.params.id)) return res.status(404).json({ error: 'No such Anam key.' });
  res.json({ ok: true, anamKeys: anamKeys.keyReport() });
});
app.post(
  '/api/admin/codes',
  wrap(async (req, res) => res.json(store.createCode(req.body))),
);
app.patch(
  '/api/admin/codes/:code',
  wrap(async (req, res) => res.json(store.updateCode(req.params.code, req.body))),
);
app.delete(
  '/api/admin/codes/:code',
  wrap(async (req, res) => {
    store.deleteCode(req.params.code);
    res.status(204).end();
  }),
);
app.post('/api/admin/sessions/:id/stop', (req, res) => {
  const s = sessions.get(req.params.id);
  if (!s) return res.status(404).json({ error: 'No such session.' });
  finishSession(s, 'stopped by admin');
  res.status(204).end();
});

// ---------------- production: serve the built frontend ----------------
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

await detectReasoningControl();
app.listen(config.port, () => {
  const c = capabilities();
  console.log(`[api] http://localhost:${config.port}  mode=${c.mode} avatar=${c.avatar} llm=${c.llm} maxLive=${MAX_LIVE} admin=${ADMIN_TOKEN ? 'on' : 'off'}`);
  if (c.missing.length) console.log(`[api] not configured: ${c.missing.join(', ')}`);
});
