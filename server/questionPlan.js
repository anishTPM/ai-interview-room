// What kind of questions to ask, and how to turn a pool of candidate questions into a varied interview.
// The model writes a few more questions than needed; the server picks at random so two interviews with
// the same résumé and job do not run the same way. The first question always stays: it is about the
// candidate's most recent role.

/** @typedef {'mixed' | 'behavioural' | 'technical' | 'situational' | 'leadership' | 'role' | 'motivation'} QuestionType */

/** @type {Record<QuestionType, { label: string, hint: string, guide: string }>} hint is shown to the visitor, guide goes to the model */
export const QUESTION_TYPES = {
  mixed: {
    label: 'Mixed',
    hint: 'A bit of everything, like a real first round.',
    guide: 'a natural mix: a little of each of behavioural, situational, role knowledge and motivation, the way a real first-round interview runs',
  },
  behavioural: {
    label: 'Behavioural',
    hint: '"Tell me about a time…" stories from your past.',
    guide: 'behavioural only: "tell me about a time..." questions about real past situations, answerable with a short STAR story',
  },
  technical: {
    label: 'Technical',
    hint: 'Easy questions on the tools and methods in the job.',
    guide:
      'easy technical questions about the tools, methods and technology named in the job and the résumé: how something works, how you would approach it, what you used and why. No coding, no system design, no maths',
  },
  situational: {
    label: 'Situational',
    hint: '"What would you do if…" scenarios.',
    guide: 'situational only: short, realistic "what would you do if..." scenarios from this role, with one clear problem each',
  },
  leadership: {
    label: 'Leadership and stakeholders',
    hint: 'Influence, conflict and keeping people aligned.',
    guide: 'leading people and working with stakeholders: influence, conflict, communication up and across, decisions, ownership',
  },
  role: {
    label: 'Role and domain',
    hint: 'What the job and its industry involve day to day.',
    guide: 'what this role and its industry actually involve: day-to-day practices, the domain, priorities and how the candidate would do the job',
  },
  motivation: {
    label: 'Motivation and fit',
    hint: 'Why this role, how you work, what you want.',
    guide: 'motivation, values and fit: why this role, how they like to work, what they are looking for, how they learn and grow',
  },
};

/** The choices as the page shows them, in order. */
export const questionTypeChoices = () => Object.entries(QUESTION_TYPES).map(([id, t]) => ({ id, label: t.label, hint: t.hint }));

/**
 * The question type the visitor chose. Missing means 'mixed'; anything unknown is rejected.
 * @param {unknown} value
 * @returns {QuestionType | null}
 */
export function questionType(value) {
  if (value == null || value === '') return 'mixed';
  const type = String(value);
  return Object.hasOwn(QUESTION_TYPES, type) ? /** @type {QuestionType} */ (type) : null;
}

/**
 * Keep the first question (the most recent role), then pick the rest at random from the pool,
 * and number them Q1, Q2, ... in the order they will be asked.
 * @template {{ id: string }} Q
 * @param {Q[]} pool questions from the model, most recent role first
 * @param {number} count how many the interview has
 * @param {() => number} [random] for tests
 * @returns {Q[]}
 */
export function pickQuestions(pool, count, random = Math.random) {
  if (!Array.isArray(pool) || pool.length === 0) throw new Error('The question plan came back empty. Try again.');
  if (!(count >= 1)) return [];
  const [first, ...rest] = pool;
  const shuffled = [...rest];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return [first, ...shuffled.slice(0, count - 1)].map((q, i) => ({ ...q, id: `Q${i + 1}` }));
}

/**
 * What the interviewer says first: a warm hello, a word that shows she has read the résumé and the job,
 * how the interview will run, and the first question. Spoken aloud, so plain words only.
 * @param {{ candidateName: string, interviewerName: string, role: string, company?: string, minutes: number }} s
 * @param {{ reading_remark: string, questions: Array<{ question: string }> }} plan
 */
export function openingLine(s, plan) {
  const first = s.candidateName.split(' ')[0] || 'there';
  const n = plan.questions.length;
  const where = s.company ? ` at ${s.company}` : '';
  return [
    `Hi ${first}! I'm ${s.interviewerName}, thanks for joining, it's nice to meet you.`,
    `I've gone through your résumé and the ${s.role} role${where}. ${plan.reading_remark}`,
    `So, we'll do ${n === 1 ? 'one question' : `${n} questions`} in about ${s.minutes} minutes. A minute or so per answer is perfect.`,
    `Let's start with your most recent work. ${plan.questions[0].question}`,
  ].join(' ');
}
