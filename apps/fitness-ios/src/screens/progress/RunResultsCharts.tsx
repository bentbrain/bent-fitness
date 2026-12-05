import type { RunDetails } from "@bent/fitness-contracts/run-details";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import {
  heartRateZoneOf,
  heartRateZoneStarts,
  runResultsCopy,
  runSeries,
  seriesAverage,
  seriesSummary,
} from "@bent/fitness-contracts/run-results";
import type { RunStepBand, RunTrack, RunTrackPoint } from "@bent/fitness-contracts/run-results";
import { memo, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { withUniwind } from "uniwind";
import { RunCharts as NativeRunCharts, runChartHeights, runChartsHeight } from "../../../modules/fitness-charts";
import type { RunChartsMode, RunChartsSpec } from "../../../modules/fitness-charts";
import { haptic } from "../../ui/haptics";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { useColor } from "../../ui/charts";
import { cn } from "../../ui/utils";
import { ResultSection, zoneClass } from "./RunResultsParts";

const RunCharts = withUniwind(NativeRunCharts);

const pace = (seconds: number) => runPace(Math.round(seconds));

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
        kilometres: "km",
        minutes: "min",
        xValue: track.axis === "distance" ? "{value} km" : "{value} minutes",
        paceValue: "{value} a kilometre",
        heartRateValue: "{value} bpm",
        elevationValue: "{value} metres",
        cadenceValue: "{value} steps a minute",
      },
      heights: runChartHeights,
    };
  }, [details, track, bands, distanceKm, zoneStarts, maxHeartRate, colors]);
}

function optional<K extends string>(key: K, value: number | undefined): Partial<Record<K, number>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, number>);
}

/** One figure in the readout: its small-caps name, then the number and unit. */
function Cell({ label, value, unit, dot }: { label: string; value: string; unit?: string; dot?: string }) {
  return (
    <View className="min-w-0 grow basis-[30%]">
      <AppText weight="bold" tone="muted" className="text-[10px] leading-3 tracking-[1.4px] uppercase">
        {label}
      </AppText>
      <View className="mt-0.5 flex-row items-center gap-1.5">
        {dot ? <View className={cn("size-2.5 rounded-full", dot)} /> : null}
        <AppText weight="semibold" numeric numberOfLines={1} className="font-mono text-[17px] leading-[21px]">
          {value}
          {unit ? (
            <AppText weight="medium" tone="muted" className="text-[11px]">
              {`\u00a0${unit}`}
            </AppText>
          ) : null}
        </AppText>
      </View>
    </View>
  );
}

