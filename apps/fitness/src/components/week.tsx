import {
  runningContract,
  runCopy,
  runTimeline,
} from "@bent/fitness-contracts/running";
import { dayKet } from "@bent/fitness-contracts/ket";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState } from "@bent/fitness-contracts/logbook";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import {
  completedActivity,
  dateSearch,
  effectivePrescription,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
  mondayOf,
  nextSession,
  regularSessionId,
  totals,
} from "@bent/fitness-contracts/domain";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { elapsedSeconds, formatDuration } from "@bent/fitness-contracts/timing";
import {
  compactRunTarget,
  dayAgenda,
  dayInfo,
  isActiveSession,
  planStateOf,
  recordedText,
  sessionFacts,
  sessionFactsText,
  sessionKindOf,
  sessionName,
  strengthPlanSummary,
  unmatchedRecordedText,
  unmatchedResults,
  weekCopy,
  weekDayDisplay,
  weekDays,
  weekRings,
  weekSessionRows,
} from "@bent/fitness-contracts/week";
import type { dayCards } from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ProposalNotice } from "./plan-proposal";
import { RunTimelineBar } from "./run-plan";
import { DateNav } from "./date-nav";
import { ExerciseHelp, prescriptionText } from "./exercises";
import { Icon } from "./icons";
import { Ket } from "./ket";
import { useStartWorkout } from "./start-workout";
import { EditWeekLink, WeekEditor } from "./week-editor";
import type { WeekMessage } from "./week-editor";
import { SessionFactsLine } from "./session-facts";
import { cn } from "@bent/ui/utils";
import { Card } from "./ui/card";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { textLinkVariants } from "./ui/text-link";
import { FoodArc, TotalsRing } from "./ui/totals-ring";

/**
 * The selected day follows a seven-day strip on phones. Full week opens
 * the list that stays beside the selected day on larger screens.
 */
