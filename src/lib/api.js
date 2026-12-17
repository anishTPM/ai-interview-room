async function req(path, opts = {}) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, busy: data.busy, position: data.position });
  return data;
}
const send = (method, path, body, headers = {}) =>
  req(path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const post = (path, body) => send('POST', path, body || {});

export const api = {
  config: () => req('/api/config'),
  stats: () => req('/api/stats'),
  checkCode: (code) => post('/api/code', { code }),
  createSession: (body) => post('/api/session', body),
  /** @param {string} id @param {{ interviewer?: string, anam?: { apiKey: string, avatarId: string } | null }} [options] */
  join: (id, { interviewer, anam } = {}) => post(`/api/session/${id}/join`, { interviewer, ...(anam ? { anam } : {}) }),
  avatar: (id, ok) => post(`/api/session/${id}/avatar`, { ok }).catch(() => {}),
  /** Read the résumé and plan the questions before the interview. @param {string} id @param {File} file @param {string} questionType */
  prepare: (id, file, questionType) => {
    const fd = new FormData();
    fd.append('resume', file);
    fd.append('questionType', questionType);
    return req(`/api/session/${id}/prepare`, { method: 'POST', body: fd });
  },
  reply: (id, messages) => post(`/api/session/${id}/reply`, { messages }),
  classify: (id, text, recent) => post(`/api/session/${id}/classify`, { text, recent }),
  end: (id, transcript, coach) => post(`/api/session/${id}/end`, { transcript, coach }),
};

export const admin = (token) => {
  const h = { 'x-admin-token': token };
  return {
    overview: () => send('GET', '/api/admin/overview', undefined, h),
    create: (body) => send('POST', '/api/admin/codes', body, h),
    update: (code, patch) => send('PATCH', `/api/admin/codes/${encodeURIComponent(code)}`, patch, h),
    remove: (code) => fetch(`/api/admin/codes/${encodeURIComponent(code)}`, { method: 'DELETE', headers: h }),
    stop: (id) => fetch(`/api/admin/sessions/${id}/stop`, { method: 'POST', headers: h }),
    resetAnam: (id) => send('POST', `/api/admin/anam/${id}/reset`, {}, h),
    addAnam: (body) => send('POST', '/api/admin/anam', body, h),
    removeAnam: (id) => send('DELETE', `/api/admin/anam/${id}`, undefined, h),
  };
};
