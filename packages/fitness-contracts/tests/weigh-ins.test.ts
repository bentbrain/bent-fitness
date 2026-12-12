import { describe, expect, test } from "bun:test";
import {
  parseWeighIn,
  removeWeighIn,
  replacedWeighIn,
  restoreWeighIn,
  saveWeighIn,
  seenWeighIn,
  shownWeight,
  weighInCopy,
  weighInEdit,
  weighInOn,
  weighInRefusal,
  weighInRemovalVisible,
  weighInValue,
  weightLimits,
} from "../src/bodyweight";
import type { Entity, RecordEntry } from "../src/domain";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const weight = (date: string, kg: number) => ({
  kind: "weight" as const,
  date,
  kg,
});
const day = "2026-11-20";
const nextDay = "2026-11-21";

/**
 * A synthetic account's records with each app's save rule: a save with an
 * expected revision goes ahead only at that revision.
 */
function account(...entries: [number, Entity, number?][]) {
  let records: RecordEntry[] = entries.map(([n, data, revision = 1]) => ({
    id: id(n),
    revision,
    data,
    updatedAt: "2026-11-20T00:00:00.000Z",
  }));
  const saves: { id: string | undefined; expected: number | undefined }[] = [];
  let refuse = false;
  const sync = {
    latest(recordId: string) {
      const record = records.find((r) => r.id === recordId);
      return { revision: record?.revision ?? 0, data: record?.data ?? null };
    },
    put(data: Entity | null, recordId?: string, expected?: number) {
      saves.push({ id: recordId, expected });
      if (refuse) return false;
      const key = recordId ?? id(99);
      const current = records.find((r) => r.id === key);
      if (expected !== undefined && (current?.revision ?? 0) !== expected)
        return false;
      records = records.filter((r) => r.id !== key);
      if (data)
        records.push({
          id: key,
          revision: (current?.revision ?? 0) + 1,
          data,
          updatedAt: "2026-11-20T00:00:00.000Z",
        });
      return true;
    },
  };
  return {
    sync,
    saves,
    records: () => records,
    /** Another device's change, which the next read sees. */
    elsewhere(n: number, data: Entity | null) {
      const current = records.find((r) => r.id === id(n));
      records = records.filter((r) => r.id !== id(n));
      if (data)
        records.push({
          id: id(n),
          revision: (current?.revision ?? 0) + 1,
          data,
          updatedAt: "2026-11-20T00:00:00.000Z",
        });
    },
    /** Makes each app's save fail, or work again with `false`. */
    refuseSaves(value = true) {
      refuse = value;
    },
  };
}

