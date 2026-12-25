import { z } from "zod";
import {
  completedActivity,
  displayLoad,
  effectivePrescription,
  lastExercise,
  loadWording,
  progression,
  setResult,
  formatDate,
  formatShortDate,
  localDate,
  maximumExtraSessions,
  settingsId,
  isWalk,
  multipleSessionsContract,
  plannedSession,
  plannedSessionFromStart,
  regularSessionId,
  reorganiseDays,
  sameData,
  scheduled,
  scheduledFromStart,
  scheduledSessions,
  scheduledSessionsFromStart,
  sessionMinutes,
  sessionResults,
  trainingRecords,
  unplannedWorkoutSessionId,
} from "./domain";
import { requiredContract } from "./app";
import { weekDates } from "./date-nav";
import { distinctNames } from "./places";
import { planStateLabel } from "./logbook";
import type { PlanState, RingSegment, SessionKind } from "./logbook";
import {
  plannedRunContract,
  runCopy,
  runStepTarget,
  runTimeline,
  runWeekday,
  sameRunPlan,
  weekdays,
} from "./running";
import type { StructuredRun } from "./running";
import { settingsSchema } from "./domain";
import type {
  DayActivity,
  Exercise,
  Workout,
  Entity,
  ExtraSession,
  RecordEntry,
  Routine,
  ScheduledSession,
  Settings,
} from "./domain";

/*
 * Week rules the website and the iPhone app share: weekly plan progress and
 * reorganising a week by dragging sessions between days.
 */

type Plan = ReturnType<typeof scheduled>;

/**
 * How a new run on `date` links to the plan: the chosen added session, or
 * the date's regular run, while it has no result yet. Before the plan's
 * start date only a dated plan gives the date a regular run. Once the chosen
 * session has a result, the run is unplanned, so it can't complete another
 * session. Older records contracts can store neither the regular session's
 * link nor the unplanned mark.
 */
export function runSessionLink(
  settings: Settings,
  date: string,
  sessionId: string | undefined,
  records: RecordEntry[],
  storedContract: number,
): { planSessionId?: string; unplanned?: true } {
  const dated = sessionId === regularSessionId ? undefined : sessionId;
  const plan = dated
    ? plannedSession(settings, date, dated)
    : scheduledFromStart(settings, date);
  if (plan?.type !== "run") return {};
  const multiple = storedContract >= multipleSessionsContract;
  const done = sessionResults(
    scheduledSessionsFromStart(settings, date),
    completedActivity(records).get(date),
  ).has(dated);
  if (done) return multiple ? { unplanned: true } : {};
  if (dated) return { planSessionId: dated };
  return multiple ? { planSessionId: regularSessionId } : {};
}

/** The words the run screens use for a recorded run or walk. */
export function activityWords(data: Pick<Run, "activity"> | undefined) {
  const noun = data?.activity === "walk" ? "walk" : "run";
  const title = noun === "walk" ? "Walk" : "Run";
  return {
    noun,
    title,
    recorded: `Recorded ${noun}`,
    edit: `Edit ${noun}`,
    editHeading: `Edit your ${noun}`,
    save: `Save ${noun} changes`,
    remove: `Remove ${noun}?`,
  } as const;
}

/** The activities a recorded run can be changed between. */
export const activityChoices = [
  { value: "run", label: "Run" },
  { value: "walk", label: "Walk" },
] as const;
export type ActivityChoice = (typeof activityChoices)[number]["value"];

/**
 * The activity and plan link a recorded run saves with after an edit. A
 * walk has no plan link. A walk changed to a run links as a newly recorded
 * run does. A run keeps its link, unless its date changes.
 */
export function editedRunLink(
  settings: Settings,
  records: RecordEntry[],
  storedContract: number,
  previous: Run,
  next: { date: string; activity: ActivityChoice },
): Pick<Run, "activity" | "planSessionId" | "unplanned"> {
  if (next.activity === "walk") return { activity: "walk" };
  if (isWalk(previous))
    return runSessionLink(
      settings,
      next.date,
      undefined,
      records,
      storedContract,
    );
  return {
    ...(previous.unplanned ? { unplanned: true } : {}),
    ...(previous.planSessionId && next.date === previous.date
      ? { planSessionId: previous.planSessionId }
      : {}),
  };
}

/** The days Week lists for the week starting on `monday`, as `weekDates`. */
export function weekDays(monday: string) {
  return weekDates(monday);
}

/** "Strength A", "Easy run" or "Rest" for a planned day. */
export function sessionName(plan: Plan) {
  return plan.type === "strength"
    ? (plan.routine?.name ?? "Strength")
    : plan.type === "run"
      ? (plan.run?.name ?? "Easy run")
      : "Rest";
}

/** How Progress and History name a recorded run. */
export type RunSession = {
  /**
   * The planned run it completed, such as "Threshold: 3 x 8 min" or "Easy
   * run", or "Run" when it completed no planned session.
   */
  name: string;
  /**
   * It completed a planned run with set steps, such as intervals, so easy
   * run pace leaves it out.
   */
  structured: boolean;
};

type Run = Extract<Entity, { kind: "run" }>;

/**
 * The planned session each run record completes, by record ID, matched to
 * the plan the way the week matches it: a run completes the added session
 * it names, or the date's regular run. The repeating week counts from the
 * plan's start date, so a run before then completes only a dated plan or
 * an added session.
 */
function runPlans(settings: Settings, records: RecordEntry[]) {
  const matched = new Map<string, ScheduledSession>();
  for (const [date, day] of completedActivity(records)) {
    if (!day.run) continue;
    const plans = scheduledSessionsFromStart(settings, date);
    const results = sessionResults(plans, day);
    for (const plan of plans) {
      const recordId = results.get(plan.id);
      if (plan.type === "run" && recordId) matched.set(recordId, plan);
    }
  }
  return matched;
}

function plannedOf(plan: ScheduledSession): RunSession {
  return { name: sessionName(plan), structured: Boolean(plan.run) };
}

/**
 * Each run record's session by record ID. A run linked to a planned session
 * keeps the planned run it completed when it was saved, from records
 * contract 14. A run without a link, or saved without it, is matched to
 * the plan as it is now.
 */
export function runSessions(settings: Settings, records: RecordEntry[]) {
  const plans = runPlans(settings, records);
  const sessions = new Map<string, RunSession>();
  for (const { id, data } of trainingRecords(records)) {
    if (data.kind !== "run") continue;
    if (isWalk(data)) {
      sessions.set(id, { name: "Walk", structured: false });
      continue;
    }
    const plan = plans.get(id);
    const kept = data.planSessionId ? data.planned : undefined;
    sessions.set(
      id,
      kept ?? (plan ? plannedOf(plan) : { name: "Run", structured: false }),
    );
  }
  return sessions;
}

/**
 * A run as it's saved under record `id`. Once Fitness stores records
 * contract 14, a run linked to a planned session keeps the planned run it
 * completes among `records`, so History keeps its name after the plan
 * changes. An edit that keeps the run's date and link keeps what
 * `previous` kept, or nothing when it kept nothing, so editing a run
 * doesn't rename it after today's plan. The repeating plan counts from its
 * start date, so a run before then keeps no repeating run.
 */
export function withPlannedRun(
  settings: Settings,
  records: RecordEntry[],
  id: string,
  run: Run,
  storedContract: number,
  previous?: Run,
): Run {
  const saved: Run = { ...run };
  delete saved.planned;
  if (
    storedContract < plannedRunContract ||
    !saved.planSessionId ||
    saved.unplanned
  )
    return saved;
  if (
    previous &&
    previous.date === saved.date &&
    previous.planSessionId === saved.planSessionId &&
    !previous.unplanned
  )
    return previous.planned ? { ...saved, planned: previous.planned } : saved;
  const plan = runPlans(settings, [
    ...records.filter((record) => record.id !== id),
    { id, revision: 1, data: saved, updatedAt: "" },
  ]).get(id);
  return plan ? { ...saved, planned: plannedOf(plan) } : saved;
}

export type DayState = "done" | "missed" | "planned" | "rest";

