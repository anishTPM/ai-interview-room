// The feedback report: the model's reply is checked and completed before the page sees it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ASSESSMENT, hireSignal, normalizeReport } from '../server/report.js';

const plan = { questions: [{ id: 'Q1', question: 'Tell me about your time at Acme.' }, { id: 'Q2', question: 'A risk you spotted early?' }] };
const jdPoints = [{ id: 'JD1' }, { id: 'JD2' }];

test('the overall score is the average of the assessment scores, and the hiring signal follows it', () => {
  const raw = { overall_score: 99, hire_signal: 'strong yes', assessment: ASSESSMENT.map((a, i) => ({ key: a.key, score: 50 + i * 4, reason: 'x' })) };
  const r = normalizeReport(raw, plan, jdPoints);
  assert.equal(r.overall_score, 60, 'average of 50, 54, 58, 62, 66, 70');
  assert.equal(r.hire_signal, 'lean yes', 'the model cannot claim a stronger signal than its own scores');
  assert.deepEqual(r.assessment.map((a) => a.key), ASSESSMENT.map((a) => a.key));
  assert.equal(r.assessment[0].name, 'Relevance to the role');
});

test('scores are kept in range, and a missing assessment score is left out of the average', () => {
  const raw = { assessment: [{ key: 'relevance', score: 140 }, { key: 'experience', score: -5 }, { key: 'structure', score: 'n/a' }] };
  const r = normalizeReport(raw, plan, jdPoints);
  assert.deepEqual(r.assessment.slice(0, 3).map((a) => a.score), [100, 0, null]);
  assert.equal(r.overall_score, 50);
});

test('every planned question is in the report; unanswered ones score 1 with no tone or STAR', () => {
  const raw = {
    questions: [
      { id: 'Q1', answered: true, score: 9, star: { situation: true, result: 'yes' }, tone: 'shouty', ideal_answer: ' At Acme I owned payments. ', strengths: ['clear', 3, ''] },
      { id: 'Q9', answered: true, score: 5 },
    ],
  };
  const [q1, q2] = normalizeReport(raw, plan, jdPoints).questions;
  assert.equal(q1.score, 5);
  assert.deepEqual(q1.star, { situation: true, task: false, action: false, result: false });
  assert.equal(q1.tone, 'neutral', 'an unknown tone becomes neutral');
  assert.equal(q1.ideal_answer, 'At Acme I owned payments.');
  assert.deepEqual(q1.strengths, ['clear']);
  assert.deepEqual(q2, {
    id: 'Q2', answered: false, score: 1, answer_summary: '', star: { situation: false, task: false, action: false, result: false },
    strengths: [], gaps: [], better_answer_hint: '', ideal_answer: '', tone: null, tone_note: '',
  });
});

test('tone, sentiment and coverage labels come from fixed sets; an empty reply still makes a report', () => {
  const r = normalizeReport({ communication: { tone: 'confident', clarity: 7 }, sentiment: { overall: 'ecstatic', engagement: 'high' }, jd_coverage: [{ jd_point_id: 'JD1', status: 'strong' }] }, plan, jdPoints);
  assert.equal(r.communication.tone, 'confident');
  assert.equal(r.communication.clarity, 5);
  assert.deepEqual(r.sentiment, { overall: 'neutral', engagement: 'high', details: '' });
  assert.deepEqual(r.jd_coverage.map((c) => c.status), ['strong', 'missing']);
  const empty = normalizeReport(null, plan, jdPoints);
  assert.equal(empty.questions.length, 2);
  assert.equal(empty.overall_score, 0);
  assert.equal(empty.hire_signal, 'no');
  assert.deepEqual(empty.key_insights, []);
});

test('hiring signal bands', () => {
  assert.deepEqual([90, 80, 79, 68, 56, 55, 42, 41].map(hireSignal), ['strong yes', 'strong yes', 'yes', 'yes', 'lean yes', 'lean no', 'lean no', 'no']);
});