describe("weigh-in entry", () => {
  test("takes weights from 20 to 500 kg in either unit, to two decimals", () => {
    expect(weightLimits("kg")).toEqual({ min: 20, max: 500 });
    expect(weightLimits("lb")).toEqual({ min: 44.1, max: 1102.3 });
    expect(parseWeighIn(day, "80.25", "kg")).toEqual({
      data: weight(day, 80.25),
    });
    expect(parseWeighIn(day, " 80,5 ", "kg")).toEqual({
      data: weight(day, 80.5),
    });
    const pounds = parseWeighIn(day, "176.37", "lb");
    if (!("data" in pounds)) throw new Error("176.37 lb should parse.");
    expect(pounds.data.kg).toBeCloseTo(80, 2);
    expect(parseWeighIn(day, "", "kg")).toEqual({
      error: "Enter a valid date and weight.",
    });
    expect(parseWeighIn(day, "12", "kg")).toEqual({
      error: "Enter a weight from 20 to 500 kg.",
    });
    expect(parseWeighIn(day, "1200", "lb")).toEqual({
      error: "Enter a weight from 44.1 to 1102.3 lb.",
    });
    expect(parseWeighIn("", "80", "kg")).toEqual({
      error: "Enter a valid date and weight.",
    });
  });

  test("Edit fills the weight to two decimals in the person's unit", () => {
    expect(weighInValue(80.25, "kg")).toBe("80.25");
    expect(weighInValue(80, "kg")).toBe("80");
    expect(weighInValue(80, "lb")).toBe("176.37");
    expect(shownWeight(80.25, "kg")).toBe("80.3 kg");
  });

  test("words the day's weigh-in, the form and each outcome", () => {
    expect(weighInCopy.day(day)).toBe("Weigh-in · Fri 20 Nov");
    expect(weighInCopy.none).toBe("No weigh-in recorded for this day.");
    expect(weighInCopy.form).toBe("Record a weigh-in");
    expect(weighInCopy.save).toBe("Save weigh-in");
    expect(weighInCopy.hint("lb")).toBe(
      "From 44.1 to 1102.3 lb. A new weigh-in replaces the one saved for that date.",
    );
    expect(weighInCopy.edit(day)).toBe("Edit weigh-in Fri 20 Nov 2026");
    expect(weighInCopy.remove(day)).toBe("Remove weigh-in Fri 20 Nov 2026");
    expect(weighInCopy.removeQuestion(day)).toBe(
      "Remove weigh-in for Fri 20 Nov 2026?",
    );
    expect(weighInCopy.saved(80.25, "kg", nextDay)).toBe(
      "Saved 80.3 kg for Sat 21 Nov 2026.",
    );
    expect(weighInCopy.removed(day)).toBe(
      "Removed the weigh-in for Fri 20 Nov 2026.",
    );
    expect(weighInRefusal("exists", nextDay)).toBe(
      "There's already a weigh-in for Sat 21 Nov 2026. Save again to replace it.",
    );
    expect(weighInRefusal("changed", day)).toStartWith(
      "This weigh-in changed since you opened it",
    );
    expect(weighInRefusal("removed", day)).toStartWith(
      "This weigh-in was removed since you opened it",
    );
  });

  test("shows a date's latest weigh-in and replaces its first", () => {
    const { records } = account(
      [1, weight(day, 80)],
      [2, weight(day, 81)],
      [3, weight(nextDay, 79)],
    );
    expect(weighInOn(records(), day)).toEqual({ id: id(2), date: day, kg: 81 });
    expect(replacedWeighIn(records(), day)).toBe(id(1));
    expect(weighInOn(records(), "2026-11-22")).toBeUndefined();
    expect(seenWeighIn(records(), id(3))).toEqual({
      id: id(3),
      revision: 1,
      data: weight(nextDay, 79),
    });
  });
});

