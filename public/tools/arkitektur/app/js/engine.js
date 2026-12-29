// Discrete-event simulation engine. No DOM, no timers, no dates: the same design, scenario and seed give the
// same result every time. Time is in milliseconds. It runs in a Web Worker (worker.js) or directly in Node (tests).
//
// What it models
//   - Each component has instances x concurrent places. A request holds its place from the moment work starts until
//     it is answered, including the time it waits for other components. That is what makes failures spread.
//   - When every place is taken, requests wait in line; when the line is full, they are turned away.
//   - A caller that times out stops waiting, but the work it asked for carries on. Retries add to that load.
//   - A queue answers as soon as a message is stored, and hands it on only when a receiver has a free place.
// What it leaves out: data itself, network bandwidth, memory, garbage collection, start-up times and autoscaling.
import { TYPES } from './components.js';

const MAX_DEPTH = 40;
const MAX_EVENTS = 1500000;          // events waiting at once, before a run is stopped
const HEALTH_BURST = 100;            // ms of unused throughput that can be saved up
const BREAKER = { window: 10000, min: 20, open: 5000 };

// ---- Random numbers: every component has streams of its own, so changing one part leaves the others' luck alone.
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function random(seed, name) {
  let a = hash(seed + '|' + name);
  const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 5; i++) next();
  return next;
}

// ---- Response times go in a histogram with steps of 3%, so percentiles of any length of run take little memory.
const STEP = Math.log(1.03), BUCKETS = 560, FLOOR = 0.1;
const bucketOf = (ms) => (ms <= FLOOR ? 0 : Math.min(BUCKETS - 1, 1 + Math.floor(Math.log(ms / FLOOR) / STEP)));
const valueOf = (i) => (i === 0 ? FLOOR : FLOOR * Math.exp((i - 0.5) * STEP));
export function percentile(hists, p) {
  let total = 0;
  for (const h of hists) total += h.total;
  if (!total) return null;
  const goal = Math.ceil(total * p);
  let seen = 0;
  for (let i = 0; i < BUCKETS; i++) { for (const h of hists) seen += h.n[i]; if (seen >= goal) return valueOf(i); }
  return valueOf(BUCKETS - 1);
}
const newHist = () => ({ n: new Uint32Array(BUCKETS), total: 0 });
const record = (h, ms) => { h.n[bucketOf(ms)]++; h.total++; };

/** First in, first out, without moving everything on each take. */
class Line {
  constructor() { this.a = []; this.i = 0; }
  get length() { return this.a.length - this.i; }
  push(x) { this.a.push(x); }
  shift() { const x = this.a[this.i]; this.a[this.i++] = undefined; if (this.i > 1000 && this.i * 2 > this.a.length) { this.a = this.a.slice(this.i); this.i = 0; } return x; }
  clear() { const rest = this.a.slice(this.i); this.a = []; this.i = 0; return rest; }
}

/** Events in order of time, then of creation. */
class Heap {
  constructor() { this.h = []; this.seq = 0; }
  get size() { return this.h.length; }
  push(t, run) {
    const e = { t, s: this.seq++, run }, h = this.h;
    let i = h.length; h.push(e);
    while (i > 0) { const p = (i - 1) >> 1; if (h[p].t < t || (h[p].t === t && h[p].s < e.s)) break; h[i] = h[p]; i = p; }
    h[i] = e;
    return e;
  }
  pop() {
    const h = this.h, top = h[0], e = h.pop(), n = h.length;
    if (!n) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1; if (c >= n) break;
      if (c + 1 < n && (h[c + 1].t < h[c].t || (h[c + 1].t === h[c].t && h[c + 1].s < h[c].s))) c++;
      if (h[c].t > e.t || (h[c].t === e.t && h[c].s > e.s)) break;
      h[i] = h[c]; i = c;
    }
    h[i] = e;
    return top;
  }
}

