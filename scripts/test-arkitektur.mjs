// Tests for the architecture simulator's model and engine. Run with: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
const at = '../public/tools/arkitektur/app/js/';
const { emptyDesign, makeNode, makeEdge, normalise, connectProblem, autoLayout, NODE_W, NODE_H } = await import(at + 'model.js');
const { Simulation, simulate } = await import(at + 'engine.js');
const { EXAMPLES } = await import(at + 'examples.js');
const { review, suggestFaults } = await import(at + 'review.js');
const { toMermaid, toDocument, toJSON } = await import(at + 'export.js');

function build(nodes, edges, scenario = {}) {
  const d = emptyDesign();
  for (const [id, type, params] of nodes) d.nodes.push(makeNode(d, type, 0, 0, { id, name: id, params }));
  for (const [from, to, params] of edges) d.edges.push(makeEdge(d, from, to, params));
  Object.assign(d.scenario, scenario);
  return d;
}
const near = (got, want, off, what) => assert.ok(Math.abs(got - want) <= want * off, `${what}: ${got}, expected about ${want}`);
const example = (id) => EXAMPLES.find((e) => e.id === id).make();

test('waiting times agree with queueing theory (M/D/1)', () => {
  // One place, 10 ms of work, 80 requests a second: waiting is ρS / 2(1 − ρ) = 20 ms on average.
  const d = build([['c', 'client', { rps: 80 }], ['s', 'service', { latency: 10, jitter: 0, instances: 1, concurrency: 1, queue: 1e6 }]], [['c', 's', { network: 0, timeout: 0 }]], { duration: 600 });
  const { summary } = simulate(d);
  near(summary.avg, 30, 0.05, 'average'); near(summary.nodes.s.use, 0.8, 0.03, 'busy');
});
test('throughput limits hold, and nothing is lost', () => {
  const d = build([['c', 'client', { rps: 200 }], ['s', 'service', { latency: 5, throughput: 100, instances: 1, queue: 50 }]], [['c', 's']]);
  const { summary: s } = simulate(d);
  near(s.ok / 60, 100, 0.03, 'answered per second'); assert.equal(s.sent, s.ok + s.failed + s.open); assert.equal(Object.values(s.reasons).reduce((a, b) => a + b, 0), s.failed);
});
test('the same seed gives the same run, also in small steps', () => {
  const d = example('shop'), a = simulate(d), b = simulate(d), c = simulate(d, { ...d.scenario, seed: 2 });
  assert.deepEqual(a.summary, b.summary); assert.notEqual(a.summary.sent, c.summary.sent);
  const s = new Simulation(d); for (let t = 0; t <= 60000; t += 137) s.run(t); s.run(60000);
  assert.equal(s.summary().sent, a.summary.sent); assert.equal(s.summary().p99, a.summary.p99);
});
test('changing one component leaves the traffic alone', () => {
  const d = example('three-tier'), before = simulate(d).summary.sent; d.nodes.find((n) => n.id === 'db').params.latency = 5;
  assert.equal(simulate(d).summary.sent, before);
});
test('a queue keeps messages while its worker is down, and hands each on once', () => {
  const d = build([['c', 'client', { rps: 50 }], ['q', 'queue'], ['w', 'worker', { latency: 20, instances: 4 }]], [['c', 'q'], ['q', 'w', { timeout: 0 }]], { faults: [{ node: 'w', kind: 'down', at: 20, duration: 10 }] });
  const { summary: s } = simulate(d);
  assert.equal(s.failed, 0); assert.ok(s.nodes.q.mostWait > 400); assert.ok(s.nodes.q.waitNow < 5); near(s.nodes.q.done, s.sent, 0.01, 'handled');
});
test('messages that keep failing become dead letters', () => {
  const d = build([['c', 'client', { rps: 10 }], ['q', 'queue', { attempts: 3 }], ['w', 'worker', { failure: 100, latency: 1 }]], [['c', 'q'], ['q', 'w', { backoff: 10 }]]);
  const { summary: s } = simulate(d); near(s.nodes.q.dead, s.sent, 0.02, 'dead letters'); near(s.nodes.w.in, 3 * s.sent, 0.02, 'attempts');
});
test('retries add load, a circuit breaker takes it away', () => {
  const make = (p) => simulate(build([['c', 'client', { rps: 100 }], ['a', 'service', { instances: 5 }], ['x', 'external', { latency: 50, failure: 0 }]], [['c', 'a', { timeout: 0 }], ['a', 'x', { timeout: 200, ...p }]], { faults: [{ node: 'x', kind: 'hang', at: 20, duration: 20 }] })).summary.edges['a-x'].sent;
  const plain = make({}), retry = make({ retries: 3 }), cut = make({ retries: 3, breaker: 'on' }); assert.ok(retry > plain * 1.5); assert.ok(cut < plain);
});
test('a full component that only waits is not called the bottleneck', () => {
  const d = example('microservices'); d.scenario.faults = [{ node: 'provider', kind: 'slow', at: 20, duration: 20, amount: 20 }];
  assert.equal(simulate(d).summary.bottleneck.id, 'provider');
});
test('what the examples promise is true', () => {
  const T = example('three-tier'), up = { ...T.scenario, traffic: 3 }, one = simulate(T, up).summary; T.nodes.find((n) => n.id === 'backend').params.instances = 6;
  assert.ok(one.availability < 0.8); assert.ok(simulate(T, up).summary.availability < one.availability);
  T.nodes.find((n) => n.id === 'backend').params.instances = 2; T.nodes.find((n) => n.id === 'db').params.instances = 2; assert.ok(simulate(T, up).summary.availability > 0.99);
  const H = example('ha'), slow = (h) => { H.nodes.find((n) => n.id === 'write').params.health = h; return simulate(H, { ...H.scenario, faults: [{ node: 'primary', kind: 'hang', at: 20, duration: 20 }] }).summary.avg; }; assert.ok(slow(20) > slow(1) * 1.5);
  const E = simulate(example('events'), { ...example('events').scenario, faults: [{ node: 'mail', kind: 'down', at: 10, duration: 20 }] }).summary; assert.equal(E.failed, 0);
});
test('every example is valid, runs, and survives a trip through a file', () => {
  for (const e of EXAMPLES) {
    const d = e.make(), r = normalise(JSON.parse(toJSON(d))); assert.deepEqual(r.problems, []); assert.deepEqual(r.design, d);
    assert.ok(simulate(d).summary.availability > 0.99, e.id); assert.ok(toMermaid(d).startsWith('flowchart')); assert.ok(toDocument(d).includes('estimates')); review(d); assert.ok(suggestFaults(d).length > 2);
  }
});
test('tidying up never puts components or boundaries on top of each other', () => {
  for (const e of EXAMPLES) {
    const d = autoLayout(e.make());
    d.nodes.forEach((a, i) => d.nodes.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) >= NODE_W || Math.abs(a.y - b.y) >= NODE_H, `${e.id}: ${a.name} and ${b.name}`)));
    d.groups.forEach((a, i) => d.groups.slice(i + 1).forEach((b) => assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, e.id)));
  }
});
test('files from elsewhere are cleaned', () => {
  assert.equal(normalise(null).design, null); assert.equal(normalise({}).design, null);
  const { design: d } = normalise({ nodes: [{ id: '"><script>', type: '__proto__', params: { latency: 'x', instances: -5 } }, { id: 'c', type: 'client' }], edges: [{ from: 'c', to: '"><script>' }, { from: '"><script>', to: 'c' }], scenario: { duration: 1e9 } });
  assert.equal(d.nodes[0].type, 'service'); assert.match(d.nodes[0].id, /^[a-z0-9-]+$/); assert.equal(d.nodes[0].params.instances, 1); assert.equal(d.edges.length, 1); assert.equal(d.scenario.duration, 600);
});
test('circles are refused', () => {
  const d = build([['a', 'service'], ['b', 'service'], ['c', 'service']], [['a', 'b'], ['b', 'c']]); assert.match(connectProblem(d, 'c', 'a'), /circle/); assert.equal(connectProblem(d, 'a', 'c'), '');
});

