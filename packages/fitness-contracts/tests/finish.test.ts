import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings, workoutSchema } from "../src/domain";
import type { Workout } from "../src/domain";
import {
  finishCopy,
  finishPromptAt,
  finishSchedule,
  finishedWorkout,
  lateFinish,
  nextSetClock,
  parseSetClock,
  setsLeft,
} from "../src/finish";
import type { SetClock } from "../src/finish";
import { applySetChange } from "../src/timing";

const minute = 60_000;
const start = Date.parse("2026-01-05T08:00:00.000Z");
const settings = defaultSettings("2026-01-05", "UTC");
function fresh(): Workout {
  const routine = settings.routines[0];
  if (!routine) throw new Error("Missing template");
  return {
    ...createWorkout(settings, routine, "2026-01-05", false, []),
    startedAt: new Date(start).toISOString(),
  };
}
const record = (data: Workout, at: number, id = "workout-1") => ({
  id,
  data,
  updatedAt: new Date(at).toISOString(),
});
const mark = (workout: Workout, at: number, change = { done: true }) =>
  applySetChange(workout, 0, 0, change, { startRest: true, now: at });
/** Every set done but the last `left`. */
function doneBut(left: number, base = fresh()): Workout {
  let remaining = base.exercises.flatMap(({ sets }) => sets).length - left;
  return {
    ...base,
    exercises: base.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, done: remaining-- > 0 })),
    })),
  };
}
const clockFor = (workout: Workout, at: number) =>
  nextSetClock(null, record(workout, at));

describe("when the last set was marked", () => {
  test("a set marked at one time keeps it through a later sync", () => {
    const opened = clockFor(fresh(), start);
    expect(opened.setAt).toBeNull();
    const done = mark(fresh(), start + minute);
    const marked = nextSetClock(opened, record(done, start + minute));
    expect(marked.setAt).toBe(start + minute);
    // Fitness stamps the record when the save arrives, here ten minutes on.
    expect(nextSetClock(marked, record(done, start + 11 * minute))).toBe(
      marked,
    );
  });

  test("ending the rest, notes and Controlled count as activity and keep the last set's time", () => {
    const done = mark(fresh(), start + minute);
    const marked = clockFor(done, start + minute);
    const uncontrolled = {
      ...done,
      exercises: done.exercises.map((exercise) => ({
        ...exercise,
        sets: exercise.sets.map((set) => ({ ...set, controlled: false })),
      })),
    };
    for (const edited of [
      { ...done, restUntil: null },
      { ...done, notes: "Felt strong" },
      uncontrolled,
    ]) {
      const busy = nextSetClock(marked, record(edited, start + 5 * minute));
      expect(busy.setAt).toBe(start + minute);
      expect(busy.activeAt).toBe(start + 5 * minute);
    }
  });

  test("the same workout keeps its clock when its ID changes case, and another starts afresh", () => {
    const quiet = {
      ...clockFor(doneBut(0), start),
      workoutId: "abc",
      quiet: true,
    };
    expect(nextSetClock(quiet, record(doneBut(0), start + 9, "ABC"))).toBe(
      quiet,
    );
    const other = nextSetClock(quiet, record(doneBut(0), start + 9, "def"));
    expect(other).toMatchObject({ quiet: false, setAt: start + 9 });
  });

  test("a stored clock reads back, and an unreadable one is ignored", () => {
    const clock = clockFor(doneBut(1), start);
    expect(parseSetClock(JSON.stringify(clock))).toEqual(clock);
    for (const raw of [null, "", "{", "{}"])
      expect(parseSetClock(raw)).toBeNull();
  });
});