export class Simulation {
  constructor(design, scenario = design.scenario) {
    this.seed = scenario.seed; this.end = scenario.duration * 1000; this.traffic = scenario.traffic;
    this.now = 0; this.events = new Heap(); this.count = 0; this.stopped = '';
    this.nodes = new Map(); this.edges = new Map();
    this.seconds = [];                // one entry per simulated second
    this.all = newHist(); this.sum = 0; this.ok = 0; this.failed = 0; this.sent = 0; this.reasons = {};
    this.traces = { slow: null, failed: null, typical: null }; this.nTraced = 0;
    for (const n of design.nodes) this.addNode(n);
    for (const e of design.edges) this.addEdge(e);
    for (const n of this.nodes.values()) if (n.kind === 'broker') n.lines = n.fanout ? n.out.map((e) => this.newLine([e])) : [this.newLine(n.out)];
    for (const n of this.nodes.values()) {
      if (n.kind === 'source') this.nextArrival(n);
      if (n.kind === 'cron') this.at(Math.min(1000, n.p.every * 1000), () => this.runJob(n));
    }
    for (const f of scenario.faults || []) this.at(f.at * 1000, () => this.fault(f));
    this.mark = { t: 0, sent: 0, ok: 0, failed: 0 };
    this.second();
  }

  addNode(n) {
    const t = TYPES[n.type];
    this.nodes.set(n.id, { id: n.id, name: n.name, kind: t.behaviour, fanout: !!t.fanout, p: { ...n.params }, out: [], feeds: [],
      down: false, hang: false, slow: 1, errors: 0, lost: 0, cold: false, surge: 1, downSince: 0,
      busy: 0, held: 0, reserved: 0, wait: new Line(), active: new Set(), stuck: [], nextStart: 0, wake: false, turn: 0, wakePace: false,
      rng: random(this.seed, n.id), arrivals: random(this.seed, 'arrivals ' + n.id), routes: random(this.seed, 'routes ' + n.id),
      // Totals for the run, and the same since the last snapshot and the last full second.
      tot: newCount(), snap: newCount(), sec: newCount(), hist: newHist(), last: 0 });
  }
  addEdge(e) {
    const from = this.nodes.get(e.from), to = this.nodes.get(e.to);
    const edge = { id: e.id, from, to, p: { ...e.params }, rng: random(this.seed, 'edge ' + e.id), tot: newFlow(), snap: newFlow(), breaker: { state: 'closed', until: 0, start: 0, n: 0, bad: 0 } };
    this.edges.set(e.id, edge); from.out.push(edge);
    if (from.kind === 'broker') to.feeds.push(from);
  }
  newLine(edges) { return { edges, msgs: new Line(), turn: 0, wake: false, nextStart: 0 }; }

  at(t, run) { this.events.push(t, run); }
  after(ms, run) { this.events.push(this.now + ms, run); }

  /** Changes settings while a run is going. Components and connections must be the same ones. */
  update(design, traffic) {
    if (traffic !== undefined) this.traffic = traffic;
    for (const n of design.nodes) { const s = this.nodes.get(n.id); if (s) { this.measure(s); s.p = { ...n.params }; this.next(s); if (s.kind === 'broker') this.dispatchAll(s); } }
    for (const e of design.edges) { const s = this.edges.get(e.id); if (s) s.p = { ...e.params }; }
  }

