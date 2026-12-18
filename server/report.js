// The feedback report: what the model is asked for, and the checks that turn its reply into a report the page
// can always show. The overall score is worked out here from the assessment scores, not left to the model.

/** The six assessment scores, each 0 to 100. The overall score is their average. */
export const ASSESSMENT = [
  { key: 'relevance', name: 'Relevance to the role', guide: 'answers speak to what this job needs' },
  { key: 'experience', name: 'Depth of experience', guide: 'real, specific experience, not generalities' },
  { key: 'structure', name: 'Structure', guide: 'clear flow; STAR for stories (situation, task, action, result)' },
  { key: 'evidence', name: 'Evidence and results', guide: 'own actions, outcomes, numbers' },
  { key: 'communication', name: 'Communication', guide: 'clear, concise, easy to follow when spoken' },
  { key: 'judgement', name: 'Judgement and problem solving', guide: 'sound reasoning, trade-offs, learning' },
];

export const HIRE_SIGNALS = ['strong yes', 'yes', 'lean yes', 'lean no', 'no'];
export const TONES = ['confident', 'enthusiastic', 'neutral', 'hesitant', 'uncertain'];
export const OVERALL_TONES = ['confident', 'neutral', 'hesitant'];
export const SENTIMENTS = ['positive', 'neutral', 'negative'];
export const ENGAGEMENT = ['high', 'medium', 'low'];
const COVERAGE = ['strong', 'partial', 'missing'];
const STAR = ['situation', 'task', 'action', 'result'];

/** The hiring signal that goes with an overall score, so the stamp never contradicts the number. */
export function hireSignal(score) {
  if (score >= 80) return 'strong yes';
  if (score >= 68) return 'yes';
  if (score >= 56) return 'lean yes';
  if (score >= 42) return 'lean no';
  return 'no';
}

/** A whole number between min and max, or `fallback` when the value is not a number. */
function score(value, min, max, fallback) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

const text = (value, fallback = '') => (typeof value === 'string' ? value.trim() : fallback);
const list = (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()) : []);
const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/**
 * @typedef {{ id: string, question: string }} PlannedQuestion
 * @typedef {{ id: string }} JdPoint
 */

/**
 * Turn the model's reply into a complete report: every planned question present, scores in range,
 * labels from the allowed sets, the overall score and hiring signal worked out from the assessment.
 * @param {any} raw the model's JSON
 * @param {{ questions: PlannedQuestion[] }} plan
 * @param {JdPoint[]} jdPoints
 */
export function normalizeReport(raw, plan, jdPoints) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const given = Array.isArray(r.assessment) ? r.assessment : [];
  const assessment = ASSESSMENT.map(({ key, name }) => {
    const a = given.find((x) => x && x.key === key) || {};
    return { key, name, score: score(a.score, 0, 100, null), reason: text(a.reason) };
  });
  const scored = assessment.filter((a) => a.score !== null).map((a) => /** @type {number} */ (a.score));
  const overall = scored.length ? Math.round(scored.reduce((x, y) => x + y, 0) / scored.length) : score(r.overall_score, 0, 100, 0);

  const answers = Array.isArray(r.questions) ? r.questions : [];
  const questions = plan.questions.map((p) => {
    const q = answers.find((x) => x && x.id === p.id) || {};
    const answered = q.answered === true;
    return {
      id: p.id,
      answered,
      score: answered ? score(q.score, 1, 5, 1) : 1,
      answer_summary: text(q.answer_summary),
      star: Object.fromEntries(STAR.map((k) => [k, answered && q.star?.[k] === true])),
      strengths: list(q.strengths),
      gaps: list(q.gaps),
      better_answer_hint: text(q.better_answer_hint),
      ideal_answer: text(q.ideal_answer),
      tone: answered ? oneOf(q.tone, TONES, 'neutral') : null,
      tone_note: answered ? text(q.tone_note) : '',
    };
  });

  const c = r.communication || {};
  const s = r.sentiment || {};
  const coverage = Array.isArray(r.jd_coverage) ? r.jd_coverage : [];
  return {
    overall_score: overall,
    hire_signal: hireSignal(overall),
    headline: text(r.headline, 'Your practice interview report'),
    summary: text(r.summary),
    assessment,
    communication: {
      tone: oneOf(c.tone, OVERALL_TONES, 'neutral'),
      clarity: score(c.clarity, 1, 5, 3),
      structure: score(c.structure, 1, 5, 3),
      conciseness: score(c.conciseness, 1, 5, 3),
      confidence: score(c.confidence, 1, 5, 3),
      notes: text(c.notes),
    },
    sentiment: { overall: oneOf(s.overall, SENTIMENTS, 'neutral'), engagement: oneOf(s.engagement, ENGAGEMENT, 'medium'), details: text(s.details) },
    key_insights: list(r.key_insights),
    questions,
    jd_coverage: jdPoints.map((p) => {
      const x = coverage.find((y) => y && y.jd_point_id === p.id) || {};
      return { jd_point_id: p.id, status: oneOf(x.status, COVERAGE, 'missing'), note: text(x.note) };
    }),
    top_strengths: list(r.top_strengths),
    top_improvements: list(r.top_improvements),
    practice_next: list(r.practice_next),
  };
}
