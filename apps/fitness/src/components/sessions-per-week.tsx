import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { dateSearch } from "@bent/fitness-contracts/domain";
import { planStateLabels, sessionKinds } from "@bent/fitness-contracts/logbook";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  dayPlanDetail,
  dayPlanLabel,
  weekPlanCopy,
  weekPlanCount,
  weekPlanCountLabel,
  weekPlanDate,
  weekPlanDayLetters,
  weekPlanHeadline,
  weekPlanRowLabel,
  weekPlanTitle,
} from "@bent/fitness-contracts/progress";
import type { WeekPlan, WeekPlanDay } from "@bent/fitness-contracts/progress";
import { weekdays } from "@bent/fitness-contracts/running";
import { sessionKindName } from "@bent/fitness-contracts/week";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { useAccount } from "./account-context";
import { SessionMark, TodayRing } from "@/components/ui/session-mark";

/** A green disc with a check, beside a week whose plan is met. */
function MetCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      className={cn("size-3 flex-none sm:size-3.5", className)}
    >
      <circle cx="8" cy="8" r="8" className="fill-done" />
      <path
        d="M4.6 8.3l2.2 2.2 4.6-4.7"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="stroke-done-foreground"
      />
    </svg>
  );
}

/** This week's planned sessions done, large, with what's not recorded and still to go beside it. */
function Headline({ week }: { week: WeekPlan }) {
  const headline = weekPlanHeadline(week);
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        <p className="m-0 text-[0.8125rem] font-semibold text-muted-foreground">
          {weekPlanTitle(week)}
        </p>
        <p className="m-0 font-mono text-[1.875rem] leading-none font-bold tracking-tight">
          {headline.done}
          <span className="font-sans text-base font-semibold tracking-normal text-muted-foreground">
            {` ${headline.of}`}
          </span>
        </p>
      </div>
      <p className="m-0 text-right text-xs leading-4 font-semibold">
        {headline.notRecorded && (
          <span className="block text-missed-soft-foreground">
            {headline.notRecorded}
          </span>
        )}
        {headline.toGo && (
          <span className="block text-muted-foreground">{headline.toGo}</span>
        )}
        {week.met && (
          <span className="flex items-center justify-end gap-1 text-done-soft-foreground">
            <MetCheck />
            {weekPlanCopy.planMet}
          </span>
        )}
      </p>
    </div>
  );
}

/** A day's mark: its first session's letter, with "+1" when more share the day, or a dot on a rest day. */
function DayMark({ day }: { day: WeekPlanDay }) {
  const [first, ...more] = day.sessions;
  if (!first)
    return (
      <span className="grid size-7 place-items-center sm:size-9">
        <span className="size-1 rounded-full bg-border-strong" />
      </span>
    );
  return (
    <SessionMark
      kind={first.kind}
      state={first.state}
      badge={more.length ? `+${more.length}` : first.added ? "+" : undefined}
    />
  );
}

