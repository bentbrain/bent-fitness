import { Button } from "@bent/ui/sdk/button";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { appContract } from "@bent/fitness-contracts";
import { dateSearch, formatShortDate } from "@bent/fitness-contracts/domain";
import type { Entity, RecordEntry } from "@bent/fitness-contracts/domain";
import type {
  RunDetails,
  StoredRunDetails,
} from "@bent/fitness-contracts/run-details";
import {
  heartRateZoneOf,
  heartRateZones,
  estimatedMaxHeartRate,
  heartRateZoneStarts,
  paceColourRange,
  paceText,
  runResultsCopy,
  runSeries,
  runStepBands,
  runTrack,
  seriesAverage,
  seriesSummary,
  splitRows,
  stepPaceTones,
  stepRows,
} from "@bent/fitness-contracts/run-results";
import type {
  RunSeriesMeasure,
  RunStepBand,
  RunTrack,
  RunTrackPoint,
} from "@bent/fitness-contracts/run-results";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import { runSessions } from "@bent/fitness-contracts/week";
import { cn } from "@bent/ui/utils";
import { accountDeletingMessage } from "../account-deleting";
import { readRunDetails } from "../server/run-details-functions";
import { useAccount } from "./account-context";
import { ConfirmButton } from "./confirm";
import { runNames } from "./history";
import { removeSeen, seenTarget } from "./record-edit";
import { Icon } from "./icons";
import { Skeleton } from "./ui/skeleton";
import { StatusCircle } from "./ui/status-circle";

type Load =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "deleting" }
  | { state: "ready"; stored: StoredRunDetails | null };

type Layout = "pace" | "heartRate" | "both";

/** The heart-rate zones' colours, zone 1 to zone 5. */
const zoneColours = [
  "var(--run-warmup)",
  "var(--run-recovery)",
  "var(--run-easy)",
  "var(--run-tempo)",
  "var(--run-fast)",
] as const;
const zoneBackgrounds = [
  "bg-run-warmup",
  "bg-run-recovery",
  "bg-run-easy",
  "bg-run-tempo",
  "bg-run-fast",
] as const;

const mono = "font-mono tabular-nums";
const units = "text-[11px] font-medium text-muted-foreground";
const smallCaps =
  "text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground";

/** Icons only this page draws, in the icon set's 24-point grid. */
const glyphs = {
  gauge: (
    <>
      <path d="M4 15a8 8 0 1 1 16 0" />
      <path d="M12 15l4-5" />
    </>
  ),
  heart: (
    <path d="M12 20s-7-4.3-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.7-7 10-7 10Z" />
  ),
  mountain: <path d="M3 19 9.5 8l3.5 6 2-3 6 8Z" />,
  flame: (
    <path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-3-2 2-3 4.5-3 7a6 6 0 0 0 6 6Z" />
  ),
  cloud: (
    <path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18Z" />
  ),
  effort: <path d="M4 18h3v-4H4ZM10.5 18h3V10h-3ZM17 18h3V6h-3Z" />,
  bolt: <path d="M13 3 5 14h6l-1 7 8-11h-6Z" />,
};

function Glyph({
  name,
  className,
}: {
  name: keyof typeof glyphs;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("size-3.5 shrink-0", className)}
    >
      {glyphs[name]}
    </svg>
  );
}

/** The width an element draws at, kept current as it resizes. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth || fallback);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width) || fallback);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [fallback]);
  return [ref, width] as const;
}

/** A pace's colour on the Run ramp, from the slowest pace to the fastest. */
function paceColour(pace: number, range: { slow: number; fast: number }) {
  const share = Math.max(
    0,
    Math.min(1, (range.slow - pace) / (range.slow - range.fast || 1)),
  );
  return share < 0.5
    ? `color-mix(in oklab, var(--pace-mid) ${Math.round(share * 200)}%, var(--pace-slow))`
    : `color-mix(in oklab, var(--pace-fast) ${Math.round((share - 0.5) * 200)}%, var(--pace-mid))`;
}

const kmText = (km: number) => (Math.round(km * 100) / 100).toFixed(2);

/** The page that opened a run's results. Without one, History did. */
export type RunResultsFrom = "progress" | "week";

/** The run results page: the run's header and actions, charts, splits, planned steps and zones. */
export function RunResults({
  runId,
  from,
}: {
  runId: string;
  from?: RunResultsFrom;
}) {
  const { sync, settings } = useAccount();
  const read = useServerFn(readRunDetails);
  const record = sync.records.find(
    (entry) => entry.id === runId && entry.data.kind === "run",
  );
  const run = record?.data.kind === "run" ? record.data : undefined;
  const version = run?.details?.version;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  // The date the run had when the page opened, so going back after
  // removing it still finds its week.
  const [opened] = useState(run?.date);

  useEffect(() => {
    if (!version) return;
    const controller = new AbortController();
    setLoad({ state: "loading" });
    read({
      data: { id: runId, contract: appContract },
      signal: controller.signal,
    }).then(
      (answer) =>
        setLoad(
          "deleting" in answer
            ? { state: "deleting" }
            : { state: "ready", stored: answer.found },
        ),
      () => {
        if (!controller.signal.aborted) setLoad({ state: "failed" });
      },
    );
    return () => controller.abort();
  }, [read, runId, version, attempt]);

  const back = { runId, from, date: run?.date ?? opened };
  if (!run || !record)
    return <Message back={back}>{runResultsCopy.removed}</Message>;
  // The run's name in History: the planned run it completed.
  const title =
    runSessions(settings, sync.records).get(runId)?.name ?? runResultsCopy.run;
  const actions = <RunActions record={{ ...record, data: run }} back={back} />;
  // Without its details, the page still shows the run and its actions.
  const runOnly = (children: ReactNode) => (
    <RunOnly
      back={back}
      when={formatShortDate(run.date)}
      title={title}
      facts={
        <HeaderFacts
          movingSeconds={run.details?.movingSeconds ?? run.minutes * 60}
          distanceKm={run.distanceKm}
        />
      }
      actions={actions}
      notes={run.notes}
    >
      {children}
    </RunOnly>
  );
  if (!run.details) return runOnly(<Note>{runResultsCopy.none}</Note>);
  if (load.state === "loading")
    return runOnly(
      <div data-skeleton aria-busy="true">
        <span className="sr-only">Loading run details</span>
        <Skeleton className="h-[420px] w-full rounded-2xl" />
      </div>,
    );
  if (load.state === "deleting")
    return <Message back={back}>{accountDeletingMessage}</Message>;
  if (load.state === "failed")
    return runOnly(
      <Note>
        Run details didn't load.{" "}
        <Button
          className="font-semibold text-foreground underline underline-offset-4"
          onClick={() => setAttempt((count) => count + 1)}
        >
          Try again
        </Button>
      </Note>,
    );
  if (!load.stored) return runOnly(<Note>{runResultsCopy.none}</Note>);

  const started = new Date(load.stored.start);
  const clock = Number.isNaN(started.getTime())
    ? undefined
    : `${String(started.getHours()).padStart(2, "0")}:${String(started.getMinutes()).padStart(2, "0")}`;
  return (
    <ResultsBody
      runId={runId}
      title={title}
      when={[formatShortDate(run.date), clock].filter(Boolean).join(" · ")}
      date={run.date}
      distanceKm={run.distanceKm}
      details={load.stored.details}
      age={settings.age}
      actions={actions}
      notes={run.notes}
      back={back}
    />
  );
}

/** Where a run's page goes back to: the page that opened it. */
type Back = { runId: string; from?: RunResultsFrom; date?: string };

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 rounded-lg border border-dashed border-border-strong bg-card p-[18px] text-muted-foreground">
      {children}
    </p>
  );
}

function Message({ back, children }: { back: Back; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-4">
      <BackLink {...back} />
      <Note>{children}</Note>
    </section>
  );
}

