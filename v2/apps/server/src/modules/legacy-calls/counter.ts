// Counts calls in memory and writes them as one upsert per route/method/day every interval, so a
// busy route costs one write per interval. Never throws into a request, never awaited by one;
// a failed write is logged at most once per minute and its counts are dropped (never counted twice).
import type { LegacyRoute } from "./routes-list.js";

/** the part of the Mongoose model the counter needs (a test passes a failing one) */
export interface CallStore { bulkWrite(ops: any[], opts: { ordered: false }): Promise<unknown> }
export interface CounterLog { warn(o: object, m: string): void }

/** YYYY-MM-DD of a moment in Europe/Berlin */
const BERLIN_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
export const berlinDay = (d: Date) => BERLIN_DAY.format(d);

interface Pending { entry: LegacyRoute; day: string; count: number; firstAt: Date; lastAt: Date }

export class CallCounter {
  private pending = new Map<string, Pending>();
  private lastErrorAt = 0;
  constructor(private store: CallStore, private log: CounterLog, private now: () => Date = () => new Date()) {}

  count(entry: LegacyRoute): void {
    try {
      const at = this.now(), day = berlinDay(at), key = `${entry.method} ${entry.route} ${day}`;
      const p = this.pending.get(key);
      if (p) { p.count++; p.lastAt = at; } else this.pending.set(key, { entry, day, count: 1, firstAt: at, lastAt: at });
    } catch (err) { this.failed(err, 1); }
  }

  async flush(): Promise<void> {
    if (!this.pending.size) return;
    const batch = [...this.pending.values()];
    this.pending = new Map();
    try {
      await this.store.bulkWrite(batch.map((p) => ({
        updateOne: {
          filter: { route: p.entry.route, method: p.entry.method, day: p.day },
          update: { $inc: { count: p.count }, $min: { firstAt: p.firstAt }, $max: { lastAt: p.lastAt }, $set: { inventoryId: p.entry.id } },
          upsert: true,
        },
      })), { ordered: false });
    } catch (err) { this.failed(err, batch.reduce((n, p) => n + p.count, 0)); }
  }

  private failed(err: unknown, calls: number) {
    const t = Date.now();
    if (t - this.lastErrorAt < 60_000) return;
    this.lastErrorAt = t;
    try { this.log.warn({ err, calls }, "legacy route calls could not be recorded"); } catch { /* never into a request */ }
  }
}
