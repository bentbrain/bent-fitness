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
  shareFieldAvailable,
  shareFieldOn,
  shareFieldsFor,
  shareFileName,
  shareTemplateInfo,
  shownStats,
  templateStats,
  toggleShareField,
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

  test("uses the record's details summary while the full details aren't on hand", () => {
    const content = runShareContent({
      name: "Tempo",
      run: {
        ...run,
        details: {
          version: 1,
          movingSeconds: 2538,
          averageHeartRate: 152,
          ascentMetres: 64.4,
        },
      },
      details: null,
    });
    expect(content.stats.map((stat) => [stat.field, stat.value])).toEqual([
      ["distance", "8.42"],
      ["pace", "5:01"],
      ["time", "42:18"],
      ["heartRate", "152"],
      ["climb", "64"],
    ]);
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

describe("card fields", () => {
  const runContent = runShareContent({
    name: "Tempo",
    run,
    details,
    hasRoute: true,
  });
  const workoutContent = workoutShareContent(workout, "kg");

  test("shows a switch as on only when the card draws that figure", () => {
    const fields = { ...defaultRunShareFields, climb: true, energy: true };
    expect(
      templateStats(runContent, "bigNumbers", fields).map((stat) => stat.field),
    ).toEqual(["distance", "pace", "time", "heartRate"]);
    expect(shareFieldOn(runContent, "bigNumbers", fields, "climb")).toBe(false);
    expect(shareFieldOn(runContent, "nightMap", fields, "climb")).toBe(true);
  });

  test("switching on a figure on a full card replaces the last one shown", () => {
    const next = toggleShareField(
      runContent,
      "bigNumbers",
      defaultRunShareFields,
      "climb",
    );
    expect(
      templateStats(runContent, "bigNumbers", next).map((stat) => stat.field),
    ).toEqual(["distance", "pace", "time", "climb"]);
    expect(shareFieldOn(runContent, "bigNumbers", next, "heartRate")).toBe(
      false,
    );
    const workoutNext = toggleShareField(
      workoutContent,
      "liftSticker",
      defaultWorkoutShareFields,
      "reps",
    );
    expect(
      templateStats(workoutContent, "liftSticker", workoutNext).map(
        (stat) => stat.field,
      ),
    ).toEqual(["time", "volume", "reps"]);
  });

  test("switches other fields on and off", () => {
    const next = toggleShareField(
      runContent,
      "nightMap",
      defaultRunShareFields,
      "splits",
    );
    expect(next.splits).toBe(true);
    expect(
      toggleShareField(runContent, "nightMap", next, "splits").splits,
    ).toBe(false);
  });

  test("Weights wait for Exercises and keep their setting", () => {
    for (const template of ["sessionCard", "liftSticker"] as const) {
      const off = toggleShareField(
        workoutContent,
        template,
        defaultWorkoutShareFields,
        "exercises",
      );
      expect(shareFieldAvailable(off, "weights")).toBe(false);
      expect(shareFieldOn(workoutContent, template, off, "weights")).toBe(
        false,
      );
      expect(toggleShareField(workoutContent, template, off, "weights")).toBe(
        off,
      );
      const back = toggleShareField(workoutContent, template, off, "exercises");
      expect(shareFieldAvailable(back, "weights")).toBe(true);
      expect(shareFieldOn(workoutContent, template, back, "weights")).toBe(
        true,
      );
      const withoutWeights = toggleShareField(
        workoutContent,
        template,
        defaultWorkoutShareFields,
        "weights",
      );
      const hidden = toggleShareField(
        workoutContent,
        template,
        withoutWeights,
        "exercises",
      );
      const shown = toggleShareField(
        workoutContent,
        template,
        hidden,
        "exercises",
      );
      expect(shareFieldOn(workoutContent, template, shown, "weights")).toBe(
        false,
      );
    }
    expect(shareFieldAvailable(defaultWorkoutShareFields, "exercises")).toBe(
      true,
    );
  });

  test("Volt total offers no weights, which it doesn't draw", () => {
    expect(shareFieldsFor(workoutContent, "voltTotal")).not.toContain(
      "weights",
    );
    expect(shareFieldsFor(workoutContent, "sessionCard")).toContain("weights");
  });

  test("shows each side of a one-sided exercise", () => {
    const rows = workoutShareContent(
      {
        ...workout,
        exercises: [
          {
            prescription: {
              id: "custom-row",
              name: "One-arm row",
              sets: 2,
              min: 6,
              max: 10,
              mode: "reps",
              side: true,
              rest: 60,
              load: "dumbbell",
            },
            sets: [
              { ...set(10, 20), right: 6 },
              { ...set(10, 20), right: 8 },
            ],
          },
        ],
      },
      "kg",
    );
    expect(rows.exercises[0]?.scheme).toBe("2 × 10 L / 6–8 R");
    expect(rows.stats.find((stat) => stat.field === "reps")?.value).toBe("34");
  });
});

describe("card layout", () => {
  const numbers = (svg: string, pattern: RegExp) =>
    [...svg.matchAll(pattern)].map((match) => Number(match[1]));

  test("fits a long name and every figure on the map card", () => {
    const content = runShareContent({
      name: "Sunday long run along the river and back over the bridges",
      run: { ...run, distanceKm: 10 },
      details,
      hasRoute: true,
    });
    const svg = shareCardSvg({
      template: "mapCard",
      content,
      fields: {
        ...defaultRunShareFields,
        climb: true,
        energy: true,
        splits: true,
      },
      routeImage: "data:image/png;base64,AA==",
    });
    const card = svg.match(
      /<rect x="24" y="(-?[\d.]+)" width="312" height="([\d.]+)" rx="28"/,
    );
    expect(card).not.toBeNull();
    const top = Number(card![1]);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + Number(card![2])).toBeLessThanOrEqual(640);
    expect(
      Math.min(...numbers(svg, / y="(-?[\d.]+)"/g)),
    ).toBeGreaterThanOrEqual(0);
  });

  test("keeps a long workout's set grid clear of its figures", () => {
    const exercises = Array.from({ length: 10 }, (_, index) => ({
      prescription: {
        id: `custom-${index}`,
        name: `Exercise ${index + 1}`,
        sets: 4,
        min: 8,
        max: 10,
        mode: "reps" as const,
        side: false,
        rest: 60,
        load: "dumbbell" as const,
      },
      sets: [set(10, 20), set(10, 20), set(9, 20), set(8, 20)],
    }));
    const svg = shareCardSvg({
      template: "sessionCard",
      content: workoutShareContent({ ...workout, exercises }, "kg"),
      fields: defaultWorkoutShareFields,
    });
    const squares = [
      ...svg.matchAll(
        /<rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)" rx="4"/g,
      ),
    ];
    expect(squares.length).toBe(40);
    const gridBottom = Math.max(
      ...squares.map((square) => Number(square[1]) + Number(square[2])),
    );
    const after = svg.slice(svg.lastIndexOf('rx="4"'));
    const textTops = [
      ...after.matchAll(
        /<text x="[\d.]+" y="([\d.]+)" font-family="[^"]*" font-size="([\d.]+)"/g,
      ),
    ].map((text) => Number(text[1]) - Number(text[2]));
    expect(gridBottom).toBeLessThan(Math.min(...textTops));
    expect(svg).toContain("more exercises");
  });

  test("keeps long figures, rows and split charts inside the card", () => {
    // Each text's horizontal extent, from its position, anchor and monospaced advance.
    const overflow = (svg: string) => {
      const texts = [...svg.matchAll(/<text ([^>]*)>([^<]*)</g)].map(
        ([, attributes, escaped]) => {
          const attribute = (name: string) =>
            attributes!.match(new RegExp(`(?:^| )${name}="([^"]*)"`))?.[1];
          const value = escaped!
            .replaceAll("&lt;", "<")
            .replaceAll("&gt;", ">")
            .replaceAll("&quot;", '"')
            .replaceAll("&amp;", "&");
          const width =
            value.length *
            (Number(attribute("font-size")) * 0.6 +
              Number(attribute("letter-spacing") ?? 0));
          const anchor = attribute("text-anchor");
          const left =
            Number(attribute("x")) -
            (anchor === "end" ? width : anchor === "middle" ? width / 2 : 0);
          return {
            value,
            baseline: Number(attribute("y")),
            left,
            right: left + width,
          };
        },
      );
      // Texts on the same line, such as neighbouring figures, mustn't run into each other.
      const collisions = texts.flatMap((text, index) =>
        texts
          .slice(index + 1)
          .filter(
            (other) =>
              Math.abs(other.baseline - text.baseline) < 1 &&
              other.left < text.right - 0.5 &&
              text.left < other.right - 0.5,
          )
          .map((other) => `${text.value} over ${other.value}`),
      );
      return texts
        .filter((text) => text.left < -0.5 || text.right > 360.5)
        .map((text) => text.value)
        .concat(
          [...svg.matchAll(/<rect [^>]*width="(-[\d.]+)"/g)].map(
            () => "negative bar",
          ),
          collisions,
        );
    };
    const long = {
      ...workout,
      finishedAt: "2026-12-08T08:05:00.000Z",
      exercises: [
        {
          prescription: {
            id: "custom-row",
            name: "One-arm row",
            sets: 3,
            min: 6,
            max: 10,
            mode: "reps" as const,
            side: true,
            rest: 60,
            load: "dumbbell" as const,
          },
          sets: [
            { ...set(10, 32.5), right: 6 },
            { ...set(10, 32.5), right: 8 },
          ],
        },
        {
          prescription: {
            id: "custom-squat",
            name: "Back squat",
            sets: 5,
            min: 5,
            max: 5,
            mode: "reps" as const,
            side: false,
            rest: 120,
            load: "barbell" as const,
          },
          sets: Array.from({ length: 5 }, () => set(20, 100)),
        },
      ],
    };
    const workoutContent = workoutShareContent(long, "kg");
    for (const template of workoutShareTemplates)
      expect(
        overflow(
          shareCardSvg({
            template,
            content: workoutContent,
            fields: defaultWorkoutShareFields,
          }),
        ),
      ).toEqual([]);
    const ultra = runShareContent({
      name: "Fifty miles",
      run: { ...run, distanceKm: 80.5, minutes: 600 },
      details: {
        ...details,
        movingSeconds: 36000,
        splits: Array.from({ length: 80 }, (_, index) => ({
          seconds: 420 + (index % 9) * 5,
          metres: 1000,
        })),
      },
      hasRoute: true,
    });
    for (const template of runShareTemplates)
      expect(
        overflow(
          shareCardSvg({
            template,
            content: ultra,
            fields: { ...defaultRunShareFields, splits: true },
            routeImage: "data:image/png;base64,AA==",
          }),
        ),
      ).toEqual([]);
  });

  test("offers Weights on Lift sticker only when an exercise it lists has one", () => {
    const unweighted = workout.exercises[1]!;
    const content = workoutShareContent(
      {
        ...workout,
        exercises: [
          unweighted,
          unweighted,
          unweighted,
          unweighted,
          workout.exercises[0]!,
        ],
      },
      "kg",
    );
    expect(shareFieldsFor(content, "liftSticker")).not.toContain("weights");
    expect(shareFieldsFor(content, "sessionCard")).toContain("weights");
  });
});
