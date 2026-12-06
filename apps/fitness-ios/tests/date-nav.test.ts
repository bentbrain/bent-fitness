import { describe, expect, test } from "bun:test";

const screens = {
  week: "../src/screens/week/WeekScreen.tsx",
  food: "../src/screens/food/FoodScreen.tsx",
  body: "../src/screens/progress/BodyScreen.tsx",
};
const source = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

describe("the date card", () => {
  // VoiceOver stays on ‹ or › after a step only while the card stays mounted,
  // so no screen that shows it rebuilds itself for each day.
  test.each(Object.entries(screens))("%s keeps the card mounted when the day changes", async (_, path) => {
    const screen = await source(path);
    expect(screen).toContain("<DateNav ");
    expect(screen).not.toMatch(/key=\{(date|day)\}/);
  });

  test("Bodyweight starts a fresh form for each day without rebuilding the screen", async () => {
    const screen = await source(screens.body);
    const reset = screen.slice(screen.indexOf("if (formDay !== date) {"));
    for (const call of [
      "setFormDay(date)",
      "setFormDate(date)",
      'setWeight("")',
      'setError("")',
      'setSaved("")',
      "setShowAll(false)",
      "setEditing(undefined)",
    ])
      expect(reset.slice(0, reset.indexOf("}"))).toContain(call);
  });
});
