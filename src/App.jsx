import { lazy, Suspense, useEffect, useState } from 'react';
import { api } from './lib/api.js';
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
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const isAdmin = window.location.pathname.replace(/\/$/, '') === '/admin';

  useEffect(() => {
    if (isAdmin) return;
    api
      .config()
      .then(setCfg)
      .catch(() => setErr('The interview server is not reachable right now. Try again in a minute.'));
  }, [isAdmin]);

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
    setResult(null);
    setSession(null);
  };
  if (result) return <Report data={result} onRestart={home} owner={cfg?.owner} />;
  if (session) return <Room cfg={cfg} session={session} onEnd={setResult} onExit={home} />;
  return <Landing cfg={cfg} onReady={setSession} />;
}
