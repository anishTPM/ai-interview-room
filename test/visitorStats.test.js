// PostHog: settings, the visitor query, caching, and what happens when PostHog fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createVisitorCounter, posthogSettings, safePosthogSettings, visitorQuery } from '../server/visitorStats.js';

const KEY = 'phc_' + 'a1'.repeat(16);
const PERSONAL = 'phx_' + 'b2'.repeat(16);
const QUERY = { appHost: 'https://us.posthog.com', projectId: '12345', personalKey: PERSONAL, since: Date.UTC(2026, 11, 1) };

/** A fake PostHog query API that records the calls it gets. */
function fakePostHog(answer) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const a = typeof answer === 'function' ? answer() : answer;
    if (a instanceof Error) throw a;
    if (typeof a === 'number') return { ok: false, status: a, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => a };
  };
  return { calls, fetchImpl };
}

test('PostHog is off without a project key', () => {
  assert.deepEqual(posthogSettings({}), { client: null, query: null });
});

test('a project key turns on page analytics only, with the US host by default', () => {
  assert.deepEqual(posthogSettings({ POSTHOG_KEY: ` ${KEY} ` }), { client: { key: KEY, host: 'https://us.i.posthog.com' }, query: null });
});

test('visitor counts need the personal key and project, and find the app host', () => {
  const eu = posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_HOST: 'https://eu.i.posthog.com', POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: '987', POSTHOG_SINCE: '2026-12-17' });
  assert.deepEqual(eu.query, { appHost: 'https://eu.posthog.com', projectId: '987', personalKey: PERSONAL, since: Date.parse('2026-12-17') });
  assert.equal(posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: '1' }).query?.appHost, 'https://us.posthog.com');
});

test('wrong settings fail at startup with a clear message', () => {
  assert.throws(() => posthogSettings({ POSTHOG_KEY: 'phx_wrongkindofkey12345678901' }), /phc_/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_HOST: 'http://us.i.posthog.com' }), /https/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: KEY, POSTHOG_PROJECT_ID: '1' }), /phx_/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: 'my-project' }), /PROJECT_ID/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: PERSONAL }), /PROJECT_ID/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_HOST: 'https://ph.example.org', POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: '1' }), /POSTHOG_APP_HOST/);
  assert.throws(() => posthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: '1', POSTHOG_SINCE: 'last week' }), /POSTHOG_SINCE/);
});

test('the query counts recent visitors, and page views since the start date', () => {
  const q = visitorQuery(Date.UTC(2026, 11, 17, 9, 30));
  assert.match(q, /INTERVAL 5 MINUTE/);
  assert.match(q, /sum\(if\(event = '\$pageview', 1, 0\)\) AS page_views/, 'every page view counts, not just distinct visitors');
  assert.match(q, /toDateTime\('2026-12-17 09:30:00'\)/);
  assert.match(q, /event IN \('\$pageview', 'still_here'\)/);
});

test('reads both numbers in one query, with the key only in the header', async () => {
  const ph = fakePostHog({ results: [[3, 41]] });
  assert.deepEqual(await createVisitorCounter(QUERY, { fetchImpl: ph.fetchImpl })(), { live: 3, pageViews: 41 });
  assert.equal(ph.calls.length, 1);
  const [call] = ph.calls;
  assert.equal(call.url, 'https://us.posthog.com/api/projects/12345/query/');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.headers.Authorization, `Bearer ${PERSONAL}`);
  assert.equal(call.body.query.kind, 'HogQLQuery');
  assert.ok(!call.url.includes(PERSONAL) && !call.init.body.includes(PERSONAL), 'the key is never in the URL or body');
});

test('answers are cached, and many pages at once share one query', async () => {
  let t = 0;
  const ph = fakePostHog({ results: [[1, 7]] });
  const read = createVisitorCounter(QUERY, { fetchImpl: ph.fetchImpl, now: () => t, ttlMs: 60000 });
  await Promise.all([read(), read(), read()]);
  assert.equal(ph.calls.length, 1, 'three pages, one query');
  t = 30000;
  await read();
  assert.equal(ph.calls.length, 1, 'still cached');
  t = 61000;
  await read();
  assert.equal(ph.calls.length, 2, 'refreshed after the cache period');
});

test('numbers sent as strings are accepted; anything else is not', async () => {
  assert.deepEqual(await createVisitorCounter(QUERY, { fetchImpl: fakePostHog({ results: [['2', '12']] }).fetchImpl })(), { live: 2, pageViews: 12 });
  for (const bad of [{ results: [] }, { results: [[-1, 4]] }, { results: [['', 4]] }, { results: [[true, 4]] }, {}]) {
    assert.equal(await createVisitorCounter(QUERY, { fetchImpl: fakePostHog(bad).fetchImpl, log: () => {} })(), null, JSON.stringify(bad));
  }
});

test('when PostHog fails, the last good numbers stay and the problem is logged once', async () => {
  let t = 0;
  let answer = /** @type {any} */ ({ results: [[2, 9]] });
  const logs = [];
  const read = createVisitorCounter(QUERY, { fetchImpl: fakePostHog(() => answer).fetchImpl, now: () => t, ttlMs: 1000, log: (m) => logs.push(m) });
  assert.deepEqual(await read(), { live: 2, pageViews: 9 });
  answer = 429;
  t = 2000;
  assert.deepEqual(await read(), { live: 2, pageViews: 9 }, 'last good numbers kept');
  t = 4000;
  await read();
  assert.equal(logs.length, 1, 'one warning, not one per poll');
  assert.match(logs[0], /429/);
  assert.ok(!logs[0].includes(PERSONAL), 'the key never reaches the log');
  answer = { results: [[4, 10]] };
  t = 6000;
  assert.deepEqual(await read(), { live: 4, pageViews: 10 });
  assert.match(logs[1], /answering again/);
});

test('with no good answer yet, there is nothing to show', async () => {
  assert.equal(await createVisitorCounter(QUERY, { fetchImpl: fakePostHog(new Error('network down')).fetchImpl, log: () => {} })(), null);
});

test('a secret phs_ key is refused by name, so it can never be sent to the page', () => {
  assert.throws(() => posthogSettings({ POSTHOG_KEY: 'phs_' + 'c3'.repeat(24) }), /secret project key \(phs_\).*phc_/);
});

test('wrong PostHog settings never stop the site: analytics goes off and the problem is logged', () => {
  const logs = [];
  const log = (m) => logs.push(m);
  assert.deepEqual(safePosthogSettings({ POSTHOG_KEY: 'phs_' + 'c3'.repeat(24) }, log), { client: null, query: null });
  assert.match(logs.join('\n'), /phs_/);
  assert.ok(!logs.join('\n').includes('c3c3'), 'the key itself is never logged');

  logs.length = 0;
  const partial = safePosthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: 'wrong', POSTHOG_PROJECT_ID: '1' }, log);
  assert.deepEqual(partial, { client: { key: KEY, host: 'https://us.i.posthog.com' }, query: null }, 'page analytics stays on');
  assert.match(logs.join('\n'), /visitor counts are off/);

  logs.length = 0;
  const ok = safePosthogSettings({ POSTHOG_KEY: KEY, POSTHOG_PERSONAL_API_KEY: PERSONAL, POSTHOG_PROJECT_ID: '1' }, log);
  assert.ok(ok.client && ok.query);
  assert.equal(logs.length, 0, 'good settings log nothing');
});
