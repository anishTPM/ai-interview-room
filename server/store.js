// Persistent demo state: access codes and usage counters, kept as small JSON files in data/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DATA_DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const CODES_FILE = path.join(DATA_DIR, 'codes.json');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');

const read = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
// Write to a temp file then rename, so a crash mid-write never corrupts the store.
const write = (file, data) => {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
};

export const normalizeCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');

/** Readable codes without look-alike characters (no 0/O, 1/I/L). */
export function randomCode(prefix = '') {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  const body = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return normalizeCode(`${prefix ? prefix + '-' : ''}${body.slice(0, 3)}-${body.slice(3)}`);
}

// ---------------- codes ----------------
let codes = read(CODES_FILE, null);
if (!Array.isArray(codes)) {
  // First run: three starter codes matching the demo tiers. Printed once so the owner can hand them out.
  const now = new Date().toISOString();
  codes = [
    { label: 'Quick', minutes: 5, questions: 2 },
    { label: 'Standard', minutes: 10, questions: 4 },
  ].map((t) => ({ code: randomCode(`T${t.minutes}`), ...t, maxUses: null, uses: 0, active: true, expiresAt: null, createdAt: now, lastUsedAt: null }));
  write(CODES_FILE, codes);
  console.log('[codes] created starter access codes:');
  codes.forEach((c) => console.log(`         ${c.code}  ${c.minutes} min / ${c.questions} questions  (${c.label})`));
}
const saveCodes = () => write(CODES_FILE, codes);

export const listCodes = () => codes;

/** Why a code can't be used right now, or null when it can. */
export function codeProblem(c) {
  if (!c) return 'That access code is not valid. Check it and try again.';
  if (!c.active) return 'That access code has been switched off.';
  if (c.expiresAt && Date.parse(c.expiresAt) < Date.now()) return 'That access code has expired.';
  if (c.maxUses != null && c.uses >= c.maxUses) return 'That access code has been used up.';
  return null;
}
export const findCode = (code) => codes.find((c) => c.code === normalizeCode(code));

/**
 * @param {object} input
 * @param {string} [input.code] custom code; a random one when empty
 * @param {string} [input.label]
 * @param {number|string} input.minutes 5 or 10
 * @param {number|string} input.questions 2 or 4
 * @param {number|string|null} [input.maxUses] null or '' = unlimited
 * @param {string|null} [input.expiresAt] ISO date
 */
export function createCode({ code = '', label = '', minutes, questions, maxUses = null, expiresAt = null }) {
  minutes = Math.round(Number(minutes));
  questions = Math.round(Number(questions));
  // The public demo offers two lengths only: Quick (5 min, 2 questions) and Standard (10 min, 4 questions).
  if (!((minutes === 5 && questions === 2) || (minutes === 10 && questions === 4))) {
    throw Object.assign(new Error('Choose Quick (5 min, 2 questions) or Standard (10 min, 4 questions).'), { status: 400 });
  }
  const value = code ? normalizeCode(code) : randomCode(`T${minutes}`);
  if (!/^[A-Z0-9-]{4,24}$/.test(value)) throw Object.assign(new Error('Codes use 4–24 letters, digits or dashes.'), { status: 400 });
  if (findCode(value)) throw Object.assign(new Error('That code already exists.'), { status: 409 });
  const c = {
    code: value,
    label: String(label).slice(0, 60),
    minutes,
    questions,
    maxUses: maxUses === '' || maxUses == null ? null : Math.max(1, Math.round(Number(maxUses))),
    uses: 0,
    active: true,
    expiresAt: expiresAt || null,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  codes.push(c);
  saveCodes();
  return c;
}

export function updateCode(code, patch) {
  const c = findCode(code);
  if (!c) throw Object.assign(new Error('No such code.'), { status: 404 });
  if ('active' in patch) c.active = Boolean(patch.active);
  if ('label' in patch) c.label = String(patch.label).slice(0, 60);
  if ('maxUses' in patch) c.maxUses = patch.maxUses === '' || patch.maxUses == null ? null : Math.max(1, Math.round(Number(patch.maxUses)));
  if ('expiresAt' in patch) c.expiresAt = patch.expiresAt || null;
  saveCodes();
  return c;
}

export function deleteCode(code) {
  const before = codes.length;
  codes = codes.filter((c) => c.code !== normalizeCode(code));
  if (codes.length === before) throw Object.assign(new Error('No such code.'), { status: 404 });
  saveCodes();
}

export function useCode(code) {
  const c = findCode(code);
  c.uses += 1;
  c.lastUsedAt = new Date().toISOString();
  saveCodes();
}

// ---------------- stats ----------------
const stats = read(STATS_FILE, { totalInterviews: 0, completedInterviews: 0, firstAt: null });
export const getStats = () => stats;
export function countInterviewStarted() {
  stats.totalInterviews += 1;
  stats.firstAt ||= new Date().toISOString();
  write(STATS_FILE, stats);
}
export function countInterviewCompleted() {
  stats.completedInterviews += 1;
  write(STATS_FILE, stats);
}