  // ---- Traffic
  rate(n) {
    const s = this.now / 1000, shape = n.p.pattern;
    const f = shape === 'ramp' ? Math.min(1, s / (this.end / 1000 * 0.8)) : shape === 'wave' ? 1 + 0.6 * Math.sin(s * 2 * Math.PI / 30) : shape === 'bursts' ? (s % 20 < 4 ? 3 : 0.5) : 1;
    return n.p.rps * f * n.surge * this.traffic;
  }
  nextArrival(n) {
    // Steps of at most 200 ms, so a change of traffic is noticed at once.
    const r = this.rate(n) / 1000, gap = r > 0 ? -Math.log(1 - n.arrivals()) / r : Infinity;
    if (gap > 200) this.after(200, () => this.nextArrival(n));
    else this.after(gap, () => { this.newRequest(n, true); this.nextArrival(n); });
  }
  runJob(n) {
    const jobs = Math.round(n.p.burst * n.surge);
    for (let i = 0; i < jobs; i++) this.newRequest(n, false);
    this.after(Math.max(100, n.p.every * 1000), () => this.runJob(n));
  }
  newRequest(n, counted) {
    const start = this.now, root = { counted, depth: 0, spans: null };
    n.tot.in++; n.snap.in++; n.sec.in++;
    if (counted) { this.sent++; this.sec.sent++; if (this.sent % 20 === 1) root.spans = [{ name: n.name, depth: 0, t0: start, t1: 0, ok: true }]; }
    this.plan(n, root, 0, (ok, why) => {
      const ms = this.now - start;
      if (ok) { n.tot.ok++; n.snap.ok++; } else { n.tot.bad++; n.snap.bad++; n.sec.bad++; }
      if (!counted) return;
      if (ok) { this.ok++; this.sec.ok++; } else { this.failed++; this.sec.failed++; this.reasons[why] = (this.reasons[why] || 0) + 1; }
      // Response times are of answered requests; a failure can be very quick or as slow as the timeout.
      if (ok) { record(this.all, ms); record(this.sec.hist, ms); this.sum += ms; this.sec.sum += ms; }
      if (root.spans) this.keepTrace(root, start, ms, ok, why);
    });
  }
  keepTrace(root, start, ms, ok, why) {
    root.spans[0].t1 = this.now; root.spans[0].ok = ok;
    const trace = { start, ms, ok, why: why || '', spans: root.spans.slice(0, 40).map((s) => ({ ...s, t0: s.t0 - start, t1: (s.t1 || this.now) - start })) };
    root.spans = null;
    const T = this.traces;
    if (!ok) T.failed = trace;
    else { T.typical = trace; if (!T.slow || ms > T.slow.ms || start - T.slow.start > 15000) T.slow = trace; }
  }

  // ---- What a component calls to answer a request
  plan(n, root, depth, done) {
    const out = n.out;
    if (!out.length) return done(true);
    const how = n.p.routing || 'sequence';
    if (how === 'sequence' || how === 'parallel') {
      const jobs = [];
      for (const e of out) if (e.p.share >= 100 || e.rng() * 100 < e.p.share) for (let i = 0; i < e.p.calls; i++) jobs.push(e);
      if (!jobs.length) return done(true);
      if (how === 'parallel') {
        let left = jobs.length, over = false;
        for (const e of jobs) this.call(e, root, depth, (ok, why) => { left--; if (over) return; if (!ok) { over = true; done(false, why); } else if (!left) { over = true; done(true); } });
        return;
      }
      let i = 0;
      const step = (ok, why) => { if (!ok) return done(false, why); if (i === jobs.length) return done(true); this.call(jobs[i++], root, depth, step); };
      return step(true);
    }
    // Choose one. Components that the health check has found to be down are left out, unless all of them are.
    const healthy = out.filter((e) => !((e.to.down || e.to.hang) && this.now - e.to.downSince >= n.p.health * 1000));
    const choice = healthy.length ? healthy : out;
    if (how === 'failover') {
      let i = 0;
      const step = (ok, why) => { if (ok) return done(true); if (i === choice.length) return done(false, why); this.call(choice[i++], root, depth, step); };
      return step(false, 'down');
    }
    if (how === 'weighted') {
      let sum = 0; for (const e of choice) sum += e.p.share;
      let r = n.routes() * sum;
      for (const e of choice) { r -= e.p.share; if (r < 0) return this.call(e, root, depth, done); }
      return this.call(choice[choice.length - 1], root, depth, done);
    }
    this.call(choice[n.turn++ % choice.length], root, depth, done);
  }

