import { describe, expect, test } from "bun:test";
import {
  addRunBlock,
  duplicateRunBlockStep,
  expandRunBlocks,
  moveRunBlock,
  moveRunStepIntoRepeat,
  moveRunStepOutOfRepeat,
  nudgeRunBlockStep,
  nudgeRunStepTarget,
  placeRunBlock,
  removeRunBlockStep,
  runBlockFromPreset,
  runBlockMoves,
  runBlockPlace,
  runBlockPresetZone,
  runBlockPresets,
  runBlockStep,
  runBlocks,
  runBlocksFormula,
  runBlocksPreview,
  runBlocksStepCount,
  runBlockStepSpoken,
  runBlocksInvalidStep,
  runDraftPace,
  runDraftPaceError,
  parseRunBlocksPlan,
  runPlanDraft,
  runRepeatCanSkipLast,
  runRepeats,
  runRepeatSpoken,
  setRunRepeatCount,
  setRunRepeatSkip,
  updateRunBlockStep,
} from "../src/run-blocks";
import type { RunPlanBlock, RunPlanRepeat } from "../src/run-blocks";
import { parseRunPlan, runCopy, structuredRunSchema } from "../src/running";
import type { RunRepeat, RunStep } from "../src/running";

const warm: RunStep = {
  name: "Warm up",
  metric: "time",
  target: 600,
  pace: { fast: 360, slow: 390 },
};
const fast: RunStep = {
  name: "Fast",
  metric: "distance",
  target: 400,
  pace: { fast: 240, slow: 255 },
};
const jog: RunStep = { name: "Jog recovery", metric: "time", target: 90 };
const cool: RunStep = {
  name: "Cool down",
  metric: "distance",
  target: 1000,
  pace: { fast: 360, slow: 390 },
};
/** Warm up 10 min, 4 × Fast 400 m with a 90 sec jog between, Cool down 1 km. */
const sample = [warm, fast, jog, fast, jog, fast, jog, fast, cool];
const sampleRepeats: RunRepeat[] = [
  { first: 1, length: 2, count: 4, skipLast: true },
];

/** The blocks a run saved with these steps and repeats opens as. */
function opened(steps: RunStep[], repeats?: RunRepeat[]) {
  return runBlocks(
    structuredRunSchema.parse({
      name: "Run",
      steps,
      ...(repeats ? { repeats } : {}),
    }),
  );
}
/** A plan saved with its repeats, then opened again. */
function reopened(blocks: RunPlanBlock[]) {
  const result = parseRunBlocksPlan("Run", blocks, "", 12);
  if (!result.run) throw new Error(result.error);
  return runBlocks(structuredRunSchema.parse(result.run));
}

/** The saved steps a draft plan writes. */
function saved(blocks: RunPlanBlock[]) {
  const result = parseRunPlan("Track 400s", expandRunBlocks(blocks));
  if (!result.run) throw new Error(result.error);
  return result.run.steps;
}

const repeatAt = (blocks: RunPlanBlock[], index: number) =>
  blocks[index] as RunPlanRepeat;
const stepId = (blocks: RunPlanBlock[], index: number, inner?: number) => {
  const block = blocks[index]!;
  return block.kind === "step"
    ? block.step.id
    : (block.steps[inner ?? 0]?.id ?? "");
};
const names = (blocks: RunPlanBlock[]) =>
  blocks.map((block) =>
    block.kind === "step"
      ? block.step.name
      : `${block.repeats}×[${block.steps.map((step) => step.name).join(",")}]`,
  );

