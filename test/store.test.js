import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const dir = isolate();
const store = await import('../server/store.js');

test('first run creates one Quick and one Standard starter code', () => {
  const tiers = store.listCodes().map((c) => [c.minutes, c.questions]);
  assert.deepEqual(tiers, [
    [5, 2],
    [10, 4],
  ]);
  assert.ok(fs.existsSync(path.join(dir, 'codes.json')));
});

test('only the Quick, Standard and Long lengths can be created', () => {
  assert.equal(store.createCode({ minutes: 5, questions: 2 }).minutes, 5);
  assert.equal(store.createCode({ minutes: 10, questions: 4 }).questions, 4);
  assert.equal(store.createCode({ minutes: 30, questions: 8 }).questions, 8);
  for (const [minutes, questions] of [
    [15, 5],
    [5, 4],
    [30, 4],
    [0, 0],
    ['abc', 2],
  ]) {
    assert.throws(() => store.createCode({ minutes, questions }), { status: 400 });
  }
});

test('custom codes are normalised, validated and unique', () => {
  const c = store.createCode({ code: ' demo-one ', minutes: 5, questions: 2 });
  assert.equal(c.code, 'DEMO-ONE');
  assert.equal(store.findCode('demo-one')?.code, 'DEMO-ONE');
  assert.throws(() => store.createCode({ code: 'DEMO-ONE', minutes: 5, questions: 2 }), { status: 409 });
  assert.throws(() => store.createCode({ code: 'no!', minutes: 5, questions: 2 }), { status: 400 });
});

test('codeProblem explains why a code cannot be used', () => {
  assert.match(store.codeProblem(undefined), /not valid/);
  const c = store.createCode({ minutes: 5, questions: 2, maxUses: 1 });
  assert.equal(store.codeProblem(c), null);
  store.useCode(c.code);
  assert.match(store.codeProblem(c), /used up/);
  store.updateCode(c.code, { maxUses: '' });
  assert.equal(store.codeProblem(c), null);
  store.updateCode(c.code, { active: false });
  assert.match(store.codeProblem(c), /switched off/);
  store.updateCode(c.code, { active: true, expiresAt: '2000-01-01T00:00:00Z' });
  assert.match(store.codeProblem(c), /expired/);
});

test('deleting a code removes it, and unknown codes give 404', () => {
  const c = store.createCode({ minutes: 10, questions: 4 });
  store.deleteCode(c.code);
  assert.equal(store.findCode(c.code), undefined);
  assert.throws(() => store.deleteCode(c.code), { status: 404 });
  assert.throws(() => store.updateCode('NOPE-123', { active: false }), { status: 404 });
});

test('interview counters are saved to disk', () => {
  const before = store.getStats().totalInterviews;
  store.countInterviewStarted();
  store.countInterviewCompleted();
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'stats.json'), 'utf8'));
  assert.equal(saved.totalInterviews, before + 1);
  assert.equal(saved.completedInterviews, 1);
  assert.ok(saved.firstAt);
});

test('each code allows chosen interviewer modes; long codes leave video off by default', () => {
  assert.deepEqual(store.createCode({ minutes: 10, questions: 4 }).modes, ['video', 'illustrated', 'voice']);
  assert.deepEqual(store.createCode({ minutes: 30, questions: 8 }).modes, ['illustrated', 'voice'], 'a long video interview would use many avatar minutes');
  assert.deepEqual(store.createCode({ minutes: 30, questions: 8, modes: ['voice', 'video'] }).modes, ['video', 'voice'], 'the admin can still allow video, kept in a fixed order');
  assert.throws(() => store.createCode({ minutes: 5, questions: 2, modes: [] }), { status: 400 });
  assert.throws(() => store.createCode({ minutes: 5, questions: 2, modes: ['hologram'] }), /hologram/);
  const c = store.createCode({ minutes: 5, questions: 2, modes: ['voice'] });
  assert.deepEqual(store.updateCode(c.code, { modes: ['illustrated'] }).modes, ['illustrated']);
  assert.throws(() => store.updateCode(c.code, { modes: [] }), { status: 400 });
  assert.deepEqual(store.codeModes({ code: 'OLD' }), ['video', 'illustrated', 'voice'], 'codes from before modes allow all three');
});

test('the trial avatar is saved to disk and can be cleared', () => {
  assert.equal(store.getTrialAvatar(), null);
  store.setTrialAvatar({ avatarId: 'av-1111-aaaa', name: 'Cara', imageUrl: 'https://cdn.anam.ai/cara.png' });
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.deepEqual(onDisk.trialAvatar, { avatarId: 'av-1111-aaaa', name: 'Cara', imageUrl: 'https://cdn.anam.ai/cara.png' });
  store.setTrialAvatar(null);
  assert.equal(store.getTrialAvatar(), null);
});
