import type { SyncStatus } from "../../modules/fitness-health";

/**
 * Decides when an Apple Health sync should reload the account's records.
 * The native status gives the latest sync run, finished or stopped early,
 * with when it ended and its counts, keyed `run.new`, `weight.new` and so
 * on. A newer run that added records means the sync sent them to Fitness,
 * so the account loads them once. A run that added nothing, such as the one
 * each return to the app starts, leaves the records as they are.
 */
export class HealthSyncWatch {
  private seen: number;

  /** `loadStarted`: when the account's first load started; it holds every run ended before then. */
  constructor(loadStarted: number) {
    this.seen = loadStarted;
  }

  /** Whether a status, read or reported by the sync, should reload the account. */
  reports(status: SyncStatus) {
    const run = status.lastRun;
    if (!run || run.at <= this.seen) return false;
    this.seen = run.at;
    return Object.entries(run.counts).some(([code, count]) => code.endsWith(".new") && count > 0);
  }
}
