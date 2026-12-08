import type { SyncStatus } from "../../modules/fitness-health";

type Mark = { at: number; added: Record<string, number> };

/** When the status says the sync last finished, and its added-record totals by type. */
function mark(status: SyncStatus): Mark {
  const added: Record<string, number> = {};
  for (const [code, count] of Object.entries(status.counts ?? {})) if (code.endsWith(".new")) added[code] = count;
  return { at: status.lastSyncAt ?? 0, added };
}

/**
 * Decides when an Apple Health sync should reload the account's records.
 * The native status gives the time of the last finished sync and counts
 * totalled over the latest sync runs, keyed `run.new`, `weight.new` and so
 * on. A newer finish whose added totals changed means the sync sent records
 * to Fitness, so the account loads them once. A sync that added nothing,
 * such as the one each return to the app starts, leaves the totals as they
 * were.
 */
export class HealthSyncWatch {
  private seen: Mark | undefined;

  /** Keeps the status read as the account opens, which loads the records anyway. */
  baseline(status: SyncStatus) {
    this.seen ??= mark(status);
  }

  /** Whether a status the sync reported should reload the account. */
  reports(status: SyncStatus) {
    const next = mark(status);
    const previous = this.seen;
    if (!next.at || (previous && next.at <= previous.at)) return false;
    this.seen = next;
    const codes = new Set([...Object.keys(next.added), ...Object.keys(previous?.added ?? {})]);
    return [...codes].some((code) => (next.added[code] ?? 0) !== (previous?.added[code] ?? 0));
  }
}
