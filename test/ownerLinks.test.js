// The owner's LinkedIn link: optional, and only a real https linkedin.com address is accepted.
import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedinUrl } from '../server/ownerLinks.js';

test('no LinkedIn link unless one is set', () => {
  assert.equal(linkedinUrl(undefined), '');
  assert.equal(linkedinUrl('   '), '');
});

test('a LinkedIn profile link is kept', () => {
  assert.equal(linkedinUrl(' https://www.linkedin.com/in/anish3d '), 'https://www.linkedin.com/in/anish3d');
  assert.equal(linkedinUrl('https://linkedin.com/in/someone/'), 'https://linkedin.com/in/someone/');
});

test('anything else stops the server with a clear message', () => {
  assert.throws(() => linkedinUrl('linkedin.com/in/anish3d'), /not a valid URL/);
  assert.throws(() => linkedinUrl('http://www.linkedin.com/in/anish3d'), /https/);
  assert.throws(() => linkedinUrl('https://linkedin.com.evil.example/in/x'), /linkedin\.com/);
  assert.throws(() => linkedinUrl('javascript:alert(1)'), /https/);
});
