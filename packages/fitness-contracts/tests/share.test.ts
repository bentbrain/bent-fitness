import { describe, expect, test } from "bun:test";
import type { Workout } from "../src/domain";
import {
  defaultRunShareFields,
  defaultWorkoutShareFields,
  groupedNumber,
  hasOrbit,
  orbitReliefMetres,
  runRelief,
  runShareContent,
  runShareTemplates,
  runTemplatesFor,
  shareFieldsFor,
  shareFileName,
  shareTemplateInfo,
  shownStats,
  workoutShareContent,
  workoutShareTemplates,
} from "../src/share";
import { routeSlot, shareCardSvg, textWidth } from "../src/share-card";

const details = {
  movingSeconds: 2538,
  elapsedSeconds: 2600,
  heartRate: { average: 152, maximum: 178 },
  ascentMetres: 64.4,
  energyKcal: 1612,
  splits: [
    { seconds: 312, metres: 1000 },
    { seconds: 298, metres: 1000 },
    { seconds: 126, metres: 420 },
  ],
  series: [],
};
const run = { date: "2026-12-09", minutes: 43, distanceKm: 8.42 };

const set = (value: number, loadKg: number, done = true) => ({
  loadKg,
  value,
  right: null,
  done,
  skipped: false,
  rir: 2,
  controlled: true,
});
const workout: Pick<
  Workout,
  "date" | "name" | "startedAt" | "finishedAt" | "exercises"
> = {
  date: "2026-12-08",
  name: "Upper <A> & co",
  startedAt: "2026-12-08T07:00:00.000Z",
  finishedAt: "2026-12-08T07:54:10.000Z",
  exercises: [
    {
      prescription: {
        id: "custom-bench",
        name: "Bench press",
        sets: 3,
        min: 6,
        max: 8,
        mode: "reps",
        side: false,
        rest: 90,
        load: "barbell",
      },
      sets: [set(8, 70), set(6, 72.5), set(8, 70, false)],
    },
    {
      prescription: {
        id: "custom-plank",
        name: "Plank",
        sets: 2,
        min: 30,
        max: 45,
        mode: "seconds",
        side: false,
        rest: 60,
      },
      sets: [set(45, 0), set(40, 0)],
    },
    {
      prescription: {
        id: "custom-skip",
        name: "Skipped",
        sets: 1,
        min: 8,
        max: 10,
        mode: "reps",
        side: false,
        rest: 60,
      },
      sets: [set(8, 10, false)],
    },
  ],
};

describe("run share content", () => {
  test("lists the run's figures in card order", () => {
    const content = runShareContent({
      name: "Tempo",
      run,
      details,
      hasRoute: true,
    });
    expect(content.date).toBe("Wed 9 Dec");
    expect(
      content.stats.map((stat) => [stat.field, stat.value, stat.unit]),
    ).toEqual([
      ["distance", "8.42", "km"],
      ["pace", "5:01", "/km"],
      ["time", "42:18", ""],
      ["heartRate", "152", "bpm"],
      ["climb", "64", "m"],
      ["energy", "1,612", "kcal"],
    ]);
    expect(content.splits).toEqual([312, 298]);
  });

  test("uses the record alone without details", () => {
    const content = runShareContent({
      name: "Run",
      run: { date: "2026-12-09", minutes: 30, distanceKm: 0 },
    });
    expect(content.stats.map((stat) => stat.field)).toEqual(["time"]);
    expect(content.splits).toEqual([]);
    expect(content.hasRoute).toBe(false);
  });

  test("offers route templates only with the route", () => {
    expect(runTemplatesFor(true)).toEqual([...runShareTemplates]);
    expect(runTemplatesFor(false)).toEqual(["bigNumbers", "splits", "volt"]);
  });

  test("offers only the fields a run has", () => {
    const bare = runShareContent({ name: "Run", run });
    expect(shareFieldsFor(bare, "volt")).toEqual([
      "distance",
      "pace",
      "time",
      "name",
      "date",
    ]);
    const full = runShareContent({ name: "Run", run, details, hasRoute: true });
    expect(shareFieldsFor(full, "volt")).toContain("map");
    expect(shareFieldsFor(full, "nightMap")).not.toContain("map");
    expect(shareFieldsFor(full, "splits")).not.toContain("splits");
  });

  test("leaves switched-off figures out", () => {
    const content = runShareContent({ name: "Run", run, details });
    const shown = shownStats(content, {
      ...defaultRunShareFields,
      pace: false,
    });
    expect(shown.map((stat) => stat.field)).toEqual([
      "distance",
      "time",
      "heartRate",
    ]);
  });
});

