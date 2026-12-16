import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Minimal browser stand-ins for the pieces persist.js uses.
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
});
const pushed = [];
const win = {
  location: { pathname: '/' },
  history: {
    pushState: (_s, _t, p) => {
      pushed.push(['push', p]);
      win.location.pathname = p;
    },
    replaceState: (_s, _t, p) => {
      pushed.push(['replace', p]);
      win.location.pathname = p;
    },
  },
};
globalThis.window = /** @type {any} */ (win);
const { load, save, clear, goTo } = await import('../src/lib/persist.js');
const KEY = 'interview-room.v1';

beforeEach(() => {
  store.clear();
  pushed.length = 0;
  win.location.pathname = '/';
});

test('save merges into what is already kept', () => {
  save({ landing: { code: 'T5-ABC' } });
  save({ room: { id: 's1' } });
  assert.deepEqual(load(), { landing: { code: 'T5-ABC' }, room: { id: 's1' } });
});

test('progress older than 30 minutes is dropped', () => {
  save({ room: { id: 's1' } });
  const raw = JSON.parse(store.get(KEY));
  raw.savedAt = Date.now() - 31 * 60 * 1000;
  store.set(KEY, JSON.stringify(raw));
  assert.deepEqual(load(), {});
  assert.equal(store.has(KEY), false);
});

test('progress within 30 minutes is kept', () => {
  save({ room: { id: 's1' } });
  const raw = JSON.parse(store.get(KEY));
  raw.savedAt = Date.now() - 29 * 60 * 1000;
  store.set(KEY, JSON.stringify(raw));
  assert.deepEqual(load(), { room: { id: 's1' } });
});

test('broken saved data is ignored rather than crashing', () => {
  store.set(KEY, '{not json');
  assert.deepEqual(load(), {});
});

test('clear forgets everything', () => {
  save({ result: { score: 1 } });
  clear();
  assert.deepEqual(load(), {});
});

test('goTo adds a history entry, replaces when asked, and skips the current address', () => {
  goTo('/job');
  goTo('/ready', false);
  goTo('/ready');
  assert.deepEqual(pushed, [
    ['push', '/job'],
    ['replace', '/ready'],
  ]);
});