  /** Uses a connection: timeout, retries, circuit breaker. done(ok, why) is called exactly once. */
  call(e, root, depth, done) {
    const finish = e.p.optional === 'yes' ? () => done(true) : done;
    if (depth > MAX_DEPTH) return finish(false, 'loop');
    if (e.p.mode === 'async' && e.to.kind !== 'broker') { this.attempt(e, { counted: false, spans: null }, depth, 0, () => {}); return done(true); }
    this.attempt(e, root, depth, 0, finish);
  }
  attempt(e, root, depth, tries, done) {
    if (e.p.breaker === 'on' && !this.breakerAllows(e)) { count(e, 'cut'); return this.after(0, () => done(false, 'breaker')); }
    count(e, 'sent'); if (tries) count(e, 'retry');
    let open = true;
    const span = root.spans && root.spans.length < 40 ? { name: e.to.name, depth: depth + 1, t0: this.now, t1: 0, ok: true, retry: tries } : null;
    if (span) root.spans.push(span);
    const settle = (ok, why) => {
      if (!open) return;
      open = false;
      if (span) { span.t1 = this.now; span.ok = ok; }
      count(e, ok ? 'ok' : 'bad');
      if (e.p.breaker === 'on') this.breakerNote(e, ok);
      if (ok) return done(true);
      if (tries < e.p.retries) {
        const base = e.p.strategy === 'exponential' ? e.p.backoff * 2 ** tries * (0.5 + e.rng()) : e.p.backoff;
        return this.after(base, () => this.attempt(e, root, depth, tries + 1, done));
      }
      done(false, why);
    };
    if (e.p.timeout > 0) this.after(e.p.timeout, () => { if (open) { count(e, 'timeout'); settle(false, 'timeout'); } });
    this.after(e.p.network, () => this.arrive(e.to, root, depth + 1, (ok, why) => this.after(e.p.network, () => settle(ok, why))));
  }
  breakerAllows(e) {
    const b = e.breaker;
    if (b.state === 'open') { if (this.now < b.until) return false; b.state = 'trial'; return true; }
    return b.state !== 'trial';       // one trial request at a time
  }
  breakerNote(e, ok) {
    const b = e.breaker;
    if (b.state === 'trial') { if (ok) Object.assign(b, { state: 'closed', start: this.now, n: 0, bad: 0 }); else Object.assign(b, { state: 'open', until: this.now + BREAKER.open }); return; }
    if (b.state === 'open') return;
    if (this.now - b.start > BREAKER.window) Object.assign(b, { start: this.now, n: 0, bad: 0 });
    b.n++; if (!ok) b.bad++;
    if (b.n >= BREAKER.min && b.bad * 2 >= b.n) Object.assign(b, { state: 'open', until: this.now + BREAKER.open });
  }

  // ---- Requests at a component
  places(n) { return Math.max(0, n.p.instances - n.lost) * n.p.concurrency; }
  pace(n) { return n.p.throughput > 0 ? n.p.throughput * (n.kind === 'broker' ? 1 : Math.max(0, n.p.instances - n.lost)) / 1000 : 0; }
  sample(n) {
    const cv = n.p.jitter / 100, mean = n.p.latency * n.slow;
    if (!cv || !mean) return mean;
    const s2 = Math.log(1 + cv * cv), z = Math.sqrt(-2 * Math.log(1 - n.rng())) * Math.cos(2 * Math.PI * n.rng());
    return mean * Math.exp(Math.sqrt(s2) * z - s2 / 2);
  }
  /** Adds up how full the component has been since last time. Called before anything changes. */
  measure(n) {
    const dt = this.now - n.last; if (dt <= 0) return;
    n.last = this.now;
    if (n.kind === 'source' || n.kind === 'cron') return;
    const slots = n.kind === 'broker' ? 0 : this.places(n), w = n.kind === 'broker' ? this.depthOf(n) : n.wait.length;
    const use = slots ? Math.min(1, n.busy / slots) : n.busy ? 1 : 0, held = slots ? Math.min(1, n.held / slots) : 0;
    for (const c of [n.tot, n.snap, n.sec]) { c.time += dt; c.use += use * dt; c.held += held * dt; c.wait += w * dt; if (w > c.most) c.most = w; if (n.down || n.hang) c.off += dt; }
  }
  depthOf(n) { let m = 0; for (const l of n.lines) if (l.msgs.length > m) m = l.msgs.length; return m; }

