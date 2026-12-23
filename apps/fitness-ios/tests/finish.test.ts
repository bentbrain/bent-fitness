import { describe, expect, test } from "bun:test";
import { createWorkout, defaultSettings, settingsId } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { FinishKeeper, SetClockStore } from "../src/logic/finish";
import type { FinishAlerts, FinishAnswer } from "../src/logic/finish";
import type { SyncState } from "../src/data/sync-engine";
import { applySetChange } from "../src/screens/week/workout/session";

const minute = 60_000;
const day = "2026-01-05";
const start = Date.parse(`${day}T10:00:00.000Z`);
const settings = defaultSettings(day, "UTC");
const routine = settings.routines[0];
if (!routine) throw new Error("Missing routine");
const fresh = createWorkout(settings, routine, day, false, []);
const withDone = (left: number): Workout => {
  let remaining = fresh.exercises.flatMap(({ sets }) => sets).length - left;
  return {
    ...fresh,
    startedAt: new Date(start - 40 * minute).toISOString(),
    exercises: fresh.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, done: remaining-- > 0 })),
    })),
  };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A synthetic account with one workout, a clock the test moves and a record of every notification call. */
function setup(workout: Workout, options: { online?: boolean; draft?: boolean; kept?: string } = {}) {
  let now = start;
  let entry: RecordEntry = { id: "w1", revision: 1, data: workout, updatedAt: new Date(start).toISOString() };
  let online = options.online ?? true;
  let enabled = true;
  let allowed = true;
  let stored = options.kept ?? null;
  let answers: FinishAnswer[] = [];
  let timer: { run: () => void; at: number } | null = null;
  const listeners = new Set<() => void>();
  const sent: (FinishAlerts | null)[] = [];
  const notices: string[] = [];
  let refreshes = 0;
  let onRefresh = () => undefined as void;
  const state = () =>
    ({
      settings,
      records: [{ id: settingsId, revision: 1, data: settings, updatedAt: new Date(start).toISOString() }, entry],
      ready: true,
      loaded: true,
      conflict: null,
      rejected: null,
    }) as unknown as SyncState;
  const change = (data: Workout) => {
    entry = { ...entry, revision: entry.revision + 1, data, updatedAt: new Date(now).toISOString() };
    for (const listener of listeners) listener();
  };
  const clocks = new SetClockStore({
    get: () => stored,
    set: (value) => {
      stored = value;
    },
  });
  const keeper = new FinishKeeper({
    owner: "user_a",
    engine: {
      getState: state,
      latest: () => ({ revision: entry.revision, data: entry.data }),
      put: (data: Entity | null, _id, revision) => {
        if (data?.kind !== "workout" || revision !== entry.revision) return false;
        change(data);
        return true;
      },
      refresh: async () => {
        refreshes += 1;
        onRefresh();
        for (const listener of listeners) listener();
        return online;
      },
    },
    clocks,
    center: {
      scheduleFinish: async (alerts) => {
        if (allowed) sent.push(alerts);
        return allowed ? "scheduled" : "denied";
      },
      cancelFinish: async () => void sent.push(null),
      showFinished: async (title) => void notices.push(title),
      takeFinishAnswers: () => answers.splice(0),
    },
    enabled: () => enabled,
    signedIn: () => true,
    holdEnd: () => null,
    hasDraft: () => options.draft ?? false,
    now: () => now,
    timers: {
      set: (run, ms) => {
        timer = { run, at: now + ms };
        return 1 as unknown as ReturnType<typeof setTimeout>;
      },
      clear: () => {
        timer = null;
      },
    },
  });
  listeners.add(keeper.update);
  clocks.subscribe(keeper.update);
  keeper.update();
  return {
    keeper,
    clocks,
    sent,
    notices,
    change,
    stored: () => stored,
    refreshes: () => refreshes,
    timer: () => timer,
    workout: () => entry.data as Workout,
    /** Another device's change, seen at the next load. */
    elsewhere: (data: Workout) => {
      onRefresh = () => {
        entry = { ...entry, revision: entry.revision + 1, data, updatedAt: new Date(now).toISOString() };
        onRefresh = () => undefined;
      };
    },
    connect: () => {
      online = true;
    },
    allow: (next: boolean) => {
      allowed = next;
      keeper.update();
    },
    turnOff: () => {
      enabled = false;
      keeper.update();
    },
    press: (answer: Partial<FinishAnswer>) => {
      answers = [{ owner: "user_a", workoutId: "W1", action: "finish", endAt: start, ...answer }];
      keeper.update();
    },
    async to(minutes: number) {
      now = start + minutes * minute;
      if (timer && timer.at <= now) timer.run();
      else keeper.update();
      await settle();
    },
  };
}

