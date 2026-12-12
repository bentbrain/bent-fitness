import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Dialog } from "@ui-sdk/react/dialog";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import { Field, FieldLabel, Input } from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import { dateSearch } from "@bent/fitness-contracts/domain";
import {
  addMonths,
  calendarMonth,
  calendarYear,
  dateNav,
  dateNavCopy,
  dateShortcuts,
  monthOf,
  stepDay,
} from "@bent/fitness-contracts/date-nav";
import { weekCopy } from "@bent/fitness-contracts/week";
import type { DateScreen } from "@bent/fitness-contracts/date-nav";
import { useAccount } from "./account-context";
import { fits } from "./fields";
import { Icon } from "./icons";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";

type DatePath = "/" | "/food" | "/body";

const stepClass = cn(
  buttonVariants({ appearance: "ghost", size: "icon" }),
  "text-foreground",
);
const outlineClass = cn(
  buttonVariants({ appearance: "outline" }),
  "w-full border-border-strong",
);

/** Where focus was in a card as it left: a part of it, or the open calendar. */
type Part = "previous" | "next" | "chooser" | "sheet";

/**
 * Food and Bodyweight open afresh for each day, so a change of day remounts
 * the card. As a card leaves the page it notes its page, its day and where
 * focus was in it. The next card on that page reads the note once it has
 * mounted, after the old card has gone; with another day, it announces the
 * day and takes focus back. This covers the card's own changes and the
 * browser's Back and Forward alike.
 */
let left: { path: DatePath; date: string; part: Part | null } | null = null;

/**
 * The day Week, Food and Bodyweight show, in words: "Today" or "Fri 4 Dec"
 * over the full date or how far away it is, or the week on Week. ‹ and ›
 * step a day (a week on Week), the date opens the calendar, and on any
 * other day Back to today returns to the current date. Each
 * change adds a browser history entry and is announced.
 *
 * Week keeps Back to today beside the steps. Other screens reserve a row
 * below them. The date stays centred when the action is hidden.
 */
