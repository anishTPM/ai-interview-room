// The "Request code" button: a LinkedIn message to the site owner.
import assert from 'node:assert/strict';
import test from 'node:test';
import { messageUrl, requestMessage } from '../src/lib/codeRequest.js';

test('a profile link opens a message to that person', () => {
  const expected = 'https://www.linkedin.com/messaging/compose/?recipient=anish3d';
  assert.equal(messageUrl('https://www.linkedin.com/in/anish3d'), expected);
  assert.equal(messageUrl('https://linkedin.com/in/anish3d/?trk=x'), expected);
});

test('a LinkedIn link that is not a personal profile is opened as it is', () => {
  assert.equal(messageUrl('https://www.linkedin.com/company/acme'), 'https://www.linkedin.com/company/acme');
});

test('the message greets the owner by name when there is one, and fits a connection note', () => {
  assert.match(requestMessage('Anish'), /^Hi Anish, .*access code for Interview Room/);
  assert.match(requestMessage(undefined), /^Hi, could I/);
  assert.ok(requestMessage('A rather long owner name here').length <= 200);
});