  arrive(n, root, depth, reply) {
    for (const c of [n.tot, n.snap, n.sec]) c.in++;
    if (n.down) return this.refuse(n, reply, 'down');
    if (n.hang) { n.stuck.push(reply); return; }
    const item = { root, depth, reply, t: this.now, over: false };
    if (n.kind === 'broker') return this.store(n, item);
    this.measure(n);
    if (!n.wait.length && n.busy < this.places(n) && this.paced(n)) this.start(n, item);
    else if (n.wait.length < n.p.queue || (this.pace(n) && n.wait.length < 1 && n.busy < this.places(n))) { n.wait.push(item); this.next(n); }
    else this.refuse(n, reply, 'overloaded');
  }
  refuse(n, reply, why) {
    for (const c of [n.tot, n.snap, n.sec]) c.bad++;
    if (why === 'overloaded') { n.tot.turned++; n.snap.turned++; }
    reply(false, why);
  }
  /** Is there throughput left for one more start right now? */
  paced(x, rate = this.pace(x)) { return !rate || Math.max(x.nextStart, this.now - HEALTH_BURST) <= this.now; }
  spend(x, rate) { if (rate) x.nextStart = Math.max(x.nextStart, this.now - HEALTH_BURST) + 1 / rate; }

  start(n, item) {
    this.measure(n);
    n.busy++; n.active.add(item); this.spend(n, this.pace(n));
    n.tot.started++; n.snap.started++; n.sec.started++;
    this.after(this.sample(n), () => {
      if (item.over) return;
      const bad = n.p.failure + n.errors;
      if (bad > 0 && n.rng() * 100 < bad) return this.finish(n, item, false, 'error');
      if (n.kind === 'cache') {
        const hit = !n.cold && n.rng() * 100 < n.p.hitRate;
        for (const c of [n.tot, n.snap, n.sec]) c[hit ? 'hit' : 'miss']++;
        if (hit) return this.finish(n, item, true);
      }
      if (!n.out.length) return this.finish(n, item, true);
      this.measure(n); n.held++; item.held = true;
      this.plan(n, item.root, item.depth, (ok, why) => { if (!item.over) this.finish(n, item, ok, why); });
    });
  }
  finish(n, item, ok, why) {
    this.measure(n);
    item.over = true; n.busy--; if (item.held) n.held--; n.active.delete(item);
    for (const c of [n.tot, n.snap, n.sec]) c[ok ? 'ok' : 'bad']++;
    record(n.hist, this.now - item.t);
    item.reply(ok, why);
    this.next(n);
  }
  next(n) {
    if (n.kind === 'broker' || n.kind === 'source' || n.kind === 'cron' || n.down || n.hang) return;
    while (n.wait.length && n.busy < this.places(n)) {
      if (!this.paced(n)) {
        if (!n.wake) { n.wake = true; this.at(n.nextStart, () => { n.wake = false; this.next(n); }); }
        return;
      }
      this.measure(n); this.start(n, n.wait.shift());
    }
    for (const b of n.feeds) this.dispatchAll(b);
  }

