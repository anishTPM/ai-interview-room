// Anam avatars: the list an Anam key can use, and one avatar's name and picture.
// Keys passed in here are used for one request and never stored or logged.

const API = 'https://api.anam.ai/v1';
const MAX_PAGES = 5;

/**
 * @typedef {{ id: string, name: string, variant: string, imageUrl: string }} Avatar
 * @typedef {(url: string, init?: any) => Promise<{ ok: boolean, status: number, json: () => Promise<any> }>} FetchLike
 */

/** A key worth sending to Anam: long enough, no spaces. */
export const looksLikeAnamKey = (key) => typeof key === 'string' && key.trim().length >= 16 && key.trim().length <= 300 && !/\s/.test(key.trim());
export const looksLikeAvatarId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id.trim());

/** @param {any} a @returns {Avatar | null} */
function toAvatar(a) {
  if (!a || typeof a.id !== 'string') return null;
  const name = String(a.displayName || a.name || '').trim() || 'Interviewer';
  const imageUrl = typeof a.imageUrl === 'string' && a.imageUrl.startsWith('https://') ? a.imageUrl : '';
  return { id: a.id, name: name.slice(0, 40), variant: String(a.variantName || '').slice(0, 40), imageUrl };
}

/** An error the API can show as it is. */
const fail = (status, message) => Object.assign(new Error(message), { status });

/** @param {FetchLike} fetchImpl @param {string} apiKey @param {string} path */
async function get(fetchImpl, apiKey, path) {
  let res;
  try {
    res = await fetchImpl(`${API}${path}`, { headers: { Authorization: `Bearer ${apiKey.trim()}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  } catch {
    throw fail(502, 'Anam did not answer. Try again in a moment.');
  }
  if (res.status === 401 || res.status === 403) throw fail(400, 'Anam did not accept that key. Check it in Anam Lab and paste it again.');
  if (res.status === 404) throw fail(404, 'Anam has no avatar with that ID for this key.');
  if (!res.ok) throw fail(502, `Anam answered with an error (${res.status}). Try again in a moment.`);
  return res.json();
}

/**
 * Every avatar this key can use (the account's own and Anam's stock ones), up to five pages.
 * @param {string} apiKey
 * @param {{ fetchImpl?: FetchLike }} [opts]
 * @returns {Promise<Avatar[]>}
 */
export async function listAvatars(apiKey, { fetchImpl = fetch } = {}) {
  if (!looksLikeAnamKey(apiKey)) throw fail(400, 'Paste the full Anam API key.');
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await get(fetchImpl, apiKey, `/avatars?page=${page}`);
    for (const a of Array.isArray(body?.data) ? body.data : []) {
      const avatar = toAvatar(a);
      if (avatar && !out.some((x) => x.id === avatar.id)) out.push(avatar);
    }
    const last = Number(body?.meta?.lastPage) || 1;
    if (page >= last) break;
  }
  return out;
}

/**
 * One avatar's name and picture.
 * @param {string} apiKey
 * @param {string} avatarId
 * @param {{ fetchImpl?: FetchLike }} [opts]
 * @returns {Promise<Avatar>}
 */
export async function getAvatar(apiKey, avatarId, { fetchImpl = fetch } = {}) {
  if (!looksLikeAvatarId(avatarId)) throw fail(400, 'Paste the avatar ID from Anam Lab.');
  const avatar = toAvatar(await get(fetchImpl, apiKey, `/avatars/${encodeURIComponent(avatarId.trim())}`));
  if (!avatar) throw fail(502, 'Anam sent back an avatar this page cannot read.');
  return avatar;
}
