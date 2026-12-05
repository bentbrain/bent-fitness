import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Whether motion may run. It starts still and moves only once iOS says
 * Reduce Motion is off; a change event wins over the first reading.
 */
export function useMotionAllowed() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduced) => {
      receivedEvent = true;
      setAllowed(!reduced);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (active && !receivedEvent) setAllowed(!reduced);
      },
      () => {},
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return allowed;
}
