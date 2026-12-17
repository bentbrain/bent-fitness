import { describe, expect, test } from "bun:test";
import { healthFoods, recordSchema } from "../src/domain";
import type { RecordEntry } from "../src/domain";

const breakfast = "3d6f0d8e-4b55-4f43-9c2e-6f6f0a1b2c01";
const snack = "3d6f0d8e-4b55-4f43-9c2e-6f6f0a1b2c02";
let next = 0;

/** A stored Apple Health quantity: one nutrient for one food group. */
function quantity(data: Record<string, unknown>): RecordEntry {
  next += 1;
  return recordSchema.parse({
    id: `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`,
    revision: 1,
    updatedAt: "2026-11-20T08:00:00.000Z",
    data: { kind: "healthFood", ...data },
  });
}

describe("healthFoods", () => {
  test("adds each group's quantities for the day into one food", () => {
    const records = [
      quantity({ date: "2026-11-20", group: breakfast, calories: 250 }),
      quantity({
        date: "2026-11-20",
        group: breakfast,
        name: "Porridge",
        protein: 8.5,
      }),
      quantity({ date: "2026-11-20", group: breakfast, calories: 120 }),
      quantity({ date: "2026-11-20", group: breakfast, fibre: 4 }),
    ];
    const [food, ...others] = healthFoods(records, "2026-11-20");
    expect(others).toEqual([]);
    expect(food?.id).toBe(breakfast);
    expect(food?.name).toBe("Porridge");
    expect(food?.amounts).toEqual({ calories: 370, protein: 8.5, fibre: 4 });
    expect(food?.records.map((record) => record.id)).toEqual(
      records.map((record) => record.id),
    );
    expect(food?.summary).toBe("370 kcal · 8.5 g protein · 4 g fibre");
  });

  test("keeps groups apart and leaves out other days and other records", () => {
    const records = [
      quantity({ date: "2026-11-20", group: breakfast, calories: 250 }),
      quantity({ date: "2026-11-20", group: snack, protein: 20 }),
      quantity({ date: "2026-11-21", group: breakfast, calories: 900 }),
      recordSchema.parse({
        id: "00000000-0000-4000-8000-999999999999",
        revision: 1,
        updatedAt: "2026-11-20T09:00:00.000Z",
        data: {
          kind: "meal",
          date: "2026-11-20",
          name: "Toast",
          calories: 300,
          protein: 9,
        },
      }),
    ];
    expect(
      healthFoods(records, "2026-11-20").map(({ id, amounts }) => ({
        id,
        amounts,
      })),
    ).toEqual([
      { id: breakfast, amounts: { calories: 250 } },
      { id: snack, amounts: { protein: 20 } },
    ]);
    expect(healthFoods(records, "2026-11-22")).toEqual([]);
  });

  test("names a group without a name Apple Health", () => {
    const [food] = healthFoods(
      [quantity({ date: "2026-11-20", group: snack, carbs: 30 })],
      "2026-11-20",
    );
    expect(food?.name).toBe("Apple Health");
    expect(food?.summary).toBe("30 g carbs");
  });

  test("rounds the summary to two places and keeps the exact sum in amounts", () => {
    const records = [
      quantity({ date: "2026-11-20", group: snack, protein: 0.1 }),
      quantity({ date: "2026-11-20", group: snack, protein: 0.2 }),
      quantity({ date: "2026-11-20", group: snack, fat: 1.234 }),
    ];
    const [food] = healthFoods(records, "2026-11-20");
    expect(food?.amounts.protein).toBeCloseTo(0.3, 10);
    expect(food?.amounts.fat).toBe(1.234);
    expect(food?.summary).toBe("0.3 g protein · 1.23 g fat");
  });

  test("counts a zero quantity as recorded", () => {
    const [food] = healthFoods(
      [quantity({ date: "2026-11-20", group: snack, calories: 0 })],
      "2026-11-20",
    );
    expect(food?.amounts).toEqual({ calories: 0 });
    expect(food?.summary).toBe("0 kcal");
  });
});
