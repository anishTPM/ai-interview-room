// Page analytics with PostHog, kept light and cookieless:
// - loaded after the page is up, in its own file, using the slim build that never fetches extra scripts;
// - cookieless mode: nothing is stored in cookies or local storage, so no consent banner is needed;
// - page views and uncaught errors only: no autocapture, session recording, surveys, heatmaps or feature flags.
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

/** The loaded PostHog client; stays null until it has started (and forever on a local machine or the admin page). */
let client = null;

/**
 * Record a product event. Safe to call at any time: does nothing until analytics has started, and never throws.
 * Events are anonymous (the app has no accounts), so properties must never hold names, résumé or job text.
 * @param {string} event
 * @param {Record<string, unknown>} [properties]
 */
export function track(event, properties) {
  try {
    client?.capture(event, properties);
  } catch {}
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
  // Error tracking: the slim no-external build ships without the exception autocapture extension,
  // so uncaught errors and unhandled promise rejections are forwarded here, in this one place.
  window.addEventListener('error', (event) => {
    posthog.captureException(event.error || new Error(event.message || 'Uncaught error'), {
      $exception_source: 'window.onerror',
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    posthog.captureException(reason instanceof Error ? reason : new Error(String(reason)), {
      $exception_source: 'window.onunhandledrejection',
    });
  });
  client = posthog;
  setInterval(() => {
    if (document.visibilityState === 'visible') posthog.capture('still_here');
  }, HEARTBEAT_MS);
}
