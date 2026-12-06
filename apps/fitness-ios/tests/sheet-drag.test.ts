import { describe, expect, mock, test } from "bun:test";

// A stand-in for React Native: an animated value that holds a number, and
// a PanResponder whose handlers are its config, so the test can call them
// in the order React Native does.
class Value {
  value: number;
  constructor(value: number) {
    this.value = value;
  }
  setValue(value: number) {
    this.value = value;
  }
  stopAnimation(callback?: (value: number) => void) {
    callback?.(this.value);
  }
}
type Config = Record<string, (event: unknown, gesture?: unknown) => unknown>;
void mock.module("react-native", () => ({
  Animated: { Value, spring: () => ({ start: () => undefined }) },
  PanResponder: { create: (config: Config) => ({ panHandlers: config }) },
  Pressable: () => null,
  View: () => null,
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));
const haptics: string[] = [];
void mock.module("../src/ui/haptics", () => ({ haptic: (kind: string) => haptics.push(kind) }));
const { sheetResponders } = await import("../src/ui/SheetDrag");

// Expanded at 0, compact 300 points lower, closed off screen at 420.
const detents = [0, 300, 420];

function sheet(index: number) {
  const changes: number[] = [];
  const position = new Value(detents[index] ?? 0);
  const state = {
    position,
    settled: { current: detents[index] ?? 0 },
    dragged: { current: detents[index] ?? 0 },
    touchDown: { current: { y: 0, at: 0 } },
    drag: { current: { active: false, start: 0, lead: 0, leadVelocity: 0, moved: false, movedAt: 0 } },
    latest: {
      current: {
        positions: detents,
        index,
        motion: false,
        onChange: (next: number) => changes.push(next),
        claimContent: () => true,
        height: 844,
      },
    },
  };
  // @ts-expect-error The stand-in value has only the methods the responders use.
  const handlers = sheetResponders(state).grabber as unknown as Config;
  const at = (pageY: number, timestamp: number) => ({ nativeEvent: { pageY, timestamp } });
  const gesture = (dy: number, vy: number) => ({ dx: 0, dy, vx: 0, vy });
  return {
    changes,
    position,
    /** The finger touches down. */
    down: (pageY: number, timestamp: number) => handlers.onStartShouldSetPanResponderCapture?.(at(pageY, timestamp)),
    /**
     * The finger's first move past the slop. PanResponder offers it to the
     * sheet, then grants the touch with the distance reset to zero, and
     * its first speed is measured from time zero.
     */
    claim: (pageY: number, timestamp: number, dy: number) => {
      const vy = dy / timestamp;
      expect(handlers.onMoveShouldSetPanResponderCapture?.(at(pageY, timestamp), gesture(dy, vy))).toBe(true);
      handlers.onPanResponderGrant?.(at(pageY, timestamp), gesture(0, vy));
    },
    /** A later move, measured from the grant. */
    move: (pageY: number, timestamp: number, dy: number, vy: number) =>
      handlers.onPanResponderMove?.(at(pageY, timestamp), gesture(dy, vy)),
    lift: (pageY: number, timestamp: number, dy: number, vy: number) =>
      handlers.onPanResponderRelease?.(at(pageY, timestamp), gesture(dy, vy)),
  };
}

describe("sheetResponders", () => {
  test("a flick that lifts right after its first move expands the sheet", () => {
    const compact = sheet(1);
    compact.down(500, 1000);
    // 24 points up in 16 ms, lifted 8 ms later.
    compact.claim(476, 1016, -24);
    expect(compact.position.value).toBe(276);
    compact.lift(476, 1024, 0, -24 / 1016);
    expect(compact.changes).toEqual([0]);
    expect(compact.position.value).toBe(0);
    expect(haptics.at(-1)).toBe("selection");
  });

  test("the sheet follows the finger from where it touched down", () => {
    const compact = sheet(1);
    compact.down(500, 1000);
    compact.claim(492, 1016, -8);
    compact.move(462, 1032, -30, -30 / 16);
    expect(compact.position.value).toBe(262);
  });

  test("a short pull held still before lifting springs back", () => {
    const compact = sheet(1);
    compact.down(500, 1000);
    compact.claim(508, 1016, 8);
    compact.move(510, 1032, 2, 2 / 16);
    compact.lift(510, 1300, 2, 2 / 16);
    expect(compact.changes).toEqual([]);
    expect(compact.position.value).toBe(300);
  });

  test("a slow pull that lifts before moving again keeps its slow speed", () => {
    const compact = sheet(1);
    compact.down(500, 1000);
    // 8 points down over 200 ms, lifted 10 ms later.
    compact.claim(508, 1200, 8);
    compact.lift(508, 1210, 0, 8 / 1200);
    expect(compact.changes).toEqual([]);
    expect(compact.position.value).toBe(300);
  });
});
