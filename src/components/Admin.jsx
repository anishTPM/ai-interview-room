import { useCallback, useEffect, useState } from 'react';
import { admin } from '../lib/api.js';
import { Icon, Stamp } from './Marks.jsx';

const KEY = 'ir-admin-token';
const date = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const PRESETS = [
  { label: 'Quick', minutes: 5, questions: 2 },
  { label: 'Standard', minutes: 10, questions: 4 },
  { label: 'Long', minutes: 30, questions: 8 },
];
const MODES = [
  ['video', 'Video'],
  ['illustrated', 'Illustrated'],
  ['voice', 'Voice only'],
];
/** A long interview on video uses a lot of avatar minutes, so a new Long code leaves video off unless ticked. */
const defaultModes = (minutes) => (minutes === 30 ? ['illustrated', 'voice'] : ['video', 'illustrated', 'voice']);
const modeNames = (modes) => MODES.filter(([id]) => modes.includes(id)).map(([, name]) => name).join(', ');

function statusOf(c) {
  if (!c.active) return ['off', 'Switched off'];
  if (c.expiresAt && Date.now() > c.expiresAt) return ['off', 'Expired'];
  if (c.maxUses != null && c.uses >= c.maxUses) return ['used', 'Used up'];
  return ['', 'Active'];
}

/**
 * The avatar the 90-second trial uses. Picked from the first Anam account's avatars, or typed in by ID.
 * @param {{ current: { avatarId: string, name: string, imageUrl: string } | null, busy: boolean, act: (fn: () => Promise<any>) => void, api: ReturnType<typeof admin> }} props
 */
function TrialAvatar({ current, busy, act, api }) {
  const [avatarId, setAvatarId] = useState('');
  const [name, setName] = useState('');
  const [list, setList] = useState(/** @type {Array<{ id: string, name: string, variant: string }> | null} */ (null));
  const [err, setErr] = useState('');
  const loadList = async () => {
    setErr('');
    try {
      setList((await api.anamAvatars()).avatars);
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <form
      className="anam-add trial-avatar"
      aria-label="Trial avatar"
      onSubmit={(e) => {
        e.preventDefault();
        act(async () => {
          await api.setTrialAvatar({ avatarId: avatarId.trim(), name: name.trim() });
          setAvatarId('');
          setName('');
        });
      }}
    >
      <h3>Trial avatar</h3>
      <p className="note trial-now">
        {current ? (
          <>
            {current.imageUrl && <img src={current.imageUrl} alt="" />}
            Trials use <b>{current.name}</b> ({current.avatarId}).
          </>
        ) : (
          'Trials use each account’s own avatar (the avatar ID saved with the key).'
        )}
      </p>
      <label>
        <span className="label">Avatar ID</span>
        {list ? (
          <select value={avatarId} onChange={(e) => setAvatarId(e.target.value)} required>
            <option value="">Choose an avatar</option>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.variant ? `, ${a.variant}` : ''}
              </option>
            ))}
          </select>
        ) : (
          <input value={avatarId} onChange={(e) => setAvatarId(e.target.value)} placeholder="From Anam Lab" required />
        )}
      </label>
      <label>
        <span className="label">Interviewer's name, optional</span>
        <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="The avatar's own name" />
      </label>
      <button className="btn-ribbon" disabled={busy}>
        Save trial avatar
      </button>
      {!list && (
        <button type="button" className="btn-text" onClick={loadList}>
          List the first account's avatars
        </button>
      )}
      {current && (
        <button type="button" className="btn-text" disabled={busy} onClick={() => act(() => api.setTrialAvatar({ avatarId: '' }))}>
          Use each account's own avatar
        </button>
      )}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      <p className="note">The name and picture are looked up on Anam with the first account's key, and shown to visitors on the video card.</p>
    </form>
  );
}

