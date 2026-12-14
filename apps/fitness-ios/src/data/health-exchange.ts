import { AppState } from "react-native";
import { z } from "zod";
import { healthExchangeContract } from "@bent/fitness-contracts/domain";
import { FitnessHealth } from "../../modules/fitness-health";
import type { SyncStatus } from "../../modules/fitness-health";
import type { Api } from "./api";
import type { SyncEngine } from "./sync-engine";
import { healthCursors } from "./storage";
import { exportEntries, foodKeys, importChanges } from "../logic/health-exchange";

type Report = { enrollmentId: string; busy: boolean; message?: string; at?: number };
let report: Report | null = null;
const listeners = new Set<() => void>();
function publish(value: Report | null) {
  report = value;
  for (const listener of listeners) listener();
}
export const healthReport = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => report,
};
let syncOpenAccount: (() => Promise<void>) | undefined;
export async function syncHealthAccount() {
  await syncOpenAccount?.();
}

function scopeOf(status: SyncStatus) {
  return JSON.stringify([status.enrollmentId, status.cutoff, status.directions]);
}

/** Coalesce foreground refreshes and saved edits. Only an authenticated,
 * matching account may exchange data. The device key remains import-only. */
export function connectHealthAccount(
  engine: Pick<SyncEngine, "subscribe" | "getState" | "refresh">,
  api: Pick<Api, "healthSnapshot" | "healthPage">,
  owner: string,
  generation: number,
  current: () => boolean,
) {
  let open = true;
  let refreshPending = false;
  const active = () => open && current() && AppState.currentState === "active";
  async function exchange() {
    const status = await FitnessHealth.getStatus();
    if (!active()) return;
    const { directions, enrollmentId, cutoff } = status;
    if (
      status.state !== "active" ||
      status.awaitingHealthStep ||
      !directions ||
      !enrollmentId ||
      !cutoff ||
      status.owner !== owner
    ) {
      if (status.state === "signedOut") healthCursors.clear(owner);
      return;
    }
    const keys = [
      ...(directions.includes("readFood") ? foodKeys : []),
      ...(directions.includes("readStrength") ? ["strength" as const] : []),
    ];
    const write = directions.some((choice) => choice.startsWith("write"));
    if (!write && !keys.length) {
      publish(null);
      return;
    }
    publish({ enrollmentId, busy: true });
    const scope = scopeOf(status);
    async function valid() {
      const latest = await FitnessHealth.getStatus();
      return active() && latest.state === "active" && latest.owner === owner && scopeOf(latest) === scope;
    }
    let accepted = false;
    try {
      if (!(await FitnessHealth.verifyExchange(enrollmentId)) || !active()) {
        publish(null);
        return;
      }
      const snapshot = await api.healthSnapshot(generation);
      if (snapshot.owner !== owner || !(await valid())) return;
      const settings = snapshot.records.find((record) => record.data.kind === "settings")?.data;
      if (settings?.kind !== "settings" || !snapshot.healthLinkedIds) throw new Error();
      const timezone = settings.timezone;
      const base = { owner, enrollmentId, cutoff, directions, timezone };
      const warnings: string[] = [];
      const checkpoint = JSON.stringify([enrollmentId, cutoff, timezone]);
      const cursors = z.record(z.string(), z.string()).parse(JSON.parse(healthCursors.load(owner, checkpoint) ?? "{}"));
      let skipped = 0;
      if (keys.length && (snapshot.contract ?? 1) < healthExchangeContract) {
        warnings.push("Nutrition and strength imports need a newer account data version.");
      } else
        for (const key of keys) {
          let anchor = cursors[key];
          let waiting = false;
          for (;;) {
            if (!active()) return;
            const raw = await FitnessHealth.healthChanges(JSON.stringify({ ...base, key, anchor }));
            const page = importChanges(raw, key, timezone);
            if (!(await valid())) return;
            if (page.added.length || page.removed.length) {
              // Keep this obligation across a lost response or a later page failing.
              const previouslyPending = refreshPending;
              refreshPending = true;
              const result = await api.healthPage(
                { owner, timezone, added: page.added, removed: page.removed },
                generation,
              );
              accepted ||= result.changed;
              refreshPending = previouslyPending || result.changed;
            }
            if (!active()) return;
            skipped += page.skipped;
            waiting ||= page.future;
            if (!waiting) {
              cursors[key] = page.anchor;
              healthCursors.save(owner, checkpoint, JSON.stringify(cursors));
            }
            if (!page.more || anchor === page.anchor) break;
            anchor = page.anchor;
          }
        }
      if (skipped) warnings.push(`${skipped} Health entries fell outside the supported limits.`);
      if (refreshPending && active()) {
        accepted = false;
        if (!(await engine.refresh())) throw new Error();
        refreshPending = false;
      }
      if (write && (await valid())) {
        const entries = exportEntries(snapshot.records, snapshot.healthLinkedIds, directions, timezone);
        const denied = await FitnessHealth.saveToHealth(JSON.stringify({ ...base, entries }));
        if (denied.length) warnings.push(`Check write access in Health for ${denied.join(", ")}.`);
      }
      if (active()) publish({ enrollmentId, busy: false, at: Date.now(), message: warnings.join(" ") });
    } catch {
      // Show accepted pages even when a later query fails. A failed refresh
      // leaves the obligation in place for the next successful sync.
      if (active() && accepted && (await engine.refresh().catch(() => false))) refreshPending = false;
      if (active())
        publish({
          enrollmentId,
          busy: false,
          message: "Account sync with Health paused. Check your connection and Health permissions, then tap Sync now.",
        });
    }
  }
  let running: Promise<void> | undefined;
  let again = false;
  function trigger() {
    again = true;
    running ??= (async () => {
      while (again && active()) {
        again = false;
        await exchange().catch(() => undefined);
      }
    })().finally(() => {
      running = undefined;
    });
    return running;
  }
  syncOpenAccount = trigger;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = engine.subscribe(() => {
    const state = engine.getState();
    clearTimeout(timer);
    if (state.loaded && state.online && !state.pending && !state.saving) timer = setTimeout(() => void trigger(), 500);
  });
  const subscription = FitnessHealth.addListener("onStatus", () => void trigger());
  return () => {
    open = false;
    clearTimeout(timer);
    unsubscribe();
    subscription.remove();
    if (syncOpenAccount === trigger) {
      syncOpenAccount = undefined;
      publish(null);
    }
  };
}
