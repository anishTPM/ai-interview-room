// Live speaking metrics for the candidate, computed from transcript timing.
export const FILLERS = ['um', 'uh', 'erm', 'like', 'you know', 'basically', 'actually', 'sort of', 'kind of', 'i mean', 'literally', 'so yeah'];

export function countFillers(text) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z' ]/g, ' ') + ' ';
  const out = {};
  for (const f of FILLERS) {
    const n = t.split(` ${f} `).length - 1;
    if (n) out[f] = n;
  }
  return out;
}

const words = (t) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** turns: [{role, text, startedAt, endedAt, questionId}] (final turns only) */
export function coachMetrics(turns, thinkTimes) {
  const user = turns.filter((t) => t.role === 'user');
  const agent = turns.filter((t) => t.role === 'assistant');
  // Typed answers (rehearsal) have no real duration: estimate at a natural 150 words per minute.
  const dur = (t) => {
    const s = ((t.endedAt || t.startedAt) - t.startedAt) / 1000;
    return s >= 1 ? s : Math.max(0.5, words(t.text) / 2.5);
  };
  const userSec = user.reduce((s, t) => s + dur(t), 0);
  const agentSec = agent.reduce((s, t) => s + dur(t), 0);
  const userWords = user.reduce((s, t) => s + words(t.text), 0);
  const fillers = {};
  user.forEach((t) => Object.entries(countFillers(t.text)).forEach(([k, v]) => (fillers[k] = (fillers[k] || 0) + v)));
  const fillerTotal = Object.values(fillers).reduce((a, b) => a + b, 0);

  // Per question: the candidate's words across the main answer + follow-ups.
  const perQuestion = {};
  user.forEach((t) => {
    if (!t.questionId) return;
    perQuestion[t.questionId] = (perQuestion[t.questionId] || 0) + words(t.text);
  });

  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  return {
    answers: user.length,
    talkRatio: userSec + agentSec ? userSec / (userSec + agentSec) : 0,
    wpm: userSec > 5 ? Math.round(userWords / (userSec / 60)) : 0,
    avgAnswerWords: user.length ? Math.round(userWords / user.length) : 0,
    longestAnswerWords: Math.max(0, ...user.map((t) => words(t.text))),
    fillers,
    fillerPer100: userWords ? +((fillerTotal / userWords) * 100).toFixed(1) : 0,
    avgThinkSec: +(avg(thinkTimes) / 1000).toFixed(1),
    perQuestion,
  };
}
