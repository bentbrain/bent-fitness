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
  // Where and when the finger touched down, by the touch clock.
  const touchDown = useRef({ y: 0, at: 0 });
  // The finger's drag: whether one holds the sheet, where the sheet was
  // when it took hold, how far the finger had moved by then, its speed at
  // that point, whether it has moved since, and when it last moved.
  const drag = useRef({ active: false, start: target, lead: 0, leadVelocity: 0, moved: false, movedAt: 0 });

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

  const responders = useMemo(
    () => sheetResponders({ position, settled, dragged, touchDown, drag, latest }),
    [position],
  );

  return {
    /** How far the sheet sits below its fully raised place. */
    position,
    grabberHandlers: responders.grabber,
    contentHandlers: responders.content,
  };
}

type Ref<T> = { current: T };

/** What the sheet's responders read and update; the hook keeps each in a ref. */
type SheetDragState = {
  position: Animated.Value;
  settled: Ref<number>;
  dragged: Ref<number>;
  touchDown: Ref<{ y: number; at: number }>;
  drag: Ref<{ active: boolean; start: number; lead: number; leadVelocity: number; moved: boolean; movedAt: number }>;
  latest: Ref<{
    positions: readonly number[];
    index: number;
    motion: boolean;
    onChange: (next: number) => void;
    claimContent: (gesture: PanResponderGestureState) => boolean;
    height: number;
  }>;
};

/** The grabber's and the content's pan handlers for `useSheetDrag`. */
export function sheetResponders({ position, settled, dragged, touchDown, drag, latest }: SheetDragState) {
  // Moves the sheet with the finger: the distance before the grant plus `dy` since.
  const follow = (dy: number) => {
    const detents = latest.current.positions;
    dragged.current = dragPosition(
      drag.current.start,
      drag.current.lead + dy,
      detents[0] ?? 0,
      detents.at(-1) ?? 0,
      latest.current.height,
    );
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
      // Remember the touch-down. A drag starts only once the finger has
      // moved past the slop, and PanResponder measures from that point.
      onStartShouldSetPanResponderCapture: (event) => {
        touchDown.current = { y: event.nativeEvent.pageY, at: event.nativeEvent.timestamp };
        return false;
      },
      onMoveShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponderCapture: (_, gesture) => vertical(gesture, slop) && claim(gesture),
      onPanResponderGrant: (event) => {
        const { pageY, timestamp } = event.nativeEvent;
        const lead = pageY - touchDown.current.y;
        drag.current = {
          active: true,
          start: settled.current,
          lead,
          leadVelocity: lead / Math.max(1, timestamp - touchDown.current.at),
          moved: false,
          movedAt: timestamp,
        };
        // The spring runs in JavaScript, so a moving sheet stops where it is now.
        position.stopAnimation((value) => {
          drag.current.start = value;
        });
        // Catch up with the finger, which has already moved past the slop.
        follow(0);
      },
      onPanResponderMove: (event, gesture) => {
        drag.current.moved = true;
        drag.current.movedAt = event.nativeEvent.timestamp;
        follow(gesture.dy);
      },
      onPanResponderRelease: (event, gesture) => {
        drag.current.active = false;
        const { positions: detents, index: from, onChange: change, motion: moving } = latest.current;
        // PanResponder's speed starts with the first move after the grant;
        // a flick that lifts before then keeps its speed from touch-down.
        const speed = drag.current.moved ? gesture.vy : drag.current.leadVelocity;
        const velocity = releaseVelocity(speed, event.nativeEvent.timestamp - drag.current.movedAt);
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
  // A spring's velocity is in points per second; a drag reports points per
  // millisecond. The finger already moves the sheet from JavaScript, and a
  // JavaScript spring stops at once where it is when a finger takes hold.
  Animated.spring(position, { toValue: value, velocity: velocity * 1000, ...spring, useNativeDriver: false }).start();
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
