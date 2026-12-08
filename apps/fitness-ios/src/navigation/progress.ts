import type { NavigationAction } from "@react-navigation/native";
import type { StackParams } from "./hooks";

type ProgressScreen = "History" | "Progress" | "RunResults";

type ParentNavigation = {
  getParent(): ParentNavigation | undefined;
  getState(): { routes: readonly { name: string; state?: { key?: string } }[] } | undefined;
};

/** The parts of a screen's navigation that opening Progress uses. */
export type ProgressNavigation = {
  getParent(): ParentNavigation | undefined;
  dispatch(action: NavigationAction): void;
};

/** A tab's stack, once the tab has opened. */
export function tabStack(navigation: ProgressNavigation, name: "ProgressTab" | "WeekTab") {
  for (let parent = navigation.getParent(); parent; parent = parent.getParent()) {
    const tab = parent.getState()?.routes.find((route) => route.name === name);
    if (tab) return tab.state?.key;
  }
  return undefined;
}

/**
 * Opens History, Progress or a run's results from another tab, going back to it when it's
 * already open. Once the Progress tab has opened, the Progress stack handles
 * the action itself, so a screen above with unsaved changes, such as a
 * correction, asks before it closes.
 */
export function openInProgress<Screen extends ProgressScreen>(
  navigation: ProgressNavigation,
  screen: Screen,
  params?: StackParams<"ProgressTab">[Screen],
) {
  const stack = tabStack(navigation, "ProgressTab");
  if (!stack) {
    // Nothing in Progress can be lost before the tab first opens.
    navigation.dispatch({
      type: "NAVIGATE",
      payload: { name: "ProgressTab", params: { screen, params, initial: false } },
    });
    return;
  }
  // Show the tab first, so a prompt to discard changes appears over them.
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "ProgressTab" } });
  navigation.dispatch({ type: "NAVIGATE", payload: { name: screen, params, pop: true }, target: stack });
}
