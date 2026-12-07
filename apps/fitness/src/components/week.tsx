import {
  runningContract,
  runCopy,
  runTimeline,
} from "@bent/fitness-contracts/running";
import { dayKet } from "@bent/fitness-contracts/ket";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState } from "@bent/fitness-contracts/logbook";
import { useEffect, useRef, useState } from "react";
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
  dayCards,
  dayInfo,
  isActiveSession,
  planStateOf,
  recordedText,
  sessionFacts,
  sessionFactsText,
  sessionKindOf,
  sessionName,
  unmatchedRecordedText,
  unmatchedResults,
  weekCopy,
  weekDays,
  weekRings,
  weekSessionRows,
} from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ProposalNotice } from "./plan-proposal";
import { RunTimelineBar } from "./run-plan";
import { DateNav } from "./date-nav";
import { ExerciseHelp, prescriptionText } from "./exercises";
import { Icon } from "./icons";
import { Ket } from "./ket";
import { useStartWorkout } from "./start-workout";
import { EditWeekButton, WeekEditor } from "./week-editor";
import type { WeekMessage } from "./week-editor";
import { SessionFactsLine } from "./session-facts";
import { cn } from "@bent/ui/utils";
import { Card } from "./ui/card";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { textLinkVariants } from "./ui/text-link";
import { TotalsRing } from "./ui/totals-ring";

/**
 * The week: a dense list of days beside the selected day. From 1024px the
 * list is a pane on the left and the day fills the right; on phones the day
 * follows the list.
 */