export function WeekScreen() {
  const { sync, date, settings, today } = useAccount();
  const monday = mondayOf(date);
  const workout = useStartWorkout();
  const info = dayInfo(settings, completedActivity(sync.records), date, today);
  const { cards, summary, primary } = dayAgenda(
    info,
    date,
    workout.active?.data,
  );
  // The day opens in place when the week first shows, where its skeleton
  // was, and opens with motion each time another day is chosen.
  const [shown, setShown] = useState({ date, chosen: false });
  if (shown.date !== date) setShown({ date, chosen: true });
  const [full, setFull] = useState(false);
  const [editing, setEditing] = useState(false);
  // A message belongs to the week it came from.
  const [message, setMessage] = useState<
    (WeekMessage & { monday: string }) | null
  >(null);
  const shownMessage = message?.monday === monday ? message : null;
  const showMessage = (next: WeekMessage | null) =>
    setMessage(next && { ...next, monday });
  // Focus follows the switch between Edit week and Done.
  const edit = useRef<HTMLButtonElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const switched = useRef(false);
  useEffect(() => {
    if (!switched.current) return;
    (editing ? done : edit).current?.focus();
  }, [editing]);
  const toggle = (next: boolean) => {
    switched.current = true;
    setMessage(null);
    setEditing(next);
  };
  return (
    <section
      data-slot="page"
      className="grid min-w-0 wrap-anywhere lg:min-h-[calc(100dvh-var(--header)-env(safe-area-inset-top))] lg:grid-cols-[minmax(0,29rem)_minmax(0,1fr)]"
      data-feedback-private
      data-feedback-redact
    >
      <div
        data-slot="week-list-pane"
        className="relative grid content-start border-border bg-card lg:sticky lg:top-[calc(var(--header)+env(safe-area-inset-top))] lg:max-h-[calc(100dvh-var(--header)-env(safe-area-inset-top))] lg:overflow-y-auto lg:border-r"
      >
        <div
          data-slot="page-title"
          className="flex min-h-18 flex-wrap items-center gap-x-3 px-gutter lg:min-h-20"
        >
          <Ket
            expression={dayKet(workout.active ? "inProgress" : info.state)}
            motion
            continuous
            size={40}
          />
          <h1 className="m-0 text-[1.625rem] leading-none font-extrabold tracking-[-0.03em]">
            {weekCopy.title}
          </h1>
          {!editing && (
            <div className="ml-auto flex items-center gap-4">
              <Button
                className="flex min-h-11 items-center gap-1 text-meta font-semibold text-foreground lg:hidden"
                aria-expanded={full}
                aria-controls="week-days"
                onClick={() => setFull(!full)}
              >
                {full ? weekCopy.compact : weekCopy.full}
                <Icon
                  name="down"
                  size={14}
                  className={cn(full && "rotate-180")}
                />
              </Button>
              <EditWeekLink ref={edit} onClick={() => toggle(true)} />
            </div>
          )}
          {shownMessage && (
            <p
              role={shownMessage.tone}
              className={cn(
                "m-0 basis-full pb-2 text-meta",
                shownMessage.tone === "alert"
                  ? "font-semibold text-missed-soft-foreground"
                  : "text-done-soft-foreground",
              )}
            >
              {shownMessage.text}
            </p>
          )}
        </div>
        <div className="px-gutter pb-3">
          <DateNav path="/" screen="week" />
        </div>
        <WeekTotals monday={monday} records={sync.records} />
        {editing ? (
          <WeekEditor
            key={monday}
            monday={monday}
            doneRef={done}
            onDone={() => toggle(false)}
            onMessage={showMessage}
          />
        ) : (
          <WeekList
            monday={monday}
            full={full}
            onChoose={() => setFull(false)}
          />
        )}
      </div>
      <div
        data-slot="week-main"
        className="grid min-w-0 content-start gap-0 pb-8"
      >
        <div
          key={date}
          className={cn(
            "grid min-w-0 content-start",
            shown.chosen &&
              "motion-safe:animate-open motion-reduce:animate-fade-in",
          )}
        >
          {summary && (
            <div
              data-slot="day-summary"
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-gutter pt-4 pb-1 lg:pt-8 lg:pb-2"
            >
              <p className="m-0 font-bold tracking-tight lg:text-xl">
                {date === today ? weekCopy.today + " · " : ""}
                {formatShortDate(date)}
              </p>
              <p className="m-0 text-sm font-medium text-muted-foreground tabular-nums">
                {summary}
              </p>
            </div>
          )}
          {workout.active && (
            <ResumePanel record={workout.active} grouped={Boolean(summary)} />
          )}
          {cards.map((card, index) => (
            <DayPanel
              key={card.plan.id ?? "day"}
              day={date}
              info={card}
              recorded={index === 0 ? recordedText(info, date, today) : null}
              grouped={Boolean(summary)}
              secondary={Boolean(summary) && card !== primary}
              workout={workout}
            />
          ))}
          <UnmatchedPanel day={date} />
        </div>
      </div>
      {/* Last, so nothing on the week moves when it appears. */}
      <ProposalNotice />
    </section>
  );
}

/**
 * The days of the week as one list.
 * Each row reads as one sentence, such as "Wed 7 Jan 2026: Strength B, Not
 * recorded", so the circles and swatches inside are hidden.
 */
