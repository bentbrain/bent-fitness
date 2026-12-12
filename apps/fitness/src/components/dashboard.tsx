import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import {
  completedActivity,
  dateSearch,
  formatShortDate,
  mondayOf,
  totals,
  type RecordEntry,
} from "@bent/fitness-contracts/domain";
import {
  dayInfo,
  weekCopy,
  weekDayDisplay,
  weekDays,
  weekRings,
  weekSessionRows,
} from "@bent/fitness-contracts/week";
import { dateNav } from "@bent/fitness-contracts/date-nav";
import { targetStatus } from "@bent/fitness-contracts/food-rings";
import { useAccount } from "./account-context";
import { DateNav } from "./date-nav";
import { FoodRings } from "./food-totals";
import { Icon } from "./icons";
import { SessionFactsLine } from "./session-facts";
import { Card } from "./ui/card";
import { Page, PageTitle } from "./ui/page";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";
import { FoodArc, TotalsRing } from "./ui/totals-ring";

export const dashboardGrid =
  "grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.86fr)_minmax(340px,1fr)] lg:gap-6";
export const dashboardHeading =
  "flex min-h-18 items-center justify-between gap-2 lg:min-h-24";

export function Dashboard({
  title,
  actions,
  aside,
  dock,
  editingWeek = false,
  children,
}: {
  title: "Week" | "Exercises" | "Food" | "Progress" | "Bodyweight";
  actions?: ReactNode;
  aside?: ReactNode;
  dock?: ReactNode;
  editingWeek?: boolean;
  children: ReactNode;
}) {
  const { sync, date, today } = useAccount();
  const [full, setFull] = useState(false);
  const monday = mondayOf(date);
  const path =
    title === "Food" ? "/food" : title === "Bodyweight" ? "/body" : "/";
  const week = title === "Week";
  const overview = !week && path === "/" ? dateNav("week", date, today) : null;
  return (
    <Page className="gap-0" data-feedback-private data-feedback-redact>
      <header data-slot="page-header" className={dashboardHeading}>
        <div className="flex min-w-0 items-center gap-3">
          <PageTitle>{title}</PageTitle>
          <span className="border-l border-border-strong pl-3 text-sm font-medium text-muted-foreground max-sm:hidden">
            {formatShortDate(date)}
          </span>
        </div>
        <div data-slot="page-actions" className="flex items-center gap-3">
          {week && !editingWeek && (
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
          )}
          {actions ??
            (!week && (
              <Button
                className="flex items-center gap-1 text-sm font-semibold text-foreground no-underline hover:underline"
                render={<Link to="/" search={dateSearch(date, today)} />}
              >
                View week <Icon name="forward" size={14} />
              </Button>
            ))}
        </div>
      </header>
      <div className={dashboardGrid}>
        {aside || (
          <div
            data-slot="week-list-pane"
            className={cn(
              "grid min-w-0 gap-5 lg:sticky lg:top-[calc(var(--header)+1rem)] lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100dvh-var(--header)-2rem)] lg:overflow-y-auto",
              overview && "max-lg:hidden",
            )}
          >
            <Card
              as="aside"
              data-slot="planner"
              className="min-w-0 gap-0 rounded-2xl shadow-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0"
            >
              {overview ? (
                <div className="grid min-h-16 content-center justify-items-center rounded-xl bg-muted">
                  <h2 className="text-card-title font-bold">
                    {overview.title}
                  </h2>
                  <span className="text-meta text-muted-foreground">
                    {overview.detail}
                  </span>
                </div>
              ) : (
                <DateNav
                  path={path}
                  screen={
                    path === "/food"
                      ? "food"
                      : path === "/body"
                        ? "body"
                        : "week"
                  }
                />
              )}
              {/* On phones the editable days replace the read-only overview. */}
              <div className={cn("contents", editingWeek && "max-lg:hidden")}>
                <WeekTotals monday={monday} records={sync.records} />
                <WeekList
                  path={path}
                  monday={monday}
                  full={full}
                  onChoose={() => setFull(false)}
                />
              </div>
            </Card>
            {path !== "/food" && <FoodSummary />}
          </div>
        )}
        <div
          data-slot={week ? "week-main" : "dashboard-main"}
          className="grid min-w-0 content-start gap-4 lg:col-start-1 lg:row-start-1 lg:gap-6"
        >
          {children}
        </div>
        {/* The dock can stick across the planner and the day when they stack. */}
        {dock}
      </div>
    </Page>
  );
}
/**
 * The days of the week as one list.
 * Each row reads as one sentence, such as "Wed 7 Jan 2026: Strength B, Not
 * recorded", so the circles and swatches inside are hidden.
 */
