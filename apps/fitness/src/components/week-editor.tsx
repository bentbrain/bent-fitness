import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent, Ref } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, MenuGroup, MenuSub, MenuTrigger } from "@ui-sdk/react/menu";
import { Button, buttonVariants } from "@bent/ui/sdk/button";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { requiredContract } from "@bent/fitness-contracts";
import {
  completedActivity,
  dateSearch,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
  regularSessionId,
  settingsId,
} from "@bent/fitness-contracts/domain";
import type { Routine, Settings } from "@bent/fitness-contracts/domain";
import {
  canResetWeek,
  dayInfo,
  daySessionKey,
  daySessionLimitReached,
  deleteDaySessions,
  duplicateDaySessions,
  editCopy,
  editableDaySessions,
  editorAddDays,
  lockedDay,
  moveDaySession,
  resetWeek,
  saveExtraSession,
  sessionCopy,
  recordWeekEdit,
  redoWeekEdit,
  sessionKindOf,
  stillSelected,
  undoWeekEdit,
  emptyWeekEditHistory,
  weekCopy,
  weekDays,
} from "@bent/fitness-contracts/week";
import type { DaySessionRef } from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ConfirmButton, targetedConfirm } from "./confirm";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { editStatus, seenTarget } from "./record-edit";
import {
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSubContent,
  MenuSubTrigger,
} from "./ui/menu";
import { SessionSwatch } from "./ui/session-swatch";
import { textLinkVariants } from "./ui/text-link";

/** A message from editing the week: a confirmation or an error. */
export type WeekMessage = { tone: "status" | "alert"; text: string };

/** How far a pointer moves before a handle press becomes a drag, in pixels. */
const dragThreshold = 6;
/** How long a touch holds still on a handle before it lifts the row, in milliseconds. */
const holdDelay = 250;
/** How close to a scrolling edge a drag starts scrolling, in pixels. */
const scrollEdge = 56;

/** The nearest ancestor that scrolls vertically, or else the page. */
function scrollParent(element: HTMLElement | null) {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      node.scrollHeight > node.clientHeight
    )
      return node;
  }
  return document.scrollingElement;
}

type Result = { settings: Settings } | { error: string };

/**
 * Applies one change to the latest saved plan and queues it, as every edit
 * of the week does. Returns whether the change was queued.
 */
function useApply(
  onMessage: (message: WeekMessage | null) => void,
  onSaved: (before: Settings, after: Settings) => void,
) {
  const { sync } = useAccount();
  return (change: (latest: Settings) => Result) => {
    const latest = sync.latest(settingsId);
    const before = latest.data?.kind === "settings" ? latest.data : null;
    const result: Result = before
      ? change(before)
      : { error: sessionCopy.failed };
    if ("error" in result) {
      onMessage({ tone: "alert", text: result.error });
      return false;
    }
    if (!before) return false;
    // Fitness only stores what every device reading it understands.
    if (requiredContract(result.settings) > sync.storedContract) {
      onMessage({ tone: "alert", text: editCopy.newer });
      return false;
    }
    if (!sync.put(result.settings, settingsId, latest.revision)) {
      onMessage({ tone: "alert", text: sessionCopy.failed });
      return false;
    }
    onSaved(before, result.settings);
    onMessage(null);
    return true;
  };
}

const inkIconVariants = cva(
  "inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-transparent transition-colors select-none disabled:cursor-default disabled:opacity-35 data-disabled:cursor-default data-disabled:opacity-35 sm:size-10 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        default: "text-ink-foreground hover:bg-ink-hover",
        accent:
          "bg-ink-hover text-volt hover:bg-volt hover:text-volt-foreground data-open:bg-volt data-open:text-volt-foreground",
        danger:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:bg-transparent disabled:text-ink-muted",
        primary:
          "bg-volt text-volt-foreground shadow-none hover:bg-primary-hover",
      },
    },
    defaultVariants: { tone: "default" },
  },
);

