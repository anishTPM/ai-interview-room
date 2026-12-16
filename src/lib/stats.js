// Small number helpers shared by the report page and the PDF.

/** @param {number[]} values @returns {number} rounded mean, 0 for an empty list */
export const average = (values) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0);

/** @param {number[]} values @returns {number} the middle value (upper middle for even counts), 0 for an empty list */
export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * The call figures shown on the report page and in the PDF.
 * @param {{ mode: string, stats: Array<{ rtt?: number, agentAudioDelay?: number, avatarFps?: number }>, latencies: number[] }} call
 * @returns {Array<[label: string, value: string]>}
 */
export function callFigures({ mode, stats, latencies }) {
  const live = mode === 'live' && stats.length > 0;
  const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
  return [
    ['Median response', latencies.length ? seconds(median(latencies)) : '–'],
    ['Slowest turn', latencies.length ? seconds(Math.max(...latencies)) : '–'],
    ['Round trip', live ? `${average(stats.map((s) => s.rtt || 0))} ms` : '–'],
    ['Audio delay', live ? `${average(stats.map((s) => s.agentAudioDelay || 0))} ms` : '–'],
    ['Avatar frame rate', live ? `${average(stats.map((s) => s.avatarFps || 0))} fps` : '–'],
  ];
}
