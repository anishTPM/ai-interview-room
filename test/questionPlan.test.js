// Question types, picking a varied set of questions, and the interviewer's opening line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createQuestionMemory, OPENING_ANGLES, openingLine, pickQuestions, planBrief, QUESTION_ANGLES, questionType, questionTypeChoices, similarity } from '../server/questionPlan.js';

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

const JD = ['JD1', 'JD2', 'JD3', 'JD4', 'JD5', 'JD6'].map((id) => ({ id }));

test('each plan gets a randomly drawn opening angle and a different requirement and angle per question', () => {
  const brief = planBrief(JD, 5, seeded(7));
  assert.ok(OPENING_ANGLES.includes(brief.opening));
  assert.equal(brief.slots.length, 5);
  assert.equal(new Set(brief.slots.map((b) => b.jd)).size, 5, 'no requirement twice while others are unused');
  assert.equal(new Set(brief.slots.map((b) => b.angle)).size, 5, 'no angle twice');
  for (const b of brief.slots) assert.ok(QUESTION_ANGLES.includes(b.angle));
});

test('the drawn brief differs from one interview to the next, for the same job', () => {
  const briefs = new Set();
  for (let seed = 1; seed < 30; seed++) briefs.add(JSON.stringify(planBrief(JD, 3, seeded(seed * 104729))));
  assert.ok(briefs.size >= 25, `only ${briefs.size} different briefs out of 29`);
  const openings = new Set();
  for (let seed = 1; seed < 60; seed++) openings.add(planBrief(JD, 1, seeded(seed * 104729)).opening);
  assert.ok(openings.size >= 5, `only ${openings.size} opening angles used`);
});

test('more questions than requirements reuse requirements only after all are used; no requirements still works', () => {
  const brief = planBrief(JD.slice(0, 2), 5, seeded(3));
  assert.deepEqual(new Set(brief.slots.slice(0, 2).map((b) => b.jd)), new Set(['JD1', 'JD2']));
  assert.ok(brief.slots.every((b) => b.jd));
  assert.deepEqual(planBrief([], 2, seeded(3)).slots.map((b) => b.jd), [null, null]);
});

test('questions asked before for the same résumé and job are picked last', () => {
  const fresh = [
    { id: 'Q1', question: 'Tell me about your role at Acme' },
    { id: 'Q2', question: 'How did you handle the payments migration deadline?' },
    { id: 'Q3', question: 'Describe a disagreement with engineering leads' },
    { id: 'Q4', question: 'What would you change in your first weeks here?' },
  ];
  const asked = ['How did you handle the payments migration deadline at Acme?'];
  for (let seed = 1; seed < 20; seed++) {
    const picked = pickQuestions(fresh, 3, seeded(seed), asked).map((q) => q.question);
    assert.ok(!picked.includes(fresh[1].question), `seed ${seed} repeated a question: ${picked}`);
  }
  assert.equal(pickQuestions(fresh, 4, seeded(1), asked).length, 4, 'a repeat is still used when nothing else is left');
});

test('similar questions are recognised, different ones are not', () => {
  assert.ok(similarity('How did you handle the payments migration deadline?', 'How did you handle the deadline on the payments migration?') >= 0.5);
  assert.ok(similarity('Describe a disagreement with engineering', 'What tools do you use for planning?') < 0.2);
  assert.equal(similarity('', 'anything'), 0);
});

test('the question memory keeps recent questions per résumé and job, and forgets them after a day', () => {
  let t = 0;
  const memory = createQuestionMemory({ now: () => t, max: 3 });
  memory.remember('a', ['q1', 'q2']);
  memory.remember('a', ['q3', 'q4']);
  assert.deepEqual(memory.recent('a'), ['q2', 'q3', 'q4'], 'only the newest are kept');
  assert.deepEqual(memory.recent('b'), []);
  t = 25 * 60 * 60 * 1000;
  assert.deepEqual(memory.recent('a'), []);
});