/** The key: each session letter shown, then the state shapes and today's ring. */
function Key({ kinds }: { kinds: SessionKind[] }) {
  const { settings } = useAccount();
  const sample = kinds[0] ?? "a";
  const item = "flex items-center gap-1.5";
  return (
    <div
      className="mt-4 grid gap-1.5 text-[0.6875rem] font-semibold text-muted-foreground"
      aria-hidden="true"
    >
      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
        {kinds.map((kind) => (
          <span key={kind} className={item}>
            <SessionMark kind={kind} state="done" size="key" />
            {sessionKindName(settings, kind)}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5">
        <span className={item}>
          <SessionMark kind={sample} state="done" size="key" />
          {planStateLabels.done}
        </span>
        <span className={item}>
          <SessionMark kind={sample} state="planned" size="key" />
          {planStateLabels.planned}
        </span>
        <span className={item}>
          <SessionMark kind={sample} state="notRecorded" size="key" />
          {planStateLabels.notRecorded}
        </span>
        <span className={item}>
          <span className="grid size-3.5 place-items-center rounded-full bg-card text-[0.5625rem] font-bold text-foreground ring-1 ring-border-strong">
            +
          </span>
          {weekPlanCopy.added}
        </span>
        <span className={item}>
          <span className="size-3.5 rounded-[5px] border-[1.5px] border-foreground" />
          {weekPlanCopy.today}
        </span>
      </div>
    </div>
  );
}

const moves = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
} as const;

/** A cell that arrow keys reach without adding a Tab stop. */
const cellTarget = (row: number, col: number) =>
  ({ "data-row": row, "data-col": col, tabIndex: -1 }) as const;

const focusRing =
  "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

/**
 * Arrow keys move between the grid's cells: left and right along a week,
 * up and down to the nearest cell in the week before or after.
 */
function moveFocus(event: KeyboardEvent<HTMLTableElement>) {
  if (!(event.key in moves)) return;
  const [rows, cols] = moves[event.key as keyof typeof moves];
  const from =
    event.target instanceof HTMLElement
      ? event.target.closest<HTMLElement>("[data-row]")
      : null;
  if (!from) return;
  const row = Number(from.dataset.row) + rows;
  const col = Number(from.dataset.col);
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(`[data-row="${row}"]`),
  ];
  const colOf = (item: HTMLElement) => Number(item.dataset.col);
  const next = cols
    ? cols > 0
      ? items.find((item) => colOf(item) > col)
      : [...items].reverse().find((item) => colOf(item) < col)
    : items.reduce<HTMLElement | undefined>(
        (best, item) =>
          !best || Math.abs(colOf(item) - col) < Math.abs(colOf(best) - col)
            ? item
            : best,
        undefined,
      );
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/**
 * Sessions per week as a Monday-to-Sunday grid, one row per week with this
 * week last. Each session is a lettered square in its session colour and
 * state shape, a rest day is a dot and today has a thin ring. The Done
 * column counts planned sessions done, with added ones apart, and a check
 * once the plan is met. A week's row opens it on Week. A day with more
 * than one session lists them all when pressed.
 */
export function SessionsPerWeek({ weeks }: { weeks: WeekPlan[] }) {
  const { today } = useAccount();
  const navigate = useNavigate();
  const [open, setOpen] = useState<string | null>(null);
  const detailId = useId();
  const hintId = useId();
  const current = weeks.find((week) => week.current);
  const shown = new Set(
    weeks.flatMap((week) =>
      week.days.flatMap((day) => day.sessions.map(({ kind }) => kind)),
    ),
  );
  const openDay = weeks
    .flatMap((week) => week.days)
    .find((day) => day.date === open);
  const todayColumn = current?.days.findIndex((day) => day.date === today);
  const openWeek = (week: WeekPlan) => (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("a, button"))
      return;
    void navigate({
      to: "/",
      search: dateSearch(weekPlanDate(week, today), today),
    });
  };
  return (
    <div
      data-slot="sessions-per-week"
      className="rounded-xl border border-border bg-card p-3.5 shadow-card sm:p-4"
    >
      {current && <Headline week={current} />}
      <table
        className="mt-3 w-full table-fixed border-separate border-spacing-y-0.5"
        onKeyDown={moveFocus}
      >
        <thead>
          <tr className="text-[0.625rem] font-semibold text-muted-foreground sm:text-[0.6875rem]">
            <th scope="col" className="w-11 pb-1 sm:w-18">
              <span className="sr-only">Week</span>
            </th>
            {weekdays.map((name, index) => (
              <th
                key={name}
                scope="col"
                className={cn(
                  "pb-1 text-center",
                  index === todayColumn && "text-foreground",
                )}
              >
                <span aria-hidden="true" className="sm:hidden">
                  {weekPlanDayLetters[index]}
                </span>
                <span aria-hidden="true" className="max-sm:hidden">
                  {name.slice(0, 3)}
                </span>
                <span className="sr-only">{name}</span>
              </th>
            ))}
            <th scope="col" className="w-12 pr-1 pb-1 text-right sm:w-16">
              {weekPlanCopy.done}
            </th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, row) => {
            const count = weekPlanCount(week);
            return (
              <tr
                key={week.monday}
                data-current={week.current || undefined}
                onClick={openWeek(week)}
                className={cn(
                  "cursor-pointer *:py-1 *:first:rounded-l-xl *:last:rounded-r-xl hover:*:bg-muted/60",
                  week.current && "*:bg-muted",
                )}
              >
                <th scope="row" className="pl-1 text-left">
                  <Button
                    className={cn(
                      "block rounded-sm text-left text-[0.625rem] leading-tight font-semibold no-underline sm:text-[0.6875rem]",
                      week.current
                        ? "text-foreground"
                        : "text-muted-foreground",
                    )}
                    render={
                      <Link
                        to="/"
                        search={dateSearch(weekPlanDate(week, today), today)}
                        data-row={row}
                        data-col={0}
                        aria-describedby={hintId}
                      />
                    }
                  >
                    <span aria-hidden="true">{weekPlanRowLabel(week)}</span>
                    <span className="sr-only">{weekPlanTitle(week)}</span>
                  </Button>
                </th>
                {week.days.map((day, index) => {
                  const label = dayPlanLabel(day);
                  const mark = (
                    <TodayRing today={day.date === today}>
                      <DayMark day={day} />
                    </TodayRing>
                  );
                  const multiple = day.sessions.length > 1;
                  return (
                    <td
                      key={day.date}
                      {...(!multiple && cellTarget(row, index + 1))}
                      className={cn("text-center", !multiple && focusRing)}
                    >
                      {multiple ? (
                        <Button
                          data-row={row}
                          data-col={index + 1}
                          aria-expanded={open === day.date}
                          aria-controls={detailId}
                          onClick={() =>
                            setOpen(open === day.date ? null : day.date)
                          }
                          className="cursor-pointer rounded-[11px] align-middle"
                        >
                          {mark}
                          <span className="sr-only">{label}</span>
                        </Button>
                      ) : (
                        <>
                          <span className="align-middle">{mark}</span>
                          <span className="sr-only">{label}</span>
                        </>
                      )}
                    </td>
                  );
                })}
                <td
                  {...cellTarget(row, week.days.length + 1)}
                  className={cn("pr-1 text-right", focusRing)}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "inline-flex flex-col items-end font-mono text-[0.6875rem] leading-tight font-semibold sm:text-xs",
                      week.met
                        ? "text-done-soft-foreground"
                        : week.current
                          ? "text-foreground"
                          : "text-muted-foreground",
                    )}
                  >
                    <span className="flex items-center gap-1">
                      {count.count}
                      {week.met && <MetCheck />}
                    </span>
                    {count.added && (
                      <span className="text-muted-foreground">
                        {count.added}
                      </span>
                    )}
                  </span>
                  <span className="sr-only">{weekPlanCountLabel(week)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p id={hintId} hidden>
        {weekPlanCopy.rowHint}
      </p>
      <p
        id={detailId}
        aria-live="polite"
        className={cn(
          "m-0 text-[0.8125rem] font-semibold text-foreground",
          openDay && "mt-2",
        )}
      >
        {openDay ? dayPlanDetail(openDay) : ""}
      </p>
      <Key kinds={sessionKinds.filter((kind) => shown.has(kind))} />
    </div>
  );
}
