import {
  formatDate,
  matchesSavedMeal,
  mealNutrientValues,
  regularSchema,
} from "./domain";
import type { Entity } from "./domain";

type Meal = Extract<Entity, { kind: "meal" }>;
type SavedMeal = Extract<Entity, { kind: "regular" }>;

/** The saved meal that keeps a logged meal for reuse. */
export function savedMealFor(meal: Meal): SavedMeal {
  return regularSchema.parse({
    kind: "regular",
    name: meal.name,
    calories: meal.calories,
    protein: meal.protein,
    nutrition: meal.nutrition,
    ...mealNutrientValues(meal),
  });
}

/** Whether Saved meals already holds a meal matching this one. */
export function hasSavedMeal(
  records: readonly { data: Entity | null }[],
  meal: Parameters<typeof matchesSavedMeal>[1],
) {
  return records.some(
    (record) =>
      record.data?.kind === "regular" && matchesSavedMeal(record.data, meal),
  );
}

/**
 * What happened when a logged meal was added to Saved meals: it was saved,
 * a matching saved meal already existed, or the save failed.
 */
export type KeptMeal = "saved" | "alreadySaved" | "notSaved";

/**
 * Adds a logged meal to Saved meals unless a matching one exists. `put`
 * stores the saved meal and reports whether it was stored. Only the saved
 * meal is written, so trying again after `notSaved` never logs the food twice.
 */
export function keepMeal(
  records: readonly { data: Entity | null }[],
  meal: Meal,
  put: (saved: SavedMeal) => boolean,
): KeptMeal {
  if (hasSavedMeal(records, meal)) return "alreadySaved";
  return put(savedMealFor(meal)) ? "saved" : "notSaved";
}

/**
 * The message after a meal is added or updated. `kept` is what happened
 * when it was also added to Saved meals, if the person asked for that.
 */
export function mealSavedMessage(
  meal: Pick<Meal, "name" | "date">,
  updated: boolean,
  kept?: KeptMeal,
) {
  const saved = `${updated ? "Updated" : "Added"} ${meal.name} for ${formatDate(meal.date)}.`;
  if (kept === "alreadySaved") return `${saved} It is already in Saved meals.`;
  if (kept === "notSaved") return `${saved} It wasn't added to Saved meals.`;
  return saved;
}

/** The message after trying again to add a logged meal to Saved meals. */
export function keptMealMessage(meal: Pick<Meal, "name">, kept: KeptMeal) {
  if (kept === "alreadySaved") return `${meal.name} is already in Saved meals.`;
  if (kept === "notSaved") return `${meal.name} wasn't added to Saved meals.`;
  return `Added ${meal.name} to Saved meals.`;
}