describe("blocks and the saved run", () => {
  test("a run saved with repeats opens with them", () => {
    const blocks = opened(sample, sampleRepeats);
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery]",
      "Cool down",
    ]);
    expect(repeatAt(blocks, 1).skipLastRecovery).toBe(true);
    expect(runBlocksStepCount(blocks)).toBe(9);
    expect(saved(blocks)).toEqual(sample);
    expect(runRepeats(blocks)).toEqual(sampleRepeats);
  });

  test("every plan the editor builds opens again exactly as it was saved", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const id = (repeat as RunPlanRepeat).id;
    const plans: RunPlanBlock[][] = [
      opened(sample, sampleRepeats),
      // Two default repeats in a row stay two repeats.
      [
        ...addRunBlock([], "repeat").blocks,
        ...addRunBlock([], "repeat").blocks,
      ],
      // A repeat whose steps repeat inside a rep.
      duplicateRunBlockStep([repeat!], stepId([repeat!], 0, 0)).blocks,
      // A repeat that starts and ends with the same step, the last one skipped.
      addRunBlock([repeat!], "fast", { repeat: id, index: 2 }).blocks,
      // Easy between Fast and Recovery, and a repeat played in full.
      addRunBlock(setRunRepeatSkip([repeat!], id, false).blocks, "easy", {
        repeat: id,
        index: 1,
      }).blocks,
      opened([warm, fast, fast, cool]),
      // One rep, with Skip the last … still set, before another step.
      [
        ...setRunRepeatCount([repeat!], id, 1).blocks,
        ...addRunBlock([], "cooldown").blocks,
      ],
    ];
    for (const blocks of plans) {
      const again = reopened(blocks);
      expect(names(again)).toEqual(names(blocks));
      expect(
        again.map((block) => block.kind === "repeat" && block.skipLastRecovery),
      ).toEqual(
        blocks.map(
          (block) => block.kind === "repeat" && block.skipLastRecovery,
        ),
      );
      expect(saved(again)).toEqual(saved(blocks));
    }
  });

  test("one rep plays every step and keeps Skip the last … for more reps", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const id = (repeat as RunPlanRepeat).id;
    expect(runRepeatCanSkipLast(repeat as RunPlanRepeat)).toBe(true);
    const once = setRunRepeatCount([repeat!], id, 1).blocks;
    expect(repeatAt(once, 0).skipLastRecovery).toBe(true);
    expect(runRepeatCanSkipLast(repeatAt(once, 0))).toBe(false);
    expect(expandRunBlocks(once).map((step) => step.name)).toEqual([
      "Fast",
      "Recovery",
    ]);
    expect(runBlocksStepCount(once)).toBe(2);
    expect(runRepeats(once)).toEqual([
      { first: 0, length: 2, count: 1, skipLast: true },
    ]);
    const again = reopened(once);
    expect(names(again)).toEqual(["1×[Fast,Recovery]"]);
    expect(repeatAt(again, 0).skipLastRecovery).toBe(true);
    // A second rep leaves out the last recovery again.
    const twice = setRunRepeatCount(again, repeatAt(again, 0).id, 2).blocks;
    expect(expandRunBlocks(twice).map((step) => step.name)).toEqual([
      "Fast",
      "Recovery",
      "Fast",
    ]);
  });

  test("a run saved without repeats opens with each step on its own", () => {
    const blocks = opened(sample);
    expect(names(blocks)).toEqual(sample.map((step) => step.name));
    expect(runRepeats(blocks)).toEqual([]);
    expect(saved(blocks)).toEqual(sample);
  });

  test("repeats that don't match the steps open each step on its own", () => {
    const mismatched: RunRepeat[][] = [
      // Steps changed elsewhere, so the reps differ.
      [{ first: 1, length: 2, count: 4, skipLast: false }],
      // Past the last step.
      [{ first: 5, length: 2, count: 4, skipLast: true }],
      // Overlapping, or out of order.
      [
        { first: 1, length: 2, count: 2, skipLast: false },
        { first: 3, length: 2, count: 2, skipLast: false },
        { first: 1, length: 1, count: 1, skipLast: false },
      ],
      // Leaving out the only step of a rep.
      [{ first: 0, length: 1, count: 1, skipLast: true }],
    ];
    for (const repeats of mismatched)
      expect(names(opened(sample, repeats))).toEqual(
        sample.map((step) => step.name),
      );
  });

  test("a plan saves its repeats only for a Fitness that stores contract 12", () => {
    const blocks = opened(sample, sampleRepeats);
    // Before the raise, every rep is saved as steps, without repeats.
    for (const stored of [1, 6, 11])
      expect(parseRunBlocksPlan("Run", blocks, "", stored)).toEqual({
        run: { name: "Run", steps: sample },
      });
    expect(parseRunBlocksPlan("Run", blocks, "", 12)).toEqual({
      run: { name: "Run", steps: sample, repeats: sampleRepeats },
    });
    expect(parseRunBlocksPlan("Run", opened(sample), "", 12)).toEqual({
      run: { name: "Run", steps: sample },
    });
    expect(parseRunBlocksPlan("", blocks, "", 12)).toEqual({
      error: "Enter a run name.",
    });
  });

  test("a repeat's steps are found by id, and one rep plays each of them", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const one = setRunRepeatCount([repeat!], (repeat as RunPlanRepeat).id, 1);
    const recovery = stepId(one.blocks, 0, 1);
    expect(expandRunBlocks(one.blocks).map((step) => step.id)).toContain(
      recovery,
    );
    expect(runBlockStep(one.blocks, recovery)?.name).toBe("Recovery");
    expect(
      runBlockStep(one.blocks, (repeat as RunPlanRepeat).id),
    ).toBeUndefined();
  });

  test("a new plan starts empty and keeps its run distance", () => {
    expect(runPlanDraft()).toEqual({ name: "", distance: "", blocks: [] });
    const draft = runPlanDraft(
      structuredRunSchema.parse({
        name: "Run",
        distanceGoalMetres: 5200,
        steps: sample,
        repeats: sampleRepeats,
      }),
    );
    expect(draft.distance).toBe("5.2");
    expect(names(draft.blocks)[1]).toBe("4×[Fast,Jog recovery]");
    expect(
      parseRunPlan(draft.name, expandRunBlocks(draft.blocks)).run,
    ).toBeDefined();
    expect(parseRunPlan(draft.name, []).error).toBe(
      "Enter a run name and 1 to 40 steps.",
    );
  });
});

