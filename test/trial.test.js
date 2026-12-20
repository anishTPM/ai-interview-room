// The 90-second video trial: one question, the interviewer's name, no small talk.
import assert from 'node:assert/strict';
import test from 'node:test';
import { TRIAL_SECONDS, trialClosingLine, trialOpeningLine, trialPlan, trialStateNote } from '../server/trial.js';

const plan = { reading_remark: 'x', questions: [{ id: 'Q1', question: 'Tell me about your time at Acme.' }, { id: 'Q2', question: 'Another one?' }] };

test('the trial lasts 90 seconds and asks only the first question', () => {
  assert.equal(TRIAL_SECONDS, 90);
  assert.deepEqual(trialPlan(plan).questions.map((q) => q.id), ['Q1']);
  assert.equal(plan.questions.length, 2, 'the full plan is left as it was');
});

test('the trial opens with her name, says it is a quick trial, then asks the question, with no small talk', () => {
  const line = trialOpeningLine({ interviewerName: 'Cara' }, trialPlan(plan));
  assert.match(line, /^I'm Cara/);
  assert.match(line, /quick trial call/);
  assert.ok(line.endsWith('Tell me about your time at Acme.'));
  assert.doesNotMatch(line, /résumé|minutes/, 'no setting up context');
  assert.match(trialStateNote(), /Do not ask follow-ups/);
  assert.match(trialClosingLine('Sam Test'), /trial\. Thanks, Sam!/);
});
