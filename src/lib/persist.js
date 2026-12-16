// Keeps where the visitor is (step, form, session, report) for 30 minutes after their last action,
// so a refresh or a reopened tab lands on the same step. Secret keys are never saved here.
const KEY = 'interview-room.v1';
const TTL = 30 * 60 * 1000;

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (!d || Date.now() - d.savedAt > TTL) {
      localStorage.removeItem(KEY);
      return {};
    }
    return d.state || {};
  } catch {
    return {};
  }
}

export function save(patch) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), state: { ...load(), ...patch } }));
  } catch {
    // storage full or blocked: the app still works, it just won't survive a refresh
  }
}

export function clear() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** Show a step in the address bar. push adds a history entry (Back works); otherwise it replaces. */
export function goTo(path, push = true) {
  if (window.location.pathname === path) return;
  window.history[push ? 'pushState' : 'replaceState'](null, '', path);
}
