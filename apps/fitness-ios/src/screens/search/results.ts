import { completedActivity, formatShortDate, mondayOf } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import { dayInfo, isActiveSession, planStateOf, sessionKindOf, weekDays } from "@bent/fitness-contracts/week";
import { keyLifts } from "../progress/lifts";

/** Where a result goes. */
export type SearchTarget =
  | { to: "plan"; date: string; routineId: string; sessionId?: string }
  | { to: "run"; date: string; sessionId?: string }
  | { to: "day"; date: string }
  | { to: "weighIn" }
  | { to: "food" }
  | { to: "progress" }
  | { to: "history" };

/** What leads a result: a session's colour, or an icon in a small tile. */
export type SearchLead = { kind: SessionKind } | { icon: "plus" | "calendar" | "chart" | "history" | "scale" | "food" };

export type SearchResult = {
  key: string;
  /** The row's name. The row marks the query in it and in the detail. */
  title: string;
  /** Muted words after the title, such as the date. */
  detail?: string;
  /** A value in mono after the title, such as a lift's latest weight and change. */
  value?: string;
  lead: SearchLead;
  state?: PlanState;
  added?: boolean;
  /** The row as one sentence for VoiceOver. */
  spoken: string;
  target: SearchTarget;
};

export type SearchGroup = { title: "Actions" | "This week" | "Progress"; results: SearchResult[] };

/** Where the query sits in a title, for the row to mark it. */
export function matchRange(title: string, query: string): [number, number] | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  const start = title.toLowerCase().indexOf(needle);
  return start < 0 ? undefined : [start, start + needle.length];
}

function matches(result: SearchResult, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [result.title, result.detail ?? ""].some((text) => text.toLowerCase().includes(needle));
}

/**
 * The Search tab's results for a query, in the command bar's groups:
 * actions first, then this week's sessions and then progress. Actions view
 * the next plan of each session still to come, record a run or a weigh-in,
 * add food and open History. An empty query lists everything.
 */
export function searchGroups({
  settings,
  records,
  today,
  query,
  active,
}: {
  settings: Settings;
  records: RecordEntry[];
  today: string;
  query: string;
  /** The workout in progress, if any. */
  active?: Entity;
}): SearchGroup[] {
  const activity = completedActivity(records);
  const week: SearchResult[] = [];
  const plans: SearchResult[] = [];
  const planned = new Set<string>();
  for (const day of weekDays(mondayOf(today))) {
    const info = dayInfo(settings, activity, day, today);
    for (const session of info.sessions) {
      const kind = sessionKindOf(settings, session.plan);
      const added = Boolean(session.plan.id);
      const state = planStateOf(session.state, isActiveSession(active, day, session.plan));
      const date = formatShortDate(day);
      week.push({
        key: `week-${day}-${session.plan.id ?? "regular"}`,
        title: session.name,
        detail: date,
        lead: { kind },
        state,
        added,
        spoken: `${session.name}, ${date}, ${planStateLabel(state, added).toLowerCase()}`,
        target: { to: "day", date: day },
      });
      // The next plan of each session still to come.
      if (session.state !== "planned" || planned.has(session.name)) continue;
      const routine = session.plan.type === "strength" ? session.plan.routine : undefined;
      const target: SearchTarget | undefined = routine
        ? { to: "plan", date: day, routineId: routine.id, ...(session.plan.id ? { sessionId: session.plan.id } : {}) }
        : session.plan.type === "run"
          ? { to: "run", date: day, ...(session.plan.id ? { sessionId: session.plan.id } : {}) }
          : undefined;
      if (!target) continue;
      planned.add(session.name);
      const title = session.plan.type === "run" ? "View run plan" : `View ${session.name} plan`;
      plans.push({
        key: `plan-${day}-${session.plan.id ?? "regular"}`,
        title,
        detail: date,
        lead: { kind },
        state,
        added,
        spoken: `${title}, ${date}, ${planStateLabel(state, added).toLowerCase()}`,
        target,
      });
    }
  }
  const actions: SearchResult[] = [
    ...plans,
    {
      key: "record-run",
      title: "Record a run",
      lead: { icon: "plus" },
      spoken: "Record a run",
      target: { to: "run", date: today },
    },
    {
      key: "weigh-in",
      title: "Record a weigh-in",
      lead: { icon: "scale" },
      spoken: "Record a weigh-in",
      target: { to: "weighIn" },
    },
    { key: "food", title: "Add food", lead: { icon: "food" }, spoken: "Add food", target: { to: "food" } },
    { key: "history", title: "History", lead: { icon: "history" }, spoken: "History", target: { to: "history" } },
  ];
  const progress: SearchResult[] = keyLifts(settings, records, today).map((lift) => ({
    key: `lift-${lift.key}`,
    title: lift.name,
    value: [lift.value, lift.change?.text].filter(Boolean).join(" "),
    lead: { icon: "chart" },
    spoken: lift.spoken,
    target: { to: "progress" },
  }));
  const groups: SearchGroup[] = [
    { title: "Actions", results: actions.filter((result) => matches(result, query)) },
    { title: "This week", results: week.filter((result) => matches(result, query)) },
    { title: "Progress", results: progress.filter((result) => matches(result, query)) },
  ];
  return groups.filter((group) => group.results.length);
}
