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
  runPlanDraft,
  runRepsDiffer,
  setRunRepeatCount,
  setRunRepeatSkip,
  updateRunBlockStep,
} from "../src/run-blocks";
import type { RunPlanBlock, RunPlanRepeat } from "../src/run-blocks";
import {
  parseRunPlan,
  runCopy,
  runTimeline,
  structuredRunSchema,
} from "../src/running";
import type { RunStep } from "../src/running";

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

describe("blocks and the stored step list", () => {
  test("the sample groups into a repeat with the last jog skipped", () => {
    const blocks = runBlocks(sample);
    expect(names(blocks)).toEqual([
      "Warm up",
      "4×[Fast,Jog recovery]",
      "Cool down",
    ]);
    expect(repeatAt(blocks, 1).skipLastRecovery).toBe(true);
    expect(runBlocksStepCount(blocks)).toBe(9);
    expect(saved(blocks)).toEqual(sample);
  });

  test("saved plans round-trip through blocks unchanged", () => {
    const plans: RunStep[][] = [
      sample,
      [warm],
      [warm, fast, fast, fast, cool],
      [warm, fast, jog, fast, jog, cool],
      [fast, jog, fast, jog],
      [
        warm,
        fast,
        jog,
        { ...jog, name: "Walk" },
        fast,
        jog,
        { ...jog, name: "Walk" },
      ],
      [warm, fast, jog, fast],
      [jog, fast, jog],
      [warm, cool, warm, cool, warm],
      Array.from({ length: 40 }, () => jog),
    ];
    for (const steps of plans) {
      const run = structuredRunSchema.parse({ name: "Run", steps });
      expect(saved(runBlocks(run.steps))).toEqual(run.steps);
    }
  });

  test("repeats of three or more steps reopen as the same repeat", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const id = (repeat as RunPlanRepeat).id;
    const withEasy = addRunBlock([repeat!], "easy", { repeat: id, index: 1 });
    const reopened = runBlocks(saved(withEasy.blocks));
    expect(names(reopened)).toEqual(["4×[Fast,Easy,Recovery]"]);
    expect(repeatAt(reopened, 0).skipLastRecovery).toBe(true);
    expect(saved(reopened)).toEqual(saved(withEasy.blocks));

    const walk = { ...jog, name: "Walk" };
    const four = [
      warm,
      ...Array.from({ length: 3 }, () => [fast, jog, cool, walk]).flat(),
    ];
    expect(names(runBlocks(four))).toEqual([
      "Warm up",
      "3×[Fast,Jog recovery,Cool down,Walk]",
    ]);
    expect(repeatAt(runBlocks(four), 1).skipLastRecovery).toBe(false);
    const skipped = [fast, jog, walk, fast, jog, walk, fast, jog];
    expect(names(runBlocks(skipped))).toEqual(["3×[Fast,Jog recovery,Walk]"]);
    expect(repeatAt(runBlocks(skipped), 0).skipLastRecovery).toBe(true);
    expect(saved(runBlocks(skipped))).toEqual(skipped);
  });

  test("a repeat reopens whole when its steps repeat inside a rep", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const doubled = duplicateRunBlockStep(
      [repeat!],
      stepId([repeat!], 0, 0),
    ).blocks;
    const reopened = runBlocks(saved(doubled));
    expect(names(reopened)).toEqual(["4×[Fast,Fast,Recovery]"]);
    expect(repeatAt(reopened, 0).skipLastRecovery).toBe(true);

    const easy: RunStep = { name: "Easy", metric: "distance", target: 1000 };
    const climb = [jog, easy, fast, jog, easy];
    expect(names(runBlocks(climb))).toEqual(["2×[Jog recovery,Easy,Fast]"]);
    expect(repeatAt(runBlocks(climb), 0).skipLastRecovery).toBe(true);
    expect(saved(runBlocks(climb))).toEqual(climb);
  });

  test("each step in a rep carries that rep's number", () => {
    const tempo: RunStep = { name: "Tempo", metric: "time", target: 300 };
    const run = structuredRunSchema.parse({
      name: "Run",
      steps: [fast, tempo, jog, fast, tempo],
    });
    expect(
      runTimeline(run).segments.map((segment) => segment.repeatLabel),
    ).toEqual([
      "Rep 1 of 2",
      "Rep 1 of 2",
      "After rep 1",
      "Rep 2 of 2",
      "Rep 2 of 2",
    ]);
  });

  test("a step that playback leaves out can still be found and edited", () => {
    const [repeat] = addRunBlock([], "repeat").blocks;
    const one = setRunRepeatCount([repeat!], (repeat as RunPlanRepeat).id, 1);
    const recovery = stepId(one.blocks, 0, 1);
    expect(expandRunBlocks(one.blocks).map((step) => step.id)).not.toContain(
      recovery,
    );
    expect(runBlockStep(one.blocks, recovery)?.name).toBe("Recovery");
    expect(
      runBlockStep(one.blocks, (repeat as RunPlanRepeat).id),
    ).toBeUndefined();
  });

  test("a repeat of one step, or of a step pair played in full, keeps every step", () => {
    const blocks = runBlocks([fast, fast, fast]);
    expect(names(blocks)).toEqual(["3×[Fast]"]);
    const pairs = runBlocks([fast, jog, fast, jog]);
    expect(names(pairs)).toEqual(["2×[Fast,Jog recovery]"]);
    expect(repeatAt(pairs, 0).skipLastRecovery).toBe(false);
  });

  test("reps that differ slightly stay separate steps, and the plan says why", () => {
    const uneven = [
      warm,
      fast,
      jog,
      { ...fast, pace: { fast: 235, slow: 250 } },
      jog,
      fast,
      cool,
    ];
    expect(runRepsDiffer(uneven)).toBe(true);
    expect(runRepsDiffer(sample)).toBe(false);
    expect(runRepsDiffer([warm, fast, cool])).toBe(false);
    expect(
      runPlanDraft(structuredRunSchema.parse({ name: "Run", steps: uneven }))
        .repsDiffer,
    ).toBe(true);
  });

  test("a new plan starts empty and keeps its run distance", () => {
    expect(runPlanDraft()).toEqual({
      name: "",
      distance: "",
      blocks: [],
      repsDiffer: false,
    });
    const draft = runPlanDraft(
      structuredRunSchema.parse({
        name: "Run",
        distanceGoalMetres: 5200,
        steps: sample,
      }),
    );
    expect(draft.distance).toBe("5.2");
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
    let blocks = runBlocks(sample);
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
    const full = runBlocks(Array.from({ length: 40 }, () => jog));
    expect(addRunBlock(full, "fast")).toEqual({
      blocks: full,
      error: runCopy.maxSteps,
    });
  });
});