describe("weigh-in saves and removals", () => {
  test("a new weigh-in replaces the one saved for its date", () => {
    const fitness = account([1, weight(day, 80)]);
    expect(
      saveWeighIn(fitness.sync, fitness.records(), weight(day, 81)),
    ).toEqual({ result: "saved" });
    expect(fitness.saves).toEqual([{ id: id(1), expected: undefined }]);
    expect(weighInOn(fitness.records(), day)?.kg).toBe(81);
  });

  test("an edit saves over the version shown, at its revision", () => {
    const fitness = account([1, weight(day, 80), 3]);
    const editing = weighInEdit(fitness.records(), day);
    expect(
      saveWeighIn(fitness.sync, fitness.records(), weight(day, 80.25), editing),
    ).toEqual({ result: "saved" });
    expect(fitness.saves).toEqual([{ id: id(1), expected: 3 }]);
  });

  test("an edit of a weigh-in that changed asks first, then replaces only the version now shown", () => {
    const fitness = account([1, weight(day, 80)]);
    const editing = weighInEdit(fitness.records(), day);
    fitness.elsewhere(1, weight(day, 79));
    const refused = saveWeighIn(
      fitness.sync,
      fitness.records(),
      weight(day, 81),
      editing,
    );
    expect(refused).toEqual({
      result: "changed",
      edit: {
        date: day,
        seen: { id: id(1), revision: 2, data: weight(day, 79) },
      },
    });
    expect(fitness.saves).toEqual([]);
    if (!("edit" in refused)) throw new Error("The save should be refused.");
    expect(
      saveWeighIn(
        fitness.sync,
        fitness.records(),
        weight(day, 81),
        refused.edit,
      ),
    ).toEqual({ result: "saved" });
    expect(weighInOn(fitness.records(), day)?.kg).toBe(81);
  });

  test("an edit is refused when the contents changed at the same revision", () => {
    const fitness = account([1, weight(day, 80)]);
    const editing = weighInEdit(fitness.records(), day);
    if (!editing.seen) throw new Error("The weigh-in should be shown.");
    const stale = { ...editing.seen, data: weight(day, 77) };
    expect(
      saveWeighIn(fitness.sync, fitness.records(), weight(day, 81), {
        date: day,
        seen: stale,
      }),
    ).toMatchObject({ result: "changed" });
    expect(removeWeighIn(fitness.sync, stale)).toBe("changed");
    expect(fitness.saves).toEqual([]);
  });

  test("an edit of a removed weigh-in asks first, then adds it only while none is saved", () => {
    const fitness = account([1, weight(day, 80)]);
    const editing = weighInEdit(fitness.records(), day);
    fitness.elsewhere(1, null);
    const refused = saveWeighIn(
      fitness.sync,
      fitness.records(),
      weight(day, 81),
      editing,
    );
    expect(refused).toEqual({
      result: "removed",
      edit: { date: day, seen: null },
    });
    if (!("edit" in refused)) throw new Error("The save should be refused.");
    // A weigh-in for the date arrives before the second Save.
    fitness.elsewhere(2, weight(day, 76));
    expect(
      saveWeighIn(
        fitness.sync,
        fitness.records(),
        weight(day, 81),
        refused.edit,
      ),
    ).toMatchObject({ result: "changed" });
    expect(fitness.saves).toEqual([]);
  });

  test("an edit moved to a date that has a weigh-in asks before replacing it", () => {
    const fitness = account([1, weight(day, 80)], [2, weight(nextDay, 76)]);
    const editing = weighInEdit(fitness.records(), day);
    const moved = weight(nextDay, 81);
    const asked = saveWeighIn(fitness.sync, fitness.records(), moved, editing);
    expect(asked).toEqual({
      result: "exists",
      edit: {
        date: nextDay,
        seen: { id: id(2), revision: 1, data: weight(nextDay, 76) },
      },
    });
    if (!("edit" in asked)) throw new Error("The save should ask first.");
    expect(
      saveWeighIn(fitness.sync, fitness.records(), moved, asked.edit),
    ).toEqual({ result: "saved" });
    expect(fitness.saves).toEqual([{ id: id(2), expected: 1 }]);
    expect(weighInOn(fitness.records(), day)?.kg).toBe(80);
    expect(weighInOn(fitness.records(), nextDay)?.kg).toBe(81);
  });

  test("a save the app refuses reports a failure", () => {
    const fitness = account([1, weight(day, 80)]);
    fitness.refuseSaves();
    expect(
      saveWeighIn(fitness.sync, fitness.records(), weight(day, 81)),
    ).toEqual({ result: "failed" });
    const seen = seenWeighIn(fitness.records(), id(1));
    expect(removeWeighIn(fitness.sync, seen)).toBe("failed");
  });

  test("removes the weigh-in shown, only while it's still that version", () => {
    const fitness = account([1, weight(day, 80)], [2, weight(nextDay, 76)]);
    const first = seenWeighIn(fitness.records(), id(1));
    const second = seenWeighIn(fitness.records(), id(2));
    fitness.elsewhere(2, weight(nextDay, 75));
    expect(removeWeighIn(fitness.sync, second)).toBe("changed");
    expect(removeWeighIn(fitness.sync, first)).toBe("saved");
    expect(removeWeighIn(fitness.sync, first)).toBe("removed");
    expect(removeWeighIn(fitness.sync, undefined)).toBe("removed");
    expect(fitness.saves).toEqual([{ id: id(1), expected: 1 }]);
  });
});

