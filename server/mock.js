// Offline fallbacks used when no LLM key is configured, so the whole UI can be clicked through.
import { OPENING_ANGLES } from './questionPlan.js';
import { ASSESSMENT } from './report.js';

export function mockJdPoints(jd) {
  const lines = jd
    .split(/\n|•|·|;|(?<=\.)\s/)
    .map((l) => l.replace(/^[\s\-*\d.)]+/, '').trim())
    .filter((l) => l.split(' ').length >= 4)
    .slice(0, 8);
  const cats = ['core skill', 'delivery', 'leadership', 'domain', 'tooling', 'behaviour'];
  return lines.map((t, i) => ({ id: `JD${i + 1}`, text: t.split(' ').slice(0, 12).join(' '), category: cats[i % cats.length], weight: i < 4 ? 'must' : 'nice' }));
}

/** @type {Record<string, string[]>} easy rehearsal questions per question type (role is filled in) */
const MOCK_POOL = {
  behavioural: [
    'Tell me about a time you delivered something complex across several teams. What was your part?',
    'Tell me about a decision you made that turned out to be wrong. What did you do next?',
    'Tell me about a time you had to hit a tight deadline. How did you get there?',
    'Tell me about a time you disagreed with a colleague. How did it end?',
  ],
  situational: [
    'Say two senior stakeholders want conflicting things on the same deadline. What would you do?',
    'A key person on your team is out the week before a launch. How would you handle it?',
    'Your project is two weeks late and nobody has told the sponsor yet. What do you do first?',
    'A team keeps missing its commitments. How would you approach it?',
  ],
  technical: [
    'Which tools do you rely on most to track delivery, and why those?',
    'How would you explain a technical risk to someone non-technical?',
    'How do you decide what to measure on a project, and how do you report it?',
    'Walk me through how you would plan a release that touches several systems.',
  ],
  leadership: [
    'How do you keep senior stakeholders informed without overloading them?',
    'Tell me about a time you influenced a decision without having authority.',
    'How do you get a team to own a goal rather than just follow a plan?',
    'How do you handle a stakeholder who keeps changing priorities?',
  ],
  role: [
    'How do you know a program is going off track before it is obvious to everyone?',
    'What does a good week look like for you in a {role} role?',
    'Which part of the {role} job do you think matters most, and why?',
    'How would you spend your first month in this role?',
  ],
  motivation: [
    'What drew you to this {role} role?',
    'What would you want to achieve in your first ninety days here?',
    'What kind of team do you do your best work in?',
    'What is something you have learned recently that changed how you work?',
  ],
};

/**
 * The rehearsal plan (no LLM): Q1 asks about the latest organisation, then easy questions of the chosen type, in random order.
 * @param {any} s the session
 * @param {number} poolSize how many questions to return (the server picks from them)
 * @param {() => number} [random]
 * @param {{ opening: string }} [brief] the angles the server drew for this run
 */
