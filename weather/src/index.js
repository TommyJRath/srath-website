/*
 * The weather for Regnorm's gardens (com.srath.regnorm).
 *
 *   GET /v1/weather?lat=55.7&lon=12.6&cell=10km_617_72   Denmark: DMI's measured days and forecast
 *   GET /v1/weather?lat=59.3&lon=18.1                     elsewhere: MET Norway's forecast
 *
 * DMI and MET Norway ask apps not to fetch from them while nobody uses the app. So the phones ask
 * here, and this Worker asks them: at most every three hours for an area of about 10 km, however
 * many gardens are in it. Nothing about who is asking is kept, only the area's weather, and that
 * is deleted when no one has asked for it for three days.
 */
import { DurableObject } from 'cloudflare:workers';
import { areaOf, fetchArea } from './sources.js';
import { AreaWeather } from './area.js';

export class Area extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.weather = new AreaWeather(ctx.storage, fetchArea);
  }

  get(area) {
    return this.weather.get(area, Date.now());
  }

  alarm() {
    return this.weather.cleanUp(Date.now());
  }
}

const text = (message, status, headers = {}) => new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...headers } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return text('Only GET', 405);
    if (url.pathname === '/') return text('Regnorm weather. Data from DMI and MET Norway (CC BY 4.0).', 200);
    if (url.pathname !== '/v1/weather') return text('Not found', 404);

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (env.LIMITER && !(await env.LIMITER.limit({ key: ip })).success) return text('Too many requests', 429, { 'Retry-After': '60' });

    const area = areaOf(url.searchParams);
    if (!area) return text('Bad position', 400);
    try {
      const weather = await env.AREAS.get(env.AREAS.idFromName(area.key)).get(area);
      return new Response(weather.body, {
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=600', 'X-Fetched-At': new Date(weather.at).toISOString() },
      });
    } catch {
      return text('The weather service did not answer', 502);
    }
  },
};
