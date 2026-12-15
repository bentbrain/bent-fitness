import { z } from "zod";
import {
  addDays,
  formatDate,
  formatShortDate,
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

/** The wording both apps use for copying logged food to a day. */
export const repeatCopy = {
  open: "Copy meals",
  title: "Copy meals",
  copyTo: "Copy to",
  copyFrom: "Copy from",
  recent: "Recent",
  byDate: "By date",
  loggedOn: "Logged on",
  noRecent: "No food logged on other days yet.",
  noDestination: "Choose a day to copy to.",
  noSource: "Choose the day the meals were logged.",
} as const;

/** Where Copy meals lists meals from: recent meals or one day's meals. */
export type RepeatSource = "recent" | "date";

/**
 * How Copy meals opens from the Food day being viewed. On an earlier day
 * with food, it lists that day's meals and copies them to today. Otherwise
 * it lists recent meals and copies them to the day being viewed, with By
 * date on the day before.
 */
export function repeatStart(
  records: readonly Logged[],
  viewed: string,
  today: string,
): { source: RepeatSource; from: string; to: string } {
  if (viewed < today && mealsLoggedOn(records, viewed).length)
    return { source: "date", from: viewed, to: today };
  return { source: "recent", from: addDays(viewed, -1), to: viewed };
}

const day = z.iso.date();

/** Whether `date` is a day, as a cleared or partly typed date field isn't. */
function isDay(date: string) {
  return day.safeParse(date).success;
}

/** "today" or "Sun 4 Jan": the day meals are copied to, in a sentence. */
function dayWords(date: string, today: string) {
  return date === today ? "today" : formatShortDate(date);
}

/**
 * The line under the sheet's title: the day the chosen meals go to, or
 * undefined until Copy to holds a day.
 */
export function repeatAddsTo(date: string, today: string) {
  if (!isDay(date)) return undefined;
  return date === today
    ? `Copies to today, ${formatDate(date)}`
    : `Copies to ${formatDate(date)}`;
}

/** What the By date list says for a day with no food. */
export function repeatNoneOn(date: string) {
  return `No food recorded for ${formatDate(date)}.`;
}

/**
 * Why the chosen meals can't be copied yet, or undefined when they can:
 * both days must be dates, and a day's meals never copy onto that same day.
 */
export function repeatProblem(
  source: RepeatSource,
  from: string,
  to: string,
): string | undefined {
  if (!isDay(to)) return repeatCopy.noDestination;
  if (source === "recent") return undefined;
  if (!isDay(from)) return repeatCopy.noSource;
  if (from === to)
    return `These meals are already on ${formatDate(to)}. Choose a different day to copy to.`;
  return undefined;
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
 * Meals already on `except`, the day being copied to, are left out.
 */
export function recentMeals(
  records: readonly Logged[],
  except?: string,
): LoggedMeal[] {
  const logged = records.flatMap((record) =>
    record.data?.kind === "meal" && record.data.date !== except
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

/**
 * The words on the button that copies the chosen meals: "Copy 2 meals to
 * today", or "Copy 2 meals" until Copy to holds a day.
 */
export function copyMealsLabel(count: number, date: string, today: string) {
  if (count === 0) return repeatCopy.open;
  const meals = `Copy ${count} ${count === 1 ? "meal" : "meals"}`;
  return isDay(date) ? `${meals} to ${dayWords(date, today)}` : meals;
}

/**
 * A meal chosen to copy, with its portion. `id` names its source record and
 * keys the choice. `recent` marks a meal chosen from Recent, which stands
 * for that meal on any day rather than for one record.
 */
export type RepeatPick = {
  id: string;
  meal: Meal;
  portion: number;
  recent?: true;
};

/** The row in `recent`, the Recent list, that a meal chosen from Recent shows on. */
function recentRow(recent: readonly LoggedMeal[], pick: RepeatPick) {
  return recent.find((row) => sameLoggedMeal(row.data, pick.meal));
}

/**
 * The choice a listed meal shows: the one made for its record or, for a
 * meal chosen from Recent, the one that shows on that row. Recent lists a
 * meal logged on several days once, and the record it shows changes with
 * Copy to, so a meal chosen there stays chosen on its row. `recent` is the
 * Recent list for the day in Copy to.
 */
export function shownPick<T extends RepeatPick>(
  chosen: ReadonlyMap<string, T>,
  row: LoggedMeal,
  recent: readonly LoggedMeal[],
): T | undefined {
  const own = chosen.get(row.id);
  if (own) return own;
  for (const pick of chosen.values())
    if (pick.recent && recentRow(recent, pick)?.id === row.id) return pick;
  return undefined;
}

/**
 * The choices after setting `row` to `portion`, or clearing it with
 * undefined. A row that already shows a choice changes that choice, so
 * choosing a meal again never adds a second copy of it.
 */
export function choosePick(
  chosen: ReadonlyMap<string, RepeatPick>,
  row: LoggedMeal,
  portion: number | undefined,
  source: RepeatSource,
  shown: RepeatPick | undefined,
): Map<string, RepeatPick> {
  const next = new Map(chosen);
  const id = shown?.id ?? row.id;
  if (portion === undefined) next.delete(id);
  else
    next.set(
      id,
      shown
        ? { ...shown, portion }
        : source === "recent"
          ? { id, meal: row.data, portion, recent: true }
          : { id, meal: row.data, portion },
    );
  return next;
}

/**
 * The chosen meals that can be copied to `date`, as they will be copied.
 * `recent` is the Recent list for `date`. A meal chosen from one day is
 * left out when that day is `date`. A meal chosen from Recent copies as its
 * row shows it, and is left out when it no longer shows because it is only
 * logged on `date`. Changing Copy to never copies a meal onto its own day
 * or copies one that isn't shown.
 */
export function copyablePicks<T extends RepeatPick>(
  picks: Iterable<T>,
  recent: readonly LoggedMeal[],
  date: string,
): T[] {
  return [...picks].flatMap((pick) => {
    if (!pick.recent) return pick.meal.date === date ? [] : [pick];
    const row = recentRow(recent, pick);
    return row ? [{ ...pick, meal: row.data }] : [];
  });
}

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
 * The message after copying chosen meals to `date`. When some weren't
 * copied, it says which, and they stay chosen so the person can try again.
 */
export function repeatedMessage(
  added: readonly Pick<Meal, "name">[],
  left: readonly Pick<Meal, "name">[],
  date: string,
) {
  const done = added.length
    ? `Copied ${mealWords(added)} to ${formatDate(date)}.`
    : "";
  if (!left.length) return done;
  const missing = `${mealWords(left)} ${left.length === 1 ? "wasn't" : "weren't"} copied. Try again to copy ${left.length === 1 ? "it" : "them"}.`;
  return done ? `${done} ${missing}` : missing;
}
