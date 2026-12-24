/*
 * Where the weather comes from: DMI's open data in Denmark, MET Norway elsewhere (both CC BY 4.0).
 * The answers are passed on as they are; the app reads them the same way as when it asks directly.
 */

const CLIMATE = 'https://opendataapi.dmi.dk/v2/climateData/collections/10kmGridValue/items';
const FORECAST = 'https://opendataapi.dmi.dk/v1/forecastedr/collections/harmonie_dini_sf/position';
const MET = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
// MET Norway asks every caller to say who it is and how to reach them.
const USER_AGENT = 'Regnorm-weather/1 (+https://srath.dk)';
const PARAMETERS = ['acc_precip', 'pot_evaporation_makkink', 'min_temp'];

/** The same box as the app's GardenLocation.isInDenmark, widened by the rounding to one decimal. */
const inDenmark = (lat, lon) => lat >= 54.45 && lat <= 57.85 && lon >= 7.95 && lon <= 15.35;

/**
 * The area a request is about, or null when it isn't a proper one. Positions are rounded to one
 * decimal, about 10 km, whatever the caller sent. With DMI's grid square it is a Danish garden.
 */
export function areaOf(params) {
  const number = (name, max) => {
    const text = params.get(name) ?? '';
    if (!/^-?\d{1,3}(\.\d{1,6})?$/.test(text)) return null;
    const value = Math.round(Number(text) * 10) / 10 + 0; // + 0 turns -0 into 0
    return Math.abs(value) <= max ? value : null;
  };
  const lat = number('lat', 90);
  const lon = number('lon', 180);
  if (lat === null || lon === null) return null;
  const cell = params.get('cell');
  if (cell === null) return { lat, lon, cell: null, key: `met_${lat.toFixed(1)}_${lon.toFixed(1)}` };
  if (!/^10km_6\d\d_\d\d$/.test(cell) || !inDenmark(lat, lon)) return null;
  return { lat, lon, cell, key: `dmi_${cell}_${lat.toFixed(1)}_${lon.toFixed(1)}` };
}

/** Fetches an area's weather: { body, lastModified, expires }, or null when it hasn't changed since [before]. */
export async function fetchArea(area, before, now, get = fetch, pause = wait) {
  const patient = patiently(get, pause);
  return area.cell ? fetchDmi(area, now, patient) : fetchMet(area, before, patient);
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * [get], tried up to three times. DMI now and then fails to answer one of the four questions, and is
 * fine again a second later. An answer that says the question itself is wrong isn't asked again.
 */
function patiently(get, pause) {
  return async (url, options) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await get(url, options);
        if (attempt === 3 || !(response.status === 429 || response.status >= 500)) return response;
      } catch (error) {
        if (attempt === 3) throw error;
      }
      await pause(attempt * 1000);
    }
  };
}

async function json(response) {
  if (!response.ok) throw new Error(`${new URL(response.url || 'https://unknown').host} answered ${response.status}`);
  const text = await response.text();
  // Put together as text below, so a page with an error message must not slip in.
  JSON.parse(text);
  return text;
}

async function fetchDmi(area, now, get) {
  // The app shows 14 days; one more covers the difference between Danish time and UTC.
  const since = new Date(now - 15 * 86400e3).toISOString().slice(0, 10) + 'T00:00:00Z';
  const options = { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT } };
  const climate = PARAMETERS.map((p) => `${CLIMATE}?${new URLSearchParams({ cellId: area.cell, parameterId: p, timeResolution: 'day', datetime: `${since}/..`, limit: '40' })}`);
  const forecast = `${FORECAST}?${new URLSearchParams({ coords: `POINT(${area.lon} ${area.lat})`, crs: 'crs84', 'parameter-name': 'temperature-2m,total-precipitation,global-radiation-flux' })}`;
  const [coming, ...measured] = await Promise.all([forecast, ...climate].map((url) => get(url, options).then(json)));
  return { body: `{"source":"dmi","climate":{${PARAMETERS.map((p, i) => `"${p}":${measured[i]}`).join(',')}},"forecast":${coming}}` };
}

async function fetchMet(area, before, get) {
  const headers = { Accept: 'application/json', 'User-Agent': USER_AGENT };
  if (before?.lastModified) headers['If-Modified-Since'] = before.lastModified;
  const response = await get(`${MET}?lat=${area.lat}&lon=${area.lon}`, { headers });
  const expires = Date.parse(response.headers.get('expires') ?? '') || 0;
  if (response.status === 304) return { body: null, lastModified: before.lastModified, expires };
  const text = await json(response);
  return { body: `{"source":"met","met":${text}}`, lastModified: response.headers.get('last-modified'), expires };
}
