import {
  formatRunSummaryStats,
  maximumRunSteps,
  parseRunPlan,
  parseRunStepDraft,
  runCopy,
  runFasterFirst,
  runRepeatsContract,
  runStepDraft,
  runStepPace,
  runStepSchema,
  runStepTarget,
  runStepZone,
  runTimelineFromDraft,
  sameRunStep,
} from "./running";
import type {
  RunEffortZone,
  RunRepeat,
  RunStep,
  RunStepDraft,
  RunTimeline,
  StructuredRun,
} from "./running";

/**
 * The run plan editor's draft: steps and repeat groups in play order. A
 * repeat holds its steps once and plays them `repeats` times. With
 * `skipLastRecovery`, the final rep leaves out its last step, such as the jog
 * after the last fast rep, when the repeat plays at least twice. A saved run keeps the written-out steps, and from
 * records contract 12 the repeats over them.
 */
export type RunPlanRepeat = {
  kind: "repeat";
  id: string;
  repeats: number;
  skipLastRecovery: boolean;
  steps: RunStepDraft[];
};
export type RunPlanBlock = { kind: "step"; step: RunStepDraft } | RunPlanRepeat;

/** Where a drop puts a block: a place in the plan, or in a repeat's steps. */
export type RunBlockSlot = { repeat?: string; index: number };

/** The plan after a change, or the plan unchanged with the reason. */
export type RunBlocksChange = { blocks: RunPlanBlock[]; error?: string };

/**
 * Whether Skip the last … applies to a repeat: it has a step to leave out
 * and plays at least twice. A repeat that plays once plays every step.
 */
export const runRepeatCanSkipLast = (
  repeat: Pick<RunPlanRepeat, "repeats" | "steps">,
) => repeat.steps.length > 1 && repeat.repeats > 1;

/** Whether the repeat leaves out its last step after the final rep. */
const skipsLast = (repeat: RunPlanRepeat) =>
  repeat.skipLastRecovery && runRepeatCanSkipLast(repeat);

/** The steps a plan plays, with each repeat written out. Every rep keeps its step's id. */
export function expandRunBlocks(blocks: readonly RunPlanBlock[]) {
  const steps: RunStepDraft[] = [];
  for (const block of blocks) {
    if (block.kind === "step") {
      steps.push(block.step);
      continue;
    }
    for (let rep = 0; rep < block.repeats; rep++)
      for (const [index, step] of block.steps.entries())
        if (!(
          skipsLast(block) &&
          rep === block.repeats - 1 &&
          index === block.steps.length - 1
        ))
          steps.push(step);
  }
  return steps;
}

/** How many steps a plan plays, which can be up to 40. */
export function runBlocksStepCount(blocks: readonly RunPlanBlock[]) {
  return blocks.reduce(
    (count, block) =>
      count +
      (block.kind === "step"
        ? 1
        : block.repeats * block.steps.length - (skipsLast(block) ? 1 : 0)),
    0,
  );
}

function repeatOf(
  repeats: number,
  steps: RunStepDraft[],
  skipLastRecovery = false,
): RunPlanRepeat {
  return {
    kind: "repeat",
    id: crypto.randomUUID(),
    repeats,
    skipLastRecovery,
    steps,
  };
}

/**
 * How many steps a saved repeat covers in the written-out steps. A repeat
 * that plays once keeps Skip the last … as it was set and plays every step.
 */
const repeatSpan = (repeat: RunRepeat) =>
  repeat.count * repeat.length - (repeat.skipLast && repeat.count > 1 ? 1 : 0);

/**
 * Whether a run's saved repeats match its steps: in order, without
 * overlapping, within the steps, with every rep the same as the first,
 * and leaving out a last step only from a rep with more than one step.
 */
function repeatsMatch(run: StructuredRun) {
  let next = 0;
  for (const repeat of run.repeats ?? []) {
    const end = repeat.first + repeatSpan(repeat);
    if (
      repeat.first < next ||
      end > run.steps.length ||
      (repeat.skipLast && repeat.length < 2)
    )
      return false;
    for (let index = repeat.first; index < end; index++) {
      const step = run.steps[index]!;
      const model =
        run.steps[repeat.first + ((index - repeat.first) % repeat.length)]!;
      if (!sameRunStep(step, model)) return false;
    }
    next = end;
  }
  return true;
}

