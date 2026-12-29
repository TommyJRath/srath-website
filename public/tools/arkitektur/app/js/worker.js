// Runs simulations away from the page, so the page never freezes.
import { Simulation, simulate } from './engine.js';
import { check } from './health.js';

let sim = null, speed = 1, running = false, timer = 0, lastReal = 0, sentSeconds = 0, lag = false;
const TICK = 50, SLICE = 20000;      // ms between updates; events between looks at the clock

function tick() {
  timer = 0;
  if (!sim || !running) return;
  const start = performance.now(), passed = Math.min(250, start - lastReal);
  lastReal = start;
  const target = speed === 0 ? sim.end : sim.now + passed * speed;   // speed 0: as fast as possible
  lag = false;
  while (!sim.run(target, SLICE)) if (performance.now() - start > 40) { lag = speed !== 0; break; }
  post();
  if (sim.over) { running = false; self.postMessage({ is: 'done', summary: sim.summary() }); return; }
  timer = setTimeout(tick, Math.max(0, TICK - (performance.now() - start)));
}
function post() {
  const fresh = sim.timeline(sentSeconds);
  sentSeconds += fresh.length;
  self.postMessage({ is: 'frame', snap: sim.snapshot(), recent: sim.recent(), fresh, lag, running });
}
function go() { if (sim && !sim.over) { running = true; lastReal = performance.now(); if (!timer) tick(); } }

const does = {
  start(m) { clearTimeout(timer); timer = 0; sim = new Simulation(m.design, m.scenario); speed = m.speed; sentSeconds = 0; go(); },
  pause() { running = false; clearTimeout(timer); timer = 0; if (sim) self.postMessage({ is: 'paused', summary: sim.summary() }); },
  resume() { go(); },
  speed(m) { speed = m.speed; },
  update(m) { sim?.update(m.design, m.traffic); },
  power(m) { if (sim) { sim.setDown(m.id, m.off); if (!running) post(); } },
  fault(m) { sim?.fault(m.fault); },
  summary() { if (sim) self.postMessage({ is: 'summary', summary: sim.summary() }); },
  stop() { running = false; clearTimeout(timer); timer = 0; sim = null; },
  health(m) { self.postMessage({ is: 'health', report: check(m.design, m.goal, (done, total) => self.postMessage({ is: 'progress', done, total })) }); },
  // Several designs, each with the same seeds, one after another.
  batch(m) {
    const total = m.designs.length * m.seeds.length; let done = 0;
    const results = m.designs.map((d) => ({ name: d.name, runs: m.seeds.map((seed) => {
      const { summary } = simulate(d.design, { ...d.scenario, seed });
      delete summary.traces;
      self.postMessage({ is: 'progress', done: ++done, total });
      return summary;
    }) }));
    self.postMessage({ is: 'batch', results });
  },
};
self.onmessage = (e) => { try { does[e.data.do]?.(e.data); } catch (err) { running = false; self.postMessage({ is: 'error', message: String(err && err.message || err) }); } };
