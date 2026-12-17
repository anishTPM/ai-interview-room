// Minimal OpenAI-compatible chat client (works with OpenAI, Gemini's OpenAI endpoint, Groq, OpenRouter, etc.).
import crypto from 'node:crypto';
import { PostHog } from 'posthog-node';
import { config } from './config.js';

// PostHog AI Observability: every chat call below is captured as an $ai_generation event (manual capture, because
// the app calls its OpenAI-compatible endpoint with plain fetch). Optional: without POSTHOG_KEY nothing is sent.
// Events are anonymous (no person profile); the interview session id groups the calls, one trace per request.
// Prompt and completion text is captured. To keep it out of PostHog, set privacyMode: true here and drop $ai_input / $ai_output_choices.
const phKey = (process.env.POSTHOG_KEY || '').trim();
if (!phKey && process.env.NODE_ENV !== 'production') {
  console.warn('[llm] POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_KEY is configured');
}
const posthogAi = phKey.startsWith('phc_') ? new PostHog(phKey, { host: (process.env.POSTHOG_HOST || '').trim() || undefined, privacyMode: false }) : null;

const PROVIDER_HOSTS = {
  'api.openai.com': 'openai',
  'generativelanguage.googleapis.com': 'gemini',
  'api.groq.com': 'groq',
  'openrouter.ai': 'openrouter',
  'api.together.xyz': 'together',
  'api.deepseek.com': 'deepseek',
  'api.mistral.ai': 'mistral',
  'api.x.ai': 'xai',
  'api.fireworks.ai': 'fireworks',
  'api.cerebras.ai': 'cerebras',
};
/** The real provider behind LLM_URL, so PostHog prices the tokens against the right one. */
const providerName = () => {
  try {
    const { hostname, port } = new URL(config.llm.url);
    return PROVIDER_HOSTS[hostname] || (port === '11434' ? 'ollama' : hostname);
  } catch {
    return 'openai';
  }
};

/** Never lets a PostHog problem touch the LLM call. */
function captureGeneration(trace, props) {
  if (!posthogAi) return;
  try {
    posthogAi.capture({
      distinctId: trace.sessionId || trace.traceId,
      event: '$ai_generation',
      properties: {
        $process_person_profile: false,
        $ai_trace_id: trace.traceId,
        $ai_session_id: trace.sessionId || null,
        $ai_span_name: trace.name,
        $ai_provider: providerName(),
        $ai_stream: false,
        ...props,
      },
    });
  } catch {}
}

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

/**
 * `trace` ({ sessionId, traceId, name }) is only for PostHog: sessionId is the interview session, traceId groups the
 * calls of one request (made here when the caller gives none), name labels the step.
 */
export async function chat(messages, { json = false, model = config.llm.model, temperature = 0.4, maxTokens = 1500, trace = {} } = {}) {
  const t = { ...trace, traceId: /** @type {{ traceId?: string }} */ (trace).traceId || crypto.randomUUID() };
  const started = performance.now();
  const base = { $ai_model: model, $ai_input: messages, $ai_temperature: temperature, $ai_max_tokens: maxTokens };
  let res;
  try {
    res = await post({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...noReasoningParams,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    });
  } catch (e) {
    captureGeneration(t, { ...base, $ai_latency: (performance.now() - started) / 1000, $ai_is_error: true, $ai_error: e.message });
    throw e;
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    captureGeneration(t, { ...base, $ai_latency: (performance.now() - started) / 1000, $ai_http_status: res.status, $ai_is_error: true, $ai_error: detail });
    throw new Error(`LLM call failed (${res.status}): ${detail}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0];
  const content = (choice?.message?.content ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (!content.trim()) console.warn(`[llm] empty reply (finish_reason=${choice?.finish_reason ?? 'n/a'})`);
  captureGeneration(t, {
    ...base,
    $ai_model: data.model || model,
    $ai_output_choices: [{ role: 'assistant', content }],
    $ai_input_tokens: data.usage?.prompt_tokens,
    $ai_output_tokens: data.usage?.completion_tokens,
    $ai_latency: (performance.now() - started) / 1000,
    $ai_http_status: res.status,
    $ai_stop_reason: choice?.finish_reason,
  });
  return content;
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

export async function chatJson(messages, opts = {}, attempts = 3) {
  let lastErr;
  // The retries below are part of one request, so they share one trace.
  const trace = { ...opts.trace, traceId: opts.trace?.traceId || crypto.randomUUID() };
  for (let i = 0; i < attempts; i++) {
    try {
      // Some providers reject response_format; drop it on retries.
      const text = await chat(messages, { ...opts, trace, json: i === 0 });
      return extractJson(text);
    } catch (e) {
      lastErr = e;
      console.warn(`[llm] JSON attempt ${i + 1}/${attempts} failed: ${e.message}`);
    }
  }
  throw new Error(`The language model did not return a usable answer (${lastErr.message}). Try again.`);
}
