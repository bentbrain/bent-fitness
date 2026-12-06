import { useEffect, useRef, useState } from "react";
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
 * the card. The card notes where focus was, and whether the calendar was
 * open while a date was typed, and the next card on the same page picks it
 * up. Week keeps its card, which clears the note once the day changes.
 */
let restore: { path: DatePath; part: Restore } | null = null;

/**
 * The day Week, Food and Bodyweight show, in words: "Today" or "Fri 4 Dec"
 * over the full date or how far away it is, or the week on Week. ‹ and ›
 * step a day (a week on Week), the date opens the calendar, and on any
 * other day a full-width Back to today button names where it goes. Each
 * change adds a browser history entry and is announced.
 *
 * The card keeps one height: Back to today's row is always reserved, and on
 * today the date moves down half a row to sit in the middle, so nothing
 * below moves when the button comes or goes.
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
  const [restored] = useState(() =>
    restore?.path === path ? restore.part : null,
  );
  const [open, setOpen] = useState(restored === "sheet");
  const opened = useRef(true);
  useEffect(() => {
    if (opened.current) {
      opened.current = false;
      if (restored && restored !== "sheet")
        root.current
          ?.querySelector<HTMLElement>(`[data-date-part=${restored}]`)
          ?.focus();
      // The day the page opened on isn't news.
      if (!restored) return;
    }
    restore = null;
    // The live region is in the page before its words change, so screen
    // readers hear each new day.
    if (live.current) live.current.textContent = nav.announcement;
  }, [date, restored, nav.announcement]);
  const remember = (part: Restore) => {
    restore = { path, part };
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
          // Half of Back to today's row and the gap above it.
          !nav.away && "translate-y-[1.5625rem]",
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
              onClick={() => remember("previous")}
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
              onClick={() => remember("next")}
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
                remember("chooser");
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
              onGo={(close) => remember(close ? "chooser" : "sheet")}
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
  /** Before each change of day, with whether the sheet closes. */
  onGo: (close: boolean) => void;
}) {
  const { date, today } = useAccount();
  const navigate = useNavigate();
  const [month, setMonth] = useState(monthOf(date));
  const [jump, setJump] = useState(false);
  const go = (day: string, close = true) => {
    onGo(close);
    void navigate({
      to: path,
      search: dateSearch(day, today),
      resetScroll: false,
    });
    if (close) onClose();
  };
  const calendar = calendarMonth(screen, month, date, today);
  const year = calendarYear(Number(month.slice(0, 4)), date, today);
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
              onClick={() => setMonth(addMonths(month, jump ? -12 : -1))}
            >
              <Icon name="back" />
            </Button>
            <Button
              className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-card-title font-bold transition-colors hover:bg-muted"
              aria-expanded={jump}
              aria-label={`${dateNavCopy.chooseMonth}, ${jump ? year.title : calendar.title}`}
              onClick={() => setJump(!jump)}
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
              onClick={() => setMonth(addMonths(month, jump ? 12 : 1))}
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
                      "bg-emphasis text-emphasis-foreground hover:bg-emphasis",
                    item.chosen && "bg-volt text-volt-foreground hover:bg-volt",
                  )}
                  onClick={() => {
                    setMonth(item.month);
                    setJump(false);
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
 * The month's days from Monday. Today's date sits in a filled ink circle and
 * the chosen day is volt, as in Week's list; on Week the chosen week is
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
    const next = addDays(focus, by);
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
            key={week.monday}
            role="row"
            className={cn(
              "grid grid-cols-7",
              week.chosenWeek && "rounded-full bg-muted",
            )}
          >
            {week.days.map((day) => (
              <div key={day.date} role="gridcell" aria-selected={day.chosen}>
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
                      "bg-emphasis font-bold text-emphasis-foreground hover:bg-emphasis",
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
            ))}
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
