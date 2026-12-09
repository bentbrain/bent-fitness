import { Pressable } from "react-native";
import { haptic } from "./haptics";
import { AppText } from "./Text";
import { cn } from "./utils";

export type TextLinkProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
  testID?: string;
  accessibilityHint?: string;
};

/**
 * Quiet underlined text that acts in place, centred on its own line with a
 * 44pt touch target. It matches the website's text links under the week list.
 */
export function TextLink({ label, onPress, disabled, className, testID, accessibilityHint }: TextLinkProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className={cn("min-h-11 justify-center self-center", disabled && "opacity-40", className)}
    >
      {/* Pressing turns the label to the foreground colour, as hovering does
          on the website, so it keeps full contrast while held. */}
      {({ pressed }) => (
        <AppText textRole="footnote" tone={pressed ? "default" : "muted"} className="underline">
          {label}
        </AppText>
      )}
    </Pressable>
  );
}