describe("workout share content", () => {
  test("totals the completed sets", () => {
    const content = workoutShareContent(workout, "kg");
    expect(
      content.stats.map((stat) => [stat.field, stat.value, stat.unit]),
    ).toEqual([
      ["time", "54:10", ""],
      ["volume", "995", "kg"],
      ["sets", "4", ""],
      ["reps", "14", ""],
    ]);
    expect(content.exercises).toEqual([
      {
        name: "Bench press",
        sets: 2,
        scheme: "2 × 6–8",
        load: "72.5 kg",
        volume: 995,
      },
      { name: "Plank", sets: 2, scheme: "2 × 40–45 s", load: "", volume: 0 },
    ]);
  });

  test("converts weights to pounds", () => {
    const content = workoutShareContent(workout, "lb");
    expect(content.exercises[0]?.load).toBe("159.84 lb");
  });

  test("offers weights only when an exercise has one", () => {
    const content = workoutShareContent(
      { ...workout, exercises: workout.exercises.slice(1, 2) },
      "kg",
    );
    expect(shareFieldsFor(content, "sessionCard")).not.toContain("weights");
  });
});

describe("share cards", () => {
  const runContent = runShareContent({
    name: "Tempo",
    run,
    details,
    hasRoute: true,
  });
  const workoutContent = workoutShareContent(workout, "kg");

  test("draws every template at story size", () => {
    for (const template of runShareTemplates) {
      const svg = shareCardSvg({
        template,
        content: runContent,
        fields: defaultRunShareFields,
        routeImage: "data:image/png;base64,AA==",
      });
      expect(svg).toStartWith(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"',
      );
      if (shareTemplateInfo[template].route === "required")
        expect(svg).toContain("<image ");
    }
    for (const template of workoutShareTemplates)
      expect(
        shareCardSvg({
          template,
          content: workoutContent,
          fields: defaultWorkoutShareFields,
        }),
      ).toContain("BENT FITNESS");
  });

  test("escapes names", () => {
    const svg = shareCardSvg({
      template: "sessionCard",
      content: workoutContent,
      fields: defaultWorkoutShareFields,
    });
    expect(svg).toContain("Upper &lt;A&gt; &amp; co");
    expect(svg).not.toContain("<A>");
  });

  test("leaves transparent cards without a background", () => {
    const solid = shareCardSvg({
      template: "volt",
      content: runContent,
      fields: defaultRunShareFields,
    });
    const clear = shareCardSvg({
      template: "bigNumbers",
      content: runContent,
      fields: defaultRunShareFields,
    });
    expect(solid).toContain('<rect width="360" height="640" fill="#c8f53b"/>');
    expect(clear).not.toContain('<rect width="360" height="640" fill=');
  });

  test("places the route only when the run has one", () => {
    expect(
      routeSlot("nightMap", runContent, defaultRunShareFields),
    ).toMatchObject({ art: "nightMap", width: 360, height: 640 });
    expect(
      routeSlot("volt", runContent, { ...defaultRunShareFields, map: false }),
    ).toBeNull();
    expect(
      routeSlot(
        "volt",
        { ...runContent, hasRoute: false },
        defaultRunShareFields,
      ),
    ).toBeNull();
    expect(
      routeSlot("bigNumbers", runContent, defaultRunShareFields),
    ).toBeNull();
  });

  test("measures monospaced text", () => {
    expect(
      textWidth("8.42", { size: "8xl", weight: "bold", tracking: "tighter" }),
    ).toBeCloseTo(4 * 96 * 0.55);
  });
});

test("formats numbers and file names", () => {
  expect(groupedNumber(1234567)).toBe("1,234,567");
  expect(shareFileName("run", "2026-12-09")).toBe(
    "bent-fitness-run-2026-12-09.png",
  );
});

describe("Orbit", () => {
  const series = (heights: number[]) =>
    heights.map((el, index) => ({ t: index * 60, m: index * 200, el }));
  test("needs 30 metres between the lowest and highest points", () => {
    expect(runRelief({ series: series([0, 12, 29.5, 8]) })).toBe(29.5);
    expect(hasOrbit({ series: series([0, 12, 29.5, 8]) })).toBe(false);
    expect(hasOrbit({ series: series([0, 18, 30, 4]) })).toBe(true);
    expect(orbitReliefMetres).toBe(30);
  });
  test("is off without an elevation series", () => {
    expect(hasOrbit(undefined)).toBe(false);
    expect(hasOrbit({ series: [{ t: 0, m: 0 }] })).toBe(false);
  });
});
