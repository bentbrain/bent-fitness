import type { SyncStatus } from "../../modules/fitness-health";

type Mark = { at: number; enrollment: string | undefined; added: Record<string, number> };

/** The connection, when its sync last finished, and its added-record totals by type. */
function mark(status: SyncStatus): Mark {
  const added: Record<string, number> = {};
  for (const [code, count] of Object.entries(status.counts ?? {})) if (code.endsWith(".new")) added[code] = count;
  return { at: status.lastSyncAt ?? 0, enrollment: status.enrollmentId, added };
}

/**
 * Decides when an Apple Health sync should reload the account's records.
 * The native status gives the time of the last finished sync and counts
 * totalled over the latest 30 sync runs, keyed `run.new`, `weight.new` and
 * so on. A newer finish whose added totals changed means the sync sent
 * records to Fitness, so the account loads them once. A sync that added
 * nothing, such as the one each return to the app starts, leaves the totals
 * as they were. A new Apple Health connection starts its totals again, so
 * its first finished sync reloads when it added any records.
 *
 * The totals cover a rolling window, so a sync that adds exactly what the
 * run leaving the window had added doesn't reload, and a sync that adds
 * nothing while an older run with additions leaves can reload once more.
 */
export class HealthSyncWatch {
  private seen: Mark | undefined;

  /** `loadStarted`: when the account's first load started; it holds every sync finished before then. */
  constructor(private readonly loadStarted: number) {}

  /** Whether a status, read or reported by the sync, should reload the account. */
  reports(status: SyncStatus) {
    const next = mark(status);
    const previous = this.seen;
    if (!next.at || (previous && next.at <= previous.at)) return false;
    this.seen = next;
    const added = Object.values(next.added).some((count) => count > 0);
    if (!previous) return next.at > this.loadStarted && added;
    if (next.enrollment !== previous.enrollment) return added;
    const codes = new Set([...Object.keys(next.added), ...Object.keys(previous.added)]);
    return [...codes].some((code) => (next.added[code] ?? 0) !== (previous.added[code] ?? 0));
  }
}
