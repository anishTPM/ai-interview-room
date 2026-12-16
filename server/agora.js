// Agora: RTC tokens + Conversational AI Engine REST calls.
import AgoraToken from 'agora-token';
import { config } from './config.js';
import { noReasoningParams } from './llm.js';

const { RtcTokenBuilder, RtcRole } = AgoraToken;
const a = config.agora;

export function rtcToken(channel, uid) {
  return RtcTokenBuilder.buildTokenWithUid(a.appId, a.appCertificate, channel, Number(uid), RtcRole.PUBLISHER, a.tokenTtl, a.tokenTtl);
}

const auth = () => 'Basic ' + Buffer.from(`${a.customerId}:${a.customerSecret}`).toString('base64');

async function call(path, body) {
  const res = await fetch(`${a.baseUrl}/${a.appId}${path}`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: auth() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`Agora ${path} failed (${res.status}): ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// Spoken turns should be short; noReasoningParams keeps the model's private reasoning out of the speech.
export const llmParams = () => ({ model: config.llm.model, max_tokens: 180, temperature: 0.7, ...noReasoningParams });

/** Start the interviewer agent (voice + optional Anam avatar) in the candidate's channel. */
export async function startAgent({ channel, userUid, systemPrompt, greeting, avatar = null }) {
  const properties = {
    channel,
    token: rtcToken(channel, a.agentUid),
    agent_rtc_uid: String(a.agentUid),
    remote_rtc_uids: [String(userUid)],
    enable_string_uid: false,
    idle_timeout: a.idleTimeout,
    asr: { vendor: 'ares', language: a.asrLanguage },
    llm: {
      url: config.llm.url,
      api_key: config.llm.apiKey,
      system_messages: [{ role: 'system', content: systemPrompt }],
      greeting_message: greeting,
      failure_message: "Sorry, I lost you for a second there. Could you say that again?",
      max_history: 40,
      input_modalities: ['text'],
      output_modalities: ['text'],
      params: llmParams(),
    },
    tts: { vendor: config.tts.vendor, params: config.tts.params },
    vad: {
      silence_duration_ms: a.silenceMs,
      speech_duration_ms: 30000,
      threshold: 0.5,
      interrupt_duration_ms: 250,
      prefix_padding_ms: 320,
    },
    parameters: {
      transcript: { enable: true, protocol_version: 'v2' },
      data_channel: 'datastream',
    },
  };

  // avatar = { apiKey, avatarId } of the Anam account chosen for this interview, or null for voice-only.
  const an = config.anam;
  if (avatar) {
    properties.avatar = {
      vendor: 'anam',
      enable: true,
      params: {
        ...an.extra,
        api_key: avatar.apiKey,
        avatar_id: avatar.avatarId,
        agora_uid: String(a.avatarUid),
        agora_token: rtcToken(channel, a.avatarUid),
        sample_rate: an.sampleRate,
        quality: an.quality,
        video_encoding: 'H264',
      },
    };
  }

  const data = await call('/join', { name: `interview-${channel}`, properties });
  return data.agent_id;
}

/** Replace the agent's brief mid-call (the update endpoint overwrites llm.params, so send them in full). */
export const updatePrompt = (agentId, systemPrompt) =>
  call(`/agents/${encodeURIComponent(agentId)}/update`, {
    properties: { llm: { system_messages: [{ role: 'system', content: systemPrompt }], params: llmParams() } },
  });

/** Make the agent say an exact line. */
export const speak = (agentId, text, priority = 'APPEND') =>
  call(`/agents/${encodeURIComponent(agentId)}/speak`, { text, priority, interruptable: true });

export const stopAgent = (agentId) => call(`/agents/${encodeURIComponent(agentId)}/leave`);