const selectionCircleVariants = cva(
  "grid size-5 flex-none place-items-center rounded-full border-2 transition-colors duration-100",
  {
    variants: {
      selected: {
        true: "border-emphasis bg-emphasis text-emphasis-foreground",
        false: "border-input bg-card group-hover/select:border-foreground",
      },
    },
    defaultVariants: { selected: false },
  },
);

/**
 * A quiet text link under the week list: regular weight in the muted colour,
 * with a faint underline so it still reads as a link.
 */
const linkClass = cn(
  textLinkVariants({ kind: "standalone" }),
  "text-meta font-normal text-muted-foreground underline decoration-current/40 hover:text-foreground hover:decoration-current/70 hover:decoration-1 disabled:cursor-default disabled:opacity-45 disabled:hover:text-muted-foreground disabled:hover:decoration-current/40 data-disabled:cursor-default data-disabled:opacity-45 data-disabled:hover:text-muted-foreground data-disabled:hover:decoration-current/40",
);

/** An icon-only button styled for the ink editing header bar. */
function HeaderIconButton({
  label,
  icon,
  tone = "default",
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  label: string;
  icon: IconName;
  tone?: "default" | "accent" | "danger" | "primary";
}) {
  return (
    <Button
      aria-label={label}
      title={label}
      className={cn(inkIconVariants({ tone }), className)}
      {...props}
    >
      <Icon name={icon} size={19} />
    </Button>
  );
}

/** Opens editing for the selected week. */
export function EditWeekLink(
  props: Omit<ComponentProps<typeof Button>, "children" | "className">,
) {
  return (
    <Button appearance="outline" size="sm" {...props}>
      <Icon name="pencil" size={15} />
      {editCopy.edit}
    </Button>
  );
}

/** Menu items for adding a routine, an easy run or a structured run to `day`. */
function AddDayItems({
  settings,
  day,
  today,
  onAdd,
}: {
  settings: Settings;
  day: string;
  today: string;
  onAdd: (day: string, routine?: Routine) => void;
}) {
  if (daySessionLimitReached(settings, day))
    return <MenuItem disabled>{sessionCopy.limit}</MenuItem>;
  return (
    <>
      {settings.routines.map((routine) => (
        <MenuItem key={routine.id} onSelect={() => onAdd(day, routine)}>
          <SessionSwatch
            kind={sessionKindOf(settings, { type: "strength", routine })}
          />
          {routine.name}
        </MenuItem>
      ))}
      <MenuItem onSelect={() => onAdd(day)}>
        <SessionSwatch kind="run" />
        {sessionCopy.addRun}
      </MenuItem>
      <MenuItem
        render={
          <Link
            to="/run"
            search={{
              ...dateSearch(day, today),
              addSession: true,
            }}
          />
        }
      >
        <SessionSwatch kind="run" />
        {sessionCopy.addStructuredRun}
      </MenuItem>
    </>
  );
}

type Session = {
  key: string;
  name: string;
  kind: ReturnType<typeof sessionKindOf>;
  /** Set when the editor can change the session. */
  edit?: DaySessionRef;
};