describe("Add a block", () => {
  test("offers the same blocks with typical lengths", () => {
    expect(runBlockPresets.map((preset) => preset.name)).toEqual([
      "Warm up",
      "Easy",
      "Fast",
      "Recovery",
      "Cool down",
      "Repeat",
    ]);
    expect(
      runBlockPresets.map((preset) => preset.key).map(runBlockPresetZone),
    ).toEqual(["warmup", "easy", "fast", "recovery", "warmup", undefined]);
    expect(runBlocksFormula([runBlockFromPreset("repeat")])).toBe(
      "4 × Fast 1 min, recovery 1 min between",
    );
  });

  test("appends, drops into place and refuses a 41st step", () => {
    let blocks = opened(sample, sampleRepeats);
    blocks = addRunBlock(blocks, "easy").blocks;
    expect(names(blocks).at(-1)).toBe("Easy");
    const repeat = repeatAt(blocks, 1);
    blocks = addRunBlock(blocks, "recovery", {
      repeat: repeat.id,
      index: 0,
    }).blocks;
    expect(names(blocks)[1]).toBe("4×[Recovery,Fast,Jog recovery]");
    expect(runBlocksStepCount(blocks)).toBe(14);
    // A repeat can't go inside a repeat.
    expect(
      addRunBlock(blocks, "repeat", { repeat: repeat.id, index: 0 }).blocks,
    ).toBe(blocks);
    const full = opened(Array.from({ length: 40 }, () => jog));
    expect(addRunBlock(full, "fast")).toEqual({
      blocks: full,
      error: runCopy.maxSteps,
    });
  });
});

