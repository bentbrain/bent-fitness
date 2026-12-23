import { describe, expect, test } from "bun:test";
import type { NavigationAction } from "@react-navigation/native";
import { openInProgress } from "../src/navigation/progress";
import { openNewRun } from "../src/navigation/run";
import { openTab, openWorkout } from "../src/navigation/tabs";

type Route = { name: string; state?: { key?: string } };

/** A screen in the Search tab's stack, under the tabs and the root stack. */
function searchScreen(progressTab: Route) {
  const dispatched: NavigationAction[] = [];
  const root = { getParent: () => undefined, getState: () => ({ routes: [{ name: "Tabs" }] }) };
  const tabs = {
    getParent: () => root,
    getState: () => ({ routes: [{ name: "WeekTab", state: { key: "week-stack" } }, progressTab] }),
  };
  return {
    dispatched,
    navigation: { getParent: () => tabs, dispatch: (action: NavigationAction) => dispatched.push(action) },
  };
}

describe("opening Progress from another tab", () => {
  test("the open Progress stack handles it, so a correction with changes asks before it closes", () => {
    const { navigation, dispatched } = searchScreen({ name: "ProgressTab", state: { key: "progress-stack" } });
    const params = { recordId: "record-1", focusRequest: "request-1" };
    openInProgress(navigation, "History", params);
    // Params naming a screen inside ProgressTab would replace its stack without the
    // prompt, so the tab only gains focus and its stack receives the action.
    expect(dispatched).toEqual([
      { type: "NAVIGATE", payload: { name: "ProgressTab" } },
      { type: "NAVIGATE", payload: { name: "History", params, pop: true }, target: "progress-stack" },
    ]);
  });

  test("opens Progress on a requested tab the same way", () => {
    const { navigation, dispatched } = searchScreen({ name: "ProgressTab", state: { key: "progress-stack" } });
    openInProgress(navigation, "Progress", { tab: "overview", tabRequest: "request-2" });
    expect(dispatched.at(-1)).toEqual({
      type: "NAVIGATE",
      payload: { name: "Progress", params: { tab: "overview", tabRequest: "request-2" }, pop: true },
      target: "progress-stack",
    });
  });

  test("before the Progress tab first opens, it opens with History above Progress", () => {
    const { navigation, dispatched } = searchScreen({ name: "ProgressTab" });
    openInProgress(navigation, "History");
    expect(dispatched).toEqual([
      {
        type: "NAVIGATE",
        payload: { name: "ProgressTab", params: { screen: "History", params: undefined, initial: false } },
      },
    ]);
  });
});

describe("opening a new Run form from Search", () => {
  test("pushes a new form onto the open Week stack, so a Run form already open there is never reused", () => {
    const { navigation, dispatched } = searchScreen({ name: "ProgressTab" });
    openNewRun(navigation, { date: "2026-12-05", sessionId: "session-1" });
    openNewRun(navigation, { date: "2026-12-02" });
    // Navigating would update the params of a Run form on top of the stack and keep its fields.
    expect(dispatched).toEqual([
      { type: "NAVIGATE", payload: { name: "WeekTab" } },
      {
        type: "PUSH",
        payload: { name: "Run", params: { date: "2026-12-05", sessionId: "session-1" } },
        target: "week-stack",
      },
      { type: "NAVIGATE", payload: { name: "WeekTab" } },
      { type: "PUSH", payload: { name: "Run", params: { date: "2026-12-02" } }, target: "week-stack" },
    ]);
  });
});

describe("opening a workout from its finish reminder", () => {
  function open(week: { name: string; state?: { key: string; routes: { name: string }[] } }) {
    const dispatched: NavigationAction[] = [];
    openWorkout(
      {
        dispatch: (action) => dispatched.push(action),
        getRootState: () => ({ routes: [{ name: "Tabs", state: { routes: [week] } }] }),
      },
      "w1",
    );
    return dispatched;
  }

  test("goes back to the workout when the Week tab has it open", () => {
    const week = { name: "WeekTab", state: { key: "week-stack", routes: [{ name: "Week" }, { name: "Workout" }] } };
    expect(open(week)).toEqual([
      { type: "NAVIGATE", payload: { name: "Tabs", params: { screen: "WeekTab" }, pop: true } },
      {
        type: "NAVIGATE",
        payload: { name: "Workout", params: { workoutId: "w1" }, pop: true },
        target: "week-stack",
      },
    ]);
  });

  test("opens above Week when the tab hasn't opened yet", () => {
    expect(open({ name: "WeekTab" })).toEqual([
      {
        type: "NAVIGATE",
        payload: {
          name: "Tabs",
          params: { screen: "WeekTab", params: { screen: "Workout", params: { workoutId: "w1" }, initial: false } },
          pop: true,
        },
      },
    ]);
  });
});

