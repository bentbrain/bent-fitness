import type { ComponentProps, ReactNode } from "react";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import { cn } from "@bent/ui/utils";
import { Badge } from "../ui/badge";
import { ProgressBar } from "../ui/progress-bar";
import { SessionSwatch } from "../ui/session-swatch";
import { StatusCircle } from "../ui/status-circle";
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
      return <PaceScene after={after} />;
  }
}

function Screen({
  title,
  meta,
  children,
  className,
}: {
  title: string;
  meta?: ReactNode;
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
      <div className="flex items-baseline justify-between gap-2 px-0.5 pt-0.5">
        <span className="text-[1.1875rem] font-extrabold tracking-[-0.03em]">
          {title}
        </span>
        {meta && (
          <span className="font-mono text-[0.6875rem] text-muted-foreground uppercase">
            {meta}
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

/** Something that just arrived rises in. */
const rise = "motion-safe:animate-open motion-reduce:animate-fade-in";
/** A row that just arrived rises in on an accent tint. */
const arrived = cn("bg-accent", rise);

function Amount({
  label,
  value,
  target,
  unit,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
}) {
  return (
    <div className="grid gap-1.5">
      <div className="flex justify-between font-semibold">
        <span>{label}</span>
        <span className="font-mono tabular-nums">
          {value.toLocaleString("en-GB")}
          {unit}{" "}
          <span className="text-muted-foreground">
            / {target.toLocaleString("en-GB")}
            {unit}
          </span>
        </span>
      </div>
      <ProgressBar value={value / target} />
    </div>
  );
}

const meals: {
  name: string;
  note: string;
  kcal: number;
  protein: number;
  added?: boolean;
}[] = [
  { name: "Flat white", note: "Saved meal", kcal: 120, protein: 8 },
  { name: "Chicken wrap", note: "Yesterday's lunch", kcal: 355, protein: 28 },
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

function FoodScene({ after }: { after: boolean }) {
  const shown = meals.filter((meal) => after || !meal.added);
  const kcal = shown.reduce((sum, meal) => sum + meal.kcal, 0);
  const protein = shown.reduce((sum, meal) => sum + meal.protein, 0);
  return (
    <Screen title="Food" meta="Fri 4 Dec">
      <Panel className="grid gap-3 p-3">
        <Amount label="Calories" value={kcal} target={2400} unit="" />
        <Amount label="Protein" value={protein} target={160} unit="g" />
      </Panel>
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

const longRuns = [14, 16, 18, 16, 21, 24, 21, 26, 28, 24, 32, 21, 12];
const planWeek: {
  day: string;
  kind?: SessionKind;
  tempo?: boolean;
  name: string;
}[] = [
  { day: "M", kind: "a", name: "Strength A" },
  { day: "T", kind: "run", name: "Easy 8 km" },
  { day: "W", kind: "b", name: "Strength B" },
  { day: "T", name: "Rest" },
  { day: "F", kind: "run", tempo: true, name: "Tempo 10 km" },
  { day: "S", name: "Rest" },
  { day: "S", kind: "run", name: "Long 18 km" },
];

function PlanScene({ after }: { after: boolean }) {
  if (!after)
    return (
      <Screen title="Plan">
        <Panel className="grid gap-1 p-5 text-center">
          <span className="font-semibold">No plan yet</span>
          <span className="text-[0.75rem] text-muted-foreground">
            Ask your assistant to propose one.
          </span>
        </Panel>
      </Screen>
    );
  return (
    <Screen
      title="Proposed plan"
      meta={<Badge variant="volt">Ready to review</Badge>}
    >
      <Panel className={cn("grid gap-1 p-3", rise)}>
        <span className="text-eyebrow text-muted-foreground uppercase">
          Goal
        </span>
        <span className="text-[0.9375rem] font-bold">
          Tokyo Marathon · March
        </span>
        <span className="text-[0.75rem] text-muted-foreground">
          13 weeks · 3 runs and 2 strength sessions a week
        </span>
        <svg viewBox="0 0 260 54" className="mt-2 h-[54px] w-full">
          {longRuns.map((km, index) => (
            <rect
              key={index}
              x={index * 20 + 2}
              y={50 - km * 1.5}
              width={14}
              height={km * 1.5}
              rx={3}
              className={index === 10 ? "fill-foreground" : "fill-session-run"}
            />
          ))}
        </svg>
        <span className="flex justify-between font-mono text-[0.625rem] text-muted-foreground uppercase">
          <span>Wk 1</span>
          <span>Long run peaks at 32 km</span>
          <span>Race</span>
        </span>
      </Panel>
      <Panel className="grid gap-2 p-3">
        <span className="text-eyebrow text-muted-foreground uppercase">
          Each week
        </span>
        <div className="grid grid-cols-7 gap-1">
          {planWeek.map((day, index) => (
            <div
              key={index}
              className="grid justify-items-center gap-1"
              title={day.name}
            >
              <span className="font-mono text-[0.6875rem] text-muted-foreground">
                {day.day}
              </span>
              <span
                className={cn(
                  "h-5 w-full rounded-[6px]",
                  !day.kind && "border-[1.5px] border-dashed border-border",
                  day.kind === "a" && "bg-session-a",
                  day.kind === "b" && "bg-session-b",
                  day.kind === "run" &&
                    (day.tempo ? "bg-run-tempo" : "bg-session-run"),
                )}
              />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground">
          <Legend className="bg-session-a">Strength A</Legend>
          <Legend className="bg-session-b">Strength B</Legend>
          <Legend className="bg-session-run">Easy and long runs</Legend>
          <Legend className="bg-run-tempo">Tempo</Legend>
        </div>
      </Panel>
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

const weighIns = [
  79.5, 79.4, 79.5, 79.6, 79.4, 79.5, 79.2, 79.1, 79.2, 78.9, 78.8, 78.9, 78.6,
  78.4,
];

/** The weigh-ins before today's, newest first. */
const recentWeighIns: [string, string][] = [
  ["Thu 3 Dec", "78.6"],
  ["Wed 2 Dec", "78.9"],
  ["Tue 1 Dec", "78.8"],
];

function BodyweightScene({ after }: { after: boolean }) {
  const points = after ? weighIns : weighIns.slice(0, -1);
  const x = (index: number) => 10 + index * 18;
  const y = (kg: number) => 8 + (79.8 - kg) * 38;
  const line = points
    .map((kg, index) => `${index ? "L" : "M"}${x(index)},${y(kg)}`)
    .join(" ");
  const last = points.length - 1;
  return (
    <Screen title="Bodyweight" meta="Latest 14 weigh-ins">
      <Panel className="grid gap-2 p-3">
        <div className="flex items-baseline justify-between">
          <div>
            <span className="text-eyebrow text-muted-foreground uppercase">
              Today
            </span>
            <div className="font-mono text-[1.625rem] font-bold tracking-[-0.02em] tabular-nums">
              {after ? "78.4" : "—"}
              <span className="text-[0.8125rem] text-muted-foreground">
                {" "}
                kg
              </span>
            </div>
          </div>
          <div className="text-right">
            <span className="text-eyebrow text-muted-foreground uppercase">
              Latest 7 avg
            </span>
            <div className="flex items-center justify-end gap-1.5 font-mono font-bold tabular-nums">
              {after ? "78.8" : "79.0"} kg
              {after && <Badge variant="done">−0.6</Badge>}
            </div>
          </div>
        </div>
        <svg viewBox="0 0 260 70" className="h-[84px] w-full overflow-visible">
          <path
            d={line}
            className="fill-none stroke-foreground stroke-2 [stroke-linejoin:round]"
          />
          {points.map((kg, index) => (
            <circle
              key={index}
              cx={x(index)}
              cy={y(kg)}
              r={after && index === last ? 5 : 2.5}
              className={
                after && index === last
                  ? "[transform-origin:center] fill-volt stroke-foreground stroke-2 [transform-box:fill-box] motion-safe:animate-pop"
                  : "fill-foreground"
              }
            />
          ))}
        </svg>
      </Panel>
      <Panel className="divide-y divide-border">
        {after && (
          <div className={cn("flex items-center gap-2 px-3 py-2", arrived)}>
            <span className="flex-1 font-semibold">Today</span>
            <Badge variant="volt">New</Badge>
            <span className="font-mono tabular-nums">78.4 kg</span>
          </div>
        )}
        {recentWeighIns.map(([day, kg]) => (
          <div key={day} className="flex items-center gap-2 px-3 py-2">
            <span className="flex-1 font-semibold">{day}</span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {kg} kg
            </span>
          </div>
        ))}
      </Panel>
    </Screen>
  );
}

const week: {
  day: string;
  kind?: SessionKind;
  name: string;
  state: PlanState | "rest";
}[] = [
  { day: "Mon", kind: "a", name: "Strength A", state: "done" },
  { day: "Tue", kind: "run", name: "Easy run · 8 km", state: "planned" },
  { day: "Wed", name: "Rest", state: "rest" },
  { day: "Thu", kind: "b", name: "Strength B", state: "planned" },
  { day: "Fri", name: "Rest", state: "rest" },
  { day: "Sat", kind: "run", name: "Long run · 14 km", state: "planned" },
  { day: "Sun", name: "Rest", state: "rest" },
];

function WeekScene({ after }: { after: boolean }) {
  return (
    <Screen title="Week" meta={after ? "2 of 4 done" : "1 of 4 done"}>
      <Panel className="divide-y divide-border">
        {week.map((row) => {
          const logged = after && row.day === "Tue";
          const state = logged ? "done" : row.state;
          return (
            <div
              key={row.day}
              className={cn(
                "flex items-center gap-2.5 px-3 py-2",
                row.day === "Tue" && "bg-accent",
              )}
            >
              <span className="w-8 text-eyebrow text-muted-foreground uppercase">
                {row.day}
              </span>
              {row.kind ? (
                <SessionSwatch kind={row.kind} />
              ) : (
                <span className="size-2.5" />
              )}
              <span className="min-w-0 flex-1">
                <span
                  className={cn(
                    "block",
                    row.kind ? "font-semibold" : "text-muted-foreground",
                  )}
                >
                  {row.name}
                </span>
                {logged && (
                  <span className="block font-mono text-[0.6875rem] text-muted-foreground motion-safe:animate-open">
                    8.0 km · 44:00 · 5:30 /km
                  </span>
                )}
              </span>
              {state !== "rest" && (
                <StatusCircle
                  state={state}
                  hidden
                  className={cn(logged && "motion-safe:animate-pop")}
                />
              )}
            </div>
          );
        })}
      </Panel>
      <ProgressBar value={after ? 0.5 : 0.25} />
    </Screen>
  );
}

const easyRuns: {
  name: string;
  pace: string;
  seconds: number;
  fast: boolean;
}[] = [
  { name: "Tue · Easy 8 km", pace: "5:48", seconds: 348, fast: true },
  { name: "Thu · Easy 6 km", pace: "6:24", seconds: 384, fast: false },
  { name: "Sat · Easy 10 km", pace: "5:54", seconds: 354, fast: true },
];

/**
 * Where a pace sits on a 7:00 to 5:24 per km scale, as a left offset class.
 * Faster paces sit further right, as on the app's run results.
 */
const paceOffset: Record<number, string> = {
  348: "left-[calc(75%-6px)]",
  354: "left-[calc(68.75%-6px)]",
  384: "left-[calc(37.5%-6px)]",
};

function PaceScene({ after }: { after: boolean }) {
  return (
    <Screen title="Runs" meta="This week">
      <Panel className="grid gap-3 p-3">
        <div className="flex justify-between text-[0.75rem] text-muted-foreground">
          <span>Easy target</span>
          <span className="font-mono">6:10–6:40 /km</span>
        </div>
        {easyRuns.map((run) => (
          <div key={run.name} className="grid gap-1.5">
            <div className="flex justify-between text-[0.8125rem] font-semibold">
              <span>{run.name}</span>
              <span
                className={cn(
                  "font-mono tabular-nums",
                  after && run.fast && "text-missed-soft-foreground",
                )}
              >
                {run.pace} /km
              </span>
            </div>
            <div className="relative h-4 rounded-[6px] bg-muted">
              {/* The 6:40 to 6:10 target band on the 7:00 to 5:24 scale. */}
              <span className="absolute inset-y-0 left-[20.83%] w-[31.25%] rounded-[4px] border border-done-border bg-done-soft" />
              <span
                className={cn(
                  "absolute top-0.5 size-3 rounded-full",
                  paceOffset[run.seconds],
                  !after && "bg-border-strong",
                  after && (run.fast ? "bg-missed" : "bg-done"),
                  after && "motion-safe:animate-pop",
                )}
              />
            </div>
          </div>
        ))}
        <div className="-mt-1 flex justify-between font-mono text-[0.625rem] text-muted-foreground uppercase">
          <span>Slower</span>
          <span>Faster</span>
        </div>
        {after && (
          <div className="rounded-lg bg-missed-soft px-2.5 py-2 text-[0.75rem] font-semibold text-missed-soft-foreground motion-safe:animate-open">
            2 of 3 easy runs were faster than target
          </div>
        )}
      </Panel>
      <Panel className="flex flex-wrap gap-x-4 gap-y-1.5 p-3 text-[0.75rem] text-muted-foreground">
        <Legend className="border border-done-border bg-done-soft">
          Target range
        </Legend>
        <Legend className="rounded-full bg-done">In range</Legend>
        <Legend className="rounded-full bg-missed">Faster than target</Legend>
      </Panel>
    </Screen>
  );
}
