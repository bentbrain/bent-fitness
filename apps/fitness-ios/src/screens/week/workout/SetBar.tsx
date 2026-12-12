import type { Workout } from "@bent/fitness-contracts/domain";
import { useRef } from "react";
import { Animated, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../../../ui/Button";
import { Symbol } from "../../../ui/Symbol";
import { AppText } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";
import { useMotionAllowed } from "../../../ui/motion";
import { cn } from "../../../ui/utils";
import { markChange } from "./session";
import type { SetEntry, SetPlace } from "./session";

/** Done presses to 96% while held, and stays still with Reduce Motion. */
function usePress() {
  const motion = useMotionAllowed();
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) => {
    if (!motion) return;
    Animated.spring(scale, { toValue: value, damping: 18, stiffness: 400, mass: 1, useNativeDriver: true }).start();
  };
  return { scale, pressIn: () => to(0.96), pressOut: () => to(1) };
}

/**
 * The bar under the workout: Done and Skip for the selected set, the next
 * to handle unless another is chosen. On a set already marked, its button
 * shows the mark and a second tap clears it. Once every set is handled, the
 * bar finishes the workout. After a Done or Skip, Undo puts it back.
 */
export function SetBar({
  workout,
  selected,
  act,
  undo,
  canFinish,
  onFinish,
}: {
  workout: Workout;
  selected: SetPlace | undefined;
  act: (place: SetPlace, change: Partial<SetEntry>) => boolean;
  /** Undo for the last Done or Skip, while it still applies. */
  undo?: { label: string; onUndo: () => boolean };
  canFinish: boolean;
  onFinish: () => void;
}) {
  const insets = useSafeAreaInsets();
  const press = usePress();
  const exercise = selected ? workout.exercises[selected.exerciseIndex] : undefined;
  const set = selected ? exercise?.sets[selected.setIndex] : undefined;
  const undoButton = undo ? (
    <Pressable
      testID="workout-undo"
      accessibilityRole="button"
      accessibilityLabel={undo.label}
      onPress={() => haptic(undo.onUndo() ? "selection" : "error")}
      className="min-h-14 flex-row items-center justify-center gap-1.5 rounded-card border border-border bg-card px-4 border-continuous active:opacity-70"
    >
      <Symbol name="arrow.uturn.backward" size={15} weight="semibold" tintColorClassName="accent-foreground" />
      <AppText weight="semibold" maxFontSizeMultiplier={1.6}>
        Undo
      </AppText>
    </Pressable>
  ) : null;
  return (
    <View
      className="flex-row gap-2 border-t border-separator bg-screen px-4 pt-3"
      // eslint-disable-next-line no-restricted-syntax -- the bar sits above the home indicator, whose height iOS reports at runtime.
      style={{ paddingBottom: Math.max(insets.bottom, 12) }}
      testID="workout-set-bar"
    >
      {selected && exercise && set ? (
        <>
          <Animated.View
            className="flex-1"
            // eslint-disable-next-line no-restricted-syntax -- the press is an animated value.
            style={{ transform: [{ scale: press.scale }] }}
          >
            <Pressable
              testID={`set-${selected.exerciseIndex}-${selected.setIndex}-done`}
              accessibilityRole="button"
              accessibilityLabel={`${exercise.prescription.name} set ${selected.setIndex + 1} ${set.done ? "completed" : "complete"}`}
              accessibilityState={{ selected: set.done }}
              onPressIn={press.pressIn}
              onPressOut={press.pressOut}
              onPress={() => {
                if (act(selected, markChange(set, "done"))) haptic(set.done ? "selection" : "light");
                else haptic("error");
              }}
              className={cn(
                "min-h-14 flex-row items-center justify-center gap-2 rounded-card px-4 border-continuous",
                set.done ? "bg-done" : "bg-volt",
              )}
            >
              {set.done ? (
                <Symbol name="checkmark" size={17} weight="bold" tintColorClassName="accent-on-done" />
              ) : null}
              <AppText
                weight="bold"
                tone={set.done ? "onDone" : "onVolt"}
                maxFontSizeMultiplier={1.6}
                className="text-[18px]"
              >
                Done
              </AppText>
            </Pressable>
          </Animated.View>
          <Pressable
            testID={`set-${selected.exerciseIndex}-${selected.setIndex}-skip`}
            accessibilityRole="button"
            accessibilityLabel={`${exercise.prescription.name} set ${selected.setIndex + 1} ${set.skipped ? "skipped" : "skip"}`}
            accessibilityState={{ selected: set.skipped }}
            onPress={() => {
              if (act(selected, markChange(set, "skipped"))) haptic("selection");
              else haptic("error");
            }}
            className={cn(
              "min-h-14 items-center justify-center rounded-card border px-5 border-continuous active:opacity-70",
              set.skipped ? "border-border-strong bg-card-alt" : "border-border bg-card",
            )}
          >
            <AppText weight="semibold" maxFontSizeMultiplier={1.6}>
              {set.skipped ? "Skipped" : "Skip"}
            </AppText>
          </Pressable>
          {undoButton}
        </>
      ) : (
        <>
          <Button
            label="Finish workout"
            icon="flag.checkered"
            fullWidth
            className="flex-1"
            disabled={!canFinish}
            testID="finish-workout-bar"
            onPress={onFinish}
          />
          {undoButton}
        </>
      )}
    </View>
  );
}
