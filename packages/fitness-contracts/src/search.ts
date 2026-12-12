import {
  completedActivity,
  formatDate,
  formatShortDate,
  mondayOf,
  multipleSessionsContract,
  regularSessionId,
} from "./domain";
import type { RecordEntry, Settings } from "./domain";
import { keyLifts } from "./key-lifts";
import { planStateLabel } from "./logbook";
import type { PlanState, SessionKind } from "./logbook";
import { runningContract } from "./running";
import {
  dayInfo,
  isActiveSession,
  planStateOf,
  sessionKindOf,
  weekDays,
} from "./week";

/** A page a Go to result opens. */
export type SearchPage =
  | "week"
  | "exercises"
  | "food"
  | "progress"
  | "history"
  | "schedule"
  | "settings";

/** Where a result goes. Each app opens it on its own screen. */
export type SearchTarget =
  | { to: "resume"; workoutId: string }
  | { to: "start"; date: string; routineId: string; sessionId?: string }
  | { to: "plan"; date: string; routineId: string; sessionId?: string }
  /** The Run form for a planned run, showing its plan. */
  | { to: "runPlan"; date: string; sessionId?: string }
  /** A new Run form for a run done today. */
  | { to: "recordRun"; date: string }
  | { to: "weighIn" }
  | { to: "day"; date: string }
  | { to: "page"; page: SearchPage }
  | { to: "guide"; exerciseId: string };

/** The icons a result can lead with. Each app draws its own. */
export type SearchIcon =
  | "play"
  | "plus"
  | "food"
  | "scale"
  | "chart"
  | "week"
  | "exercises"
  | "progress"
  | "history"
  | "schedule"
  | "settings"
  | "info";

/** What leads a result: a session's colour, or an icon in a small tile. */
export type SearchLead = { kind: SessionKind } | { icon: SearchIcon };

export type SearchResult = {
  /** Unique across every group. */
  key: string;
  /** The row's name. The row marks the query in it and in the detail. */
  title: string;
  /** Muted words after the title, such as the date. */
  detail?: string;
  /** A value in mono after the title, such as a lift's latest weight and change. */
  value?: string;
  /** More words the query matches, such as the full date. */
  keywords?: string[];
  lead: SearchLead;
  state?: PlanState;
  added?: boolean;
  /** The row as one sentence for screen readers. */
  spoken: string;
  target: SearchTarget;
};

export type SearchGroupTitle =
  "Actions" | "This week" | "Progress" | "Go to" | "Exercises";

export type SearchGroup = { title: SearchGroupTitle; results: SearchResult[] };

export const searchCopy = {
  empty: "Nothing matches. Try a session, an exercise or a page.",
} as const;

/** Where the query sits in a title, for the row to mark it. */
export function matchRange(
  title: string,
  query: string,
): [number, number] | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  const start = title.toLowerCase().indexOf(needle);
  return start < 0 ? undefined : [start, start + needle.length];
}

function matches(result: SearchResult, needle: string) {
  if (!needle) return true;
  return [result.title, result.detail ?? "", ...(result.keywords ?? [])].some(
    (text) => text.toLowerCase().includes(needle),
  );
}

const spoken = (parts: (string | undefined)[]) =>
  parts.filter(Boolean).join(", ");

/** The pages Go to opens, in the order the app's tabs and menus show them. */
const pages: [string, SearchPage, SearchIcon][] = [
  ["Week", "week", "week"],
  ["Exercises", "exercises", "exercises"],
  ["Food", "food", "food"],
  ["Progress", "progress", "progress"],
  ["History", "history", "history"],
  ["Repeating week", "schedule", "schedule"],
  ["Settings", "settings", "settings"],
];

/**
 * The results the website's command bar and the iPhone's Search tab show
 * for a query, in their groups and order:
 *
 * - **Actions**: resume the open workout or start today's planned
 *   workouts, view the next plan of each routine and the next run still to
 *   come this week, record a run, add a weigh-in and add food.
 * - **This week**: every session this week, opening its day in Week.
 * - **Progress**: the overview's trends, the recent exercises and the easy run pace.
 * - **Go to**: each page.
 * - **Exercises**: the How to guide of each exercise in the routines.
 *
 * A result matches when its title, detail or keywords contain the query,
 * ignoring case. An empty query lists everything, and groups with no
 * matches are left out.
 */
