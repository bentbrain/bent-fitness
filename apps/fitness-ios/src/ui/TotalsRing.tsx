import { ringCount, ringLabel } from "@bent/fitness-contracts/logbook";
import type { RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { useWindowDimensions, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";
import { useColor } from "./charts";
import { AppText } from "./Text";

const sessionColor: Record<SessionKind, string> = {
  a: "--color-session-a",
  b: "--color-session-b",
  c: "--color-session-c",
  run: "--color-session-run",
  other: "--color-session-other",
};

/** Each session kind's colour, as hex strings the ring can draw with. */
function useSessionColors(): Record<SessionKind, string | undefined> {
  return {
    a: useColor(sessionColor.a),
    b: useColor(sessionColor.b),
    c: useColor(sessionColor.c),
    run: useColor(sessionColor.run),
    other: useColor(sessionColor.other),
  };
}

/** How far Larger Text may grow a ring's count. The ring grows with it. */
export const ringTextScale = 2;

/**
 * A ring's drawn size: its base size grown with the text size, up to
 * `ringTextScale`, so the count in the centre always fits.
 */
export function useRingSize(size: number) {
  const { fontScale } = useWindowDimensions();
  return size * Math.min(Math.max(fontScale, 1), ringTextScale);
}

/**
 * The Logbook totals ring: one segment per session, in its session colour,
 * starting at 12 o'clock with 3 px gaps, narrower when the week is
 * dense so every segment still draws. A full stroke is done, the same
 * colour faint is still planned, and a thin muted line is not recorded.
 * The count sits in the centre, and the ring is one image labelled like
 * "Strength: 2 of 3 planned done, 1 added, 1 not recorded".
 */
export function TotalsRing({
  title,
  segments,
  size = 44,
  stroke = 6,
  testID,
}: {
  title: string;
  segments: readonly RingSegment[];
  size?: number;
  stroke?: number;
  testID?: string;
}) {
  const colors = useSessionColors();
  const drawn = useRingSize(size);
  const muted = useColor("--color-foreground-muted");
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const count = segments.length;
  const slot = count ? circumference / count : 0;
  // A quarter of each slot at most, so a dense week keeps every arc.
  const gap = count > 1 ? Math.min(3, slot / 4) : 0;
  const length = slot - gap;
  return (
    <View
      data-slot="totals-ring"
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={ringLabel(title, segments)}
      className="items-center justify-center"
    >
      <Svg width={drawn} height={drawn} viewBox={`0 0 ${size} ${size}`}>
        {/* The first segment starts at 12 o'clock. */}
        <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map((segment, index) => {
            const missed = segment.state === "notRecorded";
            return (
              <Circle
                key={index}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={missed ? muted : colors[segment.kind]}
                strokeOpacity={missed ? 0.6 : segment.state === "planned" ? 0.25 : 1}
                strokeWidth={missed ? 1.5 : stroke}
                strokeDasharray={`${length} ${circumference - length}`}
                strokeDashoffset={-(index * circumference) / count}
              />
            );
          })}
        </G>
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <AppText textRole="micro" weight="semibold" numeric maxFontSizeMultiplier={ringTextScale}>
          {ringCount(segments)}
        </AppText>
      </View>
    </View>
  );
}
