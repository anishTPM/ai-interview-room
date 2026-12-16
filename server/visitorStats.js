// PostHog settings, and site visitor counts for the home page: people here now, and unique visitors in total.
// The page tracking uses the public project key. The counts use a personal API key with Query Read access,
// which stays on the server: the page only ever sees two numbers.
// Answers are cached, so a busy page makes at most one PostHog query a minute.

const LIVE_MINUTES = 5; // the page sends a "still here" event every 2 minutes, so 5 covers a missed beat
const PROJECT_KEY = /^phc_[A-Za-z0-9]{20,}$/;
const PERSONAL_KEY = /^phx_[A-Za-z0-9]{20,}$/;

/** @typedef {{ live: number, total: number }} Visitors */
/** @typedef {{ key: string, host: string }} ClientSettings */
/** @typedef {{ appHost: string, projectId: string, personalKey: string, since: number }} QuerySettings */
/**
 * The part of fetch this module uses, so tests can pass a small fake.
 * @typedef {(url: string, init: { method: string, headers: Record<string, string>, body: string, signal?: AbortSignal }) => Promise<{ ok: boolean, status: number, json: () => Promise<any> }>} FetchLike
 */

/** @param {string} name @param {string} value */
function httpsUrl(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL.`);
  }
  if (url.protocol !== 'https:') throw new Error(`${name} must start with https://`);
  return url.origin;
}

/** PostHog Cloud's query API is on the app host: us.i.posthog.com -> us.posthog.com. */
const CLOUD_APP_HOSTS = { 'https://us.i.posthog.com': 'https://us.posthog.com', 'https://eu.i.posthog.com': 'https://eu.posthog.com' };

/**
 * Read and check the PostHog settings. Each half is null when it is not set up.
 * Throws on a setting that is present but wrong, so a typo is caught at startup.
 * @param {Record<string, string | undefined>} env
 * @returns {{ client: ClientSettings | null, query: QuerySettings | null }}
 */
export function posthogSettings(env) {
  const key = (env.POSTHOG_KEY || '').trim();
  if (!key) return { client: null, query: null };
  // phs_ is PostHog's secret project key. It must never reach the page, so it is refused by name.
  if (key.startsWith('phs_')) throw new Error('POSTHOG_KEY is a secret project key (phs_). Use the public Project API key, which starts with phc_.');
  if (!PROJECT_KEY.test(key)) throw new Error('POSTHOG_KEY must be the project API key from PostHog (it starts with phc_).');
  const host = httpsUrl('POSTHOG_HOST', (env.POSTHOG_HOST || '').trim() || 'https://us.i.posthog.com');
  const client = { key, host };

  const personalKey = (env.POSTHOG_PERSONAL_API_KEY || '').trim();
  const projectId = (env.POSTHOG_PROJECT_ID || '').trim();
  if (!personalKey && !projectId) return { client, query: null };
  if (!PERSONAL_KEY.test(personalKey)) throw new Error('POSTHOG_PERSONAL_API_KEY must be a personal API key from PostHog (it starts with phx_).');
  if (!/^\d+$/.test(projectId)) throw new Error('POSTHOG_PROJECT_ID must be the number in your PostHog project URL.');

  const rawApp = (env.POSTHOG_APP_HOST || '').trim() || CLOUD_APP_HOSTS[host];
  if (!rawApp) throw new Error('Set POSTHOG_APP_HOST to your PostHog app address (for example https://us.posthog.com).');
  const appHost = httpsUrl('POSTHOG_APP_HOST', rawApp);

  const rawSince = (env.POSTHOG_SINCE || '').trim();
  const since = rawSince ? Date.parse(rawSince) : Date.UTC(2026, 0, 1);
  if (Number.isNaN(since)) throw new Error('POSTHOG_SINCE must be a date such as 2026-12-01.');

  return { client, query: { appHost, projectId, personalKey, since } };
}

/**
 * Like posthogSettings, but a wrong setting never stops the server: analytics is optional, the interviews are not.
 * If only the visitor-count settings are wrong, page analytics stays on. Every problem is logged.
 * @param {Record<string, string | undefined>} env
 * @param {(msg: string) => void} [log]
 * @returns {{ client: ClientSettings | null, query: QuerySettings | null }}
 */
export function safePosthogSettings(env, log = console.error) {
  try {
    return posthogSettings(env);
  } catch (e) {
    log(`[analytics] ${e.message}`);
  }
  try {
    const client = posthogSettings({ POSTHOG_KEY: env.POSTHOG_KEY, POSTHOG_HOST: env.POSTHOG_HOST }).client;
    log(client ? '[analytics] Page analytics stays on; visitor counts are off until the setting is fixed.' : '[analytics] PostHog is off until the setting is fixed.');
    return { client, query: null };
  } catch {
    log('[analytics] PostHog is off until the setting is fixed.');
    return { client: null, query: null };
  }
}

/**
 * The one query behind both numbers: distinct visitors seen in the last few minutes, and since the start date.
 * @param {number} since ms
 */
export function visitorQuery(since) {
  const start = new Date(since).toISOString().slice(0, 19).replace('T', ' ');
  return [
    'SELECT',
    `  count(DISTINCT if(timestamp > now() - INTERVAL ${LIVE_MINUTES} MINUTE, distinct_id, NULL)) AS live,`,
    `  count(DISTINCT if(event = '$pageview', distinct_id, NULL)) AS total`,
    'FROM events',
    `WHERE timestamp >= toDateTime('${start}') AND event IN ('$pageview', 'still_here')`,
  ].join('\n');
}

/** A count must be a whole, non-negative number. */
function count(value) {
  const n = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '') ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * @param {QuerySettings} settings
 * @param {{ fetchImpl?: FetchLike, ttlMs?: number, now?: () => number, log?: (msg: string) => void }} [options]
 * @returns {() => Promise<Visitors | null>} the latest counts, or null when PostHog has never answered
 */
export function createVisitorCounter(settings, { fetchImpl = fetch, ttlMs = 60000, now = Date.now, log = console.warn } = {}) {
  /** @type {Visitors | null} */
  let last = null;
  /** @type {number | null} when PostHog was last asked; null until the first call */
  let fetchedAt = null;
  /** @type {Promise<Visitors | null> | null} */
  let pending = null;
  let failing = false;

  const refresh = async () => {
    try {
      const res = await fetchImpl(`${settings.appHost}/api/projects/${settings.projectId}/query/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.personalKey}` },
        body: JSON.stringify({ query: { kind: 'HogQLQuery', query: visitorQuery(settings.since) }, name: 'interview room visitor counts' }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`PostHog answered ${res.status}`);
      const row = (await res.json())?.results?.[0];
      const live = count(row?.[0]);
      const total = count(row?.[1]);
      if (live == null || total == null) throw new Error('PostHog sent visitor counts in an unexpected shape');
      last = { live, total };
      if (failing) log('[visitors] PostHog is answering again');
      failing = false;
    } catch (e) {
      // Keep showing the last good numbers; say so once in the log, not on every poll.
      if (!failing) log(`[visitors] could not read PostHog: ${e.message}`);
      failing = true;
    } finally {
      fetchedAt = now();
      pending = null;
    }
    return last;
  };

  return async () => {
    if (fetchedAt !== null && now() - fetchedAt < ttlMs) return last;
    pending ??= refresh();
    return pending;
  };
}