export function searchGroups({
  settings,
  records,
  today,
  query,
  storedContract,
}: {
  settings: Settings;
  records: RecordEntry[];
  today: string;
  query: string;
  /** The contract the account's data was last saved with. */
  storedContract: number;
}): SearchGroup[] {
  const activity = completedActivity(records);
  const active = records.find(
    (record) => record.data.kind === "workout" && !record.data.finishedAt,
  );
  const linkedId = (planId: string | undefined) =>
    planId ??
    (storedContract >= multipleSessionsContract ? regularSessionId : undefined);

  const workouts: SearchResult[] = [];
  if (active?.data.kind === "workout")
    workouts.push({
      key: "resume-workout",
      title: "Resume workout",
      detail: active.data.name,
      lead: { icon: "play" },
      spoken: spoken(["Resume workout", active.data.name]),
      target: { to: "resume", workoutId: active.id },
    });
  else
    for (const session of dayInfo(settings, activity, today, today).sessions) {
      const plan = session.plan;
      if (
        plan.type !== "strength" ||
        !plan.routine ||
        session.state !== "planned"
      )
        continue;
      const sessionId = linkedId(plan.id);
      workouts.push({
        key: `start-${plan.id ?? "regular"}`,
        title: "Start workout",
        detail: session.name,
        lead: { kind: sessionKindOf(settings, plan) },
        spoken: spoken(["Start workout", session.name]),
        target: {
          to: "start",
          date: today,
          routineId: plan.routine.id,
          ...(sessionId ? { sessionId } : {}),
        },
      });
    }

  const week: SearchResult[] = [];
  const plans: SearchResult[] = [];
  const planned = new Set<string>();
  let runPlan: SearchResult | undefined;
  for (const day of weekDays(mondayOf(today))) {
    const info = dayInfo(settings, activity, day, today);
    for (const session of info.sessions) {
      const plan = session.plan;
      const kind = sessionKindOf(settings, plan);
      const added = Boolean(plan.id);
      const state = planStateOf(
        session.state,
        isActiveSession(active?.data, day, plan),
      );
      const date = formatShortDate(day);
      const stateWords = planStateLabel(state, added).toLowerCase();
      const key = `${day}-${plan.id ?? "regular"}`;
      week.push({
        key: `week-${key}`,
        title: session.name,
        detail: date,
        keywords: [formatDate(day)],
        lead: { kind },
        state,
        added,
        spoken: spoken([session.name, date, stateWords]),
        target: { to: "day", date: day },
      });
      if (session.state !== "planned") continue;
      const sessionId = linkedId(plan.id);
      // The next plan of each workout still to come, by the session's own
      // routine, so routines that share a name each keep their action.
      if (
        plan.type === "strength" &&
        plan.routine &&
        !planned.has(plan.routine.id)
      ) {
        planned.add(plan.routine.id);
        const title = `View ${session.name} plan`;
        plans.push({
          key: `plan-${key}`,
          title,
          detail: date,
          lead: { kind },
          state,
          added,
          spoken: spoken([title, date, stateWords]),
          target: {
            to: "plan",
            date: day,
            routineId: plan.routine.id,
            ...(sessionId ? { sessionId } : {}),
          },
        });
      }
      // The next run still to come with a plan to view, as Week offers it.
      if (
        plan.type === "run" &&
        !runPlan &&
        (plan.run ||
          day > today ||
          (day === today && storedContract >= runningContract))
      )
        runPlan = {
          key: `run-plan-${key}`,
          title: "View run plan",
          detail: date,
          keywords: [session.name],
          lead: { kind },
          state,
          added,
          spoken: spoken(["View run plan", session.name, date, stateWords]),
          target: {
            to: "runPlan",
            date: day,
            ...(sessionId ? { sessionId } : {}),
          },
        };
    }
  }

  const actions: SearchResult[] = [
    ...workouts,
    ...plans,
    ...(runPlan ? [runPlan] : []),
    {
      key: "record-run",
      title: "Record a run",
      lead: { icon: "plus" },
      spoken: "Record a run",
      target: { to: "recordRun", date: today },
    },
    {
      key: "weigh-in",
      title: "Add a weigh-in",
      keywords: ["bodyweight"],
      lead: { icon: "scale" },
      spoken: "Add a weigh-in",
      target: { to: "weighIn" },
    },
    {
      key: "add-food",
      title: "Add food",
      lead: { icon: "food" },
      spoken: "Add food",
      target: { to: "page", page: "food" },
    },
  ];

  const progress: SearchResult[] = keyLifts(settings, records, today).map(
    (lift) => ({
      key: `lift-${lift.key}`,
      title: lift.name,
      value: [lift.value, lift.change?.text].filter(Boolean).join(" "),
      lead: { icon: "chart" },
      spoken: lift.spoken,
      target: { to: "page", page: "progress" },
    }),
  );

  const places: SearchResult[] = pages.map(([title, page, icon]) => ({
    key: `go-${page}`,
    title,
    lead: { icon },
    spoken: title,
    target: { to: "page", page },
  }));

  const seen = new Set<string>();
  const exercises: SearchResult[] = settings.routines.flatMap((routine) =>
    routine.exercises.flatMap((exercise) => {
      if (seen.has(exercise.id)) return [];
      seen.add(exercise.id);
      return [
        {
          key: `exercise-${exercise.id}`,
          title: exercise.name,
          detail: "How to",
          lead: { icon: "info" },
          spoken: spoken([exercise.name, "How to"]),
          target: { to: "guide", exerciseId: exercise.id },
        },
      ];
    }),
  );

  const needle = query.trim().toLowerCase();
  const groups: SearchGroup[] = [
    { title: "Actions", results: actions },
    { title: "This week", results: week },
    { title: "Progress", results: progress },
    { title: "Go to", results: places },
    { title: "Exercises", results: exercises },
  ];
  return groups
    .map((group) => ({
      ...group,
      results: group.results.filter((result) => matches(result, needle)),
    }))
    .filter((group) => group.results.length);
}
