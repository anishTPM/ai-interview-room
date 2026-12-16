// Optional Umami analytics. The tag is added to the page only when UMAMI_WEBSITE_ID is set, so the
// public repo carries no one's website ID and local development sends no visits anywhere.

const DEFAULT_SCRIPT = 'https://cloud.umami.is/script.js';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/**
 * Build the Umami script tag from settings, or '' when analytics is off.
 * Throws on a setting that is present but wrong, so a typo is caught at startup instead of silently tracking nothing.
 * @param {{ UMAMI_WEBSITE_ID?: string, UMAMI_SCRIPT_URL?: string, UMAMI_DOMAINS?: string }} env
 * @returns {string}
 */
export function umamiTag(env) {
  const id = (env.UMAMI_WEBSITE_ID || '').trim();
  if (!id) return '';
  if (!UUID.test(id)) throw new Error('UMAMI_WEBSITE_ID must be the website ID from Umami (a UUID like d9ce4436-...).');

  const src = (env.UMAMI_SCRIPT_URL || '').trim() || DEFAULT_SCRIPT;
  let url;
  try {
    url = new URL(src);
  } catch {
    throw new Error('UMAMI_SCRIPT_URL is not a valid URL.');
  }
  if (url.protocol !== 'https:') throw new Error('UMAMI_SCRIPT_URL must start with https://');

  const domains = (env.UMAMI_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const bad = domains.find((d) => !HOST.test(d));
  if (bad) throw new Error(`UMAMI_DOMAINS has an invalid host name: ${bad}`);

  const attrs = [`defer`, `src="${escapeAttr(url.href)}"`, `data-website-id="${id.toLowerCase()}"`];
  if (domains.length) attrs.push(`data-domains="${domains.join(',')}"`);
  return `<script ${attrs.join(' ')}></script>`;
}

/**
 * Put the tag just before </head>. With no tag the page is returned unchanged.
 * @param {string} html
 * @param {string} tag
 */
export function withAnalytics(html, tag) {
  if (!tag) return html;
  if (!html.includes('</head>')) throw new Error('index.html has no </head> to add the analytics script to.');
  return html.replace('</head>', `    ${tag}\n  </head>`);
}

/** @param {string} value */
function escapeAttr(value) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