/**
 * A saved run's blocks: its repeats as it was saved, and every other step
 * on its own. A run saved without repeats, or whose repeats don't match its
 * steps, opens with each step on its own.
 */
export function runBlocks(run: StructuredRun): RunPlanBlock[] {
  const repeats = repeatsMatch(run) ? (run.repeats ?? []) : [];
  const blocks: RunPlanBlock[] = [];
  let index = 0;
  for (const repeat of repeats) {
    for (; index < repeat.first; index++)
      blocks.push({ kind: "step", step: runStepDraft(run.steps[index]!) });
    blocks.push(
      repeatOf(
        repeat.count,
        run.steps
          .slice(repeat.first, repeat.first + repeat.length)
          .map(runStepDraft),
        repeat.skipLast,
      ),
    );
    index = repeat.first + repeatSpan(repeat);
  }
  for (; index < run.steps.length; index++)
    blocks.push({ kind: "step", step: runStepDraft(run.steps[index]!) });
  return blocks;
}

/** Where each repeat sits in the written-out steps, as a run saves it. */
export function runRepeats(blocks: readonly RunPlanBlock[]): RunRepeat[] {
  const repeats: RunRepeat[] = [];
  let first = 0;
  for (const block of blocks) {
    if (block.kind === "step") {
      first++;
      continue;
    }
    if (!block.steps.length) continue;
    const repeat = {
      first,
      length: block.steps.length,
      count: block.repeats,
      skipLast: block.skipLastRecovery && block.steps.length > 1,
    };
    repeats.push(repeat);
    first += repeatSpan(repeat);
  }
  return repeats;
}

/**
 * The run a plan saves, or why it can't. `storedContract` is the records
 * contract Fitness stores: from 12 the run keeps the plan's repeats, and
 * before that it keeps every rep as steps, which Fitness accepts.
 */
export function parseRunBlocksPlan(
  name: string,
  blocks: readonly RunPlanBlock[],
  distance: string,
  storedContract: number,
) {
  const result = parseRunPlan(name, expandRunBlocks(blocks), distance);
  if (!result.run) return result;
  const repeats =
    storedContract >= runRepeatsContract ? runRepeats(blocks) : [];
  return { run: repeats.length ? { ...result.run, repeats } : result.run };
}

/** The editor's draft of a saved run, or an empty plan for a new one. */
export function runPlanDraft(run?: StructuredRun) {
  return {
    name: run?.name ?? "",
    distance:
      run?.distanceGoalMetres === undefined
        ? ""
        : String(run.distanceGoalMetres / 1000),
    blocks: run ? runBlocks(run) : [],
  };
}

export const runBlockPresets = [
  { key: "warmup", name: "Warm up", metric: "time", target: 600 },
  { key: "easy", name: "Easy", metric: "distance", target: 1000 },
  { key: "fast", name: "Fast", metric: "distance", target: 400 },
  { key: "recovery", name: "Recovery", metric: "time", target: 90 },
  { key: "cooldown", name: "Cool down", metric: "time", target: 300 },
  { key: "repeat", name: runCopy.repeat },
] as const;
export type RunBlockPreset = (typeof runBlockPresets)[number]["key"];

/** The effort zone a preset's dot shows. A repeat has none. */
export function runBlockPresetZone(
  key: RunBlockPreset,
): RunEffortZone | undefined {
  const preset = runBlockPresets.find((item) => item.key === key);
  return preset && "metric" in preset
    ? runStepZone({
        name: preset.name,
        metric: preset.metric,
        target: preset.target,
      })
    : undefined;
}

function newStep(
  name: string,
  metric: RunStep["metric"],
  target: number,
): RunStepDraft {
  return {
    id: crypto.randomUUID(),
    name,
    metric,
    target: String(target),
    fast: "",
    slow: "",
  };
}

/** A new block from Add a block. A repeat starts as 4 × Fast 1 min with 1 min recovery between. */
export function runBlockFromPreset(key: RunBlockPreset): RunPlanBlock {
  const preset = runBlockPresets.find((item) => item.key === key);
  if (!preset || !("metric" in preset))
    return repeatOf(
      4,
      [newStep("Fast", "time", 60), newStep("Recovery", "time", 60)],
      true,
    );
  return {
    kind: "step",
    step: newStep(preset.name, preset.metric, preset.target),
  };
}