describe("finish reminders on the iPhone", () => {
  test("follow the last set, and move when another is marked", async () => {
    const workout = withDone(2);
    const account = setup(workout);
    await settle();
    expect(account.sent).toHaveLength(1);
    expect(account.sent[0]).toMatchObject({ workoutId: "w1", day, endAt: start });
    expect(account.sent[0]?.finishLabel).toMatch(/^Finish at 10:00/);
    expect(account.sent[0]?.alerts.map(({ at }) => (at - start) / minute)).toEqual([15, 45]);
    account.keeper.update();
    await settle();
    expect(account.sent).toHaveLength(1);
    const ei = workout.exercises.length - 1;
    const si = (workout.exercises[ei]?.sets.length ?? 0) - 2;
    account.change(applySetChange(workout, ei, si, { done: true }, { startRest: true, now: start }));
    await settle();
    expect(account.sent).toHaveLength(2);
    expect(account.sent[1]?.alerts[0]?.at).toBeGreaterThan(start + 15 * minute);
  });

  test("a workout with nothing done is asked about, with no time to finish at", async () => {
    const account = setup(fresh);
    await settle();
    expect(account.sent[0]).toMatchObject({ endAt: null, finishLabel: null });
    expect(account.sent[0]?.alerts[0]?.body).toBe("Strength A is still open with no sets done.");
  });

  test("stop with Still training, the setting, finishing and the end of the sign-in", async () => {
    const quiet = setup(withDone(0));
    quiet.press({ action: "training" });
    await settle();
    expect(quiet.sent.at(-1)).toBeNull();
    await quiet.to(60);
    expect(quiet.workout().finishedAt).toBeNull();
    // Relaunching keeps the choice.
    const again = setup(withDone(0), { kept: quiet.stored() ?? "" });
    await settle();
    expect(again.sent).toEqual([null]);

    const off = setup(withDone(0));
    off.turnOff();
    await settle();
    expect(off.sent.at(-1)).toBeNull();
    await off.to(60);
    expect(off.workout().finishedAt).toBeNull();

    const ended = setup(withDone(0));
    await settle();
    ended.keeper.stop();
    await settle();
    expect(ended.sent.at(-1)).toBeNull();
    ended.change(withDone(1));
    await settle();
    expect(ended.sent.at(-1)).toBeNull();
  });

  test("Finish on a reminder saves the last set's time and skips the sets left", async () => {
    const account = setup(withDone(3));
    account.press({});
    await settle();
    expect(account.workout().finishedAt).toBe(new Date(start).toISOString());
    expect(account.workout().exercises.at(-1)?.sets.at(-1)?.skipped).toBe(true);
    expect(account.sent.at(-1)).toBeNull();
  });

  test("a reminder from before another set, another workout or another account finishes nothing", () => {
    const account = setup(withDone(0));
    account.press({ endAt: start - minute });
    account.press({ workoutId: "w2" });
    account.press({ owner: "user_b" });
    expect(account.workout().finishedAt).toBeNull();
  });
});

describe("finishing for the person", () => {
  test("ends the workout at its last set after 30 minutes and says so", async () => {
    const account = setup(withDone(0));
    expect(account.timer()?.at).toBe(start + 30 * minute);
    await account.to(29);
    expect(account.workout().finishedAt).toBeNull();
    await account.to(30);
    expect(account.workout().finishedAt).toBe(new Date(start).toISOString());
    expect(account.notices).toEqual(["Strength A finished"]);
    expect(account.sent.at(-1)).toBeNull();
  });

  test("schedules the reminders once notifications are allowed", async () => {
    const account = setup(withDone(1));
    account.allow(false);
    account.change(withDone(0));
    await settle();
    const before = account.sent.length;
    account.allow(true);
    await settle();
    expect(account.sent.length).toBe(before + 1);
    expect(account.sent.at(-1)?.alerts.map(({ at }) => at)).toEqual([start + 3 * minute, start + 15 * minute]);
    account.keeper.update();
    await settle();
    expect(account.sent.length).toBe(before + 1);
  });

  test("never ends a workout with sets left", async () => {
    const account = setup(withDone(1));
    await account.to(600);
    expect(account.workout().finishedAt).toBeNull();
    expect(account.refreshes()).toBe(0);
  });

  test("loads other devices' changes first, so a set undone elsewhere keeps it open", async () => {
    const account = setup(withDone(0));
    account.elsewhere(withDone(1));
    await account.to(30);
    expect(account.workout().finishedAt).toBeNull();
    expect(account.notices).toEqual([]);
  });

  test("waits a minute between tries while offline, then finishes at the same time", async () => {
    const account = setup(withDone(0), { online: false });
    await account.to(30);
    expect(account.workout().finishedAt).toBeNull();
    expect(account.refreshes()).toBe(1);
    expect(account.timer()?.at).toBe(start + 31 * minute);
    account.connect();
    await account.to(31);
    expect(account.workout().finishedAt).toBe(new Date(start).toISOString());
  });

  test("leaves a workout with typed values that aren't saved", async () => {
    const account = setup(withDone(0), { draft: true });
    await account.to(30);
    expect(account.workout().finishedAt).toBeNull();
  });
});
