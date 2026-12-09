import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";

/** What the popover says for one point: a short title and one or more lines. */
type ChartLabel = { title: string; detail: string };

/** The chart's colours as hex strings, from the theme tokens. */
export type ChartColors = {
  line?: string;
  average?: string;
  guide?: string;
  target?: string;
  cursor?: string;
  card?: string;
  text?: string;
  muted?: string;
};

type Common = {
  /** One label for each point, or each bar position in order. */
  labels: ChartLabel[];
  colors: ChartColors;
};

/**
 * What VoiceOver says about a line chart, with an audio graph. With it, the
 * chart itself is the VoiceOver element: it reads `title`, then `summary` or
 * the selected point, and a swipe up or down moves the selection.
 */
export type AudioGraphSpec = {
  title: string;
  summary: string;
  hint: string;
  xTitle: string;
  /** `km` reads one decimal; anything else reads whole units, such as `min`. */
  xUnit: string;
  yTitle: string;
  /** `pace` reads y as minus seconds a kilometre, so faster plays higher. */
  yFormat: "pace" | "number";
  yUnit: string;
};

/**
 * A line without axes over `yMin` to `yMax`, with an optional dashed
 * average line and dotted guides at the given values. Each point has a dot
 * unless `dots` is false.
 */
export type LineChartSpec = Common & {
  kind: "line";
  points: { x: number; y: number }[];
  average?: { x: number; y: number }[];
  guides?: number[];
  yMin: number;
  yMax: number;
  /** Whether each point has a dot. Defaults to true; dense series read better without. */
  dots?: boolean;
  audio?: AudioGraphSpec;
};

/** Bars, stacked where they share an `x`, with an optional dashed target line. */
export type BarChartSpec = Common & {
  kind: "bar";
  bars: { x: string; y: number; color?: string }[];
  target?: number;
  showAxes: boolean;
  cornerRadius: number;
  animate: boolean;
};

/** The native chart's props. */
export type FitnessChartProps = ViewProps & {
  chart: LineChartSpec | BarChartSpec;
  /** Selects a point from JavaScript, such as a VoiceOver adjustment. Give each request a new `id`; -1 clears. */
  selection?: { index: number; id: number };
  /** A touch or a data change moved the selection; -1 means none. */
  onSelectionChange?: (event: { nativeEvent: { index: number } }) => void;
  /** Whether the popover fits inside the chart. When it doesn't, it is hidden, so show the details elsewhere. */
  onCardFit?: (event: { nativeEvent: { fits: boolean } }) => void;
};

/**
 * A Swift Charts chart. Tapping, long-pressing or dragging sideways
 * across it selects the nearest point, draws a cursor and shows its label
 * with a selection haptic; tapping the selected point again clears it.
 */
export const FitnessChart: ComponentType<FitnessChartProps> = requireNativeView("FitnessCharts");

/** One moment of the run; each measure is absent where Health recorded none. */
type RunChartPoint = {
  /** Kilometres, or minutes for a run without distance. */
  x: number;
  /** Moving seconds since the start. */
  t: number;
  /** Metres run, when the run has a distance. */
  m?: number;
  /** Seconds a kilometre. */
  pace?: number;
  hr?: number;
  el?: number;
  cad?: number;
};

/** A planned step's stretch; a step with a pace range shades the pace layer. */
type RunChartBand = { from: number; to: number; fast?: number; slow?: number; label?: string };

/** The run charts' colours as hex strings, from the theme tokens. `zones` runs from zone 1 to 5. */
type RunChartColors = {
  pace: string;
  heartRate: string;
  zones: string[];
  elevation: string;
  cadence: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  cursor: string;
  card: string;
};

/**
 * Every word the charts show or read aloud. The `…Value` templates put the
 * number where `{value}` is, such as `{value} a kilometre`.
 */
type RunChartText = {
  pace: string;
  heartRate: string;
  both: string;
  cadence: string;
  elevation: string;
  paceKey: string;
  heartRateKey: string;
  bothPaceKey: string;
  bothHeartRateKey: string;
  cadenceKey: string;
  elevationRange: string;
  hint: string;
  paceSummary: string;
  heartRateSummary: string;
  elevationSummary: string;
  cadenceSummary: string;
  xTitle: string;
  kilometres: string;
  minutes: string;
  xValue: string;
  paceValue: string;
  heartRateValue: string;
  elevationValue: string;
  cadenceValue: string;
  zoneLabel: string;
  zoneValue: string;
};