/**
 * The planned session's status and any training recorded on the day. The
 * repeating week counts from the plan's start date; dated plans, added
 * sessions and recorded training show before it too. Each session has a
 * name no other session that day has: sessions with the same name carry
 * their place among them, as in "Strength A (1 of 2)". Names compare
 * exactly, so the server and every device name a day's sessions alike,
 * whatever their language.
 */
export function dayInfo(
  settings: Settings,
  activity: Map<string, DayActivity>,
  day: string,
  today: string,
  plans = scheduledSessionsFromStart(settings, day),
) {
  const done = activity.get(day);
  const results = sessionResults(plans, done);
  const names = distinctNames(
    plans.map(sessionName),
    (name, place) => `${name} (${place})`,
    (name) => name,
  );
  const sessions = plans.map((plan, index) => {
    const resultId = results.get(plan.id);
    const state: DayState = resultId
      ? "done"
      : day < today
        ? "missed"
        : "planned";
    return {
      plan,
      name: names[index] ?? sessionName(plan),
      state,
      status: sessionStatus[state],
      resultId,
    };
  });
  const plan: ScheduledSession =
    sessions[0]?.plan ?? scheduledFromStart(settings, day);
  const name =
    sessions.length > 1 ? `${sessions.length} sessions` : sessionName(plan);
  const completed =
    sessions.length > 0 && sessions.every(({ state }) => state === "done");
  const activeRest = sessions.length === 0 && (done?.strength || done?.run);
  const state: DayState =
    completed || activeRest
      ? "done"
      : sessions.length === 0
        ? "rest"
        : day < today
          ? "missed"
          : "planned";
  const status = activeRest ? "Activity recorded" : sessionStatus[state];
  // A rest day's results open History at the first of them.
  const resultId: string | undefined = activeRest
    ? done?.sessions?.[0]?.recordId
    : undefined;
  return { plan, name, state, status, done, sessions, resultId };
}

const sessionStatus = {
  done: "Done",
  rest: "Rest day",
  missed: "Not recorded",
  planned: "Planned",
};

/**
 * Card information for each session, including the rest card when the date
 * is empty. A workout in progress replaces its session's card, and a rest
 * day keeps its card while it names recorded activity.
 */
export function dayCards(
  info: ReturnType<typeof dayInfo>,
  day: string,
  active?: Entity,
) {
  if (active?.kind !== "workout" || active.date !== day)
    return info.sessions.length ? info.sessions : [info];
  if (!info.sessions.length) return info.state === "done" ? [info] : [];
  return info.sessions.filter(
    ({ plan }) =>
      plan.type !== "strength" ||
      (active.planSessionId ?? regularSessionId) !==
        (plan.id ?? regularSessionId),
  );
}

/**
 * Whether `active`, a workout in progress, is this planned strength session
 * on `day`. A workout started for one session never marks another, even
 * one with the same routine.
 */
export function isActiveSession(
  active: Entity | undefined,
  day: string,
  plan: Pick<ScheduledSession, "id" | "type">,
) {
  return (
    active?.kind === "workout" &&
    !active.finishedAt &&
    active.date === day &&
    plan.type === "strength" &&
    (active.planSessionId ?? regularSessionId) === (plan.id ?? regularSessionId)
  );
}

/**
 * A workout in progress on `day` that none of the day's planned sessions
 * matches, such as one started from another day's plan.
 */
export function strayActiveWorkout(
  active: Entity | undefined,
  day: string,
  plans: readonly Pick<ScheduledSession, "id" | "type">[],
) {
  if (active?.kind !== "workout" || active.finishedAt || active.date !== day)
    return undefined;
  return plans.some((plan) => isActiveSession(active, day, plan))
    ? undefined
    : active;
}

/** The completed workout for this routine and date, with corrections applied. */
export function recordedWorkout(
  records: RecordEntry[],
  date: string,
  routineId: string,
) {
  return trainingRecords(records).find(
    ({ data }) =>
      data.kind === "workout" &&
      Boolean(data.finishedAt) &&
      data.planSessionId !== unplannedWorkoutSessionId &&
      data.date === date &&
      data.routineId === routineId,
  );
}

export function workoutPlanResultId(
  settings: Settings,
  date: string,
  routineId: string,
  sessionId: string | undefined,
  records: RecordEntry[],
) {
  const sessions = scheduledSessions(settings, date);
  if (
    sessionId ||
    (sessions.length > 1 &&
      sessions.some(
        ({ id, type, routine }) =>
          !id && type === "strength" && routine?.id === routineId,
      ))
  ) {
    const id = sessionResults(
      sessions,
      completedActivity(records).get(date),
    ).get(sessionId === regularSessionId ? undefined : sessionId);
    return records.find(
      (record) =>
        record.id === id &&
        record.data.kind === "workout" &&
        record.data.routineId === routineId,
    )?.id;
  }
  return recordedWorkout(records, date, routineId)?.id;
}

