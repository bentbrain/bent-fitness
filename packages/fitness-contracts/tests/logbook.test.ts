import { describe, expect, test } from "bun:test";
import {
  planStateLabel,
  planStateTones,
  planStates,
  ringCount,
  ringLabel,
  sessionKinds,
} from "../src/logbook";
import type { RingSegment } from "../src/logbook";

describe("logbook", () => {
  test("every state has words and a tone, and the added modifier leads", () => {
    for (const state of planStates) {
      expect(planStateLabel(state).length).toBeGreaterThan(0);
      expect(planStateTones[state]).toBeDefined();
    }
    expect(planStateLabel("notRecorded")).toBe("Not recorded");
    expect(planStateLabel("done", true)).toBe("Added, done");
    expect(planStateLabel("rest")).toBe("Rest day");
  });

  test("the five session kinds", () => {
    expect([...sessionKinds]).toEqual(["a", "b", "c", "run", "other"]);
  });

  test("a totals ring counts planned sessions done against planned and names additions and misses", () => {
    const strength: RingSegment[] = [
      { kind: "b", state: "done" },
      { kind: "a", state: "notRecorded" },
      { kind: "a", state: "done", added: true },
      { kind: "b", state: "planned" },
    ];
    expect(ringCount(strength)).toBe("1/3");
    expect(ringLabel("Strength", strength)).toBe(
      "Strength: 1 of 3 planned done, 1 added, 1 not recorded",
    );
    // An added session never completes the plan.
    const pending: RingSegment[] = [
      { kind: "a", state: "planned" },
      { kind: "other", state: "done", added: true },
    ];
    expect(ringCount(pending)).toBe("0/1");
    expect(ringLabel("Strength", pending)).toBe(
      "Strength: 0 of 1 planned done, 1 added",
    );
    const onlyAdded: RingSegment[] = [
      { kind: "run", state: "done", added: true },
    ];
    expect(ringCount(onlyAdded)).toBe("0/0");
    expect(ringLabel("Runs", onlyAdded)).toBe(
      "Runs: 0 of 0 planned done, 1 added",
    );
    const runs: RingSegment[] = [
      { kind: "run", state: "done" },
      { kind: "run", state: "planned" },
    ];
    expect(ringCount(runs)).toBe("1/2");
    expect(ringLabel("Runs", runs)).toBe("Runs: 1 of 2 planned done");
  });
});
