import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Dialog } from "@ui-sdk/react/dialog";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import { Field, FieldLabel, Input } from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import { addDays, dateSearch } from "@bent/fitness-contracts/domain";
import {
  addMonths,
  calendarMonth,
  calendarYear,
  dateNav,
  dateNavCopy,
  dateShortcuts,
  monthOf,
} from "@bent/fitness-contracts/date-nav";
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

/** A part of the card that takes focus again after a change of day. */
type Restore = "previous" | "next" | "chooser" | "sheet";

/**
 * Food and Bodyweight open afresh for each day, so a change of day remounts
 * the card. Before the card changes the day it notes the day it goes to,
 * where focus was and whether the calendar was open while a date was
 * typed. The next card picks the note up only on that page and day; any
 * card that mounts clears it, so a note never outlives its change.
 */
let restore: { path: DatePath; date: string; part: Restore } | null = null;
/**
 * The day the last card showed as it went, and whether it held focus. A card
 * that mounts on the same page with another day, as after the browser's
 * Back or Forward, announces its day and takes focus back if it had it.
 */
let shown: { path: DatePath; date: string; focused: boolean } | null = null;

/**
 * The day Week, Food and Bodyweight show, in words: "Today" or "Fri 4 Dec"
 * over the full date or how far away it is, or the week on Week. ‹ and ›
 * step a day (a week on Week), the date opens the calendar, and on any
 * other day a full-width Back to today button names where it goes. Each
 * change adds a browser history entry and is announced.
 *
 * The card keeps one height: Back to today's row is always reserved, and on
 * today the date moves down half a row to sit in the middle, so nothing
 * below moves when the button comes or goes. Week also reserves the line
 * that names the chosen day, and on today moves down half that line too.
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
  const root = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLParagraphElement>(null);
  // Read once, as the card mounts after a change of day.
  const [restored] = useState((): Restore | "returned" | null => {
    if (restore?.path === path && restore.date === date) return restore.part;
    if (shown?.path === path && shown.date !== date)
      return shown.focused ? "chooser" : "returned";
    return null;
  });
  const [open, setOpen] = useState(restored === "sheet");
  const opened = useRef(true);
  useEffect(() => {
    restore = null;
    if (opened.current) {
      opened.current = false;
      if (restored && restored !== "sheet" && restored !== "returned")
        root.current
          ?.querySelector<HTMLElement>(`[data-date-part=${restored}]`)
          ?.focus();
      // The day the page opened on isn't news.
      if (!restored) return;
    }
    // The live region is in the page before its words change, so screen
    // readers hear each new day.
    if (live.current) live.current.textContent = nav.announcement;
  }, [date, restored, nav.announcement]);
  // The card's last day and focus, read before it leaves the page.
  const showing = useRef({ path, date });
  showing.current = { path, date };
  useLayoutEffect(
    () => () => {
      shown = {
        ...showing.current,
        focused: Boolean(root.current?.contains(document.activeElement)),
      };
    },
    [],
  );
  const remember = (part: Restore, to: string) => {
    restore = { path, date: to, part };
  };
  return (
    <div
      ref={root}
      data-slot="date-nav"
      className={cn(
        "grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-card p-1.5 shadow-card",
        className,
      )}
      data-feedback-private
      data-feedback-redact
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-1 motion-safe:transition-transform",
          // Half of Back to today's row and the gap above it (2.75rem +
          // 0.375rem), and on Week half the chosen day's line too (0.8125rem
          // at 1.4 line height).
          !nav.away &&
            (screen === "week"
              ? "translate-y-[2.13125rem]"
              : "translate-y-[1.5625rem]"),
        )}
      >
        <Button
          className={stepClass}
          render={
            <Link
              to={path}
              search={dateSearch(nav.previous.date, today)}
              activeOptions={{ exact: true }}
              aria-label={nav.previous.label}
              data-date-part="previous"
              onClick={() => remember("previous", nav.previous.date)}
            />
          }
        >
          <Icon name="back" />
        </Button>
        <Button
          data-date-part="chooser"
          className="grid min-h-11 min-w-0 flex-1 rounded-md px-2 py-1 text-center transition-colors hover:bg-muted"
          aria-haspopup="dialog"
          aria-label={nav.chooseLabel}
          onClick={() => setOpen(true)}
        >
          <span
            data-slot="date-label"
            className="grid min-w-0 justify-items-center"
          >
            <strong className="max-w-full truncate text-card-title leading-6 font-bold">
              {nav.title}
            </strong>
            <span className="inline-flex max-w-full min-w-0 items-center gap-1 text-meta text-muted-foreground tabular-nums">
              <span className="truncate">{nav.detail}</span>
              <Icon name="down" size={14} />
            </span>
            {screen === "week" && (
              <span
                className={cn(
                  "max-w-full truncate text-meta text-muted-foreground tabular-nums",
                  !nav.chosen && "invisible",
                )}
              >
                {nav.chosen ?? "\u00a0"}
              </span>
            )}
          </span>
        </Button>
        <Button
          className={stepClass}
          render={
            <Link
              to={path}
              search={dateSearch(nav.next.date, today)}
              activeOptions={{ exact: true }}
              aria-label={nav.next.label}
              data-date-part="next"
              onClick={() => remember("next", nav.next.date)}
            />
          }
        >
          <Icon name="forward" />
        </Button>
      </div>
      {nav.back ? (
        <Button
          className={cn(outlineClass, "motion-safe:animate-fade-in")}
          render={
            <Link
              to={path}
              search={{}}
              activeOptions={{ exact: true }}
              aria-label={nav.back.label}
              // The button goes once today shows, so focus moves to the date.
              onClick={() => {
                remember("chooser", today);
                chooserOf(root.current)?.focus();
              }}
            />
          }
        >
          <Icon name="return" size={18} />
          <span className="truncate">{nav.back.text}</span>
        </Button>
      ) : (
        <span aria-hidden="true" className="invisible min-h-11" />
      )}
      <p ref={live} className="sr-only" aria-live="polite" />
      <Dialog open={open} onOpenChange={setOpen}>
        <SheetBackdrop />
        <SheetContent
          className="sm:max-w-100"
          data-feedback-private
          data-feedback-redact
          // Reopened after a typed date, the sheet returns to the field.
          initialFocus={
            restored === "sheet"
              ? () => document.querySelector<HTMLElement>("[data-date-typed]")
              : undefined
          }
          finalFocus={() => chooserOf(root.current)}
        >
          {open && (
            <DateSheet
              path={path}
              screen={screen}
              onClose={() => setOpen(false)}
              onGo={(to, close) => remember(close ? "chooser" : "sheet", to)}
            />
          )}
        </SheetContent>
      </Dialog>
    </div>
  );
}

const chooserOf = (root: HTMLElement | null) =>
  root?.querySelector<HTMLElement>("[data-date-part=chooser]") ?? null;

/**
 * The calendar sheet: shortcuts, a month that pages by month or jumps by
 * month and year, a date field for typing a date and Back to today.
 */
