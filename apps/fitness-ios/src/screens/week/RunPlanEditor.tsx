import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { AccessibilityInfo, Animated, Modal, PanResponder, Pressable, ScrollView, Switch, View } from "react-native";
import type { AccessibilityActionEvent, AccessibilityActionInfo, ViewInstance } from "react-native";
import { useCSSVariable } from "uniwind";
import { sameData, settingsId } from "@bent/fitness-contracts/domain";
import { maximumRunSteps, runCopy, runWeekday } from "@bent/fitness-contracts/running";
import type { RunEffortZone, RunStepDraft, StructuredRun } from "@bent/fitness-contracts/running";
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
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { Field, NumberField, Segmented, TextField } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Card, Notice } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { cn } from "../../ui/utils";
import { RunTimelineBar, zoneBackground } from "./RunTimeline";

/** What a drag carries: a step or repeat already in the plan, or a new block. */
type DragSource = { id: string; label: string } | { preset: RunBlockPreset; label: string };
type DragControl = {
  begin: (source: DragSource, pageX: number, pageY: number) => void;
  move: (pageX: number, pageY: number) => void;
  end: (dropped: boolean) => void;
};
type Box = { slot: RunBlockSlot; x: number; y: number; width: number };

const slotKey = (slot: RunBlockSlot) => `${slot.repeat ?? ""}:${slot.index}`;
const say = (message: string) => AccessibilityInfo.announceForAccessibility(message);

/**
 * A drag source: a grip that lifts its block at once, or a block button
 * that adds on tap and lifts after a short hold, so a swipe still scrolls.
 */
function Draggable({
  control,
  source,
  hold = false,
  onTap,
  className,
  children,
}: {
  control: RefObject<DragControl | null>;
  source: DragSource;
  hold?: boolean;
  onTap?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const latest = useRef({ source, onTap });
  useEffect(() => {
    latest.current = { source, onTap };
  });
  const responder = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dragging = false;
    let moved = false;
    const stop = () => {
      clearTimeout(timer);
      dragging = false;
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const { pageX, pageY } = event.nativeEvent;
        moved = false;
        const lift = () => {
          dragging = true;
          haptic("medium");
          control.current?.begin(latest.current.source, pageX, pageY);
        };
        if (hold) timer = setTimeout(lift, 280);
        else lift();
      },
      onPanResponderMove: (event, gesture) => {
        if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 8) moved = true;
        if (dragging) control.current?.move(event.nativeEvent.pageX, event.nativeEvent.pageY);
        else if (moved) clearTimeout(timer);
      },
      // A swipe that starts on a block button still scrolls until the block lifts.
      onPanResponderTerminationRequest: () => !dragging,
      onPanResponderRelease: () => {
        const wasDragging = dragging;
        stop();
        if (wasDragging) control.current?.end(moved);
        else if (!moved) latest.current.onTap?.();
      },
      onPanResponderTerminate: () => {
        const wasDragging = dragging;
        stop();
        if (wasDragging) control.current?.end(false);
      },
    });
  }, [control, hold]);
  return (
    <View {...responder.panHandlers} className={className}>
      {children}
    </View>
  );
}

function Dot({ zone, className }: { zone: RunEffortZone; className?: string }) {
  return <View className={cn("size-3 rounded-full", zoneBackground[zone], className)} />;
}

/** − value +, read by VoiceOver as one adjustable value. */
function Stepper({
  label,
  value,
  spoken,
  less,
  more,
  onLess,
  onMore,
  lessDisabled,
}: {
  label: string;
  value: string;
  spoken: string;
  less: string;
  more: string;
  onLess: () => void;
  onMore: () => void;
  lessDisabled?: boolean;
}) {
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: spoken }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "increment") onMore();
        else if (!lessDisabled) onLess();
      }}
      className="flex-row items-center gap-1"
    >
      <IconButton icon="minus" label={less} tone="secondary" size="md" disabled={lessDisabled} onPress={onLess} />
      <AppText textRole="footnote" weight="bold" numeric className="w-14 text-center">
        {value}
      </AppText>
      <IconButton icon="plus" label={more} tone="secondary" size="md" onPress={onMore} />
    </View>
  );
}