/** The plan page's main action and the note under it. */
export function planAction(
  settings: Settings,
  routine: Routine,
  date: string,
  today: string,
  intro: boolean,
) {
  // A future plan is done today, so it uses today's introduction setting.
  const workoutDate = date > today ? today : date;
  const workoutIntro = scheduled(settings, workoutDate).intro;
  const label =
    date > today
      ? "Do this workout today"
      : date < today
        ? `Log workout for ${formatDate(date)}`
        : "Start workout";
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

type Previous = Workout["exercises"][number];
/** Combine adjacent identical sets without changing their order. */
export function setSummary(previous: Previous, units: Settings["units"]) {
  const groups: { text: string; count: number }[] = [];
  for (const set of previous.sets) {
    const text = setResult(set, previous.prescription, units);
    const last = groups.at(-1);
    if (last?.text === text) last.count++;
    else groups.push({ text, count: 1 });
  }
  return groups.map(({ count, text }) =>
    count === 1 ? text : count + " sets · " + text,
  );
}
function repRange(ex: Exercise) {
  return (
    ex.sets +
    " × " +
    (ex.min === ex.max ? ex.min : ex.min + "–" + ex.max) +
    (ex.mode === "seconds" ? " seconds" : " reps") +
    (ex.side ? " each side" : "")
  );
}
export function workoutPreview(
  prescription: Exercise,
  intro: boolean,
  settings: Settings,
  records: RecordEntry[],
) {
  const ex = effectivePrescription(prescription, intro);
  const previous = lastExercise(records, ex.id, settings.exerciseLinks, ex);
  const wording = loadWording(ex, settings.units);
  const advice = progression(ex, previous, settings);
  const load =
    wording.weighed && advice.loadKg !== null
      ? displayLoad(advice.loadKg, settings.units)
      : null;
  return {
    ex,
    wording,
    advice,
    load,
    range: repRange(ex),
    suggestion:
      load === null
        ? wording.weighed
          ? "Start light"
          : "–"
        : load + " " + settings.units,
    last: previous
      ? setSummary(previous, settings.units)
      : ["No previous sets recorded."],
  };
}
/**
 * The routine a workout plan page shows and whether it is an introduction
 * session. A chosen session shows its own routine. Otherwise the page shows
 * the requested routine, as the date plans it when it plans that routine,
 * or the date's planned routine. Before the plan's start date the date
 * follows only its dated plan and added sessions, as Week shows it.
 */
export function planRoutine(
  settings: Settings,
  date: string,
  routineId?: string,
  sessionId?: string,
): { routine: Routine; intro: boolean } | undefined {
  if (!z.iso.date().safeParse(date).success) return undefined;
  const planned = sessionId
    ? plannedSessionFromStart(settings, date, sessionId)
    : scheduledFromStart(settings, date);
  const routine = sessionId
    ? planned?.type === "strength" &&
      (!routineId || planned.routine?.id === routineId)
      ? planned.routine
      : undefined
    : routineId
      ? planned?.type === "strength" && planned.routine?.id === routineId
        ? planned.routine
        : settings.routines.find((item) => item.id === routineId)
      : planned?.type === "strength"
        ? planned.routine
        : undefined;
  return routine ? { routine, intro: planned?.intro ?? false } : undefined;
}

/**
 * The planned session a workout started from the plan page for `date` links
 * to, when it records `workoutDate`: the chosen session, or the date's
 * regular session when it plans this routine. A workout recorded for
 * another date, such as a future plan done today, or for a session that
 * already has a result is unplanned. Older records contracts can store
 * neither the regular session's link nor the unplanned mark.
 */
export function workoutSessionLink(
  settings: Settings,
  date: string,
  workoutDate: string,
  routineId: string,
  sessionId: string | undefined,
  records: RecordEntry[],
  storedContract: number,
) {
  const multiple = storedContract >= multipleSessionsContract;
  const recorded = workoutPlanResultId(
    settings,
    date,
    routineId,
    sessionId,
    records,
  );
  if (recorded || workoutDate !== date)
    return multiple ? unplannedWorkoutSessionId : undefined;
  if (sessionId) return sessionId;
  const regular = scheduledFromStart(settings, date);
  return multiple &&
    regular.type === "strength" &&
    regular.routine?.id === routineId
    ? regularSessionId
    : undefined;
}

function recordedLine(
  strength: boolean | undefined,
  run: boolean | undefined,
  day: string,
  today: string,
) {
  if (!strength && !run) return null;
  const kind = strength
    ? run
      ? "Strength and run"
      : "Strength workout"
    : "Run";
  return `${kind} recorded ${day === today ? "today" : `on ${formatDate(day)}`}.`;
}

/**
 * Results recorded on a date with planned sessions that no session matched,
 * such as an Apple Health run on a strength day or an extra unplanned
 * workout. A rest day has no sessions to match, so its card names them all.
 */
export function unmatchedResults(info: ReturnType<typeof dayInfo>) {
  if (!info.sessions.length) return [];
  const matched = new Set(info.sessions.map(({ resultId }) => resultId));
  return (info.done?.sessions ?? []).filter(
    ({ recordId }) => !matched.has(recordId),
  );
}

/**
 * The recorded activity on the day's card: everything on a rest day, or
 * the one session's result when nothing else was recorded. Other results
 * appear apart from the cards, through `unmatchedRecordedText`.
 */
export function recordedText(
  info: ReturnType<typeof dayInfo>,
  day: string,
  today: string,
) {
  if (info.sessions.length > 1 || unmatchedResults(info).length) return null;
  return recordedLine(info.done?.strength, info.done?.run, day, today);
}

/**
 * The line for results no session matched, shown on its own after the
 * day's session cards.
 */
export function unmatchedRecordedText(
  info: ReturnType<typeof dayInfo>,
  day: string,
  today: string,
) {
  const extra = unmatchedResults(info);
  return recordedLine(
    extra.some(({ type }) => type === "strength"),
    extra.some(({ type }) => type === "run"),
    day,
    today,
  );
}

/**
 * How far a weekly total is through its plan. The plan is met once every
 * planned session is done; a total with nothing planned or done has no progress.
 */
export function planProgress({
  done,
  planned,
  plannedDone = done,
}: {
  done: number;
  planned: number;
  plannedDone?: number;
}) {
  if (planned <= 0 && done <= 0) return null;
  return {
    met: plannedDone >= planned,
    fraction: planned > 0 ? Math.min(1, plannedDone / planned) : 1,
  };
}

// Reorganising a week

/**
 * The day a workout or run was recorded or started on, including the day a
 * workout correction moved a result to. The original record keeps the day
 * it moved from.
 */
function activityDate(data: Entity) {
  return data.kind === "workout" || (data.kind === "run" && !isWalk(data))
    ? data.date
    : data.kind === "workoutCorrection"
      ? data.replacement?.date
      : undefined;
}

/** The days with a recorded or started workout or run. */
export function activityDates(records: readonly RecordEntry[]) {
  return new Set(
    records.flatMap(({ data }) => {
      const date = activityDate(data);
      return date ? [date] : [];
    }),
  );
}

/** Past days and days with a recorded or started session stay fixed. */
export function lockedDay(day: string, today: string, records: RecordEntry[]) {
  return day < today || records.some(({ data }) => activityDate(data) === day);
}

/** The days in `days` that stay fixed. */
function lockedDays(days: string[], today: string, records: RecordEntry[]) {
  const active = activityDates(records);
  return days.map((day) => day < today || active.has(day));
}

/** The days in `days` that a move can change. */
export function movableDays(
  days: string[],
  today: string,
  records: RecordEntry[],
) {
  const locked = lockedDays(days, today, records);
  return days.filter((_, index) => !locked[index]);
}

/** A move needs two open days and a planned session among them. */
export function canReorganise(settings: Settings, movable: string[]) {
  return (
    movable.length >= 2 &&
    movable.some((day) => scheduledSessions(settings, day).length > 0)
  );
}

/**
 * Whether a day of the week without a recorded or started session has a
 * date-specific plan.
 */
export function canResetWeek(
  settings: Settings,
  days: string[],
  records: RecordEntry[] = [],
) {
  const active = activityDates(records);
  return days.some(
    (day) =>
      !active.has(day) &&
      (settings.dayPlans?.[day] || settings.extraSessions?.[day]?.length),
  );
}

/**
 * The settings with this week's date-specific plans removed. Days with a
 * recorded or started session keep every session, so their results keep
 * the plan they completed. Past days without one reset too, which keeps
 * older weeks within the dated-plan limit.
 */
export function resetWeek(
  settings: Settings,
  days: string[],
  records: RecordEntry[] = [],
): Settings {
  const active = activityDates(records);
  const open = new Set(days.filter((day) => !active.has(day)));
  const extraSessions = Object.fromEntries(
    Object.entries(settings.extraSessions ?? {}).filter(
      ([day]) => !open.has(day),
    ),
  );
  return {
    ...settings,
    extraSessions: Object.keys(extraSessions).length
      ? extraSessions
      : undefined,
    dayPlans: Object.fromEntries(
      Object.entries(settings.dayPlans ?? {}).filter(([day]) => !open.has(day)),
    ),
  };
}

/**
 * Whether two days hold the same session: the same type and, for strength,
 * the same routine snapshot. A dated plan keeps the routine as it was when
 * the day was moved, so a renamed or edited routine counts as different.
 */
function samePlan(a: Plan, b: Plan) {
  return (
    a.type === b.type &&
    (a.type !== "run" || sameData(a.run ?? null, b.run ?? null)) &&
    (a.type !== "strength" || sameData(a.routine ?? null, b.routine ?? null))
  );
}

function sameSessions(a: ScheduledSession[], b: ScheduledSession[]) {
  return (
    a.length === b.length &&
    a.every((plan, i) => {
      const next = b[i];
      return next && plan.id === next.id && samePlan(plan, next);
    })
  );
}

/** Changed added-session lists on dates with a saved override. */
function changedExtras(
  extras: Settings["extraSessions"],
  other: Settings["extraSessions"],
  dated: NonNullable<Settings["dayPlans"]>,
) {
  return Object.entries(extras ?? {}).filter(
    ([day, sessions]) => dated[day] && !sameData(sessions, other?.[day]),
  );
}

/**
 * Settings without the plan history a save keeps, which Fitness updates on
 * its own and which doesn't change any day's sessions.
 */
function withoutPlanHistory(settings: Settings): Settings {
  const rest = { ...settings };
  delete rest.planHistory;
  delete rest.planChangedOn;
  delete rest.droppedStrengthDays;
  return rest;
}

/**
 * Which days would gain or lose sessions in a reorganisation, or lose the
 * dated plan their session follows.
 */
export function movedWeekDays(before: Settings, after: Settings) {
  if (regularSessionChange(before, after)) return [];
  // Removing a dated plan changes that day's session, whatever else
  // changes with it, such as making a dated run repeat every week.
  const cleared = Object.keys(before.dayPlans ?? {}).filter(
    (day) =>
      !after.dayPlans?.[day] &&
      !samePlan(
        scheduledFromStart(before, day),
        scheduledFromStart(after, day),
      ),
  );
  const {
    dayPlans: beforeDays,
    extraSessions: beforeExtras,
    ...beforeSettings
  } = withoutPlanHistory(before);
  const {
    dayPlans: afterDays,
    extraSessions: afterExtras,
    ...afterSettings
  } = withoutPlanHistory(after);
  if (!sameData(beforeSettings, afterSettings)) return cleared;
  const dated = afterDays ?? {};
  // A rearrangement sets the new dated plans.
  const changed = Object.entries(dated).flatMap(([day, plan]) =>
    !sameData(beforeDays?.[day], plan) &&
    !samePlan(scheduledFromStart(before, day), scheduledFromStart(after, day))
      ? [day]
      : [],
  );
  // A reorganisation moves each day's whole list and writes an override
  // on both days. Reset clears those overrides while keeping recorded
  // sessions. IDs can recur on different dates, so match full lists.
  const removed = changedExtras(beforeExtras, afterExtras, dated);
  const added = changedExtras(afterExtras, beforeExtras, dated);
  const changes = new Set([...cleared, ...changed]);
  const additionsById = new Map<string, typeof added>();
  for (const [day, sessions] of added) {
    const first = sessions[0];
    if (!first) continue;
    const matches = additionsById.get(first.id) ?? [];
    matches.push([day, sessions]);
    additionsById.set(first.id, matches);
  }
  for (const [source, sessions] of removed) {
    const first = sessions[0];
    if (!first) continue;
    for (const [target, next] of additionsById.get(first.id) ?? []) {
      if (source !== target && sameData(sessions, next)) {
        changes.add(source);
        changes.add(target);
      }
    }
  }
  return [...changes];
}

const dayActivityChanged =
  "A session was recorded or started on one of these days.";
export const weekActivityConflict = {
  reason: "week_activity",
  message: `${dayActivityChanged} Use the cloud version, then reopen the editor to see the updated plan.`,
};

/**
 * The fewest swaps that turn `start` into `goal`, as pairs of positions.
 * Each value names a session; a week has at most seven open days, so a
 * breadth-first search over the arrangements stays small.
 */
function fewestSwaps(
  start: number[],
  goal: number[],
): [number, number][] | undefined {
  const target = goal.join(",");
  const paths = new Map<string, [number, number][]>([[start.join(","), []]]);
  let frontier = [start];
  while (frontier.length > 0) {
    const next: number[][] = [];
    for (const state of frontier) {
      const path = paths.get(state.join(",")) ?? [];
      if (state.join(",") === target) return path;
      state.forEach((key, i) => {
        if (key === goal[i]) return;
        for (let j = i + 1; j < state.length; j += 1) {
          // Days already holding their session stay out of the swaps.
          if (state[j] === key || state[j] === goal[j]) continue;
          const swapped = [...state];
          [swapped[i], swapped[j]] = [state[j] ?? key, key];
          const id = swapped.join(",");
          if (paths.has(id)) continue;
          paths.set(id, [...path, [i, j]]);
          next.push(swapped);
        }
      });
    }
    frontier = next;
  }
  return undefined;
}

/**
 * One row of the reorganise list. `source` is the day whose planned session
 * sits on `day`; a new arrangement starts with every session on its own day.
 */
export type WeekSlot = {
  day: string;
  source: string;
  session: string;
  locked: boolean;
};

/** The week as the reorganise list shows it, with `order[i]` placed on the week's day `i`. */
export function weekSlots(
  settings: Settings,
  days: string[],
  order: string[],
  today: string,
  records: RecordEntry[],
): WeekSlot[] {
  const locked = lockedDays(days, today, records);
  return days.map((day, index) => {
    const source = order[index] ?? day;
    return {
      day,
      source,
      session:
        scheduledSessions(settings, source).map(sessionName).join(" + ") ||
        "Rest",
      locked: locked[index] ?? true,
    };
  });
}

/**
 * Applies a drag in the reorganise list. The moved sessions land among the
 * open days in the order shown, and fixed days keep their sessions. Indices
 * follow SwiftUI's `onMove`, which the website's list follows too:
 * `destination` counts rows before the moved ones are taken out.
 */
export function reorderWeek(
  order: string[],
  locked: boolean[],
  sources: number[],
  destination: number,
) {
  const moving = sources.filter(
    (index) => !locked[index] && index < order.length,
  );
  if (moving.length === 0) return order;
  const stays = (index: number) => !locked[index] && !moving.includes(index);
  const open = order.filter((_, index) => stays(index));
  const at = order
    .slice(0, Math.max(0, destination))
    .filter((_, index) => stays(index)).length;
  open.splice(at, 0, ...moving.map((index) => order[index] ?? ""));
  let next = 0;
  return order.map((source, index) =>
    locked[index] ? source : (open[next++] ?? source),
  );
}

/**
 * The days whose session changes, as "2 days change: Sat 28, Sun 29." The
 * list shows the new sessions, so this names only the days.
 */
export function reorderPreview(
  settings: Settings,
  days: string[],
  order: string[],
) {
  const changed = days.filter(
    (day, index) =>
      !sameSessions(
        scheduledSessions(settings, order[index] ?? day),
        scheduledSessions(settings, day),
      ),
  );
  if (changed.length === 0) return "";
  const names = changed.map((day) =>
    formatShortDate(day).split(" ").slice(0, 2).join(" "),
  );
  return `${changed.length === 1 ? "1 day changes" : `${changed.length} days change`}: ${names.join(", ")}.`;
}

/**
 * Turns the arrangement the list shows into settings with the fewest swaps
 * of the shared reorganise rule, so only days whose session changes gain a
 * dated plan. A change saved on another device since the sheet opened stops
 * the save, so it never overwrites that edit.
 */
export function planWeek(
  origin: { settings: Settings; revision: number },
  latest: { revision: number; data: Entity | null },
  days: string[],
  order: string[],
  today: string,
  records: RecordEntry[],
): { settings: Settings } | { error: string } {
  if (
    latest.revision !== origin.revision ||
    !sameData(latest.data, origin.settings)
  )
    return {
      error:
        "Your plan changed. Close this sheet and reopen it to use the saved plan.",
    };
  // The arrangement must hold exactly this week's days, so a draft never lands on another week.
  if (
    order.length !== days.length ||
    [...order].sort().join() !== [...days].sort().join()
  )
    return {
      error:
        "The week changed. Close this sheet and reopen it to arrange the week shown.",
    };
  const sessions: ScheduledSession[][] = [];
  const keyOf = (plan: ScheduledSession[]) => {
    const found = sessions.findIndex((session) => sameSessions(session, plan));
    if (found >= 0) return found;
    sessions.push(plan);
    return sessions.length - 1;
  };
  const current = days.map((day) =>
    keyOf(scheduledSessions(origin.settings, day)),
  );
  const wanted = days.map((day, index) =>
    keyOf(scheduledSessions(origin.settings, order[index] ?? day)),
  );
  const locked = lockedDays(days, today, records);
  const open = days.flatMap((_, index) => (locked[index] ? [] : [index]));
  const recorded = `${dayActivityChanged} Close this sheet and reopen it to see the current week.`;
  if (
    current.some((key, index) => !open.includes(index) && key !== wanted[index])
  )
    return { error: recorded };
  const swaps = fewestSwaps(
    open.map((index) => current[index] ?? -1),
    open.map((index) => wanted[index] ?? -1),
  );
  if (!swaps) return { error: recorded };
  try {
    let settings = origin.settings;
    for (const [a, b] of swaps) {
      const [first, second] = [
        days[open[a] ?? -1] ?? "",
        days[open[b] ?? -1] ?? "",
      ];
      // The shared rule moves a planned session, so a rest day is never the source.
      const [from, to] =
        scheduledSessions(settings, first).length === 0
          ? [second, first]
          : [first, second];
      settings = reorganiseDays(settings, from, to, today, records);
    }
    return { settings };
  } catch (problem) {
    return {
      error:
        problem instanceof Error ? problem.message : "Check the selected days.",
    };
  }
}

export const sessionCopy = {
  add: "Add session",
  addRun: "Easy run",
  addStructuredRun: "Structured run",
  unavailable: "This planned session is no longer available.",
  limit: "This date has reached its session limit.",
  past: "Choose today or an upcoming day.",
  started: "This session has already been started or recorded.",
  failed: "The plan could not be saved. Check sync and try again.",
};

/**
 * Recognises isolated changes to the date's regular slot. Before the plan's
 * start date the repeating week leaves that slot empty.
 */
export function regularSessionChange(before: Settings, after: Settings) {
  const { dayPlans: previous, ...beforeSettings } = withoutPlanHistory(before);
  const { dayPlans: next, ...afterSettings } = withoutPlanHistory(after);
  if (!next) return undefined;
  const dates = new Set([...Object.keys(previous ?? {}), ...Object.keys(next)]);
  const changed = [...dates].filter(
    (date) => !sameData(previous?.[date], next[date]),
  );
  const date = changed[0];
  if (changed.length !== 1 || !date || !sameData(beforeSettings, afterSettings))
    return undefined;
  if (
    sameData(next[date], { type: "rest", routine: null }) &&
    scheduledFromStart(before, date).type !== "rest"
  )
    return { date, operation: "remove" as const };
  if (
    (before.extraSessions?.[date]?.length ?? 0) === maximumExtraSessions &&
    scheduledFromStart(before, date).type === "rest" &&
    next[date] &&
    next[date].type !== "rest"
  )
    return { date, operation: "add" as const };
  return undefined;
}

/**
 * Whether the date holds as many sessions as it can. Before the plan's
 * start date the repeating week leaves the regular slot free.
 */
export function daySessionLimitReached(settings: Settings, date: string) {
  return (
    (settings.extraSessions?.[date]?.length ?? 0) >= maximumExtraSessions &&
    scheduledFromStart(settings, date).type !== "rest"
  );
}

export function removableDaySessions(
  settings: Settings,
  date: string,
  today: string,
  records: RecordEntry[],
) {
  if (date < today) return [];
  return dayInfo(
    settings,
    completedActivity(records),
    date,
    today,
  ).sessions.flatMap(({ plan, name }) => {
    const id = plan.id ?? regularSessionId;
    return extraSessionLocked(settings, date, records, id)
      ? []
      : [{ id, name, plan }];
  });
}

/** Removes one scheduled occurrence from its date. */
export function removeDaySession(
  settings: Settings,
  date: string,
  today: string,
  records: RecordEntry[],
  choice: { id: string; plan: ScheduledSession },
): ReturnType<typeof saveExtraSession> {
  const { id, plan } = choice;
  if (!sameData(plannedSession(settings, date, id), plan))
    return { error: sessionCopy.unavailable };
  if (id !== regularSessionId)
    return saveExtraSession(settings, date, today, records, { id, run: null });
  if (date < today) return { error: sessionCopy.past };
  if (extraSessionLocked(settings, date, records, id))
    return { error: sessionCopy.started };
  const parsed = settingsSchema.safeParse({
    ...settings,
    dayPlans: { ...settings.dayPlans, [date]: { type: "rest", routine: null } },
  });
  return parsed.success
    ? { settings: parsed.data }
    : { error: parsed.error.issues[0]?.message ?? sessionCopy.failed };
}

/** Add, edit or remove one dated session, leaving the repeating plan in place. */
export function saveExtraSession(
  settings: Settings,
  day: string,
  today: string,
  records: RecordEntry[],
  change: { add: ExtraSession } | { id: string; run: StructuredRun | null },
): { settings: Settings } | { error: string } {
  if (day < today) return { error: sessionCopy.past };
  const extraSessions = { ...settings.extraSessions };
  const sessions = extraSessions[day] ?? [];
  let dayPlans = settings.dayPlans;
  if ("add" in change) {
    if (daySessionLimitReached(settings, day))
      return { error: sessionCopy.limit };
    if (sessions.length === maximumExtraSessions) {
      // Reuse an empty regular slot when all separately stored slots are taken.
      const session = change.add;
      const plan =
        session.type === "strength"
          ? { type: session.type, routine: session.routine }
          : { type: session.type, routine: null, run: session.run };
      dayPlans = { ...dayPlans, [day]: plan };
      if (
        extraSessionLocked(
          { ...settings, dayPlans },
          day,
          records,
          regularSessionId,
        )
      )
        return { error: sessionCopy.started };
    } else {
      extraSessions[day] = [...sessions, change.add];
    }
  } else {
    const session = sessions.find(({ id }) => id === change.id);
    if (!session || (change.run && session.type !== "run"))
      return { error: sessionCopy.unavailable };
    if (extraSessionLocked(settings, day, records, change.id))
      return { error: sessionCopy.started };
    if (change.run) {
      const run = change.run;
      extraSessions[day] = sessions.map((item) =>
        item.id === change.id ? { id: item.id, type: "run", run } : item,
      );
    } else {
      const remaining = sessions.filter(({ id }) => id !== change.id);
      if (remaining.length) extraSessions[day] = remaining;
      else delete extraSessions[day];
    }
  }
  const parsed = settingsSchema.safeParse({
    ...settings,
    dayPlans,
    extraSessions: Object.keys(extraSessions).length
      ? extraSessions
      : undefined,
  });
  return parsed.success
    ? { settings: parsed.data }
    : { error: parsed.error.issues[0]?.message ?? sessionCopy.failed };
}

/** One planned session on a date, as the week's editor names it. */
export type DaySessionRef = {
  day: string;
  id: string;
  plan: ScheduledSession;
};

/** The key the week's editor gives a session, unique within the week. */
export const daySessionKey = ({ day, id }: { day: string; id: string }) =>
  `${day}:${id}`;

/**
 * The sessions on `day` the week's editor can change. A past day, or one
 * with a recorded or started session, stays as it is.
 */
export function editableDaySessions(
  settings: Settings,
  day: string,
  today: string,
  records: RecordEntry[],
): DaySessionRef[] {
  if (lockedDay(day, today, records)) return [];
  return removableDaySessions(settings, day, today, records).map(
    ({ id, plan }) => ({ day, id, plan }),
  );
}

/**
 * Puts a copy of `plan` on `day` under `id`, and says which id it landed
 * under. A day with no sessions takes it as its own plan for that date, as
 * a reorganisation does; any other day takes it as an added session.
 */
function placeSession(
  settings: Settings,
  day: string,
  today: string,
  records: RecordEntry[],
  plan: ScheduledSession,
  id: string,
): { settings: Settings; id: string } | { error: string } {
  if (day < today) return { error: sessionCopy.past };
  if (plan.type === "strength" && !plan.routine)
    return { error: sessionCopy.unavailable };
  if (
    scheduledSessionsFromStart(settings, day).length === 0 &&
    !lockedDay(day, today, records)
  ) {
    const parsed = settingsSchema.safeParse({
      ...settings,
      dayPlans: {
        ...settings.dayPlans,
        [day]: {
          type: plan.type,
          routine: plan.type === "strength" ? (plan.routine ?? null) : null,
          ...(plan.run ? { run: plan.run } : {}),
        },
      },
    });
    return parsed.success
      ? { settings: parsed.data, id: regularSessionId }
      : { error: parsed.error.issues[0]?.message ?? sessionCopy.failed };
  }
  const add: ExtraSession =
    plan.type === "strength" && plan.routine
      ? { id, type: "strength", routine: plan.routine }
      : { id, type: "run", ...(plan.run ? { run: plan.run } : {}) };
  const saved = saveExtraSession(settings, day, today, records, { add });
  if ("error" in saved) return saved;
  // A full day reuses its empty regular slot for the session.
  return {
    settings: saved.settings,
    id: saved.settings.extraSessions?.[day]?.some(
      (session) => session.id === id,
    )
      ? id
      : regularSessionId,
  };
}

/**
 * Moves one session to another date, and says which id it
 * landed under. Both days must be open: today or later, with nothing
 * recorded or started, so a result never loses the plan it completed. A
 * moved added session keeps its id unless the day already uses it; a moved
 * regular session takes `id` when it lands as an added one.
 */
export function moveDaySession(
  settings: Settings,
  session: DaySessionRef,
  to: string,
  today: string,
  records: RecordEntry[],
  id: string,
): { settings: Settings; id: string } | { error: string } {
  if (session.day === to) return { settings, id: session.id };
  if (lockedDay(session.day, today, records) || lockedDay(to, today, records))
    return { error: editCopy.locked };
  const removed = removeDaySession(
    settings,
    session.day,
    today,
    records,
    session,
  );
  if ("error" in removed) return removed;
  const taken =
    session.id === regularSessionId ||
    removed.settings.extraSessions?.[to]?.some(
      (extra) => extra.id === session.id,
    );
  return placeSession(
    removed.settings,
    to,
    today,
    records,
    session.plan,
    taken ? id : session.id,
  );
}

/**
 * The sessions in `selection` that the editor can still change as they
 * were when chosen. One replaced since, such as by another device, drops
 * out rather than taking its replacement along.
 */
export function stillSelected(
  selection: DaySessionRef[],
  editable: DaySessionRef[],
) {
  return selection.filter((chosen) =>
    editable.some(
      (session) =>
        session.day === chosen.day &&
        session.id === chosen.id &&
        sameData(session.plan, chosen.plan),
    ),
  );
}

/** Adds a copy of each session to its own day, with ids from `newId`. */
export function duplicateDaySessions(
  settings: Settings,
  sessions: DaySessionRef[],
  today: string,
  records: RecordEntry[],
  newId: () => string,
): { settings: Settings } | { error: string } {
  let next = settings;
  for (const session of sessions) {
    if (lockedDay(session.day, today, records))
      return { error: editCopy.locked };
    if (!sameData(plannedSession(next, session.day, session.id), session.plan))
      return { error: sessionCopy.unavailable };
    const result = placeSession(
      next,
      session.day,
      today,
      records,
      session.plan,
      newId(),
    );
    if ("error" in result) return result;
    next = result.settings;
  }
  return { settings: next };
}

/** Takes each session off its day. */
export function deleteDaySessions(
  settings: Settings,
  sessions: DaySessionRef[],
  today: string,
  records: RecordEntry[],
): { settings: Settings } | { error: string } {
  let next = settings;
  for (const session of sessions) {
    if (lockedDay(session.day, today, records))
      return { error: editCopy.locked };
    const result = removeDaySession(next, session.day, today, records, session);
    if ("error" in result) return result;
    next = result.settings;
  }
  return { settings: next };
}

/**
 * The open days in `days` that can take a new session (`>= today`). The
 * menu offers `defaultDay` first — `selectedDate` when it is open in this
 * week, otherwise the first open day — and lists the rest under "Other days".
 */
export function editorAddDays(
  days: readonly string[],
  selectedDate: string,
  today: string,
): { defaultDay: string | undefined; otherDays: string[] } {
  const open = days.filter((day) => day >= today);
  const defaultDay = open.includes(selectedDate) ? selectedDate : open[0];
  return {
    defaultDay,
    otherDays: defaultDay ? open.filter((day) => day !== defaultDay) : [],
  };
}

/** A selection can include sessions on dates outside the visible week. */
export function editorSelection(
  settings: Settings,
  selected: DaySessionRef[],
  today: string,
  records: RecordEntry[],
) {
  const days = new Set(selected.map(({ day }) => day));
  return stillSelected(
    selected,
    [...days].flatMap((day) =>
      editableDaySessions(settings, day, today, records),
    ),
  );
}

/** Move the selection as one change, including across week boundaries. */
export function moveSelectedSessions(
  settings: Settings,
  selected: DaySessionRef[],
  to: string,
  today: string,
  records: RecordEntry[],
  newId: () => string,
) {
  let next = settings;
  for (const session of selected) {
    const result = moveDaySession(next, session, to, today, records, newId());
    if ("error" in result) return result;
    next = result.settings;
  }
  return { settings: next };
}

function dayChanged(before: Settings, after: Settings, day: string) {
  return (
    !sameData(before.dayPlans?.[day], after.dayPlans?.[day]) ||
    !sameData(before.extraSessions?.[day], after.extraSessions?.[day])
  );
}

/** All dated overrides an edit touches, even when its source is off screen. */
function editedDates(before: Settings, after: Settings) {
  const dates = new Set([
    ...Object.keys(before.dayPlans ?? {}),
    ...Object.keys(after.dayPlans ?? {}),
    ...Object.keys(before.extraSessions ?? {}),
    ...Object.keys(after.extraSessions ?? {}),
  ]);
  return [...dates].filter((day) => dayChanged(before, after, day));
}

/** The plan the editor opened. Edits stay in memory until Save. */
export function openWeekDraft(settings: Settings, today: string) {
  return { settings, today };
}

// Compare each day as it stood just before activity synced with the saved
// plan. Earlier edits can cancel each other out, and later additions are valid.
function hasNewlyLockedDay(
  dates: string[],
  edits: WeekEdit[],
  opened: ReturnType<typeof openWeekDraft>,
  today: string,
  records: RecordEntry[],
) {
  const active = activityDates(records);
  return dates.some((day) => {
    if (day >= opened.today && day < today) return true;
    if (!active.has(day)) return false;
    const last = edits.findLast((edit) =>
      edit.daysWithoutActivity.includes(day),
    );
    return last !== undefined && dayChanged(opened.settings, last.after, day);
  });
}

/** Save every edited week in one revision, preserving newer plans and activity. */
export function saveWeekDraft(
  opened: ReturnType<typeof openWeekDraft>,
  history: WeekEditHistory,
  today: string,
  records: RecordEntry[],
  sync: {
    storedContract: number;
    latest: (id: string) => { data: Entity | null; revision: number };
    put: (settings: Settings, id: string, revision: number) => boolean;
  },
): string | null {
  const draft = history.done.at(-1)?.after;
  if (!draft) return null;
  const dates = editedDates(opened.settings, draft);
  if (!dates.length) return null;
  const latest = sync.latest(settingsId);
  if (!sameData(latest.data, opened.settings)) return editCopy.stale;
  if (hasNewlyLockedDay(dates, history.done, opened, today, records))
    return editCopy.activityChanged;
  if (requiredContract(draft) > sync.storedContract) return editCopy.newer;
  return sync.put(draft, settingsId, latest.revision)
    ? null
    : sessionCopy.failed;
}

/** Each step remembers the date shown when it was made. */
export type WeekEdit = {
  before: Settings;
  after: Settings;
  date: string;
  /** Changed days without a workout or run at the time of this edit. */
  daysWithoutActivity: string[];
};
export type WeekEditHistory = { done: WeekEdit[]; undone: WeekEdit[] };
export const emptyWeekEditHistory: WeekEditHistory = { done: [], undone: [] };

export function recordWeekEdit(
  history: WeekEditHistory,
  before: Settings,
  after: Settings,
  date: string,
  records: RecordEntry[],
): WeekEditHistory {
  const active = activityDates(records);
  const daysWithoutActivity = editedDates(before, after).filter(
    (day) => !active.has(day),
  );
  return {
    done: [...history.done, { before, after, date, daysWithoutActivity }],
    undone: [],
  };
}

/**
 * Undo only rolls back unsaved edits, so it can unwind a conflict after
 * a workout syncs. Redo and Save still check the affected dates.
 */
function stepWeekEdit(
  history: WeekEditHistory,
  direction: "undo" | "redo",
  latest: Settings,
):
  | { settings: Settings; history: WeekEditHistory; date: string }
  | { error: string } {
  const from = direction === "undo" ? history.done : history.undone;
  const edit = from.at(-1);
  if (!edit) return { error: editCopy.nothing };
  const [current, target] =
    direction === "undo"
      ? [edit.after, edit.before]
      : [edit.before, edit.after];
  if (!sameData(latest, current)) return { error: editCopy.changed };
  const rest = from.slice(0, -1);
  return {
    date: edit.date,
    settings: target,
    history:
      direction === "undo"
        ? { done: rest, undone: [...history.undone, edit] }
        : { done: [...history.done, edit], undone: rest },
  };
}

/** Takes back the latest change. */
export const undoWeekEdit = (history: WeekEditHistory, latest: Settings) =>
  stepWeekEdit(history, "undo", latest);

/** Makes the latest undone change again. */
export function redoWeekEdit(
  history: WeekEditHistory,
  latest: Settings,
  today: string,
  records: RecordEntry[],
  opened: ReturnType<typeof openWeekDraft>,
) {
  const step = stepWeekEdit(history, "redo", latest);
  if ("error" in step) return step;
  if (
    hasNewlyLockedDay(
      editedDates(latest, step.settings),
      history.undone.slice(-1),
      opened,
      today,
      records,
    )
  )
    return { error: editCopy.locked };
  return step;
}

/** Words for editing a week. Icon buttons use them as their names. */
export const editCopy = {
  edit: "Edit week",
  save: "Save",
  cancel: "Cancel",
  saveFirst: "Save your changes before leaving the editor?",
  continue: "Save and continue",
  stale:
    "Your plan changed. Cancel and reopen the editor to see the latest version.",
  activityChanged:
    "A day you edited is now locked. Undo the changes to that day and save again.",
  moveHere: "Move here",
  moveTo: (day: string, rest = false) =>
    `Move here, ${day}${rest ? ", rest day" : ""}`,
  undo: "Undo",
  redo: "Redo",
  undone: "Change undone.",
  redone: "Change redone.",
  nothing: "There's nothing to undo or redo.",
  changed:
    "The week has changed since, so that change can't be undone or redone.",
  duplicate: "Duplicate",
  delete: "Delete",
  clear: "Clear selection",
  add: (day: string) => `Add a session to ${day}`,
  otherDays: "Other days",
  move: (name: string, day: string) => `Move ${name} on ${day}`,
  selected: (count: number) =>
    count === 1 ? "1 session selected" : `${count} sessions selected`,
  moved: (name: string, day: string) => `${name} moved to ${day}.`,
  locked:
    "Past days and days with a recorded or started session stay as they are.",
  newer:
    "This change needs a newer version of byo.fitness. Try again after it updates.",
};

export function extraSessionLocked(
  settings: Settings,
  day: string,
  records: RecordEntry[],
  id: string,
) {
  const regular = id === regularSessionId;
  return (
    records.some(
      ({ data }) =>
        data.kind === "workout" &&
        data.date === day &&
        !data.finishedAt &&
        (data.planSessionId === id ||
          (regular &&
            !data.planSessionId &&
            scheduled(settings, day).type === "strength")),
    ) ||
    sessionResults(
      scheduledSessions(settings, day),
      completedActivity(records).get(day),
    ).has(regular ? undefined : id)
  );
}

/**
 * Whether the run a screen showed from `shown` is still planned on `day` in
 * the `latest` settings Fitness sent, with the same steps (`sameRunPlan`).
 * `sessionId` names an added session; without it, the day's regular session.
 * With `now`, a `day` that is no longer today in `latest`'s time zone counts
 * as removed.
 */
export function plannedRunStatus(
  shown: Settings,
  latest: Settings | undefined,
  day: string,
  sessionId?: string,
  now?: number,
): "current" | "changed" | "removed" {
  if (
    latest &&
    now !== undefined &&
    localDate(latest.timezone, new Date(now)) !== day
  )
    return "removed";
  const find = (settings: Settings) => {
    // As Week shows the day: the repeating week starts on the start date.
    const session = sessionId
      ? plannedSessionFromStart(settings, day, sessionId)
      : scheduledFromStart(settings, day);
    return session?.type === "run" ? session : undefined;
  };
  const after = latest && find(latest);
  if (!after) return "removed";
  return sameRunPlan(find(shown)?.run, after.run) ? "current" : "changed";
}

/** Updates one calendar date or its weekday's repeating run. */
export function saveRunPlan(
  settings: Settings,
  day: string,
  today: string,
  records: RecordEntry[],
  repeat: boolean,
  run: StructuredRun | null,
): { settings: Settings } | { error: string } {
  if (lockedDay(day, today, records)) return { error: runCopy.blocked };
  if (scheduledFromStart(settings, day).type === "strength")
    return { error: runCopy.strength };
  const dayPlans = { ...settings.dayPlans };
  const weekday = runWeekday(day);
  if (!weekday) return { error: runCopy.blocked };
  const index = weekdays.indexOf(weekday);
  let next: Settings;
  if (repeat) {
    if (settings.schedule[index] === "strength")
      return { error: runCopy.weeklyStrength };
    const weeklyRuns = { ...settings.weeklyRuns };
    if (run) {
      weeklyRuns[weekday] = run;
      delete dayPlans[day];
    } else {
      delete weeklyRuns[weekday];
    }
    next = {
      ...settings,
      dayPlans,
      weeklyRuns: Object.keys(weeklyRuns).length ? weeklyRuns : undefined,
      schedule: run
        ? settings.schedule.map((type, i) => (i === index ? "run" : type))
        : settings.schedule,
    };
  } else {
    if (run) dayPlans[day] = { type: "run", routine: null, run };
    else delete dayPlans[day];
    next = { ...settings, dayPlans };
  }
  const result = settingsSchema.safeParse(next);
  return result.success
    ? { settings: result.data }
    : { error: result.error.issues[0]?.message ?? runCopy.failed };
}

/** Words the Week screens share. */
export const weekCopy = {
  title: "Week",
  full: "Full week",
  compact: "Compact week",
  previousWeek: "Previous week",
  nextWeek: "Next week",
  today: "Today",
  strength: "Strength",
  runs: "Runs",
  kcal: "kcal",
  rest: "Rest",
  start: "Start",
  resume: "Resume",
  results: "Results",
  expand: "Show the day's plan",
  collapse: "Show less",
  reset: "Reset week to repeating plan",
  schedule: "Edit the repeating schedule",
};

/**
 * A session's colour: strength takes its routine's slot (A, B or C, in the
 * order of the routines), runs are Run, and anything else is Other.
 */
export function sessionKindOf(
  settings: Settings,
  plan: {
    type: ScheduledSession["type"];
    routine?: ScheduledSession["routine"];
  },
): SessionKind {
  if (plan.type === "run") return "run";
  if (plan.type !== "strength" || !plan.routine) return "other";
  const routine = plan.routine;
  let index = settings.routines.findIndex(({ id }) => id === routine.id);
  if (index < 0)
    index = settings.routines.findIndex(({ name }) => name === routine.name);
  return (["a", "b", "c"] as const)[index] ?? "other";
}

const otherKindNames = { run: "Run", other: "Other" } as const;

/** A session kind's name for keys and labels: the routine's name for A, B and C. */
export function sessionKindName(settings: Settings, kind: SessionKind) {
  if (kind === "run" || kind === "other") return otherKindNames[kind];
  return (
    settings.routines[["a", "b", "c"].indexOf(kind)]?.name ??
    otherKindNames.other
  );
}

/** A day's or session's status circle state; a workout still in progress shows as in progress, even past its day. */
export function planStateOf(state: DayState, inProgress = false): PlanState {
  if (state === "done") return "done";
  // A workout still open on a past day is in progress, not missed.
  if (inProgress) return "inProgress";
  if (state === "missed") return "notRecorded";
  if (state === "rest") return "rest";
  return "planned";
}

/** What a Week row shows beside a session's name. */
export type SessionFacts =
  | { kind: "sets"; done: number; total: number }
  | { kind: "run"; km: number; seconds: number }
  | {
      kind: "plan";
      minutes?: number;
      /** The time is an estimate. */
      approximate?: boolean;
      exercises?: number;
      maxSets?: number;
      km?: number;
      /** The distance is an estimate. */
      approximateKm?: boolean;
    }
  | { kind: "none" };

/**
 * A session's facts for its Week row: the sets handled or the distance and
 * time once done, the length, exercises and set limit while planned, and
 * nothing once it was not recorded.
 */
export function sessionFacts(
  session: { plan: ScheduledSession; state: DayState; resultId?: string },
  records: RecordEntry[],
): SessionFacts {
  const { plan, state, resultId } = session;
  if (state === "done") {
    const result = resultId
      ? trainingRecords(records).find(({ id }) => id === resultId)?.data
      : undefined;
    if (result?.kind === "workout") {
      const sets = result.exercises.flatMap(({ sets }) => sets);
      return {
        kind: "sets",
        done: sets.filter((set) => set.done).length,
        total: sets.length,
      };
    }
    if (result?.kind === "run")
      return {
        kind: "run",
        km: Math.round(result.distanceKm * 100) / 100,
        seconds: Math.round(result.minutes * 60),
      };
    return { kind: "none" };
  }
  if (state !== "planned") return { kind: "none" };
  if (plan.type === "strength" && plan.routine)
    return {
      kind: "plan",
      minutes: sessionMinutes(plan.routine, plan.intro),
      exercises: plan.routine.exercises.length,
      ...(plan.intro ? { maxSets: 2 } : {}),
    };
  if (plan.type === "run" && plan.run) {
    const timeline = runTimeline(plan.run);
    const seconds = timeline.exactSeconds ?? timeline.estimatedSeconds;
    const metres = timeline.distanceMetres ?? timeline.estimatedDistanceMetres;
    return {
      kind: "plan",
      ...(seconds === undefined ? {} : { minutes: Math.round(seconds / 60) }),
      ...(timeline.exactSeconds === undefined && seconds !== undefined
        ? { approximate: true }
        : {}),
      ...(metres === undefined ? {} : { km: Math.round(metres / 100) / 10 }),
      ...(timeline.distanceMetres === undefined && metres !== undefined
        ? { approximateKm: true }
        : {}),
    };
  }
  return { kind: "plan" };
}

/** The first outstanding plan gets the main action. A workout already
 * running has its own Resume action above the plans. */
export function dayAgenda(
  info: ReturnType<typeof dayInfo>,
  day: string,
  active?: Entity,
) {
  const cards = dayCards(info, day, active);
  const summary = dayActivitySummary(info);
  const primary = active
    ? undefined
    : cards.find((card) => card.state === "planned");
  return { cards, summary, primary };
}

/** A day with several activities shows its progress, or a total only when
 * every plan has a duration. A free run has no fixed length. */
export function dayActivitySummary({ sessions }: ReturnType<typeof dayInfo>) {
  if (sessions.length < 2) return null;
  const count = `${sessions.length} activities`;
  const done = sessions.filter((session) => session.state === "done").length;
  if (done) return `${count} · ${done} done`;
  let total = 0;
  let estimated = false;
  for (const session of sessions) {
    const facts = sessionFacts(session, []);
    if (facts.kind !== "plan" || !facts.minutes) return count;
    total += facts.minutes;
    estimated ||= Boolean(facts.approximate);
  }
  return `${count} · ${estimated ? "about " : ""}${total} min`;
}

/** In a shared day, a single unpaced step fits under the run title.
 * Missed runs keep their target until a result takes its place.
 * Paced runs and intervals keep their interactive timeline. */
export function compactRunTarget(
  run: StructuredRun | undefined,
  grouped: boolean,
  state: DayState,
) {
  if (state !== "planned" && state !== "missed") return null;
  const step = run?.steps[0];
  return grouped && run?.steps.length === 1 && step && !step.pace
    ? runStepTarget(step)
    : null;
}

/** A strength plan has room to spell out the counts in the selected day. */
export function strengthPlanSummary(facts: SessionFacts) {
  if (facts.kind !== "plan" || facts.exercises === undefined) return null;
  return [
    facts.minutes === undefined ? undefined : `${facts.minutes} min`,
    `${facts.exercises} ${facts.exercises === 1 ? "exercise" : "exercises"}`,
    facts.maxSets === undefined
      ? undefined
      : `Up to ${facts.maxSets} sets each`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The facts as words, for a row's label. */
export function sessionFactsText(facts: SessionFacts): string {
  switch (facts.kind) {
    case "sets":
      return `${facts.done} of ${facts.total} sets`;
    case "run":
      return `${facts.km} km in ${Math.floor(facts.seconds / 60)} min ${facts.seconds % 60} s`;
    case "plan":
      return [
        facts.minutes === undefined
          ? undefined
          : `${facts.approximate ? "about " : ""}${facts.minutes} min`,
        facts.km === undefined
          ? undefined
          : `${facts.approximateKm ? "about " : ""}${facts.km} km`,
        facts.exercises === undefined
          ? undefined
          : `${facts.exercises} ${facts.exercises === 1 ? "exercise" : "exercises"}`,
        facts.maxSets === undefined ? undefined : `up to ${facts.maxSets} sets`,
      ]
        .filter(Boolean)
        .join(", ");
    case "none":
      return "";
  }
}

/** One session on a Week row: its name, colour, facts and status circle. */
export type WeekSessionRow = {
  /** The added session's ID, "regular" for the date's own session, or "active" for a stray workout. */
  key: string;
  name: string;
  kind: SessionKind;
  facts: SessionFacts;
  state: PlanState;
  added: boolean;
};

/**
 * The sessions a Week row shows for `day`, in order, each with its facts
 * and status circle. The workout in progress marks the session it was
 * started for. A workout started from another day's plan follows the
 * day's sessions as an added session in progress. A rest day has none.
 */
export function weekSessionRows(
  settings: Settings,
  info: ReturnType<typeof dayInfo>,
  day: string,
  records: RecordEntry[],
  active?: Entity,
): WeekSessionRow[] {
  const rows: WeekSessionRow[] = info.sessions.map((session) => ({
    key: session.plan.id ?? "regular",
    name: session.name,
    kind: sessionKindOf(settings, session.plan),
    facts: sessionFacts(session, records),
    state: planStateOf(
      session.state,
      isActiveSession(active, day, session.plan),
    ),
    added: Boolean(session.plan.id),
  }));
  const stray = strayActiveWorkout(
    active,
    day,
    info.sessions.map(({ plan }) => plan),
  );
  if (stray?.kind === "workout") {
    const sets = stray.exercises.flatMap((exercise) => exercise.sets);
    const routine = settings.routines.find(({ id }) => id === stray.routineId);
    rows.push({
      key: "active",
      name: stray.name,
      kind: sessionKindOf(settings, { type: "strength", routine }),
      facts: {
        kind: "sets",
        done: sets.filter((set) => set.done).length,
        total: sets.length,
      },
      state: "inProgress",
      added: true,
    });
  }
  return rows;
}

/** The strip and full list announce every session. The strip has room for two
 * marks. On busier days the count leads into the complete plan. */
export function weekDayDisplay(
  day: string,
  today: string,
  info: ReturnType<typeof dayInfo>,
  sessions: WeekSessionRow[],
) {
  const [weekday = "", number = ""] = formatShortDate(day).split(" ");
  const isToday = day === today;
  const restState: PlanState = info.state === "done" ? "done" : "rest";
  const descriptions = sessions.map((row) =>
    [
      row.name,
      planStateLabel(row.state, row.added).toLowerCase(),
      sessionFactsText(row.facts),
    ]
      .filter(Boolean)
      .join(", "),
  );
  if (!sessions.length)
    descriptions.push(
      restState === "done"
        ? `${weekCopy.rest}, ${info.status.toLowerCase()}`
        : weekCopy.rest,
    );
  const label = [
    formatDate(day),
    isToday ? "today" : undefined,
    ...descriptions,
  ]
    .filter(Boolean)
    .join(", ");
  const marks =
    sessions.length > 2
      ? sessions.length
      : sessions.map(({ key, kind, state }) =>
          state === "planned" ? { key, swatch: kind } : { key, state },
        );
  return { weekday, number, isToday, restState, label, marks };
}

/**
 * A planned session as a ring segment's state. A workout still in progress
 * counts as planned, even past its day.
 */
export function segmentState(
  session: { plan: ScheduledSession; state: DayState },
  day: string,
  active?: Entity,
): RingSegment["state"] {
  if (session.state === "done") return "done";
  return session.state === "missed" &&
    !isActiveSession(active, day, session.plan)
    ? "notRecorded"
    : "planned";
}

/**
 * The week's totals rings: one segment per strength session and per run,
 * in the session's colour. Every session on the plan counts toward it,
 * including sessions added to a day; results no session matched count as
 * added. A workout in progress still counts as planned.
 */
export function weekRings(
  settings: Settings,
  activity: Map<string, DayActivity>,
  monday: string,
  today: string,
  active?: Entity,
) {
  const strength: RingSegment[] = [];
  const runs: RingSegment[] = [];
  for (const day of weekDays(monday)) {
    // The repeating week counts from its start date; results before it
    // still count, as added.
    const info = dayInfo(settings, activity, day, today);
    for (const session of info.sessions) {
      if (session.plan.type !== "strength" && session.plan.type !== "run")
        continue;
      (session.plan.type === "run" ? runs : strength).push({
        kind: sessionKindOf(settings, session.plan),
        state: segmentState(session, day, active),
      });
    }
    const extra = info.sessions.length
      ? unmatchedResults(info)
      : (info.done?.sessions ?? []);
    for (const result of extra)
      (result.type === "run" ? runs : strength).push({
        kind: result.type === "run" ? "run" : "other",
        state: "done",
        added: true,
      });
  }
  return { strength, runs };
}
