// Reading JSON from the model: a reply cut off by the length limit is retried with more room.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isolate } from './helpers.js';

isolate(); // a temporary data folder and no real keys: tests never reach a real model
const { chatJson } = await import('../server/llm.js');

/** Replace fetch with a fake model that answers from a list and records the limits it was given. */
function fakeModel(replies) {
  const limits = [];
  globalThis.fetch = /** @type {any} */ (
    async (_url, init) => {
      limits.push(JSON.parse(init.body).max_tokens);
      const [content, finish_reason] = replies.shift();
      return { ok: true, json: async () => ({ choices: [{ message: { content }, finish_reason }] }) };
    }
  );
  return limits;
}

test('a reply cut off by the length limit is retried with twice the room', async () => {
  const limits = fakeModel([
    ['', 'length'],
    ['{"points": [{"id": "JD1"', 'length'],
    ['{"points": [{"id": "JD1"}]}', 'stop'],
  ]);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await chatJson([{ role: 'user', content: 'x' }], { maxTokens: 1000 }), { points: [{ id: 'JD1' }] });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(limits, [1000, 2000, 4000]);
});

test('the room never grows past the cap, and the final error says the reply was cut off', async () => {
  const limits = fakeModel([
    ['', 'length'],
    ['', 'length'],
    ['', 'length'],
  ]);
  const warn = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(chatJson([{ role: 'user', content: 'x' }], { maxTokens: 9000 }), /cut off at 16000 tokens/);
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(limits, [9000, 16000, 16000]);
});

test('a broken reply that was not cut off is retried with the same room', async () => {
  const limits = fakeModel([
    ['{"a": [1 2]}', 'stop'],
    ['```json\n{"a": [1, 2]}\n```', 'stop'],
  ]);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await chatJson([{ role: 'user', content: 'x' }], { maxTokens: 500 }), { a: [1, 2] });
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(limits, [500, 500]);
});
