import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';

const dir = isolate();
// Two fake .env accounts; the second uses the first one's avatar ID.
process.env.ANAM_API_KEY = 'fake-env-key-AAAA-1111';
process.env.ANAM_AVATAR_ID = 'avatar-aaaa-1111';
process.env.ANAM_API_KEY_2 = 'fake-env-key-BBBB-2222';
process.env.ANAM_MINUTES_PER_KEY = '30';
const anam = await import('../server/anamKeys.js');
const label = (k) => k?.label ?? 'voice-only';

test('reads .env keys in order, with the shared avatar ID as fallback', () => {
  const report = anam.keyReport();
  assert.equal(report.length, 2);
  assert.deepEqual(report.map((k) => k.source), ['env', 'env']);
  assert.equal(anam.pickKey(10).avatarId, 'avatar-aaaa-1111');
  assert.equal(anam.videoMinutesLeft(), 60);
});

test('the report never contains the keys themselves', () => {
  const text = JSON.stringify(anam.keyReport());
  assert.ok(!text.includes('fake-env-key'));
  assert.match(text, /…1111/);
});

test('a key is used only if it has minutes for the whole interview', () => {
  const [first, second] = anam.keyReport();
  anam.recordUse(first.id, 21 * 60); // 9 minutes left
  assert.equal(label(anam.pickKey(10)), label(second)); // 10 min needs 10.5
  assert.equal(label(anam.pickKey(5)), label(first)); // 5 min still fits
});

test('two avatar failures in a row skip a key for the month; a success resets the count', () => {
  const second = anam.keyReport()[1];
  anam.reportAvatar(second.id, false);
  anam.reportAvatar(second.id, true);
  anam.reportAvatar(second.id, false);
  assert.equal(anam.keyReport()[1].exhausted, false);
  anam.reportAvatar(second.id, false);
  assert.equal(anam.keyReport()[1].exhausted, true);
  assert.equal(anam.pickKey(10), null); // nothing has 10.5 minutes: voice-only
});

test('reset gives a key its minutes back', () => {
  const second = anam.keyReport()[1];
  assert.equal(anam.resetKey(second.id), true);
  assert.equal(label(anam.pickKey(10)), label(second));
  assert.equal(anam.resetKey('no-such-id'), false);
});

test('keys added on the admin page are validated, saved privately and removable', () => {
  assert.throws(() => anam.addKey({ apiKey: 'short', avatarId: 'avatar-1234' }), { status: 400 });
  assert.throws(() => anam.addKey({ apiKey: 'fake-admin-key-CCCC-3333', avatarId: 'x' }), { status: 400 });
  assert.throws(() => anam.addKey({ apiKey: 'fake-admin-key-CCCC-3333', avatarId: 'avatar-3333', minutes: -5 }), { status: 400 });
  anam.addKey({ label: 'Third', apiKey: 'fake-admin-key-CCCC-3333', avatarId: 'avatar-3333', minutes: 30 });
  assert.throws(() => anam.addKey({ apiKey: 'fake-admin-key-CCCC-3333', avatarId: 'avatar-3333' }), { status: 409 });

  const added = anam.keyReport().find((k) => k.source === 'admin');
  assert.equal(added.label, 'Third (…3333)');
  assert.ok(fs.existsSync(path.join(dir, 'anam-keys.json')));

  const envKey = anam.keyReport()[0];
  assert.equal(anam.removeKey(envKey.id), false, '.env keys can only be removed from .env');
  assert.equal(anam.removeKey(added.id), true);
  assert.equal(anam.keyReport().length, 2);
});
