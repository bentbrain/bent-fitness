import { ringCount, ringLabel } from "@bent/fitness-contracts/logbook";
import type { RingSegment, SessionKind } from "@bent/fitness-contracts/logbook";
import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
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

/**
 * The Logbook totals ring: one segment per session, in its session colour,
 * starting at 12 o'clock with 3 px gaps. A full stroke is done, the same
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
  const muted = useColor("--color-foreground-muted");
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const count = segments.length;
  const gap = count > 1 ? 3 : 0;
  const length = count ? circumference / count - gap : 0;
  return (
    <View
      data-slot="totals-ring"
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={ringLabel(title, segments)}
      className="items-center justify-center"
    >
      <Svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        rotation={-90}
        origin={`${size / 2}, ${size / 2}`}
      >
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
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <AppText textRole="micro" weight="semibold" numeric>
          {ringCount(segments)}
        </AppText>
      </View>
    </View>
  );
}
