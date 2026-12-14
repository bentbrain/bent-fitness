import { dayKet } from "@bent/fitness-contracts/ket";
import type { KetExpression } from "@bent/fitness-contracts/ket";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import { formatRunClock } from "@bent/fitness-contracts/running";
import { sessionKindOf, weekSessionRows } from "@bent/fitness-contracts/week";
import type { SessionFacts } from "@bent/fitness-contracts/week";
import { addDays, completedActivity, localDate } from "@bent/fitness-contracts/domain";
import type { RecordEntry, Settings, Workout } from "@bent/fitness-contracts/domain";
import { daySummary } from "../screens/food/meals";
import { activeWorkout, dayInfo, isDay, nextSessionText, sessionText, workoutProgress } from "../screens/week/logic";
import { zonedTime } from "./reminders";

/*
 * The Today widget's snapshot. The widget extension can't sign in or load
 * the account, so the app writes what the widget shows to a file both can
 * read: the plan and food for today and the next few days, each with the
 * moment its day starts in the account timezone. At midnight the widget
 * moves to the next day without the app. These rules stay apart from
 * React Native for Bun tests.
 */

/** How many days, from today, the snapshot covers. */
export const widgetDays = 7;

/** The snapshot format the widget extension reads. */
const snapshotVersion = 1;

type Tone = "default" | "done" | "missed";

/**
 * An amount eaten against its daily target. `target` is null for a nutrient
 * tracked without one. Calories and protein carry `ratio`, how far their
 * Food ring goes: 1 is one lap, and past the target the ring laps over itself.
 */
type WidgetAmount = {
  label: string;
  unit: "kcal" | "g";
  value: number;
  target: number | null;
  tone: Tone;
  ratio?: number;
};

/** A session on the day, as its Week row shows it. */
type WidgetSession = {
  name: string;
  /** The facts line, such as "about 45 min · 6 exercises", "9.26 km · 46:07" or "7/18 sets". */
  detail: string | null;
  state: PlanState;
  session: SessionKind;
  /** Present when the session was added to the day. */
  added?: true;
  /**
   * Present for a workout in progress that no planned session matches, such
   * as a repeat of a done session. The widget lists it but measures the
   * day's progress against planned sessions, as the Week rings do.
   */
  unplanned?: true;
};

export type WidgetDay = {
  day: string;
  /** When the day starts and ends in the account timezone, in milliseconds since 1970. */
  start: number;
  end: number;
  plan: {
    kind: "strength" | "run" | "rest";
    title: string;
    detail: string | null;
    state: "planned" | "done" | "inProgress" | "rest" | "missed";
    status: string;
    pebble: KetExpression;
    /** The session's colour. Rest days and older snapshots leave it out, and the widget falls back to the plan's kind. */
    session?: SessionKind;
  };
  /**
   * Each session on the day, in the Week list's order; none on a rest day.
   * Older snapshots leave it out, and the widget shows the plan instead.
   */
  sessions: WidgetSession[];
  food: { calories: WidgetAmount; protein: WidgetAmount; nutrients: WidgetAmount[] };
  /** The app links that open the day in the Week and Food tabs. */
  links: { week: string; food: string };
};

export type WidgetSnapshot =
  | { version: typeof snapshotVersion; status: "signedIn"; timezone: string; days: WidgetDay[] }
  | { version: typeof snapshotVersion; status: "settingUp" | "signedOut" };

/** The snapshot while signed out. It holds no account data, so the widget asks to sign in. */
export const signedOutSnapshot: WidgetSnapshot = { version: snapshotVersion, status: "signedOut" };

/**
 * The snapshot while a signed-in account sets up its plan. It holds no
 * account data, so the widget asks to choose a plan.
 */
export const settingUpSnapshot: WidgetSnapshot = { version: snapshotVersion, status: "settingUp" };

/** The link to `tab` at `day`, such as build.bent.fitness://food?day=2026-11-28. */
function link(scheme: string, tab: WidgetTab, day: string) {
  return `${scheme}://${tab}?day=${day}`;
}

type WidgetTab = "week" | "food";

/** The tab and day a widget link opens. */
export type WidgetLink = { tab: WidgetTab; day: string };

