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
import { Link, useSearch } from "@tanstack/react-router";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import {
  completedActivity,
  dateSearch,
  trainingRecords,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
  mondayOf,
  nextSession,
  regularSessionId,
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
  planAction,
  workoutSessionLink,
} from "@bent/fitness-contracts/week";
import type { dayCards } from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ProposalNotice } from "./plan-proposal";
import { RunTimelineBar } from "./run-plan";
import { Dashboard } from "./dashboard";
import { WorkoutList, LoggedList } from "./workout-list";
import { onInk } from "./ui/tone";

import { Icon } from "./icons";
import { Ket } from "./ket";
import { useStartWorkout } from "./start-workout";
import { EditWeekLink, WeekEditor } from "./week-editor";
import type { WeekMessage } from "./week-editor";

import { cn } from "@bent/ui/utils";
import { Card } from "./ui/card";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { textLinkVariants } from "./ui/text-link";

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
  const { routineId, sessionId } = useSearch({ strict: false });
  const requested =
    (routineId || sessionId) &&
    cards.find(
      ({ plan }) =>
        plan.type === "strength" &&
        (!routineId || plan.routine?.id === routineId) &&
        (plan.id ?? regularSessionId) === (sessionId ?? regularSessionId),
    );
  const ordered = requested
    ? [requested, ...cards.filter((card) => card !== requested)]
    : cards;
  // The day opens in place when the week first shows, where its skeleton
  // was, and opens with motion each time another day is chosen.
  const [shown, setShown] = useState({ date, chosen: false });
  if (shown.date !== date) setShown({ date, chosen: true });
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
    <Dashboard
      title="Week"
      actions={
        !editing && <EditWeekLink ref={edit} onClick={() => toggle(true)} />
      }
    >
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
      {editing ? (
        <Card className="gap-0 rounded-2xl px-0 shadow-none sm:px-0">
          <WeekEditor
            key={monday}
            monday={monday}
            doneRef={done}
            onDone={() => toggle(false)}
            onMessage={showMessage}
          />
        </Card>
      ) : (
        <div
          key={date}
          className={cn(
            "grid min-w-0 content-start gap-4 lg:gap-6",
            shown.chosen &&
              "motion-safe:animate-open motion-reduce:animate-fade-in",
          )}
        >
          {summary && (
            <div
              data-slot="day-summary"
              className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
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
          {workout.active && <ResumePanel record={workout.active} />}
          {ordered.map((card, index) => (
            <DayPanel
              key={card.plan.id ?? "day"}
              day={date}
              info={card}
              planRequested={card === requested}
              recorded={index === 0 ? recordedText(info, date, today) : null}
              grouped={Boolean(summary)}
              secondary={Boolean(summary) && card !== (requested || primary)}
              workout={workout}
            />
          ))}
          <UnmatchedPanel day={date} />
        </div>
      )}
      {/* Last, so nothing on the week moves when it appears. */}
      <ProposalNotice />
    </Dashboard>
  );
}

