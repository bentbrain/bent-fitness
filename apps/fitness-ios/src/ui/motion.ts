import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
import { createMotionSetting } from "../logic/reduce-motion";

const setting = createMotionSetting({
  read: () => AccessibilityInfo.isReduceMotionEnabled(),
  watch: (listener) => {
    AccessibilityInfo.addEventListener("reduceMotionChanged", listener);
  },
});

/**
 * Whether motion may run. The app reads Reduce Motion once and shares it:
 * everything starts still until iOS says Reduce Motion is off.
 */
export function useMotionAllowed() {
  return useSyncExternalStore(setting.subscribe, setting.allowed);
}
