import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { planStateLabels } from "@bent/fitness-contracts/logbook";
import type {
  PlanState,
  RingSegment,
  SessionKind,
} from "@bent/fitness-contracts/logbook";
import { cn } from "@bent/ui/utils";
import { Hidden } from "./fields";
import { useMotionAllowed } from "./ui/motion";
import { Icon } from "./icons";
import { backLinkClass, Page, PageHeader, PageTitle } from "./ui/page";
import { Section, SectionTitle } from "./ui/section";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { TotalsRing } from "./ui/totals-ring";

/** Each state's shape, in the words the legend shows beside it. */
const shapes: [PlanState, string][] = [
  ["planned", "Empty circle"],
  ["inProgress", "Dashed circle that turns once every 8 seconds"],
  ["done", "Circle with a dot in the middle"],
  ["notRecorded", "Circle struck through"],
  ["skipped", "Circle with a bar across"],
  ["rest", "A short dash"],
];

const sessions: [SessionKind, string][] = [
  ["a", "Strength A"],
  ["b", "Strength B"],
  ["c", "Strength C"],
  ["run", "Run"],
  ["other", "Other"],
];

/** A synthetic week of strength: two planned sessions done, one still planned. */
const strengthWeek: RingSegment[] = [
  { kind: "a", state: "done" },
  { kind: "b", state: "done" },
  { kind: "a", state: "planned" },
];

const cell = "py-2.5 pr-4 align-middle";
const head =
  "pb-2 pr-4 text-start text-eyebrow font-bold text-muted-foreground uppercase";

/** The status circles at each size and on volt, with their names and shapes. */
function Legend() {
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card px-4 py-2 shadow-card">
      <table className="w-full min-w-[30rem] border-collapse text-[0.9375rem]">
        <thead>
          <tr>
            <th scope="col" className={head}>
              16
            </th>
            <th scope="col" className={head}>
              20
            </th>
            <th scope="col" className={head}>
              24
            </th>
            <th scope="col" className={head}>
              On volt
            </th>
            <th scope="col" className={head}>
              State
            </th>
            <th scope="col" className={head}>
              Shape
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {shapes.map(([state, shape]) => (
            <tr key={state} className="border-t border-border">
              <td className={cell}>
                <StatusCircle state={state} size={16} hidden />
              </td>
              <td className={cell}>
                <StatusCircle state={state} size={20} hidden />
              </td>
              <td className={cell}>
                <StatusCircle state={state} size={24} hidden />
              </td>
              <td className={cell}>
                <span className="inline-grid size-9 place-items-center rounded-lg bg-volt">
                  <StatusCircle state={state} size={20} surface="volt" hidden />
                </span>
              </td>
              <th scope="row" className={cn(cell, "text-start font-semibold")}>
                {planStateLabels[state]}
              </th>
              <td className={cn(cell, "text-muted-foreground")}>{shape}</td>
            </tr>
          ))}
          <tr className="border-t border-border">
            <td className={cell}>
              <StatusCircle state="done" added size={16} hidden />
            </td>
            <td className={cell}>
              <StatusCircle state="planned" added size={20} hidden />
            </td>
            <td className={cell}>
              <StatusCircle state="notRecorded" added size={24} hidden />
            </td>
            <td className={cell}>
              <span className="inline-grid size-9 place-items-center rounded-lg bg-volt">
                <StatusCircle
                  state="done"
                  added
                  size={20}
                  surface="volt"
                  hidden
                />
              </span>
            </td>
            <th scope="row" className={cn(cell, "text-start font-semibold")}>
              Added
            </th>
            <td className={cn(cell, "text-muted-foreground")}>
              A plus at the top right, on any state
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/**
 * A Done circle whose dot pops in. With `draw`, the circle first draws
 * closed, and with Reduce motion on the dot fades in; without it, the
 * circle shows at once.
 */
function DrawnDone({ label, draw = false }: { label: string; draw?: boolean }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-grid size-6 flex-none text-done"
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
        focusable="false"
        className="size-full overflow-visible"
      >
        <circle
          cx="8"
          cy="8"
          r="6.25"
          strokeWidth="1.5"
          strokeDasharray="40"
          className={cn(
            "origin-center -rotate-90 [transform-box:fill-box]",
            draw && "motion-safe:animate-draw",
          )}
        />
        <circle
          cx="8"
          cy="8"
          r="3"
          fill="currentColor"
          stroke="none"
          className={cn(
            "origin-center [transform-box:fill-box] motion-safe:animate-pop",
            draw && "motion-reduce:animate-fade-in",
          )}
        />
      </svg>
    </span>
  );
}

