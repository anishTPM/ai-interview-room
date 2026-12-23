// The "How it works" story: its timing and the shapes the ribbon takes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DURATION, HEARD, OUT_OF, SCORE, STEPS, circled, loudness, pull, scoreRing, stepAt, toPath, underline, voice } from '../src/lib/ribbonStory.js';

test('steps start in order, and each still belongs to its own step', () => {
  STEPS.forEach((step, i) => {
    assert.equal(stepAt(step.at), i);
    assert.equal(stepAt(step.still), i);
    assert.ok(step.still <= DURATION);
  });
  assert.equal(stepAt(-1), 0);
});

test('the voice is silent before the follow-up, and every part is heard while someone speaks', () => {
  assert.equal(loudness(10), 0);
  HEARD.forEach(({ label, at }) => assert.ok(loudness(at) > 0.9, `${label} is heard in silence`));
});

test('the missing part is heard only after the follow-up is asked', () => {
  const followUp = STEPS[3].at;
  assert.deepEqual(HEARD.filter((h) => h.at < followUp).map((h) => h.label), ['Situation', 'Task']);
});

test('any shape can become any other, starting and ending exactly on them', () => {
  const from = underline(0, 100, 50);
  const to = circled(50, 50, 40, 10);
  assert.equal(from.length, to.length);
  assert.deepEqual(pull(from, to, 0), from);
  assert.deepEqual(pull(from, to, 1), to);
  assert.equal(voice(8, 0, 440, 200).length, from.length);
  assert.doesNotMatch(toPath(pull(from, to, 0.5)), /NaN|undefined/);
});

test('the ring is as long as the score', () => {
  const ring = scoreRing(0, 0, 100);
  const length = ring.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - ring[i].x, p.y - ring[i].y), 0);
  assert.ok(Math.abs(length / (2 * Math.PI * 100) - SCORE / OUT_OF) < 0.001);
});

test('nothing is drawn from fewer than two points', () => {
  assert.equal(toPath([]), '');
  assert.equal(toPath([{ x: 1, y: 1 }]), '');
});
