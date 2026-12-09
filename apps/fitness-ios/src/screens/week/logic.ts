import { z } from "zod";
import {
  addDays,
  completedActivity,
  formatDate,
  formatShortDate,
  nextSession,
  regularSessionId,
  runSchema,
  sameEditedData,
  scheduled,
  sessionMinutes,
} from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry, Routine, Settings, Workout } from "@bent/fitness-contracts/domain";
import { earliestDayText, keepsToCalendar } from "@bent/fitness-contracts/date-nav";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  dayInfo as weekDayInfo,
  daySessionKey,
  editableDaySessions,
  sessionKindOf,
  sessionName,
} from "@bent/fitness-contracts/week";
import type { DaySessionRef, dayInfo } from "@bent/fitness-contracts/week";
import { runText } from "../../logic/format";

/*
 * The Week tab's rules, kept apart from React Native so Bun tests cover them.
 * They follow the Fitness web app's week, plan and run pages. Weekly plan
 * progress and editing a week are shared rules in
 * `@bent/fitness-contracts/week`.
 */

export { dayInfo, planRoutine, plannedRunStatus } from "@bent/fitness-contracts/week";

/** Whether a value is a calendar day such as 2026-11-27. */
export function isDay(value: string | undefined): value is string {
  return z.iso.date().safeParse(value).success;
}

export type DayInfo = ReturnType<typeof dayInfo>;

/**
 * A day's session as the reminders and the widget name it: "Strength A"
 * with "6 exercises · about 45 min", "Easy run", or "Rest day".
 */
export function sessionText(info: DayInfo): { title: string; detail: string | null } {
  if (info.sessions.length > 1) return { title: info.name, detail: info.sessions.map(({ name }) => name).join(" · ") };
  const { plan } = info;
  if (plan.type === "strength") {
    if (!plan.routine) return { title: info.name, detail: "Strength session" };
    const count = plan.routine.exercises.length;
    return {
      title: plan.routine.name,
      detail: `${count} ${count === 1 ? "exercise" : "exercises"} · about ${sessionMinutes(plan.routine, plan.intro)} min`,
    };
  }
  return { title: plan.type === "run" ? info.name : "Rest day", detail: null };
}

/** "Next: Mon 30 Nov · Strength B" for the first session after `day`, or null with none in the next two weeks. */
export function nextSessionText(settings: Settings, records: RecordEntry[], day: string) {
  const upcoming = nextSession(settings, addDays(day, 1), records);
  if (!upcoming) return null;
  const name = sessionName(upcoming.plan);
  return `Next: ${formatShortDate(upcoming.date)} · ${name}`;
}

/** The unfinished workout, if one is in progress. Only one runs at a time. */
export function activeWorkout(records: RecordEntry[]) {
  return records.find((record) => record.data.kind === "workout" && !record.data.finishedAt);
}

/**
 * The workouts with a Live Activity showing that are no longer in progress.
 * IDs compare without case, since a workout an older build started on the
 * Watch shows under its upper-case ID until Fitness returns it in lower case.
 */
export function finishedActivities(showing: readonly string[], records: readonly RecordEntry[]) {
  const open = new Set(
    records.flatMap((record) =>
      record.data.kind === "workout" && !record.data.finishedAt ? [record.id.toLowerCase()] : [],
    ),
  );
  return showing.filter((id) => !open.has(id.toLowerCase()));
}

/** How many of a workout's sets are done or skipped. */
export function workoutProgress(workout: Workout) {
  const sets = workout.exercises.flatMap((exercise) => exercise.sets);
  const handled = sets.filter((set) => set.done || set.skipped).length;
  return { handled, total: sets.length, fraction: sets.length ? handled / sets.length : 0 };
}

/** The save state, in the words of the Fitness web header. */
export function saveStatus(sync: { online: boolean; saving: boolean; error: string; pending: number; ready: boolean }) {
  if (!sync.online) return "Offline · pending on device";
  if (sync.saving) return "Saving…";
  if (sync.error) return "Needs attention";
  if (sync.pending) return `${sync.pending} pending`;
  return sync.ready ? "Saved" : "Loading…";
}

// The workout plan page

/** The plan page's main action and the note under it. */
export function planAction(settings: Settings, routine: Routine, date: string, today: string, intro: boolean) {
  // A future plan is done today, so it uses today's introduction setting.
  const workoutDate = date > today ? today : date;
  const workoutIntro = scheduled(settings, workoutDate).intro;
  const label =
    date > today ? "Do this workout today" : date < today ? `Log workout for ${formatDate(date)}` : "Start workout";
  const note =
    date > today
      ? `This starts ${routine.name} now and records it for today, ${formatDate(today)}.${
          workoutIntro === intro
            ? ""
            : workoutIntro
              ? " Today is in your introduction weeks, so each exercise has up to 2 sets."
              : " Today uses full sets."
        }`
      : date < today
        ? `Log workout opens a workout dated ${formatDate(date)} for results you have already done. Do this workout today records it for ${formatDate(today)}.`
        : null;
  return { workoutDate, label, note };
}

// Recording a run

/** The version of a record an editor opened. Saving checks it is still current. */
export type Opened<T extends Entity> = { id: string; revision: number; data: T };
export type Run = Extract<Entity, { kind: "run" }>;
export type EditStatus = "current" | "changed" | "removed";

/** Whether the record still matches the version the editor opened. */
export function editStatus(
  opened: Opened<Entity> | undefined,
  current: { revision: number; data: Entity | null } | undefined,
): EditStatus {
  if (!opened) return "current";
  if (!current?.data) return "removed";
  return current.revision === opened.revision && sameEditedData(current.data, opened.data) ? "current" : "changed";
}

