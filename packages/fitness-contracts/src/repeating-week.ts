/**
 * The repeating week as both apps draw it in Settings: seven cells, each
 * with the colour of every session that can fall on that weekday, and the
 * colour the next routine would take.
 */
import type { Settings } from "./domain";
import { planStateLabel } from "./logbook";
import type { SessionKind } from "./logbook";
import { sessionKindOf } from "./week";

/** The weekdays from Monday, as the repeating week labels them. */
export const repeatingWeekdays = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

/** One weekday of the repeating week: its kind of day and each session that can fall on it. */
export type RepeatingDay = {
  weekday: (typeof repeatingWeekdays)[number];
  type: Settings["schedule"][number];
  sessions: { kind: SessionKind; name: string }[];
  /** The cell's words for screen readers, such as "Mon, Strength A and Strength B". */
  label: string;
};

/**
 * The repeating week as seven days. Strength days take turns through the
 * routines in calendar order from the plan start date, so a weekday can
 * hold a different routine from one week to the next: each routine that
 * can fall on it is listed, in routine order. Dated plans are left out.
 */
export function repeatingWeek(settings: Settings): RepeatingDay[] {
  const count = settings.routines.length;
  const parsed = Date.parse(settings.startDate + "T12:00:00Z");
  const startWeekday = Number.isFinite(parsed)
    ? (new Date(parsed).getUTCDay() + 6) % 7
    : 0;
  const routines = repeatingWeekdays.map(() => new Set<number>());
  let ordinal = 0;
  // Over as many weeks as there are routines, every pairing of weekday and routine appears.
  for (let offset = 0; offset < 7 * Math.max(count, 1); offset++) {
    const weekday = (startWeekday + offset) % 7;
    if (settings.schedule[weekday] !== "strength" || count === 0) continue;
    routines[weekday]?.add(ordinal % count);
    ordinal++;
  }
  return repeatingWeekdays.map((weekday, index) => {
    const type = settings.schedule[index] ?? "rest";
    const sessions =
      type === "run"
        ? [{ kind: "run" as const, name: "Run" }]
        : type === "strength"
          ? [...(routines[index] ?? [])]
              .sort((a, b) => a - b)
              .flatMap((routineIndex) => {
                const routine = settings.routines[routineIndex];
                return routine
                  ? [
                      {
                        kind: sessionKindOf(settings, {
                          type: "strength",
                          routine,
                        }),
                        name: routine.name,
                      },
                    ]
                  : [];
              })
          : [];
    const words =
      type === "rest"
        ? planStateLabel("rest")
        : sessions.map(({ name }) => name).join(" and ");
    return {
      weekday,
      type,
      sessions,
      label: `${weekday}, ${words || "Strength"}`,
    };
  });
}

/** The colour the next routine would take, as Settings previews it beside New routine. */
export function nextRoutineKind(settings: Settings): SessionKind {
  return (["a", "b", "c"] as const)[settings.routines.length] ?? "other";
}