/** A plan change that keeps to 40 steps and drops repeats left empty. */
function checked(
  before: RunPlanBlock[],
  after: RunPlanBlock[],
): RunBlocksChange {
  const blocks = after.filter(
    (block) => block.kind === "step" || block.steps.length > 0,
  );
  return runBlocksStepCount(blocks) > maximumRunSteps &&
    runBlocksStepCount(blocks) > runBlocksStepCount(before)
    ? { blocks: before, error: runCopy.maxSteps }
    : { blocks };
}

type Found =
  | { kind: "step"; block: number; step: RunStepDraft }
  | { kind: "repeat"; block: number; repeat: RunPlanRepeat }
  | {
      kind: "inRepeat";
      block: number;
      index: number;
      step: RunStepDraft;
      repeat: RunPlanRepeat;
    };

/** A step or repeat by id, and where it is. */
function find(blocks: readonly RunPlanBlock[], id: string): Found | undefined {
  for (const [index, block] of blocks.entries()) {
    if (block.kind === "step") {
      if (block.step.id === id)
        return { kind: "step", block: index, step: block.step };
      continue;
    }
    if (block.id === id) return { kind: "repeat", block: index, repeat: block };
    const inner = block.steps.findIndex((step) => step.id === id);
    if (inner >= 0)
      return {
        kind: "inRepeat",
        block: index,
        index: inner,
        step: block.steps[inner]!,
        repeat: block,
      };
  }
  return undefined;
}

/** The draft of step `id` as the editor shows it, inside a repeat or not. */
export function runBlockStep(blocks: readonly RunPlanBlock[], id: string) {
  const found = find(blocks, id);
  return found && found.kind !== "repeat" ? found.step : undefined;
}

/** The plan without the step or repeat `id`, and what was taken out. */
function take(blocks: readonly RunPlanBlock[], id: string) {
  const found = find(blocks, id);
  if (!found) return undefined;
  const rest = blocks.map((block, index) =>
    found.kind === "inRepeat" && index === found.block
      ? {
          ...found.repeat,
          steps: found.repeat.steps.filter((step) => step.id !== id),
        }
      : block,
  );
  if (found.kind !== "inRepeat") rest.splice(found.block, 1);
  const block: RunPlanBlock =
    found.kind === "repeat" ? found.repeat : { kind: "step", step: found.step };
  return { rest, block, found };
}

/** Puts `block` at `slot`. A repeat can't go inside another repeat. */
function put(
  blocks: readonly RunPlanBlock[],
  block: RunPlanBlock,
  slot: RunBlockSlot,
) {
  if (!slot.repeat) {
    const next = [...blocks];
    next.splice(Math.max(0, Math.min(slot.index, next.length)), 0, block);
    return next;
  }
  if (block.kind !== "step") return undefined;
  const target = find(blocks, slot.repeat);
  if (target?.kind !== "repeat") return undefined;
  return blocks.map((item, index) => {
    if (index !== target.block) return item;
    const steps = [...target.repeat.steps];
    steps.splice(
      Math.max(0, Math.min(slot.index, steps.length)),
      0,
      block.step,
    );
    return { ...target.repeat, steps };
  });
}

/** Adds a block from Add a block, at the end or at a drop slot. */
export function addRunBlock(
  blocks: RunPlanBlock[],
  key: RunBlockPreset,
  slot: RunBlockSlot = { index: blocks.length },
): RunBlocksChange {
  const next = put(blocks, runBlockFromPreset(key), slot);
  return next ? checked(blocks, next) : { blocks };
}

/**
 * Moves the step or repeat `id` to a drop slot. A slot's index counts the
 * list as it is before the move, as the drop line shows it.
 */
export function placeRunBlock(
  blocks: RunPlanBlock[],
  id: string,
  slot: RunBlockSlot,
): RunBlocksChange {
  const taken = take(blocks, id);
  if (!taken || slot.repeat === id) return { blocks };
  const { found } = taken;
  let index = slot.index;
  if (!slot.repeat && found.kind !== "inRepeat" && found.block < index) index--;
  if (
    slot.repeat &&
    found.kind === "inRepeat" &&
    found.repeat.id === slot.repeat &&
    found.index < index
  )
    index--;
  // A repeat emptied by the move would shift the plan's places after it.
  const emptied =
    found.kind === "inRepeat" &&
    found.repeat.steps.length === 1 &&
    !slot.repeat &&
    found.block < index;
  const rest = emptied
    ? taken.rest.filter((_, at) => at !== found.block)
    : taken.rest;
  const next = put(rest, taken.block, {
    ...slot,
    index: emptied ? index - 1 : index,
  });
  return next ? checked(blocks, next) : { blocks };
}

