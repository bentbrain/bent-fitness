import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { Ref } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import type { ViewInstance } from "react-native";
import { useCSSVariable } from "uniwind";
import { liquidGlass } from "./glass";
import { haptic } from "./haptics";
import { Symbol } from "./Symbol";
import type { SFSymbol } from "./Symbol";
import { AppText } from "./Text";
import type { TextTone } from "./Text";
import { cn } from "./utils";

/**
 * Button looks. `primary` is the volt fill for a screen's main action; keep
 * one in view at a time. `ink` is a strong second action, `secondary` an
 * outlined one, `tinted` a soft volt one and `onInk` an outlined button on an
 * ink panel. `plain` and `bare` have no surface.
 */
const buttonVariants = cva(
  "flex-row items-center justify-center gap-2 rounded-full border-continuous active:opacity-70",
  {
    variants: {
      tone: {
        primary: "bg-volt",
        ink: "bg-ink",
        secondary: "border border-border-strong bg-card",
        tinted: "bg-primary-soft",
        danger: "bg-danger-soft",
        onInk: "border border-ink-muted bg-transparent",
        plain: "bg-transparent",
        bare: "bg-transparent",
      },
      size: {
        default: "min-h-12 px-6",
        compact: "min-h-9 px-4",
      },
      fullWidth: { true: "self-stretch" },
      disabled: { true: "opacity-40" },
    },
    defaultVariants: { tone: "primary", size: "default" },
  },
);

type Tone = NonNullable<VariantProps<typeof buttonVariants>["tone"]>;

const labels: Record<Tone, TextTone> = {
  primary: "onVolt",
  ink: "ink",
  secondary: "default",
  tinted: "primary",
  danger: "danger",
  onInk: "ink",
  plain: "primary",
  bare: "default",
};
const icons: Record<Tone, string> = {
  primary: "accent-volt-foreground",
  ink: "accent-volt",
  secondary: "accent-foreground",
  tinted: "accent-primary",
  danger: "accent-danger-foreground",
  onInk: "accent-volt",
  plain: "accent-primary",
  bare: "accent-foreground",
};
const spinners: Record<Tone, string> = {
  primary: "--color-volt-foreground",
  ink: "--color-volt",
  secondary: "--color-primary",
  tinted: "--color-primary",
  danger: "--color-danger-foreground",
  onInk: "--color-volt",
  plain: "--color-primary",
  bare: "--color-primary",
};

export type ButtonProps = {
  label: string;
  onPress: () => void;
  tone?: Tone;
  icon?: SFSymbol;
  size?: "default" | "compact";
  disabled?: boolean;
  busy?: boolean;
  fullWidth?: boolean;
  className?: string;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** The pressable view, for moving VoiceOver focus to the button. */
  buttonRef?: Ref<ViewInstance>;
};

/** A rounded pill button with an optional SF Symbol. */
export function Button({
  label,
  onPress,
  tone = "primary",
  icon,
  size = "default",
  disabled,
  busy,
  fullWidth,
  className,
  testID,
  accessibilityLabel,
  accessibilityHint,
  buttonRef,
}: ButtonProps) {
  const spinner = useCSSVariable(spinners[tone]);
  return (
    <Pressable
      ref={buttonRef}
      data-slot="button"
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled || busy), busy: Boolean(busy) }}
      disabled={disabled || busy}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className={cn(buttonVariants({ tone, size, fullWidth, disabled }), className)}
    >
      {/* The label stays while busy, under the spinner, so the button keeps its width. */}
      <View className={cn("flex-row items-center gap-2", busy && "opacity-0")}>
        {icon ? (
          <Symbol name={icon} size={size === "compact" ? 15 : 17} weight="semibold" tintColorClassName={icons[tone]} />
        ) : null}
        <AppText textRole={size === "compact" ? "footnote" : "body"} weight="semibold" tone={labels[tone]}>
          {label}
        </AppText>
      </View>
      {busy ? (
        <ActivityIndicator className="absolute" color={typeof spinner === "string" ? spinner : undefined} />
      ) : null}
    </Pressable>
  );
}

