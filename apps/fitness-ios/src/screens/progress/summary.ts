import { shownWeight } from "@bent/fitness-contracts/bodyweight";
import type { Weigh } from "@bent/fitness-contracts/bodyweight";
import { displayLoad, formatShortDate, loadTypeWording } from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  defaultWeightChartRange,
  pointText,
  strengthChange,
  weightChartPoints,
  weightTrend,
} from "@bent/fitness-contracts/progress";
import type { StrengthSeries, WeightChartRange } from "@bent/fitness-contracts/progress";
import type { PointLabel } from "../../ui/chartSelection";

type Units = Settings["units"];

// Weigh-in rules and wording shared with the website.
export {
  parseWeighIn,
  removeWeighIn,
  replacedWeighIn,
  restoreWeighIn,
  roundedWeight,
  saveWeighIn,
  seenWeighIn,
  shownWeight,
  weighInEdit,
  weighInMovedOn,
  weighInOn,
  weightLimits,
} from "@bent/fitness-contracts/bodyweight";
export type { SeenWeighIn, Weigh, WeighInEdit } from "@bent/fitness-contracts/bodyweight";

/** A change in weight with its sign, such as "+0.4 kg"; "No change" when it rounds to zero. */
export function weightChange(kg: number, units: Units) {
  const shown = Math.round(displayLoad(Math.abs(kg), units) * 10) / 10;
  return shown ? `${kg > 0 ? "+" : "−"}${shown.toFixed(1)} ${units}` : "No change";
}

export { pointText, strengthChange };

/** The popover for each session on a strength card's chart: the best set and the change since the one before. */
export function strengthLabels(series: StrengthSeries, units: Units): PointLabel[] {
  return series.points.map((point, index) => {
    const previous = series.points[index - 1];
    return {
      title: formatShortDate(point.date),
      detail: [
        pointText(point, series, units),
        previous
          ? `${strengthChange(previous, point, series, units)} since ${formatShortDate(previous.date)}`
          : "First in this chart",
      ].join("\n"),
    };
  });
}

/**
 * The popover for each weigh-in: its value, the average of up to 7
 * weigh-ins ending on that date and how many it took in when `averages`
 * are given, and the change since the weigh-in before.
 */
export function weighInLabels(
  points: { date: string; kg: number }[],
  units: Units,
  averages?: { kg: number; count: number }[],
): PointLabel[] {
  return points.map((point, index) => {
    const previous = points[index - 1];
    const average = averages?.[index];
    const lines = [shownWeight(point.kg, units)];
    if (average) lines.push(`Average of ${average.count}: ${shownWeight(average.kg, units)}`);
    if (previous) lines.push(`${weightChange(point.kg - previous.kg, units)} since ${formatShortDate(previous.date)}`);
    return { title: formatShortDate(point.date), detail: lines.join("\n") };
  });
}

/** What a strength card measures, how it changed and the values it charts. */
export function strengthSummary(series: StrengthSeries, units: Units) {
  const first = series.points[0];
  const latest = series.points.at(-1);
  if (!first || !latest) return null;
  const byLoad = series.mode === "reps" && series.points.some((point) => point.loadKg !== first.loadKg);
  const measure =
    series.mode === "seconds"
      ? "Longest completed hold"
      : byLoad
        ? `Heaviest completed set, ${loadTypeWording(series.load, units).unit}`
        : series.load === "band"
          ? "Reps with a band"
          : `Reps at ${displayLoad(first.loadKg, units)} ${loadTypeWording(series.load, units).unit}`;
  let change = "";
  if (series.points.length > 1) {
    if (byLoad) {
      const delta = displayLoad(latest.loadKg, units) - displayLoad(first.loadKg, units);
      change = delta ? `${delta > 0 ? "+" : ""}${Math.round(delta * 100) / 100} ${units}` : "No change";
    } else {
      const delta = latest.value - first.value;
      change = delta ? `${delta > 0 ? "+" : ""}${delta} ${series.mode === "seconds" ? "s" : "reps"}` : "No change";
    }
  }
  return {
    first,
    latest,
    measure,
    change,
    chip: `${series.mode === "seconds" ? "Timed" : `Reps · ${loadTypeWording(series.load, units).tag}`}${series.side ? " · each side" : ""}`,
    values: series.points.map((point) => (byLoad ? displayLoad(point.loadKg, units) : point.value)),
    spoken: `${series.name}: ${measure}, ${series.points.length} sessions from ${pointText(first, series, units)} to ${pointText(latest, series, units)}.`,
  };
}

/** The averages comparison under the Progress bodyweight summary. */
export function trendText(trend: { change: number | null; comparedCount: number }, units: Units) {
  if (trend.change === null) return "Record more than 7 weigh-ins to compare averages.";
  const sign = trend.change > 0 ? "+" : trend.change < 0 ? "−" : "±";
  return `${sign}${shownWeight(Math.abs(trend.change), units)} compared with the ${trend.comparedCount} weigh-in${trend.comparedCount === 1 ? "" : "s"} before.`;
}

/**
 * Values for a chart drawn without axes, measured from just below the
 * lowest value so small changes stay visible. `pad` is the space kept
 * above and below.
 */
export function chartScale(values: number[], pad: number) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const base = low - pad;
  return { base, low, high, top: high - base + pad, shift: (value: number) => value - base };
}

/** Whole days from one date to another. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/**
 * The bodyweight chart: the latest weigh-in for each date in `range`, the
 * average of up to 7 weigh-ins ending on each of them from the whole
 * history, and the average of the latest 7.
 */
export function bodyChart(daily: Weigh[], range: WeightChartRange = defaultWeightChartRange) {
  const points = weightChartPoints(daily, range);
  return {
    points,
    trend: points.map((point) => ({ date: point.date, kg: point.average, count: point.count })),
    lowest: points.length ? Math.min(...points.map((w) => w.kg)) : null,
    highest: points.length ? Math.max(...points.map((w) => w.kg)) : null,
    average: weightTrend(daily).average,
  };
}
