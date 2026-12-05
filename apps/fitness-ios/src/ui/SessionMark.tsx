import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import { View } from "react-native";
import { Symbol } from "./Symbol";
import { AppText } from "./Text";
import { cn } from "./utils";

const markVariants = cva("items-center justify-center border-continuous", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
    size: {
      xs: "size-4 rounded",
      sm: "size-5 rounded-md",
      md: "size-8 rounded-lg",
      lg: "size-11 rounded-xl",
      xl: "size-14 rounded-2xl",
    },
  },
  defaultVariants: { size: "md" },
});

const foreground = {
  a: { text: "text-session-a-foreground", tint: "accent-session-a-foreground" },
  b: { text: "text-session-b-foreground", tint: "accent-session-b-foreground" },
  c: { text: "text-session-c-foreground", tint: "accent-session-c-foreground" },
  run: { text: "text-session-run-foreground", tint: "accent-session-run-foreground" },
  other: { text: "text-session-other-foreground", tint: "accent-session-other-foreground" },
} as const;

const letterClass = {
  xs: "text-3xs",
  sm: "text-3xs",
  md: "text-sm",
  lg: "text-lg",
  xl: "text-2xl",
} as const;

const iconSize = { xs: 10, sm: 12, md: 16, lg: 22, xl: 26 } as const;

export type SessionMarkSize = keyof typeof iconSize;

/**
 * The Logbook session mark: the session's letter, or the run icon, on its
 * session colour. The shape and letter say which session it is without the
 * colour. Screen readers skip it; the row or title beside it names the
 * session.
 */
export function SessionMark({
  kind,
  letter,
  size = "md",
  className,
  testID,
}: {
  kind: SessionKind;
  /** The routine's letter, such as `A`. Runs show the run icon instead. */
  letter?: string;
  size?: SessionMarkSize;
  className?: string;
  testID?: string;
}) {
  const colours = foreground[kind];
  return (
    <View
      data-slot="session-mark"
      className={cn(markVariants({ kind, size }), className)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      {kind === "run" || !letter ? (
        <Symbol
          name={kind === "run" ? "figure.run" : "plus"}
          size={iconSize[size]}
          weight="bold"
          tintColorClassName={colours.tint}
        />
      ) : (
        <AppText weight="heavy" className={cn("leading-none", letterClass[size], colours.text)}>
          {letter}
        </AppText>
      )}
    </View>
  );
}