export function DateNav({
  path,
  screen,
  className,
}: {
  path: DatePath;
  screen: DateScreen;
  className?: string;
}) {
  const { date, today } = useAccount();
  const nav = dateNav(screen, date, today);
  const week = screen === "week";
  const root = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  // Reopened after a typed date, the calendar returns to the field.
  const [reopened, setReopened] = useState(false);
  // Closing sets this at once, before the change of day it may make.
  const showing = useRef(false);
  const show = (next: boolean) => {
    showing.current = next;
    setOpen(next);
  };
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      const note = left;
      left = null;
      // The day the page opened on isn't news.
      if (note?.path !== path || note.date === date) return;
      if (note.part === "sheet") {
        setReopened(true);
        show(true);
      } else if (note.part)
        root.current
          ?.querySelector<HTMLElement>(`[data-date-part=${note.part}]`)
          ?.focus();
    }
    // The live region is in the page before its words change, so screen
    // readers hear each new day.
    if (live.current) live.current.textContent = nav.announcement;
  }, [path, date, nav.announcement]);
  // The card's page and day, read as it leaves.
  const current = useRef({ path, date });
  current.current = { path, date };
  useLayoutEffect(
    () => () => {
      const focused = document.activeElement;
      const inside =
        root.current?.contains(focused) ||
        Boolean(focused?.closest("[data-date-sheet]"));
      left = {
        ...current.current,
        part: !inside
          ? null
          : showing.current
            ? "sheet"
            : // Back to today and the closed calendar hand focus to the date.
              ((focused?.closest<HTMLElement>("[data-date-part]")?.dataset
                .datePart as Part | undefined) ?? "chooser"),
      };
    },
    [],
  );
  return (
    <div
      ref={root}
      data-slot="date-nav"
      className={cn(
        week
          ? "flex items-center rounded-xl bg-muted px-1"
          : "grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-card p-1.5 shadow-card",
        className,
      )}
      data-feedback-private
      data-feedback-redact
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-1 motion-safe:transition-transform",
          week && "flex-1 gap-0",
          !week && !nav.away && "translate-y-[1.5625rem]",
        )}
      >
        <Step path={path} part="previous" step={nav.previous} />
        <Button
          data-date-part="chooser"
          className={cn(
            "@container grid min-h-11 min-w-0 flex-1 content-center rounded-md px-2 py-1 text-center transition-colors hover:bg-muted",
            week && "min-h-18 px-0 hover:bg-card",
          )}
          aria-haspopup="dialog"
          aria-label={nav.chooseLabel}
          onClick={() => {
            setReopened(false);
            show(true);
          }}
        >
          <span
            data-slot="date-label"
            className="grid min-w-0 justify-items-center"
          >
            <strong
              className={cn(
                "max-w-full truncate text-card-title font-bold",
                // A week's range, up to "28 Dec 2020 – 3 Jan 2021", shrinks
                // to fit a narrow card rather than lose its end.
                nav.title.includes("–") &&
                  "text-[min(1.0625rem,7.5cqi)] tracking-[-0.01em]",
                // After the size, which would otherwise replace it, so the
                // line keeps its height.
                "leading-6",
              )}
            >
              {nav.title}
            </strong>
            <span className="inline-flex max-w-full min-w-0 items-center gap-1 text-meta text-muted-foreground tabular-nums">
              <span className="truncate">{nav.detail}</span>
              <Icon name="down" size={14} />
            </span>
            {nav.chosen && (
              <span className="max-w-full truncate text-[min(0.8125rem,7.6cqi)] leading-[1.1375rem] text-muted-foreground tabular-nums">
                {nav.chosen}
              </span>
            )}
          </span>
        </Button>
        <Step path={path} part="next" step={nav.next} />
      </div>
      {nav.back ? (
        <Button
          className={cn(
            week
              ? "grid min-h-11 min-w-11 justify-items-center rounded-lg px-1 text-xs font-semibold text-foreground no-underline hover:bg-card"
              : outlineClass,
            "motion-safe:animate-fade-in",
          )}
          render={
            <Link
              to={path}
              search={{}}
              activeOptions={{ exact: true }}
              aria-label={nav.back.label}
              // The button goes once today shows, so focus moves to the date.
              // A modified or middle click opens a new tab and leaves this
              // one as it is.
              onClick={(event) => {
                if (
                  event.button === 0 &&
                  !(
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                )
                  chooserOf(root.current)?.focus();
              }}
            />
          }
        >
          <Icon name="return" size={18} />
          <span className="truncate">
            {week ? weekCopy.today : nav.back.text}
          </span>
        </Button>
      ) : week ? null : (
        <span aria-hidden="true" className="invisible min-h-11" />
      )}
      <p ref={live} className="sr-only" aria-live="polite" />
      <Dialog open={open} onOpenChange={show}>
        <SheetBackdrop />
        <SheetContent
          className="sm:max-w-100"
          data-date-sheet
          data-feedback-private
          data-feedback-redact
          // Reopened after a typed date, the sheet returns to the field.
          initialFocus={
            reopened
              ? () => document.querySelector<HTMLElement>("[data-date-typed]")
              : undefined
          }
          finalFocus={() => chooserOf(root.current)}
        >
          {open && (
            <DateSheet
              path={path}
              screen={screen}
              onClose={() => show(false)}
            />
          )}
        </SheetContent>
      </Dialog>
    </div>
  );
}

/**
 * ‹ or ›. At either end of the calendar the step stays where it is, still
 * focusable, but marked unavailable and with nowhere to go, so focus never
 * has to move when the last day is reached.
 */
function Step({
  path,
  part,
  step,
}: {
  path: DatePath;
  part: "previous" | "next";
  step: { date: string | null; label: string };
}) {
  const { today } = useAccount();
  return (
    <Button
      className={cn(
        stepClass,
        "aria-disabled:cursor-default aria-disabled:opacity-45 aria-disabled:hover:bg-transparent",
      )}
      render={
        <Link
          to={path}
          // A disabled link has no href and sets aria-disabled and its role.
          disabled={!step.date}
          search={dateSearch(step.date ?? today, today)}
          activeOptions={{ exact: true }}
          tabIndex={0}
          aria-label={step.label}
          data-date-part={part}
        />
      }
    >
      <Icon name={part === "previous" ? "back" : "forward"} />
    </Button>
  );
}

const chooserOf = (root: HTMLElement | null) =>
  root?.querySelector<HTMLElement>("[data-date-part=chooser]") ?? null;

/**
 * Moves focus to the date on the page's date card before a link elsewhere
 * on the page changes the day, so the next card takes focus back and
 * announces the day it shows.
 */
