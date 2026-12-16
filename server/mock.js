// Offline fallbacks used when no LLM key is configured, so the whole UI can be clicked through.

export function mockJdPoints(jd) {
  const lines = jd
    .split(/\n|•|·|;|(?<=\.)\s/)
    .map((l) => l.replace(/^[\s\-*\d.)]+/, '').trim())
    .filter((l) => l.split(' ').length >= 4)
    .slice(0, 8);
  const cats = ['core skill', 'delivery', 'leadership', 'domain', 'tooling', 'behaviour'];
  return lines.map((t, i) => ({ id: `JD${i + 1}`, text: t.split(' ').slice(0, 12).join(' '), category: cats[i % cats.length], weight: i < 4 ? 'must' : 'nice' }));
}

export function mockPlan(s) {
  const facts = s.resumeText
    .split(/\n|•/)
    .map((l) => l.trim())
    .filter((l) => l.length > 40)
    .slice(0, 8)
    .map((t, i) => ({ id: `R${i + 1}`, text: t.split(' ').slice(0, 14).join(' ') }));
  const jd = s.jdPoints.length ? s.jdPoints : [{ id: 'JD1', text: 'Core responsibilities of the role' }];
  /** @type {Array<[type: string, competency: string, ask: () => string]>} */
  const templates = [
    ['warm-up', 'Background', () => `To warm up, walk me through your journey so far, and what drew you to a ${s.role} role?`],
    ['behavioural', 'Delivery', () => `Tell me about a time you delivered something complex across several teams. What was your role, and how did it land?`],
    ['situational', 'Stakeholders', () => `Say two senior stakeholders want conflicting things on the same deadline. How would you handle it?`],
    ['role-depth', 'Execution', () => `How do you know a program is going off track before it's obvious to everyone else?`],
    ['behavioural', 'Ownership', () => `Tell me about a decision you made that turned out to be wrong. What did you do next?`],
    ['motivation', 'Motivation', () => `What would you want to achieve in your first ninety days here?`],
  ];
  const questions = templates.slice(0, s.numQuestions).map(([type, competency, q], i) => ({
    id: `Q${i + 1}`,
    question: q(),
    competency,
    type,
    jd_point_id: jd[i % jd.length].id,
    resume_point_id: facts[i] ? facts[i].id : null,
    why: `Checks ${competency.toLowerCase()} against "${jd[i % jd.length].text}".`,
    look_for: ['own actions', 'concrete example', 'measurable outcome'],
  }));
  return {
    candidate_first_name: s.candidateName.split(' ')[0],
    resume_highlights: facts,
    reading_remark: 'Thanks, this is really helpful, there is a lot of good delivery experience in here.',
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
    overall_score: base,
    hire_signal: base > 70 ? 'lean yes' : 'lean no',
    headline: 'Offline sample report: add an LLM key for a real assessment.',
    summary: 'This report was generated without a language model, from simple word counts. Configure LLM_API_KEY in .env to get question-by-question scoring, STAR analysis and JD coverage.',
    competencies: s.plan.questions.map((q) => ({ name: q.competency, score: 3, evidence: 'Not assessed offline.' })),
    questions: s.plan.questions.map((q, i) => ({
      id: q.id,
      answered: Boolean(answers[i]),
      score: answers[i] ? 3 : 1,
      answer_summary: answers[i] ? answers[i].text.slice(0, 160) : 'Not answered.',
      star: { situation: true, task: false, action: true, result: false },
      strengths: ['Answered in your own words'],
      gaps: ['Add a measurable result'],
      better_answer_hint: 'Close with the outcome in numbers and what you learned.',
    })),
    communication: { clarity: 3, structure: 3, conciseness: 3, confidence: 3, notes: `About ${coach?.wpm || '?'} words per minute.` },
    jd_coverage: s.jdPoints.map((p, i) => ({ jd_point_id: p.id, status: i < 2 ? 'partial' : 'missing', note: 'Offline estimate.' })),
    top_strengths: ['Completed the interview', 'Stayed on topic', 'Gave examples'],
    top_improvements: ['Quantify outcomes', 'Use STAR structure', 'Shorter openings'],
    practice_next: ['Re-answer your weakest question with a clear Result'],
  };
}