/** What a step or repeat can do without a drag: the Move actions it offers. */
export function runBlockMoves(blocks: readonly RunPlanBlock[], id: string) {
  const found = find(blocks, id);
  if (!found) return { up: false, down: false, into: false, out: false };
  const before = blocks[found.block - 1];
  const after = blocks[found.block + 1];
  if (found.kind === "repeat")
    return {
      up: found.block > 0,
      down: found.block < blocks.length - 1,
      into: false,
      out: false,
    };
  if (found.kind === "inRepeat")
    return { up: true, down: true, into: false, out: true };
  return {
    up: found.block > 0,
    down: found.block < blocks.length - 1,
    into: before?.kind === "repeat" || after?.kind === "repeat",
    out: false,
  };
}

/**
 * Moves a step one place up or down. Moving past a repeat's edge takes the
 * step into or out of the repeat. A repeat moves past the block beside it.
 */
export function moveRunBlock(
  blocks: RunPlanBlock[],
  id: string,
  direction: -1 | 1,
): RunBlocksChange {
  const found = find(blocks, id);
  if (!found) return { blocks };
  if (found.kind === "inRepeat") {
    const to = found.index + direction;
    if (to >= 0 && to < found.repeat.steps.length)
      return placeRunBlock(blocks, id, {
        repeat: found.repeat.id,
        index: direction > 0 ? to + 1 : to,
      });
    return placeRunBlock(blocks, id, {
      index: direction > 0 ? found.block + 1 : found.block,
    });
  }
  const neighbour = blocks[found.block + direction];
  if (!neighbour) return { blocks };
  if (found.kind === "step" && neighbour.kind === "repeat")
    return placeRunBlock(blocks, id, {
      repeat: neighbour.id,
      index: direction > 0 ? 0 : neighbour.steps.length,
    });
  return placeRunBlock(blocks, id, {
    index: direction > 0 ? found.block + 2 : found.block - 1,
  });
}

/** Moves a step into the repeat above it, or else the one below it. */
export function moveRunStepIntoRepeat(
  blocks: RunPlanBlock[],
  id: string,
): RunBlocksChange {
  const found = find(blocks, id);
  if (found?.kind !== "step") return { blocks };
  const above = blocks[found.block - 1];
  if (above?.kind === "repeat")
    return placeRunBlock(blocks, id, {
      repeat: above.id,
      index: above.steps.length,
    });
  const below = blocks[found.block + 1];
  if (below?.kind === "repeat")
    return placeRunBlock(blocks, id, { repeat: below.id, index: 0 });
  return { blocks };
}

/** Moves a step out of its repeat: before it from the first place, otherwise after it. */
export function moveRunStepOutOfRepeat(
  blocks: RunPlanBlock[],
  id: string,
): RunBlocksChange {
  const found = find(blocks, id);
  if (found?.kind !== "inRepeat") return { blocks };
  return placeRunBlock(blocks, id, {
    index: found.index === 0 ? found.block : found.block + 1,
  });
}

/** Changes a step's fields. In a repeat, the change applies to every rep. */
export function updateRunBlockStep(
  blocks: RunPlanBlock[],
  id: string,
  patch: Partial<Omit<RunStepDraft, "id">>,
): RunPlanBlock[] {
  return blocks.map((block) =>
    block.kind === "step"
      ? block.step.id === id
        ? { ...block, step: { ...block.step, ...patch } }
        : block
      : {
          ...block,
          steps: block.steps.map((step) =>
            step.id === id ? { ...step, ...patch } : step,
          ),
        },
  );
}

/** Adds a copy of a step right after it. */
export function duplicateRunBlockStep(
  blocks: RunPlanBlock[],
  id: string,
): RunBlocksChange {
  const found = find(blocks, id);
  if (!found || found.kind === "repeat") return { blocks };
  const copy: RunPlanBlock = {
    kind: "step",
    step: { ...found.step, id: crypto.randomUUID() },
  };
  const next =
    found.kind === "inRepeat"
      ? put(blocks, copy, { repeat: found.repeat.id, index: found.index + 1 })
      : put(blocks, copy, { index: found.block + 1 });
  return next ? checked(blocks, next) : { blocks };
}

