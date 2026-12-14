import {
  addDays,
  completedActivity,
  displayLoad,
  formatShortDate,
  loadTypeOf,
  mondayOf,
  scheduledSessionsFromStart,
  sessionResults,
  trainingRecords,
  linkedExerciseId,
  unplannedWorkoutSessionId,
} from "./domain";
import type {
  Entity,
  Exercise,
  RecordEntry,
  Settings,
  Workout,
} from "./domain";
import type { LoadType } from "./catalogue";
import { planStateLabel, planStateLabels, ringLabel } from "./logbook";
import type { RingSegment, SessionKind } from "./logbook";
import { runWeekday } from "./running";
import {
  dayInfo,
  planProgress,
  segmentState,
  sessionKindOf,
  unmatchedResults,
  weekDays,
} from "./week";

export type WeekSessionCount = {
  done: number;
  planned: number;
  plannedDone?: number;
};
export type WeekSummary = {
  monday: string;
  strength: WeekSessionCount;
  runs: WeekSessionCount;
};

/**
 * Planned and completed sessions for each week, oldest first. Planned counts
 * use the repeating week from the plan start date; completed counts use
 * corrected results, so a removed workout does not count.
 */
export function weeklySummary(
  settings: Settings,
  records: RecordEntry[],
  today: string,
  weeks: number,
): WeekSummary[] {
  const activity = completedActivity(records);
  const current = mondayOf(today);
  return Array.from({ length: weeks }, (_, index) => {
    const monday = addDays(current, (index - weeks + 1) * 7);
    const days = Array.from({ length: 7 }, (_, offset) =>
      addDays(monday, offset),
    );
    // A week with added sessions counts the sessions each result completes.
    const useMatchedResults = days.some(
      (day) => settings.extraSessions?.[day]?.length,
    );
    const summary: WeekSummary = {
      monday,
      strength: { done: 0, planned: 0 },
      runs: { done: 0, planned: 0 },
    };
    const matched = { strength: 0, runs: 0 };
    // Results recorded outside the plan, which don't count toward it.
    const unplanned = { strength: 0, runs: 0 };
    for (const day of days) {
      const done = activity.get(day);
      const plans = scheduledSessionsFromStart(settings, day);
      const results = useMatchedResults
        ? sessionResults(plans, done)
        : undefined;
      for (const plan of plans) {
        const kind = plan.type === "strength" ? "strength" : "runs";
        summary[kind].planned++;
        if (results?.has(plan.id)) matched[kind]++;
      }
      for (const result of done?.sessions ?? []) {
        const kind = result.type === "strength" ? "strength" : "runs";
        summary[kind].done++;
        if (
          result.unplanned ||
          result.planSessionId === unplannedWorkoutSessionId
        )
          unplanned[kind]++;
      }
    }
    for (const kind of ["strength", "runs"] as const) {
      if (!summary[kind].planned) continue;
      if (useMatchedResults) summary[kind].plannedDone = matched[kind];
      else if (unplanned[kind])
        summary[kind].plannedDone = summary[kind].done - unplanned[kind];
    }
    return summary;
  });
}

export type WeekMatchedSessions = {
  monday: string;
  strength: number;
  runs: number;
};

/**
 * Planned sessions a result completed in each week, oldest first, by the
 * day matching Progress uses: a result completes a session on its own day
 * only, each result completes one session at most, and a linked result
 * completes only the session it links to. Results use corrections, and
 * sessions added to a day count as planned.
 */
export function weeklyMatchedSessions(
  settings: Settings,
  records: RecordEntry[],
  today: string,
  weeks: number,
): WeekMatchedSessions[] {
  const activity = completedActivity(records);
  const current = mondayOf(today);
  return Array.from({ length: weeks }, (_, index) => {
    const monday = addDays(current, (index - weeks + 1) * 7);
    const matched: WeekMatchedSessions = { monday, strength: 0, runs: 0 };
    for (const day of weekDays(monday)) {
      const plans = scheduledSessionsFromStart(settings, day);
      const results = sessionResults(plans, activity.get(day));
      for (const plan of plans)
        if (results.has(plan.id))
          matched[plan.type === "strength" ? "strength" : "runs"]++;
    }
    return matched;
  });
}

