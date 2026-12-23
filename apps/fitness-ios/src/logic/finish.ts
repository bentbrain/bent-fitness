import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import {
  canFinishEarlier,
  finishCopy,
  finishSchedule,
  finishedWorkout,
  nextSetClock,
  parseSetClock,
} from "@bent/fitness-contracts/finish";
import type { SetClock } from "@bent/fitness-contracts/finish";
import { timeOfDay } from "@bent/fitness-contracts/timing";
import type { SyncEngine } from "../data/sync-engine";
import { activeWorkout } from "../screens/week/logic";

/*
 * Reminders to finish a strength workout, and finishing one for the person
 * once every set is handled and the reminders went unanswered. The rules
 * and words are in `@bent/fitness-contracts/finish`; this keeps the
 * iPhone's notifications in step with them, apart from React Native for
 * Bun tests.
 */

/** The finish reminders for one workout. Times are milliseconds since 1970. */
export type FinishAlerts = {
  owner: string;
  workoutId: string;
  /** The workout's day, which its screen returns to. */
  day: string;
  /** The end time "Finish at" saves, or null while there's no done set to finish at. */
  endAt: number | null;
  /** The label of the button that finishes the workout at `endAt`. */
  finishLabel: string | null;
  alerts: { at: number; title: string; body: string }[];
};

/** A button pressed on a finish reminder, on the iPhone or its copy on the Apple Watch. */
export type FinishAnswer = {
  owner: string;
  workoutId: string;
  action: "finish" | "training";
  endAt: number | null;
};

export type FinishCenter = {
  /**
   * Replaces the finish reminders, keeping the same ones already pending or
   * shown. Resolves "denied" while notifications aren't allowed.
   */
  scheduleFinish(alerts: FinishAlerts): Promise<"scheduled" | "denied">;
  /** Removes pending and shown finish reminders. */
  cancelFinish(): Promise<void>;
  /** Says a workout was finished for the person. */
  showFinished(title: string, body: string): Promise<void>;
  /** The buttons pressed since this was last called. */
  takeFinishAnswers(): FinishAnswer[];
};

type ActiveRecord = RecordEntry & { data: Workout };

function workoutInProgress(records: RecordEntry[]): ActiveRecord | null {
  const record = activeWorkout(records);
  return record?.data.kind === "workout" ? { ...record, data: record.data } : null;
}

/** Holds the workout's set clock for the screens and the Watch, and keeps it on this iPhone. */
export class SetClockStore {
  private clock: SetClock | null = null;
  private read = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: { get(): string | null; set(value: string): void }) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get = () => {
    if (!this.read) {
      this.read = true;
      try {
        this.clock = parseSetClock(this.storage.get());
      } catch {
        this.clock = null;
      }
    }
    return this.clock;
  };

  /** Notes the workout as the records now show it. */
  note(record: ActiveRecord) {
    const next = nextSetClock(this.get(), record);
    this.set(next);
    return next;
  }

  /** Still training: no more reminders for this workout. */
  keepTraining(workoutId: string) {
    const clock = this.get();
    if (clock?.workoutId !== workoutId.toLowerCase() || clock.quiet) return;
    this.set({ ...clock, quiet: true });
  }

  private set(next: SetClock) {
    if (next === this.clock) return;
    this.clock = next;
    try {
      this.storage.set(JSON.stringify(next));
    } catch {
      // The clock still counts until the app closes.
    }
    for (const listener of this.listeners) listener();
  }
}

/** The clock when it belongs to this workout. */
export function clockOf(clock: SetClock | null, workoutId: string) {
  return clock?.workoutId === workoutId.toLowerCase() ? clock : null;
}

type Deps = {
  owner: string;
  engine: Pick<SyncEngine, "getState" | "latest" | "put" | "refresh">;
  clocks: SetClockStore;
  center: FinishCenter | null;
  /** Whether finish reminders are on. */
  enabled: () => boolean;
  /** Whether this sign-in is still the current one. */
  signedIn: () => boolean;
  /** When the hold running for the workout ends. */
  holdEnd: (workoutId: string) => number | null;
  /** Whether values typed for the workout aren't saved to it yet. */
  hasDraft: (workoutId: string) => boolean;
  now?: () => number;
  timers?: {
    set: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clear: (timer: ReturnType<typeof setTimeout>) => void;
  };
};

/** How long to wait before trying again to finish a workout that couldn't be checked with Fitness. */
const retryMs = 60_000;

/**
 * Follows the workout in progress: schedules its reminders, acts on the
 * buttons pressed on them, and finishes it once its time has come. Call
 * `update` whenever the records, the hold, the setting or the answers may
 * have changed and when the app returns to the foreground.
 */
export class FinishKeeper {
  private stopped = false;
  private running = false;
  private again = false;
  private checking = false;
  private retryAt = 0;
  private sent: string | null | undefined;
  /** The notification calls run one after another, so an older one never lands last. */
  private sending: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly now: () => number;
  private readonly timers: NonNullable<Deps["timers"]>;

