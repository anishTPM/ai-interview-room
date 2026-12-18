// Builds the downloadable PDF: a short version of the report, with a "demo interview" watermark on every
// page and a footer naming the website and the time it was made, so it can't pass as a real assessment.
import { jsPDF, GState } from 'jspdf';
import { callFigures } from './stats.js';

const PAGE = { w: 210, h: 297, margin: 16 }; // A4, millimetres
/** @typedef {[number, number, number]} Rgb */
/** @type {Rgb} */ const RED = [163, 22, 26];
/** @type {Rgb} */ const INK = [28, 24, 21];
/** @type {Rgb} */ const GREY = [96, 88, 80];

/**
 * @typedef {object} ReportData the report page's data
 * @property {{ overall_score: number, hire_signal: string, headline: string, summary: string,
 *   assessment?: Array<{ key: string, name: string, score: number | null, reason?: string }>,
 *   communication: { tone?: string, clarity: number, structure: number, conciseness: number, confidence: number, notes?: string },
 *   sentiment?: { overall: string, engagement: string, details?: string },
 *   key_insights?: string[],
 *   top_strengths: string[], top_improvements: string[], practice_next: string[],
 *   questions: Array<{ id: string, answered: boolean, score: number, star?: Record<string, boolean>, answer_summary?: string,
 *     better_answer_hint?: string, ideal_answer?: string, tone?: string | null }>,
 *   jd_coverage: Array<{ jd_point_id: string, status: string, note?: string }> }} report
 * @property {{ questions: Array<{ id: string, question: string, competency: string }> }} plan
 * @property {Array<{ id: string, text: string }>} jdPoints
 * @property {Record<string, number>} [followups]
 * @property {{ wpm?: number, talkRatio: number, fillerPer100: number }} coach
 * @property {Array<{ rtt?: number, agentAudioDelay?: number, avatarFps?: number }>} stats
 * @property {number[]} latencies
 * @property {string} mode
 * @property {{ role: string, company?: string, candidateName: string, interviewerName: string }} session
 * @property {number} durationMs
 */
const TOP = 3; // items per list, as on the page

/**
 * The built-in PDF fonts only cover Western European characters. Swap common typography for plain
 * equivalents and drop anything else, rather than printing boxes.
 * @param {unknown} value
 * @returns {string}
 */
export function pdfText(value) {
  return String(value ?? '')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[•●]/g, '-')
    .replace(/→/g, '->')
    .replace(/[\u00A0\u2009\u202F]/g, ' ')
    .replace(/[^\n\x20-\x7E\xA1-\xFF]/g, '');
}

/**
 * Cut text to about `max` characters at a word boundary.
 * @param {unknown} value
 * @param {number} max
 */