/** A run whose details aren't shown: its date, name, actions and notes. */
function RunOnly({
  back,
  when,
  title,
  facts,
  actions,
  notes,
  children,
}: {
  back: Back;
  when: string;
  title: string;
  facts: ReactNode;
  actions: ReactNode;
  notes: string | undefined;
  children: ReactNode;
}) {
  return (
    <section
      // Run figures are health data: feedback never captures them.
      data-feedback-private
      data-feedback-redact
      className="grid grid-cols-1 gap-6"
    >
      <header className="grid grid-cols-1 gap-3 border-b-4 border-session-run pb-6">
        <BackLink {...back} />
        <p
          className={cn(
            "m-0 text-[13px] font-semibold text-muted-foreground",
            mono,
          )}
        >
          {when}
        </p>
        <h1 className="m-0 text-[30px] leading-none font-bold tracking-tight md:text-[52px]">
          {title}
        </h1>
        {facts}
        <div className="pt-2">{actions}</div>
      </header>
      {notes ? <p className="m-0 max-w-prose wrap-anywhere">{notes}</p> : null}
      {children}
    </section>
  );
}

const backClass =
  "flex w-fit items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground";

function BackLink({ runId, from, date }: Back) {
  const { today } = useAccount();
  const search = date ? dateSearch(date, today) : {};
  const content = (label: string) => (
    <>
      <Icon name="back" className="size-4" />
      {label}
    </>
  );
  if (from === "progress")
    return (
      <Link to="/progress" search={{ view: "runs" }} className={backClass}>
        {content("Progress")}
      </Link>
    );
  if (from === "week")
    return (
      <Link to="/" search={search} className={backClass}>
        {content("Week")}
      </Link>
    );
  return (
    <Link
      to="/history"
      search={search}
      hash={`result-${runId}`}
      className={backClass}
    >
      {content("History")}
    </Link>
  );
}

/** Goes back to the page that opened the run, in place of its page. */
function useLeave({ runId, from, date }: Back) {
  const navigate = useNavigate();
  const { today } = useAccount();
  const search = date ? dateSearch(date, today) : {};
  return () => {
    if (from === "progress")
      void navigate({
        to: "/progress",
        search: { view: "runs" },
        replace: true,
      });
    else if (from === "week") void navigate({ to: "/", search, replace: true });
    else
      void navigate({
        to: "/history",
        search,
        hash: `result-${runId}`,
        replace: true,
      });
  };
}

/** Editing the run, and removing it, which goes back to the page that opened it. */
function RunActions({
  record,
  back,
}: {
  record: RecordEntry & { data: Extract<Entity, { kind: "run" }> };
  back: Back;
}) {
  const { sync, settings } = useAccount();
  const leave = useLeave(back);
  const { label, approval } = runNames(
    sync.records,
    runSessions(settings, sync.records),
    record.id,
  );
  const actionClass = "min-h-10 rounded-lg px-4 text-sm";
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        appearance="outline"
        className={actionClass}
        render={
          <Link
            to="/run"
            search={{
              runId: record.id,
              from: "results",
              resultsFrom: back.from,
            }}
            // Going back from the edit returns to this entry.
            state={{ fitnessEditAfterResults: true }}
            aria-label={`Edit ${label}`}
          />
        }
      >
        <Icon name="pencil" size={16} />
        Edit run
      </Button>
      <ConfirmButton
        appearance="outline"
        className={cn(actionClass, "text-destructive")}
        aria-label={`Remove ${label}`}
        question={{
          title: "Remove run?",
          description: `Remove the ${label}?`,
          confirm: "Remove",
        }}
        // Its time and distance tell runs on the same day apart.
        agentConfirm={`Removes the ${approval}`}
        target={seenTarget(record)}
        onConfirm={(source) => {
          if (removeSeen(sync, record)) leave();
          else if (source === "agent")
            throw new Error(
              "The change didn't save. The save status at the top of the page shows why.",
            );
        }}
      >
        Remove
      </ConfirmButton>
    </div>
  );
}

/** The page while its details load, in the page's own layout. */
export function RunResultsSkeleton() {
  return (
    <section data-skeleton aria-busy="true" className="grid grid-cols-1 gap-6">
      <span className="sr-only">Loading run details</span>
      <Skeleton className="h-5 w-24" />
      <div className="grid grid-cols-1 gap-4 border-b-4 border-border pb-6">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-10 w-64 max-w-full md:h-[52px]" />
        <div className="flex gap-8">
          <Skeleton className="h-12 w-24" />
          <Skeleton className="h-12 w-24" />
          <Skeleton className="h-12 w-24" />
        </div>
      </div>
      <Skeleton className="h-[420px] w-full rounded-2xl" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </section>
  );
}