/** The Week or Food tab and day a widget link opens, or null for any other URL. */
export function widgetLink(url: string, scheme: string): WidgetLink | null {
  const prefix = `${scheme}://`;
  if (!url.startsWith(prefix)) return null;
  const match = /^(week|food)\?day=(\d{4}-\d{2}-\d{2})$/.exec(url.slice(prefix.length));
  const tab = match?.[1];
  const day = match?.[2];
  if ((tab !== "week" && tab !== "food") || !isDay(day)) return null;
  return { tab, day };
}

type DayInfo = ReturnType<typeof dayInfo>;

/** `{ session }`, or nothing without one. */
const withSession = (session: SessionKind | undefined) => (session ? { session } : {});

/**
 * The colour of a day's session on the widget, the Watch and the Live
 * Activity: its own kind for one session, Other for several, and none on a
 * rest day.
 */
export function daySession(settings: Settings, info: DayInfo): SessionKind | undefined {
  if (info.plan.type === "rest") return undefined;
  if (info.sessions.length > 1) return "other";
  return sessionKindOf(settings, info.plan);
}

/** The colour of a workout's session, from its routine. */
export function workoutSession(settings: Settings, workout: Workout): SessionKind {
  const routine = settings.routines.find(({ id }) => id === workout.routineId);
  return sessionKindOf(settings, { type: "strength", routine });
}

/** The plan part of a day: the session, or the workout in progress on that day. */
function dayPlan(
  settings: Settings,
  records: RecordEntry[],
  day: string,
  info: ReturnType<typeof dayInfo>,
  active: ReturnType<typeof activeWorkout>,
): WidgetDay["plan"] {
  if (active?.data.kind === "workout" && active.data.date === day) {
    const { handled, total } = workoutProgress(active.data);
    return {
      kind: "strength",
      title: active.data.name,
      detail: `${handled}/${total} sets handled`,
      state: "inProgress",
      status: "In progress",
      pebble: dayKet("inProgress"),
      session: workoutSession(settings, active.data),
    };
  }
  const { title, detail } = sessionText(info);
  return {
    kind: info.plan.type,
    title,
    detail: info.plan.type === "rest" && info.state !== "done" ? nextSessionText(settings, records, day) : detail,
    state: info.state,
    status: info.status,
    pebble: dayKet(info.state),
    ...withSession(daySession(settings, info)),
  };
}

