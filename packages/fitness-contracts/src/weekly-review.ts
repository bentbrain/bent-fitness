import { shownWeight, weightChange } from "./bodyweight";
import { weekRange } from "./date-nav";
import { addDays, formatShortDate, mondayOf } from "./domain";
import type { RecordEntry, Settings } from "./domain";
import { runRecords, strengthRecord } from "./personal-records";
import { dailyWeights, strengthSeries, weeklyPlan } from "./progress";
import { groupedNumber } from "./share";

/** The words the weekly review shares on both apps. */
export const weeklyReviewCopy = {
  title: "Last week",
  training: "Training",
  food: "Food",
  bodyweight: "Bodyweight",
  records: "Records",
  empty: "Nothing planned or recorded.",
  note: "A new record beats your best from the weeks before.",
} as const;

/** A note's colour: done is green, missed is orange, muted is secondary text. */
export type WeeklyReviewTone = "done" | "missed" | "muted";

export type WeeklyReviewNote = { text: string; tone: WeeklyReviewTone };

/** One line of the review, such as Training: "2 of 5 planned done". */
export type WeeklyReviewRow = {
  key: "training" | "food" | "bodyweight" | "records";
  label: string;
  value: string;
  notes: WeeklyReviewNote[];
  /** The row as one sentence. */
  spoken: string;
};

/** A personal record set during the week. */
export type WeeklyReviewRecord = {
  key: string;
  date: string;
  /** The exercise, or the run's distance range, such as "5–10 km run". */
  name: string;
  /** The best set or pace, such as "24 kg × 8" or "5:12 /km". */
  value: string;
  /** The date as "Sat 3 Jan". */
  day: string;
  /** The record as one sentence. */
  spoken: string;
};

export type WeeklyReview = {
  monday: string;
  /** "Last week · 29 Dec – 4 Jan" */
  heading: string;
  /** Nothing was planned, recorded, logged or weighed in the week. */
  empty: boolean;
  rows: WeeklyReviewRow[];
  records: WeeklyReviewRecord[];
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

function row(
  key: WeeklyReviewRow["key"],
  value: string,
  notes: WeeklyReviewNote[] = [],
): WeeklyReviewRow {
  const label = weeklyReviewCopy[key];
  const words = notes.map(
    ({ text }) => text.charAt(0).toLowerCase() + text.slice(1),
  );
  return {
    key,
    label,
    value,
    notes,
    spoken: `${label}: ${[value, ...words].join(", ")}`,
  };
}

/**
 * Personal records set between `monday` and `sunday`: an exercise's best
 * set or a distance range's fastest easy run that beats every session
 * before the week. Records come from the same corrected sessions and rules
 * as Progress, so a first session sets no record and a tie keeps the
 * earlier one. Oldest first.
 */
function recordsSet(
  settings: Settings,
  records: RecordEntry[],
  monday: string,
  sunday: string,
): WeeklyReviewRecord[] {
  const set: WeeklyReviewRecord[] = [];
  for (const series of strengthSeries(records, settings.exerciseLinks)) {
    const before = series.points.filter((point) => point.date < monday);
    const upTo = series.points.filter((point) => point.date <= sunday);
    if (!before.length || upTo.length === before.length) continue;
    const record = strengthRecord({ ...series, points: upTo }, settings.units);
    if (!record || record.point.date < monday) continue;
    set.push({
      key: series.key,
      date: record.point.date,
      name: series.name,
      value: record.text,
      day: record.day,
      spoken: `${series.name}, ${record.text} on ${record.day}`,
    });
  }
  // Runs after a date leave the records; corrections only change workouts.
  const runsUpTo = (last: string) =>
    records.filter(
      (record) => record.data.kind !== "run" || record.data.date <= last,
    );
  const earlier = new Set(
    runRecords(settings, runsUpTo(addDays(monday, -1))).map(({ key }) => key),
  );
  for (const record of runRecords(settings, runsUpTo(sunday)))
    if (record.date >= monday && earlier.has(record.key))
      set.push({
        key: `run:${record.key}`,
        date: record.date,
        name: `${record.range} run`,
        value: record.pace,
        day: formatShortDate(record.date),
        spoken: `Run of ${record.spoken}`,
      });
  return set.sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name),
  );
}

