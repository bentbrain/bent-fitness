import { useEffect, useMemo, useRef } from "react";
import { Animated, PanResponder, Pressable, View, useWindowDimensions } from "react-native";
import type {
  AccessibilityActionEvent,
  AccessibilityActionInfo,
  GestureResponderHandlers,
  PanResponderGestureState,
} from "react-native";
import { haptic } from "./haptics";
import { dragPosition, releaseVelocity, settleDetent } from "./sheetMotion";

/** A drag starts once the finger has moved this far, mostly up or down. */
const dragSlop = 6;

/**
 * Inside a scroll view that sits at its top, a downward drag starts sooner,
 * so the sheet claims it before the scroll view starts to bounce.
 */
const contentDragSlop = 4;

/** Close to critically damped, like a UIKit sheet settling. */
const spring = { damping: 26, stiffness: 300, mass: 1 } as const;

function vertical(gesture: PanResponderGestureState, slop: number) {
  return Math.abs(gesture.dy) > slop && Math.abs(gesture.dy) > Math.abs(gesture.dx);
}

/**
 * Drives a sheet that a finger can drag between detents. `positions` lists
 * each detent as the distance the sheet sits below its fully raised place,
 * raised first, and `index` is the detent the sheet is at. Dragging follows
 * the finger, rubber-bands past the first and the last detent, and
 * on release settles by position and speed through `onChange`, with a
 * selection haptic when the detent changes. With Reduce Motion the sheet
 * moves to its detent at once.
 *
 * Put `grabberHandlers` on the grabber and `contentHandlers` on the
 * content. `claimContent` says whether a vertical drag on the content moves
 * the sheet, so a scroll view hands over only once it is at its top.
 */
export function useSheetDrag({
  positions,
  index,
  motion,
  onChange,
  claimContent,
}: {
  positions: readonly number[];
  index: number;
  motion: boolean;
  onChange: (next: number) => void;
  claimContent: (gesture: PanResponderGestureState) => boolean;
}) {
  const { height } = useWindowDimensions();
  const target = positions[index] ?? 0;
  const position = useRef(new Animated.Value(target)).current;
  // Where the sheet is heading or was dragged to.
  const settled = useRef(target);
  const dragged = useRef(target);
  // The finger's drag: whether one holds the sheet, where the sheet was when
  // it took hold (null until a stopped spring reports it), the latest
  // distance and when the finger last moved.
  const drag = useRef({ active: false, gesture: 0, start: null as number | null, dy: 0, movedAt: 0 });

  const latest = useRef({ positions, index, motion, onChange, claimContent, height });
  useEffect(() => {
    latest.current = { positions, index, motion, onChange, claimContent, height };
  });

  // Follow the detent when it changes. When only its measured position
  // changes, move at once, so a sheet laid out again doesn't slide.
  const shownIndex = useRef(index);
  useEffect(() => {
    const changed = shownIndex.current !== index;
    shownIndex.current = index;
    if (drag.current.active || settled.current === target) return;
    moveTo(position, settled, target, 0, changed && latest.current.motion);
  }, [position, target, index]);

  const responders = useMemo(() => {
    const follow = () => {
      const { start: origin, dy } = drag.current;
      if (origin === null) return;
      const detents = latest.current.positions;
      dragged.current = dragPosition(origin, dy, detents[0] ?? 0, detents.at(-1) ?? 0, latest.current.height);
      position.setValue(dragged.current);
    };
    const restore = () => {
      drag.current.active = false;
      const { positions: all, index: from, motion: moving } = latest.current;
      moveTo(position, settled, all[from] ?? 0, 0, moving);
    };
    const create = (claim: (gesture: PanResponderGestureState) => boolean, slop: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gesture) => vertical(gesture, slop) && claim(gesture),
        onPanResponderGrant: () => {
          const gestureId = drag.current.gesture + 1;
          drag.current = { active: true, gesture: gestureId, start: null, dy: 0, movedAt: Date.now() };
          dragged.current = settled.current;
          // A running spring reports where it stopped a moment later; the
          // sheet stays put until then, so it never jumps ahead of the finger.
          position.stopAnimation((value) => {
            if (drag.current.gesture !== gestureId || !drag.current.active) return;
            drag.current.start = value;
            follow();
          });
        },
        onPanResponderMove: (_, gesture) => {
          drag.current.dy = gesture.dy;
          drag.current.movedAt = Date.now();
          follow();
        },
        onPanResponderRelease: (_, gesture) => {
          drag.current.active = false;
          const { positions: detents, index: from, onChange: change, motion: moving } = latest.current;
          const velocity = releaseVelocity(gesture.vy, Date.now() - drag.current.movedAt);
          const next = settleDetent(detents, from, dragged.current, velocity);
          moveTo(position, settled, detents[next] ?? 0, velocity, moving);
          if (next !== from) {
            haptic("selection");
            change(next);
          }
        },
        // Another view kept or took the touch: go back to the detent.
        onPanResponderReject: restore,
        onPanResponderTerminate: restore,
        onPanResponderTerminationRequest: () => false,
      });
    return {
      grabber: create(() => true, dragSlop).panHandlers,
      content: create((gesture) => latest.current.claimContent(gesture), contentDragSlop).panHandlers,
    };
  }, [position]);

  return {
    /** How far the sheet sits below its fully raised place. */
    position,
    grabberHandlers: responders.grabber,
    contentHandlers: responders.content,
  };
}

/** Moves the sheet to `value`, carrying the finger's speed into the spring. */
function moveTo(
  position: Animated.Value,
  settled: { current: number },
  value: number,
  velocity: number,
  motion: boolean,
) {
  settled.current = value;
  if (!motion) {
    position.setValue(value);
    return;
  }
  // A spring's velocity is in points per second; a drag reports points per millisecond.
  Animated.spring(position, { toValue: value, velocity: velocity * 1000, ...spring, useNativeDriver: true }).start();
}

type GrabberAction = { name: string; label: string; run: () => void };

/**
 * The sheet's grabber. A tap runs `onPress`, a drag moves the sheet, and
 * VoiceOver reads it as a button with its label and offers `actions`,
 * such as Expand, Collapse and Close.
 */
export function SheetGrabber({
  handlers,
  label,
  expanded,
  actions,
  onPress,
  testID,
}: {
  handlers: GestureResponderHandlers;
  label: string;
  expanded: boolean;
  actions: GrabberAction[];
  onPress: () => void;
  testID?: string;
}) {
  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === "activate") return onPress();
    actions.find(({ name }) => name === event.nativeEvent.actionName)?.run();
  };
  const accessibilityActions: AccessibilityActionInfo[] = [
    { name: "activate" },
    ...actions.map(({ name, label: actionLabel }) => ({ name, label: actionLabel })),
  ];
  return (
    <View {...handlers}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded }}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
        hitSlop={{ top: 8, bottom: 4 }}
        className="items-center pt-2 pb-2"
        testID={testID}
      >
        <View className="h-1 w-9 rounded-full bg-border-strong" />
      </Pressable>
    </View>
  );
}
