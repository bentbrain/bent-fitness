import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, PointerEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Menu, MenuGroup, MenuSub, MenuTrigger } from "@ui-sdk/react/menu";
import { Button } from "@bent/ui/sdk/button";
import { cva } from "class-variance-authority";
import { cn } from "@bent/ui/utils";
import { requiredContract } from "@bent/fitness-contracts";
import {
  completedActivity,
  dateSearch,
  formatDate,
  formatShortDate,
  multipleSessionsContract,
  mondayOf,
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
  editorSelection,
  moveSelectedSessions,
  openWeekDraft,
  saveWeekDraft,
  sessionName,
  undoWeekEdit,
  emptyWeekEditHistory,
  weekCopy,
  weekDays,
} from "@bent/fitness-contracts/week";
import type { DaySessionRef } from "@bent/fitness-contracts/week";
import {
  dateNav,
  weekRange as formatWeekRange,
} from "@bent/fitness-contracts/date-nav";
import { SheetTitle } from "./ui/sheet";
import { Alert } from "./ui/alert";
import { useAccount } from "./account-context";
import { askPerson, ConfirmButton, targetedConfirm } from "./confirm";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { seenTarget } from "./record-edit";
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
  onStructuredRun,
  onAdd,
}: {
  settings: Settings;
  day: string;
  onStructuredRun: (day: string) => void;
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
      <MenuItem onSelect={() => onStructuredRun(day)}>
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

/** One draft stays open across weeks until the person saves or cancels. */
export function WeekEditor({ onClose }: { onClose: () => void }) {
  const { sync, settings: saved, today, date: initialDate } = useAccount();
  const navigate = useNavigate();
  const [date, setDate] = useState(initialDate);
  const monday = mondayOf(date);
  const nav = dateNav("week", date, today);
  const [opened] = useState(() => openWeekDraft(saved, today));
  const [history, setHistory] = useState(emptyWeekEditHistory);
  const settings = history.done.at(-1)?.after ?? opened.settings;
  const [message, setMessage] = useState("");
  function apply(change: (current: Settings) => Result) {
    const result = change(settings);
    if ("error" in result) {
      setMessage(result.error);
      return false;
    }
    if (requiredContract(result.settings) > sync.storedContract) {
      setMessage(editCopy.newer);
      return false;
    }
    setHistory(
      recordWeekEdit(history, settings, result.settings, date, sync.records),
    );
    setMessage("");
    return true;
  }
  function save() {
    const error = saveWeekDraft(opened, history, today, sync.records, sync);
    if (error) {
      setMessage(error);
      return false;
    }
    onClose();
    return true;
  }
  async function openStructuredRun(day: string) {
    if (
      history.done.length &&
      !(await askPerson({
        title: editCopy.saveFirst,
        confirm: editCopy.continue,
      }))
    )
      return;
    if (current.current.save())
      void navigate({
        to: "/run",
        search: { ...dateSearch(day, today), addSession: true },
      });
  }
  const [selected, setSelected] = useState<DaySessionRef[]>([]);
  const [drag, setDrag] = useState<{ key: string; over?: string }>();
  const [announcement, setAnnouncementState] = useState({ text: "", count: 0 });
  // Each announcement replaces the live region's message, so screen readers
  // read a repeated one again.
  const setAnnouncement = (text: string) =>
    setAnnouncementState((current) => ({ text, count: current.count + 1 }));
  const rowsRef = useRef(new Map<string, HTMLDivElement>());
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const saveButton = useRef<HTMLButtonElement | null>(null);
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
  const chosen = editorSelection(settings, selected, today, sync.records);
  if (chosen.length !== selected.length) setSelected(chosen);
  const kept = chosen.map(daySessionKey);
  const settingsRevision =
    sync.records.find((record) => record.id === settingsId)?.revision ?? 0;
  // The plan the person sees, which a reset must still match.
  const seenPlan = {
    id: settingsId,
    revision: settingsRevision,
    data: settings,
  };
  const weekRange = formatWeekRange(monday, today);
  // A workout can sync while a drag or a save confirmation is in progress.
  const current = useRef<{
    rows: typeof rows;
    move: typeof move;
    save: typeof save;
    lift?: (active: Press) => void;
  }>({ rows, move, save });

  useLayoutEffect(() => {
    current.current.rows = rows;
    current.current.move = move;
    current.current.save = save;
    if (!focusKey.current) return;
    const handle = handles.current.get(focusKey.current);
    handle?.focus({ preventScroll: true });
    handle?.scrollIntoView({ block: "nearest" });
    focusKey.current = "";
  });

  function keepFocusInEditor() {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        (active instanceof HTMLButtonElement && active.disabled)
      )
        saveButton.current?.focus();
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
    // Catch Escape before the dialog treats it as Cancel.
    const keyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && press.current?.dragging) {
        event.preventDefault();
        event.stopPropagation();
        end();
      }
    };
    // A touch drag on a handle moves the session instead of scrolling the page.
    const touchMove = (event: TouchEvent) => {
      if (press.current?.dragging) event.preventDefault();
    };
    window.addEventListener("pointermove", pointerMove);
    window.addEventListener("pointerup", pointerUp);
    window.addEventListener("pointercancel", pointerCancel);
    window.addEventListener("keydown", keyDown, true);
    window.addEventListener("touchmove", touchMove, { passive: false });
    return () => {
      end();
      window.removeEventListener("pointermove", pointerMove);
      window.removeEventListener("pointerup", pointerUp);
      window.removeEventListener("pointercancel", pointerCancel);
      window.removeEventListener("keydown", keyDown, true);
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
        duplicateDaySessions(latest, chosen, today, sync.records, () =>
          crypto.randomUUID(),
        ),
      )
    ) {
      setSelected([]);
      keepFocusInEditor();
    }
  }

  function remove() {
    if (
      apply((latest) => deleteDaySessions(latest, chosen, today, sync.records))
    ) {
      setSelected([]);
      keepFocusInEditor();
    }
  }

  function reset() {
    if (
      apply((current) => ({ settings: resetWeek(current, days, sync.records) }))
    )
      clearSelection();
  }

  // Approval follows the actual step, which may affect another week.
  function historyConfirm(direction: "undo" | "redo") {
    const step = (direction === "undo" ? history.done : history.undone).at(-1);
    if (!step) return undefined;
    const action = direction === "undo" ? "Undoes" : "Redoes";
    return targetedConfirm(
      JSON.stringify([direction, step]),
      `${action} the change made while editing ${formatWeekRange(mondayOf(step.date), today)}`,
    );
  }

  /** Takes back the latest change, or makes the latest undone one again. */
  function travel(direction: "undo" | "redo") {
    const result =
      direction === "undo"
        ? undoWeekEdit(history, settings)
        : redoWeekEdit(history, settings, today, sync.records, opened);
    if ("error" in result) {
      setMessage(result.error);
      return;
    }
    setDate(result.date);
    setHistory(result.history);
    setSelected([]);
    setMessage("");
    setAnnouncement(direction === "undo" ? editCopy.undone : editCopy.redone);
    keepFocusInEditor();
  }

  const dragged = editable.find(({ key }) => key === drag?.key);
  return (
    <section
      data-slot="week-editor"
      aria-label={editCopy.edit}
      className="grid min-w-0 pb-[env(safe-area-inset-bottom)]"
    >
      <div
        ref={header}
        data-slot="week-editor-header"
        className="sticky top-0 z-40 bg-card pt-[env(safe-area-inset-top)]"
      >
        <div className="flex items-center justify-between gap-2 px-gutter py-2">
          <Button
            appearance="outline"
            size="sm"
            onClick={onClose}
            data-agent-confirm={
              history.done.length
                ? targetedConfirm(
                    seenTarget(seenPlan),
                    "Discards all unsaved changes to the training plan",
                  )
                : undefined
            }
          >
            {editCopy.cancel}
          </Button>
          <SheetTitle>{editCopy.edit}</SheetTitle>
          <Button
            ref={saveButton}
            data-week-save
            appearance="primary"
            size="sm"
            data-agent-confirm={
              history.done.length
                ? targetedConfirm(
                    seenTarget(seenPlan),
                    "Saves all changes to the training plan",
                  )
                : undefined
            }
            onClick={save}
          >
            {editCopy.save}
          </Button>
        </div>
        <div className="flex items-center justify-between px-gutter pb-2">
          <Button
            appearance="outline"
            size="icon"
            aria-label={`${nav.previous.label}, week editor`}
            disabled={!nav.previous.date}
            onClick={() => nav.previous.date && setDate(nav.previous.date)}
          >
            <Icon name="back" size={18} />
          </Button>
          <span className="text-base font-semibold" aria-live="polite">
            {weekRange}
          </span>
          <Button
            appearance="outline"
            size="icon"
            aria-label={`${nav.next.label}, week editor`}
            disabled={!nav.next.date}
            onClick={() => nav.next.date && setDate(nav.next.date)}
          >
            <Icon name="forward" size={18} />
          </Button>
        </div>
        <div className="flex min-h-14 items-center gap-1 border-y border-ink-border bg-ink px-gutter py-1.5 text-ink-foreground">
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
                    <MenuGroupLabel>
                      {formatShortDate(defaultDay)}
                    </MenuGroupLabel>
                    <AddDayItems
                      settings={settings}
                      day={defaultDay}
                      onStructuredRun={openStructuredRun}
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
                                  onStructuredRun={openStructuredRun}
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
                      JSON.stringify(chosen),
                      `Deletes ${chosen.map(({ plan, day }) => `${sessionName(plan)} on ${formatDate(day)}`).join(", ")} from the plan`,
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
          <div
            data-slot="week-edit-actions"
            className="flex items-center gap-1"
          >
            <HeaderIconButton
              label={editCopy.undo}
              icon="undo"
              disabled={history.done.length === 0}
              data-agent-confirm={historyConfirm("undo")}
              onClick={() => travel("undo")}
            />
            <HeaderIconButton
              label={editCopy.redo}
              icon="redo"
              disabled={history.undone.length === 0}
              data-agent-confirm={historyConfirm("redo")}
              onClick={() => travel("redo")}
            />
          </div>
        </div>
        {message && (
          <Alert role="alert" variant="missed">
            {message}
          </Alert>
        )}
      </div>
      <ol
        ref={list}
        className={cn(
          "m-0 list-none divide-y divide-border border-b border-border p-0",
          dragged && "cursor-grabbing select-none",
        )}
      >
        {rows.map(({ day, open, sessions }) => {
          const rest = sessions.length === 0;
          const canMove = open && chosen.some((ref) => ref.day !== day);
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
              <Button
                onClick={() => setDate(day)}
                aria-label={`Select ${formatDate(day)}`}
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
              </Button>
              <div className="grid min-w-0 flex-1 grid-cols-1 gap-1">
                {canMove && (
                  <Button
                    appearance="outline"
                    size="sm"
                    className={
                      rest
                        ? "min-h-10 justify-between rounded-md"
                        : "justify-self-start"
                    }
                    aria-label={editCopy.moveTo(formatDate(day), rest)}
                    onClick={() => {
                      if (
                        apply((current) =>
                          moveSelectedSessions(
                            current,
                            chosen,
                            day,
                            today,
                            sync.records,
                            () => crypto.randomUUID(),
                          ),
                        )
                      )
                        clearSelection();
                    }}
                  >
                    {rest && (
                      <span className="text-[0.9375rem] text-muted-foreground">
                        {weekCopy.rest}
                      </span>
                    )}
                    {editCopy.moveHere}
                  </Button>
                )}
                {rest && !canMove ? (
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
                          <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold wrap-anywhere">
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
                          <span className="min-w-0 flex-1 text-[0.9375rem] font-semibold wrap-anywhere">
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
                          aria-keyshortcuts="ArrowUp ArrowDown"
                          aria-label={editCopy.move(
                            session.name,
                            formatDate(day),
                          )}
                          title={editCopy.move(session.name, formatDate(day))}
                          className={cn(
                            "grid size-10 flex-none cursor-grab touch-none place-items-center rounded-md text-muted-foreground transition-colors select-none hover:bg-muted hover:text-foreground active:cursor-grabbing",
                            "scroll-mt-[calc(11rem+env(safe-area-inset-top))] scroll-mb-3",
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
      <div
        data-slot="week-edit-links"
        className="flex flex-wrap justify-center gap-x-5 px-gutter py-4"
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
        {history.done.length ? (
          <ConfirmButton
            className={linkClass}
            question={{ title: editCopy.saveFirst, confirm: editCopy.continue }}
            target={seenTarget(seenPlan)}
            agentConfirm="Saves all changes and opens the repeating schedule"
            onConfirm={() => {
              if (current.current.save())
                void navigate({ to: "/schedule", search: {} });
            }}
          >
            {weekCopy.schedule}
          </ConfirmButton>
        ) : (
          <Button
            className={linkClass}
            render={<Link to="/schedule" search={{}} />}
          >
            {weekCopy.schedule}
          </Button>
        )}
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