  // ---- Queues and event brokers
  store(n, item) {
    this.after(this.sample(n), () => {
      if (n.down) return this.refuse(n, item.reply, 'down');
      if (n.lines.some((l) => l.msgs.length >= n.p.capacity)) return this.refuse(n, item.reply, 'queue full');
      this.measure(n);
      for (const l of n.lines) l.msgs.push({ t: this.now, tries: 0, depth: item.depth });
      for (const c of [n.tot, n.snap, n.sec]) c.ok++;
      item.reply(true);
      this.dispatchAll(n);
    });
  }
  dispatchAll(n) { if (!n.down) for (const l of n.lines) this.dispatch(n, l); }
  hasRoom(t) {
    if (t.kind === 'broker') return !t.down;
    return !t.down && !t.hang && t.wait.length === 0 && t.busy + t.reserved < this.places(t);
  }
  dispatch(n, l) {
    const rate = this.pace(n);
    while (l.msgs.length && l.edges.length) {
      let e = null;
      for (let i = 0; i < l.edges.length; i++) { const c = l.edges[(l.turn + i) % l.edges.length]; if (this.hasRoom(c.to)) { e = c; l.turn = (l.turn + i + 1) % l.edges.length; break; } }
      if (!e) return;
      if (!this.paced(l, rate)) { if (!l.wake) { l.wake = true; this.at(l.nextStart, () => { l.wake = false; this.dispatch(n, l); }); } return; }
      this.measure(n); this.spend(l, rate);
      this.deliver(n, l, e, l.msgs.shift());
    }
  }
  deliver(n, l, e, m) {
    m.tries++; count(e, 'sent'); if (m.tries > 1) count(e, 'retry');
    e.to.reserved++;
    let open = true;
    const settle = (ok) => {
      if (!open) return; open = false;
      count(e, ok ? 'ok' : 'bad');
      if (ok) { n.tot.done++; n.snap.done++; n.sec.done++; n.tot.age += this.now - m.t; n.snap.age += this.now - m.t; record(n.hist, this.now - m.t); return; }
      if (m.tries >= n.p.attempts) { n.tot.dead++; n.snap.dead++; return; }
      this.after(Math.min(30000, e.p.backoff * 2 ** (m.tries - 1)), () => { this.measure(n); l.msgs.push(m); this.dispatchAll(n); });
    };
    if (e.p.timeout > 0) this.after(e.p.timeout, () => { if (open) { count(e, 'timeout'); settle(false); } });
    this.after(e.p.network, () => { e.to.reserved--; this.arrive(e.to, { counted: false, spans: null }, m.depth + 1, (ok) => this.after(e.p.network, () => settle(ok))); });
  }

  // ---- Failures and recovery
  fault(f) {
    const n = this.nodes.get(f.node); if (!n) return;
    const set = (on) => {
      this.measure(n);
      if (f.kind === 'down') this.setDown(n.id, on);
      else if (f.kind === 'hang') this.setDown(n.id, on, true);
      else if (f.kind === 'slow') n.slow = on ? f.amount : 1;
      else if (f.kind === 'errors') n.errors = on ? f.amount : 0;
      else if (f.kind === 'coldcache') n.cold = on;
      else if (f.kind === 'surge') n.surge = on ? f.amount : 1;
      else if (f.kind === 'instances') { n.lost = on ? Math.min(f.amount, n.p.instances) : 0; this.next(n); }
    };
    set(true);
    if (f.duration > 0) this.after(f.duration * 1000, () => set(false));
  }
  setDown(id, off, hang = false) {
    const n = this.nodes.get(id); if (!n) return;
    this.measure(n);
    if (off) {
      if (!n.down && !n.hang) n.downSince = this.now;
      if (hang) n.hang = true; else n.down = true;
      const lost = [...n.active, ...n.wait.clear()];
      n.active.clear(); n.busy = 0; n.held = 0;
      for (const item of lost) { item.over = true; if (hang) n.stuck.push(item.reply); else { n.tot.bad++; n.snap.bad++; n.sec.bad++; item.reply(false, 'down'); } }
    } else {
      n.down = false; n.hang = false;
      for (const reply of n.stuck.splice(0)) reply(false, 'down');
      this.next(n); if (n.kind === 'broker') this.dispatchAll(n);
      for (const b of n.feeds) this.dispatchAll(b);
    }
  }

