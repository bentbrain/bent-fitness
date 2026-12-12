import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { weighInCopy } from "@bent/fitness-contracts/bodyweight";
import { dateNav } from "@bent/fitness-contracts/date-nav";
import type { DateScreen } from "@bent/fitness-contracts/date-nav";
import {
  addDays,
  defaultSettings,
  formatDate,
  formatShortDate,
} from "@bent/fitness-contracts/domain";
import { targetStatus } from "@bent/fitness-contracts/food-rings";
import {
  runRecords,
  runRecordsCopy,
} from "@bent/fitness-contracts/personal-records";
import {
  defaultWeightChartRange,
  weightAverages,
  weightChartRanges,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type {
  PlanState,
  RingSegment,
  SessionKind,
} from "@bent/fitness-contracts/logbook";
import { repeatCopy } from "@bent/fitness-contracts/repeat-meals";
import type { RunEffortZone } from "@bent/fitness-contracts/running";
import type { SessionFacts } from "@bent/fitness-contracts/week";
import { weekCopy } from "@bent/fitness-contracts/week";
import { cn } from "@bent/ui/utils";
import { FoodRings, FoodTotal } from "../food-totals";
import { Icon } from "../icons";
import {
  RunBars,
  dayTypes,
  runBarHeight,
  weekDayVariants,
} from "../proposal-parts";
import { SessionFactsLine } from "../session-facts";
import { Badge } from "../ui/badge";
import { SessionSwatch } from "../ui/session-swatch";
import { StatusCircle } from "../ui/status-circle";
import { FoodArc, TotalsRing } from "../ui/totals-ring";
import { clockText, sessionText } from "../session-colours";
import { WeightAverage, WeightChartMarks, weightChart } from "../weight-chart";
import type { StoryKey } from "./stories";

/**
 * Small pictures of Fitness screens for the landing page's stories, drawn
 * with the app's own parts. `after` shows the screen once the assistant's
 * change has arrived. Each is decorative: the story's text says what it shows.
 */
export function StoryScene({
  story,
  after,
}: {
  story: StoryKey;
  after: boolean;
}) {
  switch (story) {
    case "food":
      return <FoodScene after={after} />;
    case "plan":
      return <PlanScene after={after} />;
    case "bodyweight":
      return <BodyweightScene after={after} />;
    case "run":
      return <WeekScene after={after} />;
    case "pace":
      return <PaceScene />;
  }
}

function Screen({
  title,
  eyebrow,
  description,
  children,
  className,
}: {
  title: string;
  eyebrow?: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="scene"
      aria-hidden="true"
      className={cn(
        "grid content-start gap-2.5 rounded-[22px] border border-border bg-background p-3 text-[0.8125rem] text-foreground",
        className,
      )}
    >
      <div className="grid gap-0.5 px-0.5 pt-0.5">
        {eyebrow && (
          <span className="text-eyebrow text-emphasis uppercase">
            {eyebrow}
          </span>
        )}
        <span className="text-[1.1875rem] font-extrabold tracking-[-0.03em]">
          {title}
        </span>
        {description && (
          <span className="text-[0.75rem] text-muted-foreground">
            {description}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Panel({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-[14px] border border-border bg-card",
        className,
      )}
      {...props}
    />
  );
}

/**
 * A compact copy of the date card on Week, Food and Bodyweight, in its own
 * words: ‹ and › either side of the day, or the week on Week, over the full
 * date or the week's range. The stories happen on the day they show, so
 * Back to today never appears and its row is left out.
 */
function DateCard({ screen, date }: { screen: DateScreen; date: string }) {
  const nav = dateNav(screen, date, date);
  return (
    <div
      data-slot="scene-date-card"
      className={cn(
        "flex items-center gap-1 rounded-lg p-1",
        screen === "week"
          ? "bg-muted"
          : "border border-border bg-card shadow-card",
      )}
    >
      <Icon name="back" size={18} className="mx-1.5" />
      <span className="grid min-w-0 flex-1 justify-items-center py-0.5">
        <strong className="max-w-full truncate text-[0.9375rem] leading-5 font-bold">
          {nav.title}
        </strong>
        <span className="inline-flex max-w-full items-center gap-1 text-[0.6875rem] text-muted-foreground tabular-nums">
          <span className="truncate">{nav.detail}</span>
          <Icon name="down" size={12} />
        </span>
      </span>
      <Icon name="forward" size={18} className="mx-1.5" />
    </div>
  );
}

/** The day the breakfast and weigh-in stories happen on, a Friday. */
const storyDay = "2026-12-04";

/** Something that just arrived rises in. */
const rise = "motion-safe:animate-open motion-reduce:animate-fade-in";
/** A row that just arrived rises in on an accent tint. */
const arrived = cn("bg-accent", rise);

const meals: {
  name: string;
  note: string;
  kcal: number;
  protein: number;
  added?: boolean;
}[] = [
  { name: "Flat white", note: "Saved meal", kcal: 120, protein: 8 },
  { name: "Chicken wrap", note: "Saved meal", kcal: 355, protein: 28 },
  {
    name: "Overnight oats with whey",
    note: "Estimated nutrition",
    kcal: 430,
    protein: 34,
    added: true,
  },
  {
    name: "Banana",
    note: "Estimated nutrition",
    kcal: 105,
    protein: 1,
    added: true,
  },
];

/** The day's calorie and protein targets in the Breakfast story. */
const targets = { calories: 2400, protein: 160 };

/**
 * Food, as the page shows it: the date card, the day's rings beside each
 * total and its note, and the day's meals.
 */
function FoodScene({ after }: { after: boolean }) {
  const shown = meals.filter((meal) => after || !meal.added);
  const kcal = shown.reduce((sum, meal) => sum + meal.kcal, 0);
  const protein = shown.reduce((sum, meal) => sum + meal.protein, 0);
  const calories = targetStatus(kcal, targets.calories, "calories");
  const proteinStatus = targetStatus(protein, targets.protein, "protein");
  return (
    <Screen title="Food">
      <DateCard screen="food" date={storyDay} />
      <div className="flex items-center gap-4 px-0.5">
        <FoodRings
          calorieStatus={calories}
          proteinStatus={proteinStatus}
          fill={false}
          className="size-28 lg:size-28"
        />
        <div className="grid gap-2">
          <div className="grid gap-0.5">
            <FoodTotal
              nutrient="calories"
              value={kcal}
              target={targets.calories}
              status={calories}
            />
          </div>
          <div className="grid gap-0.5">
            <FoodTotal
              nutrient="protein"
              value={protein}
              target={targets.protein}
              status={proteinStatus}
            />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-eyebrow text-muted-foreground uppercase">
          Today
        </span>
        <span className="flex items-center gap-1 rounded-full border border-border-strong bg-card px-2.5 py-1 text-xs font-semibold">
          <Icon name="repeat" size={12} />
          {repeatCopy.open}
        </span>
      </div>
      <Panel className="divide-y divide-border">
        {shown.map((meal) => (
          <div
            key={meal.name}
            className={cn(
              "flex items-center gap-3 px-3 py-2",
              meal.added && arrived,
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                {meal.name}
                {meal.added && <Badge variant="volt">New</Badge>}
              </div>
              <div className="text-[0.75rem] text-muted-foreground">
                {meal.note}
              </div>
            </div>
            <div className="text-right font-mono text-[0.75rem] tabular-nums">
              {meal.kcal} kcal
              <br />
              <span className="text-muted-foreground">{meal.protein} g</span>
            </div>
          </div>
        ))}
      </Panel>
    </Screen>
  );
}

/**
 * The proposed run block: a Tuesday easy run, a Friday tempo and a Sunday
 * long run each week, in km, with the long run peaking at 32 km in week 11
 * before a two-week taper.
 */
const blockWeeks: [easy: number, tempo: number, long: number][] = [
  [6, 6, 14],
  [6, 8, 16],
  [8, 8, 18],
  [8, 6, 16],
  [8, 8, 21],
  [8, 10, 24],
  [8, 8, 21],
  [8, 10, 26],
  [10, 10, 28],
  [10, 8, 24],
  [10, 10, 32],
  [8, 8, 21],
  [6, 6, 12],
];
const blockZones: RunEffortZone[] = ["easy", "tempo", "easy"];
const blockMax = Math.max(...blockWeeks.flat());
/** The block runs from the first run, the Tuesday after the proposal, to race day. */
const proposedOn = "2026-12-04";
const blockStart = "2026-12-08";
const blockEnd = "2027-03-07";

/** The proposed repeating week, Monday first, as the proposal lists it. */
const proposedWeek: { day: string; type: keyof typeof dayTypes }[] = [
  { day: "Mon", type: "strength" },
  { day: "Tue", type: "run" },
  { day: "Wed", type: "strength" },
  { day: "Thu", type: "rest" },
  { day: "Fri", type: "run" },
  { day: "Sat", type: "rest" },
  { day: "Sun", type: "run" },
];

/**
 * Plan proposal, as the page shows it: the goal, the repeating week, and
 * the run block as a strip of weeks with a bar for each run.
 */
function PlanScene({ after }: { after: boolean }) {
  if (!after)
    return (
      <Screen title="Plan proposal">
        <Panel className="grid gap-1 p-5 text-center">
          <span className="font-semibold">No plan is waiting for review.</span>
          <span className="text-[0.75rem] text-muted-foreground">
            Ask your assistant to propose one.
          </span>
        </Panel>
      </Screen>
    );
  return (
    <Screen
      eyebrow={`Plan proposal · ${formatDate(proposedOn)}`}
      title="New training plan"
      description="Tokyo Marathon in March"
      className={rise}
    >
      <div className="grid gap-1.5">
        <span className="px-0.5 font-bold">Your week</span>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))] gap-1">
          {proposedWeek.map(({ day, type }) => (
            <span
              key={day}
              className={cn(weekDayVariants({ type }), "gap-0 px-1.5 py-1")}
            >
              <span className="text-[0.625rem] text-muted-foreground">
                {day}
              </span>
              <strong className="text-[0.6875rem]">{dayTypes[type]}</strong>
            </span>
          ))}
        </div>
      </div>
      <div className="grid gap-1.5">
        <div className="grid gap-0.5 px-0.5">
          <span className="font-bold">
            {blockWeeks.length}-week run block · {formatShortDate(blockStart)} –{" "}
            {formatShortDate(blockEnd)}
          </span>
          <span className="text-[0.75rem] text-muted-foreground">
            {blockWeeks.length * 3} dated runs
          </span>
        </div>
        <Panel className="@container grid grid-cols-[repeat(13,minmax(0,1fr))] gap-px p-1">
          {blockWeeks.map((runs, index) => (
            <span
              key={index}
              className={cn(
                "grid justify-items-center gap-0.5 rounded-md border border-transparent py-1",
                index === 0 &&
                  "border-ink bg-volt text-volt-foreground dark:border-volt",
              )}
            >
              <RunBars
                size="compact"
                bars={runs.map((km, run) => ({
                  key: `${index}:${run}`,
                  zone: blockZones[run] ?? "easy",
                  height: runBarHeight(km, blockMax),
                }))}
              />
              <span
                className={cn(
                  "text-[0.5rem] font-bold",
                  index !== 0 && "text-secondary-foreground",
                )}
              >
                {/* A narrow strip drops the W so W10 to W13 fit. */}
                <span className="@max-[17rem]:hidden">W</span>
                {index + 1}
              </span>
            </span>
          ))}
        </Panel>
        <div className="flex gap-3 px-0.5 text-[0.6875rem] text-muted-foreground">
          <Legend className="bg-run-easy">Easy</Legend>
          <Legend className="bg-run-tempo">Tempo</Legend>
        </div>
      </div>
      <div className="flex gap-2">
        <span className="flex h-9 flex-1 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground">
          Accept plan
        </span>
        <span className="flex h-9 items-center rounded-full border border-border-strong bg-card px-4 font-semibold">
          Dismiss
        </span>
      </div>
    </Screen>
  );
}

function Legend({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-[3px]", className)} />
      {children}
    </span>
  );
}

/** A weigh-in each morning for the two weeks up to the story's day. */
const weighIns = [
  79.5, 79.4, 79.5, 79.6, 79.4, 79.5, 79.2, 79.1, 79.2, 78.9, 78.8, 78.9, 78.6,
  78.4,
].map((kg, index, all) => ({
  date: addDays(storyDay, index - all.length + 1),
  kg,
}));

/** How many weigh-ins the open All weigh-ins list shows. */
const listed = 2;

/**
 * A size for the chart's labels in its 600-unit box that draws them at
 * about 11 pixels, the size of the picture's other small text, at the width
 * the picture's card gives the chart. Labels never shrink below the app's.
 */
function useChartLabelSize() {
  const chart = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState(13);
  useEffect(() => {
    const node = chart.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const width = node.getBoundingClientRect().width;
      // A hidden picture has no width; its labels keep their last size.
      if (width <= 0) return;
      // To the nearest half unit, so small changes in width don't redraw.
      const fit = Math.round(((11 * 600) / width) * 2) / 2;
      setSize(Math.max(13, fit));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { chart, size };
}

/**
 * Bodyweight, as the page shows it: the tabs, the date card, the card with
 * the latest 7 weigh-ins' average over the chart, the day's weigh-in with
 * Edit and Remove, and the newest weigh-ins under All weigh-ins, opened,
 * with a check on the day shown.
 */
function BodyweightScene({ after }: { after: boolean }) {
  const points = weightAverages(after ? weighIns : weighIns.slice(0, -1));
  const chart = weightChart(points);
  const { average } = weightTrend(points);
  const today = after ? points.at(-1) : undefined;
  const labels = useChartLabelSize();
  return (
    <Screen title="Bodyweight">
      <ProgressTabs active="Bodyweight" />
      <DateCard screen="body" date={storyDay} />
      <Panel className="grid p-3">
        <WeightAverage value={average?.toFixed(1) ?? null} units="kg" />
        <div className="mt-2 flex rounded-full border border-border bg-muted p-0.5 text-center text-[0.625rem] font-semibold text-muted-foreground">
          {weightChartRanges.map(({ value, label }) => (
            <span
              key={value}
              className={cn(
                "flex-1 rounded-full py-1 whitespace-nowrap",
                value === defaultWeightChartRange &&
                  "bg-primary text-primary-foreground shadow-card",
              )}
            >
              {label}
            </span>
          ))}
        </div>
        <svg
          ref={labels.chart}
          viewBox="0 0 600 250"
          className="mt-1 block h-auto w-full overflow-visible text-secondary-foreground"
        >
          <WeightChartMarks
            points={points}
            chart={chart}
            shown={(kg) => `${kg.toFixed(1)} kg`}
            labelSize={labels.size}
          />
          {today && (
            <circle
              cx={chart.x(today.date)}
              cy={chart.y(today.kg)}
              r="9"
              className="[transform-origin:center] fill-volt stroke-foreground stroke-3 [transform-box:fill-box] motion-safe:animate-pop"
            />
          )}
        </svg>
      </Panel>
      <div className="grid gap-1.5">
        <span className="px-0.5 font-bold">{weighInCopy.day(storyDay)}</span>
        {today ? (
          <Panel className={cn("flex items-center gap-2 px-3 py-2", arrived)}>
            <span className="grid min-w-0 flex-1">
              <strong className="font-[650] tabular-nums">{today.kg} kg</strong>
              <span className="truncate text-[0.625rem] text-muted-foreground">
                {formatDate(today.date)}
              </span>
            </span>
            <span className="rounded-full border border-border-strong px-2.5 py-1 font-semibold">
              Edit
            </span>
            <span className="font-semibold">Remove</span>
          </Panel>
        ) : (
          <Panel className="border-dashed border-border-strong px-3 py-3 text-muted-foreground">
            {weighInCopy.none}
          </Panel>
        )}
      </div>
      <div className="grid px-0.5">
        <span className="flex items-center gap-2 py-1 font-semibold before:flex-none before:rotate-90 before:border-y-[5px] before:border-l-8 before:border-y-transparent before:border-l-current before:content-['']">
          All weigh-ins
        </span>
        <div className="divide-y divide-border">
          {points
            .slice(-listed)
            .reverse()
            .map((weighIn) => (
              <div
                key={weighIn.date}
                className="-mx-0.5 flex items-center gap-2 px-0.5 py-2"
              >
                <span className="flex-1">{formatDate(weighIn.date)}</span>
                <strong className="font-[650] tabular-nums">
                  {weighIn.kg} kg
                </strong>
                {weighIn.date === storyDay && (
                  <Icon name="check" size={14} className="text-emphasis" />
                )}
              </div>
            ))}
        </div>
      </div>
    </Screen>
  );
}

/** The lunch run story happens on Tuesday 1 December. */
const weekToday = "2026-12-01";

const week: {
  day: string;
  session?: {
    kind: SessionKind;
    name: string;
    state: PlanState;
    facts: SessionFacts;
  };
}[] = [
  {
    day: "2026-11-30",
    session: {
      kind: "a",
      name: "Strength A",
      state: "done",
      facts: { kind: "sets", done: 16, total: 16 },
    },
  },
  {
    day: weekToday,
    session: {
      kind: "run",
      name: "Easy run",
      state: "planned",
      facts: { kind: "plan", km: 8 },
    },
  },
  { day: "2026-12-02" },
  {
    day: "2026-12-03",
    session: {
      kind: "b",
      name: "Strength B",
      state: "planned",
      facts: { kind: "plan", minutes: 45, exercises: 5 },
    },
  },
  { day: "2026-12-04" },
  {
    day: "2026-12-05",
    session: {
      kind: "run",
      name: "Long run",
      state: "planned",
      facts: { kind: "plan", km: 14 },
    },
  },
  { day: "2026-12-06" },
];

/** The lunch run once logged: 8 km in 44 minutes. */
const loggedRun: SessionFacts = { kind: "run", km: 8, seconds: 44 * 60 };

/**
 * Week, as the page shows it: the date card, the week's rings and a row
 * for each day, with today chosen.
 */
function WeekScene({ after }: { after: boolean }) {
  const strength: RingSegment[] = [
    { kind: "a", state: "done" },
    { kind: "b", state: "planned" },
  ];
  const runs: RingSegment[] = [
    { kind: "run", state: after ? "done" : "planned" },
    { kind: "run", state: "planned" },
  ];
  return (
    <Screen title={weekCopy.title}>
      <DateCard screen="week" date={weekToday} />
      <div className="flex items-center justify-around px-0.5">
        <Ring label={weekCopy.strength}>
          <TotalsRing
            title={weekCopy.strength}
            segments={strength}
            size={40}
            stroke={4}
          />
        </Ring>
        <Ring label={weekCopy.runs}>
          <TotalsRing
            key={after ? "after" : "before"}
            title={weekCopy.runs}
            segments={runs}
            size={40}
            stroke={4}
            className={cn(after && "motion-safe:animate-pop")}
          />
        </Ring>
        <Ring label={weekCopy.kcal}>
          <FoodArc calories={1640} target={2400} size={40} stroke={4} />
        </Ring>
      </div>
      <Panel className="divide-y divide-border">
        {week.map(({ day, session }) => {
          const today = day === weekToday;
          const [weekday = "", number = ""] = formatShortDate(day).split(" ");
          const logged = after && today;
          return (
            <div
              key={day}
              className={cn(
                "grid grid-cols-[3.5rem_0.625rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 px-3 py-1.5 max-[359px]:gap-x-1.5",
                today && "bg-accent",
              )}
            >
              <span
                className={cn(
                  "flex items-center gap-1",
                  session && "row-span-2",
                )}
              >
                <span
                  className={cn(
                    "w-7 text-[0.625rem] font-semibold tracking-wider uppercase",
                    !today && "text-muted-foreground",
                  )}
                >
                  {weekday}
                </span>
                <span
                  className={cn(
                    "grid size-6 place-items-center rounded-full text-[0.8125rem] font-bold tabular-nums",
                    today && "bg-emphasis text-emphasis-foreground",
                  )}
                >
                  {number}
                </span>
              </span>
              {session ? (
                <>
                  <SessionSwatch kind={session.kind} />
                  <span className="leading-tight font-semibold wrap-anywhere">
                    {session.name}
                  </span>
                  <StatusCircle
                    state={logged ? "done" : session.state}
                    hidden
                    className={cn(logged && "motion-safe:animate-pop")}
                  />
                  {/* The facts take the line below, from the swatch to the
                      status circle, so they fit a narrow phone. */}
                  <SessionFactsLine
                    key={logged ? "logged" : "planned"}
                    facts={logged ? loggedRun : session.facts}
                    kind={session.kind}
                    className={cn(
                      "col-span-3 col-start-2 text-[0.6875rem]",
                      !today && "text-muted-foreground",
                      logged && "motion-safe:animate-open",
                    )}
                  />
                </>
              ) : (
                <>
                  <span />
                  <span className="font-semibold text-muted-foreground">
                    {weekCopy.rest}
                  </span>
                  <StatusCircle state="rest" hidden />
                </>
              )}
            </div>
          );
        })}
      </Panel>
    </Screen>
  );
}

/** A ring above its name, as Week shows them on a phone. */
function Ring({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="flex flex-col items-center gap-1">
      {children}
      <span className="text-[0.6875rem] font-medium text-secondary-foreground">
        {label}
      </span>
    </span>
  );
}

/** Easy runs, newest first, as Progress lists them, with seconds per km. */
const runList: { date: string; km: number; pace: number }[] = [
  { date: "2026-12-05", km: 10, pace: 354 },
  { date: "2026-12-03", km: 6, pace: 384 },
  { date: "2026-12-01", km: 8, pace: 348 },
  { date: "2026-11-28", km: 9, pace: 372 },
  { date: "2026-11-26", km: 6, pace: 378 },
];

/** The run records those runs set, as Progress works them out. */
const runListRecords = runRecords(
  defaultSettings("2026-11-23", "UTC"),
  runList.map((run, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    revision: 1,
    updatedAt: `${run.date}T07:00:00.000Z`,
    data: {
      kind: "run",
      date: run.date,
      distanceKm: run.km,
      minutes: (run.km * run.pace) / 60,
      notes: "",
    },
  })),
);

/**
 * The pace trend across those runs, oldest first, drawn as Progress draws
 * it: faster is higher, in a 64 by 22 box.
 */
const paceTrend = (() => {
  const paces = runList.map((run) => run.pace).reverse();
  const slowest = Math.max(...paces);
  const fastest = Math.min(...paces);
  const points = paces.map(
    (pace, index) =>
      [
        (index / (paces.length - 1)) * 64,
        3 + ((pace - fastest) / (slowest - fastest || 1)) * 16,
      ] as const,
  );
  const first = paces[0] ?? 0;
  const latest = paces.at(-1) ?? 0;
  return {
    points,
    latest,
    change: latest - first,
  };
})();

const progressTabs = ["Overview", "Strength", "Runs", "Bodyweight"] as const;

/** The tabs along the top of Progress and Bodyweight. */
function ProgressTabs({ active }: { active: (typeof progressTabs)[number] }) {
  return (
    <div className="flex gap-0.5 rounded-lg bg-muted p-1 font-semibold">
      {progressTabs.map((tab) => (
        <span
          key={tab}
          className={cn(
            "grid min-h-7 flex-1 place-items-center rounded-md text-[0.625rem] text-muted-foreground sm:text-[0.6875rem]",
            tab === active && "bg-primary text-primary-foreground",
          )}
        >
          {tab}
        </span>
      ))}
    </div>
  );
}

/**
 * Progress → Runs, the screen the runs review reads from: the easy run pace
 * trend, the run records and every run, newest first. The comparison with each run's pace
 * target is the assistant's, so the screen itself stays as it is.
 */
function PaceScene() {
  return (
    <Screen title="Progress">
      <ProgressTabs active="Runs" />
      <Panel className="flex items-center gap-3 px-3.5 py-3">
        <SessionSwatch kind="run" />
        <span className="min-w-0 flex-1 truncate font-semibold">
          Easy run pace
        </span>
        <svg
          viewBox="0 0 64 22"
          className={cn(
            "h-[22px] w-12 flex-none overflow-visible sm:w-16",
            sessionText.run,
          )}
        >
          <polyline
            points={paceTrend.points.map(([x, y]) => `${x},${y}`).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle
            cx={paceTrend.points.at(-1)?.[0]}
            cy={paceTrend.points.at(-1)?.[1]}
            r="3"
            fill="currentColor"
          />
        </svg>
        <span className="w-16 flex-none text-right">
          <span className="block font-mono font-semibold tabular-nums">
            {clockText(paceTrend.latest)} /km
          </span>
          <span className="block font-mono text-[0.6875rem] text-done-soft-foreground tabular-nums">
            {paceTrend.change < 0 ? "↓" : "↑"}
            {clockText(Math.abs(paceTrend.change))}
          </span>
        </span>
      </Panel>
      <span className="px-0.5 text-eyebrow tracking-wider text-muted-foreground uppercase">
        {runRecordsCopy.title}
      </span>
      <Panel className="divide-y divide-border">
        {runListRecords.map((record) => (
          <div
            key={record.key}
            className="flex items-center gap-2 px-3 py-2 whitespace-nowrap"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{record.range}</span>
              <span className="block truncate text-[0.6875rem] text-muted-foreground tabular-nums">
                {record.detail}
              </span>
            </span>
            <span className="flex-none font-mono font-semibold tabular-nums">
              {record.pace}
            </span>
          </div>
        ))}
      </Panel>
      <Panel className="divide-y divide-border">
        {runList.map((run) => {
          const [weekday, day, month] = formatShortDate(run.date).split(" ");
          return (
            <div
              key={run.date}
              className="flex min-h-10 items-center gap-2 px-3 py-2 whitespace-nowrap"
            >
              <span className="w-[4.25rem] flex-none">
                <span className="text-[0.625rem] font-semibold text-muted-foreground uppercase">
                  {weekday}
                </span>{" "}
                <span className="font-mono text-[0.75rem] font-semibold">
                  {day} {month}
                </span>
              </span>
              <SessionSwatch kind="run" />
              <span className="min-w-0 flex-1 truncate font-semibold max-sm:invisible">
                Easy run
              </span>
              <span className="font-mono text-[0.6875rem] whitespace-nowrap text-muted-foreground tabular-nums">
                {run.km} km
              </span>
              <span className="w-11 flex-none text-right font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                {clockText(run.km * run.pace)}
              </span>
              <StatusCircle state="done" hidden />
            </div>
          );
        })}
      </Panel>
    </Screen>
  );
}
