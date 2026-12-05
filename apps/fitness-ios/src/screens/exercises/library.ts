import { lastExercise, setResult } from "@bent/fitness-contracts/domain";
import type { Exercise, RecordEntry, Routine, Settings } from "@bent/fitness-contracts/domain";
import { demonstrationSearchUrl, libraryExercises } from "@bent/fitness-contracts/custom";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { sessionKindOf } from "@bent/fitness-contracts/week";

/**
 * The exercise library in display order: exercises in the user's routines
 * first, in routine order, then the rest of the catalogue and the account's
 * written exercises.
 */
export function libraryOrder(settings: Pick<Settings, "routines" | "customExercises"> | undefined): Exercise[] {
  const library = libraryExercises(settings);
  const ids = [
    ...new Set([
      ...(settings?.routines ?? []).flatMap((routine) => routine.exercises.map((item) => item.id)),
      ...library.map((item) => item.id),
    ]),
  ];
  return ids.flatMap((id) => library.filter((item) => item.id === id));
}

/** The names of the routines that include an exercise. */
export function routinesWith(routines: Routine[], id: string) {
  return routines
    .filter((routine) => routine.exercises.some((exercise) => exercise.id === id))
    .map((routine) => routine.name);
}

/** "In Strength A and Strength B", or a note that the exercise is in no routine. */
export function routinesText(names: string[]) {
  if (!names.length) return "Not in your routines";
  const last = names.at(-1);
  return names.length > 1 ? `In ${names.slice(0, -1).join(", ")} and ${last}` : `In ${last}`;
}

/** A routine's session colour. */
export function routineKind(settings: Settings, routine: Routine): SessionKind {
  return sessionKindOf(settings, { type: "strength", routine });
}

/** Each routine that includes an exercise, with its session colour, in routine order. */
export function routineSwatches(settings: Settings | undefined, id: string): { name: string; kind: SessionKind }[] {
  if (!settings) return [];
  return settings.routines
    .filter((routine) => routine.exercises.some((exercise) => exercise.id === id))
    .map((routine) => ({ name: routine.name, kind: routineKind(settings, routine) }));
}

/** The catalogue's filters: every exercise, one routine's exercises, or those in no routine. */
export type CatalogueFilter = { kind: "all" } | { kind: "routine"; id: string } | { kind: "unplanned" };

/** The exercises a filter shows, in library order. A filter for a removed routine shows every exercise. */
export function filterCatalogue(library: Exercise[], routines: Routine[], filter: CatalogueFilter) {
  if (filter.kind === "unplanned") return library.filter((exercise) => !routinesWith(routines, exercise.id).length);
  if (filter.kind === "routine") {
    const routine = routines.find((item) => item.id === filter.id);
    if (routine) return library.filter((exercise) => routine.exercises.some((item) => item.id === exercise.id));
  }
  return library;
}

/**
 * An exercise's short facts for the catalogue: "2 × 8–12 each side" from
 * the routine's prescription, "Reps" for one in no routine, or "Timed hold".
 */
export function catalogueFacts(exercise: Exercise, planned: boolean) {
  const side = exercise.side ? " each side" : "";
  if (exercise.mode === "seconds") return `Timed hold${side}`;
  return planned ? `${exercise.sets} × ${exercise.min}–${exercise.max}${side}` : `Reps${side}`;
}

/**
 * The line above a How to sheet's title: the routines that use the exercise
 * and the first one's prescription, such as "Strength B · 2 × 10–15 each side".
 */
export function howToContext(settings: Settings | undefined, id: string, prescription?: Exercise) {
  const names = routinesWith(settings?.routines ?? [], id);
  const measured = prescription ?? measuredExercise(settings, id);
  const facts = measured ? catalogueFacts(measured, Boolean(prescription) || names.length > 0) : null;
  return [names.join(", "), facts].filter(Boolean).join(" · ");
}

/** Each routine's prescription for an exercise. */
export function planEntries(routines: Routine[], id: string) {
  return routines.flatMap((routine) =>
    routine.exercises
      .filter((exercise) => exercise.id === id)
      .map((exercise) => ({ routine: routine.name, routineId: routine.id, exercise })),
  );
}

/** The prescription that decides how to record an exercise: the first routine's, or the library default. */
export function measuredExercise(settings: Pick<Settings, "routines" | "customExercises"> | undefined, id: string) {
  return (
    planEntries(settings?.routines ?? [], id)[0]?.exercise ??
    libraryExercises(settings).find((exercise) => exercise.id === id)
  );
}

/** The last completed workout's results for an exercise, or null when it has none. */
export function lastResult(
  records: RecordEntry[],
  id: string,
  units: Settings["units"],
  links?: Settings["exerciseLinks"],
  like?: Exercise,
) {
  const previous = lastExercise(records, id, links, like);
  if (!previous) return null;
  return previous.sets.map((set) => setResult(set, previous.prescription, units)).join(" · ");
}

/** The YouTube search for a written exercise's demonstration. */
export const demonstrationUrl = demonstrationSearchUrl;

/** The YouTube page for a guide's tutorial. */
export const tutorialUrl = (video: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(video)}`;