/** Removes a step. A repeat left without steps goes too. */
export function removeRunBlockStep(blocks: RunPlanBlock[], id: string) {
  const taken = take(blocks, id);
  return taken ? checked(blocks, taken.rest).blocks : blocks;
}

/** Sets how many times a repeat plays, from 1, within 40 steps. */
export function setRunRepeatCount(
  blocks: RunPlanBlock[],
  id: string,
  repeats: number,
): RunBlocksChange {
  if (repeats < 1) return { blocks };
  return checked(
    blocks,
    blocks.map((block) =>
      block.kind === "repeat" && block.id === id
        ? { ...block, repeats }
        : block,
    ),
  );
}

/** Turns Skip the last … on or off for a repeat, within 40 steps. */
export function setRunRepeatSkip(
  blocks: RunPlanBlock[],
  id: string,
  skipLastRecovery: boolean,
): RunBlocksChange {
  return checked(
    blocks,
    blocks.map((block) =>
      block.kind === "repeat" && block.id === id
        ? { ...block, skipLastRecovery }
        : block,
    ),
  );
}

/** The − and + step size: finer for short steps, coarser for long ones. */
function nudgeSize(metric: RunStep["metric"], target: number) {
  if (metric === "time")
    return target < 120 ? 15 : target < 600 ? 30 : target < 3600 ? 60 : 300;
  return target < 1000 ? 50 : target < 5000 ? 100 : 250;
}

/**
 * A step's length one − or + further, snapped to 15 sec, 30 sec, 1 min or
 * 5 min for time and 50 m, 100 m or 250 m for distance, depending on length.
 * It stays within 4 hours or 50 km and never drops below the smallest snap.
 */
export function nudgeRunStepTarget(
  metric: RunStep["metric"],
  target: number,
  direction: -1 | 1,
) {
  const current = Number.isInteger(target) && target > 0 ? target : 0;
  const maximum = metric === "time" ? 14400 : 50000;
  if (direction > 0) {
    const size = nudgeSize(metric, current);
    return Math.min(maximum, Math.floor(current / size) * size + size);
  }
  // A typed length above the maximum comes down to the maximum.
  if (current > maximum) return maximum;
  const size = nudgeSize(metric, current - 1);
  const next = Math.ceil(current / size) * size - size;
  return next >= size ? next : current;
}

/** Applies − or + to a step's length. Without a length, + starts at the smallest snap. */
export function nudgeRunBlockStep(
  blocks: RunPlanBlock[],
  id: string,
  direction: -1 | 1,
): RunPlanBlock[] {
  const found = find(blocks, id);
  if (!found || found.kind === "repeat") return blocks;
  const target = /^\d+$/.test(found.step.target.trim())
    ? Number(found.step.target)
    : 0;
  return updateRunBlockStep(blocks, id, {
    target: String(nudgeRunStepTarget(found.step.metric, target, direction)),
  });
}

/** A draft step's length in words, such as 400 m or 90 sec, once it's a valid length. */
export function runDraftTarget(step: RunStepDraft) {
  const target = /^\d+$/.test(step.target.trim()) ? Number(step.target) : NaN;
  const valid = runStepSchema.safeParse({
    name: "Step",
    metric: step.metric,
    target,
  }).success;
  return valid ? runStepTarget({ metric: step.metric, target }) : "";
}

/** A draft step's pace band, such as 4:00–4:15 /km, or No pace. */
export function runDraftPace(step: RunStepDraft) {
  if (!step.fast.trim() && !step.slow.trim()) return runCopy.noPace;
  const pace = (text: string) => {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim());
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  };
  const parsed = runStepSchema.safeParse({
    name: "Step",
    metric: "time",
    target: 1,
    pace: { fast: pace(step.fast), slow: pace(step.slow) },
  });
  return parsed.success
    ? (runStepPace(parsed.data) ?? runCopy.noPace)
    : `${step.fast.trim() || "?"}–${step.slow.trim() || "?"} /km`;
}

const stepWords = (step: RunStepDraft) =>
  [runCopy.stepLabel(step.name), runDraftTarget(step)]
    .filter(Boolean)
    .join(" ");

