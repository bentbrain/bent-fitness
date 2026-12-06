import { describe, expect, test } from "bun:test";
import type { NavigationAction } from "@react-navigation/native";
import { openInProgress } from "../src/navigation/progress";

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