  constructor(private readonly deps: Deps) {
    this.now = deps.now ?? Date.now;
    this.timers = deps.timers ?? { set: setTimeout, clear: clearTimeout };
  }

  /** Runs once more when acting on the workout changes it, rather than inside itself. */
  update = () => {
    this.again = true;
    if (this.running) return;
    this.running = true;
    try {
      while (this.again) {
        this.again = false;
        this.follow();
      }
    } finally {
      this.running = false;
    }
  };

  private follow() {
    const { engine, clocks, center, signedIn } = this.deps;
    if (this.stopped || !signedIn()) return;
    const state = engine.getState();
    if (!state.ready || !state.settings) return;
    this.clearTimer();
    const record = workoutInProgress(state.records);
    if (!record) {
      center?.takeFinishAnswers();
      return this.send(null);
    }
    clocks.note(record);
    // Finishing changes the records, which runs this again.
    if (this.answer(record)) return;
    const clock = clocks.note(record);
    const { timezone } = state.settings;
    const schedule = this.deps.enabled() ? finishSchedule(record.data, clock, this.deps.holdEnd(record.id)) : null;
    if (!schedule) return this.send(null);
    const now = this.now();
    if (schedule.finishAt !== null) {
      const dueAt = Math.max(schedule.finishAt, this.retryAt);
      if (now >= dueAt) void this.finishDue();
      else this.timer = this.timers.set(this.update, dueAt - now);
    }
    const endAt = canFinishEarlier(record.data, clock) ? clock.setAt : null;
    const time = endAt === null ? null : timeOfDay(endAt, timezone);
    const text = finishCopy.reminder(record.data, time);
    this.send({
      owner: this.deps.owner,
      workoutId: record.id.toLowerCase(),
      day: record.data.date,
      endAt,
      finishLabel: time === null ? null : finishCopy.finishAt(time),
      alerts: schedule.reminders.map((at) => ({ at, ...text })),
    });
  }

  /** Ends with the sign-in, taking its reminders along. */
  stop() {
    this.stopped = true;
    this.clearTimer();
    this.sent = undefined;
    this.send(null);
  }

  /** Acts on the buttons pressed for this workout. Returns whether it was finished. */
  private answer(record: ActiveRecord) {
    let finished = false;
    for (const answer of this.deps.center?.takeFinishAnswers() ?? []) {
      if (finished || answer.owner !== this.deps.owner) continue;
      if (answer.workoutId.toLowerCase() !== record.id.toLowerCase()) continue;
      if (answer.action === "training") this.deps.clocks.keepTraining(record.id);
      // A set marked since the reminder means the person carried on.
      else if (answer.endAt !== null && answer.endAt === this.deps.clocks.get()?.setAt)
        finished = this.finish(record, answer.endAt, true);
    }
    return finished;
  }

  private finish(record: ActiveRecord, at: number, skipLeft = false) {
    return this.deps.engine.put(finishedWorkout(record.data, at, { skipLeft }), record.id, record.revision);
  }

  /**
   * Finishes a workout whose time has come, once Fitness confirms no other
   * device has changed it since. Offline, it waits and tries again.
   */
  private async finishDue() {
    const { engine, clocks, center, hasDraft, holdEnd, enabled, signedIn } = this.deps;
    if (this.checking) return;
    this.checking = true;
    this.retryAt = this.now() + retryMs;
    try {
      if (!(await engine.refresh()) || this.stopped || !signedIn() || !enabled()) return;
      const state = engine.getState();
      const record = workoutInProgress(state.records);
      if (!record || !state.settings || state.conflict || state.rejected || hasDraft(record.id)) return;
      const clock = clocks.note(record);
      const due = finishSchedule(record.data, clock, holdEnd(record.id))?.finishAt ?? null;
      if (due === null || clock.setAt === null || this.now() < due) return;
      if (!this.finish(record, clock.setAt)) return;
      const { title, body } = finishCopy.finished(record.data, timeOfDay(clock.setAt, state.settings.timezone));
      await center?.showFinished(title, body);
    } catch {
      // The next try, or the next time the app opens, finishes it.
    } finally {
      this.checking = false;
      this.update();
    }
  }

  private send(alerts: FinishAlerts | null) {
    const key = alerts && JSON.stringify(alerts);
    if (key === this.sent) return;
    this.sent = key;
    const { center } = this.deps;
    this.sending = this.sending
      .then(async () => {
        if (key !== this.sent) return;
        if (!alerts) return center?.cancelFinish();
        const result = await center?.scheduleFinish(alerts);
        // Once notifications are allowed, the next update schedules them.
        if (result === "denied" && this.sent === key) this.sent = undefined;
      })
      .catch(() => {
        // iOS refused it; the next update sends it again.
        if (this.sent === key) this.sent = undefined;
      });
  }

  private clearTimer() {
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
  }
}