function Session({
  title,
  description,
  eyebrow,
  expression,
  children,
}: {
  title: string;
  description: ReactNode;
  eyebrow: ReactNode;
  expression: ReturnType<typeof dayKet>;
  children: ReactNode;
}) {
  return (
    <Card
      tone="ink"
      className="relative isolate min-h-55 justify-between gap-6 overflow-hidden rounded-2xl border-0 bg-ink p-5 text-ink-foreground shadow-none sm:p-7 lg:min-h-64 lg:p-8"
    >
      <div className="relative isolate flex min-h-24 items-center sm:min-h-28">
        <svg
          aria-hidden
          viewBox="0 0 340 340"
          className="pointer-events-none absolute top-1/2 right-[14%] -z-10 size-72 translate-x-1/2 -translate-y-1/2 overflow-visible sm:right-[17%] sm:size-92"
          fill="none"
        >
          {Array.from({ length: 16 }, (_, i) => (
            <ellipse
              key={i}
              cx="170"
              cy="170"
              rx={67 + i * 8}
              ry={56 + i * 7}
              transform={"rotate(" + (-35 + i * 3) + " 170 170)"}
              stroke="var(--volt)"
              strokeOpacity={0.38 - i * 0.022}
              strokeWidth=".9"
            />
          ))}
        </svg>
        <Ket
          expression={expression}
          motion
          continuous
          size={112}
          className="absolute top-1/2 right-[14%] -z-10 size-[78px] translate-x-1/2 -translate-y-1/2 -rotate-12 sm:right-[17%] sm:size-28"
        />
        <div className="max-w-[69%]">
          <div className="mb-3 flex items-center gap-2 text-[11px] font-bold tracking-[.11em] text-volt uppercase">
            <span className="size-1.5 rounded-full bg-volt" />
            {eyebrow}
          </div>
          <h2 className="text-[clamp(1.65rem,4.7vw,2.75rem)] leading-[1.06] font-bold tracking-[-.05em] wrap-anywhere">
            {title}
          </h2>
          {description && (
            <p className="mt-2 text-[13px] font-medium text-ink-muted sm:text-[15px]">
              {description}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {children}
      </div>
    </Card>
  );
}
const actionsClass = "flex flex-wrap gap-2 [&>*]:flex-auto sm:[&>*]:flex-none";
const noteClass = "m-0 basis-full text-sm text-ink-muted";

/** The workout in progress: its sets so far, the time and a way back in. */
function ResumePanel({ record }: { record: RecordEntry }) {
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
      <article data-slot="resume-panel" aria-label={label}>
        <Session
          title={workout.name}
          expression="focus"
          eyebrow={planStateLabel("inProgress")}
          description={
            <span className="flex flex-wrap items-center gap-3">
              {sessionFactsText(facts)} {elapsed}
            </span>
          }
        >
          {resume}
        </Session>
      </article>
    );
  return (
    <Card
      as="aside"
      data-slot="resume-panel"
      aria-label={label}
      className="flex-row flex-wrap items-center gap-x-4 gap-y-3"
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
      className="grid gap-3 rounded-2xl border border-border bg-card p-5"
    >
      <p className="text-sm text-secondary-foreground">{text}</p>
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

function DayPanel({
  day,
  info,
  planRequested,
  recorded,
  grouped,
  secondary,
  workout: { start, starting, active },
}: {
  day: string;
  info: ReturnType<typeof dayCards>[number];
  planRequested: boolean;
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
  // A saved plan can be repeated. Opening the day normally shows the result.
  const showPlan = !done || planRequested;
  const rest = plan.type !== "strength" && plan.type !== "run";

  const inProgress = isActiveSession(active?.data, day, plan);
  const state: PlanState = rest
    ? done
      ? "done"
      : "rest"
    : planStateOf(info.state, inProgress);
  const facts = rest
    ? ({ kind: "none" } as const)
    : sessionFacts(
        {
          plan,
          state: routine && showPlan ? "planned" : info.state,
          resultId: info.resultId,
        },
        sync.records,
      );
  const target = compactRunTarget(plan.run, grouped, info.state);
  const summary = strengthPlanSummary(facts) ?? target;
  const action = cn(
    buttonVariants({ appearance: secondary ? "outline" : "primary" }),
    secondary && onInk.outline,
  );
  const prescription =
    routine && planAction(settings, routine, day, today, plan.intro);
  const result =
    done && info.resultId
      ? trainingRecords(sync.records).find((r) => r.id === info.resultId)?.data
      : undefined;
  const begin = (date: string) => {
    if (routine)
      start(
        routine,
        date,
        workoutSessionLink(
          settings,
          day,
          date,
          routine.id,
          linkedId,
          sync.records,
          sync.storedContract,
        ),
      );
  };
  const actionSize = grouped
    ? "min-h-12 px-3 text-sm sm:px-5 sm:text-base"
    : "min-h-12 px-5 text-base";
  const outline = cn(buttonVariants({ appearance: "outline" }), onInk.outline);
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
    <p data-slot="now-next" className="m-0 basis-full text-meta text-ink-muted">
      Next: {formatDate(following.date)} ·{" "}
      {following.plan.type === "strength" && following.plan.routine ? (
        <Button
          className={cn(textLinkVariants(), "text-ink-foreground")}
          // Apart from that day's own link, which also names the routine.
          aria-label={`${following.plan.routine.name}, next on ${formatDate(following.date)}`}
          render={
            <Link
              to="/"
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
          className={cn(textLinkVariants(), "text-ink-foreground")}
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
      className="grid min-w-0 gap-4 lg:gap-6"
    >
      <Session
        expression={dayKet(inProgress ? "inProgress" : info.state)}
        title={info.name}
        eyebrow={
          <>
            {day === today ? weekCopy.today : formatShortDate(day)} ·{" "}
            {done || rest || state !== "planned"
              ? planStateLabel(state, Boolean(plan.id))
              : routine
                ? plan.intro
                  ? "Introduction"
                  : "Strength"
                : "Run"}
          </>
        }
        description={summary || sessionFactsText(facts)}
      >
        {!showPlan ? null : routine && prescription ? (
          <>
            <div className={actionsClass}>
              <Button
                className={cn(action, actionSize)}
                disabled={starting || Boolean(active)}
                onClick={() => begin(prescription.workoutDate)}
              >
                <Icon name="play" size={16} />
                {starting ? "Opening workout…" : prescription.label}
              </Button>
              {day < today && (
                <Button
                  className={outline}
                  disabled={starting || Boolean(active)}
                  onClick={() => begin(today)}
                >
                  Do this workout today
                </Button>
              )}
            </div>
            {prescription.note && (
              <p className={noteClass}>{prescription.note}</p>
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
      </Session>
      {timeline && !done && (
        <div
          data-slot="day-run-preview"
          className="rounded-2xl border border-border bg-card p-4"
        >
          <RunTimelineBar timeline={timeline} size="compact" showFormula />
        </div>
      )}
      {routine && showPlan ? (
        <WorkoutList routine={routine} intro={plan.intro} />
      ) : result?.kind === "workout" ? (
        <LoggedList workout={result} />
      ) : null}
    </article>
  );
}
