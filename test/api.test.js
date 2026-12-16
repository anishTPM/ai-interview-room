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
const newSession = async () => {
  const r = await call('POST', '/api/session', { code, candidateName: 'Test', role: 'Program Manager', jd: JD });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.id;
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

test('unknown sessions get a clear expiry message', async () => {
  const r = await call('POST', '/api/session/does-not-exist/join');
  assert.equal(r.status, 404);
  assert.match(r.body.error, /expired/);
});
