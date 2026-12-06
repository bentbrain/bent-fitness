import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { useNavigationState, useRoute } from "@react-navigation/native";
import { useLayoutEffect, useRef } from "react";
import { Pressable, View } from "react-native";
import { useTabNavigation } from "../../../navigation/hooks";
import { SessionSwatch } from "../../../ui/SessionSwatch";
import { Symbol } from "../../../ui/Symbol";
import { AppText } from "../../../ui/Text";
import { haptic } from "../../../ui/haptics";

/** "‹ Week": back to the week, from the workout or the plan it opened from. */
function WeekButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Week"
      hitSlop={8}
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-1 px-1 active:opacity-60"
      testID="workout-week"
    >
      <Symbol name="chevron.left" size={17} weight="semibold" tintColorClassName="accent-foreground" />
      <AppText weight="medium" maxFontSizeMultiplier={1.4}>
        Week
      </AppText>
    </Pressable>
  );
}

/**
 * The workout takes over the screen: no tab bar while it is the Week tab's
 * top screen, and "‹ Week" in place of the back button. The tab bar returns
 * when another screen opens on top of it in the tab, such as Week from a
 * reminder, and when the workout closes. A sheet over the whole app leaves
 * it hidden.
 */
export function useWorkoutTakeover() {
  const navigation = useTabNavigation<"WeekTab">();
  const route = useRoute();
  const onTop = useNavigationState((state) => state.routes[state.index]?.key === route.key);
  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackVisible: false,
      headerLeft: () => <WeekButton onPress={() => navigation.popToTop()} />,
    });
  }, [navigation]);
  useLayoutEffect(() => {
    const tabs = navigation.getParent();
    tabs?.setOptions({ tabBarStyle: { display: onTop ? "none" : "flex" } });
    return () => tabs?.setOptions({ tabBarStyle: { display: "flex" } });
  }, [navigation, onTop]);
}

/** The session's colour and the workout's name, as the header's title. */
function WorkoutTitle({ name, kind }: { name: string; kind: SessionKind }) {
  return (
    <View className="flex-row items-center gap-2" accessible accessibilityRole="header" accessibilityLabel={name}>
      <SessionSwatch kind={kind} size="sm" />
      <AppText weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.4} className="shrink text-[17px]">
        {name}
      </AppText>
    </View>
  );
}

function FinishButton({ enabled, onPress }: { enabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Finish workout"
      accessibilityHint={enabled ? undefined : "Mark each set Done or Skipped to finish."}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      hitSlop={8}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className="min-h-11 justify-center px-1 active:opacity-60"
      testID="finish-workout"
    >
      <AppText weight="semibold" tone={enabled ? "default" : "muted"} maxFontSizeMultiplier={1.4}>
        Finish
      </AppText>
    </Pressable>
  );
}

/**
 * The header of a workout in progress: the session's colour and name, and
 * Finish once every set is marked Done or Skipped.
 */
export function useWorkoutHeader({
  name,
  kind,
  canFinish,
  onFinish,
}: {
  name: string;
  kind: SessionKind;
  canFinish: boolean;
  onFinish: () => void;
}) {
  const navigation = useTabNavigation<"WeekTab">();
  const finish = useRef(onFinish);
  useLayoutEffect(() => {
    finish.current = onFinish;
  });
  useLayoutEffect(() => {
    navigation.setOptions({
      title: name,
      headerTitle: () => <WorkoutTitle name={name} kind={kind} />,
      headerRight: () => <FinishButton enabled={canFinish} onPress={() => finish.current()} />,
    });
    // A workout finished or removed while open keeps its route for the
    // finished or unavailable screen, which has no Finish.
    return () => navigation.setOptions({ title: "Workout", headerTitle: undefined, headerRight: undefined });
  }, [navigation, name, kind, canFinish]);
}