type Press = {
  session: Session & { edit: DaySessionRef };
  pointer: number;
  mouse: boolean;
  x: number;
  y: number;
  /** Where the pointer is now. */
  at: { x: number; y: number };
  /** How far the list had scrolled when the press began. */
  scrolled: number;
  dragging: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

/**
 * The week as an editor. A sticky ink header holds every edit action (add,
 * duplicate, delete, clear selection, reset and done), and the repeating
 * schedule link sits under the list. Days keep the resting list's vertical
 * layout, with a selection circle on the left and a drag handle on the right
 * of each editable session. Every change saves as it happens.
 */
export function WeekEditor({
  monday,
  doneRef,
  onDone,
  onMessage,
}: {
  monday: string;
  doneRef: Ref<HTMLButtonElement>;
  onDone: () => void;
  onMessage: (message: WeekMessage | null) => void;
}) {
  const { sync, settings, today, date } = useAccount();
  const [history, setHistory] = useState(emptyWeekEditHistory);
  const apply = useApply(onMessage, (before, after) =>
    setHistory((current) => recordWeekEdit(current, before, after)),
  );
  const [selected, setSelected] = useState<DaySessionRef[]>([]);
  const [drag, setDrag] = useState<{ key: string; over?: string }>();
  const [announcement, setAnnouncementState] = useState({ text: "", count: 0 });
  // Each announcement replaces the live region's message, so screen readers
  // read a repeated one again.
  const setAnnouncement = (text: string) =>
    setAnnouncementState((current) => ({ text, count: current.count + 1 }));
  const rowsRef = useRef(new Map<string, HTMLDivElement>());
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const doneButton = useRef<HTMLButtonElement | null>(null);
  const focusKey = useRef("");
  const press = useRef<Press>(undefined);
  const list = useRef<HTMLOListElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const frame = useRef(0);
  const activity = completedActivity(sync.records);
  const days = weekDays(monday);
  // Added sessions need records contract 7.
  const { defaultDay, otherDays } =
    sync.storedContract >= multipleSessionsContract
      ? editorAddDays(days, date, today)
      : { defaultDay: undefined, otherDays: [] };
  const rows = days.map((day) => {
    const editable = editableDaySessions(settings, day, today, sync.records);
    return {
      day,
      open: !lockedDay(day, today, sync.records),
      sessions: dayInfo(settings, activity, day, today).sessions.map(
        ({ plan, name }): Session => {
          const id = plan.id ?? regularSessionId;
          return {
            key: daySessionKey({ day, id }),
            name,
            kind: sessionKindOf(settings, plan),
            edit: editable.find((session) => session.id === id),
          };
        },
      ),
    };
  });
  const editable = rows.flatMap(({ sessions }) =>
    sessions.flatMap(({ edit, ...session }) =>
      edit ? [{ ...session, edit }] : [],
    ),
  );
  // Sessions replaced since they were chosen drop out of the selection.
  const live = stillSelected(
    selected,
    editable.map(({ edit }) => edit),
  );
  if (live.length !== selected.length) setSelected(live);
  const kept = live.map(daySessionKey);
  const chosen = editable.filter(({ key }) => kept.includes(key));
  const settingsRevision =
    sync.records.find((record) => record.id === settingsId)?.revision ?? 0;
  // The plan the person sees, which a reset must still match.
  const seenPlan = {
    id: settingsId,
    revision: settingsRevision,
    data: settings,
  };
  const weekRange = `${formatShortDate(days[0] ?? monday)} – ${formatShortDate(days.at(-1) ?? monday)}`;
  // Read by the window's pointer listeners between renders.
  const current = useRef<{
    rows: typeof rows;
    move: typeof move;
    lift?: (active: Press) => void;
  }>({ rows, move });
  current.current.rows = rows;
  current.current.move = move;

  useLayoutEffect(() => {
    if (!focusKey.current) return;
    const handle = handles.current.get(focusKey.current);
    handle?.focus({ preventScroll: true });
    handle?.scrollIntoView({ block: "nearest" });
    focusKey.current = "";
  });

  function setDoneNode(node: HTMLButtonElement | null) {
    doneButton.current = node;
    if (typeof doneRef === "function") doneRef(node);
    else if (doneRef && "current" in doneRef) doneRef.current = node;
  }

  function keepFocusInEditor() {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        (active instanceof HTMLButtonElement && active.disabled)
      )
        doneButton.current?.focus();
    });
  }

  function move(
    session: Session & { edit: DaySessionRef },
    to: string,
    keyboard = false,
  ) {
    let landed = "";
    if (
      !apply((latest) => {
        const result = moveDaySession(
          latest,
          session.edit,
          to,
          today,
          sync.records,
          crypto.randomUUID(),
        );
        if (!("error" in result)) landed = result.id;
        return result;
      })
    )
      return;
    setSelected((items) =>
      items.filter((item) => daySessionKey(item) !== session.key),
    );
    setAnnouncement(editCopy.moved(session.name, formatDate(to)));
    if (keyboard) focusKey.current = daySessionKey({ day: to, id: landed });
  }

  // A drag follows the pointer anywhere on the page, so it listens on the window.
  useEffect(() => {
    const rowElement = () =>
      press.current && rowsRef.current.get(press.current.session.key);
    const scroller = () => scrollParent(list.current);
    const end = () => {
      const active = press.current;
      if (!active) return;
      clearTimeout(active.timer);
      cancelAnimationFrame(frame.current);
      const element = rowElement();
      press.current = undefined;
      element?.style.removeProperty("--drag-x");
      element?.style.removeProperty("--drag-y");
      if (active.dragging) setDrag(undefined);
    };
    const target = (x: number, y: number) => {
      const active = press.current;
      const day = document
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>("[data-drop]")?.dataset.day;
      return day && day !== active?.session.edit.day ? day : undefined;
    };
    // The lifted row follows the pointer, and the list's scroll since the press.
    const place = (active: Press) => {
      const scrolled = (scroller()?.scrollTop ?? 0) - active.scrolled;
      const element = rowsRef.current.get(active.session.key);
      element?.style.setProperty("--drag-x", `${active.at.x - active.x}px`);
      element?.style.setProperty(
        "--drag-y",
        `${active.at.y - active.y + scrolled}px`,
      );
      const over = target(active.at.x, active.at.y);
      setDrag((before) =>
        before?.over === over ? before : { key: active.session.key, over },
      );
    };
    // Holding a drag near the top or bottom of the list's scrolling area
    // scrolls it, so one drag reaches any day.
    const autoScroll = () => {
      const active = press.current;
      if (!active?.dragging) return;
      const element = scroller();
      if (element) {
        const box =
          element === document.scrollingElement
            ? { top: 0, bottom: window.innerHeight }
            : element.getBoundingClientRect();
        const top = Math.max(
          box.top,
          header.current?.getBoundingClientRect().bottom ?? box.top,
        );
        const bottom = Math.min(box.bottom, window.innerHeight);
        const { y } = active.at;
        const up = top + scrollEdge - y;
        const down = y - bottom + scrollEdge;
        // Before the header sticks, its bottom can sit low on a short
        // screen, so the two zones overlap; there the nearer edge wins.
        const speed =
          up > 0 && (down <= 0 || y - top < bottom - y)
            ? -Math.ceil(up / 4)
            : down > 0
              ? Math.ceil(down / 4)
              : 0;
        if (speed) {
          element.scrollBy(0, speed);
          place(active);
        }
      }
      frame.current = requestAnimationFrame(autoScroll);
    };
    const lift = (active: Press) => {
      active.dragging = true;
      setDrag({ key: active.session.key });
      frame.current = requestAnimationFrame(autoScroll);
    };
    current.current.lift = lift;
    const pointerMove = (event: globalThis.PointerEvent) => {
      const active = press.current;
      if (!active || active.pointer !== event.pointerId) return;
      active.at = { x: event.clientX, y: event.clientY };
      if (!active.dragging) {
        const moved = Math.hypot(
          event.clientX - active.x,
          event.clientY - active.y,
        );
        if (moved <= dragThreshold) return;
        clearTimeout(active.timer);
        lift(active);
      }
      place(active);
    };
    const pointerUp = (event: globalThis.PointerEvent) => {
      const active = press.current;
      if (!active || active.pointer !== event.pointerId) return;
      const over = active.dragging
        ? target(event.clientX, event.clientY)
        : undefined;
      end();
      if (over) current.current.move(active.session, over);
    };
    const pointerCancel = (event: globalThis.PointerEvent) => {
      if (press.current?.pointer === event.pointerId) end();
    };
    const keyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && press.current?.dragging) end();
    };
    // A touch drag on a handle moves the session instead of scrolling the page.
    const touchMove = (event: TouchEvent) => {
      if (press.current?.dragging) event.preventDefault();
    };
    window.addEventListener("pointermove", pointerMove);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", pointerCancel);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      end();
      window.removeEventListener("pointermove", pointerMove);
      window.removeEventListener("pointerup", pointerUp);
      window.removeEventListener("pointercancel", pointerCancel);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("touchmove", touchMove);
    };
  }, []);

  function pointerDown(
    event: PointerEvent<HTMLButtonElement>,
    session: Session & { edit: DaySessionRef },
  ) {
    if (event.button !== 0 || press.current) return;
    const active: Press = {
      session,
      pointer: event.pointerId,
      mouse: event.pointerType === "mouse",
      x: event.clientX,
      y: event.clientY,
      at: { x: event.clientX, y: event.clientY },
      scrolled: scrollParent(list.current)?.scrollTop ?? 0,
      dragging: false,
    };
    if (!active.mouse)
      active.timer = setTimeout(() => {
        if (press.current !== active) return;
        current.current.lift?.(active);
      }, holdDelay);
    press.current = active;
  }

  /** The arrow keys move a focused handle's session to the next open day up or down. */
  function step(
    event: KeyboardEvent<HTMLButtonElement>,
    session: Session & { edit: DaySessionRef },
  ) {
    const direction =
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    const from = rows.findIndex(({ day }) => day === session.edit.day);
    let to = from + direction;
    while (rows[to] && !rows[to]?.open) to += direction;
    const row = rows[to];
    if (row) move(session, row.day, true);
  }

  function toggleSelect(session: DaySessionRef) {
    const key = daySessionKey(session);
    setSelected((items) =>
      items.some((item) => daySessionKey(item) === key)
        ? items.filter((item) => daySessionKey(item) !== key)
        : [...items, session],
    );
  }

  function clearSelection() {
    setSelected([]);
    keepFocusInEditor();
  }

  function add(day: string, routine?: Routine) {
    const id = crypto.randomUUID();
    const added = apply((latest) => {
      const currentRoutine =
        routine && latest.routines.find(({ id }) => id === routine.id);
      if (routine && !currentRoutine) return { error: sessionCopy.unavailable };
      return saveExtraSession(latest, day, today, sync.records, {
        add: currentRoutine
          ? { id, type: "strength", routine: currentRoutine }
          : { id, type: "run" },
      });
    });
    if (added) focusKey.current = daySessionKey({ day, id });
  }

  function duplicate() {
    if (
      apply((latest) =>
        duplicateDaySessions(
          latest,
          chosen.map(({ edit }) => edit),
          today,
          sync.records,
          () => crypto.randomUUID(),
        ),
      )
    ) {
      setSelected([]);
      keepFocusInEditor();
    }
  }

  function remove() {
    if (
      apply((latest) =>
        deleteDaySessions(
          latest,
          chosen.map(({ edit }) => edit),
          today,
          sync.records,
        ),
      )
    ) {
      setSelected([]);
      keepFocusInEditor();
    }
  }

  function reset(source: string | undefined) {
    const after = resetWeek(settings, days, sync.records);
    if (
      editStatus(seenPlan, sync.latest(settingsId)) === "current" &&
      sync.put(after, settingsId, settingsRevision)
    ) {
      setHistory((current) => recordWeekEdit(current, settings, after));
      setSelected([]);
      onMessage({
        tone: "status",
        text: "Week reset. Check the saving status above for cloud confirmation.",
      });
      keepFocusInEditor();
    } else if (source === "agent") {
      throw new Error(
        "The week wasn't reset. The save status at the top of the page shows why.",
      );
    }
  }

  // An assistant's Undo or Redo can remove sessions, so the person approves
  // it, bound to the week, the plan they see and the step in its history.
  const historyConfirm = (direction: "undo" | "redo", words: string) =>
    (direction === "undo" ? history.done : history.undone).length
      ? targetedConfirm(
          `${monday}:${direction}:${history.done.length}:${history.undone.length}:${seenTarget(seenPlan)}`,
          words,
        )
      : undefined;

  /** Takes back the latest change, or makes the latest undone one again. */
  function travel(direction: "undo" | "redo") {
    const latest = sync.latest(settingsId);
    if (latest.data?.kind !== "settings") {
      onMessage({ tone: "alert", text: sessionCopy.failed });
      return;
    }
    const result = (direction === "undo" ? undoWeekEdit : redoWeekEdit)(
      history,
      latest.data,
      days,
      today,
      sync.records,
    );
    if ("error" in result) {
      onMessage({ tone: "alert", text: result.error });
      return;
    }
    if (!sync.put(result.settings, settingsId, latest.revision)) {
      onMessage({ tone: "alert", text: sessionCopy.failed });
      return;
    }
    setHistory(result.history);
    setSelected([]);
    onMessage(null);
    setAnnouncement(direction === "undo" ? editCopy.undone : editCopy.redone);
    keepFocusInEditor();
  }

  const dragged = editable.find(({ key }) => key === drag?.key);
  return (
    <section
      data-slot="week-editor"
      aria-label={editCopy.edit}
      aria-describedby="week-editor-help"
      className="grid"
      onKeyDown={(event) => {
        if (event.key === "Escape" && chosen.length) clearSelection();
      }}
    >
      <div
        ref={header}
        data-slot="week-editor-header"
        className="sticky top-[calc(var(--header)+env(safe-area-inset-top))] z-20 flex min-h-14 items-center gap-1 border-y border-ink-border bg-ink px-gutter py-1.5 text-ink-foreground"
      >
        <div
          data-slot="week-selection"
          role="toolbar"
          aria-label={
            chosen.length ? editCopy.selected(chosen.length) : editCopy.edit
          }
          className="flex items-center gap-1"
        >
          <Menu>
            <MenuTrigger
              aria-label={sessionCopy.add}
              title={sessionCopy.add}
              disabled={!defaultDay}
              className={inkIconVariants({ tone: "accent" })}
            >
              <Icon name="plus" size={19} />
            </MenuTrigger>
            {defaultDay && (
              <MenuContent
                align="start"
                // The menu renders outside the screen, so it carries its own privacy marks.
                data-feedback-private
                data-feedback-redact
              >
                <MenuGroup>
                  <MenuGroupLabel>{formatShortDate(defaultDay)}</MenuGroupLabel>
                  <AddDayItems
                    settings={settings}
                    day={defaultDay}
                    today={today}
                    onAdd={add}
                  />
                </MenuGroup>
                {otherDays.length > 0 && (
                  <>
                    <MenuSeparator />
                    <MenuGroup>
                      <MenuGroupLabel>{editCopy.otherDays}</MenuGroupLabel>
                      {otherDays.map((day) => (
                        <MenuSub key={day}>
                          <MenuSubTrigger
                            aria-label={editCopy.add(formatDate(day))}
                          >
                            <span className="truncate">
                              {formatShortDate(day)}
                            </span>
                            <Icon
                              name="forward"
                              size={14}
                              className="ml-auto text-muted-foreground"
                            />
                          </MenuSubTrigger>
                          <MenuSubContent
                            data-feedback-private
                            data-feedback-redact
                          >
                            <MenuGroup>
                              <MenuGroupLabel>
                                {formatShortDate(day)}
                              </MenuGroupLabel>
                              <AddDayItems
                                settings={settings}
                                day={day}
                                today={today}
                                onAdd={add}
                              />
                            </MenuGroup>
                          </MenuSubContent>
                        </MenuSub>
                      ))}
                    </MenuGroup>
                  </>
                )}
              </MenuContent>
            )}
          </Menu>
          <HeaderIconButton
            label={editCopy.duplicate}
            icon="copy"
            disabled={chosen.length === 0}
            onClick={duplicate}
          />
          <HeaderIconButton
            label={editCopy.delete}
            icon="trash"
            tone="danger"
            disabled={chosen.length === 0}
            // Names exactly the sessions chosen, so an approval for one
            // selection can't delete another.
            data-agent-confirm={
              chosen.length
                ? targetedConfirm(
                    JSON.stringify(chosen.map(({ edit }) => edit)),
                    `Deletes ${chosen.map(({ name, edit }) => `${name} on ${formatDate(edit.day)}`).join(", ")} from the plan`,
                  )
                : undefined
            }
            onClick={remove}
          />
          {chosen.length > 0 && (
            <Button
              aria-label={editCopy.clear}
              title={editCopy.clear}
              className="ml-0.5 inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-volt px-2.5 text-xs font-bold text-volt-foreground tabular-nums transition-colors hover:bg-primary-hover"
              onClick={clearSelection}
            >
              <span aria-hidden="true">{chosen.length}</span>
              <Icon name="close" size={14} />
            </Button>
          )}
          <span className="sr-only" aria-live="polite">
            {chosen.length ? editCopy.selected(chosen.length) : ""}
          </span>
        </div>
        <span className="flex-1" />
        <span
          aria-hidden="true"
          className="mx-0.5 h-5 w-px flex-none bg-ink-muted/30"
        />
        <div data-slot="week-edit-actions" className="flex items-center gap-1">
          <HeaderIconButton
            label={editCopy.undo}
            icon="undo"
            disabled={history.done.length === 0}
            data-agent-confirm={historyConfirm(
              "undo",
              `Undoes the latest change to ${weekRange}`,
            )}
            onClick={() => travel("undo")}
          />
          <HeaderIconButton
            label={editCopy.redo}
            icon="redo"
            disabled={history.undone.length === 0}
            data-agent-confirm={historyConfirm(
              "redo",
              `Redoes the latest undone change to ${weekRange}`,
            )}
            onClick={() => travel("redo")}
          />
          <HeaderIconButton
            ref={setDoneNode}
            label={editCopy.done}
            icon="check"
            tone="primary"
            className={cn(
              buttonVariants({ appearance: "primary", size: "icon" }),
              "size-9 sm:size-10",
            )}
            onClick={onDone}
          />
        </div>
      </div>
      <ol
        ref={list}
        className={cn(
          "m-0 list-none divide-y divide-border border-b border-border p-0",
          dragged && "cursor-grabbing select-none",
        )}
      >
        {rows.map(({ day, open, sessions }) => {
          const [weekday = "", number = ""] = formatShortDate(day).split(" ");
          return (
            <li
              key={day}
              data-day={day}
              data-drop={(dragged && open) || undefined}
              data-over={drag?.over === day || undefined}
              className={cn(
                "flex min-h-14 items-start gap-3 px-gutter py-2 transition-colors sm:min-h-13",
                !open && "bg-muted/35",
                "data-drop:bg-muted/25 data-over:bg-accent data-over:shadow-[inset_3px_0_0_0_var(--color-emphasis),inset_0_0_0_1.5px_var(--color-emphasis)]",
              )}
            >
              <Link
                to="/"
                search={dateSearch(day, today)}
                aria-label={formatDate(day)}
                aria-current={day === date ? "date" : undefined}
                className="flex min-h-10 w-16.5 flex-none items-center gap-1.5 rounded-sm text-foreground no-underline"
              >
                <span className="w-8 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
                  {weekday}
                </span>
                <span
                  className={cn(
                    "grid size-7 flex-none place-items-center rounded-full text-[0.9375rem] font-bold tabular-nums",
                    day === today && "bg-emphasis text-emphasis-foreground",
                    day === date &&
                      day !== today &&
                      "bg-volt text-volt-foreground",
                    !open &&
                      day !== today &&
                      day !== date &&
                      "text-muted-foreground",
                  )}
                >
                  {number}
                </span>
              </Link>
              <div className="grid min-w-0 flex-1 gap-1">
                {sessions.length === 0 ? (
                  <div className="flex min-h-10 items-center gap-2.5 px-1.5">
                    <span className="size-5 flex-none" aria-hidden="true" />
                    <span className="size-2.5 flex-none" aria-hidden="true" />
                    <span className="text-[0.9375rem] font-semibold text-muted-foreground">
                      {weekCopy.rest}
                    </span>
                  </div>
                ) : (
                  sessions.map((session) => {
                    const { edit } = session;
                    if (!edit)
                      return (
                        <div
                          key={session.key}
                          data-session-locked
                          className="flex min-h-10 items-center gap-2.5 rounded-md px-1.5 text-muted-foreground"
                        >
                          <span
                            className="grid size-5 flex-none place-items-center text-muted-foreground/80"
                            aria-hidden="true"
                          >
                            <Icon name="lock" size={14} />
                          </span>
                          <SessionSwatch
                            kind={session.kind}
                            className="opacity-65"
                          />
                          <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold">
                            {session.name}
                          </span>
                          <span className="sr-only">, fixed</span>
                        </div>
                      );
                    const editing = { ...session, edit };
                    const isSelected = kept.includes(session.key);
                    return (
                      <div
                        key={session.key}
                        ref={(element) => {
                          if (element)
                            rowsRef.current.set(session.key, element);
                          else rowsRef.current.delete(session.key);
                        }}
                        data-session-row
                        data-selected={isSelected || undefined}
                        data-dragging={drag?.key === session.key || undefined}
                        className={cn(
                          "flex min-h-10 items-center gap-1 rounded-md transition-[background-color,box-shadow] duration-100",
                          isSelected
                            ? "bg-accent ring-1 ring-accent-border ring-inset"
                            : "hover:bg-muted/70",
                          "data-dragging:pointer-events-none data-dragging:relative data-dragging:z-30 data-dragging:translate-x-(--drag-x) data-dragging:translate-y-(--drag-y) data-dragging:bg-card data-dragging:shadow-lift data-dragging:ring-2 data-dragging:ring-emphasis",
                        )}
                      >
                        <Button
                          data-session
                          aria-pressed={isSelected}
                          aria-label={`${session.name}, ${formatDate(day)}`}
                          className="group/select flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-l-md py-1.5 pr-1 pl-1.5 text-left text-foreground select-none"
                          onClick={() => toggleSelect(edit)}
                        >
                          <span
                            aria-hidden="true"
                            className={selectionCircleVariants({
                              selected: isSelected,
                            })}
                          >
                            {isSelected && <Icon name="check" size={12} />}
                          </span>
                          <SessionSwatch kind={session.kind} />
                          <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold">
                            {session.name}
                          </span>
                        </Button>
                        <Button
                          ref={(element: HTMLButtonElement | null) => {
                            if (element)
                              handles.current.set(session.key, element);
                            else handles.current.delete(session.key);
                          }}
                          data-drag-handle
                          aria-label={editCopy.move(
                            session.name,
                            formatDate(day),
                          )}
                          title={editCopy.move(session.name, formatDate(day))}
                          className={cn(
                            "grid size-10 flex-none cursor-grab touch-none place-items-center rounded-md text-muted-foreground transition-colors select-none hover:bg-muted hover:text-foreground active:cursor-grabbing",
                            "scroll-mt-[calc(var(--header)+env(safe-area-inset-top)+4rem)] scroll-mb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+0.75rem)]",
                            isSelected &&
                              "text-accent-foreground hover:bg-accent-border/40",
                          )}
                          onPointerDown={(
                            event: PointerEvent<HTMLButtonElement>,
                          ) => pointerDown(event, editing)}
                          onKeyDown={(
                            event: KeyboardEvent<HTMLButtonElement>,
                          ) => step(event, editing)}
                        >
                          <Icon name="grip" size={18} />
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p
        id="week-editor-help"
        className="m-0 px-gutter py-3 text-meta text-muted-foreground"
      >
        {editCopy.help}
      </p>
      <div
        data-slot="week-edit-links"
        className="flex flex-wrap justify-center gap-x-5 px-gutter pb-3"
      >
        <ConfirmButton
          className={linkClass}
          disabled={!canResetWeek(settings, days, sync.records)}
          // Names the week, so an approval for one week can't reset another,
          // and binds the answer to the plan the person saw.
          target={`${monday}:${seenTarget(seenPlan)}`}
          agentConfirm={`Resets ${weekRange} to the repeating schedule`}
          question={{
            title: "Reset this week?",
            description:
              "Reset this week to the repeating schedule? Days with a started or recorded session stay as they are.",
            confirm: "Reset week",
          }}
          onConfirm={reset}
        >
          {weekCopy.reset}
        </ConfirmButton>
        <Button
          className={linkClass}
          render={<Link to="/schedule" search={{}} />}
        >
          {weekCopy.schedule}
        </Button>
      </div>
      <p
        data-slot="week-editor-announcement"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      >
        <span key={announcement.count}>{announcement.text}</span>
      </p>
    </section>
  );
}
