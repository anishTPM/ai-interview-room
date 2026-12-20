// Anam avatar lookups: the visitor's key lists the avatars they can pick; errors come back in plain words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { getAvatar, listAvatars } from '../server/anamAvatars.js';

const KEY = 'test-anam-key-0123456789';

/** A fake Anam API that answers from a map of paths and records what was asked. */
function fakeAnam(routes) {
  const asked = [];
  const fetchImpl = /** @type {any} */ (
    async (url, init) => {
      const path = url.replace('https://api.anam.ai/v1', '');
      asked.push({ path, auth: init.headers.Authorization });
      const r = routes[path];
      if (!r) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: r.status ? r.status < 400 : true, status: r.status || 200, json: async () => r.body };
    }
  );
  return { fetchImpl, asked };
}

test('every page of avatars is read, with names and pictures, and no avatar twice', async () => {
  const { fetchImpl, asked } = fakeAnam({
    '/avatars?page=1': { body: { data: [{ id: 'av-1111-aaaa', displayName: 'Cara', variantName: 'Office', imageUrl: 'https://cdn.anam.ai/cara.png' }], meta: { lastPage: 2 } } },
    '/avatars?page=2': {
      body: {
        data: [
          { id: 'av-2222-bbbb', displayName: 'Leo', imageUrl: 'http://insecure.example/leo.png' },
          { id: 'av-1111-aaaa', displayName: 'Cara' },
        ],
        meta: { lastPage: 2 },
      },
    },
  });
  const avatars = await listAvatars(KEY, { fetchImpl });
  assert.deepEqual(avatars, [
    { id: 'av-1111-aaaa', name: 'Cara', variant: 'Office', imageUrl: 'https://cdn.anam.ai/cara.png' },
    { id: 'av-2222-bbbb', name: 'Leo', variant: '', imageUrl: '' },
  ]);
  assert.deepEqual(asked.map((a) => a.path), ['/avatars?page=1', '/avatars?page=2']);
  assert.equal(asked[0].auth, `Bearer ${KEY}`);
});

test('a wrong key, a short key and an unreachable Anam get clear messages', async () => {
  const rejected = fakeAnam({ '/avatars?page=1': { status: 401, body: {} } });
  await assert.rejects(listAvatars(KEY, rejected), (/** @type {any} */ e) => e.status === 400 && /did not accept that key/.test(e.message));

  const never = fakeAnam({});
  await assert.rejects(listAvatars('short', never), (/** @type {any} */ e) => e.status === 400 && /full Anam API key/.test(e.message));
  assert.equal(never.asked.length, 0, 'a key that is clearly incomplete is never sent');

  const down = /** @type {any} */ (async () => { throw new Error('ECONNRESET'); });
  await assert.rejects(listAvatars(KEY, { fetchImpl: down }), (/** @type {any} */ e) => e.status === 502 && /did not answer/.test(e.message));
});

test('one avatar is looked up by ID; an unknown or malformed ID is refused', async () => {
  const { fetchImpl } = fakeAnam({ '/avatars/av-1111-aaaa': { body: { id: 'av-1111-aaaa', displayName: 'Cara', imageUrl: 'https://cdn.anam.ai/cara.png' } } });
  assert.equal((await getAvatar(KEY, 'av-1111-aaaa', { fetchImpl })).name, 'Cara');
  await assert.rejects(getAvatar(KEY, 'av-9999-zzzz', { fetchImpl }), (/** @type {any} */ e) => e.status === 404);
  await assert.rejects(getAvatar(KEY, 'bad id!', { fetchImpl }), (/** @type {any} */ e) => e.status === 400);
});
