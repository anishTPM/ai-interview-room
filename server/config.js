import 'dotenv/config';
import fs from 'node:fs';
import { safeLinkedinUrl } from './ownerLinks.js';
import { hasKeys as hasAnamKeys } from './anamKeys.js';

const env = (k, d = '') => (process.env[k] ?? '').trim() || d;
const num = (k, d) => {
  const v = Number(env(k));
  return Number.isFinite(v) && env(k) !== '' ? v : d;
};
const json = (k) => {
  const raw = env(k);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    console.warn(`[config] ${k} is not valid JSON, ignoring it`);
    return {};
  }
};

// A real interviewer speaks ~150 words/min; Murf at rate 0 is ~190. Measured: -45 = ~152 wpm, -50 = ~147. TTS_RATE (Murf: -50..50)
// applies only when TTS_PARAMS_JSON doesn't set its own rate.
function withCalmPace(vendor, params) {
  if (vendor === 'murf' && params.rate === undefined) return { ...params, rate: num('TTS_RATE', -45) };
  return params;
}

export const config = {
  // The release this server runs; package.json is the one place it is set.
  version: String(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version),
  port: num('API_PORT', 3001),
  // Optional credit shown on the page, e.g. OWNER_NAME=Anish OWNER_URL=https://anish3d.com
  // OWNER_LINKEDIN=https://www.linkedin.com/in/your-profile
  owner: {
    name: (process.env.OWNER_NAME || '').trim(),
    url: (process.env.OWNER_URL || '').trim(),
    linkedin: safeLinkedinUrl(process.env.OWNER_LINKEDIN),
  },

  agora: {
    appId: env('AGORA_APP_ID'),
    appCertificate: env('AGORA_APP_CERTIFICATE'),
    customerId: env('AGORA_CUSTOMER_ID'),
    customerSecret: env('AGORA_CUSTOMER_SECRET'),
    baseUrl: env('AGORA_CONVO_AI_BASE_URL', 'https://api.agora.io/api/conversational-ai-agent/v2/projects'),
    agentUid: env('AGORA_AGENT_UID', '10000'),
    avatarUid: env('AGORA_AVATAR_UID', '10001'),
    tokenTtl: num('AGORA_TOKEN_TTL_SECONDS', 3600),
    idleTimeout: num('AGORA_AGENT_IDLE_TIMEOUT_SECONDS', 90),
    asrLanguage: env('AGORA_ASR_LANGUAGE', 'en-US'),
    // Interview answers have natural pauses: a longer silence window stops the
    // interviewer from jumping in while the candidate is still thinking.
    silenceMs: num('AGORA_VAD_SILENCE_MS', 1100),
  },

  llm: {
    url: env('LLM_URL', 'https://api.openai.com/v1/chat/completions'),
    apiKey: env('LLM_API_KEY'),
    model: env('LLM_MODEL', 'gpt-4o-mini'),
    analysisModel: env('LLM_ANALYSIS_MODEL') || env('LLM_MODEL', 'gpt-4o-mini'),
    // Extra body params for every LLM call (e.g. to turn reasoning off). Empty = auto-detect at startup.
    extraParams: env('LLM_EXTRA_PARAMS_JSON') ? json('LLM_EXTRA_PARAMS_JSON') : null,
  },

  tts: {
    vendor: env('TTS_VENDOR', 'murf'),
    params: withCalmPace(env('TTS_VENDOR', 'murf'), json('TTS_PARAMS_JSON')),
  },

  anam: {
    apiKey: env('ANAM_API_KEY'),
    avatarId: env('ANAM_AVATAR_ID'),
    quality: env('ANAM_QUALITY', 'high'),
    sampleRate: num('ANAM_SAMPLE_RATE', 24000),
    extra: json('ANAM_EXTRA_PARAMS_JSON'),
  },
};

export const capabilities = () => {
  const a = config.agora;
  const live = Boolean(a.appId && a.appCertificate && a.customerId && a.customerSecret && config.llm.apiKey && Object.keys(config.tts.params).length);
  return {
    mode: live ? 'live' : 'rehearsal',
    avatar: live && hasAnamKeys(),
    llm: Boolean(config.llm.apiKey),
    missing: [
      !a.appId && 'AGORA_APP_ID',
      !a.appCertificate && 'AGORA_APP_CERTIFICATE',
      !a.customerId && 'AGORA_CUSTOMER_ID',
      !a.customerSecret && 'AGORA_CUSTOMER_SECRET',
      !config.llm.apiKey && 'LLM_API_KEY',
      !Object.keys(config.tts.params).length && 'TTS_PARAMS_JSON',
      !hasAnamKeys() && 'ANAM_API_KEY + ANAM_AVATAR_ID (optional, for the video avatar)',
    ].filter(Boolean),
  };
};
