import {
  runningContract,
  runCopy,
  runTimeline,
} from "@bent/fitness-contracts/running";
import { dayKet } from "@bent/fitness-contracts/ket";
import { planStateLabel } from "@bent/fitness-contracts/logbook";
import type { PlanState } from "@bent/fitness-contracts/logbook";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import {
  addDays,
  completedActivity,
  dateSearch,
  effectivePrescription,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
  mondayOf,
  nextSession,
  regularSessionId,
  settingsId,
  totals,
} from "@bent/fitness-contracts/domain";
import type { RecordEntry, Workout } from "@bent/fitness-contracts/domain";
import { elapsedSeconds, formatDuration } from "@bent/fitness-contracts/timing";
import {
  dayCards,
  dayInfo,
  daySessionLimitReached,
  isActiveSession,
  planStateOf,
  recordedText,
  removableDaySessions,
  removeDaySession,
  saveExtraSession,
  sessionCopy,
  sessionFacts,
  sessionFactsText,
  sessionKindOf,
  sessionName,
  strayActiveWorkout,
  unmatchedRecordedText,
  unmatchedResults,
  weekCopy,
  weekDays,
  weekRings,
} from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ProposalNotice } from "./plan-proposal";
import { RunTimelineBar } from "./run-plan";
import { DateBar } from "./date-bar";
import { ExerciseHelp, prescriptionText } from "./exercises";
import { Icon } from "./icons";
import { Ket } from "./ket";
import { useStartWorkout } from "./start-workout";
import { ReorganiseWeek } from "./reorganise-week";
import { SessionFactsLine } from "./session-facts";
import { cn } from "@bent/ui/utils";
import { Card, CardHeader, CardTitle } from "./ui/card";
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
          className="flex h-18 items-center gap-3 px-gutter lg:h-20"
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
        </div>
        <WeekTotals monday={monday} records={sync.records} />
        <WeekToolbar monday={monday} />
        <WeekList monday={monday} />
        <RotationNote />
      </div>
      <div
        data-slot="week-main"
        className="grid min-w-0 content-start gap-0 pb-8"
      >
        {/* The date bar stays mounted, so it keeps focus as the day
            changes. */}
        <div className="px-gutter pt-5 lg:pt-6">
          <DateBar path="/" />
        </div>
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

const stepClass = cn(
  buttonVariants({ appearance: "ghost", size: "icon" }),
  "size-9 text-foreground",
);

/**
 * The days of the week as one list, with steps to the weeks either side.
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
      <div className="absolute top-0 right-0 flex h-18 items-center gap-0.5 pr-[calc(var(--spacing-gutter)-0.5rem)] lg:h-20">
        <Button
          className={stepClass}
          render={
            <Link
              to="/"
              search={dateSearch(addDays(date, -7), today)}
              activeOptions={{ exact: true }}
            />
          }
        >
          <Icon name="back" size={18} />
          <span className="sr-only">{weekCopy.previousWeek}</span>
        </Button>
        <p className="m-0 text-[0.9375rem] font-semibold whitespace-nowrap tabular-nums">
          {formatShortDate(monday).replace(/^\S+ /, "")} –{" "}
          {formatShortDate(addDays(monday, 6)).replace(/^\S+ /, "")}
        </p>
        <Button
          className={stepClass}
          render={
            <Link
              to="/"
              search={dateSearch(addDays(date, 7), today)}
              activeOptions={{ exact: true }}
            />
          }
        >
          <span className="sr-only">{weekCopy.nextWeek}</span>
          <Icon name="forward" size={18} />
        </Button>
      </div>
      <ol className="m-0 list-none divide-y divide-border border-y border-border p-0">
        {weekDays(monday).map((day) => {
          const info = dayInfo(settings, activity, day, today);
          const selected = day === date;
          const isToday = day === today;
          const [weekday = "", number = ""] = formatShortDate(day).split(" ");
          const surface = selected ? "volt" : "card";
          const sessions = info.sessions.map((session) => {
            const facts = sessionFacts(session, sync.records);
            const state = planStateOf(
              session.state,
              isActiveSession(active, day, session.plan),
            );
            const added = Boolean(session.plan.id);
            return {
              key: session.plan.id ?? "regular",
              name: session.name,
              kind: sessionKindOf(settings, session.plan),
              facts,
              state,
              added,
              spoken: [
                session.name,
                planStateLabel(state, added).toLowerCase(),
                sessionFactsText(facts),
              ]
                .filter(Boolean)
                .join(", "),
            };
          });
          // A workout started from another day's plan shows on its own date.
          const stray = strayActiveWorkout(
            active,
            day,
            info.sessions.map(({ plan }) => plan),
          );
          if (stray?.kind === "workout") {
            const sets = stray.exercises.flatMap((exercise) => exercise.sets);
            const facts = {
              kind: "sets",
              done: sets.filter((set) => set.done).length,
              total: sets.length,
            } as const;
            const routine = settings.routines.find(
              ({ id }) => id === stray.routineId,
            );
            sessions.push({
              key: "active",
              name: stray.name,
              kind: sessionKindOf(settings, { type: "strength", routine }),
              facts,
              state: "inProgress",
              added: true,
              spoken: [
                stray.name,
                planStateLabel("inProgress", true).toLowerCase(),
                sessionFactsText(facts),
              ].join(", "),
            });
          }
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

/** Adding sessions to the selected day and reorganising the week. */
function WeekToolbar({ monday }: { monday: string }) {
  const { sync, date, today } = useAccount();
  return (
    <div
      data-slot="week-toolbar"
      className="grid gap-3 px-gutter py-2.5 empty:hidden"
    >
      <div className="flex flex-wrap items-center justify-end gap-1">
        {date >= today && sync.storedContract >= multipleSessionsContract && (
          <SessionActions key={date} day={date} />
        )}
        <ReorganiseWeek monday={monday} />
      </div>
    </div>
  );
}