describe("finish reminders", () => {
  const minutes = (workout: Workout, clock: SetClock, hold?: number) => {
    const schedule = finishSchedule(workout, clock, hold);
    return (
      schedule && {
        reminders: schedule.reminders.map((at) => (at - start) / minute),
        finishAt: schedule.finishAt && (schedule.finishAt - start) / minute,
      }
    );
  };

  test("with every set handled, reminds after 3 and 15 minutes and finishes after 30", () => {
    const workout = doneBut(0);
    expect(minutes(workout, clockFor(workout, start))).toEqual({
      reminders: [3, 15],
      finishAt: 30,
    });
  });

  test("with sets left, waits 15 minutes past the rest and never finishes by itself", () => {
    const workout = { ...doneBut(2), restUntil: start + 3 * minute };
    expect(minutes(workout, clockFor(workout, start))).toEqual({
      reminders: [18, 48],
      finishAt: null,
    });
    const holding = { ...workout, restUntil: null };
    expect(
      minutes(holding, clockFor(holding, start), start + 4 * minute),
    ).toEqual({ reminders: [19, 49], finishAt: null });
  });

  test("a workout with every set skipped waits for the person", () => {
    const base = fresh();
    const skipped = finishedWorkout(base, start, { skipLeft: true });
    const workout = { ...skipped, finishedAt: null };
    expect(minutes(workout, clockFor(workout, start))?.finishAt).toBeNull();
  });

  test("Still training and finishing stop them", () => {
    const workout = doneBut(0);
    const clock = clockFor(workout, start);
    expect(finishSchedule(workout, { ...clock, quiet: true })).toBeNull();
    expect(finishPromptAt(workout, { ...clock, quiet: true })).toBeNull();
    expect(finishSchedule(finishedWorkout(workout, start), clock)).toBeNull();
  });

  test("the open workout asks after 5 minutes, or with the first reminder while sets are left", () => {
    const handled = doneBut(0);
    expect(finishPromptAt(handled, clockFor(handled, start))).toBe(
      start + 5 * minute,
    );
    const left = doneBut(1);
    expect(finishPromptAt(left, clockFor(left, start))).toBe(
      start + 15 * minute,
    );
    expect(finishPromptAt(fresh(), clockFor(fresh(), start))).toBeNull();
  });
});

describe("a late finish", () => {
  test("offers the last set's time once it was 5 minutes ago", () => {
    const workout = doneBut(0);
    const clock = clockFor(workout, start);
    expect(lateFinish(workout, clock, start + 5 * minute - 1)).toBeNull();
    expect(lateFinish(workout, clock, start + 5 * minute)).toBe(start);
    expect(lateFinish(workout, null, start + 60 * minute)).toBeNull();
    // Nothing done leaves no time to finish at.
    expect(
      lateFinish(fresh(), clockFor(fresh(), start), start + 60 * minute),
    ).toBeNull();
  });

  test("saves that time, skips the sets left and never ends before the start", () => {
    const workout = { ...doneBut(2), restUntil: start + minute };
    const end = start + 40 * minute;
    expect(workoutSchema.safeParse(finishedWorkout(workout, end)).success).toBe(
      false,
    );
    const finished = finishedWorkout(workout, end, { skipLeft: true });
    expect(workoutSchema.parse(finished)).toEqual(finished);
    expect(finished.finishedAt).toBe("2026-01-05T08:40:00.000Z");
    expect(finished.restUntil).toBeNull();
    expect(setsLeft(finished)).toBe(0);
    const sets = finished.exercises.flatMap((exercise) => exercise.sets);
    expect(sets.filter((set) => set.skipped)).toHaveLength(2);
    expect(finishedWorkout(workout, start - minute).finishedAt).toBe(
      workout.startedAt,
    );
  });

  test("says how many sets are left", () => {
    expect(finishCopy.prompt(doneBut(1), "6:42 pm").body).toBe(
      "Your last set was at 6:42 pm. Finishing marks the 1 set left as skipped.",
    );
    expect(finishCopy.reminder(doneBut(4), "6:42 pm").body).toBe(
      "Strength A has 4 sets left. Your last set was at 6:42 pm.",
    );
    expect(finishCopy.reminder(doneBut(0), "6:42 pm")).toEqual({
      title: "Finish Strength A?",
      body: "Every set is handled. Your last set was at 6:42 pm.",
    });
  });
});

test("the last set to handle starts no rest and ends one still running", () => {
  const workout = doneBut(1);
  const ei = workout.exercises.length - 1;
  const si = (workout.exercises[ei]?.sets.length ?? 0) - 1;
  for (const change of [{ done: true }, { skipped: true }])
    expect(
      applySetChange(
        { ...workout, restUntil: start + minute },
        ei,
        si,
        change,
        {
          startRest: true,
          now: start,
        },
      ).restUntil,
    ).toBeNull();
  // Editing a workout that's already handled leaves a rest someone started.
  expect(
    applySetChange(
      { ...doneBut(0), restUntil: start + minute },
      0,
      0,
      { controlled: true },
      { startRest: true, now: start },
    ).restUntil,
  ).toBe(start + minute);
});
