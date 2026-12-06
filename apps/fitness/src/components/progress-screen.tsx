import { Link, useLocation } from "@tanstack/react-router";
import { useId } from "react";
import { Button } from "@bent/ui/sdk/button";
import {
  addDays,
  displayLoad,
  formatDate,
  formatShortDate,
  loadTypeWording,
  mondayOf,
  trainingRecords,
} from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  dailyWeights,
  resultKindOf,
  strengthSeries,
  weeklySessions,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type {
  StrengthSeries,
  WeekSessions,
} from "@bent/fitness-contracts/progress";
import { useAccount } from "./account-context";
import { pointText, strengthDetail, weighInDetail } from "./chart-details";
import { ChartPopover } from "./chart-popover";
import { Icon } from "./icons";
import { PageRegion } from "./page-region";
import type { ChartDetail } from "./chart-popover";
import { progressColumnsClass } from "./skeletons";
import { cn } from "@bent/ui/utils";
import { withPlaces } from "./history";
import {
  clockText,
  clockWords,
  sessionDashed,
  sessionFill,
  sessionText,
} from "./session-colours";
import { Page, PageActions, PageHeader, PageTitle } from "./ui/page";
import { MeasureNote, emptyClass, mutedTextClass } from "./ui/screen-parts";
import { SessionSwatch } from "@/components/ui/session-swatch";
import { StatusCircle } from "@/components/ui/status-circle";

/** The Progress views: the overview, strength by exercise and runs. */
export type ProgressView = "overview" | "strength" | "runs";

const sections = [
  { to: "/progress", view: "overview", name: "Overview" },
  { to: "/progress", view: "strength", name: "Strength" },
  { to: "/progress", view: "runs", name: "Runs" },
  { to: "/body", view: undefined, name: "Bodyweight" },
] as const;

/** Moves between the Progress overview, strength, runs and bodyweight. */
export function ProgressTabs({ className }: { className?: string }) {
  const location = useLocation();
  const view = new URLSearchParams(location.searchStr).get("view");
  return (
    // Named without "Progress", so it doesn't share words with that link.
    <PageRegion
      className={cn(
        "flex gap-0.5 rounded-lg bg-muted p-1 text-[0.8125rem] font-semibold max-sm:w-full",
        className,
      )}
      aria-label="Page sections"
    >
      {sections.map((section) => {
        const current =
          location.pathname === section.to &&
          (section.view === undefined ||
            (section.view === "overview"
              ? view !== "strength" && view !== "runs"
              : view === section.view));
        return (
          <Button
            key={section.name}
            className="grid min-h-9 place-items-center rounded-md px-3 text-muted-foreground no-underline transition-colors hover:text-foreground aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground max-sm:flex-1"
            render={
              <Link
                to={section.to}
                search={
                  section.view && section.view !== "overview"
                    ? { view: section.view }
                    : {}
                }
                // The tab is current by its view, so the Link's own
                // match, which ignores extra search, mustn't mark it too.
                activeOptions={{ exact: true }}
                aria-current={current ? "page" : undefined}
              />
            }
          >
            {section.name}
          </Button>
        );
      })}
    </PageRegion>
  );
}

const sparkTones = {
  chart: { line: "stroke-chart-1", dot: "fill-chart-1" },
  emphasis: { line: "stroke-emphasis", dot: "fill-emphasis" },
};

/**
 * A single-series line with first and latest values marked, and a popover
 * for each point.
 */