/** A session's facts as the widget's line under its name, or null with none. */
function factsLine(facts: SessionFacts): string | null {
  switch (facts.kind) {
    case "sets":
      return `${facts.done}/${facts.total} sets`;
    case "run":
      return `${facts.km} km · ${formatRunClock(facts.seconds)}`;
    case "plan": {
      const parts = [
        facts.minutes === undefined ? undefined : `${facts.approximate ? "about " : ""}${facts.minutes} min`,
        facts.km === undefined ? undefined : `${facts.approximateKm ? "about " : ""}${facts.km} km`,
        facts.exercises === undefined
          ? undefined
          : `${facts.exercises} ${facts.exercises === 1 ? "exercise" : "exercises"}`,
        facts.maxSets === undefined ? undefined : `up to ${facts.maxSets} sets`,
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case "none":
      return null;
  }
}

/**
 * The day's sessions as the Week list shows them. A session in progress
 * shows the sets handled so far in its workout. A workout in progress on
 * the day always appears: one an older records contract saved without its
 * session link matches the day's regular session, so when that session is
 * already done, the workout follows it as an added session in progress.
 */
function daySessions(
  settings: Settings,
  records: RecordEntry[],
  day: string,
  info: ReturnType<typeof dayInfo>,
  activeRecord: ReturnType<typeof activeWorkout>,
): WidgetSession[] {
  const active = activeRecord?.data;
  const rows = weekSessionRows(settings, info, day, records, active);
  if (active?.kind === "workout" && active.date === day && !rows.some((row) => row.state === "inProgress")) {
    rows.push({
      key: "active",
      name: active.name,
      kind: workoutSession(settings, active),
      facts: { kind: "none" },
      state: "inProgress",
      added: true,
    });
  }
  return rows.map((row) => {
    const progress = row.state === "inProgress" && active?.kind === "workout" ? workoutProgress(active) : null;
    return {
      name: row.name,
      detail: progress ? `${progress.handled}/${progress.total} sets` : factsLine(row.facts),
      state: row.state,
      session: row.kind,
      ...(row.added ? { added: true as const } : {}),
      ...(row.key === "active" ? { unplanned: true as const } : {}),
    };
  });
}

/** The food part of a day: calories, protein and each tracked nutrient against its target. */
export function dayFood(settings: Settings, records: RecordEntry[], day: string): WidgetDay["food"] {
  const summary = daySummary(records, day, settings);
  return {
    calories: {
      label: "Calories",
      unit: "kcal",
      value: summary.calories.value,
      target: summary.calories.target,
      tone: summary.calories.over ? "missed" : "default",
      ratio: summary.calories.status.ratio,
    },
    protein: {
      label: "Protein",
      unit: "g",
      value: summary.protein.value,
      target: summary.protein.target,
      tone: summary.protein.reached ? "done" : "default",
      ratio: summary.protein.status.ratio,
    },
    nutrients: summary.nutrients.map((nutrient) => ({
      label: nutrient.label,
      unit: "g",
      value: nutrient.value,
      target: nutrient.target,
      tone: nutrient.tone,
    })),
  };
}

/**
 * The snapshot at `now`: today and the following days in the account
 * timezone, each with its plan, its food against the targets and its links.
 * `scheme` is the app's URL scheme.
 */
export function widgetSnapshot(
  settings: Settings,
  records: RecordEntry[],
  now: number,
  scheme: string,
): WidgetSnapshot {
  const timezone = settings.timezone;
  const today = localDate(timezone, new Date(now));
  const activity = completedActivity(records);
  const active = activeWorkout(records);
  const days = Array.from({ length: widgetDays }, (_, index) => addDays(today, index)).map((day): WidgetDay => {
    const info = dayInfo(settings, activity, day, today);
    return {
      day,
      start: zonedTime(day, 0, timezone),
      end: zonedTime(addDays(day, 1), 0, timezone),
      plan: dayPlan(settings, records, day, info, active),
      sessions: daySessions(settings, records, day, info, active),
      food: dayFood(settings, records, day),
      links: { week: link(scheme, "week", day), food: link(scheme, "food", day) },
    };
  });
  return { version: snapshotVersion, status: "signedIn", timezone, days };
}

/** The widget's snapshot file. Each change asks iOS to refresh the widget. */
export type WidgetStore = {
  /** Replaces the snapshot. */
  save(json: string): Promise<void>;
  /** Deletes the snapshot. */
  clear(): Promise<void>;
};

type SignOutResult = "saved" | "cleared" | "unchanged" | "failed";

/**
 * Writes snapshots one at a time, in order. Each snapshot belongs to the
 * sign-in generation that built it. Signing out raises the lowest
 * generation allowed to write, so snapshots still waiting from the
 * outgoing sign-in are dropped, then replaces the file with the signed-out
 * snapshot. If that write fails it deletes the file instead, and if that
 * fails too the next sign-out call tries again. A snapshot the same as the
 * last one written is skipped.
 */
export class WidgetPublisher {
  private chain: Promise<unknown> = Promise.resolve();
  /** Snapshots from a sign-in generation below this one are never written. */
  private minimum = 0;
  private last: string | null = null;

  constructor(private readonly store: WidgetStore | null) {}

  /** Writes the snapshot of the sign-in `generation` unless that sign-in has ended. */
  publish(snapshot: WidgetSnapshot, generation: number): Promise<"saved" | "unchanged"> {
    const json = JSON.stringify(snapshot);
    return this.enqueue(async (store) => {
      if (generation < this.minimum || json === this.last) return "unchanged";
      try {
        await store.save(json);
        this.last = json;
        return "saved";
      } catch {
        this.last = null;
        return "unchanged";
      }
    }, "unchanged");
  }

  /**
   * Removes account data from the widget for every sign-in before
   * `generation`, the first generation after the session closed. Resolves
   * "failed" when neither the signed-out snapshot nor deleting the file
   * worked, so the caller can report it and try again later.
   */
  signOut(generation: number): Promise<SignOutResult> {
    this.minimum = Math.max(this.minimum, generation);
    const json = JSON.stringify(signedOutSnapshot);
    return this.enqueue(async (store): Promise<SignOutResult> => {
      if (json === this.last) return "unchanged";
      try {
        await store.save(json);
        this.last = json;
        return "saved";
      } catch {
        this.last = null;
      }
      try {
        await store.clear();
        return "cleared";
      } catch {
        return "failed";
      }
    }, "unchanged");
  }

  private enqueue<T>(work: (store: WidgetStore) => Promise<T>, without: T): Promise<T> {
    const store = this.store;
    const run = this.chain.then(() => (store ? work(store) : without));
    this.chain = run.catch(() => undefined);
    return run;
  }
}
