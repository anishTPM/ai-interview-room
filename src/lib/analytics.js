// Page analytics with PostHog, kept light and cookieless:
// - loaded after the page is up, in its own file, using the slim build that never fetches extra scripts;
// - cookieless mode: nothing is stored in cookies or local storage, so no consent banner is needed;
// - page views only: no autocapture, session recording, surveys, heatmaps or feature flags.
// A small "still here" event every two minutes lets the home page count people on the site right now.

const HEARTBEAT_MS = 2 * 60 * 1000;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** @typedef {{ key: string, host: string }} AnalyticsConfig */

/**
 * Start analytics once the page has loaded. Does nothing without settings, on a local machine, or on the admin page.
 * @param {AnalyticsConfig | null | undefined} settings from /api/config
 */
export function startAnalytics(settings) {
  if (!settings?.key || !settings.host) return;
  if (LOCAL_HOSTS.includes(window.location.hostname) || window.location.pathname.startsWith('/admin')) return;
  const begin = () => {
    load(settings).catch((e) => console.warn('[analytics] PostHog did not start:', e?.message || e));
  };
  if (document.readyState === 'complete') setTimeout(begin, 0);
  else window.addEventListener('load', begin, { once: true });
}

/** @param {AnalyticsConfig} settings */
async function load(settings) {
  const { default: posthog } = await import('posthog-js/dist/module.slim.no-external');
  posthog.init(settings.key, {
    api_host: settings.host,
    cookieless_mode: 'always',
    person_profiles: 'never',
    capture_pageview: 'history_change',
    capture_pageleave: false,
    autocapture: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    capture_performance: false,
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') posthog.capture('still_here');
  }, HEARTBEAT_MS);
}
