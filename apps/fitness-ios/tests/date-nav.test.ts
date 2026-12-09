import { describe, expect, test } from "bun:test";

const screens = {
  week: "../src/screens/week/WeekScreen.tsx",
  food: "../src/screens/food/FoodScreen.tsx",
  body: "../src/screens/progress/BodyScreen.tsx",
};
const card = "../src/screens/shared/DateNav.tsx";
const source = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

describe("the date card", () => {
  // VoiceOver stays on ‹ or › after a step only while the card stays mounted,
  // so no screen that shows it rebuilds itself for each day.
  test.each(Object.entries(screens))("%s keeps the card mounted when the day changes", async (_, path) => {
    const screen = await source(path);
    expect(screen).toContain("<DateNav ");
    expect(screen).not.toMatch(/key=\{(date|day)\}/);
  });

  test("Bodyweight starts a fresh form for each chosen day without rebuilding the screen", async () => {
    const screen = await source(screens.body);
    const reset = screen.slice(screen.indexOf('if (change === "chosen") {'));
    for (const call of [
      "setFormDate(date)",
      'setWeight("")',
      'setError("")',
      'setSaved("")',
      "setShowAll(false)",
      "setEditing(undefined)",
    ])
      expect(reset.slice(0, reset.indexOf("}"))).toContain(call);
    // A new today keeps what is typed, and moves only an empty form's date.
    expect(screen).toContain('if (change !== "none") setFormDay({ selected, date });');
    expect(screen).toContain(
      'if (change === "today" && weight === "" && formDate === formDay.date) setFormDate(date);',
    );
  });

  // A React Native modal can't present while Week's day sheet is up, so the
  // calendar is a sheet on the root stack, which opens over it.
  test("the calendar opens as a root sheet", async () => {
    const [nav, root] = await Promise.all([source(card), source("../src/screens/root/index.tsx")]);
    expect(nav).not.toMatch(/\bModal\b/);
    expect(nav).toContain('navigation.navigate("DateCalendar", { screen })');
    expect(root).toContain(
      "DateCalendar: { screen: DateCalendar, options: sheetRoute(dateNavCopy.chooseDate, [0.75, 1]) }",
    );
  });

  // A form sheet lays out its first child's scroll view: a heading above it
  // overlapped the calendar, and on an iPhone with its status bar in the
  // corner the status bar covered Done. The native bar keeps clear of both.
  test("the calendar sheet is one scroll view under the sheet's navigation bar", async () => {
    const nav = await source(card);
    const sheet = nav.slice(nav.indexOf("export function DateCalendar("), nav.indexOf("function CalendarBody("));
    expect(sheet).toContain("headerRight: () => (");
    expect(sheet).toContain('testID="date-sheet-done"');
    const body = nav.slice(nav.indexOf("function CalendarBody("));
    expect(body.slice(body.indexOf("return (")).trimStart()).toMatch(/^return \(\s*<ScrollView\b/);
    expect(body).not.toContain("dateNavCopy.chooseDate");
  });

  test("a day chosen in the calendar tells the card that opened it, even the shown day", async () => {
    const nav = await source(card);
    const choose = nav.slice(nav.indexOf("onChoose={(next) => {"));
    const body = choose.slice(0, choose.indexOf("}}"));
    // No check that the day changed: choosing the shown day counts too.
    expect(body).toContain("change(next)");
    expect(body).toContain("for (const chooser of choosers) chooser(screen)");
    expect(body).toContain("navigation.goBack()");
    expect(nav).toContain("if (from === screen) chosen()");
  });

  test("Week shows its closed day sheet after a day is chosen in the calendar", async () => {
    const week = await source(screens.week);
    expect(week).toContain('<DateNav screen="week" onChoose={() => setClosedOn(null)} />');
  });
});
