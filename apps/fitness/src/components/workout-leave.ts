import { useBlocker } from "@tanstack/react-router";
import { confirmLeave } from "./confirm";
import type { WorkoutInputs } from "./workout-inputs";

/**
 * Asks before leaving a workout while typed values are held only in memory,
 * because browser storage couldn't keep them. Valid values are saved to the
 * account first, and the person is asked only when a value is still left
 * that leaving would lose. Closing or reloading the tab uses the browser's
 * own prompt.
 */
export function useLeaveWithTypedValues(inputs: WorkoutInputs) {
  const loses = () => inputs.memoryOnly && inputs.losesOnClose();
  useBlocker({
    // A change to the URL that keeps this workout open, such as its
    // fragment, isn't leaving.
    shouldBlockFn: ({ action, current, next }) =>
      (next.pathname !== current.pathname ||
        JSON.stringify(next.search) !== JSON.stringify(current.search)) &&
      loses() &&
      !confirmLeave(
        "Leave without saving typed values?\n\nSome typed values could not be saved to your account or kept on this device.",
        action,
      ),
    enableBeforeUnload: loses,
  });
}
