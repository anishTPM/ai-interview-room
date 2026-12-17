// Question types, picking a varied set of questions, and the interviewer's opening line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openingLine, pickQuestions, questionType, questionTypeChoices } from '../server/questionPlan.js';

const pool = ['recent', 'a', 'b', 'c', 'd', 'e'].map((name, i) => ({ id: `Q${i + 1}`, question: name }));
/** A repeatable random number source. */
const seeded = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

test('question types: mixed by default, unknown ones refused, every choice has a label and hint', () => {
  assert.equal(questionType(undefined), 'mixed');
  assert.equal(questionType(''), 'mixed');
  assert.equal(questionType('behavioural'), 'behavioural');
  assert.equal(questionType('trivia'), null);
  assert.equal(questionType('constructor'), null, 'object built-ins are not question types');
  for (const c of questionTypeChoices()) assert.ok(c.id && c.label && c.hint, JSON.stringify(c));
});

test('the most recent role always comes first, and questions are numbered in asking order', () => {
  for (let seed = 1; seed < 20; seed++) {
    const picked = pickQuestions(pool, 4, seeded(seed));
    assert.equal(picked[0].question, 'recent');
    assert.deepEqual(picked.map((q) => q.id), ['Q1', 'Q2', 'Q3', 'Q4']);
    assert.equal(new Set(picked.map((q) => q.question)).size, 4, 'no repeats');
  }
});

test('the rest vary from one interview to the next', () => {
  const orders = new Set();
  for (let seed = 1; seed < 40; seed++) orders.add(pickQuestions(pool, 3, seeded(seed)).map((q) => q.question).join(','));
  assert.ok(orders.size >= 8, `only ${orders.size} different interviews out of 39`);
});

test('a short pool gives what it has; an empty one is an error', () => {
  assert.equal(pickQuestions(pool.slice(0, 2), 4).length, 2);
  assert.throws(() => pickQuestions([], 2), /empty/);
  assert.throws(() => pickQuestions(/** @type {any} */ (undefined), 2), /empty/);
});

test('the opening greets, shows the résumé was read, explains the format, then asks the first question', () => {
  const s = { candidateName: 'Sam Test', interviewerName: 'Maya', role: 'Program Manager', company: 'Acme Pay', minutes: 10 };
  const plan = { reading_remark: 'The payments rollout really caught my eye.', questions: [{ question: 'What was your focus at Acme?' }, { question: 'x' }] };
  const line = openingLine(s, plan);
  assert.match(line, /^Hi Sam! I'm Maya/);
  assert.match(line, /gone through your résumé and the Program Manager role at Acme Pay/);
  assert.match(line, /2 questions in about 10 minutes/);
  assert.ok(line.endsWith('What was your focus at Acme?'));
  assert.match(openingLine({ ...s, company: '' }, { ...plan, questions: [plan.questions[0]] }), /Program Manager role\. .*one question/);
});
