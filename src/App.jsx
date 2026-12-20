import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { startAnalytics } from './lib/analytics.js';
import { clear, goTo, load, save } from './lib/persist.js';
import Landing from './components/Landing.jsx';
import Room from './components/Room.jsx';
import Report from './components/Report.jsx';

const Admin = lazy(() => import('./components/Admin.jsx'));

function Notice({ children }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '2rem', textAlign: 'center' }}>
      <div>{children}</div>
    </div>
  );
}

export default function App() {
  const [cfg, setCfg] = useState(null);
  const [err, setErr] = useState('');
  const [session, setSession] = useState(() => load().room || null);
  const [result, setResult] = useState(() => load().result || null);
  const isAdmin = window.location.pathname.replace(/\/$/, '') === '/admin';

  useEffect(() => {
    if (isAdmin) return;
    api
      .config()
      .then((c) => {
        setCfg(c);
        startAnalytics(c.analytics);
      })
      .catch(() => setErr('The interview server is not reachable right now. Try again in a minute.'));
  }, [isAdmin]);

  // The address bar follows the top-level view; Landing manages its own steps.
  useEffect(() => {
    if (isAdmin) return;
    if (result) goTo('/report', false);
    else if (session) goTo('/room', false);
  }, [isAdmin, result, session]);

  // Back from the report starts over; Back during the interview is ignored (the call keeps running).
  useEffect(() => {
    if (isAdmin) return;
    const onPop = () => {
      if (result) {
        clear();
        setResult(null);
        setSession(null);
        goTo('/', false);
      } else if (session) goTo('/room');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isAdmin, result, session]);

  if (isAdmin)
    return (
      <Suspense fallback={<Notice>Loading…</Notice>}>
        <Admin />
      </Suspense>
    );
  if (err)
    return (
      <Notice>
        <h1 className="display" style={{ fontSize: '2.6rem', marginBottom: '1rem' }}>
          Server not reachable
        </h1>
        <p className="muted">{err}</p>
      </Notice>
    );
  if (!cfg)
    return (
      <Notice>
        <p className="italic">Loading…</p>
      </Notice>
    );
  const home = () => {
    clear();
    setResult(null);
    setSession(null);
    goTo('/');
  };
  const enterRoom = (s) => {
    // The visitor's own Anam key is never saved in the browser: a refresh rejoins on the server without it.
    const video = s.video?.mode === 'own' ? { mode: 'own', avatarId: s.video.avatarId, avatarName: s.video.avatarName } : s.video;
    save({ room: { ...s, video } });
    setSession(s);
  };
  const showReport = (r) => {
    save({ result: r, room: null, roomState: null });
    setResult(r);
  };
  if (result) return <Report data={result} onRestart={home} owner={cfg?.owner} />;
  if (session) return <Room cfg={cfg} session={session} onEnd={showReport} onExit={home} />;
  return <Landing cfg={cfg} onReady={enterRoom} />;
}
