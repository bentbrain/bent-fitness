import { SelectableChart, useColor, useSelectionColors } from "../../ui/charts";
import type { PointLabel } from "../../ui/chartSelection";
import { chartScale } from "./summary";

type Point = { x: number; y: number };

/**
 * A line chart without axes, scaled to its own range so small changes stay
 * visible. An optional dashed `average` line shares the same scale, and
 * `guides` draw dotted lines at those values. Tapping or dragging across
 * it shows each point's label. VoiceOver reads `label` and each point.
 */
export function TrendChart({
  points,
  labels,
  average,
  guides = [],
  pad,
  height,
  label,
  testID,
}: {
  points: Point[];
  /** One popover label for each point. */
  labels: PointLabel[];
  average?: Point[];
  guides?: number[];
  /** Space kept above the highest and below the lowest value. */
  pad: number;
  height: number;
  label: string;
  testID?: string;
}) {
  const selection = useSelectionColors();
  const colors = {
    ...selection,
    line: useColor("--color-chart"),
    average: useColor("--color-foreground"),
    guide: useColor("--color-foreground-muted"),
  };
  const scale = chartScale(
    [...points, ...(average ?? [])].map((point) => point.y),
    pad,
  );
  return (
    <SelectableChart
      height={height}
      label={label}
      testID={testID}
      chart={{
        kind: "line",
        points,
        average,
        guides,
        yMin: scale.base,
        yMax: scale.base + scale.top,
        labels,
        colors,
      }}
    />
  );
}
