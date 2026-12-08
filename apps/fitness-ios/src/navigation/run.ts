import type { StackParams } from "./hooks";
import { tabStack } from "./progress";
import type { ProgressNavigation } from "./progress";

/**
 * Opens a new Run form in the Week tab from another tab. Once the Week tab
 * has opened, the form is pushed onto its stack, so a Run form already open
 * there, for another run or with its plan editor showing, stays as it was
 * under the new one.
 */
export function openNewRun(navigation: ProgressNavigation, params: StackParams<"WeekTab">["Run"]) {
  const stack = tabStack(navigation, "WeekTab");
  if (!stack) {
    navigation.dispatch({
      type: "NAVIGATE",
      payload: { name: "WeekTab", params: { screen: "Run", params, initial: false } },
    });
    return;
  }
  navigation.dispatch({ type: "NAVIGATE", payload: { name: "WeekTab" } });
  navigation.dispatch({ type: "PUSH", payload: { name: "Run", params }, target: stack });
}
