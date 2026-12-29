// The component library. Everything the editor, the simulator, the reviewer and the assistant know
// about a kind of component is defined here. To add a kind, call define() with an entry like the ones below.
//
//   behaviour  how the engine treats it:
//                source   sends requests in from outside
//                cron     starts a batch of jobs on a timer
//                service  does work, then calls everything it has a line to
//                cache    answers hits itself, passes misses on along its lines
//                broker   accepts messages, answers at once, hands them on when a receiver has room
//   category   groups it in the library and picks its colour
//   params     which settings it has, with the values a new one starts with
//   icon       path data on a 24 x 24 grid, drawn as strokes

export const PARAMS = {
  rps:         { label: 'Requests per second', min: 0, max: 20000, def: 50, help: 'The usual number. They arrive at random, as real visitors do.' },
  pattern:     { label: 'Traffic shape', options: { steady: 'Steady', ramp: 'Climbs to full', wave: 'Waves, 30 s apart', bursts: 'Bursts of 3×', spike: 'A sudden spike', daily: 'One day, with peaks', blackfriday: 'Black Friday' }, def: 'steady' },
  peak:        { label: 'Highest point', unit: '×', min: 1, max: 100, def: 5, help: 'Times the usual traffic.' },
  every:       { label: 'Runs every', unit: 's', min: 0.5, max: 3600, def: 10 },
  burst:       { label: 'Jobs per run', min: 1, max: 100000, int: true, def: 50 },
  latency:     { label: 'Processing time', unit: 'ms', min: 0, max: 600000, def: 20, help: 'Its own work for one request, without waiting for others.' },
  jitter:      { label: 'Variation', unit: '%', min: 0, max: 300, def: 40, help: 'How much the processing time varies from one request to the next.' },
  instances:   { label: 'Instances', min: 1, max: 500, int: true, def: 1 },
  concurrency: { label: 'Concurrent requests', per: 'per instance', min: 1, max: 100000, int: true, def: 50, help: 'A request keeps its place while it waits for other components to answer.' },
  throughput:  { label: 'Maximum throughput', unit: 'req/s', per: 'per instance', min: 0, max: 1000000, def: 0, help: '0 means no limit other than concurrent requests.' },
  queue:       { label: 'Waiting line', min: 0, max: 10000000, int: true, def: 100, help: 'Requests that may wait for a free place. More than that are turned away.' },
  capacity:    { label: 'Queue capacity', unit: 'messages', min: 1, max: 10000000, int: true, def: 10000, help: 'When it is full, new messages are turned away.' },
  attempts:    { label: 'Delivery attempts', min: 1, max: 100, int: true, def: 5, help: 'After this many failures a message goes to the dead letters.' },
  failure:     { label: 'Failure probability', unit: '%', min: 0, max: 100, def: 0 },
  hitRate:     { label: 'Cache hit rate', unit: '%', min: 0, max: 100, def: 80 },
  routing:     { label: 'Calls its connections', options: { sequence: 'One after another', parallel: 'All at once', one: 'One of them, in turn', weighted: 'One of them, by share', failover: 'The first that answers' }, def: 'sequence' },
  health:      { label: 'Health check notices after', unit: 's', min: 0, max: 600, def: 5, help: 'How long it keeps sending requests to a component that is down.' },
};

export const EDGE_PARAMS = {
  mode:     { label: 'Communication', options: { sync: 'Waits for the answer', async: 'Sends and moves on' }, def: 'sync' },
  network:  { label: 'Network delay', unit: 'ms', per: 'each way', min: 0, max: 60000, def: 1 },
  timeout:  { label: 'Timeout', unit: 'ms', min: 0, max: 600000, def: 2000, help: '0 means it waits for ever.' },
  retries:  { label: 'Retries', min: 0, max: 20, int: true, def: 0, help: 'Extra attempts after the first one fails.' },
  backoff:  { label: 'Pause before a retry', unit: 'ms', min: 0, max: 600000, def: 100 },
  strategy: { label: 'Pause grows', options: { fixed: 'No, always the same', exponential: 'Doubles each time, with some randomness' }, def: 'exponential' },
  breaker:  { label: 'Circuit breaker', options: { off: 'Off', on: 'On: stops calling for 5 s when half the calls fail' }, def: 'off' },
  share:    { label: 'Share of requests', unit: '%', min: 0, max: 100, def: 100, help: 'How many of the requests use this connection.' },
  calls:    { label: 'Calls per request', min: 1, max: 100, int: true, def: 1 },
  optional: { label: 'If it fails', options: { no: 'The request fails', yes: 'The request goes on without it' }, def: 'no' },
};

export const CATEGORIES = {
  source:    { label: 'Traffic' },
  compute:   { label: 'Services' },
  routing:   { label: 'Routing' },
  data:      { label: 'Data' },
  messaging: { label: 'Messaging' },
  external:  { label: 'Outside' },
};

export const TYPES = {};

export function define(type, spec) {
  const params = {};
  for (const [key, value] of Object.entries(spec.params)) {
    if (!PARAMS[key]) throw new Error(`${type}: unknown setting ${key}`);
    params[key] = value ?? PARAMS[key].def;
  }
  TYPES[type] = { type, ...spec, params };
}

const SERVICE = { latency: 20, jitter: 40, instances: 2, concurrency: 50, throughput: 0, queue: 100, failure: 0, routing: 'sequence' };
const STORE = { latency: 5, jitter: 50, instances: 1, concurrency: 50, throughput: 0, queue: 200, failure: 0 };

