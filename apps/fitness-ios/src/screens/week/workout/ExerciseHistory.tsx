import { useState } from "react";
import { Pressable, View } from "react-native";
import { exerciseHistory } from "@bent/fitness-contracts/progress";
import type { Exercise, RecordEntry, Settings } from "@bent/fitness-contracts/domain";
import { Symbol } from "../../../ui/Symbol";
import { AppText } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";
import { cn } from "../../../ui/utils";

const column = "min-w-0 flex-1";

/**
 * Recent sessions under an open exercise in a workout: up to three earlier
 * sessions, newest first, each with its date, best completed set and the
 * change from the session before. Nothing shows before the exercise's
 * first completed session.
 */
export function ExerciseHistory({
  history,
  prescription,
  settings,
  testID,
}: {
  /** Earlier workouts; the workout in progress is left out. */
  history: RecordEntry[];
  prescription: Pick<Exercise, "id" | "mode" | "side" | "load">;
  settings: Pick<Settings, "exerciseLinks" | "units">;
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const { heading, sessions } = exerciseHistory(history, prescription, settings);
  if (!sessions.length) return null;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityHint={open ? "Hides earlier sessions" : "Shows earlier sessions of this exercise"}
        testID={testID}
        onPress={() => {
          haptic("selection");
          setOpen((value) => !value);
        }}
        hitSlop={4}
        className="min-h-11 flex-row items-center gap-1.5 self-start active:opacity-70"
      >
        <Symbol
          name={open ? "chevron.down" : "chevron.right"}
          size={12}
          weight="semibold"
          tintColorClassName="accent-icon"
        />
        <AppText textRole="footnote" weight="semibold" tone="secondary">
          Recent sessions
        </AppText>
      </Pressable>
      {open ? (
        <View>
          <View
            className="flex-row gap-3 pb-1.5"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {["Date", heading, "Change"].map((title) => (
              <AppText
                key={title}
                textRole="caption"
                weight="semibold"
                tone="muted"
                numberOfLines={1}
                className={cn(column, "tracking-wider uppercase")}
              >
                {title}
              </AppText>
            ))}
          </View>
          {sessions.map((session) => (
            <View
              key={session.key}
              accessible
              accessibilityLabel={session.spoken}
              className="flex-row gap-3 border-t border-separator py-1.5"
            >
              <AppText textRole="footnote" tone="muted" className={column}>
                {session.day}
              </AppText>
              <AppText textRole="footnote" weight="semibold" numeric className={column}>
                {session.best}
              </AppText>
              <AppText textRole="footnote" tone="secondary" numeric className={column}>
                {session.change}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
