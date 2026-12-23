// Draws the "How it works" story into an SVG element. See ribbonStory.js for the timing.
import { HEARD, OUT_OF, SCORE, bump, circled, clamp, ease, lerp, loudness, pull, scoreRing, seg, shape, toPath, underline, voice } from './ribbonStory.js';

const NS = 'http://www.w3.org/2000/svg';
/** The story fits this box. On wide screens the pages and the voice spread past its sides. */
export const VIEW = { width: 440, height: 440 };
const CENTRE = VIEW.width / 2;
const PAGE = { width: 318, height: 212 };
const LINE_Y = 142;
const QUESTION_MARK = 'M152 128 C146 34 290 26 290 118 C290 184 220 186 220 246';

function el(tag, attrs, parent, text = undefined) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  parent.appendChild(node);
  return node;
}

function place(node, { x = 0, y = 0, rotate = 0, scale = 1, opacity = 1 }) {
  node.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rotate.toFixed(2)}) scale(${scale.toFixed(4)})`);
  node.style.opacity = String(clamp(opacity));
  node.style.visibility = opacity <= 0.002 ? 'hidden' : 'visible';
}

/** A point on a tilted page, in stage coordinates. */
function onPage(page, x, y) {
  const a = (page.rotate * Math.PI) / 180;
  return { x: page.x + x * Math.cos(a) - y * Math.sin(a), y: page.y + x * Math.sin(a) + y * Math.cos(a) };
}

function drawPage(root, label, title, lines) {
  const g = el('g', {}, root);
  el('rect', { x: 5, y: 6, width: PAGE.width, height: PAGE.height, class: 'rs-shade' }, g);
  el('rect', { width: PAGE.width, height: PAGE.height, class: 'rs-page' }, g);
  el('text', { x: 24, y: 34, class: 'rs-label' }, g, label);
  el('text', { x: 24, y: 66, class: 'rs-title' }, g, title);
  const nodes = lines.map((line, i) => el('text', { x: 24, y: LINE_Y + (i - 1) * 38, class: i === 1 ? 'rs-line key' : 'rs-line' }, g, line));
  return { g, keyWidth: nodes[1].getComputedTextLength() };
}

function drawTag(root, label) {
  const g = el('g', {}, root);
  el('rect', { x: -24, y: -15, width: 48, height: 30, class: 'rs-tag' }, g);
  el('text', { y: 5.5, class: 'rs-tag-text' }, g, label);
  return g;
}

function drawQuestion(root, lines) {
  const g = el('g', {}, root);
  lines.forEach((line, i) => el('text', { x: CENTRE, y: i * 34, class: 'rs-question' }, g, line));
  return g;
}

/**
 * Build the scene once. Fonts must be loaded first, because the ribbon is fitted to the words.
 * @param {SVGSVGElement} svg
 */
export function createRibbonScene(svg) {
  svg.replaceChildren();
  const job = drawPage(svg, 'Job post', 'Program manager', ['Build roadmaps', 'Manage cross-team risks', 'Report to executives']);
  const resume = drawPage(svg, 'Your résumé', 'Last role', ['Cut release time by a third', 'Led a project with several teams', 'Trained new managers']);
  const trace = el('path', { class: 'rs-trace' }, svg);
  const jobTag = drawTag(svg, 'JD2');
  const factTag = drawTag(svg, 'R2');
  const question = drawQuestion(svg, ['Tell me about a risk that', 'nearly delayed a launch.']);
  const followUp = drawQuestion(svg, ['What did you do,', 'personally?']);

  const parts = HEARD.map(({ label, at }, i) => {
    const g = el('g', {}, svg);
    el('rect', { x: -49, y: -19, width: 98, height: 38 }, g);
    el('text', { y: 5.5 }, g, label);
    return { g, at, x: 64 + i * 104 };
  });

  const track = el('circle', { cx: CENTRE, cy: 170, r: 118, class: 'rs-track' }, svg);
  const score = el('g', {}, svg);
  el('text', { y: 22, class: 'rs-score' }, score, SCORE);
  el('text', { y: 58, class: 'rs-out-of' }, score, `out of ${OUT_OF}`);
  const tip = el('g', {}, svg);
  el('text', { x: CENTRE, y: 0, class: 'rs-question' }, tip, 'Good answer. One tip:');
  el('text', { x: CENTRE, y: 32, class: 'rs-tip' }, tip, 'Say your own part first.');

  // Silk, as elsewhere on the site: a shadowed underside, a body and one thin sheen.
  const ribbon = ['rs-under', 'rs-body', 'rs-sheen'].map((name) => el('path', { class: name }, svg));
  const dot = el('circle', { r: 8, class: 'rs-dot' }, svg);

  const guide = el('path', { d: QUESTION_MARK, fill: 'none' }, svg);
  const guideLength = guide.getTotalLength();
  const questionMark = shape((p) => {
    const { x, y } = guide.getPointAtLength(p * guideLength);
    return { x, y };
  });
  guide.remove();
  const ring = scoreRing(CENTRE, 170, 118);

  let wing;
  let jobPage;
  let resumePage;
  let line;
  let fact;

  /** Fit the scene to the room beside its box, in the scene's own units. */
  function spread(side) {
    wing = Math.max(0, side);
    const apart = clamp(wing - 10, 0, 170);
    const level = apart / 170;
    jobPage = { x: 4 - apart, y: lerp(16, 70, level), rotate: -2.5 };
    resumePage = { x: 114 + apart, y: lerp(204, 150, level), rotate: 2 };
    line = underline(24, 24 + job.keyWidth, LINE_Y + 8).map((p) => onPage(jobPage, p.x, p.y));
    fact = circled(24 + resume.keyWidth / 2, LINE_Y - 5, resume.keyWidth / 2 + 15, 20).map((p) => onPage(resumePage, p.x, p.y));
    trace.setAttribute('d', toPath(line));
  }

  function ribbonAt(t) {
    const speech = () => voice(t, -wing - 20, VIEW.width + wing + 20, 236);
    if (t < 4.5) return pull(line, fact, seg(t, 2.7, 3.8, ease.linear));
    if (t < 6.8) return pull(fact, questionMark, seg(t, 4.5, 5.7, ease.linear));
    if (t < 12.9) return pull(questionMark, speech(), seg(t, 6.8, 7.7, ease.linear));
    return pull(speech(), ring, seg(t, 12.9, 14.1, ease.linear));
  }

  function render(t) {
    const leave = seg(t, 4.5, 5.2, ease.move);
    const away = wing + 460;
    place(job.g, { ...jobPage, x: lerp(-away, jobPage.x, seg(t, 0, 0.8, ease.enter)) - leave * away, opacity: leave < 1 ? 1 : 0 });
    const resumeIn = seg(t, 2.0, 2.8, ease.enter);
    place(resume.g, { ...resumePage, x: lerp(VIEW.width + away, resumePage.x, resumeIn) + leave * away, opacity: resumeIn > 0 && leave < 1 ? 1 : 0 });

    // The two sources stay above the question they led to.
    const dock = seg(t, 4.5, 5.4);
    const tagsOut = seg(t, 12.9, 13.2);
    const jobSide = onPage(jobPage, PAGE.width - 30, 30);
    const factSide = onPage(resumePage, PAGE.width - 30, 30);
    place(jobTag, { x: lerp(jobSide.x, 191, dock), y: lerp(jobSide.y, 22, dock), scale: seg(t, 1.5, 1.8, ease.enter), opacity: seg(t, 1.5, 1.7) - tagsOut });
    place(factTag, { x: lerp(factSide.x, 249, dock), y: lerp(factSide.y, 22, dock), scale: seg(t, 3.7, 4.0, ease.enter), opacity: seg(t, 3.7, 3.9) - tagsOut });
    trace.style.opacity = String(seg(t, 3.0, 3.5) - seg(t, 4.4, 4.5));

    // The question is read under its mark, then moves up to make room for the answer.
    const up = seg(t, 6.8, 7.6);
    const asked = seg(t, 5.5, 6.0) * (1 - 0.85 * bump(t, 6.8, 7.6));
    place(question, { y: lerp(326, 84, up) + (1 - seg(t, 5.5, 6.1, ease.enter)) * 24, opacity: asked - seg(t, 9.8, 10.1) });
    place(followUp, { y: 84 + (1 - seg(t, 10.0, 10.6, ease.enter)) * 24, opacity: seg(t, 10.0, 10.4) - seg(t, 12.8, 13.1) });

    const missing = t >= 9.5 && t < 11.5;
    parts.forEach(({ g, at, x }, i) => {
      const state = t >= at ? 'heard' : i === 2 && missing ? 'missing' : 'waiting';
      if (g.dataset.state !== state) {
        g.dataset.state = state;
        g.setAttribute('class', `rs-part ${state}`);
      }
      const shown = seg(t, 7.2 + i * 0.07, 7.6 + i * 0.07, ease.enter);
      place(g, { x, y: 370 + (1 - shown) * 24, scale: 1 + 0.06 * bump(t, at, at + 0.35), opacity: shown - seg(t, 12.8, 13.1) });
    });

    // The point of the question mark becomes the recording light.
    const dotIn = seg(t, 5.5, 5.8, ease.enter);
    const beat = loudness(t) > 0.4 ? 0.2 * Math.sin(t * 8) : 0;
    place(dot, { x: CENTRE, y: lerp(274, 152, up), scale: dotIn * (1 + beat), opacity: dotIn - seg(t, 12.7, 12.9) });

    const scoreIn = seg(t, 13.7, 14.2, ease.enter);
    track.style.opacity = String(seg(t, 13.3, 13.9));
    place(score, { x: CENTRE, y: 170, scale: lerp(0.8, 1, scoreIn), opacity: scoreIn });
    place(tip, { y: 346 + (1 - seg(t, 14.1, 14.7, ease.enter)) * 20, opacity: seg(t, 14.1, 14.5) });

    const points = ribbonAt(t);
    const d = toPath(points.slice(0, Math.round(points.length * seg(t, 0.9, 1.5))));
    ribbon.forEach((path) => path.setAttribute('d', d));
  }

  spread(0);
  return { render, spread };
}
