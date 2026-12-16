// Shared test setup: every test file gets its own empty data folder and no real keys,
// so tests never touch the real access codes, counters or paid services.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Point DATA_DIR at a fresh temporary folder and blank every key the server would read from .env. */
export function isolate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-room-test-'));
  Object.assign(process.env, offlineEnv(dir));
  return dir;
}

/** Environment for an offline server: rehearsal mode, no LLM, no avatar. dotenv never overrides these. */
export function offlineEnv(dataDir) {
  return {
    DATA_DIR: dataDir,
    AGORA_APP_ID: ' ',
    AGORA_APP_CERTIFICATE: ' ',
    AGORA_CUSTOMER_ID: ' ',
    AGORA_CUSTOMER_SECRET: ' ',
    LLM_API_KEY: ' ',
    TTS_VENDOR: ' ',
    TTS_PARAMS_JSON: ' ',
    ANAM_API_KEY: ' ',
    ANAM_AVATAR_ID: ' ',
    ANAM_API_KEY_2: ' ',
    ANAM_API_KEY_3: ' ',
  };
}