describe("moving steps", () => {
  test("drags a step into a repeat, within it and back out", () => {
    let blocks = runBlocks(sample);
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
    let blocks = runBlocks([warm, fast, fast, cool]);
    const repeatId = repeatAt(blocks, 1).id;
    blocks = placeRunBlock(blocks, stepId(blocks, 1), { index: 3 }).blocks;
    expect(names(blocks)).toEqual(["Warm up", "Cool down", "Fast"]);
    expect(
      blocks.some((block) => block.kind === "repeat" && block.id === repeatId),
    ).toBe(false);
    const single = runBlocks([warm, fast, fast]);
    expect(names(removeRunBlockStep(single, stepId(single, 1)))).toEqual([
      "Warm up",
    ]);
  });

  test("Move step up and down pass a repeat's edge into and out of it", () => {
    let blocks = runBlocks(sample);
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
  });

  test("Move into repeat and Move out of repeat need no drag", () => {
    let blocks = runBlocks(sample);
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
    const blocks = runBlocks([
      ...Array.from({ length: 34 }, (_, index) => ({
        ...warm,
        name: `Easy ${index}`,
      })),
      fast,
      jog,
      fast,
      jog,
      fast,
    ]);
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
    let blocks = runBlocks(sample);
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
    let blocks = runBlocks(sample);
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
    let blocks = runBlocks(sample);
    blocks = duplicateRunBlockStep(blocks, stepId(blocks, 1, 1)).blocks;
    expect(names(blocks)[1]).toBe("4×[Fast,Jog recovery,Jog recovery]");
    blocks = removeRunBlockStep(blocks, stepId(blocks, 1, 2));
    expect(saved(blocks)).toEqual(sample);
    const full = runBlocks(Array.from({ length: 40 }, () => jog));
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
    let blocks = runBlocks(sample);
    blocks = nudgeRunBlockStep(blocks, stepId(blocks, 1, 0), 1);
    expect(saved(blocks)[1]?.target).toBe(450);
  });
});

describe("the overview", () => {
  test("says the plan in words and maps each segment back to its card", () => {
    const blocks = runBlocks(sample);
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
      runBlocksFormula(runBlocks([fast, jog, warm, fast, jog, warm])),
    ).toBe("2 × (Fast 400 m / Jog recovery 90 sec / Warm up 10 min)");
    const three = runBlocks([fast, jog, warm, fast, jog, warm]);
    expect(
      runBlocksFormula(
        setRunRepeatSkip(three, repeatAt(three, 0).id, true).blocks,
      ),
    ).toBe(
      "2 × (Fast 400 m / Jog recovery 90 sec / Warm up 10 min), no warm up after the last rep",
    );
  });

  test("reads a card as VoiceOver says it", () => {
    const blocks = runBlocks(sample);
    const repeat = repeatAt(blocks, 1);
    expect(runBlockStepSpoken(repeat.steps[0]!, repeat)).toBe(
      "Fast, 400 m, 4:00–4:15 /km, in Repeat, 4 times",
    );
    expect(runBlockStepSpoken(repeat.steps[1]!, repeat)).toBe(
      "Jog recovery, 90 sec, No pace, in Repeat, 4 times",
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
    const plan = runBlocks(sample);
    const blocks = updateRunBlockStep(plan, stepId(plan, 0), { target: "" });
    const preview = runBlocksPreview("", blocks, "");
    expect(preview.timeline?.segments).toHaveLength(8);
    expect(preview.formula.startsWith("Warm up → 4 × Fast")).toBe(true);
    expect(preview.zones.get(stepId(plan, 0))).toBe("warmup");
  });
});

test("the sheet points out a pace band typed the wrong way round, and save finds the step to fix", () => {
  const blocks = runBlocks(sample);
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