/**
 * The last completed week, Monday to Sunday before the week with `today`
 * in it. Training uses the week's sessions as Sessions per week shows
 * them: planned sessions done, not recorded and still to go, and
 * sessions added or recorded outside the plan apart. Food counts the days
 * with a logged meal and averages those days only. Bodyweight averages
 * the week's weigh-ins and compares them with the week before's when it
 * has any. Records lists the personal records set during the week.
 */
export function weeklyReview(
  settings: Settings,
  records: RecordEntry[],
  today: string,
): WeeklyReview {
  const monday = addDays(mondayOf(today), -7);
  const sunday = addDays(monday, 6);
  const inWeek = (date: string, from = monday) =>
    date >= from && date <= addDays(from, 6);

  const week = weeklyPlan(settings, records, today, 2).find(
    (entry) => entry.monday === monday,
  );
  const totals = week?.totals;
  const planned = totals?.planned ?? 0;
  const added = totals?.addedDone ?? 0;
  const training = planned
    ? row("training", `${totals?.done ?? 0} of ${planned} planned done`, [
        ...(week?.met ? [{ text: "Plan met", tone: "done" as const }] : []),
        ...(totals?.notRecorded
          ? [
              {
                text: `${totals.notRecorded} not recorded`,
                tone: "missed" as const,
              },
            ]
          : []),
        ...(totals?.toGo
          ? [{ text: `${totals.toGo} to go`, tone: "muted" as const }]
          : []),
        ...(added ? [{ text: `${added} added`, tone: "muted" as const }] : []),
      ])
    : added
      ? row("training", `${plural(added, "session")} done`, [
          { text: "None planned", tone: "muted" },
        ])
      : row("training", "No sessions planned or recorded");

  const meals = records.flatMap((record) =>
    (record.data.kind === "meal" || record.data.kind === "healthFood") &&
    inWeek(record.data.date)
      ? [
          {
            date: record.data.date,
            calories: record.data.calories,
            protein: record.data.protein,
          },
        ]
      : [],
  );
  const days = new Set(meals.map(({ date }) => date)).size;
  const average = (key: "calories" | "protein") => {
    const logged = meals.filter((meal) => meal[key] !== undefined);
    const count = new Set(logged.map((meal) => meal.date)).size;
    return count
      ? groupedNumber(
          logged.reduce((total, meal) => total + (meal[key] ?? 0), 0) / count,
        )
      : "–";
  };
  const food = days
    ? row("food", `Logged on ${days} of 7 days`, [
        {
          text: `Logged days average ${average("calories")} kcal and ${average("protein")} g protein`,
          tone: "muted",
        },
      ])
    : row("food", "No meals logged");

  const weights = dailyWeights(records);
  const mean = (list: { kg: number }[]) =>
    list.reduce((total, { kg }) => total + kg, 0) / list.length;
  const thisWeek = weights.filter(({ date }) => inWeek(date));
  const before = weights.filter(({ date }) =>
    inWeek(date, addDays(monday, -7)),
  );
  const { units } = settings;
  const bodyweight = thisWeek.length
    ? row("bodyweight", `${shownWeight(mean(thisWeek), units)} average`, [
        { text: plural(thisWeek.length, "weigh-in"), tone: "muted" },
        ...(before.length
          ? [
              {
                text: `${weightChange(mean(thisWeek) - mean(before), units)} from the week before`,
                tone: "muted" as const,
              },
            ]
          : []),
      ])
    : row("bodyweight", "No weigh-ins");

  const set = recordsSet(settings, records, monday, sunday);
  const recordsRow = row(
    "records",
    set.length ? `${plural(set.length, "new record")}` : "No new records",
  );

  return {
    monday,
    heading: `${weeklyReviewCopy.title} · ${weekRange(monday, today)}`,
    empty: !planned && !added && !days && !thisWeek.length,
    rows: [training, food, bodyweight, recordsRow],
    records: set,
  };
}
