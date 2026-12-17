import { Window } from "happy-dom";
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings } from "@bent/fitness-contracts/domain";
import type { RecordEntry } from "@bent/fitness-contracts/domain";
import {
  clearAccountDrafts,
  legacyWorkoutInputKey,
  pendingPrefix,
  pruneRestOverrides,
  readRestOverrides,
  shareChoiceKey,
  workoutInputKey,
  workoutRestKey,
} from "../src/storage-keys";

const browser = new Window({ url: "https://fitness.test/" });
const storage = browser.localStorage;
afterAll(() => browser.happyDOM.close());
beforeEach(() => storage.clear());

const owner = "user_1";
// Shares `owner` as a prefix, so a key check that leaves out the separator
// would mix the two accounts up.
const other = "user_10";

/** Everything this browser keeps for `id`, with a value for each key. */
function draftsFor(id: string) {
  return [
    pendingPrefix(id, 1) + "op-1",
    pendingPrefix(id, 2) + "op-2",
    legacyWorkoutInputKey(id, "workout-1"),
    workoutInputKey(id, "workout-1"),
    workoutRestKey(id, "workout-1"),
    shareChoiceKey(id, "run"),
    shareChoiceKey(id, "workout"),
  ];
}

function keys() {
  const found: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) found.push(key);
  }
  return found.sort();
}

describe("clearAccountDrafts", () => {
  test("removes every draft the account kept in this browser", () => {
    for (const key of draftsFor(owner)) storage.setItem(key, "{}");
    clearAccountDrafts(storage, owner);
    expect(keys()).toEqual([]);
  });

  test("keeps other accounts' drafts and the browser's own settings", () => {
    for (const key of [...draftsFor(owner), ...draftsFor(other)])
      storage.setItem(key, "{}");
    storage.setItem("fitness-theme", "dark");
    clearAccountDrafts(storage, owner);
    expect(keys()).toEqual([...draftsFor(other), "fitness-theme"].sort());
  });
});

describe("rest overrides", () => {
  const settings = defaultSettings("2026-01-05", "UTC");
  const routine = settings.routines[0];
  if (!routine) throw new Error("Missing template");
  const started = createWorkout(settings, routine, "2026-01-05", false, []);
  function workout(id: string, finishedAt: string | null): RecordEntry {
    return {
      id,
      revision: 1,
      updatedAt: "2026-01-05T08:00:00.000Z",
      data: { ...started, finishedAt },
    };
  }
  const active = "11111111-1111-4111-8111-111111111111";
  const finished = "22222222-2222-4222-8222-222222222222";
  const records = [
    workout(active, null),
    workout(finished, "2026-01-05T09:00:00.000Z"),
  ];

  test("reads only the account's own rest overrides", () => {
    storage.setItem(workoutRestKey(owner, active), "90");
    storage.setItem(workoutRestKey(other, active), "60");
    storage.setItem(workoutInputKey(owner, active), "{}");
    expect([...readRestOverrides(storage, owner)]).toEqual([
      [workoutRestKey(owner, active), "90"],
    ]);
  });

  test("removes overrides for workouts that are no longer active", () => {
    storage.setItem(workoutRestKey(owner, active), "90");
    storage.setItem(workoutRestKey(owner, finished), "120");
    // A workout removed from the account leaves no record behind.
    storage.setItem(workoutRestKey(owner, "removed"), "45");
    const before = readRestOverrides(storage, owner);
    pruneRestOverrides(storage, owner, records, before);
    expect(keys()).toEqual([workoutRestKey(owner, active)]);
  });

  test("keeps an override another tab changed or added after the read", () => {
    storage.setItem(workoutRestKey(owner, finished), "120");
    const before = readRestOverrides(storage, owner);
    storage.setItem(workoutRestKey(owner, finished), "150");
    storage.setItem(workoutRestKey(owner, "later"), "30");
    pruneRestOverrides(storage, owner, records, before);
    expect(storage.getItem(workoutRestKey(owner, finished))).toBe("150");
    expect(storage.getItem(workoutRestKey(owner, "later"))).toBe("30");
  });

  test("leaves another account's overrides alone", () => {
    storage.setItem(workoutRestKey(other, finished), "120");
    const before = new Map([[workoutRestKey(other, finished), "120"]]);
    pruneRestOverrides(storage, owner, records, before);
    expect(storage.getItem(workoutRestKey(other, finished))).toBe("120");
  });
});
