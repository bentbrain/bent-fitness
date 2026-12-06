import { appearanceCopy, themeChoices } from "@bent/fitness-contracts/appearance";
import type { ThemePreference } from "@bent/fitness-contracts/appearance";
import { Pressable, View } from "react-native";
import { ScopedTheme } from "uniwind";
import { haptic } from "../../ui/haptics";
import { AppText } from "../../ui/Text";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";

/** A small screen in one theme: a title bar and a volt button on its page colour. */
function Preview({ theme }: { theme: "light" | "dark" }) {
  return (
    <ScopedTheme theme={theme}>
      <View className="flex-1 gap-1.5 bg-screen p-2.5">
        <View className="h-1.5 w-7 rounded-full bg-foreground" />
        <View className="h-2.5 w-10 rounded-sm bg-volt" />
      </View>
    </ScopedTheme>
  );
}

function Radio({ selected }: { selected: boolean }) {
  return selected ? (
    <View className="size-4 items-center justify-center rounded-full bg-volt">
      <View className="size-1.5 rounded-full bg-volt-foreground" />
    </View>
  ) : (
    <View className="size-4 rounded-full border border-border-strong bg-card" />
  );
}

/**
 * Appearance as three tiles, each a small screen in its theme: System is
 * half light and half dark. The chosen tile has an emphasis border and a
 * filled volt radio. At accessibility text sizes the tiles stack, each
 * with its name beside it.
 */
export function AppearanceTiles({
  value,
  onChange,
  testID,
}: {
  value: ThemePreference;
  onChange: (value: ThemePreference) => void;
  testID?: string;
}) {
  const large = useLargeText();
  return (
    <View
      data-slot="appearance-tiles"
      className={cn("gap-2.5 p-3", !large && "flex-row")}
      accessibilityRole="radiogroup"
      accessibilityLabel={appearanceCopy.label}
      testID={testID}
    >
      {themeChoices.map((choice) => {
        const selected = choice.value === value;
        return (
          <Pressable
            key={choice.value}
            accessibilityRole="radio"
            accessibilityLabel={choice.label}
            accessibilityHint={appearanceCopy.note("on this iPhone")}
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (selected) return;
              haptic("selection");
              onChange(choice.value);
            }}
            className={cn("gap-2 active:opacity-70", large ? "flex-row items-center gap-3" : "flex-1")}
            testID={`appearance-${choice.value}`}
          >
            <View
              className={cn(
                "h-16 flex-row overflow-hidden rounded-xl border-2 border-continuous",
                selected ? "border-primary" : "border-border",
                large && "w-24",
              )}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {choice.value === "system" ? (
                <>
                  <Preview theme="light" />
                  <Preview theme="dark" />
                </>
              ) : (
                <Preview theme={choice.value} />
              )}
            </View>
            <View className="flex-row items-center gap-1.5">
              <Radio selected={selected} />
              <AppText textRole="footnote" weight={selected ? "semibold" : "regular"} className="shrink">
                {choice.label}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
