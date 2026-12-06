/**
 * The Logbook building blocks both apps share: the session kinds and their
 * colours, the status circle's states and words, and the totals ring.
 * The website and the iPhone app draw them from these rules, so a state
 * reads the same everywhere. Shape carries the state and colour repeats
 * it; the session colour stays on the session mark and never on the circle.
 */

/** The session kinds, each with one colour token (`session-<kind>`). */
export const sessionKinds = ["a", "b", "c", "run", "other"] as const;
export type SessionKind = (typeof sessionKinds)[number];

/** The states of the status circle. */
export const planStates = [
  "planned",
  "inProgress",
  "done",
  "notRecorded",
  "skipped",
  "rest",
] as const;
export type PlanState = (typeof planStates)[number];

/** The words each state replaces, for screen readers and hover titles. */
export const planStateLabels: Record<PlanState, string> = {
  planned: "Planned",
  inProgress: "In progress",
  done: "Done",
  notRecorded: "Not recorded",
  skipped: "Skipped",
  rest: "Rest day",
};

/** The circle's label, with the added modifier when the session was added. */
export function planStateLabel(state: PlanState, added = false): string {
  const label = planStateLabels[state];
  return added ? `Added, ${label.toLowerCase()}` : label;
}

/**
 * The colour token each state draws in. Planned, skipped and rest are
 * muted, in progress is emphasis, done is done and not recorded is missed.
 * On a volt surface every state draws in `volt-foreground`.
 */
export const planStateTones: Record<
  PlanState,
  "muted" | "emphasis" | "done" | "missed"
> = {
  planned: "muted",
  inProgress: "emphasis",
  done: "done",
  notRecorded: "missed",
  skipped: "muted",
  rest: "muted",
};

/** One session in a totals ring: done, still planned or not recorded. */
export type RingSegment = {
  kind: SessionKind;
  state: "done" | "planned" | "notRecorded";
  added?: boolean;
};

/** The planned sessions of a ring and how many of them are done. Added sessions count apart. */
function plannedTotals(segments: readonly RingSegment[]) {
  const planned = segments.filter((segment) => !segment.added);
  return {
    planned: planned.length,
    done: planned.filter((segment) => segment.state === "done").length,
    added: segments.length - planned.length,
  };
}

/** The count in the centre of a totals ring: planned sessions done of planned, such as `2/3`. */
export function ringCount(segments: readonly RingSegment[]): string {
  const { done, planned } = plannedTotals(segments);
  return `${done}/${planned}`;
}

/**
 * A totals ring's label, for example "Strength: 2 of 3 planned done,
 * 1 added, 1 not recorded".
 */
export function ringLabel(
  title: string,
  segments: readonly RingSegment[],
): string {
  const { done, planned, added } = plannedTotals(segments);
  const missed = segments.filter(
    (segment) => segment.state === "notRecorded",
  ).length;
  const parts = [`${done} of ${planned} planned done`];
  if (added) parts.push(`${added} added`);
  if (missed) parts.push(`${missed} not recorded`);
  return `${title}: ${parts.join(", ")}`;
}

/** The letter on each session kind's mark, so a session reads without its colour. */
const sessionMarks: Record<SessionKind, string> = {
  a: "A",
  b: "B",
  c: "C",
  run: "R",
  other: "O",
};

/** The letter a session kind's mark shows: A, B or C for the routines, R for a run and O for anything else. */
export function sessionMark(kind: SessionKind): string {
  return sessionMarks[kind];
}
