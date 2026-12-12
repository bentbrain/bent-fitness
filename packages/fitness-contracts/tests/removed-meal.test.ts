import { describe, expect, test } from "bun:test";
import type { Entity } from "../src/domain";
import {
  removedMealCopy,
  removedMealMessage,
  restoreMeal,
  restoredMealMessage,
  withMealRemoval,
} from "../src/removed-meal";
import type { RemovedMeal } from "../src/removed-meal";

type Meal = Extract<Entity, { kind: "meal" }>;

const oats: Meal = {
  kind: "meal",
  date: "2026-11-20",
  name: "Oats",
  calories: 380.5,
  protein: 14,
  carbs: 60,
  fat: 9.5,
  nutrition: { source: "label", confidence: "high" },
};
const removed: RemovedMeal = {
  id: "00000000-0000-4000-8000-000000000001",
  restoreId: "00000000-0000-4000-8000-000000000002",
  data: oats,
};

/**
 * A device's records with `latest` and `put` as both apps' sync has them:
 * a removed or unknown record has no data, and a put with the wrong
 * expected revision is refused. `stored` false refuses every put.
 */
function device(
  records: Record<string, { revision: number; data: Entity | null }> = {},
  stored = true,
) {
  const puts: { data: Entity; id: string }[] = [];
  return {
    puts,
    records,
    latest: (id: string) => records[id] ?? { revision: 0, data: null },
    put: (data: Meal, id: string, expectedRevision: number) => {
      const current = records[id] ?? { revision: 0, data: null };
      if (!stored || current.revision !== expectedRevision) return false;
      records[id] = { revision: current.revision + 1, data };
      puts.push({ data, id });
      return true;
    },
  };
}

describe("restoreMeal", () => {
  test("adds the removed meal back with its date, amounts, nutrients and source", () => {
    const sync = device({ [removed.id]: { revision: 2, data: null } });
    expect(restoreMeal(sync, removed)).toBe("restored");
    expect(sync.puts).toEqual([{ data: oats, id: removed.id }]);
    expect(sync.records[removed.id]?.revision).toBe(3);
    expect(restoreMeal(sync, removed)).toBe("present");
    expect(sync.puts).toHaveLength(1);
  });

  test("adds it back once however often Undo is pressed", () => {
    const sync = device();
    expect(restoreMeal(sync, removed)).toBe("restored");
    expect(restoreMeal(sync, removed)).toBe("restored");
    expect(sync.puts).toEqual([{ data: oats, id: removed.restoreId }]);
  });

  test("leaves an entry that is on its day again", () => {
    const edited = { ...oats, calories: 400 };
    const sync = device({ [removed.id]: { revision: 3, data: edited } });
    expect(restoreMeal(sync, removed)).toBe("present");
    expect(sync.puts).toEqual([]);
  });

  test("never replaces a record saved under the restore ID", () => {
    const sync = device({ [removed.restoreId]: { revision: 2, data: null } });
    expect(restoreMeal(sync, removed)).toBe("notRestored");
    expect(sync.records[removed.restoreId]).toEqual({
      revision: 2,
      data: null,
    });
  });

  test("reports a failed save, and trying again adds the meal once", () => {
    const failing = device({}, false);
    expect(restoreMeal(failing, removed)).toBe("notRestored");
    expect(failing.puts).toEqual([]);
    const working = device(failing.records);
    expect(restoreMeal(working, removed)).toBe("restored");
    expect(restoreMeal(working, removed)).toBe("restored");
    expect(working.puts).toHaveLength(1);
  });
});

test("removal and Undo keep a pending Saved meals retry with its message", () => {
  const retry = {
    message: "Soup wasn't added to Saved meals.",
    unsaved: { ...oats, name: "Soup" },
  };
  const removal = { message: removedMealMessage(oats), removed };
  const notice = withMealRemoval(retry, removal);
  expect(notice).toEqual({ ...retry, removal });
  const done = { message: restoredMealMessage(oats, "restored") };
  expect(withMealRemoval(notice, done)).toEqual({ ...retry, removal: done });
  expect(withMealRemoval({ message: "Previous success" }, removal)).toEqual({
    message: "",
    removal,
  });
});

describe("removed meal wording", () => {
  test("names the meal and its day", () => {
    expect(removedMealCopy.undo).toBe("Undo");
    expect(removedMealMessage(oats)).toBe("Removed Oats from Fri 20 Nov 2026.");
    expect(restoredMealMessage(oats, "restored")).toBe(
      "Added Oats back to Fri 20 Nov 2026.",
    );
    expect(restoredMealMessage(oats, "present")).toBe(
      "Oats is already on Fri 20 Nov 2026.",
    );
    expect(restoredMealMessage(oats, "notRestored")).toBe(
      "Oats wasn't added back.",
    );
  });
});