/** The plan in words: Warm up 10 min → 4 × Fast 400 m, jog recovery 90 sec between → Cool down 1 km. */
export function runBlocksFormula(blocks: readonly RunPlanBlock[]) {
  return blocks
    .map((block) => {
      if (block.kind === "step") return stepWords(block.step);
      const [first, second] = block.steps;
      const last = block.steps.at(-1);
      if (!first || !last) return "";
      if (block.steps.length === 1)
        return `${block.repeats} × ${stepWords(first)}`;
      if (block.steps.length === 2 && skipsLast(block) && second)
        return `${block.repeats} × ${stepWords(first)}, ${stepWords(second).toLowerCase()} between`;
      const all = `${block.repeats} × (${block.steps.map(stepWords).join(" / ")})`;
      return skipsLast(block)
        ? `${all}, no ${runCopy.stepLabel(last.name).toLowerCase()} after the last rep`
        : all;
    })
    .filter(Boolean)
    .join(" → ");
}

/** A step card's words for VoiceOver and screen readers. */
export function runBlockStepSpoken(
  step: RunStepDraft,
  repeat?: Pick<RunPlanRepeat, "repeats">,
) {
  return [
    runCopy.stepLabel(step.name),
    runDraftTarget(step),
    runDraftPace(step),
    repeat
      ? `in ${runCopy.repeat}, ${runCopy.times(repeat.repeats)}`
      : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * A repeat's words for VoiceOver and screen readers, with its place in the
 * plan so each repeat reads differently: Repeat, position 2, 4 times, Fast, Jog recovery.
 */
export function runRepeatSpoken(
  blocks: readonly RunPlanBlock[],
  repeat: RunPlanRepeat,
) {
  return [
    runCopy.repeat,
    `position ${blocks.indexOf(repeat) + 1}`,
    runCopy.times(repeat.repeats),
    ...repeat.steps.map((step) => runCopy.stepLabel(step.name)),
  ].join(", ");
}

/** Where a step or repeat is now, as an announcement says it: Fast, in Repeat, position 2. */
export function runBlockPlace(blocks: readonly RunPlanBlock[], id: string) {
  const found = find(blocks, id);
  if (!found) return "";
  if (found.kind === "repeat")
    return `${runCopy.repeat}, position ${found.block + 1}`;
  const name = runCopy.stepLabel(found.step.name);
  return found.kind === "inRepeat"
    ? `${name}, in ${runCopy.repeat}, position ${found.index + 1}`
    : `${name}, position ${found.block + 1}`;
}

/**
 * The editor's overview: the timeline of every step that parses, the step
 * id behind each segment, each step's effort zone, the plan in words and the
 * totals.
 */
export function runBlocksPreview(
  name: string,
  blocks: readonly RunPlanBlock[],
  distance: string,
): {
  timeline?: RunTimeline;
  owners: string[];
  zones: Map<string, RunEffortZone>;
  formula: string;
  stats: string;
} {
  const steps = expandRunBlocks(blocks);
  const preview = runTimelineFromDraft(name, steps, distance);
  const owners = preview?.stepMap.map((index) => steps[index]?.id ?? "") ?? [];
  const zones = new Map<string, RunEffortZone>();
  preview?.timeline.segments.forEach((segment, index) => {
    const owner = owners[index];
    if (owner && !zones.has(owner)) zones.set(owner, segment.zone);
  });
  for (const step of steps)
    if (!zones.has(step.id))
      zones.set(
        step.id,
        runStepZone({ name: step.name || "Step", metric: "time", target: 1 }),
      );
  const count = runBlocksStepCount(blocks);
  const totals = preview ? formatRunSummaryStats(preview.timeline) : "";
  return {
    timeline: preview?.timeline,
    owners,
    zones,
    formula: runBlocksFormula(blocks),
    stats: [totals, `${count} ${count === 1 ? "step" : "steps"}`]
      .filter(Boolean)
      .join(" · "),
  };
}

/** "Enter the faster pace first." once both paces are typed the wrong way round. */
export function runDraftPaceError(step: RunStepDraft) {
  const result = parseRunStepDraft({ ...step, name: "Step", target: "1" });
  return result.error?.issues.find((issue) => issue.message === runFasterFirst)
    ?.message;
}

/** The first step that can't be saved yet, so the editor can point to it. */
export function runBlocksInvalidStep(blocks: readonly RunPlanBlock[]) {
  return expandRunBlocks(blocks).find(
    (step) => !parseRunStepDraft(step).success,
  )?.id;
}