function Sparkline({
  values,
  label,
  name,
  tone = "chart",
}: {
  values: { key: string; value: number; detail: () => ChartDetail }[];
  label: string;
  /** The line's colour: the chart colour, or emphasis for bodyweight. */
  tone?: keyof typeof sparkTones;
  /** What the points are, read as the chart's slider name. */
  name: string;
}) {
  const width = 300;
  const height = 72;
  const low = Math.min(...values.map((v) => v.value));
  const high = Math.max(...values.map((v) => v.value));
  const spread = high - low || 1;
  const x = (index: number) =>
    values.length > 1
      ? 8 + (index / (values.length - 1)) * (width - 16)
      : width / 2;
  const y = (value: number) =>
    high === low
      ? height / 2
      : height - 10 - ((value - low) / spread) * (height - 20);
  return (
    <ChartPopover
      slot="sparkline"
      className="my-2.5 block h-auto w-full max-w-[480px] overflow-visible"
      frameClassName="max-w-[480px]"
      name={name}
      width={width}
      height={height}
      label={label}
      points={values.map((v, i) => ({ key: v.key, x: x(i), y: y(v.value) }))}
      detail={(index) => values[index]?.detail() ?? { title: "", rows: [] }}
    >
      <line
        data-slot="baseline"
        className="stroke-border stroke-1"
        vectorEffect="non-scaling-stroke"
        x1="0"
        x2={width}
        y1={height - 1}
        y2={height - 1}
      />
      <polyline
        className={cn("fill-none stroke-[2.5]", sparkTones[tone].line)}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        points={values.map((v, i) => `${x(i)},${y(v.value)}`).join(" ")}
      />
      {values.map((v, i) => (
        <circle
          key={v.key}
          cx={x(i)}
          cy={y(v.value)}
          r={i === values.length - 1 ? 4 : 2.5}
          data-latest={i === values.length - 1 ? "" : undefined}
          className={cn("stroke-card stroke-2", sparkTones[tone].dot)}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </ChartPopover>
  );
}

const compareTerm = "text-[0.75rem] text-muted-foreground";
const compareValue = "mx-0 mt-0.5 mb-0 text-[0.875rem] font-[650] tabular-nums";

function StrengthCard({
  series,
  units,
  kind,
  shared,
}: {
  series: StrengthSeries;
  units: Settings["units"];
  kind: SessionKind;
  /** Whether another card has the same exercise name. */
  shared: boolean;
}) {
  const first = series.points[0];
  const latest = series.points.at(-1);
  if (!first || !latest) return null;
  const byLoad =
    series.mode === "reps" &&
    series.points.some((point) => point.loadKg !== first.loadKg);
  const measure =
    series.mode === "seconds"
      ? "Longest completed hold"
      : byLoad
        ? `Heaviest completed set, ${loadTypeWording(series.load, units).unit}`
        : series.load === "band"
          ? "Reps with a band"
          : `Reps at ${displayLoad(first.loadKg, units)} ${loadTypeWording(series.load, units).unit}`;
  let change = "";
  if (series.points.length > 1) {
    if (byLoad) {
      const delta =
        displayLoad(latest.loadKg, units) - displayLoad(first.loadKg, units);
      change = delta
        ? `${delta > 0 ? "+" : ""}${Math.round(delta * 100) / 100} ${units}`
        : "No change";
    } else {
      const delta = latest.value - first.value;
      change = delta
        ? `${delta > 0 ? "+" : ""}${delta} ${series.mode === "seconds" ? "s" : "reps"}`
        : "No change";
    }
  }
  const variant = `${
    series.mode === "seconds"
      ? "Timed"
      : `Reps · ${loadTypeWording(series.load, units).tag}`
  }${series.side ? " · each side" : ""}`;
  return (
    <article data-slot="strength-card" className={cn(panelClass, "p-4")}>
      <header className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <h2 className="mt-0 mb-1 flex items-center gap-2 text-[0.9375rem]">
          <SessionSwatch kind={kind} />
          {series.name}
        </h2>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-[9px] py-[3px] text-[0.75rem] font-semibold whitespace-nowrap text-secondary-foreground">
          {variant}
        </span>
      </header>
      {series.points.length > 1 ? (
        <>
          <p className="mt-1.5 mb-0 text-[0.875rem] text-muted-foreground">
            <strong className="text-[1.375rem] font-[750] text-done-soft-foreground tabular-nums">
              {change}
            </strong>{" "}
            since {formatShortDate(first.date)}
          </p>
          <Sparkline
            // Cards that share a name, like a timed and a counted plank,
            // add what they measure, so an agent can name either chart.
            // Each side comes first, so no name sits inside another.
            name={`${series.name} sessions${
              shared
                ? ` (${series.side ? "each side, " : ""}${
                    series.mode === "seconds"
                      ? "timed"
                      : `reps, ${loadTypeWording(series.load, units).tag.toLowerCase()}`
                  })`
                : ""
            }`}
            label={`${series.name}: ${measure}, ${series.points.length} sessions from ${pointText(first, series, units)} to ${pointText(latest, series, units)}.`}
            values={series.points.map((point, index) => ({
              // The workout, which keeps the selection on its session when
              // another session on the same date is removed.
              key: point.workoutId ?? `${point.date}:${index}`,
              value: byLoad ? displayLoad(point.loadKg, units) : point.value,
              detail: () => strengthDetail(series, index, units),
            }))}
          />
          <dl className="m-0 grid grid-cols-[1fr_1fr] gap-2 border-t border-border pt-2.5">
            <div>
              <dt className={compareTerm}>
                First · {formatShortDate(first.date)}
              </dt>
              <dd className={compareValue}>
                {pointText(first, series, units)}
              </dd>
            </div>
            <div>
              <dt className={compareTerm}>
                Latest · {formatShortDate(latest.date)}
              </dt>
              <dd className={compareValue}>
                {pointText(latest, series, units)}
              </dd>
            </div>
          </dl>
          <MeasureNote className="text-[0.75rem]">{measure}</MeasureNote>
        </>
      ) : (
        <p className={mutedTextClass}>
          One session so far: {pointText(latest, series, units)} on{" "}
          {formatShortDate(latest.date)}. The trend starts after your next
          session.
        </p>
      )}
    </article>
  );
}

/** A small heading above a section, in the eyebrow style. */
function Eyebrow({ id, children }: { id: string; children: string }) {
  return (
    <h2
      id={id}
      className="mt-0 mb-2 text-eyebrow tracking-wider text-muted-foreground uppercase"
    >
      {children}
    </h2>
  );
}

/** A card the overview's charts and lists sit on. */
const panelClass = "rounded-xl border border-border bg-card shadow-card";

/** The session names the legend shows, from the account's routines. */
function kindNames(settings: Settings): Record<SessionKind, string> {
  return {
    a: settings.routines[0]?.name ?? "Strength A",
    b: settings.routines[1]?.name ?? "Strength B",
    c: settings.routines[2]?.name ?? "Strength C",
    run: "Run",
    other: "Other",
  };
}

/** "12 Oct", then the day alone until the month changes. */
function weekLabels(weeks: WeekSessions[]) {
  return weeks.map((week, index) => {
    const [, day, month] = formatShortDate(week.monday).split(" ");
    const previous = weeks[index - 1];
    return index === 0 ||
      (previous && previous.monday.slice(5, 7) !== week.monday.slice(5, 7))
      ? `${day} ${month}`
      : (day ?? "");
  });
}

/**
 * Sessions per week, stacked in session colours with done blocks first
 * and this week's planned sessions dashed on top.
 */
function SessionsPerWeek({ weeks }: { weeks: WeekSessions[] }) {
  const { settings } = useAccount();
  const names = kindNames(settings);
  const labels = weekLabels(weeks);
  const shown = new Set(
    weeks.flatMap((week) => week.blocks.map((b) => b.kind)),
  );
  const planned = weeks.some((week) =>
    week.blocks.some((block) => block.state === "planned"),
  );
  const order: SessionKind[] = ["a", "b", "c", "run", "other"];
  return (
    <div className={cn(panelClass, "p-3 sm:p-4")}>
      <ol
        data-slot="sessions-per-week"
        className="m-0 flex min-h-30 list-none items-end gap-1.5 p-0 sm:gap-2"
      >
        {weeks.map((week, index) => {
          const counts = new Map<string, number>();
          for (const block of week.blocks) {
            const key = `${block.state}:${block.kind}`;
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
          const said = [...counts].map(([key, count]) => {
            const [state, kind] = key.split(":") as [string, SessionKind];
            return `${count} ${names[kind]} ${state === "done" ? "done" : "planned"}`;
          });
          return (
            <li
              key={week.monday}
              className="flex min-w-0 flex-1 flex-col gap-1.5"
            >
              <span className="sr-only">
                {`Week of ${formatShortDate(week.monday)}: ${said.length ? said.join(", ") : "no sessions"}`}
              </span>
              <span
                className="flex flex-col-reverse gap-0.5"
                aria-hidden="true"
              >
                {week.blocks.map((block, at) => (
                  <i
                    key={at}
                    className={cn(
                      "block h-5 rounded-md sm:h-7",
                      block.state === "done"
                        ? sessionFill[block.kind]
                        : cn(
                            "border-2 border-dashed",
                            sessionDashed[block.kind],
                          ),
                    )}
                  />
                ))}
              </span>
              <span
                className="text-center text-[0.625rem] font-semibold whitespace-nowrap text-muted-foreground"
                aria-hidden="true"
              >
                {labels[index]}
              </span>
            </li>
          );
        })}
      </ol>
      <ul
        className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[0.6875rem] font-semibold text-muted-foreground"
        aria-label="Key"
      >
        {order
          .filter((kind) => shown.has(kind))
          .map((kind) => (
            <li key={kind} className="flex items-center gap-1.5">
              <SessionSwatch kind={kind} />
              {names[kind]}
            </li>
          ))}
        {planned && (
          <li className="flex items-center gap-1.5">
            <i className="size-2.5 rounded-[3px] border border-dashed border-muted-foreground" />
            Planned
          </li>
        )}
      </ul>
    </div>
  );
}

/** A tiny line in the session's colour, with the latest point marked. */
function MiniSpark({
  values,
  kind,
  width = 64,
  height = 22,
}: {
  values: number[];
  kind: SessionKind;
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return <span className="w-16 flex-none" />;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const points = values.map(
    (value, index) =>
      [
        (index / (values.length - 1)) * width,
        height - 3 - ((value - low) / (high - low || 1)) * (height - 6),
      ] as const,
  );
  const last = points.at(-1);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={cn("flex-none overflow-visible", sessionText[kind])}
      aria-hidden="true"
      focusable="false"
    >
      <polyline
        points={points.map(([x, y]) => `${x},${y}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {last && <circle cx={last[0]} cy={last[1]} r="3" fill="currentColor" />}
    </svg>
  );
}

type KeyLift = {
  key: string;
  kind: SessionKind;
  name: string;
  values: number[];
  value: string;
  change: string;
  /** The change in words, for screen readers. */
  said: string;
  better: boolean;
};

/** A lift's latest best and its change over the window, as the row shows them. */
function liftRow(
  series: StrengthSeries,
  kind: SessionKind,
  since: string,
  units: Settings["units"],
): KeyLift | undefined {
  const points = series.points.filter((point) => point.date >= since);
  const first = points[0];
  const latest = points.at(-1);
  if (!first || !latest) return undefined;
  const byLoad =
    series.mode === "reps" &&
    series.load !== "band" &&
    points.some((point) => point.loadKg !== first.loadKg);
  const measure = (point: typeof first) =>
    byLoad ? displayLoad(point.loadKg, units) : point.value;
  const unit = byLoad
    ? units
    : series.mode === "seconds"
      ? "s"
      : series.load === "band" || series.load === "bodyweight"
        ? "reps"
        : undefined;
  const delta = Math.round((measure(latest) - measure(first)) * 100) / 100;
  const value =
    unit === undefined
      ? pointText(latest, series, units).replace(" each side", "")
      : `${measure(latest)} ${unit}`;
  const deltaUnit = byLoad ? units : series.mode === "seconds" ? "s" : "reps";
  return {
    key: series.key,
    kind,
    name: series.name,
    values: points.map(measure),
    value,
    change: delta ? `${delta > 0 ? "↑" : "↓"}${Math.abs(delta)}` : "",
    said: delta
      ? `${delta > 0 ? "up" : "down"} ${Math.abs(delta)} ${deltaUnit} since ${formatShortDate(first.date)}`
      : points.length > 1
        ? `no change since ${formatShortDate(first.date)}`
        : `one session, on ${formatShortDate(latest.date)}`,
    better: delta > 0,
  };
}

/** Easy run pace across the window: faster is better, so it plots inverted. */
function paceRow(
  runs: { date: string; minutes: number; distanceKm: number }[],
): KeyLift | undefined {
  const paced = runs.filter((run) => run.distanceKm > 0 && run.minutes > 0);
  const first = paced[0];
  const latest = paced.at(-1);
  if (!first || !latest) return undefined;
  const pace = (run: typeof first) => (run.minutes * 60) / run.distanceKm;
  const delta = Math.round(pace(latest) - pace(first));
  return {
    key: "easy-run-pace",
    kind: "run",
    name: "Easy run pace",
    values: paced.map((run) => -pace(run)),
    value: `${clockText(pace(latest))} /km`,
    change: delta
      ? `${delta < 0 ? "↓" : "↑"}${clockText(Math.abs(delta))}`
      : "",
    said: delta
      ? `${Math.abs(delta)} seconds per km ${delta < 0 ? "faster" : "slower"} since ${formatShortDate(first.date)}`
      : paced.length > 1
        ? `no change since ${formatShortDate(first.date)}`
        : `one run, on ${formatShortDate(latest.date)}`,
    better: delta < 0,
  };
}

function KeyLifts({ lifts }: { lifts: KeyLift[] }) {
  if (!lifts.length)
    return (
      <p className={cn(emptyClass, "mb-0")}>
        Finish a workout to start tracking each exercise.
      </p>
    );
  return (
    <ul
      data-slot="key-lifts"
      className={cn(panelClass, "m-0 list-none divide-y divide-border p-0")}
    >
      {lifts.map((lift) => (
        <li key={lift.key} className="flex items-center gap-3 px-3.5 py-3">
          <SessionSwatch kind={lift.kind} />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
            {lift.name}
          </span>
          <MiniSpark values={lift.values} kind={lift.kind} />
          <span className="w-20 flex-none text-right">
            <span className="block font-mono text-sm font-semibold tabular-nums">
              {lift.value}
            </span>
            <span
              className={cn(
                "block font-mono text-[0.6875rem] tabular-nums",
                lift.better
                  ? "text-done-soft-foreground"
                  : "text-muted-foreground",
              )}
              aria-hidden="true"
            >
              {lift.change}
            </span>
            <span className="sr-only">, {lift.said}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The bodyweight average, its change and the weigh-in chart. */
function BodyweightCard() {
  const { sync, settings } = useAccount();
  const daily = dailyWeights(sync.records);
  const trend = weightTrend(daily);
  if (trend.average === null)
    return (
      <p className={cn(emptyClass, "mb-0")}>
        No weigh-ins yet.{" "}
        <Button
          className="font-semibold text-foreground underline underline-offset-2"
          render={<Link to="/body" search={{}} />}
        >
          Record a weigh-in
        </Button>
      </p>
    );
  const shown = (kg: number) =>
    (Math.round(displayLoad(kg, settings.units) * 10) / 10).toFixed(1);
  return (
    <div data-slot="weight-summary" className={cn(panelClass, "p-3.5 sm:p-4")}>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2">
        <strong className="font-mono text-2xl font-semibold tabular-nums">
          {shown(trend.average)}
        </strong>
        <span className="text-xs text-muted-foreground">
          {settings.units} · {trend.count}-weigh-in average
        </span>
        {trend.change !== null && (
          <span className="ml-auto font-mono text-xs text-done-soft-foreground tabular-nums">
            <span aria-hidden="true">
              {trend.change > 0 ? "↑" : trend.change < 0 ? "↓" : "±"}
              {shown(Math.abs(trend.change))}
            </span>
            <span className="sr-only">
              {trend.change > 0
                ? "Up"
                : trend.change < 0
                  ? "Down"
                  : "No change,"}{" "}
              {shown(Math.abs(trend.change))} {settings.units} compared with the{" "}
              {trend.comparedCount} weigh-in
              {trend.comparedCount === 1 ? "" : "s"} before
            </span>
          </span>
        )}
      </p>
      {daily.length > 1 && (
        <Sparkline
          name="Weigh-in chart"
          tone="emphasis"
          label={`Bodyweight across ${Math.min(daily.length, 30)} recorded dates.`}
          values={daily.slice(-30).map((point, index, shownDays) => ({
            key: point.date,
            value: point.kg,
            detail: () => weighInDetail(shownDays, index, settings.units),
          }))}
        />
      )}
    </div>
  );
}

/** The link to History, with how many sessions it holds. */
function HistoryLink({ count }: { count: number }) {
  // The count describes the link, so its name stays "History" for agents.
  const described = useId();
  return (
    <Button
      className={cn(
        panelClass,
        "flex min-h-12 items-center gap-3 px-3.5 py-3 text-sm font-semibold text-foreground no-underline transition-colors hover:bg-muted",
      )}
      render={
        <Link
          to="/history"
          search={{}}
          aria-label="History"
          aria-describedby={described}
        />
      }
    >
      <Icon name="history" size={20} className="text-muted-foreground" />
      History
      <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
        <StatusCircle state="done" size={14} hidden />
        <span id={described}>
          {count}
          <span className="sr-only">
            {` ${count === 1 ? "session" : "sessions"} done`}
          </span>
        </span>
        <Icon name="forward" size={16} />
      </span>
    </Button>
  );
}

/** The routine colour a strength series takes: the routine of its latest session. */
function seriesKind(
  series: StrengthSeries,
  settings: Settings,
  workouts: Map<string, Parameters<typeof resultKindOf>[1]>,
): SessionKind {
  for (const point of [...series.points].reverse()) {
    const workout = point.workoutId ? workouts.get(point.workoutId) : undefined;
    if (workout) return resultKindOf(settings, workout);
  }
  return "other";
}

/** How far back the overview's key lifts and run pace look. */
const keyWeeks = 8;

export function ProgressScreen({ view = "overview" }: { view?: ProgressView }) {
  const { sync, settings, today } = useAccount();
  const start = mondayOf(settings.startDate);
  const weeks = weeklySessions(settings, sync.records, today, 8);
  // Weeks before the plan started show only once something was done.
  const firstShown = weeks.findIndex(
    (week) => week.monday >= start || week.blocks.length > 0,
  );
  const shownWeeks = firstShown < 0 ? [] : weeks.slice(firstShown);
  const series = strengthSeries(sync.records, settings.exerciseLinks);
  const results = trainingRecords(sync.records).flatMap((record) =>
    (record.data.kind === "workout" && record.data.finishedAt) ||
    record.data.kind === "run"
      ? [{ id: record.id, data: record.data, updatedAt: record.updatedAt }]
      : [],
  );
  const workouts = new Map(results.map(({ id, data }) => [id, data]));
  // Oldest first. Runs on the same day keep the order History shows them
  // in, the one saved last being the latest.
  const runs = results
    .flatMap(({ id, data, updatedAt }) =>
      data.kind === "run" ? [{ id, updatedAt, ...data }] : [],
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt),
    );
  const since = addDays(today, -7 * keyWeeks);
  // Key lifts follow the routines' order, then any others.
  const order = settings.routines.flatMap((routine) =>
    routine.exercises.map((exercise) => exercise.name),
  );
  const rank = (name: string) => {
    const at = order.indexOf(name);
    return at < 0 ? order.length : at;
  };
  const lifts = [...series]
    .sort((a, b) => rank(a.name) - rank(b.name))
    .flatMap((item) => {
      const row = liftRow(
        item,
        seriesKind(item, settings, workouts),
        since,
        settings.units,
      );
      return row ? [row] : [];
    })
    .slice(0, 4);
  const pace = paceRow(runs.filter((run) => run.date >= since));
  return (
    <Page
      className="gap-6 wrap-normal"
      data-feedback-private
      data-feedback-redact
    >
      <PageHeader className="sm:items-center">
        <PageTitle ket="default">Progress</PageTitle>
        <PageActions>
          <ProgressTabs />
        </PageActions>
      </PageHeader>
      {view === "overview" && (
        <div className={progressColumnsClass}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
            <section aria-labelledby="sessions-per-week">
              <Eyebrow id="sessions-per-week">Sessions per week</Eyebrow>
              {shownWeeks.length ? (
                <SessionsPerWeek weeks={shownWeeks} />
              ) : (
                <p className={cn(mutedTextClass, "mb-0")}>
                  Weeks appear here from your plan start date.
                </p>
              )}
            </section>
            <section aria-labelledby="bodyweight">
              <Eyebrow id="bodyweight">Bodyweight</Eyebrow>
              <BodyweightCard />
            </section>
          </div>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
            <section aria-labelledby="key-lifts">
              <Eyebrow id="key-lifts">{`Key lifts · ${keyWeeks} weeks`}</Eyebrow>
              <KeyLifts lifts={pace ? [...lifts, pace] : lifts} />
            </section>
            <HistoryLink count={results.length} />
          </div>
        </div>
      )}
      {view === "strength" &&
        (series.length ? (
          <section aria-label="Strength by exercise">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {series.map((item) => (
                <StrengthCard
                  key={item.key}
                  series={item}
                  units={settings.units}
                  kind={seriesKind(item, settings, workouts)}
                  shared={series.some(
                    (other) => other !== item && other.name === item.name,
                  )}
                />
              ))}
            </div>
          </section>
        ) : (
          <p className={emptyClass}>
            Finish a workout to start tracking each exercise. Each card compares
            your first and latest completed sets.
          </p>
        ))}
      {view === "runs" && <RunsView runs={runs} pace={pace} />}
    </Page>
  );
}

/** Every recorded run, newest first, with the pace trend above. */
function RunsView({
  runs,
  pace,
}: {
  runs: { id: string; date: string; minutes: number; distanceKm: number }[];
  pace: KeyLift | undefined;
}) {
  if (!runs.length)
    return (
      <p className={emptyClass}>Record a run to see your pace and distance.</p>
    );
  const newestFirst = [...runs].reverse();
  // Runs on one day carry their place before the distance and time, so no
  // run's name begins another's.
  const days = withPlaces(
    newestFirst.map((run) => `Easy run on ${formatDate(run.date)}`),
  );
  const labels = newestFirst.map(
    (run, index) =>
      `${days[index]}, ${Math.round(run.distanceKm * 100) / 100} km, ${clockWords(run.minutes * 60)}`,
  );
  return (
    <div className="grid max-w-3xl gap-6">
      {pace && <KeyLifts lifts={[pace]} />}
      <section aria-label="Runs">
        <ul
          data-slot="run-list"
          className={cn(panelClass, "m-0 list-none divide-y divide-border p-0")}
        >
          {newestFirst.map((run, index) => {
            const km = Math.round(run.distanceKm * 100) / 100;
            const [weekday, day, month] = formatShortDate(run.date).split(" ");
            return (
              <li key={run.id}>
                <Button
                  className="flex min-h-12 w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground no-underline transition-colors hover:bg-muted sm:gap-3"
                  render={
                    <Link
                      to="/history"
                      search={{}}
                      hash={`result-${run.id}`}
                      aria-label={labels[index]}
                    />
                  }
                >
                  <span className="w-18 flex-none sm:w-20">
                    <span className="text-[0.6875rem] font-semibold text-muted-foreground uppercase">
                      {weekday}
                    </span>{" "}
                    <span className="font-mono font-semibold">
                      {day} {month}
                    </span>
                  </span>
                  <SessionSwatch kind="run" />
                  <span className="min-w-0 flex-1 truncate font-semibold">
                    Easy run
                  </span>
                  <span className="font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    {km} km
                  </span>
                  <span className="w-12 flex-none text-right font-mono text-xs text-muted-foreground tabular-nums sm:w-14">
                    {clockText(run.minutes * 60)}
                  </span>
                  <StatusCircle state="done" hidden />
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