function DateSheet({
  path,
  screen,
  onClose,
  onGo,
}: {
  path: DatePath;
  screen: DateScreen;
  onClose: () => void;
  /** Before each change of day, with the day and whether the sheet closes. */
  onGo: (date: string, close: boolean) => void;
}) {
  const { date, today } = useAccount();
  const navigate = useNavigate();
  const [month, setMonth] = useState(monthOf(date));
  const [jump, setJump] = useState(false);
  // After the month and year jump, the month's grid takes focus.
  const [picked, setPicked] = useState(false);
  const go = (day: string, close = true) => {
    // The day already shown stays put, with no new history entry.
    if (day !== date) {
      onGo(day, close);
      void navigate({
        to: path,
        search: dateSearch(day, today),
        resetScroll: false,
      });
    }
    if (close) onClose();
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
              className="aria-pressed:border-volt aria-pressed:bg-volt aria-pressed:text-volt-foreground"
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
                setPicked(false);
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
                    item.chosen && "bg-volt text-volt-foreground hover:bg-volt",
                  )}
                  onClick={() => {
                    setMonth(item.month);
                    setJump(false);
                    setPicked(true);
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
              focused={picked}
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
 * The month's days from Monday. Today's date sits in a filled ink circle, in
 * the text colour, and the chosen day is volt; on Week the chosen week is
 * shaded. Arrow keys move between days, across months too.
 */
function MonthGrid({
  calendar,
  date,
  focused,
  onPick,
  onMonth,
}: {
  calendar: ReturnType<typeof calendarMonth>;
  date: string;
  /** Whether the grid opens with focus on its day, as after a month jump. */
  focused: boolean;
  onPick: (day: string) => void;
  onMonth: (month: string) => void;
}) {
  const inMonth = calendar.weeks
    .flatMap((week) => week.days)
    .filter((day) => day.inMonth);
  const [focus, setFocus] = useState(
    inMonth.some((day) => day.date === date) ? date : (inMonth[0]?.date ?? ""),
  );
  // Arrow keys move focus; otherwise the first render leaves it where it is.
  const moved = useRef(focused);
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
    const next = addDays(focus, by);
    // Past either end of the calendar, a day has no four-digit year and
    // focus stays.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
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
                        "bg-volt font-bold text-volt-foreground hover:bg-volt",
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