test('the drawings on project pages hang together', async () => {
  const { ARCHITECTURES } = await import(at + 'architectures.js');
  const { TYPES } = await import(at + 'components.js');
  for (const [name, a] of Object.entries(ARCHITECTURES)) {
    const parts = new Set(a.parts.map((p) => p[0])), lines = new Set(a.lines.map((l) => `${l[0]}>${l[1]}`)), groups = new Set((a.groups || []).map((g) => g[0]));
    for (const p of a.parts) { assert.ok(TYPES[p[1]], `${name}: ${p[1]}`); assert.ok(!p[7] || groups.has(p[7]), `${name}: ${p[7]}`); }
    for (const l of a.lines) assert.ok(parts.has(l[0]) && parts.has(l[1]), `${name}: ${l[0]}>${l[1]}`);
    for (const [title, , shown, moving] of a.tour) { for (const p of shown) assert.ok(parts.has(p), `${name}, ${title}: ${p}`); for (const m of moving) assert.ok(lines.has(m.replace('<', '')), `${name}, ${title}: ${m}`); }
  }
});

test('a drawing survives a trip through a link, and a broken link is refused', async () => {
  const { toLink, fromHash } = await import(at + 'share.js');
  const { clone } = await import(at + 'model.js');
  for (const e of EXAMPLES) {
    const d = clone(e.make()); for (const o of [...d.nodes, ...d.groups]) for (const k of ['x', 'y', 'w', 'h']) if (k in o) o[k] = Math.round(o[k]);
    d.scenario.faults = [suggestFaults(d)[0].fault]; const link = await toLink(d, null); assert.ok(link.length < 2000, e.id);
    const { design, problems } = await fromHash(new URL(link).hash); assert.deepEqual(problems, []); assert.deepEqual(design, normalise(d).design);
    assert.deepEqual(simulate(design).summary, simulate(d).summary); assert.equal((await fromHash(new URL(link).hash.slice(0, -40))).design, null);
  }
  for (const h of ['#d=1', '#d=1%%%', '#d=2abc', '#d=1' + 'A'.repeat(300000)]) assert.equal((await fromHash(h)).design, null);
  // Something small that unpacks to something huge.
  const { deflateRawSync } = await import('node:zlib'); assert.equal((await fromHash('#d=1' + deflateRawSync(Buffer.alloc(2e7, 32)).toString('base64url'))).design, null);
});
// One old link, kept as it was: it must open for ever.
test('links made in December 2026 still open', async () => {
  const { fromHash } = await import(at + 'share.js');
  const { design } = await fromHash('#d=1hZLPjtsgEMZfpfrOHLxJ2614iR4q9VLtYYLHDjUG7zCksaK8-wqc1lK10p4Y5u_vG7jhwpJ9irBPBpFmhsX30H8KPk4wiEk5w6KZfTV_3eB7WFx89pokw0DXpZa54Dkq_rX5uWdcYb92But2jJLKsjVdSGjOsDfIkmGfu-pSZYmwOAVy0yC-p7WmMk2w3wwkFfVxhEXm18LRMe5388DK57TsSJnl4h3vTD-28BX2ePgAKJBydCvs8Wjw21co2M-dgY9ZKbq6jIOBS9EVkS31S2egZ0llPC9FYTuD18KFYZ-6zmAgH4pw87-r4sWA-_Gx5kHS_N-i065wB51T37Su0VWhrH-STO091c-cKsehq-OFVXxt3hmcyE1pGB5gWYWUxxUWfF1S5KieAgxOwjRV4ajJBvlM8leNoxBym5MW9SlSgEVMm4y20qrjxSA7jiQ-VdjM3Leavghp-3j1BVRoGLxrkYFK0FZ6N7iQeIqP6xs'); assert.equal(design.name, 'Old link'); assert.deepEqual(design.nodes.map((n) => [n.name, n.params.rps ?? n.params.latency]), [['Visitors', 70], ['Shop', 33]]); assert.equal(design.nodes[0].params.pattern, 'blackfriday'); assert.equal(design.edges.length, 1);
});
test('traffic shapes reach their highest point, and a queue is judged by the average', async () => {
  const { factor, highest, average, STRETCHED } = await import(at + 'traffic.js');
  for (const pattern of Object.keys(STRETCHED)) for (const peak of [1, STRETCHED[pattern].peak, 40]) {
    const f = Array.from({ length: 6001 }, (_, i) => factor(pattern, i / 100, 60, peak)); assert.ok(f.every((v) => v >= 0 && v <= highest({ pattern, peak }) + 1e-9));
    near(Math.max(...f), highest({ pattern, peak }), 0.02, `${pattern} top`); near(f.reduce((a, b) => a + b, 0) / f.length, average({ pattern, peak }), 0.02, `${pattern} average`);
    const { summary } = simulate(build([['c', 'client', { rps: 60, pattern, peak }], ['s', 'service', { latency: 1, instances: 40 }]], [['c', 's']], { duration: 60 })); near(summary.sent, 3600 * average({ pattern, peak }), 0.06, `${pattern} sent`);
  }
  const at8 = { rps: 100, pattern: 'blackfriday', peak: 8 }, W = { latency: 100, instances: 5, concurrency: 10 }, full = (d) => review(d).some((x) => /can’t keep up/.test(x.title));
  assert.ok(full(build([['c', 'client', at8], ['w', 'service', W]], [['c', 'w']]))); assert.ok(!full(build([['c', 'client', at8], ['q', 'queue'], ['w', 'worker', W]], [['c', 'q'], ['q', 'w']])));
  const shop = example('three-tier'), up = (pattern, peak) => { Object.assign(shop.nodes[0].params, { pattern, peak }); return simulate(shop).summary.availability; };
  assert.ok(up('steady', 5) > 0.99); assert.ok(up('blackfriday', 8) < 0.9);
});
test('the health check finds what matters, and what it suggests really helps', async () => {
  const { check, change, tests, when, quietLoss, story } = await import(at + 'health.js'); const { toHealth } = await import(at + 'export.js');
  const by = (r, title) => r.results.find((x) => x.title === title);
  const H = check(example('ha'), 0.99); assert.ok(by(H, 'Primary goes down').ok); assert.ok(!by(H, 'Every instance of API goes down').ok); assert.match(by(H, 'Replica 1 goes down').idea, /health check notices/);
  const S = example('shop'); S.scenario.duration = 18; const s = check(S, 0.99), cache = by(s, 'Product cache goes down'); assert.ok(!cache.ok); assert.ok(cache.fix.after > 0.99);
  const again = check(change(S, cache.fix.set), 0.99); assert.ok(by(again, 'Product cache loses 1 of 2 instances').ok); assert.equal(S.nodes.find((n) => n.id === 'pcache').params.instances, 1);
  assert.ok(s.results.every((r, i, l) => !i || l[i - 1].ok <= r.ok));
  const E = example('events'); E.scenario.duration = 40; const e = check(E, 0.99), mail = by(e, 'Email provider is away'); assert.ok(mail.ok && quietLoss(mail)); assert.match(story(E, mail, e.normal), /given up/);
  assert.ok(toHealth(E, e).includes('Email provider is away')); assert.deepEqual(check(E, 0.99), e);
  // Nothing to break, and parts no request ever reaches.
  assert.equal(check(emptyDesign(), 0.99).results.length, 0); assert.equal(tests(build([['c', 'client'], ['a', 'service'], ['alone', 'service']], [['c', 'a']])).some((t) => t.node === 'alone'), false);
  const long = example('ha'); long.scenario.duration = 600; assert.equal(when(long).length, 120); assert.equal(normalise({ nodes: [], scenario: { goal: 400 } }).design.scenario.goal, 100);
});