/** The repeating week's rotation, with a link to change it. */
function RotationNote() {
  const { settings } = useAccount();
  return (
    <p
      data-slot="rotation-note"
      className="m-0 px-gutter py-4 text-meta text-muted-foreground"
    >
      Repeating strength days take turns through{" "}
      {settings.routines.map((routine) => routine.name).join(", ")} in calendar
      order.{" "}
      <Button
        className={cn(textLinkVariants(), "font-semibold text-foreground")}
        aria-label="Edit repeating week"
        render={<Link to="/schedule" search={{}} />}
      >
        {weekCopy.edit}
      </Button>
    </p>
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

function SessionActions({ day }: { day: string }) {
  const { settings, sync, today } = useAccount();
  const [mode, setMode] = useState<"add" | "edit" | null>(null);
  const [error, setError] = useState("");
  const removable = removableDaySessions(settings, day, today, sync.records);
  const full = daySessionLimitReached(settings, day);
  function toggle(next: "add" | "edit") {
    setError("");
    setMode(mode === next ? null : next);
  }
  function remove(choice: (typeof removable)[number]) {
    const latest = sync.latest(settingsId);
    if (latest?.data?.kind !== "settings") return setError(sessionCopy.failed);
    const result = removeDaySession(
      latest.data,
      day,
      today,
      sync.records,
      choice,
    );
    if ("error" in result) setError(result.error);
    else if (!sync.put(result.settings, settingsId, latest.revision))
      setError(sessionCopy.failed);
    else setError("");
  }
  function add(routine?: (typeof settings.routines)[number]) {
    const latest = sync.latest(settingsId);
    if (latest?.data?.kind !== "settings") return setError(sessionCopy.failed);
    const current =
      routine && latest.data.routines.find(({ id }) => id === routine.id);
    if (routine && !current) return setError(sessionCopy.unavailable);
    const id = crypto.randomUUID();
    const result = saveExtraSession(latest.data, day, today, sync.records, {
      add: current
        ? { id, type: "strength", routine: current }
        : { id, type: "run" },
    });
    if ("error" in result) setError(result.error);
    else if (!sync.put(result.settings, settingsId, latest.revision))
      setError(sessionCopy.failed);
    else {
      setMode(null);
      setError("");
    }
  }
  const errorText = error && (
    <p
      role="alert"
      className="m-0 text-meta font-semibold text-missed-soft-foreground"
    >
      {error}
    </p>
  );
  return (
    <div data-slot="day-session-actions" className="contents">
      <Button
        appearance="ghost"
        size="sm"
        aria-expanded={mode === "add"}
        onClick={() => toggle("add")}
      >
        <Icon name="plus" size={16} />
        {sessionCopy.add}
      </Button>
      {removable.length > 0 && (
        <Button
          appearance="ghost"
          size="sm"
          aria-expanded={mode === "edit"}
          onClick={() => toggle("edit")}
        >
          {sessionCopy.edit}
        </Button>
      )}
      {mode === "edit" && removable.length > 0 && (
        <Card
          as="section"
          aria-label={sessionCopy.edit}
          className="order-last basis-full gap-3"
        >
          <div className="flex flex-wrap gap-2">
            {removable.map((choice) => (
              <Button
                key={choice.id}
                appearance="outline"
                data-agent-confirm={`Removes ${choice.name} from ${formatDate(day)}`}
                onClick={() => remove(choice)}
              >
                {sessionCopy.remove(choice.name)}
              </Button>
            ))}
          </div>
          {errorText}
        </Card>
      )}
      {mode === "add" && (
        <Card
          as="section"
          aria-label={sessionCopy.add}
          className="order-last basis-full gap-3"
        >
          {full ? (
            <p className="m-0">{sessionCopy.limit}</p>
          ) : (
            <>
              <CardHeader>
                <CardTitle level="h2">{sessionCopy.addStrength}</CardTitle>
              </CardHeader>
              <div className="flex flex-wrap gap-2">
                {settings.routines.map((routine) => (
                  <Button
                    key={routine.id}
                    appearance="outline"
                    onClick={() => add(routine)}
                  >
                    <SessionSwatch
                      kind={sessionKindOf(settings, {
                        type: "strength",
                        routine,
                      })}
                    />
                    {routine.name}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button appearance="outline" onClick={() => add()}>
                  {sessionCopy.addRun}
                </Button>
                <Button
                  appearance="outline"
                  render={
                    <Link
                      to="/run"
                      search={{ ...dateSearch(day, today), addSession: true }}
                    />
                  }
                >
                  {sessionCopy.addStructuredRun}
                </Button>
              </div>
            </>
          )}
          {errorText}
        </Card>
      )}
    </div>
  );
}
