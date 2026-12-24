import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AreaWeather, FORGET, FRESH, RETRY, RETRY_EMPTY, USABLE } from '../src/area.js';
import { areaOf, fetchArea } from '../src/sources.js';

const T = Date.parse('2027-05-10T06:00:00Z');
const area = (query) => areaOf(new URLSearchParams(query));
const store = () => {
  const map = new Map();
  return { map, alarm: 0, get: async (k) => map.get(k), put: async (k, v) => void map.set(k, structuredClone(v)), setAlarm: async function (t) { this.alarm = t; }, deleteAll: async () => map.clear() };
};

test('positions are rounded to about 10 km, and nonsense is refused', () => {
  assert.equal(area('lat=59.3293&lon=18.0686').key, 'met_59.3_18.1');
  assert.equal(area('lat=-0.02&lon=0.01').key, 'met_0.0_0.0');
  assert.equal(area('lat=55.68&lon=12.57&cell=10km_617_72').key, 'dmi_10km_617_72_55.7_12.6');
  for (const bad of ['', 'lat=91&lon=0', 'lat=1', 'lat=abc&lon=1', 'lat=1e1&lon=1', 'lat=55.7&lon=12.6&cell=../x', 'lat=10&lon=12.6&cell=10km_617_72']) assert.equal(area(bad), null, bad);
});

test('one fetch serves everyone in the area for three hours', async () => {
  let calls = 0;
  const w = new AreaWeather(store(), async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return { body: `{"n":${calls}}` }; });
  const many = await Promise.all(Array.from({ length: 10 }, () => w.get({}, T)));
  assert.ok(many.every((a) => a.body === '{"n":1}'));
  await w.get({}, T + FRESH - 1);
  assert.equal(calls, 1);
  assert.equal((await w.get({}, T + FRESH)).body, '{"n":2}');
});

test('a restarted server reads what it saved', async () => {
  const s = store();
  await new AreaWeather(s, async () => ({ body: '{"a":1}' })).get({}, T);
  assert.equal(s.alarm, T + FORGET);
  const again = new AreaWeather(s, async () => { throw new Error('should not fetch'); });
  assert.deepEqual(await again.get({}, T + 1000), { at: T, body: '{"a":1}' });
  await again.cleanUp();
  assert.equal(s.map.size, 0);
});

test('during an outage the last weather is used for a day, and the service is left in peace', async () => {
  let down = false, calls = 0;
  const w = new AreaWeather(store(), async () => { calls++; if (down) throw new Error('503'); return { body: '{}' }; });
  await w.get({}, T);
  down = true;
  assert.equal((await w.get({}, T + FRESH)).at, T);
  await w.get({}, T + FRESH + 1000);
  assert.equal(calls, 2);
  await w.get({}, T + FRESH + RETRY);
  assert.equal(calls, 3);
  await assert.rejects(w.get({}, T + USABLE));
});

test('MET Norway: says who asks, waits for Expires, and keeps the old answer on 304', async () => {
  const seen = [];
  const expires = new Date(T + 5 * 3600e3).toUTCString();
  const get = async (url, o) => {
    seen.push({ url, h: o.headers });
    return o.headers['If-Modified-Since'] ? new Response(null, { status: 304, headers: { expires } })
      : new Response('{"properties":{"timeseries":[]}}', { headers: { expires, 'last-modified': 'Mon, 10 May 2027 05:30:00 GMT' } });
  };
  const w = new AreaWeather(store(), (a, b, n) => fetchArea(a, b, n, get));
  const stockholm = area('lat=59.33&lon=18.07');
  const first = await w.get(stockholm, T);
  assert.equal(JSON.parse(first.body).source, 'met');
  assert.equal(seen[0].url, 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=59.3&lon=18.1');
  assert.match(seen[0].h['User-Agent'], /srath\.dk/);
  await w.get(stockholm, T + 4 * 3600e3);
  assert.equal(seen.length, 1);
  const later = await w.get(stockholm, T + 6 * 3600e3);
  assert.equal(seen[1].h['If-Modified-Since'], 'Mon, 10 May 2027 05:30:00 GMT');
  assert.deepEqual(later, { at: T + 6 * 3600e3, body: first.body });
});

test('DMI: three measured series and the forecast in one answer, and an error page is an error', async () => {
  const urls = [];
  const get = async (url) => { urls.push(new URL(url)); return new Response(url.includes('forecastedr') ? '{"domain":{}}' : `{"features":["${new URL(url).searchParams.get('parameterId')}"]}`); };
  const cph = area('lat=55.68&lon=12.57&cell=10km_617_72');
  const answer = JSON.parse((await fetchArea(cph, null, T, get)).body);
  assert.deepEqual(answer.climate.min_temp, { features: ['min_temp'] });
  assert.deepEqual(Object.keys(answer.climate), ['acc_precip', 'pot_evaporation_makkink', 'min_temp']);
  assert.deepEqual(answer.forecast, { domain: {} });
  assert.equal(urls[0].searchParams.get('coords'), 'POINT(12.6 55.7)');
  assert.equal(urls[1].searchParams.get('datetime'), '2027-04-25T00:00:00Z/..');
  await assert.rejects(fetchArea(cph, null, T, async () => new Response('<html>busy</html>')));
  await assert.rejects(fetchArea(cph, null, T, async () => new Response('{}', { status: 429 }), async () => {}));
});

test('a question DMI fails to answer is asked again, but not a wrong one', async () => {
  const cph = area('lat=55.68&lon=12.57&cell=10km_617_72');
  const asked = {}, pauses = [];
  const flaky = async (url) => {
    const key = new URL(url).searchParams.get('parameterId') ?? 'forecast';
    asked[key] = (asked[key] ?? 0) + 1;
    if (key === 'min_temp' && asked[key] === 1) return new Response('busy', { status: 502 });
    if (key === 'forecast' && asked[key] < 3) throw new Error('connection lost');
    return new Response('{}');
  };
  assert.equal(JSON.parse((await fetchArea(cph, null, T, flaky, async (ms) => void pauses.push(ms))).body).source, 'dmi');
  assert.deepEqual(asked, { forecast: 3, acc_precip: 1, pot_evaporation_makkink: 1, min_temp: 2 });
  assert.deepEqual(pauses.sort(), [1000, 1000, 2000]);
  let calls = 0;
  await assert.rejects(fetchArea(cph, null, T, async () => { calls++; return new Response('{}', { status: 400 }); }, async () => {}));
  assert.equal(calls, 4);
});

test('an area with no weather yet is tried again after seconds, not ten minutes', async () => {
  let calls = 0;
  const w = new AreaWeather(store(), async () => { if (++calls === 1) throw new Error('502'); return { body: '{}' }; });
  await assert.rejects(w.get({}, T));
  await assert.rejects(w.get({}, T + RETRY_EMPTY - 1));
  assert.equal(calls, 1);
  assert.equal((await w.get({}, T + RETRY_EMPTY)).body, '{}');
});