describe("moving steps", () => {
  test("drags a step into a repeat, within it and back out", () => {
    let blocks = opened(sample, sampleRepeats);
    const coolId = stepId(blocks, 2);
    const repeatId = repeatAt(blocks, 1).id;
    blocks = placeRunBlock(blocks, coolId, {
      repeat: repeatId,
      index: 1,
    }).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Cool down,Jog recovery]",
    ]);
    blocks = placeRunBlock(blocks, coolId, {
      repeat: repeatId,
      index: 3,
    }).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery,Cool down]",
    ]);
    blocks = placeRunBlock(blocks, coolId, { index: 2 }).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery]",
      "Cool down",
    ]);
    // A repeat moves as a whole and can't go into itself.
    expect(
      placeRunBlock(blocks, repeatId, { repeat: repeatId, index: 0 }).blocks,
    ).toBe(blocks);
    blocks = placeRunBlock(blocks, repeatId, { index: 0 }).blocks;
    expect(names(blocks)).toEqual([
      "4×[Fast,Jog recovery]",
      "Warm up",
      "Cool down",
    ]);
    expect(saved(placeRunBlock(blocks, repeatId, { index: 2 }).blocks)).toEqual(
      sample,
    );
  });

  test("a repeat left empty goes away", () => {
    let blocks = opened(
      [warm, fast, fast, cool],
      [{ first: 1, length: 1, count: 2, skipLast: false }],
    );
    const repeatId = repeatAt(blocks, 1).id;
    blocks = placeRunBlock(blocks, stepId(blocks, 1), { index: 3 }).blocks;
    expect(names(blocks)).toEqual(["Warm up", "Cool down", "Fast"]);
    expect(
      blocks.some((block) => block.kind === "repeat" && block.id === repeatId),
    ).toBe(false);
    const single = opened(
      [warm, fast, fast],
      [{ first: 1, length: 1, count: 2, skipLast: false }],
    );
    expect(names(removeRunBlockStep(single, stepId(single, 1)))).toEqual([
      "Warm up",
    ]);
  });

  test("Move step up and down pass a repeat's edge into and out of it", () => {
    let blocks = opened(sample, sampleRepeats);
    const warmId = stepId(blocks, 0);
    blocks = moveRunBlock(blocks, warmId, 1).blocks;
    expect(names(blocks)).toEqual([
      "4×[Warm up,Fast,Jog recovery]",
      "Cool down",
    ]);
    expect(runBlockPlace(blocks, warmId)).toBe(
      "Warm up, in Repeat, position 1",
    );
    blocks = moveRunBlock(blocks, warmId, 1).blocks;
    expect(names(blocks)[0]).toBe("4×[Fast,Warm up,Jog recovery]");
    blocks = moveRunBlock(blocks, warmId, -1).blocks;
    blocks = moveRunBlock(blocks, warmId, -1).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery]",
      "Cool down",
    ]);
    expect(runBlockPlace(blocks, warmId)).toBe("Warm up, position 1");
    const coolId = stepId(blocks, 2);
    blocks = moveRunBlock(blocks, coolId, -1).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery,Cool down]",
    ]);
    blocks = moveRunBlock(blocks, coolId, 1).blocks;
    expect(saved(blocks)).toEqual(sample);
    // The first step can't go further up, nor the last further down.
    expect(moveRunBlock(blocks, warmId, -1).blocks).toBe(blocks);
    expect(moveRunBlock(blocks, coolId, 1).blocks).toBe(blocks);
    // A repeat moves past the block beside it.
    const repeatId = repeatAt(blocks, 1).id;
    expect(names(moveRunBlock(blocks, repeatId, -1).blocks)).toEqual([
      "4×[Fast,Jog recovery]",
      "Warm up",
      "Cool down",
    ]);
    // Move repeat up and Move repeat down stop at the plan's ends.
    const top = moveRunBlock(blocks, repeatId, -1).blocks;
    expect(runBlockPlace(top, repeatId)).toBe("Repeat, position 1");
    expect(runBlockMoves(top, repeatId)).toMatchObject({
      up: false,
      down: true,
    });
    expect(moveRunBlock(top, repeatId, -1).blocks).toBe(top);
    const bottom = moveRunBlock(blocks, repeatId, 1).blocks;
    expect(names(bottom)).toEqual([
      "Warm up",
      "Cool down",
      "4×[Fast,Jog recovery]",
    ]);
    expect(runBlockMoves(bottom, repeatId)).toMatchObject({
      up: true,
      down: false,
    });
    expect(moveRunBlock(bottom, repeatId, 1).blocks).toBe(bottom);
  });

  test("Move into repeat and Move out of repeat need no drag", () => {
    let blocks = opened(sample, sampleRepeats);
    const warmId = stepId(blocks, 0);
    const coolId = stepId(blocks, 2);
    const fastId = stepId(blocks, 1, 0);
    const jogId = stepId(blocks, 1, 1);
    expect(runBlockMoves(blocks, warmId)).toEqual({
      up: false,
      down: true,
      into: true,
      out: false,
    });
    expect(runBlockMoves(blocks, fastId)).toEqual({
      up: true,
      down: true,
      into: false,
      out: true,
    });
    expect(runBlockMoves(blocks, repeatAt(blocks, 1).id)).toEqual({
      up: true,
      down: true,
      into: false,
      out: false,
    });
    blocks = moveRunStepIntoRepeat(blocks, coolId).blocks;
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery,Cool down]",
    ]);
    blocks = moveRunStepIntoRepeat(blocks, warmId).blocks;
    expect(names(blocks)).toEqual(["4×[Warm up,Fast,Jog recovery,Cool down]"]);
    blocks = moveRunStepOutOfRepeat(blocks, warmId).blocks;
    blocks = moveRunStepOutOfRepeat(blocks, coolId).blocks;
    expect(saved(blocks)).toEqual(sample);
    expect(moveRunStepOutOfRepeat(blocks, warmId).blocks).toBe(blocks);
    expect(moveRunStepIntoRepeat(blocks, jogId).blocks).toBe(blocks);
  });

  test("moving a step into a repeat refuses more than 40 steps", () => {
    const blocks = opened(
      [
        ...Array.from({ length: 34 }, (_, index) => ({
          ...warm,
          name: `Easy ${index}`,
        })),
        fast,
        jog,
        fast,
        jog,
        fast,
      ],
      [{ first: 34, length: 2, count: 3, skipLast: true }],
    );
    const id = stepId(blocks, 33);
    expect(runBlocksStepCount(blocks)).toBe(39);
    expect(moveRunBlock(blocks, id, 1)).toEqual({
      blocks,
      error: runCopy.maxSteps,
    });
  });
});

