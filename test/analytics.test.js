// Umami analytics: off by default, a correct tag when configured, and loud errors for bad settings.
import assert from 'node:assert/strict';
import test from 'node:test';
import { umamiTag, withAnalytics } from '../server/analytics.js';

const ID = 'd9ce4436-f3f9-4637-a579-6d60973221ea';
const PAGE = '<html>\n  <head>\n    <title>x</title>\n  </head>\n  <body></body>\n</html>';

test('analytics is off unless a website ID is set', () => {
  assert.equal(umamiTag({}), '');
  assert.equal(umamiTag({ UMAMI_WEBSITE_ID: '  ' }), '');
  assert.equal(withAnalytics(PAGE, ''), PAGE, 'the page is unchanged');
});

test('a website ID gives the Umami cloud tag', () => {
  assert.equal(umamiTag({ UMAMI_WEBSITE_ID: ID }), `<script defer src="https://cloud.umami.is/script.js" data-website-id="${ID}"></script>`);
});

test('domains limit tracking to the public host, and a self-hosted script URL is allowed', () => {
  const tag = umamiTag({ UMAMI_WEBSITE_ID: ID, UMAMI_DOMAINS: ' AI-Interview.apps.anish3d.com , example.org', UMAMI_SCRIPT_URL: 'https://stats.example.org/script.js' });
  assert.match(tag, /src="https:\/\/stats\.example\.org\/script\.js"/);
  assert.match(tag, /data-domains="ai-interview\.apps\.anish3d\.com,example\.org"/);
});

test('wrong settings fail at startup with a clear message', () => {
  assert.throws(() => umamiTag({ UMAMI_WEBSITE_ID: 'not-a-uuid' }), /UMAMI_WEBSITE_ID/);
  assert.throws(() => umamiTag({ UMAMI_WEBSITE_ID: ID, UMAMI_SCRIPT_URL: 'http://cloud.umami.is/script.js' }), /https/);
  assert.throws(() => umamiTag({ UMAMI_WEBSITE_ID: ID, UMAMI_SCRIPT_URL: 'nope' }), /valid URL/);
  assert.throws(() => umamiTag({ UMAMI_WEBSITE_ID: ID, UMAMI_DOMAINS: 'bad host"><script>' }), /UMAMI_DOMAINS/);
});

test('the tag goes into the head, once', () => {
  const html = withAnalytics(PAGE, umamiTag({ UMAMI_WEBSITE_ID: ID }));
  assert.equal(html.split('data-website-id').length, 2);
  assert.ok(html.indexOf('umami') < html.indexOf('</head>'));
  assert.throws(() => withAnalytics('<body></body>', '<script></script>'), /<\/head>/);
});