export default function Admin() {
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY) || '');
  const [draft, setDraft] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [anamForm, setAnamForm] = useState({ label: '', apiKey: '', avatarId: '', minutes: 30 });
  const [form, setForm] = useState({ code: '', label: 'Standard', minutes: 10, questions: 4, maxUses: '', expiresAt: '', modes: defaultModes(10) });

  const api = admin(token);
  const load = useCallback(async () => {
    if (!token) return;
    try {
      setData(await admin(token).overview());
      setErr('');
    } catch (e) {
      if (e.status === 401) {
        sessionStorage.removeItem(KEY);
        setToken('');
      }
      setErr(e.message);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() sets state only after the request resolves
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const signIn = (e) => {
    e.preventDefault();
    sessionStorage.setItem(KEY, draft.trim());
    setToken(draft.trim());
    setDraft('');
  };

  const act = async (fn) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const create = (e) => {
    e.preventDefault();
    act(async () => {
      const body = { ...form, minutes: Number(form.minutes), questions: Number(form.questions), maxUses: form.maxUses === '' ? null : Number(form.maxUses), expiresAt: form.expiresAt ? new Date(form.expiresAt + 'T23:59:59').getTime() : null };
      if (!body.code) delete body.code;
      await api.create(body);
      setForm((f) => ({ ...f, code: '', maxUses: '', expiresAt: '' }));
    });
  };

  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setTimeout(() => setCopied(''), 1600);
    } catch {}
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!token) {
    return (
      <div className="admin" style={{ maxWidth: 560, paddingTop: '18vh' }}>
        <a className="wordmark" href="/" style={{ marginBottom: '2.4rem' }}>
          <span>
            Interview
            <br />
            Room
          </span>
        </a>
        <h1 className="display" style={{ fontSize: '3rem', margin: '2rem 0 0.8rem' }}>
          Admin
        </h1>
        <p className="italic" style={{ marginBottom: '1.8rem' }}>
          Access codes, live rooms and totals. Enter the ADMIN_TOKEN from the server's .env file.
        </p>
        <form className="checkin" onSubmit={signIn}>
          <label className="sr-only" htmlFor="tok">
            Admin token
          </label>
          <input id="tok" type="password" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Admin token" autoComplete="current-password" style={{ letterSpacing: '0.1em', textTransform: 'none' }} required />
          <button className="btn-ribbon" disabled={!draft.trim()}>
            Open
            <Icon name="arrow" />
          </button>
        </form>
        {err && (
          <p className="error" role="alert" style={{ marginTop: '1rem' }}>
            {err}
          </p>
        )}
      </div>
    );
  }

  const st = data?.stats;
  return (
    <div className="admin">
      <header className="report-bar">
        <a className="wordmark" href="/" aria-label="Interview Room, home">
          <span>Interview Room</span>
        </a>
        <span className="label">Admin</span>
        <div className="acts">
          <button
            className="btn-line"
            onClick={() => {
              sessionStorage.removeItem(KEY);
              setToken('');
              setData(null);
            }}
          >
            Lock
          </button>
        </div>
      </header>

      {err && (
        <p className="error" role="alert" style={{ marginBottom: '1.6rem' }}>
          {err}
        </p>
      )}

      <div className="admin-grid">
        <div>
          <h1 className="display" style={{ fontSize: 'clamp(2.4rem, 4vw, 3.4rem)', marginBottom: '1.6rem' }}>
            Access codes
          </h1>

          <form className="create" onSubmit={create} aria-label="Create an access code">
            <label>
              <span className="label">Label</span>
              <input value={form.label} onChange={set('label')} placeholder="For Priya at Acme" />
            </label>
            <label>
              <span className="label">Length</span>
              <select
                value={form.minutes}
                onChange={(e) => {
                  const p = PRESETS.find((x) => x.minutes === Number(e.target.value));
                  setForm((f) => ({ ...f, minutes: p.minutes, questions: p.questions, modes: defaultModes(p.minutes), label: !f.label || PRESETS.some((x) => x.label === f.label) ? p.label : f.label }));
                }}
              >
                {PRESETS.map((p) => (
                  <option key={p.minutes} value={p.minutes}>
                    {p.label}: {p.minutes} min, {p.questions} questions
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="label">Max uses</span>
              <input type="number" min="1" value={form.maxUses} onChange={set('maxUses')} placeholder="Unlimited" />
            </label>
            <label>
              <span className="label">Expires</span>
              <input type="date" value={form.expiresAt} onChange={set('expiresAt')} />
            </label>
            <label>
              <span className="label">Custom code</span>
              <input value={form.code} onChange={set('code')} placeholder="Generated" style={{ textTransform: 'uppercase' }} />
            </label>
            <fieldset className="create-modes">
              <legend className="label">Interviewer modes this code allows</legend>
              {MODES.map(([id, name]) => (
                <label key={id} className="check">
                  <input
                    type="checkbox"
                    checked={form.modes.includes(id)}
                    onChange={(e) => setForm((f) => ({ ...f, modes: e.target.checked ? [...f.modes, id] : f.modes.filter((m) => m !== id) }))}
                  />
                  {name}
                  {id === 'video' && <span className="note"> (uses Anam minutes)</span>}
                </label>
              ))}
            </fieldset>
            <button className="btn-ribbon" disabled={busy || form.modes.length === 0}>
              Create code
            </button>
          </form>

          <div style={{ overflowX: 'auto' }}>
            <table className="codes">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Label</th>
                  <th>Terms</th>
                  <th>Used</th>
                  <th>Last used</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {!data && (
                  <tr>
                    <td colSpan={7} className="empty">
                      Loading…
                    </td>
                  </tr>
                )}
                {data?.codes.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">
                      No codes yet. Create one above.
                    </td>
                  </tr>
                )}
                {data?.codes.map((c) => {
                  const [cls, word] = statusOf(c);
                  return (
                    <tr key={c.code} className={c.active ? '' : 'off'}>
                      <td>
                        <button className="btn-text code" style={{ textDecoration: 'none', fontSize: '0.95rem', color: 'var(--ink)' }} onClick={() => copy(c.code)} title="Copy code">
                          {c.code}
                        </button>
                        {copied === c.code && <span className="note" style={{ marginLeft: '0.5rem' }}>Copied</span>}
                      </td>
                      <td>{c.label || '–'}</td>
                      <td className="tnum">
                        {c.minutes} min, {c.questions} q<div className="note">{modeNames(c.modes)}</div>
                      </td>
                      <td className="tnum">
                        {c.uses}
                        {c.maxUses != null ? ` of ${c.maxUses}` : ''}
                      </td>
                      <td className="tnum">{date(c.lastUsedAt)}</td>
                      <td>
                        <span className={`status ${cls}`}>{word}</span>
                        {c.expiresAt && <div className="note">Until {date(c.expiresAt)}</div>}
                      </td>
                      <td>
                        <div className="row-acts">
                          <button className="btn-text" disabled={busy} onClick={() => act(() => api.update(c.code, { active: !c.active }))}>
                            {c.active ? 'Switch off' : 'Switch on'}
                          </button>
                          <button
                            className="btn-text"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Delete ${c.code}? Anyone holding it can no longer start an interview. This cannot be undone.`)) act(() => api.remove(c.code));
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <aside style={{ display: 'grid', gap: '2rem', justifyItems: 'start' }}>
          <Stamp rim="· IN AN INTERVIEW RIGHT NOW · LIVE ·" center={data ? data.live : '–'} sub={data ? `OF ${data.capacity}` : ''} size={170} label={`${data?.live ?? 0} live interviews`} />
          <table className="ledger">
            <tbody>
              <tr>
                <td>Interviews started</td>
                <td className="v">{st?.totalInterviews ?? '–'}</td>
              </tr>
              <tr>
                <td>Reached a report</td>
                <td className="v">{st?.completedInterviews ?? '–'}</td>
              </tr>
              <tr>
                <td>Counting since</td>
                <td className="v">{date(st?.firstAt)}</td>
              </tr>
            </tbody>
          </table>
          <section style={{ width: '100%' }}>
            <h2 className="tab-head">Video interviewer (Anam)</h2>
            {!data?.anamKeys?.length ? (
              <p className="empty">No Anam keys set. Interviews run voice-only.</p>
            ) : (
              <table className="ledger">
                <tbody>
                  {data.anamKeys.map((k) => (
                    <tr key={k.id}>
                      <td>
                        {k.label}
                        <div className="note" style={{ margin: 0 }}>
                          {k.exhausted ? 'Skipped: the avatar failed to join twice' : `${k.usedMinutes} of ${k.allowance} min used this month`}
                        </div>
                      </td>
                      <td className="v">
                        {k.exhausted ? 'Off' : `${k.minutesLeft} min left`}
                        <div className="row-acts">
                          <button className="btn-text" disabled={busy} onClick={() => window.confirm(`Reset the minute count for ${k.label}? Do this only if that account really has its minutes back.`) && act(() => api.resetAnam(k.id))}>
                            Reset
                          </button>
                          {k.source === 'admin' && (
                            <button className="btn-text" disabled={busy} onClick={() => window.confirm(`Remove ${k.label}? Interviews stop using it. Its key is deleted from the server.`) && act(() => api.removeAnam(k.id))}>
                              Remove
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="note">Video on these accounts is a 90-second, one-question trial. Each trial uses the first account with enough minutes left, then the next. Visitors who bring their own Anam key get a full interview on their own minutes.</p>
            {data?.anamKeys?.length > 0 && <TrialAvatar current={data.trialAvatar} busy={busy} act={act} api={api} />}
            <form
              className="anam-add"
              aria-label="Add an Anam account"
              onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  await api.addAnam({ ...anamForm, minutes: Number(anamForm.minutes) });
                  setAnamForm({ label: '', apiKey: '', avatarId: '', minutes: 30 });
                });
              }}
            >
              <h3>Add an Anam account</h3>
              <label>
                <span className="label">Name</span>
                <input value={anamForm.label} onChange={(e) => setAnamForm((f) => ({ ...f, label: e.target.value }))} placeholder="Second account" />
              </label>
              <label>
                <span className="label">API key</span>
                <input type="password" autoComplete="off" value={anamForm.apiKey} onChange={(e) => setAnamForm((f) => ({ ...f, apiKey: e.target.value }))} required />
              </label>
              <label>
                <span className="label">Avatar ID</span>
                <input value={anamForm.avatarId} onChange={(e) => setAnamForm((f) => ({ ...f, avatarId: e.target.value }))} placeholder="From Anam Lab, this account" required />
              </label>
              <label>
                <span className="label">Minutes per month</span>
                <input type="number" min="1" value={anamForm.minutes} onChange={(e) => setAnamForm((f) => ({ ...f, minutes: Number(e.target.value) }))} required />
              </label>
              <button className="btn-ribbon" disabled={busy}>
                Add account
              </button>
              <p className="note">The key is saved on the server only. It is never shown again, here or anywhere else.</p>
            </form>
          </section>
          <section style={{ width: '100%' }}>
            <h2 className="tab-head">In the room now</h2>
            {!data?.active.length ? (
              <p className="empty">Nobody is interviewing.</p>
            ) : (
              <ul className="jd-ledger" style={{ margin: 0 }}>
                {data.active.map((s) => (
                  <li key={s.id} style={{ gridTemplateColumns: '1fr auto' }}>
                    <span>
                      {s.candidate || 'Someone'}, {s.role}
                      <span className="note" style={{ display: 'block', margin: 0 }}>
                        {s.code} · {mmss(s.secondsLeft)} left
                      </span>
                    </span>
                    <button className="btn-line danger" disabled={busy} onClick={() => window.confirm('Stop this interview now? The candidate is disconnected.') && act(() => api.stop(s.id))}>
                      <Icon name="stop" />
                      Stop
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