define('client', { label: 'Clients', category: 'source', behaviour: 'source', about: 'People or systems that send requests',
  params: { rps: 50, pattern: 'steady', peak: 5, routing: 'sequence' }, icon: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.500 3.500-7 8-7s8 2.500 8 7' });
define('cron', { label: 'Scheduled job', category: 'source', behaviour: 'cron', about: 'Starts a batch of work on a timer',
  params: { every: 10, burst: 50, routing: 'sequence' }, icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2.500' });

define('webapp', { label: 'Web application', category: 'compute', behaviour: 'service', about: 'Serves pages and calls services',
  params: { ...SERVICE, latency: 15, concurrency: 100 }, icon: 'M3 5h18v14H3zM3 9h18M6 7h.01M8.500 7h.01' });
define('service', { label: 'Service', category: 'compute', behaviour: 'service', about: 'A backend service or microservice',
  params: SERVICE, icon: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500' });
define('worker', { label: 'Background worker', category: 'compute', behaviour: 'service', about: 'Takes messages from a queue',
  params: { ...SERVICE, latency: 100, concurrency: 10, queue: 0 }, icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M5.600 18.400l2.200-2.200M16.200 7.800l2.200-2.200' });

define('gateway', { label: 'API gateway', category: 'routing', behaviour: 'service', about: 'One front door for many services',
  params: { ...SERVICE, latency: 3, concurrency: 1000, queue: 1000, routing: 'weighted', health: 5 }, icon: 'M5 21V8l7-5 7 5v13M9 21v-8h6v8' });
define('lb', { label: 'Load balancer', category: 'routing', behaviour: 'service', about: 'Shares requests between copies',
  params: { ...SERVICE, latency: 1, concurrency: 5000, queue: 5000, routing: 'one', health: 5 }, icon: 'M3 12h6M9 12l6-6h6M9 12h12M9 12l6 6h6' });

define('sql', { label: 'SQL database', category: 'data', behaviour: 'service', about: 'Relational database, few connections',
  params: { ...STORE, latency: 8, concurrency: 40 }, icon: 'M4 6c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3zM4 6v12c0 1.700 3.600 3 8 3s8-1.300 8-3V6M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3' });
define('nosql', { label: 'NoSQL database', category: 'data', behaviour: 'service', about: 'Document or key-value database',
  params: { ...STORE, latency: 4, instances: 3, concurrency: 100 }, icon: 'M8 4c-2.500 0-2.500 1.500-2.500 4S5 12 3 12c2 0 2.500 1.500 2.500 4S5.500 20 8 20M16 4c2.500 0 2.500 1.500 2.500 4s.5 4 2.500 4c-2 0-2.500 1.500-2.500 4s0 4-2.500 4M10 12h.01M14 12h.01' });
define('cache', { label: 'Cache', category: 'data', behaviour: 'cache', about: 'Answers hits, passes misses on',
  params: { hitRate: 80, latency: 1, jitter: 30, instances: 1, concurrency: 1000, throughput: 0, queue: 1000, failure: 0 }, icon: 'M13 2L5 13.500h6L10 22l9-12h-6.500z' });
define('storage', { label: 'File storage', category: 'data', behaviour: 'service', about: 'Files, images and other objects',
  params: { ...STORE, latency: 40, concurrency: 1000 }, icon: 'M3 6h6l2 2.500h10V19H3z' });

define('queue', { label: 'Message queue', category: 'messaging', behaviour: 'broker', about: 'Each message goes to one receiver',
  params: { latency: 2, jitter: 30, capacity: 10000, attempts: 5, throughput: 0 }, icon: 'M3 7h4v10H3zM10 7h4v10h-4zM17 7h4v10h-4z' });
define('broker', { label: 'Event broker', category: 'messaging', behaviour: 'broker', fanout: true, about: 'Every receiver gets a copy',
  params: { latency: 3, jitter: 30, capacity: 100000, attempts: 5, throughput: 0 }, icon: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7.800 16.200a6 6 0 0 1 0-8.400M16.200 7.800a6 6 0 0 1 0 8.400M5 19a10 10 0 0 1 0-14M19 5a10 10 0 0 1 0 14' });

define('external', { label: 'External API', category: 'external', behaviour: 'service', about: 'Someone else runs it',
  params: { latency: 200, jitter: 60, throughput: 0, failure: 0.5, instances: 1, concurrency: 1000, queue: 0 }, icon: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.500 2.500 3.800 5.500 3.800 9s-1.300 6.500-3.800 9c-2.500-2.500-3.800-5.500-3.800-9S9.500 5.500 12 3z' });

/** Kinds of trouble a run can include. "amount" is only used where it has a label. */
export const FAULTS = {
  down:      { label: 'Goes down', about: 'Refuses every request' },
  hang:      { label: 'Stops answering', about: 'Accepts requests, never replies' },
  slow:      { label: 'Gets slow', about: 'Processing takes longer', amount: { label: 'Times slower', def: 10, min: 1, max: 1000 } },
  errors:    { label: 'Returns errors', about: 'Some requests fail', amount: { label: 'Failing, %', def: 30, min: 0, max: 100 } },
  instances: { label: 'Loses instances', about: 'Some copies disappear', amount: { label: 'Instances lost', def: 1, min: 1, max: 500 } },
  coldcache: { label: 'Cache is emptied', about: 'Every lookup misses' },
  surge:     { label: 'Traffic jumps', about: 'More requests than usual', amount: { label: 'Times the traffic', def: 3, min: 0, max: 100 } },
};

/** Which faults make sense for a kind of component. */
export function faultsFor(type) {
  const t = TYPES[type];
  if (!t) return [];
  if (t.behaviour === 'source' || t.behaviour === 'cron') return ['surge'];
  if (t.behaviour === 'broker') return ['down', 'slow'];
  return [...(t.behaviour === 'cache' ? ['coldcache'] : []), 'down', 'hang', 'slow', 'errors', 'instances'];
}
