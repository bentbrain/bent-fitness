import {
  displayLoad,
  formatDate,
  formatShortDate,
  sameEditedData,
  toKg,
  weightSchema,
} from "./domain";
import type { Entity, RecordEntry, Settings } from "./domain";

type Units = Settings["units"];
type Weight = Extract<Entity, { kind: "weight" }>;

/** A weigh-in as Bodyweight lists it: its record and its date's weight. */
export type Weigh = { id: string; date: string; kg: number };

/** A weight rounded to one decimal place, such as "80.4". */
export function roundedWeight(kg: number, units: Units) {
  return (Math.round(displayLoad(kg, units) * 10) / 10).toFixed(1);
}

/** A weight with its unit, such as "80.4 kg". */
export function shownWeight(kg: number, units: Units) {
  return `${roundedWeight(kg, units)} ${units}`;
}

/** A change in weight with its sign, such as "+0.4 kg"; "No change" when it rounds to zero. */
export function weightChange(kg: number, units: Units) {
  const shown = Math.round(displayLoad(Math.abs(kg), units) * 10) / 10;
  return shown
    ? `${kg > 0 ? "+" : "−"}${shown.toFixed(1)} ${units}`
    : "No change";
}

/** The weights the entry form accepts, in the person's units. */
export function weightLimits(units: Units) {
  return {
    min: Math.ceil(displayLoad(20, units) * 10) / 10,
    max: Math.floor(displayLoad(500, units) * 10) / 10,
  };
}

/** A weigh-in's weight as Edit fills it into the form, to two decimals. */
export function weighInValue(kg: number, units: Units) {
  return String(displayLoad(kg, units));
}

/** The wording Bodyweight's weigh-in section and form use on both apps. */
export const weighInCopy = {
  /** The heading over the shown day's weigh-in, such as "Weigh-in · Fri 20 Nov". */
  day: (date: string) => `Weigh-in · ${formatShortDate(date)}`,
  none: "No weigh-in recorded for this day.",
  form: "Record a weigh-in",
  save: "Save weigh-in",
  edit: (date: string) => `Edit weigh-in ${formatDate(date)}`,
  remove: (date: string) => `Remove weigh-in ${formatDate(date)}`,
  removeTitle: "Remove weigh-in?",
  removeQuestion: (date: string) => `Remove weigh-in for ${formatDate(date)}?`,
  /** Under the weight field: the weights it takes and what saving does. */
  hint: (units: Units) => {
    const { min, max } = weightLimits(units);
    return `From ${min} to ${max} ${units}. A new weigh-in replaces the one saved for that date.`;
  },
  saved: (kg: number, units: Units, date: string) =>
    `Saved ${shownWeight(kg, units)} for ${formatDate(date)}.`,
  removed: (date: string) => `Removed the weigh-in for ${formatDate(date)}.`,
  undo: "Undo",
  /** Undo's name for screen readers and browser agents. */
  undoLabel: (date: string) =>
    `Undo removing the weigh-in for ${formatDate(date)}`,
  restored: (kg: number, units: Units, date: string) =>
    `Restored ${shownWeight(kg, units)} for ${formatDate(date)}.`,
  restoreExists: (date: string) =>
    `There's already a weigh-in for ${formatDate(date)}, so the removed one wasn't restored.`,
  restoreFailed: "The weigh-in could not be restored. Try Undo again.",
  saveFailed: "This weigh-in could not be saved. Check the message above.",
};

/** Checks a typed weigh-in. Returns the record to save or a message. */
export function parseWeighIn(
  date: string,
  text: string,
  units: Units,
): { error: string } | { data: Weight } {
  const trimmed = text.trim().replace(",", ".");
  const value = Number(trimmed);
  const limits = weightLimits(units);
  if (!trimmed || !Number.isFinite(value))
    return { error: "Enter a valid date and weight." };
  if (value < limits.min || value > limits.max)
    return {
      error: `Enter a weight from ${limits.min} to ${limits.max} ${units}.`,
    };
  const result = weightSchema.safeParse({
    kind: "weight",
    date,
    kg: toKg(value, units),
  });
  return result.success
    ? { data: result.data }
    : { error: "Enter a valid date and weight." };
}

/** The latest weigh-in saved for a date, which Bodyweight shows for it. */
export function weighInOn(records: RecordEntry[], date: string) {
  let found: Weigh | undefined;
  for (const record of records)
    if (record.data.kind === "weight" && record.data.date === date)
      found = { id: record.id, date, kg: record.data.kg };
  return found;
}

/** The record a new weigh-in for this date replaces. */
export function replacedWeighIn(records: RecordEntry[], date: string) {
  return records.find((r) => r.data.kind === "weight" && r.data.date === date)
    ?.id;
}

/** The version of a weigh-in's record a person saw, which Edit and Remove act on. */
export type SeenWeighIn = { id: string; revision: number; data: Weight };

/**
 * A sync reset can discard changes to a different record. Keep an open
 * Undo while both the removed record and its day's weigh-in are absent.
 */