/** The scrubbed moment's figures, or the whole run's with nothing selected. */
function Readout({
  point,
  details,
  distanceKm,
  zoneStarts,
}: {
  point: RunTrackPoint | undefined;
  details: RunDetails;
  distanceKm: number;
  zoneStarts: number[];
}) {
  const distance = point ? (point.m === undefined ? undefined : point.m / 1000) : distanceKm;
  const seconds = point ? point.t : details.movingSeconds;
  const paceValue = point ? point.pace : seriesAverage(details, "pace", distanceKm);
  const hr = point ? point.hr : details.heartRate?.average;
  const el = point ? point.el : undefined;
  const cad = point ? point.cad : details.cadence;
  const zone = hr !== undefined && zoneStarts.length ? zoneClass[heartRateZoneOf(hr, zoneStarts) - 1] : undefined;
  const parts = [
    distance === undefined ? undefined : `${runResultsCopy.distance} ${distance.toFixed(2)} km`,
    `${runResultsCopy.time} ${formatRunClock(seconds)}`,
    paceValue === undefined ? undefined : `${runResultsCopy.pace} ${pace(paceValue)} a kilometre`,
    hr === undefined ? undefined : `${runResultsCopy.heartRate} ${Math.round(hr)} bpm`,
    el === undefined ? undefined : `${runResultsCopy.elevation} ${Math.round(el)} metres`,
    !point && details.ascentMetres !== undefined
      ? `${runResultsCopy.climb} ${Math.round(details.ascentMetres)} metres`
      : undefined,
    cad === undefined ? undefined : `${runResultsCopy.cadence} ${Math.round(cad)} steps a minute`,
  ];
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${point ? runResultsCopy.selectedAt : runResultsCopy.wholeRun}: ${parts.filter(Boolean).join(", ")}`}
      className="flex-row flex-wrap gap-x-3 gap-y-2 rounded-xl bg-card-alt p-2.5"
      testID="run-results-readout"
    >
      <Cell label={runResultsCopy.distance} value={distance === undefined ? "–" : distance.toFixed(2)} unit="km" />
      <Cell label={runResultsCopy.time} value={formatRunClock(seconds)} />
      <Cell label={runResultsCopy.pace} value={paceValue === undefined ? "–" : pace(paceValue)} unit="/km" />
      <Cell
        label={runResultsCopy.heartRate}
        value={hr === undefined ? "–" : `${Math.round(hr)}`}
        unit="bpm"
        dot={zone}
      />
      {point ? (
        <Cell label={runResultsCopy.elevation} value={el === undefined ? "–" : `${Math.round(el)}`} unit="m" />
      ) : (
        <Cell
          label={runResultsCopy.climb}
          value={details.ascentMetres === undefined ? "–" : `+${Math.round(details.ascentMetres)}`}
          unit="m"
        />
      )}
      <Cell label={runResultsCopy.cadence} value={cad === undefined ? "–" : `${Math.round(cad)}`} unit="spm" />
    </View>
  );
}

const modes: RunChartsMode[] = ["pace", "heartRate", "both"];

/** Pace · Heart rate · Both, with volt on the chosen layout. */
function LayoutToggle({ mode, onChange }: { mode: RunChartsMode; onChange: (mode: RunChartsMode) => void }) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={runResultsCopy.chartLayout}
      className="flex-row self-start rounded-lg bg-card-alt p-0.5"
      testID="run-results-layout"
    >
      {modes.map((value) => {
        const selected = value === mode;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            onPress={() => {
              if (selected) return;
              haptic("selection");
              onChange(value);
            }}
            className={cn("rounded-md px-3 py-1 active:scale-95", selected && "bg-volt shadow-sm")}
            testID={`run-results-layout-${value}`}
          >
            <AppText weight="semibold" tone={selected ? "onVolt" : "muted"} className="text-[13px] leading-[18px]">
              {runResultsCopy.layouts[value]}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Through the run: the readout, the layout toggle, the layered native
 * charts and their hint. The charts send the scrubbed point back, so the
 * readout and the map follow it.
 */
export const RunChartsSection = memo(function RunChartsSection({
  details,
  track,
  bands,
  distanceKm,
  zoneStarts,
  maxHeartRate,
  selected,
  onScrub,
}: {
  details: RunDetails;
  track: RunTrack;
  bands: RunStepBand[];
  distanceKm: number;
  zoneStarts: number[];
  maxHeartRate: number | null;
  selected: number | null;
  onScrub: (index: number | null) => void;
}) {
  const [mode, setMode] = useState<RunChartsMode>("pace");
  const spec = useChartsSpec(details, track, bands, distanceKm, zoneStarts, maxHeartRate);
  const height = runChartsHeight(spec, mode);
  const point = selected === null ? undefined : track.points[selected];
  return (
    <ResultSection
      label={runResultsCopy.series}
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
      <Readout point={point} details={details} distanceKm={distanceKm} zoneStarts={zoneStarts} />
      <View className="mt-3 flex-row items-center justify-between gap-2">
        <LayoutToggle mode={mode} onChange={setMode} />
        {point ? null : (
          <AppText tone="muted" className="text-xs leading-4">
            {runResultsCopy.wholeRun}
          </AppText>
        )}
      </View>
      {height > 0 ? (
        <RunCharts
          className="mt-3 w-full"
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
  return maxHeartRate ? heartRateZoneStarts.map((share) => Math.round(maxHeartRate * share)) : [];
}