function ResultsBody({
  runId,
  title,
  when,
  date,
  distanceKm,
  details,
  age,
  actions,
  notes,
  back,
}: {
  runId: string;
  title: string;
  when: string;
  date: string;
  distanceKm: number;
  details: RunDetails;
  age: number | null | undefined;
  actions: ReactNode;
  notes: string | undefined;
  back: Back;
}) {
  const track = useMemo(() => runTrack(details), [details]);
  const range = useMemo(() => (track ? paceColourRange(track) : null), [track]);
  const splits = useMemo(() => splitRows(details), [details]);
  const steps = useMemo(() => stepRows(details), [details]);
  const zones = useMemo(() => heartRateZones(details, age), [details, age]);
  return (
    <article
      // Run figures are health data: feedback never captures them.
      data-feedback-private
      data-feedback-redact
      className="grid grid-cols-1 gap-8 motion-safe:animate-open motion-reduce:animate-fade-in"
    >
      <header className="grid grid-cols-1 gap-3 border-b-4 border-session-run pb-6">
        <BackLink {...back} />
        <p
          className={cn(
            "m-0 text-[13px] font-semibold text-muted-foreground",
            mono,
          )}
        >
          {when}
        </p>
        <div className="flex items-center gap-3 md:gap-4">
          <h1 className="m-0 text-[30px] leading-none font-bold tracking-tight md:text-[52px]">
            {title}
          </h1>
          <StatusCircle
            state="done"
            size={24}
            surface="page"
            label={`${formatShortDate(date)}, ${title}, done`}
          />
        </div>
        <HeaderFacts
          details={details}
          movingSeconds={details.movingSeconds}
          distanceKm={distanceKm}
        />
        <div className="pt-2">{actions}</div>
      </header>
      {notes ? <p className="m-0 max-w-prose wrap-anywhere">{notes}</p> : null}
      {track ? (
        <section
          aria-labelledby={`${runId}-charts`}
          className="grid grid-cols-1 gap-2"
        >
          <h2 id={`${runId}-charts`} className="sr-only">
            {runResultsCopy.paceAndHeartRate}
          </h2>
          <Charts
            details={details}
            track={track}
            distanceKm={distanceKm}
            age={age}
          />
          <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Icon name="info" className="size-3.5" />
            {runResultsCopy.scrubHint}
          </p>
        </section>
      ) : null}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        {steps.length ? (
          <section aria-labelledby={`${runId}-steps`}>
            <h2 id={`${runId}-steps`} className="sr-only">
              {runResultsCopy.steps}
            </h2>
            <Steps rows={steps} />
          </section>
        ) : null}
        <div className={cn("grid gap-6", !steps.length && "lg:col-span-2")}>
          {splits.length ? (
            <section aria-labelledby={`${runId}-splits`}>
              <h2 id={`${runId}-splits`} className="sr-only">
                {runResultsCopy.splits}
              </h2>
              <Splits rows={splits} range={range} />
            </section>
          ) : null}
          {zones || !age ? (
            <section aria-labelledby={`${runId}-zones`}>
              <h2 id={`${runId}-zones`} className="sr-only">
                {runResultsCopy.zones}
              </h2>
              <Zones zones={zones} needsAge={!age} />
            </section>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/**
 * The run's distance, moving time and pace, then the other figures its
 * details have. Without details, the run's own time stands in.
 */
function HeaderFacts({
  details,
  movingSeconds,
  distanceKm,
}: {
  details?: RunDetails;
  movingSeconds: number;
  distanceKm: number;
}) {
  const pace = distanceKm > 0 ? movingSeconds / distanceKm : undefined;
  const big = [
    {
      icon: "route" as const,
      value: kmText(distanceKm),
      unit: "km",
      label: `${runResultsCopy.distance} ${kmText(distanceKm)} kilometres`,
    },
    {
      icon: "timer" as const,
      value: formatRunClock(movingSeconds),
      unit: "moving",
      label: `${runResultsCopy.movingTime} ${formatRunClock(movingSeconds)}`,
    },
    ...(pace
      ? [
          {
            icon: "gauge" as const,
            value: runPace(Math.round(pace)),
            unit: "/km",
            label: `${runResultsCopy.averagePace} ${paceText(pace).replace(" /km", " a kilometre")}`,
          },
        ]
      : []),
  ];
  const more = (
    details
      ? [
          details.heartRate && {
            icon: "heart" as const,
            text: `${details.heartRate.average}`,
            label: `Average heart rate ${details.heartRate.average} bpm`,
          },
          details.ascentMetres !== undefined && {
            icon: "mountain" as const,
            text: `${Math.round(details.ascentMetres)} m`,
            label: `Climbed ${Math.round(details.ascentMetres)} metres`,
          },
          details.energyKcal !== undefined && {
            icon: "flame" as const,
            text: `${Math.round(details.energyKcal)}`,
            label: `${Math.round(details.energyKcal)} kilocalories`,
          },
          details.weather && {
            icon: "cloud" as const,
            text: `${Math.round(details.weather.celsius)}°`,
            label: [
              details.weather.condition,
              `${Math.round(details.weather.celsius)} degrees`,
              details.weather.humidityPercent === undefined
                ? undefined
                : `${Math.round(details.weather.humidityPercent)}% humidity`,
            ]
              .filter(Boolean)
              .join(", "),
          },
          details.effort !== undefined && {
            icon: "effort" as const,
            text: `${Math.round(details.effort)}/10`,
            label: runResultsCopy.effort(Math.round(details.effort)),
          },
        ]
      : []
  ).filter((fact) => !!fact);
  return (
    <div className="mt-3 flex flex-wrap items-end gap-x-10 gap-y-4">
      <dl className="m-0 grid grid-cols-3 gap-3 md:flex md:gap-10">
        {big.map((fact) => (
          <div key={fact.unit} role="group" aria-label={fact.label}>
            <dd
              aria-hidden="true"
              className={cn(
                "m-0 text-[26px] leading-none font-semibold tracking-tight md:text-[34px]",
                mono,
              )}
            >
              {fact.value}
            </dd>
            <dt
              aria-hidden="true"
              className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold tracking-[.14em] text-muted-foreground uppercase"
            >
              {fact.icon === "gauge" ? (
                <Glyph name="gauge" />
              ) : (
                <Icon name={fact.icon} className="size-3.5" />
              )}
              {fact.unit}
            </dt>
          </div>
        ))}
      </dl>
      {more.length ? (
        <>
          <span className="mb-1 hidden h-10 w-px bg-border md:block" />
          <ul className="m-0 mb-1 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-muted-foreground">
            {more.map((fact) => (
              <li
                key={fact.icon}
                aria-label={fact.label}
                className={cn("flex items-center gap-1.5", mono)}
              >
                <Glyph name={fact.icon} />
                <span aria-hidden="true">{fact.text}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** The scale one chart draws on, with the guides it labels. */
type Scale = { low: number; high: number; ticks: number[] };

function roundScale(values: number[], step: number, pad = 0): Scale {
  const low = Math.floor((Math.min(...values) - pad) / step) * step;
  const high = Math.ceil((Math.max(...values) + pad) / step) * step;
  const ticks: number[] = [];
  for (let value = low + step; value < high; value += step) ticks.push(value);
  return { low, high: high > low ? high : low + step, ticks };
}

function Charts({
  details,
  track,
  distanceKm,
  age,
}: {
  details: RunDetails;
  track: RunTrack;
  distanceKm: number;
  age: number | null | undefined;
}) {
  const id = useId().replace(/:/g, "");
  const [ref, width] = useWidth<HTMLDivElement>(900);
  const [layout, setLayout] = useState<Layout>("both");
  const [selected, setSelected] = useState<number | null>(null);
  const narrow = width < 560;
  const left = narrow ? 34 : 46;
  const right = narrow ? 34 : 46;
  const plot = Math.max(120, width - left - right);
  const end = track.end || 1;
  const X = (x: number) => (x / end) * plot;
  const points = track.points;
  const bands = useMemo(
    () => runStepBands(details, track.axis),
    [details, track.axis],
  );
  const maxHeartRate = estimatedMaxHeartRate(age);
  const zoneStarts = maxHeartRate
    ? heartRateZoneStarts.map((share) => Math.round(maxHeartRate * share))
    : null;
  const has = (measure: keyof RunTrackPoint) =>
    points.filter((point) => point[measure] !== undefined).length >= 2;
  const hasPace = has("pace");
  const hasHeartRate = has("hr");
  const hasCadence = has("cad");
  const hasElevation = has("el");
  const current = selected === null ? null : (points[selected] ?? null);

  const summary = (measure: RunSeriesMeasure) => {
    const series = runSeries(details, measure);
    return series ? seriesSummary(details, measure, series, distanceKm) : "";
  };

  function pick(clientX: number, element: HTMLElement) {
    const box = element.getBoundingClientRect();
    const x = ((clientX - box.left - left) / plot) * end;
    let best = 0;
    for (let index = 1; index < points.length; index++)
      if (Math.abs(points[index]!.x - x) < Math.abs(points[best]!.x - x))
        best = index;
    setSelected(best);
  }
  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.buttons)
      pick(event.clientX, event.currentTarget);
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    const from = selected ?? -1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? Math.min(last, from + 1)
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? Math.max(0, from - 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : undefined;
    if (event.key === "Escape") {
      setSelected(null);
      return;
    }
    if (next === undefined) return;
    event.preventDefault();
    setSelected(next);
  };

  const readout = current
    ? readoutAt(current, track, zoneStarts)
    : totals(details, distanceKm, track);
  const plots: { key: string; node: ReactNode }[] = [];
  const paceChart = hasPace
    ? {
        key: "pace",
        node: (
          <SeriesChart
            id={`${id}p`}
            heading={runResultsCopy.pace}
            keys={[
              <Key key="p" kind="pace" label={runResultsCopy.paceKey} />,
              hasElevation ? (
                <Key
                  key="e"
                  kind="elevation"
                  label={runResultsCopy.elevation}
                />
              ) : null,
            ]}
            label={summary("pace")}
            height={narrow ? 160 : 220}
            width={width}
            left={left}
            plot={plot}
            X={X}
            points={points}
            current={current}
            bands={bands}
            pace={{ average: seriesAverage(details, "pace", distanceKm) }}
            elevation={hasElevation ? "right" : undefined}
            narrow={narrow}
          />
        ),
      }
    : null;
  const heartChart = hasHeartRate
    ? {
        key: "heartRate",
        node: (
          <SeriesChart
            id={`${id}h`}
            heading={runResultsCopy.heartRate}
            keys={[
              <Key
                key="h"
                kind="heartRate"
                label={runResultsCopy.heartRateKey(maxHeartRate)}
              />,
              hasElevation ? (
                <Key
                  key="e"
                  kind="elevation"
                  label={runResultsCopy.elevation}
                />
              ) : null,
            ]}
            label={summary("heartRate")}
            height={narrow ? 130 : 170}
            width={width}
            left={left}
            plot={plot}
            X={X}
            points={points}
            current={current}
            heartRate={{ average: details.heartRate?.average, zoneStarts }}
            elevation={hasElevation ? "right" : undefined}
            narrow={narrow}
          />
        ),
      }
    : null;
  if (layout === "both" && paceChart && heartChart)
    plots.push({
      key: "both",
      node: (
        <SeriesChart
          id={`${id}b`}
          heading={runResultsCopy.paceAndHeartRate}
          keys={[
            <Key key="p" kind="pace" label={runResultsCopy.bothPaceKey} />,
            <Key
              key="h"
              kind="heartRate"
              label={runResultsCopy.bothHeartRateKey}
            />,
            hasElevation ? (
              <Key key="e" kind="elevation" label={runResultsCopy.elevation} />
            ) : null,
          ]}
          label={`${summary("pace")}. ${summary("heartRate")}`}
          height={narrow ? 210 : 290}
          width={width}
          left={left}
          plot={plot}
          X={X}
          points={points}
          current={current}
          bands={bands}
          pace={{ average: seriesAverage(details, "pace", distanceKm) }}
          heartRate={{
            average: details.heartRate?.average,
            zoneStarts,
            overlay: true,
          }}
          elevation={hasElevation ? "inline" : undefined}
          narrow={narrow}
        />
      ),
    });
  else {
    const order =
      layout === "heartRate"
        ? [heartChart, paceChart]
        : [paceChart, heartChart];
    for (const chart of order) if (chart) plots.push(chart);
  }
  if (hasCadence)
    plots.push({
      key: "cadence",
      node: (
        <SeriesChart
          id={`${id}c`}
          heading={runResultsCopy.cadence}
          keys={[
            <Key key="c" kind="cadence" label={runResultsCopy.cadenceKey} />,
          ]}
          label={summary("cadence")}
          height={narrow ? 80 : 100}
          width={width}
          left={left}
          plot={plot}
          X={X}
          points={points}
          current={current}
          cadence={{ average: details.cadence }}
          narrow={narrow}
        />
      ),
    });

  return (
    <div className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-3 md:p-5">
      <dl
        aria-live="polite"
        className="m-0 grid grid-cols-3 gap-x-3 gap-y-2 rounded-xl bg-muted/70 p-2.5 md:grid-cols-6 md:gap-4 md:px-4 md:py-3"
      >
        {readout.map((cell) => (
          <div key={cell.label} className="min-w-0">
            <dt className={smallCaps}>{cell.label}</dt>
            <dd
              className={cn(
                "m-0 mt-0.5 flex items-center gap-1.5 text-[17px] leading-tight font-semibold whitespace-nowrap md:text-xl",
                mono,
              )}
            >
              {cell.zone ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    zoneBackgrounds[cell.zone - 1],
                  )}
                />
              ) : null}
              {cell.value}
              {cell.unit ? <span className={units}>{cell.unit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {hasPace && hasHeartRate ? (
        <div
          role="radiogroup"
          aria-label={runResultsCopy.chartLayout}
          className="inline-flex w-fit rounded-lg bg-muted p-0.5 text-[13px] font-semibold"
          onKeyDown={(event) => {
            const step =
              event.key === "ArrowRight" || event.key === "ArrowDown"
                ? 1
                : event.key === "ArrowLeft" || event.key === "ArrowUp"
                  ? -1
                  : 0;
            if (!step) return;
            event.preventDefault();
            const at = layouts.indexOf(layout);
            const next =
              layouts[(at + step + layouts.length) % layouts.length]!;
            setLayout(next);
            const radios =
              event.currentTarget.querySelectorAll<HTMLElement>(
                '[role="radio"]',
              );
            radios[layouts.indexOf(next)]?.focus();
          }}
        >
          {layouts.map((value) => (
            <Button
              key={value}
              role="radio"
              aria-checked={layout === value}
              tabIndex={layout === value ? 0 : -1}
              onClick={() => setLayout(value)}
              className={cn(
                "rounded-md px-3 py-1 transition duration-200 ease-[cubic-bezier(.34,1.56,.64,1)] motion-safe:active:scale-95",
                layout === value
                  ? "bg-volt text-volt-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {runResultsCopy.layouts[value]}
            </Button>
          ))}
        </div>
      ) : null}
      <div ref={ref} className="relative grid grid-cols-1 gap-4 md:gap-6">
        {plots.map((chart) => (
          <div key={chart.key}>{chart.node}</div>
        ))}
        <Axis
          track={track}
          width={width}
          left={left}
          plot={plot}
          X={X}
          narrow={narrow}
        />
        {/* The scrubber lies over the charts, so their summaries stay outside the slider. */}
        <div
          role="slider"
          tabIndex={0}
          aria-label={runResultsCopy.selectedAt}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, points.length - 1)}
          aria-valuenow={selected ?? 0}
          aria-valuetext={readout
            .map(
              (cell) =>
                `${cell.label} ${cell.value}${cell.unit ? ` ${cell.unit}` : ""}`,
            )
            .join(", ")}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            pick(event.clientX, event.currentTarget);
          }}
          onPointerMove={onPointer}
          onKeyDown={onKey}
          className="absolute inset-0 cursor-crosshair touch-none rounded-lg select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        />
      </div>
    </div>
  );
}

/** The chart layouts, in the order the layout control shows them. */
const layouts = ["pace", "heartRate", "both"] as const;

type Cell = { label: string; value: string; unit?: string; zone?: number };

function readoutAt(
  point: RunTrackPoint,
  track: RunTrack,
  zoneStarts: number[] | null,
): Cell[] {
  return [
    track.axis === "distance"
      ? { label: runResultsCopy.distance, value: kmText(point.x), unit: "km" }
      : // On a time axis the moving time reads to the second; the time cell that follows is left out.
        { label: runResultsCopy.time, value: formatRunClock(point.t) },
    { label: runResultsCopy.time, value: formatRunClock(point.t) },
    {
      label: runResultsCopy.pace,
      value: point.pace ? runPace(Math.round(point.pace)) : "–",
      unit: "/km",
    },
    {
      label: runResultsCopy.heartRate,
      value: point.hr ? `${point.hr}` : "–",
      unit: "bpm",
      ...(point.hr && zoneStarts
        ? { zone: heartRateZoneOf(point.hr, zoneStarts) }
        : {}),
    },
    {
      label: runResultsCopy.elevation,
      value: point.el === undefined ? "–" : `${Math.round(point.el)}`,
      unit: "m",
    },
    {
      label: runResultsCopy.cadence,
      value: point.cad === undefined ? "–" : `${point.cad}`,
      unit: "spm",
    },
  ].filter((_, index) => !(index === 1 && track.axis === "time"));
}

function totals(
  details: RunDetails,
  distanceKm: number,
  track: RunTrack,
): Cell[] {
  const pace = seriesAverage(details, "pace", distanceKm);
  return [
    { label: runResultsCopy.distance, value: kmText(distanceKm), unit: "km" },
    {
      label: runResultsCopy.time,
      value: formatRunClock(details.movingSeconds),
    },
    {
      label: runResultsCopy.pace,
      value: pace ? runPace(Math.round(pace)) : "–",
      unit: "/km",
    },
    {
      label: runResultsCopy.heartRate,
      value: details.heartRate ? `${details.heartRate.average}` : "–",
      unit: "bpm",
    },
    {
      label: runResultsCopy.climb,
      value:
        details.ascentMetres === undefined
          ? "–"
          : `${Math.round(details.ascentMetres)}`,
      unit: "m",
    },
    {
      label: runResultsCopy.cadence,
      value: details.cadence === undefined ? "–" : `${details.cadence}`,
      unit: "spm",
    },
  ].filter(() => track.points.length > 0);
}

function Key({
  kind,
  label,
}: {
  kind: "pace" | "heartRate" | "elevation" | "cadence";
  label: string;
}) {
  return (
    <span className="flex items-center gap-1.5">
      <i
        aria-hidden="true"
        className={cn(
          "h-2.5 w-3.5 rounded-[3px]",
          kind === "pace" && "border-t-2 border-session-run bg-session-run/25",
          kind === "heartRate" &&
            "h-0.5 rounded-full bg-[linear-gradient(90deg,var(--run-easy),var(--run-tempo),var(--run-fast))]",
          kind === "elevation" && "bg-muted-foreground/30",
          kind === "cadence" &&
            "border-t-2 border-session-other bg-session-other/25",
        )}
      />
      {label}
    </span>
  );
}

const linePath = (xy: [number, number][]) =>
  xy.length
    ? `M${xy.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`
    : "";
const areaPath = (xy: [number, number][], base: number) =>
  xy.length
    ? `M${xy[0]![0].toFixed(1)} ${base}L${xy.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}L${xy.at(-1)![0].toFixed(1)} ${base}Z`
    : "";

function SeriesChart({
  id,
  heading,
  keys,
  label,
  height,
  width,
  left,
  plot,
  X,
  points,
  current,
  bands,
  pace,
  heartRate,
  cadence,
  elevation,
  narrow,
}: {
  id: string;
  heading: string;
  keys: ReactNode[];
  label: string;
  height: number;
  width: number;
  left: number;
  plot: number;
  X: (x: number) => number;
  points: RunTrackPoint[];
  current: RunTrackPoint | null;
  bands?: RunStepBand[];
  pace?: { average: number | undefined };
  heartRate?: {
    average: number | undefined;
    zoneStarts: number[] | null;
    overlay?: boolean;
  };
  cadence?: { average: number | undefined };
  elevation?: "right" | "inline";
  narrow: boolean;
}) {
  const h = height;
  const font = narrow ? 10 : 11;
  const guides: number[] = [];
  const layers: ReactNode[] = [];
  const defs: ReactNode[] = [];
  const dots: ReactNode[] = [];
  const marks: ReactNode[] = [];

  const pill = (y: number, text: string, side: "left" | "right") => {
    const w = left - 4;
    const x = side === "left" ? -(left - 3) : plot + 3;
    return (
      <g key={`pill-${side}-${text}`}>
        <rect
          x={x}
          y={y - 8}
          width={w}
          height={16}
          rx={4}
          className="fill-foreground"
        />
        <text
          x={x + w / 2}
          y={y + 3.5}
          textAnchor="middle"
          fontSize={font - 0.5}
          fontWeight={600}
          className="fill-background font-mono"
        >
          {text}
        </text>
      </g>
    );
  };
  const dot = (key: string, x: number, y: number, fill: string, r = 5) => (
    <circle
      key={key}
      cx={x}
      cy={y}
      r={r}
      fill={fill}
      strokeWidth={2.5}
      className="stroke-card"
    />
  );
  const sx = current ? X(current.x) : 0;

  if (elevation) {
    const values = points.flatMap((point) =>
      point.el === undefined ? [] : [point.el],
    );
    const low = Math.min(...values);
    const high = Math.max(...values);
    const EY = (value: number) =>
      h - 2 - ((value - low) / (high - low || 1)) * (h * 0.36);
    const xy = points.flatMap((point): [number, number][] =>
      point.el === undefined ? [] : [[X(point.x), EY(point.el)]],
    );
    defs.push(
      <linearGradient key="eg" id={`${id}-eg`} x1="0" x2="0" y1="0" y2="1">
        <stop
          offset="0"
          stopColor="var(--muted-foreground)"
          stopOpacity={0.18}
        />
        <stop
          offset="1"
          stopColor="var(--muted-foreground)"
          stopOpacity={0.06}
        />
      </linearGradient>,
    );
    layers.push(
      <path key="ea" d={areaPath(xy, h)} fill={`url(#${id}-eg)`} />,
      <path
        key="el"
        d={linePath(xy)}
        fill="none"
        strokeWidth={1.25}
        className="stroke-muted-foreground/30"
      />,
    );
    marks.push(
      elevation === "right" ? (
        <g
          key="em"
          className="fill-muted-foreground/70 font-mono"
          fontSize={font - 1}
        >
          {Math.round(high) === Math.round(low) ? (
            <text x={plot + 7} y={EY(low) - 0.5}>{`${Math.round(low)} m`}</text>
          ) : (
            <>
              <text
                x={plot + 7}
                y={EY(high) + 3.5}
              >{`${Math.round(high)} m`}</text>
              <text
                x={plot + 7}
                y={EY(low) - 0.5}
              >{`${Math.round(low)} m`}</text>
            </>
          )}
        </g>
      ) : (
        <text
          key="em"
          x={6}
          y={h - 7}
          fontSize={font - 1}
          className="fill-muted-foreground font-mono"
        >
          {runResultsCopy.elevationRange(Math.round(low), Math.round(high))}
        </text>
      ),
    );
    if (current?.el !== undefined)
      dots.push(dot("ed", sx, EY(current.el), "var(--muted-foreground)", 3.5));
  }

  if (pace) {
    // Target bounds count, so a band shows even when the run missed it.
    const values = [
      ...points.flatMap((point) =>
        point.pace === undefined ? [] : [point.pace],
      ),
      ...(bands ?? []).flatMap((band) =>
        band.pace ? [band.pace.fast, band.pace.slow] : [],
      ),
    ];
    // Gridlines 1, 2, 5 or 10 minutes apart, so their labels stay at least 18 px apart.
    const span = Math.max(...values) - Math.min(...values) + 20;
    const paceStep =
      [60, 120, 300, 600].find((step) => (step / span) * (h - 8) >= 18) ?? 600;
    const scale = roundScale(values, paceStep, 10);
    const PY = (value: number) =>
      ((Math.min(scale.high, Math.max(scale.low, value)) - scale.low) /
        (scale.high - scale.low)) *
        (h - 8) +
      4;
    const xy = points.flatMap((point): [number, number][] =>
      point.pace === undefined ? [] : [[X(point.x), PY(point.pace)]],
    );
    defs.push(
      <linearGradient key="pg" id={`${id}-pg`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="var(--session-run)" stopOpacity={0.26} />
        <stop offset="1" stopColor="var(--session-run)" stopOpacity={0.02} />
      </linearGradient>,
    );
    for (const band of bands ?? []) {
      if (!band.pace) continue;
      const x0 = X(band.from);
      const x1 = X(band.to);
      layers.push(
        <g key={`band-${band.index}`}>
          <rect
            x={x0}
            y={0}
            width={Math.max(0, x1 - x0)}
            height={h}
            fill="var(--session-run)"
            fillOpacity={0.06}
          />
          <rect
            x={x0}
            y={PY(band.pace.fast)}
            width={Math.max(0, x1 - x0)}
            height={Math.max(0, PY(band.pace.slow) - PY(band.pace.fast))}
            fill="var(--session-run)"
            fillOpacity={0.14}
          />
          {band.label && x1 - x0 > 40 ? (
            <text
              x={(x0 + x1) / 2}
              y={13}
              textAnchor="middle"
              fontSize={font - 1}
              fontWeight={700}
              letterSpacing={1}
              className="fill-muted-foreground uppercase"
            >
              {band.label.toUpperCase()}
            </text>
          ) : null}
        </g>,
      );
    }
    const averageY = pace.average === undefined ? undefined : PY(pace.average);
    for (const tick of scale.ticks) {
      layers.push(
        <line
          key={`pt-${tick}`}
          x1={0}
          x2={plot}
          y1={PY(tick)}
          y2={PY(tick)}
          strokeWidth={1}
          className="stroke-border"
        />,
      );
      if (averageY === undefined || Math.abs(PY(tick) - averageY) >= 13)
        marks.push(
          <text
            key={`pl-${tick}`}
            x={-7}
            y={PY(tick) + 3.5}
            textAnchor="end"
            fontSize={font}
            className="fill-muted-foreground font-mono"
          >
            {runPace(tick)}
          </text>,
        );
    }
    layers.push(
      <path key="pa" d={areaPath(xy, h)} fill={`url(#${id}-pg)`} />,
      <path
        key="pl"
        d={linePath(xy)}
        fill="none"
        stroke="var(--session-run)"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />,
    );
    if (averageY !== undefined && pace.average !== undefined) {
      guides.push(averageY);
      marks.push(
        <line
          key="pav"
          x1={0}
          x2={plot}
          y1={averageY}
          y2={averageY}
          strokeWidth={1}
          strokeDasharray="4 3"
          className="stroke-foreground/45"
        />,
        pill(averageY, runPace(Math.round(pace.average)), "left"),
      );
    }
    if (current?.pace !== undefined)
      dots.push(dot("pd", sx, PY(current.pace), "var(--session-run)"));
  }

  if (heartRate) {
    const values = points.flatMap((point) =>
      point.hr === undefined ? [] : [point.hr],
    );
    const scale = roundScale(values, 10, 5);
    const HY = (value: number) =>
      h - ((value - scale.low) / (scale.high - scale.low)) * (h - 6);
    const xy = points.flatMap((point): [number, number][] =>
      point.hr === undefined ? [] : [[X(point.x), HY(point.hr)]],
    );
    const starts = heartRate.zoneStarts;
    const colourOf = (bpm: number) =>
      starts
        ? zoneColours[heartRateZoneOf(bpm, starts) - 1]!
        : "var(--foreground)";
    // Stops change colour halfway between points in different zones.
    const withHr = points.filter((point) => point.hr !== undefined);
    const stops = withHr.flatMap((point, index) => {
      const colour = colourOf(point.hr!);
      const from = index
        ? (X(withHr[index - 1]!.x) + X(point.x)) / 2 / plot
        : 0;
      const to =
        index < withHr.length - 1
          ? (X(point.x) + X(withHr[index + 1]!.x)) / 2 / plot
          : 1;
      return [
        <stop
          key={`a${index}`}
          offset={Math.max(0, from)}
          stopColor={colour}
        />,
        <stop key={`b${index}`} offset={Math.min(1, to)} stopColor={colour} />,
      ];
    });
    defs.push(
      <linearGradient
        key="hl"
        id={`${id}-hl`}
        gradientUnits="userSpaceOnUse"
        x1={0}
        x2={plot}
        y1={0}
        y2={0}
      >
        {stops}
      </linearGradient>,
    );
    const ticks = starts
      ? starts.slice(1).filter((bpm) => bpm > scale.low && bpm < scale.high)
      : scale.ticks;
    const averageY =
      heartRate.average === undefined ? undefined : HY(heartRate.average);
    for (const tick of ticks) {
      if (!heartRate.overlay)
        layers.push(
          <line
            key={`ht-${tick}`}
            x1={0}
            x2={plot}
            y1={HY(tick)}
            y2={HY(tick)}
            strokeWidth={1}
            className="stroke-border"
          />,
        );
      if (
        heartRate.overlay ||
        averageY === undefined ||
        Math.abs(HY(tick) - averageY) >= 13
      )
        marks.push(
          <text
            key={`hl-${tick}`}
            x={heartRate.overlay ? plot + 7 : -7}
            y={HY(tick) + 3.5}
            textAnchor={heartRate.overlay ? "start" : "end"}
            fontSize={font}
            className="fill-muted-foreground font-mono"
          >
            {tick}
          </text>,
        );
    }
    if (!heartRate.overlay) {
      defs.push(
        <linearGradient
          key="ha"
          id={`${id}-ha`}
          gradientUnits="userSpaceOnUse"
          x1={0}
          x2={plot}
          y1={0}
          y2={0}
        >
          {withHr.flatMap((point, index) => {
            const colour = colourOf(point.hr!);
            const from = index
              ? (X(withHr[index - 1]!.x) + X(point.x)) / 2 / plot
              : 0;
            const to =
              index < withHr.length - 1
                ? (X(point.x) + X(withHr[index + 1]!.x)) / 2 / plot
                : 1;
            return [
              <stop
                key={`a${index}`}
                offset={Math.max(0, from)}
                stopColor={colour}
                stopOpacity={0.2}
              />,
              <stop
                key={`b${index}`}
                offset={Math.min(1, to)}
                stopColor={colour}
                stopOpacity={0.2}
              />,
            ];
          })}
        </linearGradient>,
      );
      layers.push(
        <path key="ha" d={areaPath(xy, h)} fill={`url(#${id}-ha)`} />,
      );
    }
    layers.push(
      <path
        key="hline"
        d={linePath(xy)}
        fill="none"
        stroke={`url(#${id}-hl)`}
        strokeWidth={heartRate.overlay ? 2.25 : 2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />,
    );
    if (averageY !== undefined && heartRate.average !== undefined)
      marks.push(
        heartRate.overlay ? (
          <line
            key="hav"
            x1={plot - 10}
            x2={plot}
            y1={averageY}
            y2={averageY}
            strokeWidth={1.5}
            className="stroke-foreground/60"
          />
        ) : (
          <line
            key="hav"
            x1={0}
            x2={plot}
            y1={averageY}
            y2={averageY}
            strokeWidth={1}
            strokeDasharray="4 3"
            className="stroke-foreground/45"
          />
        ),
        pill(
          averageY,
          `${heartRate.average}`,
          heartRate.overlay ? "right" : "left",
        ),
      );
    if (current?.hr !== undefined)
      dots.push(dot("hd", sx, HY(current.hr), colourOf(current.hr)));
  }

  if (cadence) {
    const values = points.flatMap((point) =>
      point.cad === undefined ? [] : [point.cad],
    );
    const scale = roundScale(values, 20, 4);
    const CY = (value: number) =>
      h - ((value - scale.low) / (scale.high - scale.low)) * (h - 6);
    const xy = points.flatMap((point): [number, number][] =>
      point.cad === undefined ? [] : [[X(point.x), CY(point.cad)]],
    );
    defs.push(
      <linearGradient key="cg" id={`${id}-cg`} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="var(--session-other)" stopOpacity={0.26} />
        <stop offset="1" stopColor="var(--session-other)" stopOpacity={0} />
      </linearGradient>,
    );
    const averageY =
      cadence.average === undefined ? undefined : CY(cadence.average);
    for (const tick of scale.ticks) {
      layers.push(
        <line
          key={`ct-${tick}`}
          x1={0}
          x2={plot}
          y1={CY(tick)}
          y2={CY(tick)}
          strokeWidth={1}
          className="stroke-border"
        />,
      );
      if (averageY === undefined || Math.abs(CY(tick) - averageY) >= 13)
        marks.push(
          <text
            key={`cl-${tick}`}
            x={-7}
            y={CY(tick) + 3.5}
            textAnchor="end"
            fontSize={font}
            className="fill-muted-foreground font-mono"
          >
            {tick}
          </text>,
        );
    }
    layers.push(
      <path key="ca" d={areaPath(xy, h)} fill={`url(#${id}-cg)`} />,
      <path
        key="cl"
        d={linePath(xy)}
        fill="none"
        stroke="var(--session-other)"
        strokeWidth={2}
        strokeLinejoin="round"
      />,
    );
    if (averageY !== undefined && cadence.average !== undefined)
      marks.push(
        <line
          key="cav"
          x1={0}
          x2={plot}
          y1={averageY}
          y2={averageY}
          strokeWidth={1}
          strokeDasharray="4 3"
          className="stroke-foreground/45"
        />,
        pill(averageY, `${cadence.average}`, "left"),
      );
    if (current?.cad !== undefined)
      dots.push(dot("cd", sx, CY(current.cad), "var(--session-other)"));
  }

  return (
    <div role="img" aria-label={label}>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span
          aria-hidden="true"
          className="text-[11px] font-bold tracking-[.14em] text-muted-foreground uppercase"
        >
          {heading}
        </span>
        <span
          aria-hidden="true"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
        >
          {keys}
        </span>
      </div>
      <svg
        width={width}
        height={h}
        aria-hidden="true"
        className="block overflow-visible"
      >
        <defs>{defs}</defs>
        <g transform={`translate(${left} 0)`}>
          {layers}
          {marks}
          {current ? (
            <line
              x1={sx}
              x2={sx}
              y1={0}
              y2={h}
              strokeWidth={1.25}
              className="stroke-foreground"
            />
          ) : null}
          {dots}
        </g>
      </svg>
    </div>
  );
}

function Axis({
  track,
  width,
  left,
  plot,
  X,
  narrow,
}: {
  track: RunTrack;
  width: number;
  left: number;
  plot: number;
  X: (x: number) => number;
  narrow: boolean;
}) {
  const font = narrow ? 10 : 11;
  const unit = track.axis === "distance" ? "km" : "min";
  const endFigure =
    track.axis === "distance" ? kmText(track.end) : `${Math.round(track.end)}`;
  // Mono digits are about 0.62 em wide.
  const textWidth = (text: string) => text.length * font * 0.62;
  const gap = 6;
  const steps =
    track.axis === "distance" ? [1, 2, 5, 10, 20] : [5, 10, 15, 30, 60];
  const fits = (candidate: number) =>
    X(candidate) - X(0) >= textWidth(`${Math.round(track.end)} ${unit}`) + gap;
  // Past the preset steps, the step doubles until labels fit, however long the run.
  let step = steps.find(fits) ?? steps.at(-1)!;
  while (!fits(step) && step < track.end) step *= 2;
  const ticks: number[] = [];
  for (let value = 0; value < track.end; value += step) ticks.push(value);
  // Whole marks that would touch the end figure give way; the unit sits on the last
  // mark, or on the end figure when that mark has no room for it.
  const leftOf = (value: number, text: string) =>
    value === 0 ? X(value) : X(value) - textWidth(text) / 2;
  const fit = (unitOnEnd: boolean) =>
    ticks.filter(
      (value) =>
        leftOf(value, `${value}`) + textWidth(`${value}`) + gap <=
        X(track.end) - textWidth(endFigure + (unitOnEnd ? ` ${unit}` : "")),
    );
  const marks = fit(false);
  const lastMark = marks.at(-1);
  const unitOnLast =
    lastMark !== undefined &&
    leftOf(lastMark, `${lastMark} ${unit}`) +
      textWidth(`${lastMark} ${unit}`) +
      gap <=
      X(track.end) - textWidth(endFigure) &&
    (marks.length < 2 ||
      leftOf(lastMark, `${lastMark} ${unit}`) >=
        leftOf(marks.at(-2)!, `${marks.at(-2)}`) +
          textWidth(`${marks.at(-2)}`) +
          gap);
  const labelled = unitOnLast ? marks : fit(true);
  return (
    <svg
      width={width}
      height={18}
      aria-hidden="true"
      className="-mt-2 block md:-mt-4"
    >
      <g transform={`translate(${left} 0)`}>
        <line
          x1={0}
          x2={plot}
          y1={0.5}
          y2={0.5}
          className="stroke-border-strong"
        />
        {ticks.map((value) => (
          <line
            key={value}
            x1={X(value)}
            x2={X(value)}
            y1={0}
            y2={4}
            className="stroke-border-strong"
          />
        ))}
        {labelled.map((value, index) => (
          <text
            key={value}
            x={X(value)}
            y={15}
            textAnchor={value === 0 ? "start" : "middle"}
            fontSize={font}
            className="fill-muted-foreground font-mono"
          >
            {unitOnLast && index === labelled.length - 1
              ? `${value} ${unit}`
              : value}
          </text>
        ))}
        <text
          x={plot}
          y={15}
          textAnchor="end"
          fontSize={font}
          className="fill-muted-foreground font-mono"
        >
          {unitOnLast ? endFigure : `${endFigure} ${unit}`}
        </text>
      </g>
    </svg>
  );
}

function Splits({
  rows,
  range,
}: {
  rows: ReturnType<typeof splitRows>;
  range: { slow: number; fast: number } | null;
}) {
  const colour = (pace: number) =>
    range ? paceColour(pace, range) : "var(--session-run)";
  const showElevation = rows.some((row) => row.elevationChange !== undefined);
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card px-4 py-3">
      <table className="w-full border-collapse">
        <thead className={smallCaps}>
          <tr>
            <th scope="col" className="pr-2 pb-1.5 text-left font-bold">
              Km
            </th>
            <th scope="col" className="pb-1.5 text-left font-bold">
              Pace /km
            </th>
            {showElevation ? (
              <th scope="col" className="pr-3 pb-1.5 text-right font-bold">
                Elev
              </th>
            ) : null}
            <th scope="col" className="pb-1.5 text-right font-bold">
              BPM
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-border">
              <th
                scope="row"
                className={cn(
                  "py-2 pr-2 text-left text-sm font-semibold",
                  mono,
                )}
              >
                <span aria-hidden="true">{row.label}</span>
                {/* The shared spoken label starts with the split's name, such as "Last 643 metres". */}
                <span className="sr-only">
                  {row.spoken.slice(0, row.spoken.indexOf(","))}
                </span>
              </th>
              <td className="w-full py-2 pr-3">
                <span className="grid grid-cols-[minmax(0,1fr)_4.75rem] items-center gap-2">
                  <span className="block">
                    <span
                      aria-hidden="true"
                      className="block h-3 rounded-[4px] rounded-l-sm"
                      // eslint-disable-next-line fitness/no-inline-style -- A split's bar length and pace colour come from the run, known only at runtime.
                      style={{
                        width: `${Math.max(8, row.share * 100)}%`,
                        background: row.partial
                          ? `repeating-linear-gradient(135deg, ${colour(row.pace)} 0 3px, transparent 3px 6px)`
                          : colour(row.pace),
                      }}
                    />
                  </span>
                  <span className="flex items-center gap-1">
                    <span
                      className={cn(
                        "text-sm font-semibold",
                        mono,
                        row.partial && "text-muted-foreground",
                      )}
                    >
                      {runPace(Math.round(row.pace))}
                    </span>
                    {row.fastest ? (
                      <span className="flex items-center text-foreground">
                        <Glyph name="bolt" className="size-3" />
                        <span className="sr-only">fastest split</span>
                      </span>
                    ) : null}
                  </span>
                </span>
              </td>
              {showElevation ? (
                <td
                  className={cn(
                    "py-2 pr-3 text-right text-xs whitespace-nowrap text-muted-foreground",
                    mono,
                  )}
                >
                  {row.elevationChange === undefined
                    ? "–"
                    : `${row.elevationChange >= 0 ? "+" : "−"}${Math.abs(Math.round(row.elevationChange))} m`}
                </td>
              ) : null}
              <td className="py-2 text-right">
                {row.heartRate ? (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs",
                      mono,
                    )}
                  >
                    <HeartDot bpm={row.heartRate} />
                    {row.heartRate}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">–</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A heart rate's zone dot, from the age-based zones when Settings has an age. */
function HeartDot({ bpm }: { bpm: number }) {
  const { settings } = useAccount();
  const max = estimatedMaxHeartRate(settings.age);
  if (!max) return null;
  const zone = heartRateZoneOf(
    bpm,
    heartRateZoneStarts.map((share) => Math.round(max * share)),
  );
  return (
    <i
      aria-hidden="true"
      className={cn("size-2 rounded-full", zoneBackgrounds[zone - 1])}
    />
  );
}

/**
 * The planned steps' columns: the status circle, the name, then the track and the
 * result. In a narrow card the track takes its own line under the name and
 * result; when the card is at least 32rem wide, it sits between them. The result column has a fixed width, so the
 * track is the same width on every row.
 */
const stepGrid =
  "grid grid-cols-[16px_minmax(0,1fr)_6.5rem] gap-x-3 px-4 @lg:grid-cols-[16px_minmax(0,11rem)_minmax(6rem,1fr)_6.5rem]";

/** The widest step-track tick label, such as "10:00", and the "faster →" label, in pixels at 10 px mono. */
const tickLabelWidth = 32;
const fasterLabelWidth = 56;

function Steps({ rows }: { rows: ReturnType<typeof stepRows> }) {
  const paces = rows.flatMap((row) =>
    row.pace === undefined ? [] : [row.pace],
  );
  const ranges = rows.flatMap((row) => {
    const match = row.paceRange?.match(/^(\d+):(\d+)–(\d+):(\d+)$/);
    return match
      ? [
          Number(match[1]) * 60 + Number(match[2]),
          Number(match[3]) * 60 + Number(match[4]),
        ]
      : [];
  });
  const all = [...paces, ...ranges];
  const fast = Math.floor((Math.min(...all) - 15) / 30) * 30;
  const slow = Math.ceil((Math.max(...all) + 15) / 30) * 30;
  const XP = (pace: number) =>
    ((slow - Math.min(slow, Math.max(fast, pace))) / (slow - fast || 1)) * 100;
  const scaleTicks: number[] = [];
  const tickStep = slow - fast > 240 ? 120 : 60;
  for (
    let pace = Math.ceil((fast + 20) / tickStep) * tickStep;
    pace < slow - 20;
    pace += tickStep
  )
    scaleTicks.push(pace);
  // Ticks that would touch each other or the "faster" label give way, measured on the track.
  const [trackRef, trackWidth] = useWidth<HTMLDivElement>(0);
  const shownTicks: number[] = [];
  let lastRight = -Infinity;
  for (const pace of scaleTicks) {
    const centre = (XP(pace) / 100) * trackWidth;
    const left = centre - tickLabelWidth / 2;
    if (
      trackWidth > 0 &&
      left >= lastRight + 6 &&
      centre + tickLabelWidth / 2 + 6 <= trackWidth - fasterLabelWidth
    ) {
      shownTicks.push(pace);
      lastRight = left + tickLabelWidth;
    }
  }
  return (
    <div className="@container overflow-hidden rounded-2xl border border-border bg-card pb-1">
      {all.length ? (
        <div aria-hidden="true" className={stepGrid}>
          <div
            ref={trackRef}
            className={cn(
              "relative col-span-2 col-start-2 h-4 text-[10px] text-muted-foreground @lg:col-span-1 @lg:col-start-3",
              mono,
            )}
          >
            {shownTicks.map((pace) => (
              <span
                key={pace}
                className="absolute -translate-x-1/2"
                // eslint-disable-next-line fitness/no-inline-style -- Tick positions come from the run's pace range, known only at runtime.
                style={{ left: `${XP(pace)}%` }}
              >
                {runPace(pace)}
              </span>
            ))}
            <span className="absolute right-0">{runResultsCopy.faster} →</span>
          </div>
        </div>
      ) : null}
      {/* Safari drops list semantics from a list without markers, so the role is restated. */}
      <ol role="list" className="m-0 list-none p-0">
        {rows.map((row) => {
          const range = row.paceRange?.match(/^(\d+):(\d+)–(\d+):(\d+)$/);
          const rangeFast = range
            ? Number(range[1]) * 60 + Number(range[2])
            : undefined;
          const rangeSlow = range
            ? Number(range[3]) * 60 + Number(range[4])
            : undefined;
          const tone = row.paceTarget
            ? stepPaceTones[row.paceTarget]
            : undefined;
          const spoken = [
            row.name,
            row.target,
            row.reached ? "done" : "skipped",
            row.actual,
            row.paceSpoken,
            row.reached ? undefined : row.ending.toLowerCase(),
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <li
              key={row.index}
              className={cn(stepGrid, "border-t border-border py-2.5")}
            >
              <span className="sr-only">{spoken}</span>
              <span
                aria-hidden="true"
                className="col-start-1 row-start-1 pt-0.5"
              >
                <StatusCircle
                  state={row.reached ? "done" : "skipped"}
                  size={16}
                  hidden
                />
              </span>
              <span
                aria-hidden="true"
                className="col-start-2 row-start-1 min-w-0 break-words"
              >
                <span className="block text-sm leading-tight font-semibold">
                  {row.name}
                </span>
                <span
                  className={cn(
                    "block text-[11px] text-muted-foreground",
                    mono,
                  )}
                >
                  {row.target}
                  {row.paceRange ? ` · ${row.paceRange}` : ""}
                </span>
              </span>
              <span
                aria-hidden="true"
                className="relative col-span-2 col-start-2 row-start-2 mt-1.5 block h-5 @lg:col-span-1 @lg:col-start-3 @lg:row-start-1 @lg:mt-0 @lg:self-center"
              >
                <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border-strong" />
                {rangeFast !== undefined && rangeSlow !== undefined ? (
                  <span
                    className="absolute top-0.5 bottom-0.5 rounded-[4px] bg-session-run/20 ring-1 ring-session-run/40 ring-inset"
                    // eslint-disable-next-line fitness/no-inline-style -- The target band's position comes from the plan and the run, known only at runtime.
                    style={{
                      left: `${XP(rangeSlow)}%`,
                      width: `${XP(rangeFast) - XP(rangeSlow)}%`,
                    }}
                  />
                ) : null}
                {row.pace !== undefined ? (
                  <span
                    className={cn(
                      "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
                      tone === "done"
                        ? "bg-done"
                        : tone === "missed"
                          ? "bg-missed"
                          : "bg-muted-foreground",
                    )}
                    // eslint-disable-next-line fitness/no-inline-style -- A step's pace marker position comes from the run, known only at runtime.
                    style={{ left: `${XP(row.pace)}%` }}
                  />
                ) : null}
              </span>
              <span
                aria-hidden="true"
                className="col-start-3 row-start-1 text-right @lg:col-start-4"
              >
                <span
                  className={cn(
                    "block text-sm leading-tight font-semibold",
                    mono,
                  )}
                >
                  {row.pace === undefined ? "–" : runPace(Math.round(row.pace))}
                  <span className={units}> /km</span>
                </span>
                <span
                  className={cn(
                    "block text-[11px] text-muted-foreground",
                    mono,
                  )}
                >
                  {row.actual}
                  {row.offSeconds
                    ? ` · ${row.paceTarget === "faster" ? "−" : "+"}${row.offSeconds} s`
                    : ""}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Zones({
  zones,
  needsAge,
}: {
  zones: ReturnType<typeof heartRateZones>;
  needsAge: boolean;
}) {
  if (!zones && !needsAge) return null;
  if (!zones)
    return (
      <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
        <Link
          to="/settings"
          className="font-semibold text-foreground underline underline-offset-4"
        >
          Add your age in Settings to see heart-rate zones.
        </Link>
      </div>
    );
  const shown = zones.zones.filter((zone) => zone.seconds > 0);
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div
        role="img"
        aria-label={`Time in heart-rate zones: ${zones.zones
          .map((zone) => `zone ${zone.zone} ${Math.round(zone.share * 100)}%`)
          .join(", ")}`}
        className="flex h-3 gap-0.5"
      >
        {shown.map((zone) => (
          <span
            key={zone.zone}
            className={cn("rounded-[4px]", zoneBackgrounds[zone.zone - 1])}
            // eslint-disable-next-line fitness/no-inline-style -- Each zone's share of the run is known only at runtime.
            style={{ flex: `${zone.seconds} 1 0` }}
          />
        ))}
      </div>
      <ul className="m-0 mt-2 list-none divide-y divide-border p-0">
        {[...zones.zones].reverse().map((zone) => (
          <li
            key={zone.zone}
            className="grid grid-cols-[14px_28px_1fr_auto_44px] items-center gap-2 py-1.5"
          >
            <i
              aria-hidden="true"
              className={cn(
                "size-2.5 rounded-full",
                zoneBackgrounds[zone.zone - 1],
              )}
            />
            <span className={cn("text-xs font-semibold", mono)}>
              Z{zone.zone}
            </span>
            <span className="truncate text-[13px]">
              {zone.name}{" "}
              <span className={cn("text-[11px] text-muted-foreground", mono)}>
                {zone.to ? `${zone.from}–${zone.to}` : `${zone.from}+`}
              </span>
            </span>
            <span className={cn("text-[13px] font-semibold", mono)}>
              {formatRunClock(zone.seconds)}
            </span>
            <span
              className={cn("text-right text-xs text-muted-foreground", mono)}
            >
              {Math.round(zone.share * 100)}%
            </span>
          </li>
        ))}
      </ul>
      <p className="m-0 mt-2 text-xs text-muted-foreground">
        {runResultsCopy.zonesFrom(zones.maxHeartRate)}
      </p>
    </div>
  );
}