function Grip({ control, source }: { control: RefObject<DragControl | null>; source: DragSource }) {
  return (
    <Draggable control={control} source={source} className="h-11 w-7 items-center justify-center">
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Symbol name="line.3.horizontal" size={16} weight="semibold" tintColorClassName="accent-foreground-muted" />
      </View>
    </Draggable>
  );
}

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
  onDragChange,
  onReveal,
}: {
  day: string;
  run?: StructuredRun;
  sessionId?: string;
  addSession?: boolean;
  onClose: () => void;
  /** Called as a drag starts and ends, so the screen can hold its scroll still. */
  onDragChange?: (dragging: boolean) => void;
  /** Scrolls the screen to show a card whose top is at `windowY`. */
  onReveal?: (windowY: number) => void;
}) {
  const { settings, sync, today } = useConfiguredAccount();
  const [origin] = useState(() => sync.latest(settingsId));
  const weekday = runWeekday(day);
  const datedSession = Boolean(sessionId || addSession);
  const weekly = !datedSession && weekday && settings.weeklyRuns?.[weekday];
  const dated = settings.dayPlans?.[day]?.run;
  // Before the plan's start date the day shows as a rest day, so the form
  // plans a run for this date, starting from the weekly run's steps.
  const [repeat, setRepeat] = useState(Boolean(weekly && !settings.dayPlans?.[day] && day >= settings.startDate));
  const [draft, setDraft] = useState(() => runPlanDraft(run ?? (weekly || undefined)));
  const blocks = draft.blocks;
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const [dragging, setDragging] = useState<DragSource>();
  const [drop, setDrop] = useState<RunBlockSlot>();
  const track = useCSSVariable("--color-primary");
  const preview = useMemo(
    () => runBlocksPreview(draft.name, blocks, draft.distance),
    [draft.name, blocks, draft.distance],
  );
  const count = runBlocksStepCount(blocks);

  const root = useRef<ViewInstance>(null);
  const slots = useRef(new Map<string, ViewInstance>());
  const cards = useRef(new Map<string, ViewInstance>());
  const ghost = useRef(new Animated.ValueXY()).current;
  const drag = useRef<{ source: DragSource; origin: { x: number; y: number }; boxes: Box[]; drop?: RunBlockSlot }>(
    undefined,
  );
  const control = useRef<DragControl>(null);
  const blocksRef = useRef(blocks);
  useEffect(() => {
    blocksRef.current = blocks;
  }, [blocks]);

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
      haptic("warning");
      setError(change.error);
      say(change.error);
      return false;
    }
    if (change.blocks === blocksRef.current) return false;
    setBlocks(change.blocks);
    if (said) say(said);
    return true;
  }
  const moveSaid = (id: string, change: RunBlocksChange) => apply(change, runBlockPlace(change.blocks, id));

  const repeatMoves = useRef(new Map<string, ViewInstance>());
  const focusAfter = useRef<{ key: string; said: string }>(undefined);
  /** Moves a repeat from its Move repeat buttons, keeping VoiceOver on the button pressed. */
  function moveRepeat(id: string, key: "up" | "down") {
    const change = moveRunBlock(blocksRef.current, id, key === "up" ? -1 : 1);
    if (apply(change)) focusAfter.current = { key: `${id}:${key}`, said: runBlockPlace(change.blocks, id) };
  }
  // The moved repeat's views mount again in their new place, so VoiceOver
  // returns to the button pressed, then hears where the repeat is now.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = undefined;
    const view = repeatMoves.current.get(target.key);
    if (view) AccessibilityInfo.sendAccessibilityEvent(view, "focus");
    AccessibilityInfo.announceForAccessibilityWithOptions(target.said, { queue: true });
  });

  useEffect(() => {
    control.current = {
      begin(source, pageX, pageY) {
        const current = { source, origin: { x: 0, y: 0 }, boxes: [] as Box[] };
        drag.current = current;
        setDragging(source);
        onDragChange?.(true);
        root.current?.measureInWindow((x, y) => {
          current.origin = { x, y };
          ghost.setValue({ x: pageX - x, y: pageY - y });
        });
        for (const [key, view] of slots.current) {
          const [repeatId = "", index = "0"] = key.split(":");
          view.measureInWindow((x, y, width, height) => {
            current.boxes.push({
              slot: { ...(repeatId ? { repeat: repeatId } : {}), index: Number(index) },
              x,
              y: y + height / 2,
              width,
            });
          });
        }
      },
      move(pageX, pageY) {
        const current = drag.current;
        if (!current) return;
        ghost.setValue({ x: pageX - current.origin.x, y: pageY - current.origin.y });
        const { source } = current;
        const intoRepeat =
          "preset" in source
            ? source.preset !== "repeat"
            : !blocksRef.current.some((block) => block.kind === "repeat" && block.id === source.id);
        let best: RunBlockSlot | undefined;
        let distance = Infinity;
        for (const box of current.boxes) {
          if (box.slot.repeat && !intoRepeat) continue;
          const away = Math.abs(pageY - box.y) + (pageX < box.x || pageX > box.x + box.width ? 40 : 0);
          if (away < distance) {
            distance = away;
            best = box.slot;
          }
        }
        if (best && (!current.drop || slotKey(best) !== slotKey(current.drop))) haptic("selection");
        current.drop = best;
        setDrop(best);
      },
      end(dropped) {
        const current = drag.current;
        drag.current = undefined;
        setDragging(undefined);
        setDrop(undefined);
        onDragChange?.(false);
        if (!current) return;
        if (!dropped || !current.drop) {
          if (dropped) say(runCopy.moveCancelled);
          return;
        }
        const { source, drop: slot } = current;
        if ("preset" in source) apply(addRunBlock(blocksRef.current, source.preset, slot), runCopy.added(source.label));
        else moveSaid(source.id, placeRunBlock(blocksRef.current, source.id, slot));
        haptic("light");
      },
    };
  });

  function reveal(id: string) {
    setHighlight(id);
    cards.current.get(id)?.measureInWindow((_, y) => onReveal?.(y));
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
      ? saveExtraSession(latest.data, day, today, sync.records, { id: sessionId, run: plan })
      : addSession && plan
        ? saveExtraSession(latest.data, day, today, sync.records, {
            add: { id: crypto.randomUUID(), type: "run", run: plan },
          })
        : saveRunPlan(latest.data, day, today, sync.records, repeat, plan);
    if ("error" in result) setError(result.error);
    else if (sync.put(result.settings, settingsId, origin.revision)) onClose();
    else setError(runCopy.failed);
  }

  const slotView = (slot: RunBlockSlot) => {
    const key = slotKey(slot);
    const active = drop !== undefined && slotKey(drop) === key;
    return (
      <View
        key={`slot-${key}`}
        ref={(view) => {
          if (view) slots.current.set(key, view);
          else slots.current.delete(key);
        }}
        className="h-2.5 justify-center px-1"
      >
        {active ? <View className="h-[3px] rounded-full bg-foreground" /> : null}
      </View>
    );
  };

  const lifted = dragging && "id" in dragging ? dragging.id : undefined;

  function stepCard(step: RunStepDraft, group?: RunPlanRepeat) {
    const name = runCopy.stepLabel(step.name);
    const target = runDraftTarget(step);
    const moves = runBlockMoves(blocks, step.id);
    const actions: AccessibilityActionInfo[] = [
      { name: "activate", label: runCopy.editStep },
      ...(moves.up ? [{ name: "up", label: runCopy.up }] : []),
      ...(moves.down ? [{ name: "down", label: runCopy.down }] : []),
      ...(moves.into ? [{ name: "into", label: runCopy.intoRepeat }] : []),
      ...(moves.out ? [{ name: "out", label: runCopy.outOfRepeat }] : []),
      { name: "remove", label: runCopy.remove },
    ];
    const act = (event: AccessibilityActionEvent) => {
      const action = event.nativeEvent.actionName;
      if (action === "activate") openStep(step.id);
      if (action === "up" || action === "down")
        moveSaid(step.id, moveRunBlock(blocks, step.id, action === "up" ? -1 : 1));
      if (action === "into") moveSaid(step.id, moveRunStepIntoRepeat(blocks, step.id));
      if (action === "out") moveSaid(step.id, moveRunStepOutOfRepeat(blocks, step.id));
      if (action === "remove") {
        setBlocks(removeRunBlockStep(blocks, step.id));
        say(runCopy.removed(name));
      }
    };
    const nudge = (direction: -1 | 1) => {
      const next = nudgeRunBlockStep(blocks, step.id, direction);
      const changed = runBlockStep(next, step.id);
      apply({ blocks: next }, `${name}, ${changed ? runDraftTarget(changed) : ""}`);
    };
    return (
      <View
        key={step.id}
        ref={(view) => {
          if (view) cards.current.set(step.id, view);
          else cards.current.delete(step.id);
        }}
        className={cn(
          "flex-row items-center gap-1.5 rounded-control bg-card py-1.5 pr-1.5 pl-0.5 border-continuous",
          highlight === step.id ? "border-2 border-foreground" : "border border-border",
          lifted === step.id && "opacity-40",
        )}
      >
        <Grip control={control} source={{ id: step.id, label: name }} />
        <Dot zone={preview.zones.get(step.id) ?? "other"} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={runBlockStepSpoken(step, group)}
          accessibilityHint={runCopy.editStep}
          accessibilityActions={actions}
          onAccessibilityAction={act}
          onPress={() => {
            setHighlight(step.id);
            openStep(step.id);
          }}
          className="min-w-0 flex-1 py-0.5 pl-1"
        >
          <AppText textRole="footnote" weight="semibold" numberOfLines={1}>
            {name}
          </AppText>
          <AppText textRole="caption" tone="muted" numberOfLines={1}>
            {runDraftPace(step)}
          </AppText>
        </Pressable>
        <Stepper
          label={`${runCopy.length}, ${name}`}
          value={target || "–"}
          spoken={target || runCopy.noLength}
          less={`${runCopy.shorter}, ${name}`}
          more={`${runCopy.longer}, ${name}`}
          onLess={() => nudge(-1)}
          onMore={() => nudge(1)}
        />
      </View>
    );
  }

  function repeatGroup(block: RunPlanRepeat) {
    const last = block.steps.at(-1);
    const moves = runBlockMoves(blocks, block.id);
    const spoken = runRepeatSpoken(blocks, block);
    const moveButtons = [
      { key: "up", label: runCopy.repeatUp, can: moves.up },
      { key: "down", label: runCopy.repeatDown, can: moves.down },
    ] as const;
    const setCount = (repeats: number) => {
      if (repeats >= 1) apply(setRunRepeatCount(blocks, block.id, repeats), runCopy.times(repeats));
    };
    return (
      <View
        key={block.id}
        className={cn(
          "rounded-card border-2 border-dashed border-border-strong bg-card-alt p-1.5",
          lifted === block.id && "opacity-40",
        )}
      >
        <View className="flex-row items-center gap-1.5 pb-1">
          <Grip control={control} source={{ id: block.id, label: `${runCopy.repeat} ${block.repeats}×` }} />
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={`${runCopy.repeat}, ${runCopy.times(block.repeats)}. ${runCopy.everyRep}`}
            accessibilityActions={[
              ...(moves.up ? [{ name: "up", label: runCopy.repeatUp }] : []),
              ...(moves.down ? [{ name: "down", label: runCopy.repeatDown }] : []),
            ]}
            onAccessibilityAction={(event) =>
              moveSaid(block.id, moveRunBlock(blocks, block.id, event.nativeEvent.actionName === "up" ? -1 : 1))
            }
            className="min-w-0 flex-1"
          >
            <AppText textRole="footnote" weight="bold">
              {runCopy.repeat}
            </AppText>
            <AppText textRole="caption" tone="muted">
              {runCopy.everyRep}
            </AppText>
          </View>
          <Stepper
            label={runCopy.repeatCount}
            value={`${block.repeats}×`}
            spoken={runCopy.times(block.repeats)}
            less={runCopy.fewerReps}
            more={runCopy.moreReps}
            lessDisabled={block.repeats <= 1}
            onLess={() => setCount(block.repeats - 1)}
            onMore={() => setCount(block.repeats + 1)}
          />
        </View>
        {slotView({ repeat: block.id, index: 0 })}
        {block.steps.map((step, inner) => (
          <View key={step.id}>
            {stepCard(step, block)}
            {slotView({ repeat: block.id, index: inner + 1 })}
          </View>
        ))}
        {runRepeatCanSkipLast(block) && last ? (
          <View className="min-h-11 flex-row items-center justify-between gap-3 px-1">
            <AppText textRole="footnote" weight="medium" className="flex-1">
              {runCopy.skipLast(last.name)}
            </AppText>
            <Switch
              accessibilityLabel={runCopy.skipLast(last.name)}
              value={block.skipLastRecovery}
              onValueChange={(checked) => {
                haptic("selection");
                apply(setRunRepeatSkip(blocks, block.id, checked));
              }}
              trackColor={{ true: typeof track === "string" ? track : undefined, false: undefined }}
            />
          </View>
        ) : null}
        <View className="flex-row flex-wrap gap-2 px-1 pt-1.5 pb-0.5">
          {moveButtons.map(({ key, label, can }) => (
            <Button
              key={key}
              buttonRef={(view) => {
                if (view) repeatMoves.current.set(`${block.id}:${key}`, view);
                else repeatMoves.current.delete(`${block.id}:${key}`);
              }}
              label={label}
              accessibilityLabel={`${label}, ${spoken}`}
              tone="secondary"
              size="compact"
              disabled={!can}
              onPress={() => moveRepeat(block.id, key)}
            />
          ))}
        </View>
      </View>
    );
  }

  const editingStep = editing ? runBlockStep(blocks, editing) : undefined;
  const editingInRepeat = Boolean(
    editing && blocks.some((block) => block.kind === "repeat" && block.steps.some((step) => step.id === editing)),
  );

  return (
    <Card>
      <View ref={root} className="gap-5">
        <AppText textRole="headline" weight="bold" accessibilityRole="header">
          {run ? runCopy.edit : runCopy.schedule}
        </AppText>
        <TextField
          label={runCopy.name}
          maxLength={160}
          value={draft.name}
          onChangeText={(name) => setDraft((current) => ({ ...current, name }))}
        />
        {!datedSession ? (
          <Field label={runCopy.frequency}>
            <Segmented
              label={runCopy.frequency}
              value={repeat ? "weekly" : "once"}
              options={[
                { value: "once", label: runCopy.once },
                { value: "weekly", label: runCopy.weekly(weekday) },
              ]}
              onChange={(value) => setRepeat(value === "weekly")}
            />
          </Field>
        ) : null}
        <View className="gap-2.5 rounded-card border border-border bg-card p-3.5 border-continuous">
          <View className="flex-row items-baseline justify-between gap-2">
            <Eyebrow accessibilityRole="header">{runCopy.steps}</Eyebrow>
            <AppText textRole="caption" tone="muted" numeric>
              {preview.stats}
            </AppText>
          </View>
          {preview.timeline ? (
            <RunTimelineBar
              timeline={preview.timeline}
              onSelectStep={(segment) => {
                const owner = preview.owners[segment];
                if (owner) reveal(owner);
              }}
            />
          ) : null}
          {preview.formula ? (
            <AppText textRole="footnote" tone="secondary">
              {preview.formula}
            </AppText>
          ) : null}
        </View>
        <View className="gap-2">
          <Eyebrow accessibilityRole="header" className="px-1">
            {runCopy.addBlock}
          </Eyebrow>
          <View className="flex-row flex-wrap gap-2">
            {runBlockPresets.map((preset) => {
              const zone = runBlockPresetZone(preset.key);
              const add = () => {
                apply(addRunBlock(blocksRef.current, preset.key), runCopy.added(preset.name));
              };
              return (
                <Draggable
                  key={preset.key}
                  control={control}
                  source={{ preset: preset.key, label: preset.name }}
                  hold
                  onTap={() => {
                    haptic("selection");
                    add();
                  }}
                >
                  <View
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={runCopy.addPreset(preset.name)}
                    onAccessibilityTap={add}
                    className="min-h-10 flex-row items-center gap-1.5 rounded-full border border-border-strong bg-card px-3.5 border-continuous"
                  >
                    {zone ? (
                      <Dot zone={zone} className="size-2.5" />
                    ) : (
                      <Symbol name="repeat" size={13} weight="semibold" tintColorClassName="accent-foreground" />
                    )}
                    <AppText textRole="footnote" weight="semibold">
                      {preset.name}
                    </AppText>
                  </View>
                </Draggable>
              );
            })}
          </View>
          <AppText textRole="caption" tone="muted" className="px-1">
            {runCopy.addBlockHelp}
          </AppText>
        </View>
        <View accessibilityLabel={runCopy.plan}>
          {slotView({ index: 0 })}
          {blocks.map((block, index) => (
            <View key={block.kind === "step" ? block.step.id : block.id}>
              {block.kind === "step" ? stepCard(block.step) : repeatGroup(block)}
              {slotView({ index: index + 1 })}
            </View>
          ))}
        </View>
        <NumberField
          label={runCopy.distance}
          hint={runCopy.distanceHelp}
          value={draft.distance}
          onChangeText={(distance) => setDraft((current) => ({ ...current, distance }))}
        />
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button
          label={runCopy.save}
          disabled={Boolean(dragging)}
          onPress={() => {
            const result = parseRunBlocksPlan(draft.name, blocks, draft.distance, sync.storedContract);
            if (result.run) save(result.run);
            else {
              setError(result.error);
              const invalid = runBlocksInvalidStep(blocks);
              if (invalid) reveal(invalid);
            }
          }}
        />
        {!datedSession && (repeat ? weekly : dated) ? (
          <Button label={repeat ? runCopy.clear : runCopy.reset} tone="secondary" onPress={() => save(null)} />
        ) : null}
        <Button label="Cancel" tone="secondary" onPress={onClose} />
        {dragging ? (
          <Animated.View
            pointerEvents="none"
            className="absolute top-0 left-0 rounded-full bg-foreground px-3 py-1.5"
            // eslint-disable-next-line no-restricted-syntax -- the label follows the finger, measured at runtime.
            style={{
              transform: [{ translateX: Animated.add(ghost.x, 12) }, { translateY: Animated.add(ghost.y, -40) }],
            }}
          >
            <AppText textRole="footnote" weight="semibold" tone="inverse">
              {dragging.label}
            </AppText>
          </Animated.View>
        ) : null}
      </View>
      <StepSheet
        step={editingStep}
        inRepeat={editingInRepeat}
        blocks={blocks}
        count={count}
        error={error}
        onBlocks={setBlocks}
        onMove={(change) => editing && moveSaid(editing, change)}
        onDuplicate={(change, name) => apply(change, runCopy.added(name))}
        onRemove={(name) => {
          if (!editing) return;
          setEditing(undefined);
          setBlocks(removeRunBlockStep(blocks, editing));
          say(runCopy.removed(name));
        }}
        onClose={() => setEditing(undefined)}
      />
    </Card>
  );
}

