import { useEffect, useState } from 'react';
import { api } from './api.js';

/** Live and total interview counts from the server, refreshed every 10 s while the tab is visible. */
export function useStats() {
  const [stats, setStats] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => document.visibilityState === 'visible' && api.stats().then((s) => alive && setStats(s)).catch(() => {});
    load();
    const id = setInterval(load, 10000);
    document.addEventListener('visibilitychange', load);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);
  return stats;
}
