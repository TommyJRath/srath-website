// How the traffic from Clients changes during a run. Used by the engine, the review and the little curve in the panel.
//
// Two kinds of shape:
//   by the clock   waves and bursts: they repeat, however long the run is
//   by the run     points along the whole run: [how far, times the usual traffic]. p is the setting "Highest point"
const S = (peak, points) => ({ peak, points });
export const STRETCHED = {
  spike:       S(5, (p) => [[0, 1], [0.4, 1], [0.42, p], [0.6, p], [0.8, 1], [1, 1]]),
  daily:       S(2, (p) => [[0, 0.3], [0.17, 0.15], [0.33, 1], [0.5, (1 + p) / 2], [0.62, 1], [0.82, p], [1, 0.4]]),
  // Quiet before, everyone in when it opens, a long day, and the last chance in the evening.
  blackfriday: S(8, (p) => [[0, 1], [0.15, 1], [0.24, Math.max(1, p * 0.3)], [0.26, p], [0.4, p * 0.55], [0.62, p * 0.45], [0.8, p * 0.75], [0.95, p * 0.3], [1, 1]]),
};

/** How many times the usual traffic there is, some seconds into a run of a given length. */
export function factor(pattern, seconds, length, peak = 1) {
  if (pattern === 'ramp') return Math.min(1, seconds / (length * 0.8));
  if (pattern === 'wave') return 1 + 0.6 * Math.sin(seconds * 2 * Math.PI / 30);
  if (pattern === 'bursts') return seconds % 20 < 4 ? 3 : 0.5;
  if (!Object.hasOwn(STRETCHED, pattern)) return 1;
  const at = Math.min(1, Math.max(0, seconds / length)), list = STRETCHED[pattern].points(peak);
  const i = Math.max(1, list.findIndex(([u]) => u >= at)), [u0, a] = list[i - 1], [u1, b] = list[i];
  return a + (b - a) * (at - u0) / (u1 - u0);
}

/** The traffic over a whole run, in times the usual. A queue evens out the peaks, so this is what its readers must keep up with. */
export function average(params) {
  if (!Object.hasOwn(STRETCHED, params.pattern)) return 1;
  return STRETCHED[params.pattern].points(params.peak).reduce((sum, [u, v], i, l) => (i ? sum + (u - l[i - 1][0]) * (v + l[i - 1][1]) / 2 : 0), 0);
}

/** The highest the traffic gets, in times the usual. */
export const highest = (params) => (params.pattern === 'wave' ? 1.6 : params.pattern === 'bursts' ? 3 : Object.hasOwn(STRETCHED, params.pattern) ? Math.max(...STRETCHED[params.pattern].points(params.peak).map((p) => p[1])) : 1);
