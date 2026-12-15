import { describe, expect, test } from "bun:test";
import type { Entity } from "../src/domain";
import {
  choosePick,
  copyMealsLabel,
  copyablePicks,
  mealsLoggedOn,
  portionLabel,
  portionStepLabel,
  recentMeals,
  repeatAddsTo,
  repeatCopy,
  repeatMeals,
  repeatProblem,
  repeatStart,
  repeatedMeal,
  repeatedMessage,
  shownPick,
  spokenPortion,
  steppedPortion,
} from "../src/repeat-meals";
import type { RepeatPick } from "../src/repeat-meals";

type Meal = Extract<Entity, { kind: "meal" }>;

const oats: Meal = {
  kind: "meal",
  date: "2026-11-19",
  name: "Oats",
  calories: 410.4,
  protein: 18.2,
  carbs: 60.5,
  fibre: 8,
  nutrition: { source: "label", confidence: "high" },
};
const soup: Meal = {
  kind: "meal",
  date: "2026-11-18",
  name: "Soup",
  calories: 300,
  protein: 12,
};
let next = 0;
function record(data: Entity | null, updatedAt = "2026-11-20T08:00:00.000Z") {
  next += 1;
  return {
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`,
    data,
    updatedAt,
  };
}

describe("recentMeals", () => {
  test("lists the newest days first and each matching meal once", () => {
    const records = [
      record(soup),
      record({ ...oats, date: "2026-11-17" }),
      record(oats),
      record({ ...oats, name: "OATS", date: "2026-11-16" }),
      record({ kind: "regular", name: "Oats", calories: 410.4, protein: 18.2 }),
      record(null),
    ];
    const recent = recentMeals(records);
    expect(recent.map((meal) => [meal.data.name, meal.data.date])).toEqual([
      ["Oats", "2026-11-19"],
      ["Soup", "2026-11-18"],
    ]);
    expect(recent[0]?.id).toBe(records[2]?.id);
  });

  test("keeps meals apart when their amounts or nutrition source differ", () => {
    const recent = recentMeals([
      record(oats),
      record({ ...oats, calories: 500 }),
      record({ ...oats, nutrition: { source: "estimate" } }),
      record({ ...oats, carbs: undefined }),
    ]);
    expect(recent).toHaveLength(4);
  });

  test("orders a day's meals by when they were saved, latest first", () => {
    const first = record({ ...soup, date: oats.date }, "2026-11-19T08:00:00Z");
    const second = record(oats, "2026-11-19T12:00:00Z");
    expect(recentMeals([first, second]).map((meal) => meal.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  test("leaves out meals already on the day being copied to", () => {
    const records = [
      record(oats),
      record({ ...oats, date: "2026-11-17" }),
      record(soup),
    ];
    const recent = recentMeals(records, oats.date);
    expect(recent.map((meal) => [meal.data.name, meal.data.date])).toEqual([
      ["Soup", "2026-11-18"],
      ["Oats", "2026-11-17"],
    ]);
  });

  test("offers at most eight meals", () => {
    const records = Array.from({ length: 12 }, (_, index) =>
      record({ ...soup, name: `Soup ${index}` }),
    );
    expect(recentMeals(records)).toHaveLength(8);
  });
});

test("mealsLoggedOn lists every meal on the day, duplicates included", () => {
  const records = [record(oats), record(soup), record(oats)];
  expect(mealsLoggedOn(records, oats.date).map((meal) => meal.id)).toEqual([
    records[0]?.id,
    records[2]?.id,
  ]);
});

describe("repeatStart", () => {
  const today = "2026-11-20";

  test("copies an earlier day's meals to today", () => {
    expect(repeatStart([record(oats)], oats.date, today)).toEqual({
      source: "date",
      from: oats.date,
      to: today,
    });
  });

  test("copies recent meals to an earlier day with no food", () => {
    expect(repeatStart([record(oats)], "2026-11-18", today)).toEqual({
      source: "recent",
      from: "2026-11-17",
      to: "2026-11-18",
    });
  });

  test("copies recent meals to today or a later day", () => {
    for (const viewed of [today, "2026-11-21"])
      expect(
        repeatStart([record({ ...oats, date: viewed })], viewed, today),
      ).toEqual({
        source: "recent",
        from: viewed === today ? "2026-11-19" : today,
        to: viewed,
      });
  });
});

describe("repeatProblem", () => {
  test("allows copying another day's meals or recent meals", () => {
    expect(repeatProblem("date", "2026-11-19", "2026-11-20")).toBeUndefined();
    expect(repeatProblem("date", "2026-11-21", "2026-11-20")).toBeUndefined();
    expect(repeatProblem("recent", "2026-11-20", "2026-11-20")).toBeUndefined();
  });

  test("never copies a day's meals onto that same day", () => {
    expect(repeatProblem("date", "2026-11-20", "2026-11-20")).toBe(
      "These meals are already on Fri 20 Nov 2026. Choose a different day to copy to.",
    );
  });

  test("asks for both days", () => {
    expect(repeatProblem("recent", "2026-11-19", "")).toBe(
      repeatCopy.noDestination,
    );
    expect(repeatProblem("date", "2026-11-31", "2026-11-20")).toBe(
      repeatCopy.noSource,
    );
  });
});

test("repeatAddsTo names the destination, and says when it is today", () => {
  expect(repeatAddsTo("2026-11-20", "2026-11-20")).toBe(
    "Copies to today, Fri 20 Nov 2026",
  );
  expect(repeatAddsTo("2026-11-19", "2026-11-20")).toBe(
    "Copies to Thu 19 Nov 2026",
  );
  // A cleared date field names no day.
  expect(repeatAddsTo("", "2026-11-20")).toBeUndefined();
});

describe("choosing meals", () => {
  const today = "2026-11-20";
  const tomorrow = "2026-11-21";
  // The same oats logged yesterday and today.
  const yesterdayOats = record(oats, "2026-11-19T08:00:00Z");
  const todayOats = record({ ...oats, date: today }, "2026-11-20T08:00:00Z");
  const records = [yesterdayOats, todayOats, record(soup)];
  const row = (date: string) => {
    const shown = recentMeals(records, date).find(
      (meal) => meal.data.name === "Oats",
    );
    if (!shown) throw new Error("Expected oats in Recent");
    return shown;
  };

  test("a meal chosen from Recent stays chosen when Copy to changes its row", () => {
    const chosen = choosePick(new Map(), row(today), 1.5, "recent", undefined);
    expect(row(today).id).toBe(yesterdayOats.id);
    expect(row(tomorrow).id).toBe(todayOats.id);
    // The row now shows today's oats, still chosen at its portion.
    const shown = shownPick(
      chosen,
      row(tomorrow),
      recentMeals(records, tomorrow),
    );
    expect(shown?.portion).toBe(1.5);
    // Choosing the row again changes that choice instead of adding another.
    const again = choosePick(chosen, row(tomorrow), 2, "recent", shown);
    expect([...again.values()].map((pick) => pick.portion)).toEqual([2]);
    const copied = copyablePicks(
      again.values(),
      recentMeals(records, tomorrow),
      tomorrow,
    );
    expect(copied.map((pick) => [pick.meal.date, pick.portion])).toEqual([
      [today, 2],
    ]);
    // Unticking it clears the choice.
    expect(
      choosePick(again, row(tomorrow), undefined, "recent", shown),
    ).toEqual(new Map());
  });

  test("a meal chosen from Recent isn't copied once it is only on the destination", () => {
    const onlyToday = [todayOats];
    const shown = recentMeals(onlyToday, tomorrow)[0];
    if (!shown) throw new Error("Expected oats in Recent");
    const chosen = choosePick(new Map(), shown, 1, "recent", undefined);
    expect(
      copyablePicks(
        chosen.values(),
        recentMeals(onlyToday, tomorrow),
        tomorrow,
      ),
    ).toHaveLength(1);
    expect(
      copyablePicks(chosen.values(), recentMeals(onlyToday, today), today),
    ).toEqual([]);
    expect(recentMeals(onlyToday, today)).toEqual([]);
  });

  test("meals chosen by date stay separate records, apart from on their own day", () => {
    const twice = [todayOats, record({ ...oats, date: today })];
    let chosen: ReadonlyMap<string, RepeatPick> = new Map();
    for (const meal of mealsLoggedOn(twice, today))
      chosen = choosePick(chosen, meal, 1, "date", undefined);
    expect(
      copyablePicks(chosen.values(), recentMeals(twice, tomorrow), tomorrow),
    ).toHaveLength(2);
    expect(
      copyablePicks(chosen.values(), recentMeals(twice, today), today),
    ).toEqual([]);
    // Each By date row shows only its own record's choice.
    const [first, second] = mealsLoggedOn(twice, today);
    if (!first || !second) throw new Error("Expected two oats");
    const one = choosePick(new Map(), first, 1, "date", undefined);
    expect(
      shownPick(one, second, recentMeals(twice, tomorrow)),
    ).toBeUndefined();
  });
});

describe("repeatedMeal", () => {
  test("copies every recorded value and the source to the new day", () => {
    expect(repeatedMeal(oats, "2026-11-20")).toEqual({
      ...oats,
      date: "2026-11-20",
    });
  });

  test("scales amounts by the portion, to a tenth, keeping the source", () => {
    expect(repeatedMeal(oats, "2026-11-20", 1.5)).toEqual({
      kind: "meal",
      date: "2026-11-20",
      name: "Oats",
      calories: 615.6,
      protein: 27.3,
      carbs: 90.8,
      fibre: 12,
      nutrition: { source: "label", confidence: "high" },
    });
  });

  test("refuses a portion past what a meal can record", () => {
    expect(
      repeatedMeal({ ...soup, calories: 6000 }, "2026-11-20", 2),
    ).toBeUndefined();
  });
});

describe("steppedPortion", () => {
  test("steps by a half from half a portion to five", () => {
    expect(steppedPortion(soup, 1, 1)).toBe(1.5);
    expect(steppedPortion(soup, 1, -1)).toBe(0.5);
    expect(steppedPortion(soup, 0.5, -1)).toBeUndefined();
    expect(steppedPortion(soup, 5, 1)).toBeUndefined();
  });

  test("stops before the amounts pass a meal's limits", () => {
    expect(steppedPortion({ ...soup, protein: 200 }, 2, 1)).toBe(2.5);
    expect(steppedPortion({ ...soup, protein: 200 }, 2.5, 1)).toBeUndefined();
  });
});

test("portion words", () => {
  expect(portionLabel(1.5)).toBe("×1.5");
  expect(spokenPortion(1)).toBe("1 portion");
  expect(spokenPortion(0.5)).toBe("0.5 portions");
  expect(portionStepLabel("Oats", -1)).toBe("Smaller portion of Oats");
  expect(portionStepLabel("Oats", 1)).toBe("Larger portion of Oats");
  const today = "2026-11-20";
  expect(copyMealsLabel(0, today, today)).toBe("Copy meals");
  expect(copyMealsLabel(1, today, today)).toBe("Copy 1 meal to today");
  expect(copyMealsLabel(3, "2026-11-19", today)).toBe(
    "Copy 3 meals to Thu 19 Nov",
  );
  expect(copyMealsLabel(2, "", today)).toBe("Copy 2 meals");
});

describe("repeatMeals", () => {
  const picks = [
    { id: "a", meal: oats, portion: 1 },
    { id: "b", meal: soup, portion: 2 },
    { id: "c", meal: { ...oats, name: "Toast" }, portion: 1 },
  ];

  test("adds each pick to the day without changing its source", () => {
    const stored: Meal[] = [];
    const result = repeatMeals(picks, "2026-11-20", (meal) => {
      stored.push(meal);
      return true;
    });
    expect(result.left).toEqual([]);
    expect(result.added).toEqual(stored);
    expect(stored.map((meal) => [meal.name, meal.date, meal.calories])).toEqual(
      [
        ["Oats", "2026-11-20", 410.4],
        ["Soup", "2026-11-20", 600],
        ["Toast", "2026-11-20", 410.4],
      ],
    );
    expect(picks[0]?.meal.date).toBe("2026-11-19");
  });

  test("stops at a failed save, and trying again adds only the rest", () => {
    const stored: string[] = [];
    let refuse = true;
    const put = (meal: Meal) => {
      if (meal.name === "Soup" && refuse) {
        refuse = false;
        return false;
      }
      stored.push(meal.name);
      return true;
    };
    const first = repeatMeals(picks, "2026-11-20", put);
    expect(first.added.map((meal) => meal.name)).toEqual(["Oats"]);
    expect(first.left.map((pick) => pick.id)).toEqual(["b", "c"]);
    const second = repeatMeals(first.left, "2026-11-20", put);
    expect(second.left).toEqual([]);
    expect(stored).toEqual(["Oats", "Soup", "Toast"]);
  });
});

test("repeatedMessage names the meals copied and those left", () => {
  const date = "2026-11-20";
  expect(repeatedMessage([oats], [], date)).toBe(
    "Copied Oats to Fri 20 Nov 2026.",
  );
  expect(repeatedMessage([oats, soup], [], date)).toBe(
    "Copied 2 meals to Fri 20 Nov 2026.",
  );
  expect(repeatedMessage([oats], [soup], date)).toBe(
    "Copied Oats to Fri 20 Nov 2026. Soup wasn't copied. Try again to copy it.",
  );
  expect(repeatedMessage([], [oats, soup], date)).toBe(
    "2 meals weren't copied. Try again to copy them.",
  );
});
