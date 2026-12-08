import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { Dialog } from "@ui-sdk/react/dialog";
import { Button } from "@bent/ui/sdk/button";
import { Checkbox } from "@bent/ui/sdk/field";
import { cn } from "@bent/ui/utils";
import { sameData, settingsId } from "@bent/fitness-contracts/domain";
import {
  maximumRunSteps,
  runCopy,
  runWeekday,
} from "@bent/fitness-contracts/running";
import type {
  RunEffortZone,
  RunStepDraft,
  StructuredRun,
} from "@bent/fitness-contracts/running";
import {
  addRunBlock,
  duplicateRunBlockStep,
  moveRunBlock,
  moveRunStepIntoRepeat,
  moveRunStepOutOfRepeat,
  nudgeRunBlockStep,
  parseRunBlocksPlan,
  placeRunBlock,
  removeRunBlockStep,
  runBlockMoves,
  runBlockPlace,
  runBlockStep,
  runBlockPresetZone,
  runBlockPresets,
  runBlockStepSpoken,
  runBlocksInvalidStep,
  runBlocksPreview,
  runBlocksStepCount,
  runDraftPace,
  runDraftPaceError,
  runDraftTarget,
  runPlanDraft,
  runRepeatCanSkipLast,
  runRepeatSpoken,
  setRunRepeatCount,
  setRunRepeatSkip,
  updateRunBlockStep,
} from "@bent/fitness-contracts/run-blocks";
import type {
  RunBlockPreset,
  RunBlockSlot,
  RunBlocksChange,
  RunPlanBlock,
  RunPlanRepeat,
} from "@bent/fitness-contracts/run-blocks";
import { saveExtraSession, saveRunPlan } from "@bent/fitness-contracts/week";
import { useAccount } from "./account-context";
import { ChoiceField, TextField } from "./fields";
import { Icon } from "./icons";
import { RunTimelineBar, runZoneFill } from "./run-plan";
import { cardVariants } from "./ui/card";
import {
  SheetBackdrop,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "./ui/sheet";

/** How far a press moves before it becomes a drag, in pixels. */
const dragThreshold = 6;
/** How close to the window's edge a drag starts scrolling, in pixels. */
const scrollEdge = 72;

/** What a drag carries: a step or repeat already in the plan, or a new block. */
type DragSource =
  { id: string; label: string } | { preset: RunBlockPreset; label: string };
type Press = { source: DragSource; pointer: number; x: number; y: number };

const eyebrowClass = "m-0 text-eyebrow text-muted-foreground uppercase";
const roundClass =
  "grid size-9 flex-none place-items-center rounded-full border border-border-strong bg-card text-foreground transition-colors hover:not-disabled:bg-muted disabled:opacity-40";
const gripClass =
  "grid h-11 w-7 flex-none cursor-grab touch-none place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:-outline-offset-2";

/** A round effort dot in a zone's colour. */
function ZoneDot({
  zone,
  className,
}: {
  zone: RunEffortZone;
  className?: string;
}) {
  return (
    <i
      data-slot="run-zone-dot"
      aria-hidden="true"
      className={cn(
        "inline-block size-3 flex-none rounded-full",
        runZoneFill[zone],
        className,
      )}
    />
  );
}

/** − value +, as on each card and on a repeat's count. */
function Stepper({
  value,
  less,
  more,
  onLess,
  onMore,
  lessDisabled,
  moreDisabled,
  className,
  children,
}: {
  value?: ReactNode;
  less: string;
  more: string;
  onLess: () => void;
  onMore: () => void;
  lessDisabled?: boolean;
  moreDisabled?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      data-slot="run-plan-stepper"
      className={cn("flex flex-none items-center gap-1", className)}
    >
      <Button
        type="button"
        className={roundClass}
        aria-label={less}
        disabled={lessDisabled}
        onClick={onLess}
      >
        <Icon name="minus" size={16} />
      </Button>
      {children ?? (
        <span
          className="w-14 text-center text-sm font-bold tabular-nums"
          aria-hidden="true"
        >
          {value}
        </span>
      )}
      <Button
        type="button"
        className={roundClass}
        aria-label={more}
        disabled={moreDisabled}
        onClick={onMore}
      >
        <Icon name="plus" size={16} />
      </Button>
    </div>
  );
}

/** A place a dragged block can land, shown as a line while it's the nearest one. */
function DropSlot({ slot, active }: { slot: RunBlockSlot; active: boolean }) {
  return (
    <div
      data-drop={slot.repeat ?? ""}
      data-drop-index={slot.index}
      aria-hidden="true"
      className="relative h-2.5"
    >
      <span
        className={cn(
          "absolute inset-x-1 top-1/2 h-0.75 -translate-y-1/2 rounded-full bg-foreground",
          !active && "hidden",
        )}
      />
    </div>
  );
}

const sameSlot = (a: RunBlockSlot | undefined, b: RunBlockSlot) =>
  Boolean(a) && a?.index === b.index && (a?.repeat ?? "") === (b.repeat ?? "");

/**
 * Plans a run from blocks and repeat groups, with a time-scaled overview of
 * the whole run. Saving writes each repeat out as steps.
 */
export function RunPlanEditor({
  day,
  run,
  sessionId,
  addSession,
  onClose,
}: {
  day: string;
  run?: StructuredRun;
  sessionId?: string;
  addSession?: boolean;
  onClose: () => void;
}) {
  const { settings, sync, today } = useAccount();
  const [origin] = useState(() => sync.latest(settingsId));
  const weekday = runWeekday(day);
  const datedSession = Boolean(sessionId || addSession);
  const weekly = !datedSession && weekday && settings.weeklyRuns?.[weekday];
  const dated = settings.dayPlans?.[day]?.run;
  // Before the plan's start date the day shows as a rest day, so the form
  // plans a run for this date, starting from the weekly run's steps.
  const [repeat, setRepeat] = useState(
    Boolean(weekly && !settings.dayPlans?.[day] && day >= settings.startDate),
  );
  const [draft, setDraft] = useState(() =>
    runPlanDraft(run ?? (weekly || undefined)),
  );
  const blocks = draft.blocks;
  const [error, setError] = useState("");
  // Each announcement is a new element, so a repeated message is read again.
  const [announcement, setAnnouncementState] = useState({ text: "", key: 0 });
  const setAnnouncement = (text: string) =>
    setAnnouncementState((current) => ({ text, key: current.key + 1 }));
  const [editing, setEditing] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const [dragging, setDragging] = useState<DragSource>();
  const [drop, setDrop] = useState<RunBlockSlot>();
  const lane = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const press = useRef<Press>(undefined);
  const drag = useRef<Press & { drop?: RunBlockSlot }>(undefined);
  const frame = useRef(0);
  const ignoreClick = useRef(false);
  const heldPointer = useRef<number>(undefined);
  const focusAfter = useRef<string>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const preview = useMemo(
    () => runBlocksPreview(draft.name, blocks, draft.distance),
    [draft.name, blocks, draft.distance],
  );
  const count = runBlocksStepCount(blocks);

  useEffect(() => {
    heading.current?.focus();
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // A moved card keeps keyboard focus on the control that moved it.
  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = undefined;
    const element = lane.current?.querySelector<HTMLElement>(target);
    element?.focus();
    element?.scrollIntoView({ block: "nearest" });
  });

  function setBlocks(next: RunPlanBlock[]) {
    setDraft((current) => ({ ...current, blocks: next }));
    setError("");
  }
  /** Opens Edit step for a step, clearing a message about something else. */
  function openStep(id: string) {
    setEditing(id);
    setError("");
  }
  /** Applies a change and says what happened, or why it didn't. */
  function apply(change: RunBlocksChange, said?: string) {
    if (change.error) {
      setAnnouncement(change.error);
      setError(change.error);
      return false;
    }
    if (change.blocks === blocks) return false;
    setBlocks(change.blocks);
    if (said) setAnnouncement(said);
    return true;
  }
  function move(id: string, change: RunBlocksChange, focus: string) {
    if (apply(change, runBlockPlace(change.blocks, id)))
      focusAfter.current = focus;
  }

  function save(plan: StructuredRun | null) {
    const latest = sync.latest(settingsId);
    if (
      !origin ||
      latest?.revision !== origin.revision ||
      latest.data?.kind !== "settings" ||
      !sameData(latest.data, origin.data)
    ) {
      setError(runCopy.conflict);
      return;
    }
    const result = sessionId
      ? saveExtraSession(latest.data, day, today, sync.records, {
          id: sessionId,
          run: plan,
        })
      : addSession && plan
        ? saveExtraSession(latest.data, day, today, sync.records, {
            add: { id: crypto.randomUUID(), type: "run", run: plan },
          })
        : saveRunPlan(latest.data, day, today, sync.records, repeat, plan);
    if ("error" in result) setError(result.error);
    else if (sync.put(result.settings, settingsId, origin.revision)) onClose();
    else setError(runCopy.failed);
  }

  function showCard(id: string) {
    setHighlight(id);
    const card = lane.current?.querySelector(`[data-card="${CSS.escape(id)}"]`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /** The drop slot nearest the pointer. A repeat can only land between blocks. */
  function nearestSlot(source: DragSource, x: number, y: number) {
    const intoRepeat =
      "preset" in source
        ? source.preset !== "repeat"
        : !blocks.some(
            (block) => block.kind === "repeat" && block.id === source.id,
          );
    let best: RunBlockSlot | undefined;
    let distance = Infinity;
    for (const element of lane.current?.querySelectorAll<HTMLElement>(
      "[data-drop]",
    ) ?? []) {
      const repeatId = element.dataset.drop;
      if (repeatId && !intoRepeat) continue;
      const box = element.getBoundingClientRect();
      const away =
        Math.abs(y - (box.top + box.height / 2)) +
        (x < box.left || x > box.right ? 40 : 0);
      if (away < distance) {
        distance = away;
        best = {
          ...(repeatId ? { repeat: repeatId } : {}),
          index: Number(element.dataset.dropIndex),
        };
      }
    }
    return best;
  }

  function moveGhost(x: number, y: number) {
    const element = ghost.current;
    if (!element) return;
    element.style.translate = `${x + 12}px ${y - 18}px`;
  }

  function autoScroll() {
    const active = drag.current;
    if (!active) return;
    const speed =
      active.y < scrollEdge
        ? -Math.ceil((scrollEdge - active.y) / 4)
        : active.y > window.innerHeight - scrollEdge
          ? Math.ceil((active.y - window.innerHeight + scrollEdge) / 4)
          : 0;
    if (speed) {
      window.scrollBy(0, speed);
      active.drop = nearestSlot(active.source, active.x, active.y);
      setDrop(active.drop);
    }
    frame.current = requestAnimationFrame(autoScroll);
  }

  /** Lets clicks through again once the release's own click has passed. */
  function releaseClick() {
    setTimeout(() => {
      ignoreClick.current = false;
    }, 0);
  }

  /** Ends a drag. `held` is the pointer still down after Escape. */
  function endDrag(dropped: boolean, held?: number) {
    const active = drag.current;
    drag.current = undefined;
    press.current = undefined;
    cancelAnimationFrame(frame.current);
    setDragging(undefined);
    setDrop(undefined);
    if (!active) return;
    // The click that follows a drag's release doesn't add or open anything.
    ignoreClick.current = true;
    heldPointer.current = held;
    if (held === undefined) releaseClick();
    if (!dropped || !active.drop) {
      setAnnouncement(runCopy.moveCancelled);
      return;
    }
    const { source, drop: slot } = active;
    if ("preset" in source)
      apply(
        addRunBlock(blocks, source.preset, slot),
        runCopy.added(source.label),
      );
    else {
      const change = placeRunBlock(blocks, source.id, slot);
      apply(change, runBlockPlace(change.blocks, source.id));
    }
  }

  // Window listeners follow a drag that starts on a block button or a grip.
  useEffect(() => {
    function onMove(event: globalThis.PointerEvent) {
      const start = press.current;
      if (start && event.pointerId === start.pointer && !drag.current) {
        if (event.pointerType === "mouse" && (event.buttons & 1) === 0) {
          press.current = undefined;
          return;
        }
        if (
          Math.hypot(event.clientX - start.x, event.clientY - start.y) >
          dragThreshold
        ) {
          drag.current = { ...start, x: event.clientX, y: event.clientY };
          setDragging(start.source);
          frame.current = requestAnimationFrame(autoScroll);
        }
      }
      const active = drag.current;
      if (!active || event.pointerId !== active.pointer) return;
      event.preventDefault();
      active.x = event.clientX;
      active.y = event.clientY;
      moveGhost(event.clientX, event.clientY);
      active.drop = nearestSlot(active.source, event.clientX, event.clientY);
      setDrop(active.drop);
    }
    function onUp(event: globalThis.PointerEvent) {
      if (heldPointer.current === event.pointerId) {
        heldPointer.current = undefined;
        releaseClick();
      }
      if (press.current?.pointer === event.pointerId && !drag.current)
        press.current = undefined;
      if (drag.current?.pointer === event.pointerId)
        endDrag(event.type === "pointerup");
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape" && drag.current) {
        event.preventDefault();
        endDrag(false, drag.current.pointer);
      }
    }
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
    };
  });

  function startPress(event: PointerEvent<HTMLElement>, source: DragSource) {
    if (event.button !== 0 || press.current || drag.current) return;
    ignoreClick.current = false;
    heldPointer.current = undefined;
    press.current = {
      source,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    moveGhost(event.clientX, event.clientY);
  }

  /** Alt with an arrow moves a card or a repeat; on a grip, the arrows alone do. */
  function moveKeys(
    event: KeyboardEvent<HTMLElement>,
    id: string,
    focus: string,
    grip: boolean,
  ) {
    const direction =
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (!direction || (!grip && !event.altKey)) return;
    event.preventDefault();
    move(id, moveRunBlock(blocks, id, direction), focus);
  }

  const lifted = dragging && "id" in dragging ? dragging.id : undefined;
  const editingStep = editing ? runBlockStep(blocks, editing) : undefined;
  const editingRepeat = editing
    ? blocks.find(
        (block): block is RunPlanRepeat =>
          block.kind === "repeat" &&
          block.steps.some((step) => step.id === editing),
      )
    : undefined;

  function stepCard(step: RunStepDraft, group?: RunPlanRepeat) {
    const name = runCopy.stepLabel(step.name);
    const target = runDraftTarget(step);
    const spoken = runBlockStepSpoken(step, group);
    return (
      <div
        key={step.id}
        data-card={step.id}
        data-slot="run-plan-step"
        data-highlight={highlight === step.id || undefined}
        data-lifted={lifted === step.id || undefined}
        className="flex min-w-0 scroll-mt-[calc(var(--header)+14rem)] items-center gap-1.5 rounded-md border border-border bg-card py-1.5 pr-1.5 pl-0.5 transition-[opacity,border-color] data-highlight:border-foreground data-highlight:ring-1 data-highlight:ring-foreground data-lifted:opacity-40"
      >
        <Button
          type="button"
          data-grip={step.id}
          className={gripClass}
          aria-label={runCopy.move(name)}
          aria-describedby="run-plan-move-help"
          onPointerDown={(event: PointerEvent<HTMLButtonElement>) =>
            startPress(event, { id: step.id, label: name })
          }
          onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) =>
            moveKeys(
              event,
              step.id,
              `[data-grip="${CSS.escape(step.id)}"]`,
              true,
            )
          }
        >
          <Icon name="grip" size={18} />
        </Button>
        <ZoneDot zone={preview.zones.get(step.id) ?? "other"} />
        <Button
          type="button"
          data-open={step.id}
          className="grid min-w-0 flex-1 justify-items-start rounded-sm px-1 py-0.5 text-left hover:bg-muted"
          aria-label={`${spoken}. ${runCopy.editStep}`}
          aria-describedby="run-plan-move-help"
          onClick={() => {
            setHighlight(step.id);
            openStep(step.id);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) =>
            moveKeys(
              event,
              step.id,
              `[data-open="${CSS.escape(step.id)}"]`,
              false,
            )
          }
        >
          <span className="block max-w-full truncate text-[0.9375rem] leading-5 font-semibold text-foreground">
            {name}
          </span>
          <span className="block max-w-full truncate text-xs leading-4 text-muted-foreground">
            {runDraftPace(step)}
          </span>
        </Button>
        <Stepper
          value={target || "–"}
          less={`${runCopy.shorter}, ${name}`}
          more={`${runCopy.longer}, ${name}`}
          onLess={() => {
            const next = nudgeRunBlockStep(blocks, step.id, -1);
            if (next !== blocks)
              apply(
                { blocks: next },
                `${name}, ${runDraftTarget(runBlockStep(next, step.id) ?? step)}`,
              );
          }}
          onMore={() => {
            const next = nudgeRunBlockStep(blocks, step.id, 1);
            apply(
              { blocks: next },
              `${name}, ${runDraftTarget(runBlockStep(next, step.id) ?? step)}`,
            );
          }}
        />
      </div>
    );
  }

  function repeatGroup(block: RunPlanRepeat) {
    const last = block.steps.at(-1);
    const moves = runBlockMoves(blocks, block.id);
    const spoken = runRepeatSpoken(blocks, block);
    const moveButtons = [
      { key: "up", direction: -1, label: runCopy.repeatUp, can: moves.up },
      { key: "down", direction: 1, label: runCopy.repeatDown, can: moves.down },
    ] as const;
    return (
      <div
        key={block.id}
        data-card={block.id}
        data-slot="run-plan-repeat"
        data-lifted={lifted === block.id || undefined}
        role="group"
        aria-label={`${runCopy.repeat}, ${runCopy.times(block.repeats)}`}
        className="grid min-w-0 scroll-mt-[calc(var(--header)+14rem)] rounded-lg border-2 border-dashed border-border-strong bg-muted/60 p-1.5 data-lifted:opacity-40"
      >
        <div className="flex min-w-0 items-center gap-1.5 pb-1">
          <Button
            type="button"
            data-grip={block.id}
            className={gripClass}
            aria-label={runCopy.move(runCopy.repeat)}
            aria-describedby="run-plan-move-help"
            onPointerDown={(event: PointerEvent<HTMLButtonElement>) =>
              startPress(event, {
                id: block.id,
                label: `${runCopy.repeat} ${block.repeats}×`,
              })
            }
            onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) =>
              moveKeys(
                event,
                block.id,
                `[data-grip="${CSS.escape(block.id)}"]`,
                true,
              )
            }
          >
            <Icon name="grip" size={18} />
          </Button>
          <div className="grid min-w-0 flex-1">
            <p className="m-0 text-[0.9375rem] font-bold">{runCopy.repeat}</p>
            <p className="m-0 text-xs text-muted-foreground">
              {runCopy.everyRep}
            </p>
          </div>
          <Stepper
            less={runCopy.fewerReps}
            more={runCopy.moreReps}
            lessDisabled={block.repeats <= 1}
            onLess={() =>
              apply(
                setRunRepeatCount(blocks, block.id, block.repeats - 1),
                runCopy.times(block.repeats - 1),
              )
            }
            onMore={() =>
              apply(
                setRunRepeatCount(blocks, block.id, block.repeats + 1),
                runCopy.times(block.repeats + 1),
              )
            }
          >
            <span
              role="spinbutton"
              tabIndex={0}
              aria-label={runCopy.repeatCount}
              aria-valuenow={block.repeats}
              aria-valuemin={1}
              aria-valuemax={maximumRunSteps}
              aria-valuetext={runCopy.times(block.repeats)}
              className="w-10 rounded-sm text-center text-base font-bold tabular-nums"
              onKeyDown={(event) => {
                const direction =
                  event.key === "ArrowUp"
                    ? 1
                    : event.key === "ArrowDown"
                      ? -1
                      : 0;
                if (!direction) return;
                event.preventDefault();
                const repeats = block.repeats + direction;
                if (repeats >= 1)
                  apply(
                    setRunRepeatCount(blocks, block.id, repeats),
                    runCopy.times(repeats),
                  );
              }}
            >
              {block.repeats}×
            </span>
          </Stepper>
        </div>
        <DropSlot
          slot={{ repeat: block.id, index: 0 }}
          active={sameSlot(drop, { repeat: block.id, index: 0 })}
        />
        {block.steps.map((step, inner) => (
          <div key={step.id} className="grid">
            {stepCard(step, block)}
            <DropSlot
              slot={{ repeat: block.id, index: inner + 1 }}
              active={sameSlot(drop, { repeat: block.id, index: inner + 1 })}
            />
          </div>
        ))}
        {runRepeatCanSkipLast(block) && last && (
          <Checkbox
            className="px-1"
            label={runCopy.skipLast(last.name)}
            checked={block.skipLastRecovery}
            onCheckedChange={(checked) =>
              apply(setRunRepeatSkip(blocks, block.id, checked))
            }
          />
        )}
        <div
          data-slot="run-plan-repeat-moves"
          className="flex flex-wrap gap-2 px-1 pt-1.5 pb-0.5"
        >
          {moveButtons.map(({ key, direction, label, can }) => (
            <Button
              key={key}
              type="button"
              appearance="outline"
              size="sm"
              data-move-repeat={key}
              aria-label={`${label}, ${spoken}`}
              // Focus stays on the control after the repeat reaches the end.
              disabled={!can}
              focusableWhenDisabled
              onClick={() =>
                move(
                  block.id,
                  moveRunBlock(blocks, block.id, direction),
                  `[data-card="${CSS.escape(block.id)}"] [data-move-repeat="${key}"]`,
                )
              }
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  const moves = editing ? runBlockMoves(blocks, editing) : undefined;
  function moveFromSheet(change: RunBlocksChange) {
    if (editing) apply(change, runBlockPlace(change.blocks, editing));
  }
  const paceError = editingStep ? runDraftPaceError(editingStep) : undefined;
  const sheetName = runCopy.stepLabel(editingStep?.name ?? "");

  return (
    <>
      <form
        data-slot="run-plan-editor"
        // On phones the editor sits on the page, so the step cards keep their room.
        className={cn(
          cardVariants(),
          "grid gap-5 max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:p-0 max-sm:shadow-none",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          const result = parseRunBlocksPlan(
            draft.name,
            blocks,
            draft.distance,
            sync.storedContract,
          );
          if (result.run) save(result.run);
          else {
            setError(result.error);
            const invalid = runBlocksInvalidStep(blocks);
            if (invalid) showCard(invalid);
          }
        }}
      >
        <h2
          ref={heading}
          tabIndex={-1}
          data-page-focus
          className="m-0 text-section-title"
        >
          {run ? runCopy.edit : runCopy.schedule}
        </h2>
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,20rem)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
          <div
            data-slot="run-plan-details"
            className="grid min-w-0 gap-3.5 lg:col-start-2 lg:row-start-1"
          >
            <TextField
              label={runCopy.name}
              required
              maxLength={160}
              value={draft.name}
              onValueChange={(name) =>
                setDraft((current) => ({ ...current, name }))
              }
            />
            {!datedSession && (
              <ChoiceField
                label={runCopy.frequency}
                value={repeat ? "weekly" : "once"}
                items={[
                  { value: "once", label: runCopy.once },
                  { value: "weekly", label: runCopy.weekly(weekday) },
                ]}
                onValueChange={(value) => setRepeat(value === "weekly")}
              />
            )}
          </div>
          <div className="grid min-w-0 gap-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            <section
              data-slot="run-plan-overview"
              aria-labelledby="run-plan-overview-title"
              className="sticky top-[calc(var(--header)+env(safe-area-inset-top)+0.5rem)] z-10 grid gap-2.5 rounded-lg border border-border bg-card p-3.5 shadow-card"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <h3 id="run-plan-overview-title" className={eyebrowClass}>
                  {runCopy.steps}
                </h3>
                <p className="m-0 font-mono text-meta text-muted-foreground">
                  {preview.stats}
                </p>
              </div>
              {preview.timeline && (
                <RunTimelineBar
                  timeline={preview.timeline}
                  onSelectStep={(segment) => {
                    const owner = preview.owners[segment];
                    if (!owner) return;
                    showCard(owner);
                    setAnnouncement(runBlockPlace(blocks, owner));
                  }}
                />
              )}
              {preview.formula && (
                <p
                  data-slot="run-plan-formula"
                  className="m-0 line-clamp-3 text-meta leading-normal wrap-anywhere text-secondary-foreground"
                >
                  {preview.formula}
                </p>
              )}
            </section>
            <section
              data-slot="run-plan-blocks"
              aria-labelledby="run-plan-blocks-title"
              className="grid gap-2"
            >
              <h3
                id="run-plan-blocks-title"
                className={cn(eyebrowClass, "px-1")}
              >
                {runCopy.addBlock}
              </h3>
              <div className="flex flex-wrap gap-2">
                {runBlockPresets.map((preset) => {
                  const zone = runBlockPresetZone(preset.key);
                  return (
                    <Button
                      key={preset.key}
                      type="button"
                      data-preset={preset.key}
                      className="inline-flex min-h-10 cursor-grab touch-none items-center gap-1.5 rounded-full border border-border-strong bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted"
                      aria-label={runCopy.addPreset(preset.name)}
                      aria-describedby="run-plan-blocks-help"
                      onPointerDown={(event: PointerEvent<HTMLButtonElement>) =>
                        startPress(event, {
                          preset: preset.key,
                          label: preset.name,
                        })
                      }
                      onClick={() => {
                        if (ignoreClick.current) return;
                        if (
                          apply(
                            addRunBlock(blocks, preset.key),
                            runCopy.added(preset.name),
                          )
                        )
                          requestAnimationFrame(() =>
                            lane.current?.lastElementChild?.scrollIntoView({
                              block: "nearest",
                            }),
                          );
                      }}
                    >
                      {zone ? (
                        <ZoneDot zone={zone} className="size-2.5" />
                      ) : (
                        <Icon name="repeat" size={15} />
                      )}
                      {preset.name}
                    </Button>
                  );
                })}
              </div>
              <p
                id="run-plan-blocks-help"
                className="m-0 px-1 text-xs text-muted-foreground"
              >
                {runCopy.addBlockHelp}
              </p>
            </section>
            <section
              aria-label={runCopy.plan}
              data-slot="run-plan-lane"
              className="grid min-w-0"
            >
              <div
                ref={lane}
                className={cn(
                  "grid min-w-0",
                  dragging && "cursor-grabbing select-none",
                )}
              >
                <DropSlot
                  slot={{ index: 0 }}
                  active={sameSlot(drop, { index: 0 })}
                />
                {blocks.map((block, index) => (
                  <div
                    key={block.kind === "step" ? block.step.id : block.id}
                    className="grid min-w-0"
                  >
                    {block.kind === "step"
                      ? stepCard(block.step)
                      : repeatGroup(block)}
                    <DropSlot
                      slot={{ index: index + 1 }}
                      active={sameSlot(drop, { index: index + 1 })}
                    />
                  </div>
                ))}
              </div>
              <p
                id="run-plan-move-help"
                className="m-0 px-1 text-xs text-muted-foreground"
              >
                {runCopy.keyboardMove}
              </p>
            </section>
          </div>
          <div
            data-slot="run-plan-finish"
            className="grid min-w-0 gap-3.5 lg:col-start-2 lg:row-start-2"
          >
            <TextField
              label={runCopy.distance}
              type="number"
              min={0.001}
              max={500}
              step={0.001}
              value={draft.distance}
              aria-describedby="run-distance-help"
              onValueChange={(distance) =>
                setDraft((current) => ({ ...current, distance }))
              }
            />
            <p
              className="m-0 -mt-1.5 text-meta text-muted-foreground"
              id="run-distance-help"
            >
              {runCopy.distanceHelp}
            </p>
            {error && (
              <p
                role="alert"
                className="m-0 text-meta font-semibold text-missed-soft-foreground"
              >
                {error}
              </p>
            )}
            <div className="grid gap-2 border-t border-border pt-4">
              <Button
                type="submit"
                appearance="primary"
                disabled={Boolean(dragging)}
              >
                {runCopy.save}
              </Button>
              {!datedSession && (repeat ? weekly : dated) && (
                <Button
                  type="button"
                  appearance="outline"
                  onClick={() => save(null)}
                >
                  {repeat ? runCopy.clear : runCopy.reset}
                </Button>
              )}
              <Button type="button" appearance="outline" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          <span key={announcement.key}>{announcement.text}</span>
        </p>
        <div
          ref={ghost}
          aria-hidden="true"
          className={cn(
            "pointer-events-none fixed top-0 left-0 z-50 rounded-full bg-foreground px-3 py-1.5 text-sm font-semibold text-background shadow-lift",
            !dragging && "hidden",
          )}
        >
          {dragging?.label}
        </div>
      </form>
      <Dialog
        open={Boolean(editingStep)}
        onOpenChange={(next) => {
          if (!next) setEditing(undefined);
        }}
      >
        <SheetBackdrop />
        <SheetContent
          data-feedback-private
          data-feedback-redact
          finalFocus={() =>
            editing
              ? (lane.current?.querySelector<HTMLElement>(
                  `[data-open="${CSS.escape(editing)}"]`,
                ) ?? null)
              : null
          }
        >
          <SheetHeader>
            <SheetTitle>{runCopy.editStep}</SheetTitle>
            <Button
              type="button"
              appearance="primary"
              size="sm"
              onClick={() => setEditing(undefined)}
            >
              {runCopy.done}
            </Button>
          </SheetHeader>
          {editingStep && (
            <SheetBody>
              {editingRepeat && (
                <p className="m-0 text-meta text-muted-foreground">
                  {runCopy.everyRep}
                </p>
              )}
              <TextField
                label={runCopy.stepName}
                required
                maxLength={80}
                value={editingStep.name}
                onValueChange={(name) =>
                  setBlocks(
                    updateRunBlockStep(blocks, editingStep.id, { name }),
                  )
                }
              />
              <ChoiceField
                label={runCopy.stepTarget}
                value={editingStep.metric}
                items={[
                  { value: "time", label: "Time" },
                  { value: "distance", label: "Distance" },
                ]}
                onValueChange={(metric) => {
                  if (metric === "time" || metric === "distance")
                    setBlocks(
                      updateRunBlockStep(blocks, editingStep.id, {
                        metric,
                        target: "",
                      }),
                    );
                }}
              />
              <div className="flex items-end gap-2">
                <Button
                  type="button"
                  className={cn(roundClass, "mb-1 size-11")}
                  aria-label={`${runCopy.shorter}, ${sheetName}`}
                  onClick={() =>
                    setBlocks(nudgeRunBlockStep(blocks, editingStep.id, -1))
                  }
                >
                  <Icon name="minus" size={18} />
                </Button>
                <div className="min-w-0 flex-1">
                  <TextField
                    label={
                      editingStep.metric === "time"
                        ? runCopy.seconds
                        : runCopy.metres
                    }
                    type="number"
                    min={1}
                    max={editingStep.metric === "time" ? 14400 : 50000}
                    required
                    className="text-center font-bold tabular-nums"
                    value={editingStep.target}
                    onValueChange={(target) =>
                      setBlocks(
                        updateRunBlockStep(blocks, editingStep.id, { target }),
                      )
                    }
                  />
                </div>
                <Button
                  type="button"
                  className={cn(roundClass, "mb-1 size-11")}
                  aria-label={`${runCopy.longer}, ${sheetName}`}
                  onClick={() =>
                    setBlocks(nudgeRunBlockStep(blocks, editingStep.id, 1))
                  }
                >
                  <Icon name="plus" size={18} />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label={runCopy.fasterPace}
                  value={editingStep.fast}
                  placeholder="4:45"
                  aria-describedby="run-step-pace-help"
                  onValueChange={(fast) =>
                    setBlocks(
                      updateRunBlockStep(blocks, editingStep.id, { fast }),
                    )
                  }
                />
                <TextField
                  label={runCopy.slowerPace}
                  value={editingStep.slow}
                  placeholder="5:00"
                  aria-describedby="run-step-pace-help"
                  onValueChange={(slow) =>
                    setBlocks(
                      updateRunBlockStep(blocks, editingStep.id, { slow }),
                    )
                  }
                />
              </div>
              <p
                id="run-step-pace-help"
                className="m-0 -mt-2 text-meta text-muted-foreground"
              >
                {runCopy.optionalPace}
              </p>
              {paceError && (
                <p
                  role="alert"
                  className="m-0 -mt-2 text-meta font-semibold text-missed-soft-foreground"
                >
                  {paceError}
                </p>
              )}
              {error && (
                <p
                  role="alert"
                  className="m-0 text-meta font-semibold text-missed-soft-foreground"
                >
                  {error}
                </p>
              )}
              {moves && (
                <div className="flex flex-wrap gap-2">
                  <SheetAction
                    disabled={!moves.up}
                    onClick={() =>
                      moveFromSheet(moveRunBlock(blocks, editingStep.id, -1))
                    }
                  >
                    {runCopy.up}
                  </SheetAction>
                  <SheetAction
                    disabled={!moves.down}
                    onClick={() =>
                      moveFromSheet(moveRunBlock(blocks, editingStep.id, 1))
                    }
                  >
                    {runCopy.down}
                  </SheetAction>
                  {moves.into && (
                    <SheetAction
                      onClick={() =>
                        moveFromSheet(
                          moveRunStepIntoRepeat(blocks, editingStep.id),
                        )
                      }
                    >
                      {runCopy.intoRepeat}
                    </SheetAction>
                  )}
                  {moves.out && (
                    <SheetAction
                      onClick={() =>
                        moveFromSheet(
                          moveRunStepOutOfRepeat(blocks, editingStep.id),
                        )
                      }
                    >
                      {runCopy.outOfRepeat}
                    </SheetAction>
                  )}
                  <SheetAction
                    disabled={count >= maximumRunSteps}
                    onClick={() =>
                      apply(
                        duplicateRunBlockStep(blocks, editingStep.id),
                        runCopy.added(sheetName),
                      )
                    }
                  >
                    {runCopy.duplicate}
                  </SheetAction>
                  <SheetAction
                    className="text-missed-soft-foreground"
                    onClick={() => {
                      setEditing(undefined);
                      setBlocks(removeRunBlockStep(blocks, editingStep.id));
                      setAnnouncement(runCopy.removed(sheetName));
                    }}
                  >
                    {runCopy.remove}
                  </SheetAction>
                </div>
              )}
            </SheetBody>
          )}
        </SheetContent>
      </Dialog>
    </>
  );
}

function SheetAction({
  className,
  ...props
}: {
  className?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      appearance="outline"
      size="sm"
      className={className}
      {...props}
    />
  );
}
