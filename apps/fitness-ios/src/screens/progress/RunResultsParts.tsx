import type { RunDetails } from "@bent/fitness-contracts/run-details";
import { formatRunClock } from "@bent/fitness-contracts/running";
import {
  heartRateZones,
  paceText,
  runResultsCopy,
  runSeries,
  seriesAverage,
  seriesSummary,
  splitRows,
  stepRows,
} from "@bent/fitness-contracts/run-results";
import type { RunSeriesMeasure } from "@bent/fitness-contracts/run-results";
import { View } from "react-native";
import type { SFSymbol } from "../../ui/Symbol";
import { Card, SectionTitle } from "../../ui/Layout";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { SelectableChart, useColor, useSelectionColors } from "../../ui/charts";
import { cn } from "../../ui/utils";
import { chartScale } from "./summary";

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** One headline figure on the run colour, such as the distance. */
function Stat({ value, unit, spoken, testID }: { value: string; unit: string; spoken: string; testID?: string }) {
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      className="flex-1 gap-0.5 rounded-card bg-session-run-soft px-3 py-3 border-continuous"
      testID={testID}
    >
      <AppText
        textRole="title"
        weight="bold"
        numeric
        className="text-session-run-soft-foreground"
        adjustsFontSizeToFit
        numberOfLines={1}
      >
        {value}
      </AppText>
      <AppText textRole="caption" weight="semibold" className="text-session-run-soft-foreground">
        {unit}
      </AppText>
    </View>
  );
}

/** The run's distance, moving time and average pace. */
export function RunStats({ distanceKm, movingSeconds }: { distanceKm: number; movingSeconds: number }) {
  const distance = String(Math.round(distanceKm * 100) / 100);
  const pace = distanceKm > 0 ? paceText(movingSeconds / distanceKm).replace(" /km", "") : undefined;
  return (
    <View className="flex-row gap-2" testID="run-results-stats">
      <Stat value={distance} unit="km" spoken={`${runResultsCopy.distance}: ${distance} km`} />
      <Stat
        value={formatRunClock(movingSeconds)}
        unit="moving"
        spoken={`${runResultsCopy.movingTime}: ${formatRunClock(movingSeconds)}`}
      />
      <Stat
        value={pace ?? "–"}
        unit="/km"
        spoken={`${runResultsCopy.averagePace}: ${pace ? `${pace} a kilometre` : "none"}`}
      />
    </View>
  );
}

type Fact = { icon: SFSymbol; text: string; label: string; key: string };

/** The run's other figures as icons with numbers. */
function runFacts(details: RunDetails): Fact[] {
  const facts: (Fact | null)[] = [
    details.heartRate
      ? {
          key: "heartRate",
          icon: "heart.fill",
          text: `${details.heartRate.average}`,
          label: `Average heart rate ${details.heartRate.average} bpm, highest ${details.heartRate.maximum}`,
        }
      : null,
    details.cadence
      ? {
          key: "cadence",
          icon: "metronome.fill",
          text: `${details.cadence}`,
          label: `Cadence ${details.cadence} steps a minute`,
        }
      : null,
    details.ascentMetres !== undefined
      ? {
          key: "climb",
          icon: "mountain.2.fill",
          text: `${Math.round(details.ascentMetres)} m`,
          label: `Climbed ${Math.round(details.ascentMetres)} metres`,
        }
      : null,
    details.energyKcal !== undefined
      ? {
          key: "energy",
          icon: "flame.fill",
          text: `${Math.round(details.energyKcal)}`,
          label: `${Math.round(details.energyKcal)} kilocalories`,
        }
      : null,
    details.effort !== undefined
      ? {
          key: "effort",
          icon: "gauge.with.dots.needle.67percent",
          text: `${Math.round(details.effort)}/10`,
          label: runResultsCopy.effort(Math.round(details.effort)),
        }
      : null,
    details.weather
      ? {
          key: "weather",
          icon: "thermometer.medium",
          text: `${Math.round(details.weather.celsius)}°`,
          label: [
            `${Math.round(details.weather.celsius)} degrees`,
            details.weather.humidityPercent === undefined
              ? undefined
              : `${Math.round(details.weather.humidityPercent)}% humidity`,
            details.weather.condition,
          ]
            .filter(Boolean)
            .join(", "),
        }
      : null,
  ];
  return facts.filter((fact) => fact !== null);
}