  // ---- Running
  second() {
    if (this.sec) {
      const row = { sent: this.sec.sent, ok: this.sec.ok, failed: this.sec.failed, sum: this.sec.sum, hist: this.sec.hist, nodes: {} };
      for (const n of this.nodes.values()) { this.measure(n); row.nodes[n.id] = { use: this.useOf(n, n.sec), wait: n.sec.time ? n.sec.wait / n.sec.time : 0, hit: n.sec.hit, miss: n.sec.miss, off: n.sec.off > 0, bad: n.sec.bad }; n.sec = newCount(); }
      this.seconds.push(row);
    }
    this.sec = { sent: 0, ok: 0, failed: 0, sum: 0, hist: newHist() };
    if (this.now < this.end) this.after(1000, () => this.second());
  }
  /** Runs until a point in time, or until the work budget is used up. Returns true when it got there. */
  run(until, budget = Infinity) {
    until = Math.min(until, this.end);
    const h = this.events.h;
    while (h.length && h[0].t <= until && !this.stopped) {
      if (budget-- <= 0) return false;
      const e = this.events.pop();
      this.now = e.t; this.count++;
      e.run();
      if (h.length > MAX_EVENTS) this.stopped = 'Too much is waiting at once to simulate in a browser. Lower the traffic, or limit the waiting lines.';
    }
    if (!this.stopped) this.now = until;
    return true;
  }
  get over() { return this.now >= this.end || !!this.stopped; }

  // ---- Results
  useOf(n, c) {
    if (!c.time) return 0;
    const rate = this.pace(n);
    return Math.min(1, Math.max(c.use / c.time, rate ? c.started / (rate * c.time) : 0));
  }
  /** What happened since the last snapshot, small enough to send to the page many times a second. */
  snapshot() {
    const dt = this.now - this.mark.t, nodes = {}, edges = {};
    for (const n of this.nodes.values()) {
      this.measure(n); const c = n.snap;
      nodes[n.id] = { use: this.useOf(n, c), held: c.time ? c.held / c.time : 0, wait: n.kind === 'broker' ? this.depthOf(n) : n.wait.length, in: c.in, bad: c.bad, off: n.down || n.hang, ill: n.slow !== 1 || n.errors > 0 || n.lost > 0 || n.cold || n.surge !== 1, up: Math.max(0, (n.p.instances || 1) - n.lost), dead: n.tot.dead };
      n.snap = newCount();
    }
    for (const e of this.edges.values()) { edges[e.id] = { sent: e.snap.sent, ok: e.snap.ok, bad: e.snap.bad, retry: e.snap.retry, cut: e.breaker.state === 'open' && e.p.breaker === 'on' }; e.snap = newFlow(); }
    this.mark = { t: this.now };
    return { t: this.now, dt, nodes, edges, sent: this.sent, ok: this.ok, failed: this.failed, waiting: this.sent - this.ok - this.failed };
  }
  timeline(from = 0) {
    return this.seconds.slice(from).map((s) => ({ sent: s.sent, ok: s.ok, failed: s.failed, avg: s.ok ? s.sum / s.ok : null, p50: percentile([s.hist], 0.5), p95: percentile([s.hist], 0.95), p99: percentile([s.hist], 0.99), nodes: s.nodes }));
  }
  /** Response times over the last few seconds. */
  recent(k = 5) { const l = this.seconds.slice(-k), h = l.map((s) => s.hist), ok = l.reduce((a, s) => a + s.ok, 0), failed = l.reduce((a, s) => a + s.failed, 0);
    return { rps: l.length ? l.reduce((a, s) => a + s.sent, 0) / l.length : 0, avg: ok ? l.reduce((a, s) => a + s.sum, 0) / ok : null, p95: percentile(h, 0.95), p99: percentile(h, 0.99), good: ok + failed ? ok / (ok + failed) : null }; }