describe("Undo after removing a weigh-in", () => {
  test("a conflict on another day keeps Undo until the removed record or day is filled", () => {
    const fitness = account([1, weight(day, 80)], [2, weight(nextDay, 79)]);
    const undo = seenWeighIn(fitness.records(), id(1));
    if (!undo) throw new Error("The weigh-in should be shown.");
    expect(removeWeighIn(fitness.sync, undo)).toBe("saved");
    const visible = () =>
      weighInRemovalVisible(
        { editorReset: 0, undo },
        { editorReset: 1, records: fitness.records() },
      );
    fitness.elsewhere(2, weight(nextDay, 77));
    expect(visible()).toBe(true);
    fitness.elsewhere(1, weight(day, 78));
    expect(visible()).toBe(false);
    fitness.elsewhere(1, null);
    fitness.elsewhere(3, weight(day, 81));
    expect(visible()).toBe(false);
  });

  test("brings back the exact weigh-in on its date, once", () => {
    const fitness = account([1, weight(day, 80.25)], [2, weight(nextDay, 76)]);
    const seen = seenWeighIn(fitness.records(), id(1));
    if (!seen) throw new Error("The weigh-in should be shown.");
    expect(removeWeighIn(fitness.sync, seen)).toBe("saved");
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe("saved");
    expect(weighInOn(fitness.records(), day)).toEqual({
      id: id(99),
      date: day,
      kg: 80.25,
    });
    // A second Undo finds the restored weigh-in and adds no other.
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe(
      "exists",
    );
    expect(
      fitness.records().filter((r) => r.data.kind === "weight"),
    ).toHaveLength(2);
    expect(fitness.saves).toEqual([
      { id: id(1), expected: 1 },
      { id: undefined, expected: undefined },
    ]);
  });

  test("keeps a weigh-in saved for the date since the removal", () => {
    const fitness = account([1, weight(day, 80)]);
    const seen = seenWeighIn(fitness.records(), id(1));
    if (!seen) throw new Error("The weigh-in should be shown.");
    expect(removeWeighIn(fitness.sync, seen)).toBe("saved");
    // Another device records a new weigh-in for the same date.
    fitness.elsewhere(2, weight(day, 79));
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe(
      "exists",
    );
    expect(weighInOn(fitness.records(), day)?.kg).toBe(79);
    expect(fitness.saves).toEqual([{ id: id(1), expected: 1 }]);
  });

  test("leaves a removed weigh-in that came back as it is", () => {
    const fitness = account([1, weight(day, 80)]);
    const seen = seenWeighIn(fitness.records(), id(1));
    if (!seen) throw new Error("The weigh-in should be shown.");
    expect(removeWeighIn(fitness.sync, seen)).toBe("saved");
    fitness.elsewhere(1, weight(nextDay, 81));
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe(
      "exists",
    );
    expect(weighInOn(fitness.records(), day)).toBeUndefined();
  });

  test("a failed Undo can be tried again", () => {
    const fitness = account([1, weight(day, 80)]);
    const seen = seenWeighIn(fitness.records(), id(1));
    if (!seen) throw new Error("The weigh-in should be shown.");
    expect(removeWeighIn(fitness.sync, seen)).toBe("saved");
    fitness.refuseSaves();
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe(
      "failed",
    );
    expect(weighInOn(fitness.records(), day)).toBeUndefined();
    fitness.refuseSaves(false);
    expect(restoreWeighIn(fitness.sync, fitness.records(), seen)).toBe("saved");
    expect(weighInOn(fitness.records(), day)?.kg).toBe(80);
  });

  test("names the weigh-in it restored or why it didn't", () => {
    expect(weighInCopy.undoLabel(day)).toBe(
      "Undo removing the weigh-in for Fri 20 Nov 2026",
    );
    expect(weighInCopy.restored(80.25, "kg", day)).toBe(
      "Restored 80.3 kg for Fri 20 Nov 2026.",
    );
    expect(weighInCopy.restoreExists(day)).toBe(
      "There's already a weigh-in for Fri 20 Nov 2026, so the removed one wasn't restored.",
    );
  });
});