/**
 * A recorded session's colour: a run is Run, and a workout takes its
 * routine's slot, found by ID and then by name, or Other once the routine
 * is gone.
 */
export function resultKindOf(
  settings: Settings,
  result: Extract<Entity, { kind: "workout" | "run" }>,
): SessionKind {
  if (result.kind === "run") return "run";
  const routine =
    settings.routines.find(({ id }) => id === result.routineId) ??
    settings.routines.find(({ name }) => name === result.name);
  return routine
    ? sessionKindOf(settings, { type: "strength", routine })
    : "other";
}

/** One session in a week of the plan: planned, added or recorded on its own. */
export type WeekPlanSession = {
  kind: SessionKind;
  /** The session's name, such as "Strength A" or "Easy run". */
  name: string;
  state: RingSegment["state"];
  /** Added to the day, or recorded without a planned session to complete. */
  added: boolean;
  /** On the plan, from the repeating week or added to the day, so it counts toward the plan. */
  planned: boolean;
};
export type WeekPlanDay = { date: string; sessions: WeekPlanSession[] };
export type WeekPlanTotals = {
  /** Sessions the plan set for the week, including sessions added to a day. */
  planned: number;
  /** Planned sessions done. */
  done: number;
  /** Sessions whose day passed without a result. */
  notRecorded: number;
  /** Sessions still to do from today. */
  toGo: number;
  /** Results no planned session matched, which count apart. */
  added: number;
  addedDone: number;
};
export type WeekPlan = {
  monday: string;
  /** Whether this is the week with today in it. */
  current: boolean;
  days: WeekPlanDay[];
  totals: WeekPlanTotals;
  /** Every planned session is done. A week with nothing planned is never met. */
  met: boolean;
};

/**
 * Each week's sessions by day, Monday to Sunday, oldest week first. Each
 * day follows the plan in force on it, from the plan's start date, with
 * its added sessions after the planned ones and then any results no
 * session matched. A result never completes a different day's session, so
 * a missed session stays not recorded when the training happened on
 * another day. A workout still in progress counts as planned. The weeks
 * start at the plan's start date, or earlier at the first week with a
 * session.
 */
export function weeklyPlan(
  settings: Settings,
  records: RecordEntry[],
  today: string,
  weeks: number,
): WeekPlan[] {
  const activity = completedActivity(records);
  const results = new Map(
    trainingRecords(records).map(({ id, data }) => [id, data]),
  );
  const active = records.find(
    (record) => record.data.kind === "workout" && !record.data.finishedAt,
  )?.data;
  const current = mondayOf(today);
  const start = mondayOf(settings.startDate);
  const all = Array.from({ length: weeks }, (_, index): WeekPlan => {
    const monday = addDays(current, (index - weeks + 1) * 7);
    const days = weekDays(monday).map((date): WeekPlanDay => {
      const info = dayInfo(
        settings,
        activity,
        date,
        today,
        scheduledSessionsFromStart(settings, date),
      );
      const sessions: WeekPlanSession[] = [];
      for (const session of info.sessions)
        if (session.plan.type === "strength" || session.plan.type === "run")
          sessions.push({
            kind: sessionKindOf(settings, session.plan),
            name: session.name,
            state: segmentState(session, date, active),
            added: Boolean(session.plan.id),
            planned: true,
          });
      const extra = info.sessions.length
        ? unmatchedResults(info)
        : (info.done?.sessions ?? []);
      for (const { recordId, type } of extra) {
        const data = results.get(recordId);
        const result =
          data?.kind === "workout" || data?.kind === "run" ? data : undefined;
        sessions.push({
          kind: result
            ? resultKindOf(settings, result)
            : type === "run"
              ? "run"
              : "other",
          name: result?.kind === "workout" ? result.name : "Run",
          state: "done",
          added: true,
          planned: false,
        });
      }
      return { date, sessions };
    });
    const sessions = days.flatMap((day) => day.sessions);
    const planned = sessions.filter((session) => session.planned);
    const added = sessions.filter((session) => !session.planned);
    const totals: WeekPlanTotals = {
      planned: planned.length,
      done: planned.filter(({ state }) => state === "done").length,
      notRecorded: sessions.filter(({ state }) => state === "notRecorded")
        .length,
      toGo: sessions.filter(({ state }) => state === "planned").length,
      added: added.length,
      addedDone: added.filter(({ state }) => state === "done").length,
    };
    const progress = planProgress({
      done: totals.done + totals.addedDone,
      planned: totals.planned,
      plannedDone: totals.done,
    });
    return {
      monday,
      current: monday === current,
      days,
      totals,
      met: totals.planned > 0 && Boolean(progress?.met),
    };
  });
  const first = all.findIndex(
    (week) =>
      week.monday >= start || week.days.some((day) => day.sessions.length),
  );
  return first < 0 ? [] : all.slice(first);
}

