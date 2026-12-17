// The owner's LinkedIn link: optional, and only a real https linkedin.com address is accepted.
import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedinUrl, safeLinkedinUrl } from '../server/ownerLinks.js';

test('no LinkedIn link unless one is set', () => {
  assert.equal(linkedinUrl(undefined), '');
  assert.equal(linkedinUrl('   '), '');
});

test('a LinkedIn profile link is kept', () => {
  assert.equal(linkedinUrl(' https://www.linkedin.com/in/anish3d '), 'https://www.linkedin.com/in/anish3d');
  assert.equal(linkedinUrl('https://linkedin.com/in/someone/'), 'https://linkedin.com/in/someone/');
});

test('anything else is refused with a clear message', () => {
  assert.throws(() => linkedinUrl('linkedin.com/in/anish3d'), /not a valid URL/);
  assert.throws(() => linkedinUrl('http://www.linkedin.com/in/anish3d'), /https/);
  assert.throws(() => linkedinUrl('https://linkedin.com.evil.example/in/x'), /linkedin\.com/);
  assert.throws(() => linkedinUrl('javascript:alert(1)'), /https/);
});

test('a wrong link never stops the server: it is logged and left out', () => {
  const logs = [];
  assert.equal(safeLinkedinUrl('http://www.linkedin.com/in/x', (m) => logs.push(m)), '');
  assert.match(logs[0], /OWNER_LINKEDIN.*left out/);
  assert.equal(safeLinkedinUrl('https://www.linkedin.com/in/anish3d', (m) => logs.push(m)), 'https://www.linkedin.com/in/anish3d');
  assert.equal(logs.length, 1, 'a good link logs nothing');
});