describe("opening a tab from a reminder, a widget link or the Health step", () => {
  type Tab = { name: string; state?: { key: string; routes: { name: string }[] } };
  // The tabs as the app opens: Week has opened and Food hasn't yet.
  const fresh: Tab[] = [
    { name: "WeekTab", state: { key: "week-stack", routes: [{ name: "Week" }] } },
    { name: "FoodTab" },
  ];

  function open(destination: Parameters<typeof openTab>[1], tabs: Tab[] = [{ name: "WeekTab" }, { name: "FoodTab" }]) {
    const dispatched: NavigationAction[] = [];
    openTab(
      {
        dispatch: (action) => dispatched.push(action),
        getRootState: () => ({ routes: [{ name: "Tabs", state: { routes: tabs } }, { name: "ExerciseGuide" }] }),
      },
      destination,
    );
    return dispatched;
  }

  test("an opened Week tab goes back to its Week screen instead of pushing a second one", () => {
    // A workout pushed above Week asks before it closes only when typed values
    // remain that are neither saved to the account nor kept on the iPhone.
    const week: Tab = {
      name: "WeekTab",
      state: { key: "week-stack", routes: [{ name: "Week" }, { name: "Workout" }] },
    };
    expect(open("week", [week, { name: "FoodTab" }])).toEqual([
      { type: "NAVIGATE", payload: { name: "Tabs", params: { screen: "WeekTab" }, pop: true } },
      { type: "NAVIGATE", payload: { name: "Week", pop: true }, target: "week-stack" },
    ]);
  });

  test("with a second tabs route above a root sheet, the link uses the topmost one's stack", () => {
    // The exercise guide's Open in Exercises adds a tabs route above the guide.
    const dispatched: NavigationAction[] = [];
    const week = (key: string): Tab => ({ name: "WeekTab", state: { key, routes: [{ name: "Week" }] } });
    openTab(
      {
        dispatch: (action) => dispatched.push(action),
        getRootState: () => ({
          routes: [
            { name: "Tabs", state: { routes: [week("week-stack-1")] } },
            { name: "ExerciseGuide" },
            { name: "Tabs", state: { routes: [week("week-stack-2")] } },
          ],
        }),
      },
      "week",
    );
    expect(dispatched.at(-1)).toMatchObject({ target: "week-stack-2" });
  });

  test("an opened Food tab goes back to its Food screen the same way", () => {
    const food: Tab = {
      name: "FoodTab",
      state: { key: "food-stack", routes: [{ name: "Food" }, { name: "FoodSavedMeals" }] },
    };
    expect(open("food", [fresh[0]!, food]).at(-1)).toEqual({
      type: "NAVIGATE",
      payload: { name: "Food", pop: true },
      target: "food-stack",
    });
  });

  // `pop` returns to the existing tabs route and closes a root sheet above it,
  // such as the date card's calendar, where a plain navigate adds a second tabs route.
  test("before the Week tab opens, a reminder opens it in the existing tabs", () => {
    expect(open("week")).toEqual([
      {
        type: "NAVIGATE",
        payload: { name: "Tabs", params: { screen: "WeekTab", params: { screen: "Week" } }, pop: true },
      },
    ]);
  });

  test("before the Food tab opens, a widget link opens it at Food in the existing tabs", () => {
    expect(open("food", fresh)).toEqual([
      {
        type: "NAVIGATE",
        payload: { name: "Tabs", params: { screen: "FoodTab", params: { screen: "Food" } }, pop: true },
      },
    ]);
  });

  test("each link sends new params, so a second link to the same tab opens it again", () => {
    // React Navigation opens a nested screen only for params it hasn't handled, by object.
    const params = (value: unknown) =>
      typeof value === "object" && value !== null && "params" in value ? value.params : undefined;
    const [first] = open("week");
    const [second] = open("week");
    expect(second).toEqual(first);
    expect(params(second?.payload)).not.toBe(params(first?.payload));
    expect(params(params(second?.payload))).not.toBe(params(params(first?.payload)));
  });

  test("a waiting Health step opens above Week in the existing tabs", () => {
    expect(open("health", fresh)).toEqual([
      {
        type: "NAVIGATE",
        payload: {
          name: "Tabs",
          params: { screen: "WeekTab", params: { screen: "HealthSync", initial: false } },
          pop: true,
        },
      },
    ]);
  });
});