/** Words the sessions per week chart shares. */
export const weekPlanCopy = {
  title: "Sessions per week",
  thisWeek: "This week",
  done: "Done",
  added: "Added",
  today: "Today",
  planMet: "Plan met",
  empty: "Weeks appear here from your plan start date.",
  rowHint: "Opens this week on Week.",
};

/** The first letter of each day, for the grid's column headers on a phone. */
export const weekPlanDayLetters = ["M", "T", "W", "T", "F", "S", "S"] as const;

/** A week's row label: "This week", or its Monday as "23 Nov". */
export function weekPlanRowLabel(week: Pick<WeekPlan, "monday" | "current">) {
  return week.current
    ? weekPlanCopy.thisWeek
    : formatShortDate(week.monday).slice(4);
}

/** A week's title in sentences: "This week" or "Week of 23 Nov". */
export function weekPlanTitle(week: Pick<WeekPlan, "monday" | "current">) {
  return week.current
    ? weekPlanCopy.thisWeek
    : `Week of ${weekPlanRowLabel(week)}`;
}

/** The day Week opens on for a week's row: today in this week, otherwise its Monday. */
export function weekPlanDate(
  week: Pick<WeekPlan, "monday" | "current">,
  today: string,
) {
  return week.current ? today : week.monday;
}

/**
 * The count in a week's Done column: planned sessions done of planned,
 * such as "4/5", and the added sessions done apart, such as "+1".
 */
export function weekPlanCount(week: WeekPlan) {
  const { done, planned, addedDone } = week.totals;
  return {
    count: `${done}/${planned}`,
    ...(addedDone ? { added: `+${addedDone}` } : {}),
  };
}

