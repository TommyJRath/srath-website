const HOUR = 3600e3;
/** How long an area's weather is used before asking again. */
export const FRESH = 3 * HOUR;
/** Older weather still helps when DMI or MET Norway is down, but not after a day. */
export const USABLE = 24 * HOUR;
/** An area nobody has asked for in this long is deleted. */
export const FORGET = 72 * HOUR;
/** After a failure, wait this long before trying again, so an outage isn't made worse. */
export const RETRY = 10 * 60e3;
/** With no weather at all to give, try again sooner. */
export const RETRY_EMPTY = 20e3;

/** One area's weather, kept in [storage] and fetched with [fetchArea] when it is too old. */
export class AreaWeather {
  constructor(storage, fetchArea) {
    this.storage = storage;
    this.fetchArea = fetchArea;
    this.saved = undefined;
    this.running = null;
    this.failedAt = 0;
  }

  /** { at, body }: when it was fetched, and the JSON text. Throws when there is nothing to give. */
  async get(area, now) {
    this.saved ??= (await this.storage.get('weather')) ?? null;
    if (this.saved && now < Math.max(this.saved.at + FRESH, this.saved.expires ?? 0)) return this.answer();
    if (now - this.failedAt >= (this.saved && now - this.saved.at < USABLE ? RETRY : RETRY_EMPTY)) {
      // Phones that ask at the same time wait for the same fetch.
      this.running ??= this.refresh(area, now).finally(() => { this.running = null; });
      try { await this.running; } catch { this.failedAt = now; }
    }
    if (this.saved && now - this.saved.at < USABLE) return this.answer();
    throw new Error('no weather');
  }

  answer() {
    return { at: this.saved.at, body: this.saved.body };
  }

  async refresh(area, now) {
    const got = await this.fetchArea(area, this.saved, now);
    this.saved = { at: now, body: got.body ?? this.saved.body, lastModified: got.lastModified ?? null, expires: got.expires ?? 0 };
    await this.storage.put('weather', this.saved);
    // Pushed on by every refresh, so it only rings when nobody has asked for a while.
    await this.storage.setAlarm(now + FORGET);
  }

  async cleanUp() {
    this.saved = undefined;
    await this.storage.deleteAll();
  }
}
