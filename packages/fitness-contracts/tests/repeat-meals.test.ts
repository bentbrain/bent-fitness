import { describe, expect, test } from "bun:test";
import type { Entity } from "../src/domain";
import {
  addMealsLabel,
  mealsLoggedOn,
  portionLabel,
  portionStepLabel,
  recentMeals,
  repeatFromDate,
  repeatMeals,
  repeatedMeal,
  repeatedMessage,
  spokenPortion,
  steppedPortion,
} from "../src/repeat-meals";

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

test("repeatFromDate is the day before", () => {
  expect(repeatFromDate("2026-03-01")).toBe("2026-02-28");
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
  expect(addMealsLabel(0)).toBe("Add meals");
  expect(addMealsLabel(1)).toBe("Add 1 meal");
  expect(addMealsLabel(3)).toBe("Add 3 meals");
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

test("repeatedMessage names the meals added and those left", () => {
  const date = "2026-11-20";
  expect(repeatedMessage([oats], [], date)).toBe(
    "Added Oats for Fri 20 Nov 2026.",
  );
  expect(repeatedMessage([oats, soup], [], date)).toBe(
    "Added 2 meals for Fri 20 Nov 2026.",
  );
  expect(repeatedMessage([oats], [soup], date)).toBe(
    "Added Oats for Fri 20 Nov 2026. Soup wasn't added. Try again to add it.",
  );
  expect(repeatedMessage([], [oats, soup], date)).toBe(
    "2 meals weren't added. Try again to add them.",
  );
});
