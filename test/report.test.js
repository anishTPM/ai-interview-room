import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, median, callFigures } from '../src/lib/stats.js';
import { buildReportPdf, pdfText, shorten } from '../src/lib/reportPdf.js';

const sample = {
  report: {
    overall_score: 58,
    hire_signal: 'lean no',
    headline: 'Real program instincts, but answers were brief.',
    summary: 'Sam gave a concise account of the migration “with no rollback” — but left most points open.',
    assessment: [{ key: 'relevance', name: 'Relevance to the role', score: 62, reason: 'Ran the go/no-go meeting.' }],
    communication: { tone: 'hesitant', clarity: 4, structure: 2, conciseness: 4, confidence: 3, notes: 'Short answers.' },
    sentiment: { overall: 'positive', engagement: 'medium', details: 'Stayed engaged throughout.' },
    key_insights: ['Your best answers named the team size'],
    top_strengths: ['Concrete mechanisms', 'Clear outcome', 'Early escalation', 'A fourth one'],
    top_improvements: ['State your role'],
    practice_next: ['Prepare a stakeholder story'],
    questions: [
      { id: 'Q1', answered: true, score: 3, star: { situation: true, action: true }, strengths: [], gaps: [], answer_summary: 'Aligned five teams.', better_answer_hint: 'Add scale.', ideal_answer: 'At Acme I led the migration across five teams.', tone: 'confident' },
      { id: 'Q2', answered: false, score: 1, star: {}, strengths: [], gaps: [], answer_summary: '', better_answer_hint: '' },
    ],
    jd_coverage: [{ jd_point_id: 'JD1', status: 'covered', note: 'Yes' }],
  },
  plan: {
    questions: [
      { id: 'Q1', question: 'Tell me about the migration.', competency: 'Ownership', jd_point_id: 'JD1', resume_point_id: 'R1' },
      { id: 'Q2', question: 'How do you report status?', competency: 'Communication', jd_point_id: 'JD1', resume_point_id: null },
    ],
    resume_highlights: [{ id: 'R1', text: 'Led a 5-team migration' }],
  },
  jdPoints: [{ id: 'JD1', text: 'Own delivery of multi-team programs' }],
  followups: { Q1: 1 },
  coach: { wpm: 140, talkRatio: 0.45, fillerPer100: 2 },
  stats: [],
  latencies: [900, 1200, 1500],
  mode: 'rehearsal',
  session: { role: 'Program Manager', company: 'Acme', candidateName: 'Sam', interviewerName: 'Maya' },
  durationMs: 5 * 60000,
};

test('average and median handle empty and normal lists', () => {
  assert.equal(average([]), 0);
  assert.equal(median([]), 0);
  assert.equal(average([1, 2, 4]), 2);
  assert.equal(median([3, 1, 2]), 2);
});

test('call figures show network numbers only for live calls', () => {
  const rehearsal = Object.fromEntries(callFigures({ mode: 'rehearsal', stats: [{ rtt: 80 }], latencies: [1000] }));
  assert.equal(rehearsal['Median response'], '1.00 s');
  assert.equal(rehearsal['Round trip'], '–');
  const live = Object.fromEntries(callFigures({ mode: 'live', stats: [{ rtt: 80, agentAudioDelay: 200, avatarFps: 25 }], latencies: [] }));
  assert.equal(live['Round trip'], '80 ms');
  assert.equal(live['Median response'], '–');
});

test('PDF text drops characters the built-in fonts cannot draw', () => {
  assert.equal(pdfText('“quoted” – it’s… → done'), '"quoted" - it\'s... -> done');
  assert.equal(pdfText('emoji 🎉 gone'), 'emoji  gone');
  assert.equal(pdfText(null), '');
  assert.equal(pdfText('café · ok'), 'café · ok');
});

test('shorten cuts at a word boundary', () => {
  assert.equal(shorten('short', 50), 'short');
  const cut = shorten('one two three four five six seven eight nine ten', 20);
  assert.ok(cut.endsWith('...'));
  assert.ok(cut.length <= 23);
  assert.ok(!/\s\.\.\.$/.test(cut));
});

test('the PDF carries the demo watermark, the site and the date on every page', async () => {
  const now = new Date('2026-12-16T14:30:00Z');
  const doc = await buildReportPdf(sample, { site: 'https://ai-interview.example.com', now });
  const pages = doc.getNumberOfPages();
  assert.ok(pages >= 1);
  const raw = doc.output();
  assert.equal(raw.match(/\(DEMO INTERVIEW\)/g)?.length, pages, 'watermark once per page');
  assert.match(raw, /demo practice interview on https:\/\/ai-interview\.example\.com/);
  assert.match(raw, new RegExp(`Page ${pages} of ${pages}`));
  assert.match(raw, /2026/);
  assert.match(raw, /Score 58\/100/);
  assert.ok(!raw.includes('A fourth one'), 'lists are cut to the top three');
  for (const part of ['ASSESSMENT SCORES', 'Relevance to the role: 62/100', 'TONE AND COMMUNICATION', 'Overall tone: hesitant', 'SENTIMENT', 'KEY INSIGHTS', 'Ideal answer: At Acme', 'Tone confident']) {
    assert.ok(raw.includes(part), `the PDF shows ${part}`);
  }
});

test('a long report spills onto more pages, each with the footer', async () => {
  const long = structuredClone(sample);
  long.report.assessment = Array.from({ length: 40 }, (_, i) => ({ key: `k${i}`, name: `Skill ${i}`, score: 60, reason: 'Evidence '.repeat(15) }));
  const doc = await buildReportPdf(long, { site: 'https://x.test', now: new Date() });
  const pages = doc.getNumberOfPages();
  assert.ok(pages > 1);
  const raw = doc.output();
  for (let i = 1; i <= pages; i++) assert.match(raw, new RegExp(`Page ${i} of ${pages}`));
});
