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
 * Angles for the first question. It is about the candidate's current or latest organisation as a whole,
 * never one résumé bullet, and the angle is drawn at random so the opening differs every time.
 */
export const OPENING_ANGLES = [
  'their role and scope there: what their team owns and what they are responsible for',
  'why they joined that organisation and how their role has grown since',
  'what a typical week looks like for them there',
  'the work there they are proudest of overall',
  'the people and teams they work with most there, and how',
  'the biggest change they have seen or driven since joining',
  'what the organisation does and where their work fits into it',
  'what they have learned most in their time there',
];

/** Angles for the other questions; each slot gets a different one, drawn at random. */
export const QUESTION_ANGLES = [
  'a decision they had to make with incomplete information',
  'a setback or mistake and what they learned',
  'a disagreement and how it was resolved',
  'influencing people they had no authority over',
  'a result they can measure',
  'how they decide what comes first',
  'a process or way of working they improved',
  'a tight deadline',
  'explaining something complex to a non-expert',
  'a risk they spotted early',
  'feedback they received and what they changed',
  'a tool or method they chose, and why',
  'helping a teammate or team succeed',
  'a moment they had to say no',
  'starting something from scratch',
  'what they would do in their first weeks in this role',
];

/**
 * Fisher-Yates shuffle into a new array.
 * @template T
 * @param {T[]} list
 * @param {() => number} random
 * @returns {T[]}
 */
function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * What this run of the planner must aim for, drawn at random on the server, so the model cannot fall back on
 * the same questions for the same résumé and job: an opening angle, and one requirement plus angle per other slot.
 * @param {Array<{ id: string }>} jdPoints
 * @param {number} slots how many questions after Q1
 * @param {() => number} [random]
 * @returns {{ opening: string, slots: Array<{ jd: string | null, angle: string }> }}
 */
export function planBrief(jdPoints, slots, random = Math.random) {
  const opening = OPENING_ANGLES[Math.floor(random() * OPENING_ANGLES.length)];
  const angles = shuffle(QUESTION_ANGLES, random);
  let jds = shuffle(jdPoints.map((p) => p.id), random);
  const out = [];
  for (let i = 0; i < Math.max(0, slots); i++) {
    if (jds.length === 0) jds = shuffle(jdPoints.map((p) => p.id), random);
    out.push({ jd: jds.shift() ?? null, angle: angles[i % angles.length] });
  }
  return { opening, slots: out };
}

/** Lower-case words of four letters or more, for comparing questions. */
const keyWords = (text) => new Set(String(text).toLowerCase().match(/[a-z]{4,}/g) || []);

/**
 * How alike two questions are, from 0 (no shared words) to 1 (same words).
 * @param {string} a
 * @param {string} b
 */
export function similarity(a, b) {
  const x = keyWords(a);
  const y = keyWords(b);
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}

/** Questions at least this alike count as a repeat. */
export const REPEAT_SIMILARITY = 0.5;

/**
 * Remembers, for a while, the questions already asked for one résumé and job, so the next interview avoids them.
 * Kept in memory only, under a hash of the résumé and job; nothing is written to disk.
 * @param {{ ttlMs?: number, max?: number, now?: () => number }} [opts]
 */
export function createQuestionMemory({ ttlMs = 24 * 60 * 60 * 1000, max = 40, now = Date.now } = {}) {
  /** @type {Map<string, { at: number, questions: string[] }>} */
  const seen = new Map();
  const fresh = (key) => {
    const e = seen.get(key);
    if (e && now() - e.at > ttlMs) seen.delete(key);
    return seen.get(key);
  };
  return {
    /** @param {string} key */
    recent: (key) => fresh(key)?.questions ?? [],
    /** @param {string} key @param {string[]} questions */
    remember(key, questions) {
      const before = fresh(key)?.questions ?? [];
      seen.set(key, { at: now(), questions: [...before, ...questions].slice(-max) });
      if (seen.size > 500) seen.delete(seen.keys().next().value);
    },
  };
}

/**
 * Keep the first question (the most recent role), then pick the rest at random from the pool,
 * and number them Q1, Q2, ... in the order they will be asked.
 * @template {{ id: string }} Q
 * @param {Q[]} pool questions from the model, most recent role first
 * @param {number} count how many the interview has
 * @param {() => number} [random] for tests
 * @param {string[]} [asked] questions already asked for this résumé and job
 * @returns {Q[]}
 */
export function pickQuestions(pool, count, random = Math.random, asked = []) {
  if (!Array.isArray(pool) || pool.length === 0) throw new Error('The question plan came back empty. Try again.');
  if (!(count >= 1)) return [];
  const [first, ...rest] = pool;
  // Questions close to ones asked before for this résumé and job go to the back, used only if nothing else is left.
  const isRepeat = (q) => asked.some((a) => similarity(/** @type {any} */ (q).question, a) >= REPEAT_SIMILARITY);
  const shuffled = shuffle(rest, random);
  const ordered = [...shuffled.filter((q) => !isRepeat(q)), ...shuffled.filter(isRepeat)];
  return [first, ...ordered.slice(0, count - 1)].map((q, i) => ({ ...q, id: `Q${i + 1}` }));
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
