import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { View } from "react-native";
import Svg, { Circle, Polyline } from "react-native-svg";
import { useColor } from "../../ui/charts";

const kindColor = {
  a: "--color-session-a",
  b: "--color-session-b",
  c: "--color-session-c",
  run: "--color-session-run",
  other: "--color-session-other",
} as const;

/**
 * A small line of values, oldest to newest, with a dot on the latest. It
 * draws in the session colour, or in emphasis without one. The row beside
 * it says the values, so screen readers skip it.
 */
export function Sparkline({
  values,
  kind,
  width,
  height,
}: {
  values: number[];
  kind?: SessionKind;
  width: number;
  height: number;
}) {
  const color = useColor(kind ? kindColor[kind] : "--color-primary");
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = 3;
  const points = values.map((value, index) => ({
    x: pad + (values.length > 1 ? index / (values.length - 1) : 1) * (width - pad * 2),
    y: height - pad - (high > low ? (value - low) / (high - low) : 0.5) * (height - pad * 2),
  }));
  const last = points.at(-1);
  return (
    <View
      className="shrink-0 overflow-visible"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width={width} height={height}>
        {points.length > 1 ? (
          <Polyline
            points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ) : null}
        {last ? <Circle cx={last.x} cy={last.y} r={3} fill={color} /> : null}
      </Svg>
    </View>
  );
}