/** The Done column in words, such as "5 of 5 planned done, 1 added, plan met". */
export function weekPlanCountLabel(week: WeekPlan) {
  const { done, planned, addedDone } = week.totals;
  return [
    `${done} of ${planned} planned done`,
    addedDone ? `${addedDone} added` : undefined,
    week.met ? weekPlanCopy.planMet.toLowerCase() : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * A week as one sentence, such as "This week: 2 of 5 planned done,
 * 1 not recorded, 2 to go", in the totals ring's words.
 */
export function weekPlanLabel(week: WeekPlan) {
  const segments = week.days.flatMap((day) =>
    day.sessions.map(({ kind, state, planned }): RingSegment => ({
      kind,
      state,
      ...(planned ? {} : { added: true }),
    })),
  );
  return [
    ringLabel(weekPlanTitle(week), segments),
    week.totals.toGo ? `${week.totals.toGo} to go` : undefined,
    week.met ? weekPlanCopy.planMet.toLowerCase() : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/** A day's sessions in words, such as "Strength B, done; Run, added, done", or "Rest day". */
export function dayPlanLabel(day: WeekPlanDay) {
  if (!day.sessions.length) return planStateLabels.rest;
  return day.sessions
    .map(
      ({ name, state, added }) =>
        `${name}, ${planStateLabel(state, added).toLowerCase()}`,
    )
    .join("; ");
}

/** A day's sessions with its date, such as "Wed 25 Nov: Strength B, done; Run, added, done". */
export function dayPlanDetail(day: WeekPlanDay) {
  return `${formatShortDate(day.date)}: ${dayPlanLabel(day)}`;
}

/**
 * A week's training days in words, such as "Monday: Strength A, done.
 * Tuesday: Run, done." Rest days with nothing recorded are left out.
 */
export function weekPlanDays(week: WeekPlan) {
  return week.days
    .flatMap((day) =>
      day.sessions.length
        ? [`${runWeekday(day.date)}: ${dayPlanLabel(day)}.`]
        : [],
    )
    .join(" ");
}

/**
 * This week's headline: planned sessions done of planned, with the
 * sessions not recorded and still to go beside it.
 */
export function weekPlanHeadline(week: WeekPlan) {
  const { done, planned, notRecorded, toGo } = week.totals;
  return {
    done: String(done),
    of: planned ? `of ${planned} done` : "done",
    ...(notRecorded ? { notRecorded: `${notRecorded} not recorded` } : {}),
    ...(toGo ? { toGo: `${toGo} to go` } : {}),
  };
}

/** One completed session's best set for an exercise. */
export type StrengthPoint = {
  date: string;
  /** The workout record the session comes from, which stays the same when it's corrected. */
  workoutId?: string;
  /** Heaviest completed load in kilograms. Zero for timed exercises. */
  loadKg: number;
  /** Reps or seconds at that load. Sided exercises use the weaker side. */
  value: number;
};
export type StrengthSeries = {
  /** Exercise ID, measurement and sides. Variants are never mixed. */
  key: string;
  name: string;
  mode: Exercise["mode"];
  side: boolean;
  /** How the series' weights were recorded. */
  load: LoadType;
  points: StrengthPoint[];
};

/** The best completed set. Bands record no weight, so they rank by reps. */
function bestSet(exercise: Workout["exercises"][number], band: boolean) {
  let best: { loadKg: number; value: number } | undefined;
  for (const done of exercise.sets) {
    if (!done.done) continue;
    const set = band ? { ...done, loadKg: 0 } : done;
    const value = exercise.prescription.side
      ? Math.min(set.value, set.right ?? 0)
      : set.value;
    if (
      !best ||
      set.loadKg > best.loadKg ||
      (set.loadKg === best.loadKg && value > best.value)
    )
      best = { loadKg: set.loadKg, value };
  }
  return best;
}

/**
 * The strength series an exercise's results chart in: its exercise ID,
 * measurement and sides. A weighed exercise recorded with a load type other
 * than the one it would have without one charts apart. Timed holds record
 * seconds whatever the load type, so they keep one chart. A custom exercise
 * switched to a catalogue entry charts with it.
 */
export function strengthSeriesKey(
  p: Pick<Exercise, "id" | "mode" | "side" | "load">,
  links?: Settings["exerciseLinks"],
) {
  const load = loadTypeOf(p);
  const id = linkedExerciseId(p, links);
  const implicit = loadTypeOf({ id, mode: p.mode });
  return `${id}:${p.mode}:${p.side ? "sides" : "single"}${
    load === implicit || p.mode === "seconds" ? "" : `:${load}`
  }`;
}

function collectStrengthSeries(
  records: RecordEntry[],
  links?: Settings["exerciseLinks"],
  targetKey?: string,
): Map<string, StrengthSeries> {
  const workouts = trainingRecords(records)
    .flatMap((record) =>
      record.data.kind === "workout" && record.data.finishedAt
        ? [{ id: record.id, workout: record.data }]
        : [],
    )
    .sort(
      (a, b) =>
        a.workout.date.localeCompare(b.workout.date) ||
        (a.workout.finishedAt ?? "").localeCompare(b.workout.finishedAt ?? ""),
    );
  const series = new Map<string, StrengthSeries>();
  for (const { id: workoutId, workout } of workouts) {
    // One point per series in a workout: an exercise listed twice, or a
    // custom exercise and the catalogue entry it switched to, keep the
    // better set.
    const session = new Map<string, StrengthPoint>();
    for (const exercise of workout.exercises) {
      const p = exercise.prescription;
      const key = strengthSeriesKey(p, links);
      if (targetKey !== undefined && key !== targetKey) continue;
      const load = loadTypeOf(p);
      const best = bestSet(exercise, load === "band");
      if (!best) continue;
      const entry = series.get(key) ?? {
        key,
        name: p.name,
        mode: p.mode,
        side: p.side,
        load,
        points: [],
      };
      entry.name = p.name;
      const earlier = session.get(key);
      if (!earlier) {
        const point = { date: workout.date, workoutId, ...best };
        session.set(key, point);
        entry.points.push(point);
      } else if (
        best.loadKg > earlier.loadKg ||
        (best.loadKg === earlier.loadKg && best.value > earlier.value)
      ) {
        earlier.loadKg = best.loadKg;
        earlier.value = best.value;
      }
      series.set(key, entry);
    }
  }
  return series;
}

/**
 * The best completed set per session for each exercise, grouped by exercise,
 * measurement and sides, oldest session first. Corrections replace or hide
 * their original workouts.
 */
export function strengthSeries(
  records: RecordEntry[],
  links?: Settings["exerciseLinks"],
): StrengthSeries[] {
  return [...collectStrengthSeries(records, links).values()].sort(
    (a, b) =>
      (b.points.at(-1)?.date ?? "").localeCompare(
        a.points.at(-1)?.date ?? "",
      ) || a.name.localeCompare(b.name),
  );
}

type Units = Settings["units"];

/** One session's best set as the strength cards show it, such as "12 kg × 8". */
export function pointText(
  point: StrengthPoint,
  series: Pick<StrengthSeries, "mode" | "load" | "side">,
  units: Units,
) {
  const amount =
    series.mode === "seconds"
      ? `${point.value} s`
      : series.load === "band"
        ? `${point.value} reps`
        : `${displayLoad(point.loadKg, units)} ${units} × ${point.value}`;
  return series.side ? `${amount} each side` : amount;
}

/**
 * The change from one session to the next: the load when it changed,
 * otherwise the reps or seconds.
 */
export function strengthChange(
  from: StrengthPoint,
  to: StrengthPoint,
  series: Pick<StrengthSeries, "mode">,
  units: Units,
) {
  const signed = (value: number, unit: string) =>
    `${value > 0 ? "+" : "−"}${Math.abs(value)} ${unit}`;
  if (series.mode === "reps") {
    const load =
      Math.round(
        (displayLoad(to.loadKg, units) - displayLoad(from.loadKg, units)) * 100,
      ) / 100;
    if (load) return signed(load, units);
  }
  const delta = to.value - from.value;
  if (!delta) return "No change";
  if (series.mode === "seconds") return signed(delta, "s");
  return signed(delta, Math.abs(delta) === 1 ? "rep" : "reps");
}

/** The most earlier sessions an exercise card lists. */
export const exerciseHistoryLimit = 3;

/** One earlier session of an exercise, as its card lists it. */
export type ExerciseHistorySession = {
  /** The workout the session comes from, or its date when it has none. */
  key: string;
  date: string;
  /** The date as "Fri 20 Nov". */
  day: string;
  /** The best completed set, such as "12 kg × 8". */
  best: string;
  /** The change from the session before, such as "+2 kg"; "First session" for the first. */
  change: string;
  /** The row as one sentence. */
  spoken: string;
};

/**
 * An exercise's latest completed sessions, newest first, up to
 * `exerciseHistoryLimit`: each one's date, best completed set and change
 * from the session before. Sessions come from the strength series the
 * exercise charts in on Progress, so corrections, linked custom exercises,
 * sides, bands and holds count the same way there. Empty with no
 * completed session.
 */
export function exerciseHistory(
  records: RecordEntry[],
  p: Pick<Exercise, "id" | "mode" | "side" | "load">,
  settings: Pick<Settings, "exerciseLinks" | "units">,
): { heading: string; sessions: ExerciseHistorySession[] } {
  const key = strengthSeriesKey(p, settings.exerciseLinks);
  const heading = p.mode === "seconds" ? "Longest hold" : "Best set";
  const series = collectStrengthSeries(
    records,
    settings.exerciseLinks,
    key,
  ).get(key);
  if (!series) return { heading, sessions: [] };
  const { units } = settings;
  // Format only the visible rows. Their changes still use the full history.
  const start = Math.max(0, series.points.length - exerciseHistoryLimit);
  const sessions = series.points
    .slice(start)
    .map((point, offset) => {
      const index = start + offset;
      const before = series.points[index - 1];
      const best = pointText(point, series, units);
      const change = before
        ? strengthChange(before, point, series, units)
        : "First session";
      const day = formatShortDate(point.date);
      return {
        key: point.workoutId ?? `${point.date}:${index}`,
        date: point.date,
        day,
        best,
        change,
        spoken: `${day}: ${heading.toLowerCase()} ${best}, ${
          before
            ? `${change === "No change" ? "no change" : change} since ${formatShortDate(before.date)}`
            : "first session"
        }`,
      };
    })
    .reverse();
  return { heading, sessions };
}

/** The latest weigh-in for each date, oldest first. */
export function dailyWeights(records: RecordEntry[]) {
  const byDate = new Map<string, { id: string; date: string; kg: number }>();
  for (const record of records)
    if (record.data.kind === "weight")
      byDate.set(record.data.date, {
        id: record.id,
        date: record.data.date,
        kg: record.data.kg,
      });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** How many weigh-ins the dashed average line takes in at most. */
const averageSpan = 7;

/**
 * Each weigh-in with the average of up to 7 weigh-ins ending on its date
 * and how many it took in. Takes every daily weigh-in, oldest first, so the
 * first one a chart shows still counts the weigh-ins before it.
 */
export function weightAverages<T extends { date: string; kg: number }>(
  daily: readonly T[],
) {
  return daily.map((weighIn, index) => {
    const window = daily.slice(Math.max(0, index - averageSpan + 1), index + 1);
    return {
      ...weighIn,
      average: mean(window.map((w) => w.kg)),
      count: window.length,
    };
  });
}

/** The spans the Bodyweight chart can show, with their button labels. */
export const weightChartRanges = [
  { value: "latest", label: "Last 60" },
  { value: "4w", label: "4 weeks" },
  { value: "3m", label: "3 months" },
  { value: "6m", label: "6 months" },
  { value: "all", label: "All time" },
] as const;
export type WeightChartRange = (typeof weightChartRanges)[number]["value"];

/** The span the Bodyweight chart opens on. */
export const defaultWeightChartRange: WeightChartRange = "latest";

/** The same calendar day `months` earlier, or the month's last day if shorter. */
function monthsBefore(date: string, months: number) {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  const index = year * 12 + month - 1 - months;
  const y = Math.floor(index / 12);
  const m = index - y * 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/**
 * The weigh-ins the Bodyweight chart shows for a range, each with its
 * average from the whole history. Last 60 shows the 60 newest weigh-ins.
 * The others run back from the newest weigh-in: 4 weeks is its 28 days, and
 * 3 or 6 months start the day after the same date that many months earlier.
 */
export function weightChartPoints<T extends { date: string; kg: number }>(
  daily: readonly T[],
  range: WeightChartRange,
) {
  const averaged = weightAverages(daily);
  const last = daily.at(-1);
  if (range === "all" || !last) return averaged;
  if (range === "latest") return averaged.slice(-60);
  const start =
    range === "4w"
      ? addDays(last.date, -28)
      : monthsBefore(last.date, range === "3m" ? 3 : 6);
  return averaged.filter((weighIn) => weighIn.date > start);
}

/**
 * The average of the latest seven weigh-ins and, once there are more than
 * seven, the change from the average of the seven before them.
 */
export function weightTrend(daily: { date: string; kg: number }[]) {
  const latest = daily.slice(-7);
  const before = daily.slice(-14, -7);
  return {
    average: latest.length ? mean(latest.map((w) => w.kg)) : null,
    count: latest.length,
    change:
      latest.length && before.length
        ? mean(latest.map((w) => w.kg)) - mean(before.map((w) => w.kg))
        : null,
    comparedCount: before.length,
  };
}