export function RunFacts({ details }: { details: RunDetails }) {
  const facts = runFacts(details);
  if (!facts.length) return null;
  return (
    <View className="flex-row flex-wrap gap-x-4 gap-y-2" testID="run-results-facts">
      {facts.map((fact) => (
        <View key={fact.key} accessible accessibilityLabel={fact.label} className="flex-row items-center gap-1.5">
          <Symbol name={fact.icon} size={15} tintColorClassName="accent-session-run" />
          <AppText textRole="footnote" weight="semibold" numeric tone="secondary">
            {fact.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Each kilometre's pace as a bar, the fastest marked. */
export function SplitsSection({ details }: { details: RunDetails }) {
  const rows = splitRows(details);
  if (!rows.length) return null;
  const showHeartRate = rows.some((row) => row.heartRate !== undefined);
  return (
    <View className="gap-3" testID="run-results-splits">
      <SectionTitle>{runResultsCopy.splits}</SectionTitle>
      <Card className="gap-2.5">
        <View className="flex-row items-center gap-3" {...hidden}>
          <Eyebrow className="w-7">km</Eyebrow>
          <View className="flex-1" />
          <Eyebrow className="w-14 text-right">/km</Eyebrow>
          {showHeartRate ? <Eyebrow className="w-10 text-right">bpm</Eyebrow> : null}
        </View>
        {rows.map((row, index) => (
          <View
            key={index}
            accessible
            accessibilityLabel={row.spoken}
            className="flex-row items-center gap-3"
            testID={`run-split-${index}`}
          >
            <AppText textRole="footnote" weight="semibold" numeric tone="secondary" className="w-7">
              {row.label}
            </AppText>
            <View className="h-3 flex-1 justify-center">
              <View
                className={cn("h-3 rounded-full", row.fastest ? "bg-session-run" : "bg-session-run/45")}
                // eslint-disable-next-line no-restricted-syntax -- the bar's length is the split's pace against the fastest.
                style={{ width: `${Math.max(8, row.share * 100)}%` }}
              />
            </View>
            <View className="w-14 flex-row items-center justify-end gap-1">
              {row.fastest ? <Symbol name="bolt.fill" size={11} tintColorClassName="accent-session-run" /> : null}
              <AppText textRole="footnote" weight={row.fastest ? "bold" : "medium"} numeric>
                {paceText(row.pace).replace(" /km", "")}
              </AppText>
            </View>
            {showHeartRate ? (
              <AppText textRole="footnote" numeric tone="muted" className="w-10 text-right">
                {row.heartRate ?? "–"}
              </AppText>
            ) : null}
          </View>
        ))}
      </Card>
    </View>
  );
}

/** The planned steps: the plan, what happened and the pace against its range. */
export function StepsSection({ details }: { details: RunDetails }) {
  const rows = stepRows(details);
  if (!rows.length) return null;
  return (
    <View className="gap-3" testID="run-results-steps">
      <SectionTitle>{runResultsCopy.steps}</SectionTitle>
      <Card className="gap-0 p-0">
        {rows.map((row, index) => {
          const pace = row.pace === undefined ? undefined : paceText(row.pace);
          const spoken = [
            `${row.name}, ${row.target}`,
            row.actual,
            pace
              ? `${pace.replace(" /km", " a kilometre")}${row.onPace === false ? ", outside the planned pace" : ""}`
              : undefined,
            row.heartRate ? `${row.heartRate} bpm` : undefined,
            row.ending,
          ];
          return (
            <View
              key={row.index}
              accessible
              accessibilityLabel={spoken.filter(Boolean).join(", ")}
              className={cn("flex-row items-center gap-3 px-4 py-3", index > 0 && "border-t border-border")}
              testID={`run-step-${row.index}`}
            >
              <StatusCircle state={row.reached ? "done" : "skipped"} hidden />
              <View className="flex-1 gap-0.5">
                <AppText weight="semibold" numberOfLines={1}>
                  {row.name}
                </AppText>
                <AppText textRole="label" tone="muted" numeric>
                  {row.target}
                </AppText>
              </View>
              <View className="items-end gap-0.5">
                <AppText weight="semibold" numeric>
                  {row.actual}
                </AppText>
                {pace ? (
                  <AppText
                    textRole="label"
                    weight="medium"
                    numeric
                    tone={row.onPace === undefined ? "muted" : row.onPace ? "done" : "missed"}
                  >
                    {pace}
                  </AppText>
                ) : null}
              </View>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

const measureText: Record<RunSeriesMeasure, { title: string; value: (y: number) => string }> = {
  pace: { title: runResultsCopy.pace, value: (y) => paceText(-y) },
  heartRate: { title: runResultsCopy.heartRate, value: (y) => `${Math.round(y)} bpm` },
  elevation: { title: runResultsCopy.elevation, value: (y) => `${Math.round(y)} m` },
  cadence: { title: runResultsCopy.cadence, value: (y) => `${Math.round(y)} spm` },
};

const measureUnit: Record<RunSeriesMeasure, string> = {
  pace: "a kilometre",
  heartRate: "bpm",
  elevation: "metres",
  cadence: "steps a minute",
};

/** The figure beside each chart's title. */
function measureSummary(details: RunDetails, measure: RunSeriesMeasure, distanceKm: number) {
  if (measure === "pace") {
    const average = seriesAverage(details, measure, distanceKm);
    return average === undefined ? undefined : paceText(average);
  }
  if (measure === "heartRate") return details.heartRate ? `${details.heartRate.average} bpm avg` : undefined;
  if (measure === "cadence") return details.cadence ? `${details.cadence} spm avg` : undefined;
  return details.ascentMetres === undefined ? undefined : `${Math.round(details.ascentMetres)} m up`;
}

const xText = (axis: "distance" | "time", x: number) =>
  axis === "distance" ? `${(Math.round(x * 10) / 10).toFixed(1)} km` : `${Math.round(x)} min`;

/**
 * Pace, heart rate, elevation and cadence stacked over the same distance,
 * or over moving time when the run has no distance. Pace draws faster
 * higher, with the run's average as a dotted guide.
 */
export function SeriesSection({ details, distanceKm }: { details: RunDetails; distanceKm: number }) {
  const line = useColor("--color-session-run");
  const guide = useColor("--color-foreground-muted");
  const selection = useSelectionColors();
  const charts = (["pace", "heartRate", "elevation", "cadence"] as const)
    .map((measure) => ({ measure, series: runSeries(details, measure) }))
    .filter((entry) => entry.series !== null);
  if (!charts.length) return null;
  const axis = charts[0]!.series!.axis;
  const end = Math.max(...charts.map((entry) => entry.series!.points.at(-1)!.x));
  return (
    <View className="gap-3" testID="run-results-series">
      <SectionTitle>{runResultsCopy.series}</SectionTitle>
      <Card className="gap-4">
        {charts.map(({ measure, series }) => {
          const text = measureText[measure];
          const points = series!.points.map((point) => ({ x: point.x, y: measure === "pace" ? -point.y : point.y }));
          // The dotted guide is the run's average pace, from its totals.
          const paceAverage = measure === "pace" ? seriesAverage(details, measure, distanceKm) : undefined;
          const average = paceAverage === undefined ? undefined : -paceAverage;
          const scale = chartScale(
            [...points.map((point) => point.y), ...(average === undefined ? [] : [average])],
            measure === "pace" ? 10 : 2,
          );
          const summary = measureSummary(details, measure, distanceKm);
          return (
            <View key={measure} className="gap-1" testID={`run-series-${measure}`}>
              <View className="flex-row items-baseline justify-between gap-2">
                <AppText textRole="footnote" weight="semibold">
                  {text.title}
                </AppText>
                {summary ? (
                  <AppText textRole="label" numeric tone="muted">
                    {summary}
                  </AppText>
                ) : null}
              </View>
              <SelectableChart
                height={84}
                label={text.title}
                audio={{
                  title: text.title,
                  summary: seriesSummary(details, measure, series!, distanceKm),
                  xTitle: axis === "distance" ? runResultsCopy.distance : runResultsCopy.movingTime,
                  xUnit: axis === "distance" ? "km" : "min",
                  yTitle: text.title,
                  yFormat: measure === "pace" ? "pace" : "number",
                  yUnit: measureUnit[measure],
                }}
                chart={{
                  kind: "line",
                  points,
                  guides: average === undefined ? [] : [average],
                  yMin: scale.base,
                  yMax: scale.base + scale.top,
                  dots: false,
                  labels: points.map((point) => ({ title: xText(axis, point.x), detail: text.value(point.y) })),
                  colors: { ...selection, line, guide },
                }}
              />
            </View>
          );
        })}
        <View className="flex-row justify-between" {...hidden}>
          <Eyebrow>{xText(axis, 0)}</Eyebrow>
          <Eyebrow>{xText(axis, end / 2)}</Eyebrow>
          <Eyebrow>{xText(axis, end)}</Eyebrow>
        </View>
      </Card>
    </View>
  );
}

const zoneColour = ["bg-run-warmup", "bg-run-recovery", "bg-run-easy", "bg-run-tempo", "bg-run-fast"] as const;

/** Time in each heart-rate zone, from a maximum estimated from age. */
export function ZonesSection({
  details,
  age,
  onAddAge,
}: {
  details: RunDetails;
  age: number | null | undefined;
  onAddAge: () => void;
}) {
  if (!details.heartRate && !details.series.some((point) => point.hr !== undefined)) return null;
  const zones = heartRateZones(details, age);
  return (
    <View className="gap-3" testID="run-results-zones">
      <SectionTitle>{runResultsCopy.zones}</SectionTitle>
      <Card className="gap-3">
        {zones ? (
          <>
            <View className="h-3 flex-row gap-0.5 overflow-hidden rounded-full" {...hidden}>
              {zones.zones
                .filter((zone) => zone.share > 0)
                .map((zone) => (
                  <View
                    key={zone.zone}
                    className={zoneColour[zone.zone - 1]}
                    // eslint-disable-next-line no-restricted-syntax -- each zone's width is its share of the run.
                    style={{ flexGrow: zone.share, flexBasis: 0 }}
                  />
                ))}
            </View>
            {zones.zones.map((zone) => (
              <View
                key={zone.zone}
                accessible
                accessibilityLabel={`Zone ${zone.zone}, from ${zone.from} bpm: ${formatRunClock(zone.seconds)}, ${Math.round(zone.share * 100)}%`}
                className="flex-row items-center gap-3"
                testID={`run-zone-${zone.zone}`}
              >
                <View className={cn("size-3 rounded-full", zoneColour[zone.zone - 1])} />
                <AppText textRole="footnote" weight="semibold" className="w-8">
                  Z{zone.zone}
                </AppText>
                <AppText textRole="label" numeric tone="muted" className="w-16">
                  {zone.from}+ bpm
                </AppText>
                <View className="h-2 flex-1 overflow-hidden rounded-full bg-border">
                  <View
                    className={cn("h-full rounded-full", zoneColour[zone.zone - 1])}
                    // eslint-disable-next-line no-restricted-syntax -- the bar's length is the zone's share of the run.
                    style={{ width: `${zone.share * 100}%` }}
                  />
                </View>
                <AppText textRole="footnote" weight="medium" numeric className="w-12 text-right">
                  {formatRunClock(zone.seconds)}
                </AppText>
              </View>
            ))}
            <AppText textRole="label" tone="muted" testID="run-zones-basis">
              {runResultsCopy.zonesFrom(zones.maxHeartRate)}
            </AppText>
          </>
        ) : (
          <View className="flex-row items-center gap-3">
            <Symbol name="person.crop.circle" size={18} tintColorClassName="accent-foreground-muted" />
            <AppText
              textRole="footnote"
              tone="secondary"
              className="flex-1"
              accessibilityRole="link"
              onPress={onAddAge}
              testID="run-zones-need-age"
            >
              {runResultsCopy.zonesNeedAge}
            </AppText>
          </View>
        )}
      </Card>
    </View>
  );
}