export function mockPlan(s, poolSize, random = Math.random, brief = undefined) {
  const facts = s.resumeText
    .split(/\n|•/)
    .map((l) => l.trim())
    .filter((l) => l.length > 40)
    .slice(0, 8)
    .map((t, i) => ({ id: `R${i + 1}`, text: t.split(' ').slice(0, 14).join(' ') }));
  const jd = s.jdPoints.length ? s.jdPoints : [{ id: 'JD1', text: 'Core responsibilities of the role' }];
  const types = s.questionType === 'mixed' || !MOCK_POOL[s.questionType] ? Object.keys(MOCK_POOL) : [s.questionType];
  const toPool = (list) => list.flatMap((type) => MOCK_POOL[type].map((q) => ({ type, q: q.replaceAll('{role}', s.role) })));
  const pool = toPool(types);
  pool.sort(() => random() - 0.5);
  // A long interview of one type can need more sample questions than that type has: top up from the others.
  if (pool.length < poolSize - 1) pool.push(...toPool(Object.keys(MOCK_POOL).filter((t) => !types.includes(t))));
  // The latest job line, e.g. "Senior PM, Acme Pay (2022 to now): led..." -> "Senior PM at Acme Pay".
  const latest = facts[0]?.text.split(/[(:]/)[0].trim().replace(/,\s*/, ' at ');
  // Q1 is about the latest organisation as a whole, from the angle the server drew.
  const org = latest?.includes(' at ') ? latest.split(' at ').slice(1).join(' at ') : 'your current organisation';
  const angle = brief?.opening ?? OPENING_ANGLES[0];
  const recent = `Thinking about ${org}, tell me about ${angle.replace(/\btheir\b/g, 'your').replace(/\bthey\b/g, 'you').replace(/\bthem\b/g, 'you')}.`;
  const asked = [{ type: 'role-depth', q: recent }, ...pool].slice(0, poolSize);
  const questions = asked.map(({ type, q }, i) => ({
    id: `Q${i + 1}`,
    question: q,
    competency: type === 'role' ? 'Role knowledge' : type[0].toUpperCase() + type.slice(1),
    type,
    jd_point_id: jd[i % jd.length].id,
    resume_point_id: i > 0 && facts[i] ? facts[i].id : null,
    why: `Checks ${type} against "${jd[i % jd.length].text}".`,
    look_for: ['own actions', 'concrete example', 'measurable outcome'],
  }));
  return {
    candidate_first_name: s.candidateName.split(' ')[0],
    resume_highlights: facts,
    reading_remark: 'There is a lot of good delivery experience in here.',
    questions,
  };
}

const FOLLOWUPS = [
  'Mm, okay. And what exactly was your part in that, versus the team?',
  'Got it. How did you measure whether it worked?',
];

/** Very small state machine standing in for the LLM interviewer. */
export function mockReply(s, messages) {
  const userTurns = messages.filter((m) => m.role === 'user').length;
  const qs = s.plan.questions;
  // pattern per question: main, followup, (next main)
  const step = userTurns - 1; // 0 = answer to Q1
  const qIndex = Math.floor(step / 2);
  const isFollow = step % 2 === 0;
  if (qIndex >= qs.length) {
    return "That's everything from my side, thanks so much for your time today. You can press End interview whenever you're ready to see your feedback.";
  }
  if (isFollow) return FOLLOWUPS[qIndex % FOLLOWUPS.length];
  const next = qs[qIndex + 1];
  if (!next) return "Thanks, that's really useful. Do you have any questions for me? Otherwise, you can press End interview to see your feedback.";
  return `Thanks, that makes sense. Next one: ${next.question}`;
}

export function mockClassify(s, text) {
  const q = s.plan.questions.find((x) => text.includes(x.question));
  if (q) return { kind: 'main', question_id: q.id, note: '' };
  if (/end interview|questions for me|thanks so much/i.test(text)) return { kind: 'closing', question_id: null, note: '' };
  if (/\?/.test(text) && s.currentQuestionId) return { kind: 'followup', question_id: s.currentQuestionId, note: 'digs for specifics' };
  return { kind: 'smalltalk', question_id: null, note: '' };
}

export function mockReport(s, transcriptTurns, coach) {
  const answers = transcriptTurns.filter((t) => t.role === 'user');
  const words = answers.reduce((n, a) => n + a.text.split(/\s+/).length, 0);
  const base = Math.min(85, 40 + Math.round(words / 25));
  return {
    headline: 'Offline sample report: add an LLM key for a real assessment.',
    summary: 'This report was generated without a language model, from simple word counts. Configure LLM_API_KEY in .env to get question-by-question scoring, sample answers, tone, sentiment and JD coverage.',
    assessment: ASSESSMENT.map((a, i) => ({ key: a.key, score: Math.max(0, base - i * 3), reason: 'Offline estimate from answer length.' })),
    communication: { tone: 'neutral', clarity: 3, structure: 3, conciseness: 3, confidence: 3, notes: `About ${coach?.wpm || '?'} words per minute.` },
    sentiment: { overall: 'positive', engagement: answers.length > 1 ? 'high' : 'medium', details: 'Offline estimate: you kept answering throughout.' },
    key_insights: ['Offline sample: longer answers scored higher here', 'Connect a language model for patterns across your answers'],
    questions: s.plan.questions.map((q, i) => ({
      id: q.id,
      answered: Boolean(answers[i]),
      score: answers[i] ? 3 : 1,
      answer_summary: answers[i] ? answers[i].text.slice(0, 160) : 'Not answered.',
      star: { situation: true, task: false, action: true, result: false },
      strengths: ['Answered in your own words'],
      gaps: ['Add a measurable result'],
      better_answer_hint: 'Close with the outcome in numbers and what you learned.',
      ideal_answer: `In my last role I owned [the area this question is about]. The situation was [one line of context]. My task was [what you were responsible for]. I [two or three things you did yourself]. As a result, [your number] improved, and I learned [one lesson] that I would bring to this ${s.role} role.`,
      tone: answers[i] ? 'neutral' : null,
      tone_note: answers[i] ? 'Offline estimate.' : '',
    })),
    jd_coverage: s.jdPoints.map((p, i) => ({ jd_point_id: p.id, status: i < 2 ? 'partial' : 'missing', note: 'Offline estimate.' })),
    top_strengths: ['Completed the interview', 'Stayed on topic', 'Gave examples'],
    top_improvements: ['Quantify outcomes', 'Use STAR structure', 'Shorter openings'],
    practice_next: ['Re-answer your weakest question with a clear Result'],
  };
}