export function focusDateCard() {
  chooserOf(
    document.querySelector<HTMLElement>("[data-slot=date-nav]"),
  )?.focus();
}

/**
 * The calendar sheet: shortcuts, a month that pages by month or jumps by
 * month and year, a date field for typing a date and Back to today.
 */
function DateSheet({
  path,
  screen,
  onClose,
}: {
  path: DatePath;
  screen: DateScreen;
  onClose: () => void;
}) {
  const { date, today } = useAccount();
  const navigate = useNavigate();
  const [month, setMonth] = useState(monthOf(date));
  const [jump, setJump] = useState(false);
  const go = (day: string, close = true) => {
    // The day already shown stays put, with no new history entry.
    if (close) onClose();
    if (day !== date)
      void navigate({
        to: path,
        search: dateSearch(day, today),
        resetScroll: false,
      });
  };
  const calendar = calendarMonth(screen, month, date, today);
  const year = calendarYear(Number(month.slice(0, 4)), date, today);
  // Null at either end of the calendar.
  const earlier = addMonths(month, jump ? -12 : -1);
  const later = addMonths(month, jump ? 12 : 1);
  return (
    <>
      <SheetHeader>
        <SheetTitle>{dateNavCopy.chooseDate}</SheetTitle>
        <Button appearance="ink" size="sm" onClick={onClose}>
          {dateNavCopy.done}
        </Button>
      </SheetHeader>
      <SheetBody>
        <div className="flex flex-wrap gap-2">
          {dateShortcuts(screen, date, today).map((shortcut) => (
            <Button
              key={shortcut.label}
              appearance="outline"
              size="sm"
              aria-pressed={shortcut.chosen}
              className="aria-pressed:border-foreground aria-pressed:bg-volt aria-pressed:text-volt-foreground"
              onClick={() => go(shortcut.date)}
            >
              {shortcut.label}
            </Button>
          ))}
        </div>
        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-2">
            <Button
              className={stepClass}
              aria-label={
                jump ? dateNavCopy.previousYear : dateNavCopy.previousMonth
              }
              disabled={!earlier}
              onClick={() => earlier && setMonth(earlier)}
            >
              <Icon name="back" />
            </Button>
            <Button
              className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-card-title font-bold transition-colors hover:bg-muted"
              aria-expanded={jump}
              aria-label={`${dateNavCopy.chooseMonth}, ${jump ? year.title : calendar.title}`}
              onClick={() => {
                setJump(!jump);
              }}
            >
              <span aria-live="polite">
                {jump ? year.title : calendar.title}
              </span>
              <Icon
                name="down"
                size={16}
                className={cn(
                  "motion-safe:transition-transform",
                  jump && "rotate-180",
                )}
              />
            </Button>
            <Button
              className={stepClass}
              aria-label={jump ? dateNavCopy.nextYear : dateNavCopy.nextMonth}
              disabled={!later}
              onClick={() => later && setMonth(later)}
            >
              <Icon name="forward" />
            </Button>
          </div>
          {jump ? (
            <div
              className="grid grid-cols-3 gap-2"
              role="group"
              aria-label={dateNavCopy.chooseMonth}
            >
              {year.months.map((item) => (
                <Button
                  key={item.month}
                  aria-label={item.label}
                  aria-current={item.current ? "date" : undefined}
                  className={cn(
                    "min-h-11 rounded-full text-[0.9375rem] font-semibold transition-colors hover:bg-muted",
                    item.current &&
                      "bg-foreground text-background hover:bg-foreground",
                    item.chosen &&
                      "bg-volt text-volt-foreground ring-2 ring-foreground ring-inset hover:bg-volt",
                  )}
                  onClick={() => {
                    setMonth(item.month);
                    setJump(false);
                    // The month's grid takes focus on the day it starts on.
                    const day =
                      monthOf(date) === item.month ? date : item.month;
                    requestAnimationFrame(() => focusDay(day));
                  }}
                >
                  {item.short}
                </Button>
              ))}
            </div>
          ) : (
            <MonthGrid
              key={month}
              calendar={calendar}
              date={date}
              onPick={(day) => go(day)}
              onMonth={setMonth}
            />
          )}
        </div>
        <Field className="grid gap-1">
          <FieldLabel className="text-meta font-semibold text-muted-foreground">
            {dateNavCopy.typeDate}
          </FieldLabel>
          <Input
            data-date-typed
            className="min-h-11 rounded-full px-3 py-1.5 text-sm tabular-nums"
            type="date"
            value={date}
            onValueChange={(value, details) => {
              if (!fits(value, { type: "date" })) {
                // Cancelling a person's typing in a date input throws in UI
                // SDK 0.1.0-beta.18 (https://github.com/vercel-labs/ui/issues/1485),
                // so only an agent's date is cancelled. Neither one navigates.
                if (details.source === "agent") details.cancel();
                return;
              }
              // A cleared field waits for a date. The sheet stays open
              // while a date is typed, and the calendar follows it.
              if (!value) return;
              go(value, false);
              setMonth(monthOf(value));
            }}
          />
        </Field>
        {date !== today && (
          <Button className={outlineClass} onClick={() => go(today)}>
            <Icon name="return" size={18} />
            {dateNavCopy.backToToday}
          </Button>
        )}
      </SheetBody>
    </>
  );
}

