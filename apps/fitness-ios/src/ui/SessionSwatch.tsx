import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { cva } from "class-variance-authority";
import { View } from "react-native";
import { cn } from "./utils";

const swatchVariants = cva("border-continuous", {
  variants: {
    kind: {
      a: "bg-session-a",
      b: "bg-session-b",
      c: "bg-session-c",
      run: "bg-session-run",
      other: "bg-session-other",
    },
    size: {
      xs: "size-2 rounded-[2px]",
      sm: "size-2.5 rounded-[3px]",
      md: "size-3 rounded-[3px]",
      cell: "size-5 rounded-md",
      bar: "h-10 w-1 rounded-full",
    },
  },
  defaultVariants: { size: "sm" },
});

export type SessionSwatchSize = "xs" | "sm" | "md" | "cell" | "bar";

/**
 * A session's colour on its own: a small rounded square beside the
 * session's name, or a short vertical bar beside a title. It carries no
 * letter or icon, so screen readers skip it; the name or the row's label
 * says the session.
 */
export function SessionSwatch({
  kind,
  size = "sm",
  className,
  testID,
}: {
  kind: SessionKind;
  size?: SessionSwatchSize;
  className?: string;
  testID?: string;
}) {
  return (
    <View
      data-slot="session-swatch"
      className={cn(swatchVariants({ kind, size }), className)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    />
  );
}