/** The rest timer's last seconds: the digits beat, then the panel turns done. */
function RestDemo() {
  const [left, setLeft] = useState(3);
  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);
  const done = left === 0;
  return (
    <div
      data-done={done || undefined}
      className="flex items-center gap-3 rounded-lg bg-ink px-3 py-2 text-ink-foreground transition-colors duration-400 ease-out data-done:bg-done-soft data-done:text-done-soft-foreground motion-reduce:transition-none"
    >
      <span
        className={cn(
          "inline-block font-mono text-lg font-semibold tabular-nums",
          !done && "motion-safe:animate-beat",
        )}
      >
        0:0{left}
      </span>
      {done && (
        <>
          <span className="text-meta font-semibold">Rest done</span>
          <span className="ml-auto">
            <DrawnDone label="Done" />
          </span>
        </>
      )}
    </div>
  );
}

/** The phone Week sheet moving between compact and expanded. */
function SheetDemo({ expanded }: { expanded: boolean }) {
  return (
    <div className="rounded-t-xl border border-border bg-card px-3 pt-1 pb-2">
      <span className="mx-auto block h-1 w-6 rounded-full bg-border-strong" />
      <p className="m-0 mt-1 flex items-center gap-2 text-sm font-bold">
        <SessionSwatch kind="b" size="bar" className="h-4 self-center" />
        Strength B
        <StatusCircle state="planned" size={16} hidden />
        <span className="ml-auto rounded-full bg-volt px-2 py-0.5 text-xs text-volt-foreground">
          Start
        </span>
      </p>
      <div
        data-expanded={expanded || undefined}
        className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-380 ease-[cubic-bezier(.34,1.56,.64,1)] data-expanded:grid-rows-[1fr] motion-reduce:transition-none"
      >
        <p className="m-0 overflow-hidden pt-1 text-meta text-muted-foreground">
          6 exercises · about 35 min
        </p>
      </div>
    </div>
  );
}

type Motion = {
  name: string;
  duration: string;
  what: string;
  reduced: string;
  demo?: (run: number) => ReactNode;
};

const motions: Motion[] = [
  {
    name: "Open a day",
    duration: "320 ms",
    what: "The day's details rise 10 px and fade in.",
    reduced: "A 120 ms fade.",
    demo: (run) => (
      <div
        key={run}
        className="rounded-lg border border-border bg-card p-3 motion-safe:animate-open motion-reduce:animate-fade-in"
      >
        <p className="m-0 flex items-center gap-2 text-sm font-bold">
          <SessionSwatch kind="b" size="sm" />
          Strength B
          <StatusCircle state="planned" size={16} hidden />
        </p>
      </div>
    ),
  },
  {
    name: "Sheet snap",
    duration: "380 ms",
    what: "On the iPhone, the Week sheet springs between one row and the full plan.",
    reduced: "The sheet changes size at once.",
    demo: (run) => <SheetDemo expanded={run % 2 === 1} />,
  },
  {
    name: "Mark a set done",
    duration: "About 600 ms",
    what: "The set's circle draws closed, its dot pops in and the row flashes green.",
    reduced: "The dot fades in over 120 ms, with no flash.",
    demo: (run) => (
      <div
        key={run}
        className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm motion-safe:animate-flash"
      >
        <DrawnDone label="Set 2, done" draw />
        <span className="font-mono tabular-nums">Set 2 · 16 kg · 12</span>
      </div>
    ),
  },
  {
    name: "Rest timer finishes",
    duration: "400 ms",
    what: "In the last 3 seconds the digits beat. At 0:00 the panel turns green and shows Rest done.",
    reduced: "The colour and text change at once, with no beat.",
    demo: (run) => <RestDemo key={run} />,
  },
  {
    name: "Command bar opens",
    duration: "220 ms",
    what: "The panel drops 8 px into place as it grows to full size.",
    reduced: "A 120 ms fade.",
    demo: (run) => (
      <div
        key={run}
        className="rounded-lg border border-border-strong bg-popover p-2 shadow-lift motion-safe:animate-palette motion-reduce:animate-fade-in"
      >
        <p className="m-0 text-sm text-muted-foreground">
          Search, start or ask…
        </p>
      </div>
    ),
  },
  {
    name: "In-progress circle",
    duration: "8 s a turn",
    what: "The dashed circle turns while a session or set is under way.",
    reduced: "The circle stays still.",
  },
];

