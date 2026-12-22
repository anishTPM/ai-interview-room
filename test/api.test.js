// Starts the real server offline (rehearsal mode, no paid services) and checks the session rules
// over HTTP: access codes, the waiting line, refresh-and-rejoin, leaving, and ended interviews.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { offlineEnv } from './helpers.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'test-admin-token';
const JD = 'Program Manager. Own delivery of multi-team programs. Build roadmaps, manage dependencies and risks, report status to leadership, and work with engineering on trade-offs.';
let server;
let code;

const call = async (method, url, body, headers = {}) => {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const RESUME = `Sam Test, Program Manager.
Senior Program Manager, Acme Pay (2022 to now): led the rollout of a new payments platform across five teams.
Program Manager, Northwind (2018 to 2022): ran quarterly planning and cut release delays by a third.
Scrum Master, Contoso (2014 to 2018): coached three teams through the move to agile delivery.`;
/** A session with the job read but no résumé yet. */
const newBareSession = async () => {
  const r = await call('POST', '/api/session', { code, candidateName: 'Sam Test', role: 'Program Manager', jd: JD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id;
};
/** A session ready for the room: résumé read and questions planned. */
const newSession = async (questionType = 'mixed') => {
  const id = await newBareSession();
  const r = await call('POST', `/api/session/${id}/prepare`, { text: RESUME, questionType });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return id;
};

before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-room-api-'));
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, ...offlineEnv(dataDir), API_PORT: String(PORT), MAX_LIVE_SESSIONS: '1', ADMIN_TOKEN: ADMIN },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/api/stats`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  const overview = await call('GET', '/api/admin/overview', null, { 'x-admin-token': ADMIN });
  assert.equal(overview.status, 200, `server did not start:\n${log}`);
  code = overview.body.codes.find((c) => c.minutes === 5).code;
});

after(() => server?.kill());

test('runs offline in rehearsal mode', async () => {
  const cfg = await call('GET', '/api/config');
  assert.equal(cfg.body.mode, 'rehearsal');
});

test('access codes are checked', async () => {
  assert.equal((await call('POST', '/api/code', { code: 'WRONG-CODE' })).status, 403);
  const ok = await call('POST', '/api/code', { code: code.toLowerCase() });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.minutes, 5);
});

test('a session needs a real job description', async () => {
  const r = await call('POST', '/api/session', { code, role: 'PM', jd: 'too short' });
  assert.equal(r.status, 400);
});

test('admin routes need the admin token', async () => {
  assert.equal((await call('GET', '/api/admin/overview')).status, 401);
  assert.equal((await call('GET', '/api/admin/overview', null, { 'x-admin-token': 'wrong' })).status, 401);
  const bad = await call('POST', '/api/admin/anam', { apiKey: 'x', avatarId: 'y' }, { 'x-admin-token': ADMIN });
  assert.equal(bad.status, 400);
});

test('waiting line, refresh-and-rejoin, leaving and ended interviews', async () => {
  const a = await newSession();
  const b = await newSession();

  const joinA = await call('POST', `/api/session/${a}/join`);
  assert.equal(joinA.status, 200);
  assert.ok(joinA.body.endsAt > Date.now());

  // Only one room: the second visitor waits in line.
  const waitB = await call('POST', `/api/session/${b}/join`);
  assert.equal(waitB.status, 429);
  assert.equal(waitB.body.busy, true);
  assert.equal(waitB.body.position, 1);
  assert.equal((await call('GET', '/api/stats')).body.waiting, 1);

  // A refresh fires "leave soon"; the page comes back and rejoins the same interview.
  assert.equal((await call('POST', `/api/session/${a}/leave?soon=1`)).status, 204);
  const rejoin = await call('POST', `/api/session/${a}/join`);
  assert.equal(rejoin.status, 200);
  assert.equal(rejoin.body.rejoin, true);
  assert.equal(rejoin.body.endsAt, joinA.body.endsAt, 'the timer keeps running, it does not restart');
  assert.equal((await call('GET', '/api/stats')).body.total, 1, 'a rejoin is not a new interview');

  // Leaving for real frees the room for the next in line.
  assert.equal((await call('POST', `/api/session/${a}/leave`)).status, 204);
  const ended = await call('POST', `/api/session/${a}/join`);
  assert.equal(ended.status, 410);
  assert.equal(ended.body.ended, true);
  assert.equal((await call('POST', `/api/session/${b}/join`)).status, 200);
  await call('POST', `/api/session/${b}/leave`);
});

test('the visitor picks the interviewer: video, illustrated or voice only', async () => {
  const s = await newSession();
  const bad = await call('POST', `/api/session/${s}/join`, { interviewer: 'hologram' });
  assert.equal(bad.status, 400, 'an unknown interviewer type is refused');
  assert.equal((await call('GET', '/api/stats')).body.waiting, 0, 'a refused join does not take a place in line');
  const ok = await call('POST', `/api/session/${s}/join`, { interviewer: 'voice' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.interviewer, 'voice');
  assert.equal(ok.body.avatar, false, 'voice only never starts the video avatar');
  const back = await call('POST', `/api/session/${s}/join`, { interviewer: 'video' });
  assert.equal(back.body.rejoin, true);
  assert.equal(back.body.interviewer, 'voice', 'a rejoin keeps the original choice');
  await call('POST', `/api/session/${s}/leave`);
});

test('the résumé and question type are prepared before the room, the interview opens with the first question, and the report has every section', async () => {
  const cfg = await call('GET', '/api/config');
  assert.deepEqual(
    cfg.body.questionTypes.map((t) => t.id),
    ['mixed', 'behavioural', 'technical', 'situational', 'leadership', 'role', 'motivation'],
  );

  const s = await newBareSession();
  const early = await call('POST', `/api/session/${s}/join`, { interviewer: 'voice' });
  assert.equal(early.status, 409, 'no room before the questions are ready');
  assert.match(early.body.error, /résumé/);
  assert.equal((await call('POST', `/api/session/${s}/prepare`, { text: RESUME, questionType: 'trivia' })).status, 400);
  assert.equal((await call('POST', `/api/session/${s}/prepare`, { text: 'too short', questionType: 'technical' })).status, 400);

  const prep = await call('POST', `/api/session/${s}/prepare`, { text: RESUME, questionType: 'technical' });
  assert.equal(prep.status, 200, JSON.stringify(prep.body));
  assert.equal(prep.body.questionType, 'technical');
  assert.equal(prep.body.questions, 2, 'the Quick code has 2 questions');

  const join = await call('POST', `/api/session/${s}/join`, { interviewer: 'voice' });
  assert.equal(join.status, 200, JSON.stringify(join.body));
  const [q1, q2] = join.body.plan.questions;
  assert.deepEqual(join.body.plan.questions.map((q) => q.id), ['Q1', 'Q2']);
  assert.match(q1.question, /Acme Pay/, 'the first question is about the latest organisation, by name');
  assert.ok(!q1.question.includes('payments platform'), 'not about one résumé bullet');
  assert.equal(q1.resume_point_id, null);
  assert.equal(q2.type, 'technical', 'the rest follow the chosen type');
  assert.match(join.body.openingLine, /^Hi Sam! I'm Maya/);
  assert.match(join.body.openingLine, /gone through your résumé/);
  assert.ok(join.body.openingLine.endsWith(q1.question), 'the opening ends with the first question');

  const late = await call('POST', `/api/session/${s}/prepare`, { text: RESUME, questionType: 'mixed' });
  assert.equal(late.status, 409, 'questions are fixed once the interview starts');
  const reply = await call('POST', `/api/session/${s}/reply`, { messages: [{ role: 'assistant', content: join.body.openingLine }, { role: 'user', content: 'I led the payments rollout.' }] });
  assert.equal(reply.status, 200);
  assert.ok(reply.body.text);
  const end = await call('POST', `/api/session/${s}/end`, { transcript: [{ role: 'user', text: 'I led the payments rollout.' }], coach: { wpm: 140 } });
  assert.equal(end.status, 200, JSON.stringify(end.body));
  const report = end.body.report;
  assert.deepEqual(report.assessment.map((a) => a.key), ['relevance', 'experience', 'structure', 'evidence', 'communication', 'judgement']);
  assert.equal(report.overall_score, Math.round(report.assessment.reduce((n, a) => n + a.score, 0) / 6));
  assert.ok(report.sentiment.overall && report.communication.tone && report.key_insights.length);
  assert.ok(report.questions.every((q) => q.ideal_answer), 'every question has an ideal answer');
  await call('POST', `/api/session/${s}/leave`);
});

test("a code's interviewer modes are shown to the visitor and enforced when joining", async () => {
  const made = await call('POST', '/api/admin/codes', { minutes: 5, questions: 2, modes: ['voice'] }, { 'x-admin-token': ADMIN });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const terms = await call('POST', '/api/code', { code: made.body.code });
  assert.deepEqual(terms.body.modes, ['voice'], 'the ready step learns which modes to enable');
  const r = await call('POST', '/api/session', { code: made.body.code, candidateName: 'Sam Test', role: 'Program Manager', jd: JD });
  await call('POST', `/api/session/${r.body.id}/prepare`, { text: RESUME });
  const refused = await call('POST', `/api/session/${r.body.id}/join`, { interviewer: 'illustrated' });
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /does not include the illustrated interviewer\. Choose voice-only interview/);
  assert.equal((await call('GET', '/api/stats')).body.waiting, 0, 'a refused join does not take a place in line');
  const ok = await call('POST', `/api/session/${r.body.id}/join`, { interviewer: 'voice' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  await call('POST', `/api/session/${r.body.id}/leave`);
});

test('unknown sessions get a clear expiry message', async () => {
  const r = await call('POST', '/api/session/does-not-exist/join');
  assert.equal(r.status, 404);
  assert.match(r.body.error, /expired/);
});

// Keep this test last: it locks out the test's own address from the admin routes.
test('the admin page can refresh freely; only wrong tokens are limited', async () => {
  const h = { 'x-admin-token': ADMIN };
  for (let i = 0; i < 80; i++) {
    const r = await call('GET', '/api/admin/overview', null, h);
    assert.equal(r.status, 200, `refresh ${i + 1} was refused`);
  }
  const wrong = { 'x-admin-token': 'not-the-admin-token' };
  let status = 0;
  let tries = 0;
  while (status !== 429 && tries < 20) {
    status = (await call('GET', '/api/admin/overview', null, wrong)).status;
    tries++;
  }
  assert.equal(status, 429, 'guessing is stopped');
  assert.ok(tries <= 11, `stopped after ${tries} wrong tokens`);
  assert.equal((await call('GET', '/api/admin/overview', null, h)).status, 429, 'once locked, even the right token waits, so a guess cannot slip through');
});

test('practising again on the same résumé and job brings a question not asked last time', async () => {
  const resume = `${RESUME}\nVolunteer mentor for new program managers.`;
  const askedQuestions = [];
  for (let i = 0; i < 2; i++) {
    const s = await newBareSession();
    assert.equal((await call('POST', `/api/session/${s}/prepare`, { text: resume, questionType: 'behavioural' })).status, 200);
    const join = await call('POST', `/api/session/${s}/join`, { interviewer: 'voice' });
    assert.equal(join.status, 200, JSON.stringify(join.body));
    askedQuestions.push(join.body.plan.questions[1].question);
    await call('POST', `/api/session/${s}/leave`);
  }
  assert.notEqual(askedQuestions[1], askedQuestions[0]);
});

test('the interviewer is named on the ready step; the trial and Anam lookups are set up safely', async () => {
  const cfg = await call('GET', '/api/config');
  assert.equal(cfg.body.trial.seconds, 90);
  assert.equal(cfg.body.trial.avatar, null, 'no trial avatar without Anam keys');

  // Its own client address, so the earlier tests' sessions do not count against the per-network limit.
  const from = { 'X-Forwarded-For': '203.0.113.9' };
  const made = await call('POST', '/api/session', { code, candidateName: 'Sam Test', role: 'Program Manager', jd: JD }, from);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const s = made.body.id;
  assert.equal((await call('POST', `/api/session/${s}/prepare`, { text: RESUME, questionType: 'mixed' }, from)).status, 200);
  const join = await call('POST', `/api/session/${s}/join`, { interviewer: 'voice', interviewerName: 'Priya 123!' });
  assert.equal(join.status, 200, JSON.stringify(join.body));
  assert.equal(join.body.interviewerName, 'Priya', 'only letters and spaces are kept');
  assert.match(join.body.openingLine, /I'm Priya/);
  assert.equal(join.body.trial, false);
  await call('POST', `/api/session/${s}/leave`);

  const short = await call('POST', '/api/anam/avatars', { apiKey: 'short' });
  assert.equal(short.status, 400);
  assert.match(short.body.error, /full Anam API key/);

  const noKeys = await call('POST', '/api/admin/trial-avatar', { avatarId: 'av-1111-aaaa' }, { 'x-admin-token': ADMIN, ...from }); // an earlier test locks this machine's address out of admin on purpose
  assert.equal(noKeys.status, 400);
  assert.match(noKeys.body.error, /Add an Anam key first/);
});

test('the running version is reported, and it matches package.json and the newest changelog entry', async () => {
  const root = new URL('../', import.meta.url);
  const { version } = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal((await call('GET', '/api/config')).body.version, version);
  const newest = fs.readFileSync(new URL('CHANGELOG.md', root), 'utf8').match(/^## (\S+)/m);
  assert.equal(newest?.[1], version, 'add a changelog entry when the version changes');
});
