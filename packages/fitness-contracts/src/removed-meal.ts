import { formatDate } from "./domain";
import type { Entity } from "./domain";

type Meal = Extract<Entity, { kind: "meal" }>;

/**
 * A logged meal the person just removed. Undo logs it again as a new record
 * with the ID `restoreId`, chosen when it was removed, so pressing Undo more
 * than once adds it back once.
 */
export type RemovedMeal = { id: string; restoreId: string; data: Meal };

/** The wording both apps use for taking back a removal. */
export const removedMealCopy = { undo: "Undo" } as const;

/** The message after a logged meal is removed. */
export function removedMealMessage(meal: Pick<Meal, "name" | "date">) {
  return `Removed ${meal.name} from ${formatDate(meal.date)}.`;
}

/**
 * What happened when Undo was pressed: the meal was added back, the removed
 * entry is on its day again (as when another device's version was kept), or
 * the save failed.
 */
export type RestoredMeal = "restored" | "present" | "notRestored";

/**
 * Adds a removed meal back to its day with the same date, amounts,
 * nutrients and nutrition source. It writes only a record that doesn't
 * exist yet, so it never replaces a newer change, and it skips a meal that
 * is already back.
 */
export function restoreMeal(
  sync: {
    latest: (id: string) => { data: Entity | null };
    put: (data: Meal, id: string, expectedRevision: number) => boolean;
  },
  removed: RemovedMeal,
): RestoredMeal {
  if (sync.latest(removed.id).data) return "present";
  if (sync.latest(removed.restoreId).data) return "restored";
  return sync.put(removed.data, removed.restoreId, 0)
    ? "restored"
    : "notRestored";
}

/** The message after Undo. */
export function restoredMealMessage(
  meal: Pick<Meal, "name" | "date">,
  restored: RestoredMeal,
) {
  if (restored === "notRestored") return `${meal.name} wasn't added back.`;
  if (restored === "present")
    return `${meal.name} is already on ${formatDate(meal.date)}.`;
  return `Added ${meal.name} back to ${formatDate(meal.date)}.`;
}