describe("editing", () => {
  test("a step in a repeat changes every rep", () => {
    let blocks = opened(sample, sampleRepeats);
    blocks = updateRunBlockStep(blocks, stepId(blocks, 1, 0), {
      target: "800",
    });
    expect(
      saved(blocks)
        .filter((step) => step.name === "Fast")
        .map((step) => step.target),
    ).toEqual([800, 800, 800, 800]);
  });

  test("the repeat count and Skip the last … rewrite the reps", () => {
    let blocks = opened(sample, sampleRepeats);
    const id = repeatAt(blocks, 1).id;
    blocks = setRunRepeatCount(blocks, id, 5).blocks;
    expect(runBlocksStepCount(blocks)).toBe(11);
    blocks = setRunRepeatSkip(blocks, id, false).blocks;
    expect(runBlocksStepCount(blocks)).toBe(12);
    expect(saved(blocks).at(-2)).toEqual(jog);
    expect(setRunRepeatCount(blocks, id, 0).blocks).toBe(blocks);
    expect(setRunRepeatCount(blocks, id, 20)).toEqual({
      blocks,
      error: runCopy.maxSteps,
    });
    expect(runCopy.skipLast("Jog recovery")).toBe("Skip the last jog recovery");
    expect(runCopy.skipLast("  ")).toBe("Skip the last step");
    expect(runCopy.stepLabel(" Fast ")).toBe("Fast");
    expect(runCopy.stepLabel("")).toBe("Step");
  });

  test("duplicate and remove keep within 40 steps", () => {
    let blocks = opened(sample, sampleRepeats);
    blocks = duplicateRunBlockStep(blocks, stepId(blocks, 1, 1)).blocks;
    expect(names(blocks)[1]).toBe("4×[Fast,Jog recovery,Jog recovery]");
    blocks = removeRunBlockStep(blocks, stepId(blocks, 1, 2));
    expect(saved(blocks)).toEqual(sample);
    const full = opened(Array.from({ length: 40 }, () => jog));
    expect(duplicateRunBlockStep(full, stepId(full, 0)).error).toBe(
      runCopy.maxSteps,
    );
  });

  test("− and + snap to the step's length and stay within limits", () => {
    expect(nudgeRunStepTarget("time", 600, 1)).toBe(660);
    expect(nudgeRunStepTarget("time", 600, -1)).toBe(570);
    expect(nudgeRunStepTarget("time", 90, 1)).toBe(105);
    expect(nudgeRunStepTarget("time", 100, -1)).toBe(90);
    expect(nudgeRunStepTarget("time", 15, -1)).toBe(15);
    expect(nudgeRunStepTarget("time", 7, -1)).toBe(7);
    expect(nudgeRunStepTarget("time", 14400, 1)).toBe(14400);
    expect(nudgeRunStepTarget("time", 20000, -1)).toBe(14400);
    expect(nudgeRunStepTarget("distance", 60000, -1)).toBe(50000);
    expect(nudgeRunStepTarget("distance", 400, 1)).toBe(450);
    expect(nudgeRunStepTarget("distance", 1000, -1)).toBe(950);
    expect(nudgeRunStepTarget("distance", 1000, 1)).toBe(1100);
    expect(nudgeRunStepTarget("distance", 50000, 1)).toBe(50000);
    expect(nudgeRunStepTarget("distance", 0, 1)).toBe(50);
    let blocks = opened(sample, sampleRepeats);
    blocks = nudgeRunBlockStep(blocks, stepId(blocks, 1, 0), 1);
    expect(saved(blocks)[1]?.target).toBe(450);
  });
});