/** The full Edit step sheet. In a repeat, its changes apply to every rep. */
function StepSheet({
  step,
  inRepeat,
  blocks,
  count,
  error,
  onBlocks,
  onMove,
  onDuplicate,
  onRemove,
  onClose,
}: {
  step?: RunStepDraft;
  inRepeat: boolean;
  blocks: RunPlanBlock[];
  count: number;
  /** A refused change, such as one past 40 steps, shown where it happened. */
  error: string;
  onBlocks: (blocks: RunPlanBlock[]) => void;
  onMove: (change: RunBlocksChange) => void;
  onDuplicate: (change: RunBlocksChange, name: string) => void;
  onRemove: (name: string) => void;
  onClose: () => void;
}) {
  const update = (patch: Partial<Omit<RunStepDraft, "id">>) =>
    step && onBlocks(updateRunBlockStep(blocks, step.id, patch));
  const moves = step ? runBlockMoves(blocks, step.id) : undefined;
  const name = runCopy.stepLabel(step?.name ?? "");
  const paceError = step ? runDraftPaceError(step) : undefined;
  const targetLabel = step?.metric === "distance" ? runCopy.metres : runCopy.seconds;
  return (
    <Modal
      visible={Boolean(step)}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-screen" testID="run-step-sheet">
        <View className="flex-row items-center justify-between gap-3 px-4 pt-4 pb-2">
          <AppText textRole="headline" weight="bold" accessibilityRole="header" className="flex-1">
            {runCopy.editStep}
          </AppText>
          <Button label={runCopy.done} size="compact" onPress={onClose} />
        </View>
        {step && moves ? (
          <ScrollView
            contentContainerClassName="gap-5 px-4 pt-2 pb-10"
            keyboardShouldPersistTaps="handled"
            automaticallyAdjustKeyboardInsets
          >
            {inRepeat ? (
              <AppText textRole="footnote" tone="muted">
                {runCopy.everyRep}
              </AppText>
            ) : null}
            <TextField
              label={runCopy.stepName}
              maxLength={80}
              value={step.name}
              onChangeText={(text) => update({ name: text })}
            />
            <Field label={runCopy.stepTarget}>
              <Segmented
                label={runCopy.stepTarget}
                value={step.metric}
                options={[
                  { value: "time", label: "Time" },
                  { value: "distance", label: "Distance" },
                ]}
                onChange={(metric) => update({ metric, target: "" })}
              />
            </Field>
            <View className="flex-row items-end gap-2">
              <IconButton
                icon="minus"
                label={`${runCopy.shorter}, ${name}`}
                tone="secondary"
                className="mb-1"
                onPress={() => onBlocks(nudgeRunBlockStep(blocks, step.id, -1))}
              />
              <NumberField
                label={targetLabel}
                integer
                value={step.target}
                onChangeText={(target) => update({ target })}
                className="flex-1"
              />
              <IconButton
                icon="plus"
                label={`${runCopy.longer}, ${name}`}
                tone="secondary"
                className="mb-1"
                onPress={() => onBlocks(nudgeRunBlockStep(blocks, step.id, 1))}
              />
            </View>
            <View className="flex-row gap-3">
              <TextField
                label={runCopy.fasterPace}
                className="flex-1"
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                autoCapitalize="none"
                value={step.fast}
                placeholder="4:45"
                onChangeText={(fast) => update({ fast })}
              />
              <TextField
                label={runCopy.slowerPace}
                className="flex-1"
                keyboardType="numbers-and-punctuation"
                autoCorrect={false}
                autoCapitalize="none"
                value={step.slow}
                placeholder="5:00"
                onChangeText={(slow) => update({ slow })}
              />
            </View>
            <AppText textRole="footnote" tone="muted" className="-mt-3">
              {runCopy.optionalPace}
            </AppText>
            {paceError ? <Notice tone="danger">{paceError}</Notice> : null}
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <View className="flex-row flex-wrap gap-2">
              <Button
                label={runCopy.up}
                tone="secondary"
                size="compact"
                disabled={!moves.up}
                onPress={() => onMove(moveRunBlock(blocks, step.id, -1))}
              />
              <Button
                label={runCopy.down}
                tone="secondary"
                size="compact"
                disabled={!moves.down}
                onPress={() => onMove(moveRunBlock(blocks, step.id, 1))}
              />
              {moves.into ? (
                <Button
                  label={runCopy.intoRepeat}
                  tone="secondary"
                  size="compact"
                  onPress={() => onMove(moveRunStepIntoRepeat(blocks, step.id))}
                />
              ) : null}
              {moves.out ? (
                <Button
                  label={runCopy.outOfRepeat}
                  tone="secondary"
                  size="compact"
                  onPress={() => onMove(moveRunStepOutOfRepeat(blocks, step.id))}
                />
              ) : null}
              <Button
                label={runCopy.duplicate}
                tone="secondary"
                size="compact"
                disabled={count >= maximumRunSteps}
                onPress={() => onDuplicate(duplicateRunBlockStep(blocks, step.id), name)}
              />
              <Button label={runCopy.remove} tone="danger" size="compact" onPress={() => onRemove(name)} />
            </View>
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
}
