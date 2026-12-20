// The video trial on the demo's own Anam minutes: 90 seconds, one question, no small talk.
// A full video interview needs the visitor's own Anam key.

export const TRIAL_SECONDS = 90;

/** The trial asks only the first planned question. @template {{ questions: any[] }} P @param {P} plan @returns {P} */
export const trialPlan = (plan) => ({ ...plan, questions: plan.questions.slice(0, 1) });

/**
 * What the interviewer says first: her name, that this is a quick trial, and the question.
 * @param {{ interviewerName: string }} s
 * @param {{ questions: Array<{ question: string }> }} plan
 */
export const trialOpeningLine = (s, plan) => `I'm ${s.interviewerName}, and this is a quick trial call, so just one question. ${plan.questions[0].question}`;

/** Her brief for the whole trial (the server re-sends it after each turn). */
export const trialStateNote = () =>
  'CURRENT STATE: this is a 90-second trial with one question, already asked. Do not ask follow-ups or new questions. After their answer, thank them in one short sentence, say the trial is over, and tell them they can press "End interview" to see their feedback. Keep it under 25 words.';

/** Said when the trial clock is almost out. @param {string} candidateName */
export const trialClosingLine = (candidateName) => `That's the end of our quick trial. Thanks, ${candidateName.split(' ')[0] || 'there'}! Your feedback is coming up now.`;