export function weighInRemovalVisible(
  notice: { editorReset: number; undo?: SeenWeighIn },
  sync: { editorReset: number; records: RecordEntry[] },
) {
  if (notice.editorReset === sync.editorReset) return true;
  const { undo } = notice;
  return Boolean(
    undo &&
    !seenWeighIn(sync.records, undo.id) &&
    !weighInOn(sync.records, undo.data.date),
  );
}

/** The version of a weigh-in's record shown on screen. */
export function seenWeighIn(
  records: RecordEntry[],
  id: string,
): SeenWeighIn | undefined {
  const record = records.find((r) => r.id === id);
  return record?.data.kind === "weight"
    ? { id: record.id, revision: record.revision, data: record.data }
    : undefined;
}

/** Saves and reads records, as each app's sync does. */
export type WeighInSync = {
  latest(id: string): { revision: number; data: Entity | null };
  put(data: Entity | null, id?: string, expectedRevision?: number): boolean;
};

/** Whether the record still matches the version the person saw. */
function seenStatus(
  seen: SeenWeighIn,
  current: { revision: number; data: Entity | null },
): "current" | "changed" | "removed" {
  if (!current.data) return "removed";
  return current.revision === seen.revision &&
    sameEditedData(current.data, seen.data)
    ? "current"
    : "changed";
}

/** Shown when an edit or removal was refused because the weigh-in moved on. */
export const weighInMovedOn = {
  saveChanged:
    "This weigh-in changed since you opened it, so your edit wasn't saved. Check the weigh-in for this date, then save again to replace it.",
  saveRemoved:
    "This weigh-in was removed since you opened it, so your edit wasn't saved. Save again to add it.",
  removeChanged:
    "This weigh-in changed since you opened it, so it wasn't removed. Check it and try again.",
  removeRemoved: "This weigh-in was already removed.",
  saveExists: (date: string) =>
    `There's already a weigh-in for ${date}. Save again to replace it.`,
};

/** Why Save didn't go ahead, for a refused save of a weigh-in for `date`. */
export function weighInRefusal(
  result: "changed" | "removed" | "exists",
  date: string,
) {
  return result === "exists"
    ? weighInMovedOn.saveExists(formatDate(date))
    : result === "changed"
      ? weighInMovedOn.saveChanged
      : weighInMovedOn.saveRemoved;
}

/**
 * What an edit saves over: the version of a date's weigh-in the person saw,
 * or `seen: null` when they saw none for that date.
 */
export type WeighInEdit = { date: string; seen: SeenWeighIn | null };

/** The weigh-in shown for `date` as an edit's target. */
export function weighInEdit(records: RecordEntry[], date: string): WeighInEdit {
  const shown = weighInOn(records, date);
  return { date, seen: (shown && seenWeighIn(records, shown.id)) ?? null };
}

/**
 * Saves a weigh-in. An edit saves only over the version of its date's
 * weigh-in the person saw: theirs at its revision and contents, or none.
 * When that weigh-in moved on, nothing is saved and `edit` is the version
 * now shown, which a second Save replaces only while it stays that version.
 * An edit moved to a date that has a weigh-in is refused as "exists" the
 * same way, so a second Save confirms replacing it. A new weigh-in
 * replaces the one saved for its date.
 */
export function saveWeighIn(
  sync: WeighInSync,
  records: RecordEntry[],
  data: Weight,
  editing?: WeighInEdit,
):
  | { result: "saved" | "failed" }
  | { result: "changed" | "removed" | "exists"; edit: WeighInEdit } {
  if (!editing)
    return {
      result: sync.put(data, replacedWeighIn(records, data.date))
        ? "saved"
        : "failed",
    };
  const edit = weighInEdit(records, data.date);
  if (editing.date !== data.date) {
    if (edit.seen) return { result: "exists", edit };
    return { result: sync.put(data) ? "saved" : "failed" };
  }
  const { seen } = editing;
  const current = seen ? seenStatus(seen, sync.latest(seen.id)) : "current";
  if (current !== "current" || (!seen && edit.seen))
    return { result: edit.seen ? "changed" : "removed", edit };
  if (!seen) return { result: sync.put(data) ? "saved" : "failed" };
  return {
    result: sync.put(data, seen.id, seen.revision) ? "saved" : "failed",
  };
}

/** Removes the weigh-in the person saw, only while it's still that version. */
export function removeWeighIn(
  sync: WeighInSync,
  seen: SeenWeighIn | undefined,
): "saved" | "changed" | "removed" | "failed" {
  if (!seen) return "removed";
  const status = seenStatus(seen, sync.latest(seen.id));
  if (status !== "current") return status;
  return sync.put(null, seen.id, seen.revision) ? "saved" : "failed";
}

/**
 * Restores the exact value while the date is still free. Keep Undo on the
 * queued removal's record so choosing the cloud version discards both.
 * After the removal syncs, the device has no revision and adds a new record.
 */
export function restoreWeighIn(
  sync: WeighInSync,
  records: RecordEntry[],
  removed: SeenWeighIn,
): "saved" | "exists" | "failed" {
  const original = sync.latest(removed.id);
  if (original.data || weighInOn(records, removed.data.date)) return "exists";
  const saved = original.revision
    ? sync.put(removed.data, removed.id, original.revision)
    : sync.put(removed.data);
  return saved ? "saved" : "failed";
}