const iconButtonVariants = cva("items-center justify-center rounded-full active:opacity-70", {
  variants: {
    size: { sm: "size-8", md: "size-9", lg: "size-10" },
  },
  defaultVariants: { size: "lg" },
});
const symbolSizes = { sm: 15, md: 16, lg: 18 } as const;

/** A round icon-only button, such as a header or stepper control. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = "tinted",
  size = "lg",
  disabled,
  className,
  testID,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  tone?: Tone;
  size?: keyof typeof symbolSizes;
  disabled?: boolean;
  className?: string;
  testID?: string;
}) {
  return (
    <Pressable
      data-slot="icon-button"
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      hitSlop={6}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className={cn(buttonVariants({ tone, disabled }), "min-h-0 gap-0 px-0", iconButtonVariants({ size }), className)}
    >
      <Symbol name={icon} size={symbolSizes[size]} weight="semibold" tintColorClassName={icons[tone]} />
    </Pressable>
  );
}

/**
 * A round icon button for a navigation bar. On Liquid Glass the bar draws
 * the button's surface, so the icon sits on it directly.
 */
export function HeaderIconButton(props: { icon: SFSymbol; label: string; onPress: () => void; testID?: string }) {
  return <IconButton {...props} tone={liquidGlass ? "bare" : "secondary"} size="sm" />;
}

const actionCircleVariants = cva("size-14 items-center justify-center rounded-full border-continuous", {
  variants: {
    tone: {
      primary: "bg-volt",
      secondary: "border border-border-strong bg-card",
      onInk: "border border-ink-muted/35 bg-ink-foreground/10",
    },
  },
  defaultVariants: { tone: "secondary" },
});
type ActionTone = NonNullable<VariantProps<typeof actionCircleVariants>["tone"]>;
const actionIcons: Record<ActionTone, string> = {
  primary: "accent-volt-foreground",
  secondary: "accent-foreground",
  onInk: "accent-ink-foreground",
};
const actionSpinners: Record<ActionTone, string> = {
  primary: "--color-volt-foreground",
  secondary: "--color-primary",
  onInk: "--color-volt",
};
const actionLabels: Record<ActionTone, Record<"default" | "ink", TextTone>> = {
  primary: { default: "default", ink: "ink" },
  secondary: { default: "secondary", ink: "inkMuted" },
  onInk: { default: "secondary", ink: "inkMuted" },
};

/**
 * A round icon action with a short label underneath, for equal-width rows
 * such as share destinations. At accessibility text sizes (`stacked`), the
 * circle sits beside the full label so text keeps whole lines.
 */
export function ActionButton({
  icon,
  label,
  accessibilityLabel,
  onPress,
  tone = "secondary",
  surface = "default",
  stacked,
  disabled,
  busy,
  className,
  testID,
}: {
  icon: SFSymbol;
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  tone?: ActionTone;
  surface?: "default" | "ink";
  stacked?: boolean;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
  testID?: string;
}) {
  const spinner = useCSSVariable(actionSpinners[tone]);
  const weight = tone === "primary" ? "semibold" : "medium";
  const labelTone = actionLabels[tone][surface];
  return (
    <Pressable
      data-slot="action-button"
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: Boolean(disabled || busy), busy: Boolean(busy) }}
      disabled={disabled || busy}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      className={cn(
        stacked ? "flex-row items-center gap-3.5 py-1" : "flex-1 items-center gap-1.5",
        "active:opacity-70",
        disabled && !busy && "opacity-40",
        className,
      )}
    >
      <View className={cn(actionCircleVariants({ tone }), stacked && "shrink-0")}>
        <View className={cn(busy && "opacity-0")}>
          <Symbol name={icon} size={22} weight="semibold" tintColorClassName={actionIcons[tone]} />
        </View>
        {busy ? (
          <ActivityIndicator className="absolute" color={typeof spinner === "string" ? spinner : undefined} />
        ) : null}
      </View>
      <AppText
        textRole={stacked ? "body" : "label"}
        weight={weight}
        tone={labelTone}
        className={stacked ? "flex-1" : "text-center"}
      >
        {stacked ? (accessibilityLabel ?? label) : label}
      </AppText>
    </Pressable>
  );
}