describe("the overview", () => {
  test("says the plan in words and maps each segment back to its card", () => {
    const blocks = opened(sample, sampleRepeats);
    const preview = runBlocksPreview("Track 400s", blocks, "");
    expect(preview.formula).toBe(
      "Warm up 10 min → 4 × Fast 400 m, jog recovery 90 sec between → Cool down 1 km",
    );
    expect(preview.stats).toBe("~27 min · 9 steps");
    expect(preview.timeline?.segments).toHaveLength(9);
    expect(preview.owners[3]).toBe(stepId(blocks, 1, 0));
    expect(preview.owners[8]).toBe(stepId(blocks, 2));
    expect(preview.zones.get(stepId(blocks, 1, 1))).toBe("recovery");
    expect(
      runBlocksFormula(
        opened(
          [fast, jog, warm, fast, jog, warm],
          [{ first: 0, length: 3, count: 2, skipLast: false }],
        ),
      ),
    ).toBe("2 × (Fast 400 m / Jog recovery 90 sec / Warm up 10 min)");
    const three = opened(
      [fast, jog, warm, fast, jog, warm],
      [{ first: 0, length: 3, count: 2, skipLast: false }],
    );
    expect(
      runBlocksFormula(
        setRunRepeatSkip(three, repeatAt(three, 0).id, true).blocks,
      ),
    ).toBe(
      "2 × (Fast 400 m / Jog recovery 90 sec / Warm up 10 min), no warm up after the last rep",
    );
  });

  test("reads a card as VoiceOver says it", () => {
    const blocks = opened(sample, sampleRepeats);
    const repeat = repeatAt(blocks, 1);
    expect(runBlockStepSpoken(repeat.steps[0]!, repeat)).toBe(
      "Fast, 400 m, 4:00–4:15 /km, in Repeat, 4 times",
    );
    expect(runBlockStepSpoken(repeat.steps[1]!, repeat)).toBe(
      "Jog recovery, 90 sec, No pace, in Repeat, 4 times",
    );
    expect(runRepeatSpoken(blocks, repeat)).toBe(
      "Repeat, position 2, 4 times, Fast, Jog recovery",
    );
    expect(runDraftPace({ ...repeat.steps[1]!, fast: "4:", slow: "" })).toBe(
      "4:–? /km",
    );
  });

  test("an empty or half-typed plan still previews what parses", () => {
    expect(runBlocksPreview("", [], "")).toMatchObject({
      formula: "",
      stats: "0 steps",
      owners: [],
    });
    const plan = opened(sample, sampleRepeats);
    const blocks = updateRunBlockStep(plan, stepId(plan, 0), { target: "" });
    const preview = runBlocksPreview("", blocks, "");
    expect(preview.timeline?.segments).toHaveLength(8);
    expect(preview.formula.startsWith("Warm up → 4 × Fast")).toBe(true);
    expect(preview.zones.get(stepId(plan, 0))).toBe("warmup");
  });
});

test("the sheet points out a pace band typed the wrong way round, and save finds the step to fix", () => {
  const blocks = opened(sample, sampleRepeats);
  const fastId = stepId(blocks, 1, 0);
  const backwards = updateRunBlockStep(blocks, fastId, {
    fast: "4:15",
    slow: "4:00",
  });
  expect(runDraftPaceError({ ...expandRunBlocks(backwards)[1]! })).toBe(
    "Enter the faster pace first.",
  );
  expect(runDraftPaceError(expandRunBlocks(blocks)[1]!)).toBeUndefined();
  expect(runBlocksInvalidStep(blocks)).toBeUndefined();
  expect(runBlocksInvalidStep(backwards)).toBe(fastId);
});
