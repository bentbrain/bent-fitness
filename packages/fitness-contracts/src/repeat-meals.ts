import {
  addDays,
  formatDate,
  mealNutrientValues,
  mealSchema,
  nutrients,
  sameMealAmounts,
} from "./domain";
import type { Entity } from "./domain";

type Meal = Extract<Entity, { kind: "meal" }>;
type Logged = { id: string; data: Entity | null; updatedAt?: string };

/** Food logged earlier, with the record it came from. */
export type LoggedMeal = { id: string; data: Meal };

/** The wording both apps use for repeating logged food. */
export const repeatCopy = {
  open: "Repeat meals",
  title: "Repeat meals",
  recent: "Recent",
  byDate: "By date",
  loggedOn: "Logged on",
  noRecent: "No food logged yet.",
} as const;

/** The line under the sheet's title: the day the chosen meals go to. */
export function repeatAddsTo(date: string) {
  return `Adds to ${formatDate(date)}`;
}

/** What the By date list says for a day with no food. */
export function repeatNoneOn(date: string) {
  return `No food recorded for ${formatDate(date)}.`;
}

/** How many recent meals the Recent list offers. */
const recentLimit = 8;

/** Whether two logged meals read the same: name, amounts and nutrition source. */
function sameLoggedMeal(a: Meal, b: Meal) {
  return (
    sameMealAmounts(a, b) &&
    a.nutrition?.source === b.nutrition?.source &&
    a.nutrition?.confidence === b.nutrition?.confidence
  );
}

/**
 * The most recently logged meals, newest day first, each listed once: food
 * logged again with the same name, amounts and source shows as one meal.
 */
export function recentMeals(records: readonly Logged[]): LoggedMeal[] {
  const logged = records.flatMap((record) =>
    record.data?.kind === "meal"
      ? [{ id: record.id, data: record.data, updatedAt: record.updatedAt }]
      : [],
  );
  logged.sort(
    (a, b) =>
      b.data.date.localeCompare(a.data.date) ||
      (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
  );
  const recent: LoggedMeal[] = [];
  for (const { id, data } of logged) {
    if (recent.some((meal) => sameLoggedMeal(meal.data, data))) continue;
    recent.push({ id, data });
    if (recent.length === recentLimit) break;
  }
  return recent;
}

/** Every meal logged on `date`, in the order it was recorded. */
export function mealsLoggedOn(
  records: readonly Logged[],
  date: string,
): LoggedMeal[] {
  return records.flatMap((record) =>
    record.data?.kind === "meal" && record.data.date === date
      ? [{ id: record.id, data: record.data }]
      : [],
  );
}

/** The day the By date list opens on: the day before the one being logged. */
export function repeatFromDate(date: string) {
  return addDays(date, -1);
}

/** Portion sizes step by a half, from half a portion to five. */
const portionStep = 0.5;
const portionMax = 5;

/**
 * `meal` logged again on `date` at `portion` times its amounts. Its name,
 * nutrients and nutrition source stay; scaled amounts round to a tenth.
 * Undefined when the scaled amounts are past what a meal can record.
 */
export function repeatedMeal(
  meal: Meal,
  date: string,
  portion = 1,
): Meal | undefined {
  const scale = (value: number) =>
    portion === 1 ? value : Math.round(value * portion * 10) / 10;
  const values = mealNutrientValues(meal);
  for (const nutrient of nutrients) {
    const value = values[nutrient];
    if (value !== undefined) values[nutrient] = scale(value);
  }
  const result = mealSchema.safeParse({
    ...meal,
    date,
    calories: scale(meal.calories),
    protein: scale(meal.protein),
    ...values,
  });
  return result.success ? result.data : undefined;
}

/**
 * The portion one step smaller or larger, or undefined at the limit or when
 * the meal's amounts would pass what a meal can record.
 */
export function steppedPortion(
  meal: Meal,
  portion: number,
  step: -1 | 1,
): number | undefined {
  const next = portion + step * portionStep;
  if (next < portionStep || next > portionMax) return undefined;
  return repeatedMeal(meal, meal.date, next) ? next : undefined;
}

/** "×1.5" */
export function portionLabel(portion: number) {
  return `×${portion}`;
}

/** How a screen reader names a portion: "1.5 portions". */
export function spokenPortion(portion: number) {
  return `${portion} ${portion === 1 ? "portion" : "portions"}`;
}

/** The name of the button that makes a meal's portion smaller or larger. */
export function portionStepLabel(name: string, step: -1 | 1) {
  return `${step < 0 ? "Smaller" : "Larger"} portion of ${name}`;
}

/** The words on the button that adds the chosen meals. */
export function addMealsLabel(count: number) {
  if (count === 0) return "Add meals";
  return `Add ${count} ${count === 1 ? "meal" : "meals"}`;
}

/** A meal chosen to repeat, with its portion. `id` names its source record. */
export type RepeatPick = { id: string; meal: Meal; portion: number };

/**
 * Adds each chosen meal to `date` in order. `put` stores one and reports
 * whether it was stored. Adding stops at the first meal that isn't stored,
 * and `left` holds it and the meals after it, so trying again with `left`
 * never adds a meal twice. Source meals and Saved meals are never changed.
 */
export function repeatMeals<T extends RepeatPick>(
  picks: readonly T[],
  date: string,
  put: (meal: Meal) => boolean,
): { added: Meal[]; left: T[] } {
  const added: Meal[] = [];
  for (const [index, pick] of picks.entries()) {
    const meal = repeatedMeal(pick.meal, date, pick.portion);
    if (!meal || !put(meal)) return { added, left: picks.slice(index) };
    added.push(meal);
  }
  return { added, left: [] };
}

/** "Oats" or "3 meals" */
function mealWords(meals: readonly Pick<Meal, "name">[]) {
  const [first] = meals;
  return meals.length === 1 && first ? first.name : `${meals.length} meals`;
}

/**
 * The message after adding chosen meals to `date`. When some weren't added,
 * it says which, and they stay chosen so the person can try again.
 */
export function repeatedMessage(
  added: readonly Pick<Meal, "name">[],
  left: readonly Pick<Meal, "name">[],
  date: string,
) {
  const done = added.length
    ? `Added ${mealWords(added)} for ${formatDate(date)}.`
    : "";
  if (!left.length) return done;
  const missing = `${mealWords(left)} ${left.length === 1 ? "wasn't" : "weren't"} added. Try again to add ${left.length === 1 ? "it" : "them"}.`;
  return done ? `${done} ${missing}` : missing;
}