function WeekList({
  monday,
  full,
  onChoose,
}: {
  monday: string;
  full: boolean;
  onChoose: () => void;
}) {
  const { settings, sync, today, date } = useAccount();
  const activity = completedActivity(sync.records);
  const active = sync.records.find(
    (record) => record.data.kind === "workout" && !record.data.finishedAt,
  )?.data;
  return (
    <nav id="week-days" data-slot="week-board" aria-label="Training week">
      <ol
        className={cn(
          "m-0 list-none divide-y divide-border border-y border-border p-0",
          !full &&
            "max-lg:grid max-lg:grid-cols-7 max-lg:divide-y-0 max-lg:border-t-0 max-lg:px-gutter max-lg:pb-3",
        )}
      >
        {weekDays(monday).map((day) => {
          const info = dayInfo(settings, activity, day, today);
          const selected = day === date;
          const sessions = weekSessionRows(
            settings,
            info,
            day,
            sync.records,
            active,
          );
          const { weekday, number, isToday, label, restState, marks } =
            weekDayDisplay(day, today, info, sessions);
          return (
            <li key={day}>
              <Button
                className={cn(
                  "flex min-h-16 w-full items-center gap-3 px-gutter py-2.5 text-foreground no-underline transition-colors hover:bg-muted aria-[current=page]:bg-accent sm:min-h-14",
                  !full &&
                    "max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:rounded-xl max-lg:px-0 max-lg:py-2 max-lg:aria-[current=page]:ring-1 max-lg:aria-[current=page]:ring-accent-border max-lg:aria-[current=page]:ring-inset",
                )}
                render={
                  <Link
                    to="/"
                    search={dateSearch(day, today)}
                    activeOptions={{ exact: true }}
                    aria-current={selected ? "page" : undefined}
                    aria-label={label}
                    onClick={(event) => {
                      if (
                        event.button === 0 &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        !event.shiftKey &&
                        !event.altKey
                      )
                        onChoose();
                    }}
                  />
                }
              >
                <span
                  className={cn(
                    "flex w-15 flex-none items-center gap-1.5",
                    !full && "max-lg:w-full max-lg:flex-col max-lg:gap-0.5",
                  )}
                >
                  <span className="w-8 text-center text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
                    {weekday}
                  </span>
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-[0.9375rem] font-bold tabular-nums",
                      isToday && "bg-emphasis text-emphasis-foreground",
                    )}
                  >
                    {number}
                  </span>
                </span>
                {!full && (
                  <span
                    aria-hidden="true"
                    className="flex h-4 items-center justify-center gap-1 lg:hidden"
                  >
                    {typeof marks === "number" ? (
                      <span className="text-xs font-semibold">{marks}</span>
                    ) : marks.length ? (
                      marks.map((mark) =>
                        mark.swatch ? (
                          <SessionSwatch
                            key={mark.key}
                            kind={mark.swatch}
                            size="sm"
                          />
                        ) : (
                          <StatusCircle
                            key={mark.key}
                            state={mark.state}
                            size={14}
                            hidden
                          />
                        ),
                      )
                    ) : (
                      <StatusCircle state={restState} size={14} hidden />
                    )}
                  </span>
                )}
                <span
                  className={cn(
                    "grid min-w-0 flex-1 gap-2",
                    !full && "max-lg:hidden",
                  )}
                >
                  {sessions.length ? (
                    sessions.map((session) => (
                      <span
                        key={session.key}
                        className="flex min-w-0 items-center gap-3"
                      >
                        <SessionSwatch kind={session.kind} />
                        <span className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                          <span className="truncate text-[0.9375rem] font-semibold">
                            {session.name}
                          </span>
                          <SessionFactsLine
                            facts={session.facts}
                            kind={session.kind}
                            className="text-muted-foreground sm:ml-auto"
                          />
                        </span>
                        <StatusCircle
                          state={session.state}
                          added={session.added}
                          hidden
                        />
                      </span>
                    ))
                  ) : (
                    <span className="flex items-center gap-3">
                      <span className="size-2.5 flex-none" />
                      <span className="flex-1 text-[0.9375rem] font-semibold text-muted-foreground">
                        {weekCopy.rest}
                      </span>
                      <StatusCircle state={restState} hidden />
                    </span>
                  )}
                </span>
              </Button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

const ringSize = 44;
const ringStroke = 5;

const ringNameClass =
  "text-xs font-medium text-secondary-foreground max-sm:mt-0.5";
const ringItemClass = "flex flex-col items-center gap-1 sm:flex-row sm:gap-2.5";

/**
 * The week's totals as rings: strength and runs with one segment per
 * session in its colour, and the selected day's food as an arc that opens
 * Food.
 */
function WeekTotals({
  monday,
  records,
}: {
  monday: string;
  records: RecordEntry[];
}) {
  const { settings, today, date } = useAccount();
  const active = records.find(
    (record) => record.data.kind === "workout" && !record.data.finishedAt,
  )?.data;
  const { strength, runs } = weekRings(
    settings,
    completedActivity(records),
    monday,
    today,
    active,
  );
  const food = totals(records, date);
  return (
    <section
      data-slot="week-totals"
      aria-label="Week totals"
      className="flex items-center justify-around gap-x-6 gap-y-3 px-gutter pb-4 sm:justify-start"
    >
      <span className={ringItemClass}>
        <TotalsRing
          title={weekCopy.strength}
          segments={strength}
          size={ringSize}
          stroke={ringStroke}
        />
        <span className={ringNameClass} aria-hidden="true">
          {weekCopy.strength}
        </span>
      </span>
      <span className={ringItemClass}>
        <TotalsRing
          title={weekCopy.runs}
          segments={runs}
          size={ringSize}
          stroke={ringStroke}
        />
        <span className={ringNameClass} aria-hidden="true">
          {weekCopy.runs}
        </span>
      </span>
      <Button
        className={cn(
          ringItemClass,
          "-m-1 rounded-md p-1 text-inherit no-underline transition-colors hover:bg-muted",
        )}
        aria-label={`Food ${date === today ? "today" : formatShortDate(date)}: ${Math.round(food.calories)} of ${settings.calories} kcal, ${Math.round(food.protein)} of ${settings.protein} g protein`}
        render={<Link to="/food" search={dateSearch(date, today)} />}
      >
        <FoodArc
          calories={food.calories}
          target={settings.calories}
          size={ringSize}
          stroke={ringStroke}
        />
        <span className={ringNameClass}>{weekCopy.kcal}</span>
      </Button>
    </section>
  );
}

const groupedPanel =
  "mx-gutter gap-3 py-4 lg:gap-5 lg:py-6 [&+article]:border-t [&+article]:border-border";
const actionsClass = "flex flex-wrap gap-2 [&>*]:flex-auto sm:[&>*]:flex-none";
const noteClass = "m-0 max-w-prose text-[0.9375rem] text-secondary-foreground";

/** Keep the title, session colour and status in place as a workout starts. */
function DayHeading({
  grouped,
  kind,
  name,
  status,
  children,
}: {
  grouped: boolean;
  kind?: ReturnType<typeof sessionKindOf>;
  name: string;
  status: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-3">
      {grouped && kind && <SessionSwatch kind={kind} size="bar" />}
      <div
        className={cn(
          "grid min-w-0 flex-1",
          grouped ? "gap-1" : "gap-3 lg:gap-4",
        )}
      >
        <div className="flex min-w-0 items-center gap-3 lg:gap-4">
          <h2
            className={cn(
              "m-0 min-w-0 font-extrabold tracking-[-0.035em] text-balance",
              grouped
                ? "text-[1.625rem] leading-tight lg:text-[2rem]"
                : "text-[2.25rem] leading-[1.05] lg:text-[3.25rem]",
            )}
          >
            {name}
          </h2>
          {status}
        </div>
        {children}
      </div>
    </div>
  );
}

/** The workout in progress: its sets so far, the time and a way back in. */
function ResumePanel({
  record,
  grouped,
}: {
  record: RecordEntry;
  grouped: boolean;
}) {
  const { settings, date } = useAccount();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (record.data.kind !== "workout") return null;
  const workout: Workout = record.data;
  const sets = workout.exercises.flatMap((exercise) => exercise.sets);
  const handled = sets.filter((set) => set.done || set.skipped).length;
  const routine = settings.routines.find(({ id }) => id === workout.routineId);
  const kind = sessionKindOf(settings, { type: "strength", routine });
  const facts = {
    kind: "sets",
    done: sets.filter((set) => set.done).length,
    total: sets.length,
  } as const;
  const elapsed = (
    <span
      role="timer"
      aria-label="Elapsed time"
      className="inline-flex items-center gap-1"
    >
      <Icon name="clock" size={14} />
      {formatDuration(elapsedSeconds(workout.startedAt, now))}
    </span>
  );
  const resume = (
    <Button
      className={cn(
        buttonVariants({ appearance: "primary" }),
        workout.date === date && "min-h-12 px-5 text-base",
      )}
      render={<Link to="/workout" search={{ workoutId: record.id }} />}
    >
      <Icon name="play" size={16} />
      Resume workout
    </Button>
  );
  const label = `${workout.name}, ${planStateLabel("inProgress").toLowerCase()}, ${handled} of ${sets.length} sets handled, ${formatDate(workout.date)}`;
  // On its own day the workout leads the day, like a session title.
  if (workout.date === date)
    return (
      <article
        data-slot="resume-panel"
        aria-label={label}
        className={cn(
          "grid min-w-0 content-start",
          grouped ? groupedPanel : "mt-2",
        )}
      >
        <header
          className={cn(
            "grid gap-3 lg:gap-4",
            !grouped && "px-gutter pt-3 pb-5 lg:pt-6 lg:pb-7",
          )}
        >
          <DayHeading
            grouped={grouped}
            name={workout.name}
            kind={kind}
            status={
              <StatusCircle state="inProgress" size={24} surface="page" />
            }
          >
            <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.9375rem] text-muted-foreground tabular-nums">
              <SessionFactsLine facts={facts} kind={kind} size="lg" />
              {elapsed}
            </p>
          </DayHeading>
          <div className={actionsClass}>{resume}</div>
        </header>
        {!grouped && <SessionEdge kind={kind} />}
      </article>
    );
  return (
    <Card
      as="aside"
      data-slot="resume-panel"
      aria-label={label}
      className="mx-gutter mt-5 flex-row flex-wrap items-center gap-x-4 gap-y-3"
    >
      <SessionSwatch kind={kind} size="bar" className="min-h-10" />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="m-0 flex items-center gap-2 text-card-title font-bold">
          <span className="truncate">{workout.name}</span>
          <StatusCircle state="inProgress" size={20} hidden />
        </p>
        <p className="m-0 flex flex-wrap items-center gap-x-3 font-mono text-xs text-muted-foreground tabular-nums">
          {elapsed}
          <span aria-hidden="true">
            {handled}/{sets.length} · {formatShortDate(workout.date)}
          </span>
        </p>
      </div>
      {resume}
    </Card>
  );
}

/**
 * Results recorded on the day that no session shows, such as an Apple
 * Health run on a strength day. View results opens the first of them.
 */
function UnmatchedPanel({ day }: { day: string }) {
  const { sync, settings, today } = useAccount();
  const info = dayInfo(settings, completedActivity(sync.records), day, today);
  const text = unmatchedRecordedText(info, day, today);
  if (!text) return null;
  const resultIds = unmatchedResults(info).map(({ recordId }) => recordId);
  return (
    <article
      data-slot="recorded-panel"
      className="mx-gutter mt-6 grid gap-3 border-t border-border pt-5"
    >
      <p className={noteClass}>{text}</p>
      <div className={actionsClass}>
        <ViewResults
          className={buttonVariants({ appearance: "outline" })}
          day={day}
          resultId={resultIds[0]}
          label={`View results: ${text}`}
        />
      </div>
    </article>
  );
}

/** A run with details opens its results; anything else opens History at the result. */
function ViewResults({
  className,
  day,
  resultId,
  label,
}: {
  className: string;
  day: string;
  resultId: string | undefined;
  label: string;
}) {
  const { sync, today } = useAccount();
  const record = resultId
    ? sync.records.find((entry) => entry.id === resultId)
    : undefined;
  const runId =
    record?.data.kind === "run" && record.data.details ? record.id : undefined;
  return (
    <Button
      className={className}
      render={
        runId ? (
          <Link
            to="/run-results/$id"
            params={{ id: runId }}
            search={{ from: "week" }}
            aria-label={label}
          />
        ) : (
          <Link
            to="/history"
            search={dateSearch(day, today)}
            hash={resultId ? `result-${resultId}` : undefined}
            aria-label={label}
          />
        )
      }
    >
      View results
    </Button>
  );
}

/** The 4 px session-colour edge under a detail header. */
function SessionEdge({ kind }: { kind?: ReturnType<typeof sessionKindOf> }) {
  return kind ? (
    <SessionSwatch kind={kind} size="edge" />
  ) : (
    <span aria-hidden="true" className="block h-px w-full bg-border" />
  );
}

/**
 * A single plan has room for exercise details. Plans sharing a date
 * keep the actions together under each session's title and facts.
 */
function DayPanel({
  day,
  info,
  recorded,
  grouped,
  secondary,
  workout: { start, starting, active },
}: {
  day: string;
  info: ReturnType<typeof dayCards>[number];
  recorded: string | null;
  grouped: boolean;
  secondary: boolean;
  workout: ReturnType<typeof useStartWorkout>;
}) {
  const { sync, settings, today } = useAccount();
  const { plan } = info;
  const linkedId =
    plan.id ??
    (sync.storedContract >= multipleSessionsContract
      ? regularSessionId
      : undefined);
  const upcoming = nextSession(settings, day, sync.records);
  const following = upcoming && upcoming.date !== day ? upcoming : undefined;
  const followingId =
    following?.plan.id ??
    (sync.storedContract >= multipleSessionsContract
      ? regularSessionId
      : undefined);
  const routine = plan.type === "strength" ? plan.routine : undefined;
  const done = info.state === "done";
  const rest = plan.type !== "strength" && plan.type !== "run";
  const kind = rest ? undefined : sessionKindOf(settings, plan);
  const inProgress = isActiveSession(active?.data, day, plan);
  const state: PlanState = rest
    ? done
      ? "done"
      : "rest"
    : planStateOf(info.state, inProgress);
  const facts = rest
    ? ({ kind: "none" } as const)
    : sessionFacts(
        { plan, state: info.state, resultId: info.resultId },
        sync.records,
      );
  const target = compactRunTarget(plan.run, grouped);
  const summary =
    strengthPlanSummary(facts) ?? (facts.kind === "plan" ? target : null);
  const action = buttonVariants({
    appearance: secondary ? "outline" : "primary",
  });
  const actionSize = grouped
    ? "min-h-12 px-3 text-sm sm:px-5 sm:text-base"
    : "min-h-12 px-5 text-base";
  const outline = buttonVariants({ appearance: "outline" });
  const results = (
    <ViewResults
      className={outline}
      day={day}
      resultId={info.resultId}
      // Apart from the day's other results link, which names its results.
      // Without a matched result it opens the day in History.
      label={
        info.resultId
          ? `View results for ${info.name}`
          : `View results for ${formatDate(day)}`
      }
    />
  );
  const next = following && (
    <p data-slot="now-next" className="m-0 text-meta text-muted-foreground">
      Next: {formatDate(following.date)} ·{" "}
      {following.plan.type === "strength" && following.plan.routine ? (
        <Button
          className={cn(textLinkVariants(), "text-foreground")}
          // Apart from that day's own link, which also names the routine.
          aria-label={`${following.plan.routine.name}, next on ${formatDate(following.date)}`}
          render={
            <Link
              to="/plan"
              search={{
                date: following.date,
                routineId: following.plan.routine.id,
                sessionId: followingId,
              }}
            />
          }
        >
          {following.plan.routine.name}
        </Button>
      ) : (
        <Button
          className={cn(textLinkVariants(), "text-foreground")}
          aria-label={`${sessionName(following.plan)}, next on ${formatDate(following.date)}`}
          render={
            <Link
              to="/run"
              search={{
                date: following.date,
                sessionId: followingId,
              }}
            />
          }
        >
          {sessionName(following.plan)}
        </Button>
      )}
    </p>
  );
  const timeline =
    plan.type === "run" && plan.run && !target
      ? runTimeline(plan.run)
      : undefined;
  return (
    <article
      data-slot="now-panel"
      data-state={info.state}
      className={cn(
        "grid min-w-0 content-start",
        grouped ? groupedPanel : "mt-2",
      )}
    >
      <header
        className={cn(
          "grid gap-3 lg:gap-4",
          !grouped && "px-gutter pt-3 pb-5 lg:pt-6 lg:pb-7",
        )}
      >
        {!grouped && (
          <div className="flex items-center gap-2 text-meta font-semibold text-muted-foreground">
            {kind && <SessionSwatch kind={kind} size="xs" />}
            {day === today ? weekCopy.today + " · " : ""}
            {formatShortDate(day)}
          </div>
        )}
        <DayHeading
          grouped={grouped}
          kind={kind}
          name={info.name}
          status={
            <StatusCircle
              state={state}
              added={Boolean(plan.id)}
              size={24}
              surface="page"
              label={
                rest && done
                  ? info.status
                  : planStateLabel(state, Boolean(plan.id))
              }
            />
          }
        >
          {" "}
          {summary ? (
            <p
              className={cn(
                "m-0 text-secondary-foreground tabular-nums",
                grouped ? "text-sm lg:text-base" : "text-[0.9375rem]",
              )}
            >
              {summary}
            </p>
          ) : (
            kind && (
              <p className="m-0 text-muted-foreground">
                <SessionFactsLine facts={facts} kind={kind} size="lg" />
                <span className="sr-only">{sessionFactsText(facts)}</span>
              </p>
            )
          )}
        </DayHeading>
        {done ? null : routine ? (
          <>
            <div className={actionsClass}>
              {day === today && (
                <Button
                  className={cn(action, actionSize)}
                  disabled={starting || Boolean(active)}
                  onClick={() => start(routine, today, linkedId)}
                >
                  <Icon name="play" size={16} />
                  {starting ? "Opening workout…" : "Start workout"}
                </Button>
              )}
              <Button
                className={cn(day === today ? outline : action, actionSize)}
                render={
                  <Link
                    to="/plan"
                    search={{
                      date: day,
                      routineId: routine.id,
                      sessionId: linkedId,
                    }}
                  />
                }
              >
                View workout plan
              </Button>
            </div>
            {day < today && (
              <p className={noteClass}>
                Open the plan to log it for this date or do it today.
              </p>
            )}
          </>
        ) : plan.type === "run" ? (
          <>
            {!plan.run && !grouped && (
              <p className={noteClass}>{runCopy.easy}</p>
            )}
            <div className={actionsClass}>
              <Button
                className={cn(action, actionSize)}
                render={
                  <Link
                    to="/run"
                    search={{
                      date: day,
                      sessionId: linkedId,
                    }}
                  />
                }
              >
                <Icon name="run" size={18} />
                {plan.run ||
                day > today ||
                (day === today && sync.storedContract >= runningContract)
                  ? "View run plan"
                  : "Record run"}
              </Button>
            </div>
            {!plan.run && grouped && (
              <p className={noteClass}>{runCopy.easy}</p>
            )}
          </>
        ) : (
          <>
            <p className={noteClass}>
              {upcoming
                ? "A recovery day. Light walking is fine."
                : "No training days are scheduled. Choose days in Repeating week."}
            </p>
            {(day >= today && sync.storedContract >= runningContract) ||
            day <= today ? (
              <div className={actionsClass}>
                {day >= today && sync.storedContract >= runningContract && (
                  <Button
                    className={outline}
                    render={
                      <Link
                        to="/run"
                        search={{ ...dateSearch(day, today), editPlan: true }}
                      />
                    }
                  >
                    {runCopy.schedule}
                  </Button>
                )}
                {day <= today && (
                  <Button
                    className={outline}
                    render={<Link to="/run" search={dateSearch(day, today)} />}
                  >
                    Record an unscheduled run
                  </Button>
                )}
              </div>
            ) : null}
            {next}
          </>
        )}
        {(recorded || done) && (
          <>
            {recorded && <p className={noteClass}>{recorded}</p>}
            <div className={actionsClass}>{results}</div>
            {done && next}
          </>
        )}
      </header>
      {!grouped && <SessionEdge kind={kind} />}
      {timeline && !done && (
        <div
          data-slot="day-run-preview"
          className={cn(!grouped && "px-gutter pt-6")}
        >
          <RunTimelineBar timeline={timeline} size="compact" showFormula />
        </div>
      )}
      {!grouped && routine && !done && (
        <section
          aria-label={`${routine.name} exercises`}
          className="px-gutter pt-2"
        >
          <ol className="m-0 grid list-none divide-y divide-border p-0">
            {routine.exercises.map((exercise, index) => {
              const prescription = effectivePrescription(exercise, plan.intro);
              return (
                <li
                  key={`${exercise.id}:${index}`}
                  className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-3 py-3"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "font-mono text-sm font-semibold tabular-nums",
                      kind && indexTone[kind],
                    )}
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-semibold">{exercise.name}</span>
                    <span className="text-meta text-muted-foreground tabular-nums">
                      {prescriptionText(prescription)}
                    </span>
                  </span>
                  <ExerciseHelp id={exercise.id} prescription={prescription} />
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </article>
  );
}

/** An exercise's number in the session's colour, as text that reads on the page. */
const indexTone = {
  a: "text-session-a-soft-foreground",
  b: "text-session-b-soft-foreground",
  c: "text-session-c-soft-foreground",
  run: "text-session-run-soft-foreground",
  other: "text-session-other-soft-foreground",
} as const;