export function WeekScreen() {
  const { sync, date, settings, today } = useAccount();
  const monday = mondayOf(date);
  const workout = useStartWorkout();
  const info = dayInfo(settings, completedActivity(sync.records), date, today);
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
  // Focus follows the switch between the Edit and Done buttons.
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
      className="grid min-w-0 wrap-anywhere lg:min-h-[calc(100dvh-var(--header)-env(safe-area-inset-top))] lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]"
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
            <EditWeekButton
              ref={edit}
              // Older stored records contracts can't hold a day's added sessions.
              disabled={sync.storedContract < multipleSessionsContract}
              onClick={() => toggle(true)}
            />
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
          <WeekList monday={monday} />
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
          {workout.active && <ResumePanel record={workout.active} />}
          {dayCards(info, date, workout.active?.data).map((card, index) => (
            <DayPanel
              key={card.plan.id ?? "day"}
              day={date}
              info={card}
              recorded={index === 0 ? recordedText(info, date, today) : null}
              showExercises={info.sessions.length <= 1}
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
function WeekList({ monday }: { monday: string }) {
  const { settings, sync, today, date } = useAccount();
  const activity = completedActivity(sync.records);
  const active = sync.records.find(
    (record) => record.data.kind === "workout" && !record.data.finishedAt,
  )?.data;
  return (
    <nav data-slot="week-board" aria-label="Training week">
      <ol className="m-0 list-none divide-y divide-border border-y border-border p-0">
        {weekDays(monday).map((day) => {
          const info = dayInfo(settings, activity, day, today);
          const selected = day === date;
          const isToday = day === today;
          const [weekday = "", number = ""] = formatShortDate(day).split(" ");
          const surface = selected ? "volt" : "card";
          const sessions = weekSessionRows(
            settings,
            info,
            day,
            sync.records,
            active,
          ).map((row) => ({
            ...row,
            spoken: [
              row.name,
              planStateLabel(row.state, row.added).toLowerCase(),
              sessionFactsText(row.facts),
            ]
              .filter(Boolean)
              .join(", "),
          }));
          const label = [
            formatDate(day),
            isToday ? "today" : undefined,
            ...(sessions.length
              ? sessions.map(({ spoken }) => spoken)
              : [
                  info.state === "done"
                    ? `${weekCopy.rest}, ${info.status.toLowerCase()}`
                    : weekCopy.rest,
                ]),
          ]
            .filter(Boolean)
            .join(", ");
          return (
            <li key={day}>
              <Button
                className="group flex min-h-16 items-center gap-3 px-gutter py-2.5 text-foreground no-underline transition-colors hover:bg-muted aria-[current=page]:bg-volt aria-[current=page]:text-volt-foreground sm:min-h-12"
                render={
                  <Link
                    to="/"
                    search={dateSearch(day, today)}
                    activeOptions={{ exact: true }}
                    aria-current={selected ? "page" : undefined}
                    aria-label={label}
                  />
                }
              >
                <span className="flex w-15 flex-none items-center gap-1.5">
                  <span className="w-8 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase group-aria-[current=page]:text-volt-foreground">
                    {weekday}
                  </span>
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-full text-[0.9375rem] font-bold tabular-nums",
                      isToday &&
                        "bg-emphasis text-emphasis-foreground group-aria-[current=page]:bg-volt-foreground group-aria-[current=page]:text-volt",
                    )}
                  >
                    {number}
                  </span>
                </span>
                <span className="grid min-w-0 flex-1 gap-2">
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
                            className="text-muted-foreground group-aria-[current=page]:text-volt-foreground sm:ml-auto"
                          />
                        </span>
                        <StatusCircle
                          state={session.state}
                          added={session.added}
                          surface={surface}
                          hidden
                        />
                      </span>
                    ))
                  ) : (
                    <span className="flex items-center gap-3">
                      <span className="size-2.5 flex-none" />
                      <span className="flex-1 text-[0.9375rem] font-semibold text-muted-foreground group-aria-[current=page]:text-volt-foreground">
                        {weekCopy.rest}
                      </span>
                      <StatusCircle
                        state={info.state === "done" ? "done" : "rest"}
                        surface={surface}
                        hidden
                      />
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

/** The day's food as one arc in the emphasis colour, with the kcal inside. */
function FoodArc({ calories, target }: { calories: number; target: number }) {
  const radius = (ringSize - ringStroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = target > 0 ? Math.min(1, calories / target) : 0;
  const centre = ringSize / 2;
  return (
    <span className="relative inline-grid flex-none place-items-center">
      <svg
        width={ringSize}
        height={ringSize}
        viewBox={`0 0 ${ringSize} ${ringSize}`}
        fill="none"
        aria-hidden="true"
        focusable="false"
        className="col-start-1 row-start-1 -rotate-90"
      >
        <circle
          cx={centre}
          cy={centre}
          r={radius}
          strokeWidth={ringStroke}
          className="stroke-border"
        />
        {share > 0 && (
          <circle
            cx={centre}
            cy={centre}
            r={radius}
            strokeWidth={ringStroke}
            strokeLinecap="round"
            strokeDasharray={`${share * circumference} ${circumference}`}
            className="stroke-emphasis"
          />
        )}
      </svg>
      <span className="col-start-1 row-start-1 font-mono text-[0.6875rem] leading-none font-semibold tabular-nums">
        {Math.round(calories)}
      </span>
    </span>
  );
}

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
        <FoodArc calories={food.calories} target={settings.calories} />
        <span className={ringNameClass}>{weekCopy.kcal}</span>
      </Button>
    </section>
  );
}

const actionsClass = "flex flex-wrap gap-2 [&>*]:flex-auto sm:[&>*]:flex-none";
const noteClass = "m-0 max-w-prose text-[0.9375rem] text-secondary-foreground";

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
      <article
        data-slot="resume-panel"
        aria-label={label}
        className="mt-2 grid min-w-0 content-start"
      >
        <header className="grid gap-4 px-gutter pt-4 pb-6 lg:gap-5 lg:pb-7">
          <div className="flex min-w-0 items-center gap-3 lg:gap-4">
            <h2 className="m-0 min-w-0 text-[2.25rem] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance lg:text-[3.25rem]">
              {workout.name}
            </h2>
            <StatusCircle state="inProgress" size={24} surface="page" />
          </div>
          <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.9375rem] text-muted-foreground tabular-nums">
            <SessionFactsLine facts={facts} kind={kind} size="lg" />
            {elapsed}
          </p>
          <div className={actionsClass}>{resume}</div>
        </header>
        <SessionEdge kind={kind} />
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
 * The selected day: its title at 52 px beside its status circle, facts as
 * icons with numbers, its actions, the 4 px session-colour edge, and then
 * the exercises or the run.
 */
function DayPanel({
  day,
  info,
  recorded,
  showExercises,
  workout: { start, starting, active },
}: {
  day: string;
  info: ReturnType<typeof dayCards>[number];
  recorded: string | null;
  showExercises: boolean;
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
    plan.type === "run" && plan.run ? runTimeline(plan.run) : undefined;
  return (
    <article
      data-slot="now-panel"
      data-state={info.state}
      className="mt-2 grid min-w-0 content-start"
    >
      <header className="grid gap-4 px-gutter pt-4 pb-6 lg:gap-5 lg:pb-7">
        <div className="flex min-w-0 items-center gap-3 lg:gap-4">
          <h2 className="m-0 min-w-0 text-[2.25rem] leading-[1.05] font-extrabold tracking-[-0.035em] text-balance lg:text-[3.25rem]">
            {info.name}
          </h2>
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
        </div>
        {kind && (
          <p className="m-0 text-muted-foreground">
            <SessionFactsLine facts={facts} kind={kind} size="lg" />
            <span className="sr-only">{sessionFactsText(facts)}</span>
          </p>
        )}
        {done ? null : routine ? (
          <>
            <div className={actionsClass}>
              {day === today && (
                <Button
                  className={cn(
                    buttonVariants({ appearance: "primary" }),
                    "min-h-12 px-5 text-base",
                  )}
                  disabled={starting || Boolean(active)}
                  onClick={() => start(routine, today, linkedId)}
                >
                  <Icon name="play" size={16} />
                  {starting ? "Opening workout…" : "Start workout"}
                </Button>
              )}
              <Button
                className={cn(
                  day === today
                    ? outline
                    : buttonVariants({ appearance: "primary" }),
                  "min-h-12 px-5 text-base",
                )}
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
            {!timeline && <p className={noteClass}>{runCopy.easy}</p>}
            <div className={actionsClass}>
              <Button
                className={cn(
                  buttonVariants({ appearance: "primary" }),
                  "min-h-12 px-5 text-base",
                )}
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
      <SessionEdge kind={kind} />
      {timeline && !done && (
        <div data-slot="day-run-preview" className="px-gutter pt-6">
          <RunTimelineBar timeline={timeline} size="compact" showFormula />
        </div>
      )}
      {showExercises && routine && !done && (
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
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 py-3"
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