  summary() {
    const secs = this.now / 1000, nodes = {}, edges = {};
    for (const n of this.nodes.values()) {
      this.measure(n); const c = n.tot;
      const peak = Math.max(0, ...this.seconds.map((s) => s.nodes[n.id]?.use || 0));
      nodes[n.id] = { name: n.name, kind: n.kind, use: this.useOf(n, c), peak, held: c.time ? c.held / c.time : 0, wait: c.time ? c.wait / c.time : 0, mostWait: c.most, waitNow: n.kind === 'broker' ? this.depthOf(n) : n.wait.length,
        in: c.in, ok: c.ok, bad: c.bad, turned: c.turned, rps: secs ? c.in / secs : 0, hit: c.hit, miss: c.miss, up: c.time ? 1 - c.off / c.time : 1,
        p50: percentile([n.hist], 0.5), p95: percentile([n.hist], 0.95), done: c.done, dead: c.dead, age: c.done ? c.age / c.done : null };
    }
    for (const e of this.edges.values()) edges[e.id] = { from: e.from.id, to: e.to.id, ...e.tot };
    const hits = Object.values(nodes).reduce((s, n) => s + n.hit, 0), looks = hits + Object.values(nodes).reduce((s, n) => s + n.miss, 0);
    const finished = this.ok + this.failed;
    return { seconds: secs, sent: this.sent, ok: this.ok, failed: this.failed, open: this.sent - finished, availability: finished ? this.ok / finished : null,
      rps: secs ? this.sent / secs : 0, avg: this.ok ? this.sum / this.ok : null, p50: percentile([this.all], 0.5), p95: percentile([this.all], 0.95), p99: percentile([this.all], 0.99),
      hitRate: looks ? hits / looks : null, reasons: { ...this.reasons }, nodes, edges, traces: this.traces, bottleneck: findBottleneck(nodes, edges), events: this.count, stopped: this.stopped, seed: this.seed };
  }
}
const newCount = () => ({ time: 0, use: 0, held: 0, wait: 0, most: 0, off: 0, in: 0, ok: 0, bad: 0, turned: 0, started: 0, hit: 0, miss: 0, done: 0, dead: 0, age: 0 });
const newFlow = () => ({ sent: 0, ok: 0, bad: 0, retry: 0, timeout: 0, cut: 0 });
const count = (e, what) => { e.tot[what]++; e.snap[what]++; };

/**
 * The component that holds the others back. A full component that mostly waits for others is a victim, not the cause,
 * so the search follows its busiest slow connection until it finds the one that is full with work of its own.
 */
export function findBottleneck(nodes, edges) {
  const list = Object.entries(nodes).filter(([, n]) => n.kind !== 'source' && n.kind !== 'cron' && n.kind !== 'broker');
  if (!list.length) return null;
  const strain = (n) => n.peak + (n.turned ? 1 : 0) + Math.min(1, n.mostWait / 100) * 0.5;
  let [id, node] = list.reduce((a, b) => (strain(b[1]) > strain(a[1]) ? b : a));
  if (node.peak < 0.6 && !node.turned) return null;
  const path = [id];
  for (let i = 0; i < 20 && node.use > 0 && node.held > node.use * 0.5; i++) {
    let best = null;
    for (const e of Object.values(edges)) {
      const to = nodes[e.to];
      if (e.from !== id || !to || to.kind === 'broker' || path.includes(e.to)) continue;
      const time = e.sent * (to.p50 || 0);
      if (!best || time > best.time) best = { time, id: e.to };
    }
    if (!best || !best.time) break;
    id = best.id; node = nodes[id]; path.push(id);
  }
  return { id, via: path.slice(0, -1), full: node.peak };
}

/** Runs a scenario from start to end. */
export function simulate(design, scenario) {
  const s = new Simulation(design, scenario);
  s.run(s.end);
  return { summary: s.summary(), timeline: s.timeline() };
}
