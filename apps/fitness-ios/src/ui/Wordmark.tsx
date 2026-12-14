import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useColor } from "./charts";
import { cn } from "./utils";
import wordmark from "@bent/fitness-contracts/wordmark.json";

/*
 * The byo.fitness wordmark, outlined from the brand kit's Space Grotesk Bold
 * artwork in @bent/fitness-contracts/wordmark.json: the letters, then the
 * full stop on the baseline. The launch screen draws the same paths. Keep the
 * name lowercase with its single dot, and scale the letters and dot together.
 */

/** The tones the wordmark comes in, by the surface it sits on. */
const tones = {
  /** On the page the dot follows the primary text accent in each theme. */
  page: { letters: "--color-foreground", dot: "--color-primary" },
  /** On a graphite panel: light letters and a cyan dot. */
  ink: { letters: "--color-ink-foreground", dot: "--color-volt" },
  /** On cyan: the whole wordmark in graphite. */
  onVolt: { letters: "--color-volt-foreground", dot: "--color-volt-foreground" },
} as const;

/** Heights, with the width following the artwork's proportions. The smallest stays above 104 points wide. */
const wordmarkVariants = cva("aspect-[410.71/77.21]", {
  variants: {
    size: {
      md: "h-5",
      lg: "h-7",
      xl: "h-9",
    },
  },
  defaultVariants: { size: "lg" },
});

export type WordmarkProps = VariantProps<typeof wordmarkVariants> & {
  tone?: keyof typeof tones;
  className?: string;
};

/** The wordmark, read by VoiceOver as the brand says it aloud. */
export function Wordmark({ size, tone = "page", className }: WordmarkProps) {
  const colours = tones[tone];
  const ink = useColor(colours.letters);
  const accent = useColor(colours.dot);
  return (
    <View
      data-slot="wordmark"
      accessible
      accessibilityRole="image"
      accessibilityLabel="bee why oh fitness"
      className={cn(wordmarkVariants({ size }), className)}
    >
      <Svg width="100%" height="100%" viewBox={wordmark.viewBox}>
        <Path d={wordmark.letters} fill={ink} fillRule="evenodd" />
        <Path d={wordmark.dot} fill={accent} fillRule="evenodd" />
      </Svg>
    </View>
  );
}