/** Each chart's height and the room around it, in points. */
export type RunChartHeights = {
  pace: number;
  heartRate: number;
  both: number;
  cadence: number;
  header: number;
  gap: number;
  axis: number;
  left: number;
  right: number;
  /** How much larger the chart text draws than its base size, for Larger Text. */
  textScale: number;
};

const runChartHeights: RunChartHeights = {
  pace: 160,
  heartRate: 130,
  both: 210,
  cadence: 80,
  header: 20,
  gap: 16,
  axis: 22,
  left: 34,
  right: 8,
  textScale: 1,
};

/** The largest the chart text grows with Larger Text, so axis labels still fit beside the plot. */
const maximumChartTextScale = 1.5;

/**
 * The chart heights for a text size: the titles, the x axis and the axis
 * gutters grow with the text, up to half as large again.
 */
export function scaledRunChartHeights(fontScale: number): RunChartHeights {
  const scale = Math.min(Math.max(fontScale, 1), maximumChartTextScale);
  const grow = (value: number) => Math.round(value * scale);
  return {
    ...runChartHeights,
    header: grow(runChartHeights.header),
    axis: grow(runChartHeights.axis),
    left: grow(runChartHeights.left),
    right: grow(runChartHeights.right),
    textScale: scale,
  };
}

export type RunChartsSpec = {
  points: RunChartPoint[];
  bands: RunChartBand[];
  axis: "distance" | "time";
  end: number;
  paceAverage?: number;
  heartRateAverage?: number;
  cadenceAverage?: number;
  /** The bpm each zone starts at; empty without an age, so heart rate takes one colour. */
  zoneStarts: number[];
  colors: RunChartColors;
  text: RunChartText;
  heights: RunChartHeights;
};

/** Pace first with heart rate below, the reverse, or heart rate as a line over the pace area. */
export type RunChartsMode = "pace" | "heartRate" | "both";

type RunChartKind = "pace" | "heartRate" | "both" | "cadence";

/** The charts a layout shows, top to bottom, as the native view lays them out. */
function runChartKinds(spec: Pick<RunChartsSpec, "points">, mode: RunChartsMode): RunChartKind[] {
  const has = (key: "pace" | "hr" | "cad") => spec.points.some((point) => point[key] !== undefined);
  const order: RunChartKind[] =
    mode === "both" && has("pace") && has("hr")
      ? ["both"]
      : mode === "heartRate"
        ? ["heartRate", "pace"]
        : ["pace", "heartRate"];
  const kinds = order.filter((kind) => (kind === "pace" ? has("pace") : kind === "heartRate" ? has("hr") : true));
  return has("cad") ? [...kinds, "cadence"] : kinds;
}

/** The view's height for a layout: each chart with its title, the gaps between them and the x axis. */
export function runChartsHeight(spec: Pick<RunChartsSpec, "points" | "heights">, mode: RunChartsMode): number {
  const kinds = runChartKinds(spec, mode);
  if (kinds.length === 0) return 0;
  const { heights } = spec;
  const plots = kinds.reduce((total, kind) => total + heights[kind] + heights.header, 0);
  return plots + heights.gap * (kinds.length - 1) + 4 + heights.axis;
}

export type RunChartsProps = ViewProps & {
  spec: RunChartsSpec;
  mode: RunChartsMode;
  /** Selects a moment from JavaScript. Give each request a new `id`; -1 clears. */
  selection?: { index: number; id: number };
  /** A touch or VoiceOver moved the scrubber to a point; -1 means none. */
  onScrub?: (event: { nativeEvent: { index: number } }) => void;
};

/**
 * Pace, heart rate and cadence over the run as layered Swift Charts, with
 * elevation as terrain behind pace and heart rate and one scrubber through
 * every chart. Tapping, long-pressing or dragging sideways moves the
 * scrubber, with a light haptic at each kilometre and step edge.
 */
export const RunCharts: ComponentType<RunChartsProps> = requireNativeView("FitnessRunCharts");
