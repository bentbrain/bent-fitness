import { Link, useLocation } from "@tanstack/react-router";
import { useId, useMemo } from "react";
import { Button } from "@bent/ui/sdk/button";
import {
  displayLoad,
  formatDate,
  formatShortDate,
  isWalk,
  loadTypeWording,
  recordedTime,
  trainingRecords,
} from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  keyLifts,
  keyLiftsCopy,
  progressWeeks,
  runPaceLift,
} from "@bent/fitness-contracts/key-lifts";
import type { KeyLift } from "@bent/fitness-contracts/key-lifts";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  runRecords,
  runRecordsCopy,
  strengthRecord,
} from "@bent/fitness-contracts/personal-records";
import type { RunRecord } from "@bent/fitness-contracts/personal-records";
import { placesAmong } from "@bent/fitness-contracts/places";
import {
  dailyWeights,
  resultKindOf,
  strengthSeries,
  weekPlanCopy,
  weeklyPlan,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type { StrengthSeries } from "@bent/fitness-contracts/progress";
import { runSessions } from "@bent/fitness-contracts/week";
import {
  weeklyReview,
  weeklyReviewCopy,
} from "@bent/fitness-contracts/weekly-review";
import type {
  WeeklyReview,
  WeeklyReviewTone,
} from "@bent/fitness-contracts/weekly-review";
import { useAccount } from "./account-context";
import { pointText, strengthDetail, weighInDetail } from "./chart-details";
import { ChartPopover } from "./chart-popover";
import { Icon } from "./icons";
import { PageRegion } from "./page-region";
import type { ChartDetail } from "./chart-popover";
import { progressColumnsClass } from "./skeletons";
import { cn } from "@bent/ui/utils";
import { clockText, clockWords, sessionText } from "./session-colours";
import { Dashboard } from "./dashboard";
import { MeasureNote, emptyClass, mutedTextClass } from "./ui/screen-parts";
import { SessionSwatch } from "@/components/ui/session-swatch";
import { SessionsPerWeek } from "./sessions-per-week";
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
  const date = location.search.date;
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
            className="grid min-h-9 place-items-center rounded-md px-1 text-muted-foreground no-underline transition-colors hover:text-foreground aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground max-sm:flex-1 sm:px-3"
            render={
              <Link
                to={section.to}
                search={
                  section.view && section.view !== "overview"
                    ? { view: section.view, date }
                    : { date }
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
  const record = strengthRecord(series, units);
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
            {record && (
              <div data-slot="strength-record">
                <dt className={compareTerm}>Record · {record.day}</dt>
                <dd className={compareValue}>{record.text}</dd>
              </div>
            )}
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

function KeyLifts({ lifts }: { lifts: KeyLift[] }) {
  if (!lifts.length)
    return <p className={cn(emptyClass, "mb-0")}>{keyLiftsCopy.empty}</p>;
  return (
    <ul
      data-slot="key-lifts"
      className={cn(panelClass, "m-0 list-none divide-y divide-border p-0")}
    >
      {lifts.map((lift) => (
        <li key={lift.key} className="flex items-center gap-3 px-3.5 py-3">
          {/* The row reads as one sentence, as on iPhone. */}
          <span className="sr-only">{lift.spoken}</span>
          <SessionSwatch kind={lift.kind} />
          <span
            className="min-w-0 flex-1 truncate text-sm font-semibold"
            aria-hidden="true"
          >
            {lift.name}
          </span>
          <MiniSpark values={lift.values} kind={lift.kind} />
          <span className="w-20 flex-none text-right" aria-hidden="true">
            <span className="block font-mono text-sm font-semibold tabular-nums">
              {lift.value}
            </span>
            <span
              className={cn(
                "block font-mono text-[0.6875rem] tabular-nums",
                lift.change?.better
                  ? "text-done-soft-foreground"
                  : "text-muted-foreground",
              )}
            >
              {lift.change?.text}
            </span>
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

const reviewTones: Record<WeeklyReviewTone, string> = {
  done: "text-done-soft-foreground",
  missed: "text-missed-soft-foreground",
  muted: "text-muted-foreground",
};

/**
 * Last week in four rows: training, food, bodyweight and the personal
 * records set, each read as one sentence.
 */
function WeeklyReviewCard({ review }: { review: WeeklyReview }) {
  if (review.empty)
    return <p className={cn(emptyClass, "mb-0")}>{weeklyReviewCopy.empty}</p>;
  return (
    <>
      <ul
        data-slot="weekly-review"
        className={cn(panelClass, "m-0 list-none divide-y divide-border p-0")}
      >
        {review.rows.map((row) => (
          <li
            key={row.key}
            data-slot="weekly-review-row"
            className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 px-3.5 py-3 sm:grid-cols-[6.5rem_minmax(0,1fr)]"
          >
            <span className="sr-only">{row.spoken}</span>
            <span
              className="pt-px text-xs font-semibold text-muted-foreground"
              aria-hidden="true"
            >
              {row.label}
            </span>
            <span className="min-w-0" aria-hidden="true">
              <span className="block text-sm font-semibold">{row.value}</span>
              {row.notes.length > 0 && (
                <span className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs font-semibold">
                  {row.notes.map((note) => (
                    <span
                      key={note.text}
                      className={cn(
                        "flex items-center gap-1",
                        reviewTones[note.tone],
                      )}
                    >
                      {note.tone === "done" && (
                        <StatusCircle state="done" size={14} hidden />
                      )}
                      {note.text}
                    </span>
                  ))}
                </span>
              )}
            </span>
            {row.key === "records" && review.records.length > 0 && (
              <ul className="col-start-2 m-0 mt-1.5 grid list-none gap-1 p-0">
                {review.records.map((record) => (
                  <li
                    key={record.key}
                    data-slot="weekly-review-record"
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs"
                  >
                    <span className="sr-only">{record.spoken}</span>
                    <span
                      className="w-full font-semibold wrap-anywhere"
                      aria-hidden="true"
                    >
                      {record.name}
                    </span>
                    <span
                      className="min-w-0 font-mono font-semibold tabular-nums"
                      aria-hidden="true"
                    >
                      {record.value}
                    </span>
                    <span
                      className="text-muted-foreground tabular-nums"
                      aria-hidden="true"
                    >
                      {record.day}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <MeasureNote className="text-[0.75rem]">
        {weeklyReviewCopy.note}
      </MeasureNote>
    </>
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

export function ProgressScreen({ view = "overview" }: { view?: ProgressView }) {
  const { sync, settings, today } = useAccount();
  const results = useMemo(
    () =>
      trainingRecords(sync.records).flatMap((record) =>
        (record.data.kind === "workout" && record.data.finishedAt) ||
        record.data.kind === "run"
          ? [{ id: record.id, data: record.data, updatedAt: record.updatedAt }]
          : [],
      ),
    [sync.records],
  );
  const overview = useMemo(
    () =>
      view === "overview"
        ? {
            weeks: weeklyPlan(settings, sync.records, today, progressWeeks),
            lifts: keyLifts(settings, sync.records, today),
            review: weeklyReview(settings, sync.records, today),
          }
        : null,
    [view, settings, sync.records, today],
  );
  const strength = useMemo(() => {
    if (view !== "strength") return null;
    const series = strengthSeries(sync.records, settings.exerciseLinks);
    const workouts = new Map(results.map(({ id, data }) => [id, data]));
    const nameCounts = new Map<string, number>();
    for (const item of series)
      nameCounts.set(item.name, (nameCounts.get(item.name) ?? 0) + 1);
    return { series, workouts, nameCounts };
  }, [view, sync.records, settings.exerciseLinks, results]);
  const runsData = useMemo(() => {
    if (view !== "runs") return null;
    // Oldest first. Runs on the same day keep the order History shows them
    // in, the one recorded last being the latest, then by ID, as on iPhone.
    const named = runSessions(settings, sync.records);
    const runs = results
      .flatMap(({ id, data, updatedAt }) =>
        data.kind === "run" && !isWalk(data)
          ? [
              {
                id,
                recorded: recordedTime({ data, updatedAt }),
                ...data,
                ...(named.get(id) ?? { name: "Run", structured: false }),
              },
            ]
          : [],
      )
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.recorded.localeCompare(b.recorded) ||
          a.id.localeCompare(b.id),
      );
    return {
      runs,
      pace: runPaceLift(settings, sync.records, today),
      records: runRecords(settings, sync.records),
    };
  }, [view, settings, sync.records, results, today]);
  return (
    <Dashboard title="Progress">
      <ProgressTabs className="w-full [&>*]:flex-1" />
      {overview && (
        <div className={progressColumnsClass}>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
            <section aria-labelledby="sessions-per-week">
              <Eyebrow id="sessions-per-week">{weekPlanCopy.title}</Eyebrow>
              {overview.weeks.length ? (
                <SessionsPerWeek weeks={overview.weeks} />
              ) : (
                <p className={cn(mutedTextClass, "mb-0")}>
                  {weekPlanCopy.empty}
                </p>
              )}
            </section>
            <section aria-labelledby="weekly-review">
              <Eyebrow id="weekly-review">{overview.review.heading}</Eyebrow>
              <WeeklyReviewCard review={overview.review} />
            </section>
            <section aria-labelledby="bodyweight">
              <Eyebrow id="bodyweight">Bodyweight</Eyebrow>
              <BodyweightCard />
            </section>
          </div>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
            <section aria-labelledby="key-lifts">
              <Eyebrow id="key-lifts">{keyLiftsCopy.title}</Eyebrow>
              <KeyLifts lifts={overview.lifts} />
            </section>
            <HistoryLink count={results.length} />
          </div>
        </div>
      )}
      {strength &&
        (strength.series.length ? (
          <section aria-label="Strength by exercise">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
              {strength.series.map((item) => (
                <StrengthCard
                  key={item.key}
                  series={item}
                  units={settings.units}
                  kind={seriesKind(item, settings, strength.workouts)}
                  shared={(strength.nameCounts.get(item.name) ?? 0) > 1}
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
      {runsData && (
        <RunsView
          runs={runsData.runs}
          pace={runsData.pace}
          records={runsData.records}
        />
      )}
    </Dashboard>
  );
}

/** The fastest easy run in each distance range. */
function RunRecords({ records }: { records: RunRecord[] }) {
  return (
    <section aria-labelledby="run-records">
      <Eyebrow id="run-records">{runRecordsCopy.title}</Eyebrow>
      <ul
        data-slot="run-records"
        className={cn(panelClass, "m-0 list-none divide-y divide-border p-0")}
      >
        {records.map((record) => (
          <li key={record.key} className="flex items-center gap-3 px-3.5 py-3">
            {/* The row reads as one sentence, as on iPhone. */}
            <span className="sr-only">{record.spoken}</span>
            <span className="min-w-0 flex-1" aria-hidden="true">
              <span className="block text-sm font-semibold">
                {record.range}
              </span>
              <span className="block text-xs text-muted-foreground tabular-nums">
                {record.detail}
              </span>
            </span>
            <span
              className="flex-none font-mono text-sm font-semibold tabular-nums"
              aria-hidden="true"
            >
              {record.pace}
            </span>
          </li>
        ))}
      </ul>
      <MeasureNote className="text-[0.75rem]">
        {runRecordsCopy.note}
      </MeasureNote>
    </section>
  );
}

/** Every recorded run, newest first, with the pace trend and run records above. */
function RunsView({
  runs,
  pace,
  records,
}: {
  runs: {
    id: string;
    name: string;
    date: string;
    minutes: number;
    distanceKm: number;
    details?: unknown;
  }[];
  pace: KeyLift | null;
  records: RunRecord[];
}) {
  if (!runs.length)
    return (
      <p className={emptyClass}>Record a run to see your pace and distance.</p>
    );
  const newestFirst = [...runs].reverse();
  // Runs with the same name on one day show their place, and carry it before
  // the distance and time, so no run's name begins another's.
  const places = placesAmong(
    newestFirst.map((run) => `${run.name} on ${formatDate(run.date)}`),
  );
  const labels = newestFirst.map(
    (run, index) =>
      `${run.name} on ${formatDate(run.date)}${places[index] ? ` (${places[index]})` : ""}, ${Math.round(run.distanceKm * 100) / 100} km, ${clockWords(run.minutes * 60)}`,
  );
  return (
    // One column that can shrink, so a long run name truncates on a phone.
    <div className="grid max-w-3xl grid-cols-1 gap-6">
      {pace && <KeyLifts lifts={[pace]} />}
      {records.length > 0 && <RunRecords records={records} />}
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
                    // A run with details opens on its results.
                    run.details ? (
                      <Link
                        to="/run-results/$id"
                        params={{ id: run.id }}
                        search={{ from: "progress" }}
                        aria-label={labels[index]}
                      />
                    ) : (
                      <Link
                        to="/history"
                        search={{}}
                        hash={`result-${run.id}`}
                        aria-label={labels[index]}
                      />
                    )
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
                  <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                    <span className="min-w-0 truncate font-semibold">
                      {run.name}
                    </span>
                    {places[index] && (
                      <span
                        data-slot="run-place"
                        className="flex-none text-xs whitespace-nowrap text-muted-foreground"
                      >
                        {places[index]}
                      </span>
                    )}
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
