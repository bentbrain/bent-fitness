import type { RunDetails } from "@bent/fitness-contracts/run-details";
import {
  heartRateZoneStartsFor,
  runResultsCopy,
  runSeries,
  seriesAverage,
  seriesSummary,
} from "@bent/fitness-contracts/run-results";
import type { RunStepBand, RunTrack } from "@bent/fitness-contracts/run-results";
import { memo, useMemo } from "react";
import { useWindowDimensions, View } from "react-native";
import { withUniwind } from "uniwind";
import { RunCharts as NativeRunCharts, runChartsHeight, scaledRunChartHeights } from "../../../modules/fitness-charts";
import type { RunChartsMode, RunChartsSpec } from "../../../modules/fitness-charts";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { useColor } from "../../ui/charts";
import { ResultSection } from "./RunResultsParts";

const RunCharts = withUniwind(NativeRunCharts);

/** Pace, heart rate and cadence each get their own chart. */
const mode: RunChartsMode = "pace";

/** The charts' colours and words, from the theme and the shared copy. */
function useChartColors(): RunChartsSpec["colors"] {
  const muted = useColor("--color-foreground-muted") ?? "#8a8f80";
  return {
    pace: useColor("--color-session-run") ?? "#0ea5c6",
    heartRate: useColor("--color-run-tempo") ?? "#f97316",
    zones: [
      useColor("--color-run-warmup") ?? muted,
      useColor("--color-run-recovery") ?? muted,
      useColor("--color-run-easy") ?? muted,
      useColor("--color-run-tempo") ?? muted,
      useColor("--color-run-fast") ?? muted,
    ],
    elevation: muted,
    cadence: useColor("--color-session-other") ?? muted,
    grid: useColor("--color-border") ?? muted,
    axis: useColor("--color-border-strong") ?? muted,
    text: useColor("--color-foreground") ?? "#141612",
    muted,
    cursor: useColor("--color-foreground") ?? "#141612",
    card: useColor("--color-card") ?? "#ffffff",
  };
}

/** Everything the native charts draw, built once for the run and the theme. */
function useChartsSpec(
  details: RunDetails,
  track: RunTrack,
  bands: RunStepBand[],
  distanceKm: number,
  zoneStarts: number[],
  maxHeartRate: number | null,
): RunChartsSpec {
  const colors = useChartColors();
  const { fontScale } = useWindowDimensions();
  return useMemo(() => {
    const copy = runResultsCopy;
    const summary = (measure: "pace" | "heartRate" | "elevation" | "cadence") => {
      const series = runSeries(details, measure);
      return series ? seriesSummary(details, measure, series, distanceKm) : "";
    };
    const elevations = track.points.flatMap((point) => (point.el === undefined ? [] : [point.el]));
    return {
      points: track.points.map((point) => ({
        x: point.x,
        t: point.t,
        ...(point.m === undefined ? {} : { m: point.m }),
        ...(point.pace === undefined ? {} : { pace: point.pace }),
        ...(point.hr === undefined ? {} : { hr: point.hr }),
        ...(point.el === undefined ? {} : { el: point.el }),
        ...(point.cad === undefined ? {} : { cad: point.cad }),
      })),
      bands: bands.map((band) => ({
        from: band.from,
        to: band.to,
        ...(band.pace ? { fast: band.pace.fast, slow: band.pace.slow } : {}),
        ...(band.label ? { label: band.label } : {}),
      })),
      axis: track.axis,
      end: track.end,
      ...optional("paceAverage", seriesAverage(details, "pace", distanceKm)),
      ...optional("heartRateAverage", details.heartRate?.average),
      ...optional("cadenceAverage", details.cadence),
      zoneStarts,
      colors,
      text: {
        pace: copy.pace,
        heartRate: copy.heartRate,
        both: copy.paceAndHeartRate,
        cadence: copy.cadence,
        elevation: copy.elevation,
        paceKey: copy.paceKey,
        heartRateKey: copy.heartRateKey(maxHeartRate),
        bothPaceKey: copy.bothPaceKey,
        bothHeartRateKey: copy.bothHeartRateKey,
        cadenceKey: copy.cadenceKey,
        elevationRange: elevations.length
          ? copy.elevationRange(Math.round(Math.min(...elevations)), Math.round(Math.max(...elevations)))
          : "",
        hint: copy.chartHint,
        paceSummary: summary("pace"),
        heartRateSummary: summary("heartRate"),
        elevationSummary: summary("elevation"),
        cadenceSummary: summary("cadence"),
        xTitle: track.axis === "distance" ? copy.distance : copy.movingTime,
        kilometres: copy.kilometres,
        minutes: copy.minutes,
        // The time axis reads its moving time in words, such as "15 minutes, 1 second".
        xValue: track.axis === "distance" ? copy.distanceValue : "{value}",
        paceValue: copy.paceValue,
        heartRateValue: copy.heartRateValue,
        elevationValue: copy.elevationValue,
        cadenceValue: copy.cadenceValue,
        zoneLabel: copy.zoneLabel,
        zoneValue: copy.zoneValue,
      },
      heights: scaledRunChartHeights(fontScale),
    };
  }, [details, track, bands, distanceKm, zoneStarts, maxHeartRate, colors, fontScale]);
}

function optional<K extends string>(key: K, value: number | undefined): Partial<Record<K, number>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, number>);
}

/**
 * Pace, heart rate and cadence as stacked native charts with their hint,
 * straight under the header. While a finger is on them, each chart's header
 * shows its value there and the x axis shows the distance and time. The
 * charts send the scrubbed point back, so the map follows it.
 */
export const RunChartsSection = memo(function RunChartsSection({
  details,
  track,
  bands,
  distanceKm,
  zoneStarts,
  maxHeartRate,
  onScrub,
}: {
  details: RunDetails;
  track: RunTrack;
  bands: RunStepBand[];
  distanceKm: number;
  zoneStarts: number[];
  maxHeartRate: number | null;
  onScrub: (index: number | null) => void;
}) {
  const spec = useChartsSpec(details, track, bands, distanceKm, zoneStarts, maxHeartRate);
  const height = runChartsHeight(spec, mode);
  return (
    <ResultSection
      testID="run-results-series"
      footer={
        <View className="mt-2 flex-row items-start gap-1.5">
          <Symbol name="info.circle" size={13} tintColorClassName="accent-foreground-muted" />
          <AppText tone="muted" className="flex-1 text-xs leading-4">
            {runResultsCopy.scrubHint}
          </AppText>
        </View>
      }
    >
      {height > 0 ? (
        <RunCharts
          className="w-full"
          // eslint-disable-next-line no-restricted-syntax -- the charts' height depends on the layout and the measures the run has.
          style={{ height }}
          spec={spec}
          mode={mode}
          onScrub={({ nativeEvent: { index } }) => onScrub(index >= 0 ? index : null)}
          testID="run-results-charts"
        />
      ) : null}
    </ResultSection>
  );
});

/** The bpm each zone starts at for a maximum heart rate, or none without one. */
export function zoneStartsFor(maxHeartRate: number | null): number[] {
  return maxHeartRate ? heartRateZoneStartsFor(maxHeartRate) : [];
}
