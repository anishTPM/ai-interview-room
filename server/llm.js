// Minimal OpenAI-compatible chat client (works with OpenAI, Gemini's OpenAI endpoint, Groq, OpenRouter, etc.).
import { config } from './config.js';

const post = (body) =>
  fetch(config.llm.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.llm.apiKey}` },
    body: JSON.stringify(body),
  });

/**
 * Reasoning ("thinking") models stream their private reasoning next to the answer. Agora's voice pipeline
 * can speak that reasoning aloud, so the interviewer would narrate her own rules. Providers switch it off
 * with different parameters, so we probe once and remember the first one that works.
 * LLM_EXTRA_PARAMS_JSON in .env overrides the probe.
 */
const CANDIDATES = [
  { reasoning_effort: 'none' },
  { thinking: { type: 'disabled' } },
  { reasoning: { enabled: false } },
  { chat_template_kwargs: { enable_thinking: false, thinking: false } },
];
export let noReasoningParams = {};

async function reasoningLength(extra) {
  const res = await post({
    model: config.llm.model,
    messages: [{ role: 'user', content: 'Say hello in five words.' }],
    max_tokens: 120,
    stream: true,
    ...extra,
  });
  if (!res.ok) return -1; // provider rejected the parameter
  const text = await res.text();
  let reasoning = 0;
  let content = '';
  for (const line of text.split('\n')) {
    if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
    try {
      const d = JSON.parse(line.slice(5)).choices?.[0]?.delta || {};
      reasoning += (d.reasoning_content || d.reasoning || '').length;
      content += d.content || '';
    } catch {}
  }
  return /<think>/i.test(content) ? 999 : reasoning;
}

export async function detectReasoningControl() {
  if (config.llm.extraParams) {
    noReasoningParams = config.llm.extraParams;
    console.log(`[llm] using LLM_EXTRA_PARAMS_JSON ${JSON.stringify(noReasoningParams)}`);
    return;
  }
  if (!config.llm.apiKey) return;
  try {
    const base = await reasoningLength({});
    if (base === 0) return console.log('[llm] model does not stream reasoning, nothing to disable');
    for (const c of CANDIDATES) {
      if ((await reasoningLength(c)) === 0) {
        noReasoningParams = c;
        return console.log(`[llm] model streams reasoning; disabling it with ${JSON.stringify(c)}`);
      }
    }
    console.warn('[llm] WARNING: this model streams its reasoning and none of the known switches turn it off. The interviewer may speak her reasoning aloud. Use a non-reasoning model or set LLM_EXTRA_PARAMS_JSON.');
  } catch (e) {
    console.warn('[llm] reasoning probe failed:', e.message);
  }
}

/** The most room a JSON reply may get after it was cut off and retried. */
const MAX_TOKENS_CAP = 16000;

/**
 * One call to the model.
 * @returns {Promise<{ content: string, finishReason: string | undefined }>}
 */
async function complete(messages, { json = false, model = config.llm.model, temperature = 0.4, maxTokens = 1500 } = {}) {
  const res = await post({
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    ...noReasoningParams,
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  });
  if (!res.ok) throw new Error(`LLM call failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const choice = data.choices?.[0];
  const content = (choice?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (!content.trim()) console.warn(`[llm] empty reply (finish_reason=${choice?.finish_reason ?? 'n/a'})`);
  return { content, finishReason: choice?.finish_reason };
}

/** @param {any[]} messages @param {{ json?: boolean, model?: string, temperature?: number, maxTokens?: number }} [opts] */
export async function chat(messages, opts = {}) {
  return (await complete(messages, opts)).content;
}

/** Pull the first JSON object out of a reply, tolerating code fences or chatter around it. */
function extractJson(text) {
  const t = text.replace(/```(?:json)?/g, '').trim();
  try {
    return JSON.parse(t);
  } catch {}
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start !== -1 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('LLM did not return JSON');
}

/**
 * Ask for JSON and parse it, retrying when the reply is unusable.
 * A reply cut off by the length limit (finish_reason "length") is retried with twice the room:
 * models that think silently before answering spend part of the limit on that thinking.
 * @param {any[]} messages
 * @param {{ model?: string, temperature?: number, maxTokens?: number }} [opts]
 * @param {number} [attempts]
 */
export async function chatJson(messages, opts = {}, attempts = 3) {
  let lastErr;
  let maxTokens = opts.maxTokens ?? 1500;
  for (let i = 0; i < attempts; i++) {
    let finishReason;
    try {
      // Some providers reject response_format; drop it on retries.
      const reply = await complete(messages, { ...opts, maxTokens, json: i === 0 });
      finishReason = reply.finishReason;
      return extractJson(reply.content);
    } catch (e) {
      lastErr = finishReason === 'length' ? new Error(`the reply was cut off at ${maxTokens} tokens`) : e;
      console.warn(`[llm] JSON attempt ${i + 1}/${attempts} failed: ${lastErr.message}`);
      if (finishReason === 'length') maxTokens = Math.min(maxTokens * 2, MAX_TOKENS_CAP);
    }
  }
  throw new Error(`The language model did not return a usable answer (${lastErr.message}). Try again.`);
}
