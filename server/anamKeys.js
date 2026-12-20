// Several Anam accounts, one at a time: each key has a monthly minute allowance (free plan: 30).
// We count the minutes each interview uses ourselves, because Anam does not tell us what is left.
// A key is used only if it has enough minutes for the whole interview; when every key is short,
// the interview runs voice-only with the illustrated interviewer.
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = path.join(DATA_DIR, 'anam-usage.json');
// Keys added on the admin page. Plain JSON on the server's disk, like .env: keep DATA_DIR private (chmod 700).
const KEYS_FILE = path.join(DATA_DIR, 'anam-keys.json');
const env = (k) => (process.env[k] ?? '').trim();
const month = () => new Date().toISOString().slice(0, 7); // UTC month, e.g. 2026-12

const keyId = (apiKey) => crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 10);

/** ANAM_API_KEY (+ ANAM_AVATAR_ID), then ANAM_API_KEY_2 … ANAM_API_KEY_9, each optionally with its own avatar and allowance. */
function loadEnvKeys() {
  const defaultMinutes = Number(env('ANAM_MINUTES_PER_KEY') || 30);
  const keys = [];
  for (let n = 1; n <= 9; n++) {
    const sfx = n === 1 ? '' : `_${n}`;
    const apiKey = env(`ANAM_API_KEY${sfx}`);
    if (!apiKey) continue;
    const avatarId = env(`ANAM_AVATAR_ID${sfx}`) || env('ANAM_AVATAR_ID');
    if (!avatarId) continue;
    keys.push({
      id: keyId(apiKey),
      source: 'env',
      label: `.env account ${n} (…${apiKey.slice(-4)})`,
      apiKey,
      avatarId,
      minutes: Number(env(`ANAM_MINUTES${sfx}`) || defaultMinutes),
    });
  }
  return keys;
}

function readStored() {
  try {
    return JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8'));
  } catch {
    return [];
  }
}
function writeStored(list) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${KEYS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, KEYS_FILE);
}

const envKeys = loadEnvKeys();
let stored = readStored();
/** .env keys first, then keys added on the admin page, in the order they were added. */
const allKeys = () => [
  ...envKeys,
  ...stored.map((k) => ({ ...k, id: keyId(k.apiKey), source: 'admin', label: `${k.label || 'Account'} (…${k.apiKey.slice(-4)})` })),
];
let usage = read();

function read() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return { month: month(), keys: {} };
  }
}
function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(usage, null, 2));
  fs.renameSync(tmp, FILE);
}
/** Free allowances reset monthly, so our counts do too. */
function current() {
  if (usage.month !== month()) {
    usage = { month: month(), keys: {} };
    save();
  }
  return usage;
}
const rec = (k) => (current().keys[k.id] ||= { seconds: 0, failures: 0, exhausted: false });
const secondsLeft = (k) => (rec(k).exhausted ? 0 : Math.max(0, k.minutes * 60 - rec(k).seconds));

/** Video minutes still available this month, summed over usable keys. */
export const videoMinutesLeft = () => Math.floor(allKeys().reduce((t, k) => t + secondsLeft(k), 0) / 60);
export const hasKeys = () => allKeys().length > 0;

/** The first key with room for a whole interview of this length, or null (voice-only). */
export function pickKey(minutes) {
  const need = minutes * 60 + 30; // a little slack for the greeting and the goodbye
  return allKeys().find((k) => secondsLeft(k) >= need) || null;
}

/** The first key, for looking up avatars on the admin page (never sent to a browser). */
export const firstKey = () => allKeys()[0] || null;

/** Add the seconds an interview actually used to its key. */
export function recordUse(keyId, seconds) {
  const k = allKeys().find((x) => x.id === keyId);
  if (!k || !(seconds > 0)) return;
  rec(k).seconds += Math.round(seconds);
  save();
}

/**
 * The page tells us whether the video avatar showed up. Two misses in a row on the same key almost
 * always mean that account is out of minutes (or its key was revoked), so skip it for the rest of the month.
 */
export function reportAvatar(keyId, ok) {
  const k = allKeys().find((x) => x.id === keyId);
  if (!k) return;
  const r = rec(k);
  if (ok) r.failures = 0;
  else if (++r.failures >= 2 && !r.exhausted) {
    r.exhausted = true;
    console.warn(`[anam] ${k.label}: the avatar failed to join twice in a row, skipping this key until next month`);
  }
  save();
}

/** For the admin page: never exposes the keys themselves. */
export const keyReport = () =>
  allKeys().map((k) => ({ id: k.id, label: k.label, source: k.source, usedMinutes: Math.round(rec(k).seconds / 6) / 10, allowance: k.minutes, minutesLeft: Math.floor(secondsLeft(k) / 60), exhausted: rec(k).exhausted, failures: rec(k).failures }));

/** Admin: clear the count for one key (for example after upgrading that account). */
export function resetKey(keyId) {
  const k = allKeys().find((x) => x.id === keyId);
  if (!k) return false;
  current().keys[k.id] = { seconds: 0, failures: 0, exhausted: false };
  save();
  return true;
}

/** Admin: add an Anam account. The key is stored on the server and never sent back to any browser. */
/**
 * @param {object} input
 * @param {string} input.apiKey
 * @param {string} input.avatarId
 * @param {number} [input.minutes] monthly allowance, default 30
 * @param {string} [input.label]
 */
export function addKey({ apiKey, avatarId, minutes = 30, label = '' }) {
  apiKey = String(apiKey || '').trim();
  avatarId = String(avatarId || '').trim();
  minutes = Math.round(Number(minutes) || 30);
  if (apiKey.length < 16) throw Object.assign(new Error('Paste the full Anam API key.'), { status: 400 });
  if (!/^[\w-]{8,64}$/.test(avatarId)) throw Object.assign(new Error('Paste the avatar ID from that Anam account.'), { status: 400 });
  if (!(minutes >= 1 && minutes <= 100000)) throw Object.assign(new Error('Monthly minutes must be a positive number.'), { status: 400 });
  if (allKeys().some((k) => k.id === keyId(apiKey))) throw Object.assign(new Error('That key is already added.'), { status: 409 });
  stored = [...stored, { apiKey, avatarId, minutes, label: String(label || '').trim().slice(0, 40) || `Account ${allKeys().length + 1}`, addedAt: Date.now() }];
  writeStored(stored);
  return keyReport();
}

/** Admin: remove a key that was added on the admin page (.env keys are removed by editing .env). */
export function removeKey(id) {
  const before = stored.length;
  stored = stored.filter((k) => keyId(k.apiKey) !== id);
  if (stored.length === before) return false;
  writeStored(stored);
  return true;
}