function WeekList({
  path,
  monday,
  full,
  onChoose,
}: {
  path: "/" | "/food" | "/body";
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
          "m-0 grid list-none gap-1 p-0",
          !full && "max-lg:grid-cols-7",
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
                  "flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-foreground no-underline transition-colors hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:ring-1 aria-[current=page]:ring-border lg:aria-[current=page]:shadow-[inset_3px_0_0_var(--volt)]",
                  !full &&
                    "max-lg:min-h-20 max-lg:flex-col max-lg:justify-center max-lg:gap-1 max-lg:border max-lg:border-border max-lg:bg-card max-lg:px-0 max-lg:py-1.5 max-lg:aria-[current=page]:bg-accent max-lg:aria-[current=page]:ring-accent-border",
                )}
                render={
                  <Link
                    to={path}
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
                    "flex w-16.5 flex-none items-center gap-1.5",
                    !full && "max-lg:w-full max-lg:flex-col max-lg:gap-0.5",
                  )}
                >
                  <span className="w-8 text-center text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
                    {weekday}
                  </span>
                  <span
                    className={cn(
                      "grid size-7 flex-none place-items-center rounded-full text-[0.9375rem] font-bold tabular-nums",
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
                        className="flex min-w-0 items-center gap-2"
                      >
                        <SessionSwatch kind={session.kind} />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-sm font-semibold">
                            {session.name}
                          </span>
                          <SessionFactsLine
                            facts={session.facts}
                            kind={session.kind}
                            className="text-muted-foreground"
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
                      <span className="flex-1 text-sm font-semibold text-muted-foreground">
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

const ringSize = 34;
const ringStroke = 5;

const ringNameClass =
  "text-xs font-medium text-secondary-foreground max-sm:mt-0.5";
const ringItemClass = "flex flex-col items-center gap-1 sm:flex-row sm:gap-1.5";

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
      className="flex min-h-20 items-center justify-around gap-2 py-3 sm:min-h-15"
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

function FoodSummary() {
  const { sync, settings, date, today } = useAccount();
  const t = totals(sync.records, date);
  return (
    <Card className="min-w-0 gap-0 rounded-2xl p-5 shadow-none max-lg:hidden">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold tracking-tight">Food</h2>
        <Button
          className="inline-flex items-center gap-1 text-sm font-semibold text-foreground no-underline hover:underline"
          render={
            <Link
              to="/food"
              search={dateSearch(date, today)}
              hash="meal-form"
            />
          }
        >
          <Icon name="plus" size={15} />
          Add meal
        </Button>
      </div>
      <Button
        className="flex items-center gap-4 text-left text-sm font-medium text-muted-foreground tabular-nums no-underline"
        render={<Link to="/food" search={dateSearch(date, today)} />}
      >
        <FoodRings
          className="size-17 lg:size-18"
          fill={false}
          calorieStatus={targetStatus(
            t.calories,
            settings.calories,
            "calories",
          )}
          proteinStatus={targetStatus(t.protein, settings.protein, "protein")}
        />
        <span className="grid gap-1">
          <span>
            <strong className="text-kcal-text">
              {Math.round(t.calories).toLocaleString("en-AU")}
            </strong>{" "}
            / {settings.calories.toLocaleString("en-AU")} kcal
          </span>
          <span>
            <strong className="text-done-soft-foreground">
              {Math.round(t.protein)}
            </strong>{" "}
            / {settings.protein} g protein
          </span>
        </span>
      </Button>
    </Card>
  );
}
