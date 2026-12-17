// PostHog Logs (optional): a dedicated OpenTelemetry logger that sends only the lines written through `appLog`.
// The app's own console output is not exported. To send more, route it through appLog.
// Without POSTHOG_KEY nothing is sent. A PostHog problem never touches the interview site: lines are batched
// in the background, and delivery is only waited on at shutdown.
import { LoggerProvider, BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';

const key = (process.env.POSTHOG_KEY || '').trim();
const host = ((process.env.POSTHOG_HOST || '').trim() || 'https://us.i.posthog.com').replace(/\/+$/, '');

if (!key && process.env.NODE_ENV !== 'production') {
  console.warn('[logs] POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_KEY is configured');
}

/** @type {LoggerProvider | null} */
let provider = null;
/** @type {import('@opentelemetry/api-logs').Logger | null} */
let logger = null;
if (key.startsWith('phc_')) {
  try {
    provider = new LoggerProvider({
      resource: resourceFromAttributes({ 'service.name': 'ai-interview-room' }),
      processors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({ url: `${host}/i/v1/logs`, headers: { Authorization: `Bearer ${key}` } }),
        }),
      ],
    });
    // The logger comes from this provider, not the global logs API, which can stay a no-op.
    logger = provider.getLogger('ai-interview-room');
  } catch (e) {
    console.warn('[logs] PostHog log export is off:', e.message);
  }
}

/** @param {string} severityText @param {number} severityNumber */
const emitter = (severityText, severityNumber) =>
  /** @param {string} body @param {Record<string, string | number | boolean>} [attributes] */
  (body, attributes = {}) => {
    try {
      logger?.emit({ severityText, severityNumber, body, attributes });
    } catch {}
  };

/** Log lines this app sends to PostHog. Keep attributes free of secrets, names, résumé and job text. */
export const appLog = {
  info: emitter('INFO', 9),
  warn: emitter('WARN', 13),
  error: emitter('ERROR', 17),
};

/** Send what is still queued, waiting at most `timeoutMs`. Never throws. */
export async function flushLogs(timeoutMs = 2000) {
  if (!provider) return;
  try {
    await Promise.race([provider.shutdown(), new Promise((resolve) => setTimeout(resolve, timeoutMs).unref())]);
  } catch {}
}

// Flush once on shutdown, then let the signal take its normal course.
if (provider) {
  for (const signal of /** @type {const} */ (['SIGTERM', 'SIGINT'])) {
    process.once(signal, () => {
      flushLogs().finally(() => process.kill(process.pid, signal));
    });
  }
}