/** One motion: what moves, how long it takes, and a demo to replay. */
function MotionCard({ motion }: { motion: Motion }) {
  const [run, setRun] = useState(0);
  return (
    <li className="grid gap-4 rounded-xl border border-border bg-card p-4 shadow-card sm:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="grid content-start gap-1">
        <h3 className="m-0 flex flex-wrap items-baseline gap-x-2 text-card-title">
          {motion.name}
          <span className="font-mono text-meta font-medium text-muted-foreground">
            {motion.duration}
          </span>
        </h3>
        <p className="m-0 text-meta text-muted-foreground">{motion.what}</p>
        <p className="m-0 text-meta">
          <b className="font-semibold">Reduce motion:</b> {motion.reduced}
        </p>
      </div>
      <div className="grid content-center gap-2">
        {motion.demo ? (
          <>
            <div aria-hidden="true" className="min-h-11">
              {motion.demo(run)}
            </div>
            <Button
              appearance="outline"
              size="sm"
              className="justify-self-start"
              onClick={() => setRun(run + 1)}
            >
              <Icon name="play" size={14} />
              Replay<Hidden>{motion.name}</Hidden>
            </Button>
          </>
        ) : (
          <span className="flex items-center gap-3">
            <StatusCircle state="inProgress" size={24} hidden />
            <StatusCircle state="inProgress" size={16} hidden />
          </span>
        )}
      </div>
    </li>
  );
}

/**
 * About: how Fitness shows status, sessions and motion. The legend lists
 * every status circle, and each motion has a demo with Replay.
 */
export function About() {
  const motionAllowed = useMotionAllowed();
  return (
    <Page className="max-w-4xl gap-8">
      <PageHeader>
        <div className="grid gap-2">
          <Link to="/settings" className={backLinkClass}>
            <Icon name="back" size={18} />
            Settings
          </Link>
          <PageTitle ket="default">About</PageTitle>
        </div>
      </PageHeader>
      <Section aria-labelledby="status-heading">
        <SectionTitle id="status-heading" size="eyebrow">
          Status
        </SectionTitle>
        <p className="m-0 max-w-prose text-body">
          One circle shows where a day, session, exercise or set stands. Its
          shape tells the state, and its colour repeats it.
        </p>
        <Legend />
        <div className="flex items-center gap-3">
          <TotalsRing title="Strength" segments={strengthWeek} />
          <p className="m-0 max-w-prose text-meta text-muted-foreground">
            Week totals are rings with one segment per session: full when done,
            faint while planned and a thin grey line when not recorded. The
            centre counts planned sessions done.
          </p>
        </div>
      </Section>
      <Section aria-labelledby="sessions-heading">
        <SectionTitle id="sessions-heading" size="eyebrow">
          Sessions
        </SectionTitle>
        <p className="m-0 max-w-prose text-body">
          Each session has its own colour, shown as a small square beside its
          name. Your first three routines take the A, B and C colours, and later
          ones share Other.
        </p>
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0 text-[0.9375rem]">
          {sessions.map(([kind, name]) => (
            <li key={kind} className="flex items-center gap-2">
              <SessionSwatch kind={kind} size="sm" />
              {name}
            </li>
          ))}
        </ul>
      </Section>
      <Section aria-labelledby="motion-heading">
        <SectionTitle id="motion-heading" size="eyebrow">
          Motion
        </SectionTitle>
        <p className="m-0 max-w-prose text-body">
          {motionAllowed
            ? "With Reduce motion on in your device settings, Fitness fades instead of moving."
            : "Reduce motion is on for this device, so Fitness fades instead of moving."}
        </p>
        <ul className="m-0 grid list-none gap-3 p-0">
          {motions.map((motion) => (
            <MotionCard key={motion.name} motion={motion} />
          ))}
        </ul>
      </Section>
    </Page>
  );
}