export function shorten(value, max) {
  const text = pdfText(value).trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).trimEnd()}...`;
}

/** Human date and time in the visitor's own locale, e.g. "16 Dec 2026, 19:42". */
const stamp = (now) => now.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Writes lines top to bottom and starts a new watermarked page when one fills up. */
class Writer {
  /** @param {jsPDF} doc @param {string} host */
  constructor(doc, host) {
    this.doc = doc;
    this.host = host;
    this.y = PAGE.margin;
    this.watermark();
  }

  watermark() {
    const { doc } = this;
    doc.saveGraphicsState();
    doc.setGState(new GState({ opacity: 0.07 }));
    doc.setTextColor(...RED);
    doc.setFont('helvetica', 'bold');
    this.diagonal('DEMO INTERVIEW', 64, 0);
    this.diagonal(pdfText(this.host), 20, 16);
    doc.restoreGraphicsState();
  }

  /**
   * Text centred on the page along a 35° diagonal. jsPDF rotates around the text's start point,
   * so work the start point back from the centre.
   * @param {string} text @param {number} size @param {number} offset mm below the centre line
   */
  diagonal(text, size, offset) {
    const { doc } = this;
    const angle = (35 * Math.PI) / 180;
    doc.setFontSize(size);
    const half = doc.getTextWidth(text) / 2;
    const cx = PAGE.w / 2 + offset * Math.sin(angle);
    const cy = PAGE.h / 2 + offset * Math.cos(angle);
    doc.text(text, cx - half * Math.cos(angle), cy + half * Math.sin(angle), { angle: 35 });
  }

  /** Make sure `height` mm fit on this page. */
  room(height) {
    if (this.y + height <= PAGE.h - PAGE.margin - 8) return;
    this.doc.addPage();
    this.y = PAGE.margin;
    this.watermark();
  }

  /**
   * @param {string} text
   * @param {{ size?: number, bold?: boolean, color?: Rgb, indent?: number, gap?: number }} [style]
   */
  para(text, { size = 9.5, bold = false, color = INK, indent = 0, gap = 1.6 } = {}) {
    const { doc } = this;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(pdfText(text), PAGE.w - PAGE.margin * 2 - indent);
    const lineH = size * 0.42;
    this.room(lines.length * lineH);
    doc.text(lines, PAGE.margin + indent, this.y + lineH * 0.8);
    this.y += lines.length * lineH + gap;
  }

  heading(text) {
    this.room(28); // keep a heading with at least the first lines of its section
    this.y += 2.5;
    this.doc.setDrawColor(...RED);
    this.doc.setLineWidth(0.4);
    this.doc.line(PAGE.margin, this.y, PAGE.w - PAGE.margin, this.y);
    this.y += 1.5;
    this.para(text.toUpperCase(), { size: 9, bold: true, color: RED, gap: 1.2 });
  }

  bullets(items, mark) {
    items.slice(0, TOP).forEach((item) => this.para(`${mark} ${shorten(item, 180)}`, { indent: 2, gap: 0.8 }));
  }
}

/**
 * @param {ReportData} data the same data the report page shows
 * @param {{ site: string, now: Date }} context site address and creation time for the watermark and footer
 * @returns {Promise<jsPDF>}
 */
export async function buildReportPdf(data, { site, now }) {
  const { report: r, plan, jdPoints, followups = {}, coach, stats, latencies, mode, session, durationMs } = data;
  const host = site.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const when = stamp(now);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setProperties({ title: 'Interview Room: practice interview report (demo)', subject: `Demo practice interview from ${host}`, creator: host });
  const w = new Writer(doc, host);

  // Title and the demo notice
  w.para('Interview Room', { size: 9, bold: true, color: RED, gap: 0.6 });
  w.para('Practice interview report', { size: 17, bold: true, gap: 2.5 });
  const notice = `DEMO INTERVIEW. This report comes from a demo practice interview on ${site}, generated by AI on ${when}. It is practice feedback, not an assessment by any employer.`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const noticeLines = doc.splitTextToSize(pdfText(notice), PAGE.w - PAGE.margin * 2 - 6);
  const boxH = noticeLines.length * 3.6 + 4;
  doc.setDrawColor(...RED);
  doc.setFillColor(253, 243, 240);
  doc.setLineWidth(0.35);
  doc.rect(PAGE.margin, w.y, PAGE.w - PAGE.margin * 2, boxH, 'FD');
  doc.setTextColor(...RED);
  doc.text(noticeLines, PAGE.margin + 3, w.y + 4.8);
  w.y += boxH + 4;

  // Verdict
  const fuTotal = Object.values(followups).reduce((a, b) => a + b, 0);
  w.para(`Score ${r.overall_score}/100   ·   Hiring signal: ${r.hire_signal}`, { size: 12, bold: true, color: RED, gap: 1.2 });
  const role = `${session.role}${session.company ? `, ${session.company}` : ''}`;
  w.para(`${role}  ·  ${Math.max(1, Math.round(durationMs / 60000))} min  ·  ${plan.questions.length} questions  ·  ${fuTotal} follow-ups  ·  ${session.candidateName}, interviewed by ${session.interviewerName}`, { size: 8.5, color: GREY, gap: 2.5 });
  w.heading('Summary');
  w.para(shorten(r.headline, 200), { size: 11.5, bold: true, gap: 1.4 });
  w.para(shorten(r.summary, 700));

  // Assessment scores
  w.heading('Assessment scores');
  (r.assessment || []).forEach((a) => {
    w.para(`${a.name}: ${a.score === null ? 'not assessed' : `${a.score}/100`}`, { bold: true, gap: 0.3 });
    if (a.reason) w.para(shorten(a.reason, 200), { size: 8.5, color: GREY, indent: 3, gap: 1 });
  });

  // Tone and communication
  w.heading('Tone and communication');
  const comm = ['clarity', 'structure', 'conciseness', 'confidence'].map((k) => `${k[0].toUpperCase()}${k.slice(1)} ${r.communication[k]}/5`);
  const pace = [coach.wpm ? `Pace ${coach.wpm} wpm` : null, `You talking ${Math.round(coach.talkRatio * 100)}%`, `Fillers ${coach.fillerPer100} per 100 words`].filter(Boolean);
  if (r.communication.tone) w.para(`Overall tone: ${r.communication.tone}`, { bold: true, gap: 0.6 });
  w.para([...comm, ...pace].join('   ·   '), { gap: 1 });
  if (r.communication.notes) w.para(shorten(r.communication.notes, 260), { size: 8.5, color: GREY });

  // Sentiment and key insights
  if (r.sentiment) {
    w.heading('Sentiment');
    w.para(`${r.sentiment.overall}, engagement ${r.sentiment.engagement}`, { bold: true, gap: 0.6 });
    if (r.sentiment.details) w.para(shorten(r.sentiment.details, 260), { size: 9 });
  }
  if (r.key_insights?.length) {
    w.heading('Key insights');
    r.key_insights.slice(0, 5).forEach((item) => w.para(`* ${shorten(item, 200)}`, { indent: 2, gap: 0.8 }));
  }

  // Strengths, gaps, next steps
  w.heading('Strengths');
  w.bullets(r.top_strengths, '+');
  w.heading('Gaps');
  w.bullets(r.top_improvements, '-');
  w.heading('Practise next');
  w.bullets(r.practice_next, '>');

  // Questions
  w.heading('Question by question');
  r.questions.forEach((q) => {
    const p = plan.questions.find((x) => x.id === q.id);
    if (!p) return;
    const star = ['situation', 'task', 'action', 'result'].map((k) => (q.star?.[k] ? k[0].toUpperCase() : '-')).join(' ');
    w.room(22);
    const tone = q.tone ? `  ·  Tone ${q.tone}` : '';
    w.para(`${q.id}  ·  ${p.competency}  ·  ${q.score}/5  ·  STAR ${star}${tone}  ·  ${followups[q.id] || 0} of 2 follow-ups`, { size: 8.5, bold: true, color: RED, gap: 0.6 });
    w.para(shorten(p.question, 220), { bold: true, gap: 0.8 });
    w.para(`Answer: ${q.answered ? shorten(q.answer_summary, 300) : 'Not answered in the time available.'}`, { size: 9, gap: 0.8 });
    if (q.better_answer_hint) w.para(`To make it a 5: ${shorten(q.better_answer_hint, 240)}`, { size: 9, color: GREY, gap: 0.8 });
    if (q.ideal_answer) w.para(`Ideal answer: ${shorten(q.ideal_answer, 900)}`, { size: 9, indent: 3, gap: 2.4 });
    else w.y += 1.6;
  });

  // Job description coverage
  w.heading('Job description coverage');
  r.jd_coverage.forEach((c) => {
    const point = jdPoints.find((x) => x.id === c.jd_point_id);
    w.para(`${c.jd_point_id}  ${String(c.status).toUpperCase()}  ${shorten(point?.text, 120)}`, { size: 8.5, gap: 0.7 });
  });

  // The call
  w.heading('The call, measured by Agora');
  w.para(
    callFigures({ mode, stats, latencies })
      .map(([k, v]) => `${k} ${v}`)
      .join('   ·   '),
    { size: 8.5 },
  );

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GREY);
    doc.text(pdfText(`Demo practice interview from ${host}  ·  AI generated, not a hiring decision  ·  ${when}`), PAGE.margin, PAGE.h - 9);
    doc.text(`Page ${i} of ${pages}`, PAGE.w - PAGE.margin, PAGE.h - 9, { align: 'right' });
  }
  return doc;
}