/** A typed number. Empty text is not a number. */
function typedNumber(text: string) {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? Number.NaN : Number(trimmed);
}

/**
 * Checks the run form and returns the run to save, or the message to show.
 * `saved` is the edited run's date, which it can keep.
 */
export function parseRun(
  values: { date: string; minutes: string; distance: string; notes: string },
  today: string,
  saved?: string,
): { run: Run } | { error: string } {
  const result = runSchema.safeParse({
    kind: "run",
    date: values.date,
    minutes: typedNumber(values.minutes),
    distanceKm: typedNumber(values.distance),
    notes: values.notes,
  });
  if (!result.success) return { error: "Enter a valid date, duration and distance." };
  if (result.data.date > today) return { error: `Record a run on ${formatDate(today)} or an earlier date.` };
  if (!keepsToCalendar(result.data.date, saved)) return { error: earliestDayText };
  return { run: result.data };
}

/** The form's starting values for a run, or for a new run on `day`. */
export function runForm(run: Run | undefined, day: string, today: string) {
  return {
    date: run?.date ?? (day > today ? today : day),
    minutes: run ? String(run.minutes) : "",
    distance: run ? String(run.distanceKm) : "",
    notes: run?.notes ?? "",
  };
}

/** "Fri 27 Nov 2026 · 30 min · 5 km" */
export function runSummary(run: Run) {
  return `${formatDate(run.date)} · ${runText(run)}`;
}

/** Finds the segment index for a horizontal touch ratio across a run timeline bar. */
export function segmentIndexAtPosition(segments: readonly { fraction: number }[], ratio: number) {
  if (!segments.length) return 0;
  const clamped = Math.max(0, Math.min(0.999999, ratio));
  let cursor = 0;
  for (const [index, segment] of segments.entries()) {
    cursor += segment.fraction;
    if (clamped < cursor) return index;
  }
  return segments.length - 1;
}

export type SegmentBounds = { x: number; width: number };

/**
 * Hit-tests a track-relative horizontal offset against measured segment bounds
 * (accounting for min-widths and gaps), falling back to proportional fractions
 * when bounds have not been measured yet.
 */
export function segmentIndexAtOffset(
  bounds: readonly (SegmentBounds | undefined)[],
  offsetX: number,
  segments: readonly { fraction: number }[],
  trackWidth: number,
) {
  if (!segments.length) return 0;
  const measured = segments.every((_, index) => {
    const rect = bounds[index];
    return rect !== undefined && rect.width > 0;
  });
  if (!measured) {
    return trackWidth > 0 ? segmentIndexAtPosition(segments, offsetX / trackWidth) : 0;
  }
  let nearest = 0;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (let index = 0; index < segments.length; index++) {
    const rect = bounds[index]!;
    if (offsetX >= rect.x && offsetX <= rect.x + rect.width) return index;
    const center = rect.x + rect.width / 2;
    const dist = Math.abs(offsetX - center);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = index;
    }
  }
  return nearest;
}

/**
 * Choosing a day in the week opens its plan in the day sheet. Another day
 * becomes the selected day first; the selected day shows its closed row
 * again, so the row is there when the sheet closes.
 */
export function chooseWeekDay(
  day: string,
  week: { date: string; setDate: (day: string) => void; showRow: () => void; openSheet: () => void },
) {
  if (day === week.date) week.showRow();
  else week.setDate(day);
  week.openSheet();
}

/**
 * One row of the week's editor: a day's header, or one of its sessions.
 * `ref` names a session the editor can change; a started, recorded or past
 * session has none and stays where it is.
 */
export type EditorRow =
  | { kind: "day"; key: string; day: string; rest: boolean }
  | {
      kind: "session";
      key: string;
      day: string;
      name: string;
      session: SessionKind;
      ref: DaySessionRef | null;
    };

/** The week as the editor lists it: each day's header followed by its sessions. */
export function weekEditorRows(settings: Settings, days: string[], today: string, records: RecordEntry[]): EditorRow[] {
  const activity = completedActivity(records);
  return days.flatMap((day): EditorRow[] => {
    const editable = new Map(editableDaySessions(settings, day, today, records).map((ref) => [ref.id, ref]));
    const sessions = weekDayInfo(settings, activity, day, today).sessions;
    return [
      { kind: "day", key: `day-${day}`, day, rest: sessions.length === 0 },
      ...sessions.map(({ plan, name }): EditorRow => {
        const id = plan.id ?? regularSessionId;
        return {
          kind: "session",
          key: daySessionKey({ day, id }),
          day,
          name,
          session: sessionKindOf(settings, plan),
          ref: editable.get(id) ?? null,
        };
      }),
    ];
  });
}

/**
 * Where a drag in the editor's list puts a session: the day whose header
 * is nearest above the drop. `destination` counts rows before the moved
 * one is taken out, as SwiftUI's `onMove` does. A drop on its own day,
 * above the first header, or of a session that can't change moves nothing.
 */
export function editorMove(
  rows: EditorRow[],
  source: number,
  destination: number,
): { ref: DaySessionRef; day: string } | null {
  const row = rows[source];
  if (row?.kind !== "session" || !row.ref) return null;
  const above = rows.slice(0, destination).filter((_, index) => index !== source);
  const header = above.findLast((item) => item.kind === "day");
  if (!header || header.day === row.day) return null;
  return { ref: row.ref, day: header.day };
}