/**
 * The month's days from Monday. Today's date sits in a filled circle in the
 * text colour, and the chosen day is volt inside a ring of that colour, so
 * the two differ in shape as well as colour; on Week the chosen week is
 * shaded. Arrow keys move between days, across months too.
 */
function MonthGrid({
  calendar,
  date,
  onPick,
  onMonth,
}: {
  calendar: ReturnType<typeof calendarMonth>;
  date: string;
  onPick: (day: string) => void;
  onMonth: (month: string) => void;
}) {
  const inMonth = calendar.weeks
    .flatMap((week) => week.days)
    .filter((day) => day.inMonth);
  const [focus, setFocus] = useState(
    inMonth.some((day) => day.date === date) ? date : (inMonth[0]?.date ?? ""),
  );
  // Arrow keys move focus; the first render leaves it where it is.
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) focusDay(focus);
  }, [focus]);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const by = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    // Past either end of the calendar, focus stays.
    const next = stepDay(focus, by);
    if (!next) return;
    moved.current = true;
    if (inMonth.some((day) => day.date === next)) {
      setFocus(next);
      return;
    }
    // The next month's grid opens with focus on the same day.
    onMonth(monthOf(next));
    requestAnimationFrame(() => focusDay(next));
  }
  return (
    <div className="grid gap-1">
      <div
        className="grid grid-cols-7 text-center text-[0.75rem] font-semibold text-muted-foreground uppercase"
        aria-hidden="true"
      >
        {calendar.weekdays.map((initial, index) => (
          <span key={index}>{initial}</span>
        ))}
      </div>
      <div
        role="grid"
        aria-label={calendar.title}
        className="grid gap-1"
        onKeyDown={onKeyDown}
      >
        {calendar.weeks.map((week) => (
          <div
            key={week.key}
            role="row"
            className={cn(
              "grid grid-cols-7",
              week.chosenWeek && "rounded-full bg-muted",
            )}
          >
            {week.days.map((day) =>
              day.date === null ? (
                <div key={day.key} role="gridcell" />
              ) : (
                <div key={day.key} role="gridcell" aria-selected={day.chosen}>
                  <Button
                    data-calendar-day={day.date}
                    tabIndex={day.date === focus ? 0 : -1}
                    onFocus={() => setFocus(day.date)}
                    aria-label={day.label}
                    aria-current={day.today ? "date" : undefined}
                    className={cn(
                      "mx-auto grid size-10 place-items-center rounded-full text-[0.9375rem] tabular-nums transition-colors hover:bg-muted",
                      !day.inMonth && "text-muted-foreground",
                      day.today &&
                        !day.chosen &&
                        "bg-foreground font-bold text-background hover:bg-foreground",
                      day.chosen &&
                        "bg-volt font-bold text-volt-foreground ring-2 ring-foreground ring-inset hover:bg-volt",
                    )}
                    onClick={() => onPick(day.date)}
                  >
                    {day.today && day.chosen ? (
                      <span className="grid size-8 place-items-center rounded-full bg-volt-foreground text-volt">
                        {day.day}
                      </span>
                    ) : (
                      day.day
                    )}
                  </Button>
                </div>
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function focusDay(day: string) {
  document
    .querySelector<HTMLButtonElement>(`[data-calendar-day="${day}"]`)
    ?.focus();
}
