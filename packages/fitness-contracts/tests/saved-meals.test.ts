import { describe, expect, test } from "bun:test";
import type { Entity } from "../src/domain";
import {
  hasSavedMeal,
  keepMeal,
  keptMealMessage,
  mealSavedMessage,
  savedMealFor,
} from "../src/saved-meals";

type SavedMeal = Extract<Entity, { kind: "regular" }>;

const toast = {
  kind: "meal" as const,
  date: "2026-11-20",
  name: "Toast",
  calories: 300,
  protein: 9,
  fat: 4,
};
const saved: SavedMeal = {
  kind: "regular",
  name: "toast",
  calories: 300,
  protein: 9,
  fat: 4,
};

/** A `put` that records each saved meal it is given and returns `stored`. */
function recorder(stored: boolean) {
  const calls: SavedMeal[] = [];
  return {
    calls,
    put: (meal: SavedMeal) => {
      calls.push(meal);
      return stored;
    },
  };
}

describe("savedMealFor", () => {
  test("keeps the meal's name, amounts and nutrition source without its date", () => {
    const nutrition = { source: "label" as const, confidence: "high" as const };
    expect(savedMealFor({ ...toast, nutrition })).toEqual({
      kind: "regular",
      name: "Toast",
      calories: 300,
      protein: 9,
      fat: 4,
      nutrition,
    });
  });
});

describe("hasSavedMeal", () => {
  test("matches a saved meal by name in any case and by amounts", () => {
    expect(hasSavedMeal([{ data: saved }], toast)).toBe(true);
    expect(hasSavedMeal([{ data: saved }], { ...toast, calories: 301 })).toBe(
      false,
    );
    expect(hasSavedMeal([{ data: toast }, { data: null }], toast)).toBe(false);
  });
});

describe("keepMeal", () => {
  test("saves a meal Saved meals doesn't hold yet", () => {
    const store = recorder(true);
    expect(keepMeal([], toast, store.put)).toBe("saved");
    expect(store.calls).toEqual([savedMealFor(toast)]);
  });

  test("skips a meal Saved meals already holds", () => {
    const store = recorder(true);
    expect(keepMeal([{ data: saved }], toast, store.put)).toBe("alreadySaved");
    expect(store.calls).toEqual([]);
  });

  test("reports a failed save, and trying again writes only the saved meal", () => {
    const failing = recorder(false);
    expect(keepMeal([{ data: toast }], toast, failing.put)).toBe("notSaved");
    const retry = recorder(true);
    expect(keepMeal([{ data: toast }], toast, retry.put)).toBe("saved");
    expect([...failing.calls, ...retry.calls].map((meal) => meal.kind)).toEqual(
      ["regular", "regular"],
    );
  });

  test("a retry after another device saved the meal adds no duplicate", () => {
    const retry = recorder(true);
    expect(keepMeal([{ data: toast }, { data: saved }], toast, retry.put)).toBe(
      "alreadySaved",
    );
    expect(retry.calls).toEqual([]);
  });
});

describe("messages", () => {
  test("say what was saved, for which day, and what happened in Saved meals", () => {
    expect(mealSavedMessage(toast, false)).toBe(
      "Added Toast for Fri 20 Nov 2026.",
    );
    expect(mealSavedMessage(toast, true)).toBe(
      "Updated Toast for Fri 20 Nov 2026.",
    );
    expect(mealSavedMessage(toast, false, "saved")).toBe(
      "Added Toast for Fri 20 Nov 2026.",
    );
    expect(mealSavedMessage(toast, false, "alreadySaved")).toBe(
      "Added Toast for Fri 20 Nov 2026. It is already in Saved meals.",
    );
    expect(mealSavedMessage(toast, true, "notSaved")).toBe(
      "Updated Toast for Fri 20 Nov 2026. It wasn't added to Saved meals.",
    );
  });

  test("say what happened when adding to Saved meals again", () => {
    expect(keptMealMessage(toast, "saved")).toBe("Added Toast to Saved meals.");
    expect(keptMealMessage(toast, "alreadySaved")).toBe(
      "Toast is already in Saved meals.",
    );
    expect(keptMealMessage(toast, "notSaved")).toBe(
      "Toast wasn't added to Saved meals.",
    );
  });
});
