import type { RunDetails } from "@bent/fitness-contracts/run-details";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import {
  heartRateZoneOf,
  heartRateZones,
  runResultsCopy,
  splitRows,
  stepRows,
} from "@bent/fitness-contracts/run-results";
import type { HeartRateZone } from "@bent/fitness-contracts/run-results";
import { memo, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Skeleton } from "../../ui/Skeleton";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import type { SFSymbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { useColor } from "../../ui/charts";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { paceRampColour, splitBarShares, stepTrackScale } from "./runColours";

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants" } as const;

/** Zone 1 to zone 5's colours, as classes. */
const zoneClass = ["bg-run-warmup", "bg-run-recovery", "bg-run-easy", "bg-run-tempo", "bg-run-fast"] as const;

const pace = (seconds: number) => runPace(Math.round(seconds));

/** The pace ramp's three colours, slow to fast, from the theme. */
export function usePaceRamp(): readonly [string, string, string] {
  const slow = useColor("--color-pace-slow") ?? "#78c4de";
  const mid = useColor("--color-pace-mid") ?? "#1288b2";
  const fast = useColor("--color-pace-fast") ?? "#053a54";
  return useMemo(() => [slow, mid, fast] as const, [slow, mid, fast]);
}

/**
 * A section's card. The section's name is a heading only VoiceOver reads:
 * the card's content shows what it is.
 */
export function ResultSection({
  label,
  children,
  flush,
  footer,
  testID,
}: {
  /** The heading VoiceOver reads; nothing shows on screen. */
  label?: string;
  children: ReactNode;
  /** Rows run to the card's edges. */
  flush?: boolean;
  /** Below the card, such as a hint. */
  footer?: ReactNode;
  testID?: string;
}) {
  return (
    <View data-slot="result-section" className="px-4 pt-4" testID={testID}>
      {label ? (
        <View className="absolute top-0 left-0 size-px overflow-hidden">
          <AppText accessibilityRole="header" className="w-60">
            {label}
          </AppText>
        </View>
      ) : null}
      <View
        className={cn("overflow-hidden rounded-2xl border border-border bg-card border-continuous", !flush && "p-3")}
      >
        {children}
      </View>
      {footer}
    </View>
  );
}

/** Small-caps text for column heads and keys. */
function Head({ children, className }: { children: string; className?: string }) {
  return (
    <AppText weight="bold" tone="muted" className={cn("text-[10px] leading-3 tracking-[1.4px] uppercase", className)}>
      {children}
    </AppText>
  );
}

type FactKey = "heartRate" | "climb" | "energy" | "weather" | "effort";
type Fact = { icon: SFSymbol; text: string; label: string; key: FactKey };

/** The run's other figures, as icons with numbers. */
function runFacts(details: RunDetails): Fact[] {
  const facts: (Fact | null)[] = [
    details.heartRate
      ? {
          key: "heartRate",
          icon: "heart",
          text: `${details.heartRate.average}`,
          label: `Average heart rate ${details.heartRate.average} bpm, highest ${details.heartRate.maximum}`,
        }
      : null,
    details.ascentMetres !== undefined
      ? {
          key: "climb",
          icon: "mountain.2",
          text: `${Math.round(details.ascentMetres)} m`,
          label: `Climbed ${Math.round(details.ascentMetres)} metres`,
        }
      : null,
    details.energyKcal !== undefined
      ? {
          key: "energy",
          icon: "flame",
          text: `${Math.round(details.energyKcal)}`,
          label: `${Math.round(details.energyKcal)} kilocalories`,
        }
      : null,
    details.weather
      ? {
          key: "weather",
          icon: "cloud.sun",
          text: `${Math.round(details.weather.celsius)}°`,
          label: [
            details.weather.condition,
            `${Math.round(details.weather.celsius)} degrees`,
            details.weather.humidityPercent === undefined
              ? undefined
              : `${Math.round(details.weather.humidityPercent)}% humidity`,
          ]
            .filter(Boolean)
            .join(", "),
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
  ];
  return facts.filter((fact) => fact !== null);
}

const factsRowClass = "mt-3 flex-row flex-wrap gap-x-3 gap-y-1";
const factClass = "flex-row items-center gap-1";
const factTextClass = "font-mono text-[13px] leading-4";

/**
 * Each figure's slot: at least as wide as this text in the current text
 * size, while loading and once loaded. A full line of figures then wraps
 * onto the same rows as its skeleton.
 */
const factSlots: Record<FactKey, string> = {
  heartRate: "000",
  climb: "000 m",
  energy: "0000",
  weather: "00°",
  effort: "00/10",
};

/** A figure's text in its slot. The slot's text has no height, so it only sets the width. */
function FactText({ slot, text }: { slot: FactKey; text: string }) {
  return (
    <View>
      <AppText tone="muted" numeric className={factTextClass}>
        {text}
      </AppText>
      <AppText numeric className={cn(factTextClass, "h-0 opacity-0")} {...hidden}>
        {factSlots[slot]}
      </AppText>
    </View>
  );
}

/**
 * Holds the figures' line while the details load: one placeholder per
 * figure, each in its figure's slot, so it grows with the text size and
 * wraps like a full line of figures.
 */
function FactsSkeleton() {
  return (
    <View className={factsRowClass} {...hidden} testID="run-results-facts-loading">
      {Object.values(factSlots).map((text, index) => (
        <View key={index} className={factClass}>
          <View className="size-[15px]" />
          <AppText numeric className={cn(factTextClass, "opacity-0")}>
            {text}
          </AppText>
          <Skeleton className="absolute inset-0" />
        </View>
      ))}
    </View>
  );
}

/** One large figure with its unit in small caps beneath. */
function BigFact({
  value,
  unit,
  icon,
  label,
  stacked,
}: {
  value: string;
  unit: string;
  icon: SFSymbol;
  label: string;
  stacked: boolean;
}) {
  return (
    <View accessible accessibilityLabel={label} className={stacked ? undefined : "flex-1"}>
      <AppText weight="semibold" numeric className="font-mono text-[26px] leading-[28px] tracking-tight">
        {value}
      </AppText>
      <View className="mt-1.5 flex-row items-center gap-1">
        <Symbol name={icon} size={13} tintColorClassName="accent-foreground-muted" />
        <AppText weight="semibold" tone="muted" className="text-[11px] leading-[14px] tracking-[1.5px] uppercase">
          {unit}
        </AppText>
      </View>
    </View>
  );
}

/**
 * The run's header: when, the session's name with its Done circle, the
 * distance, moving time and pace as large figures, and the other figures
 * as icons. A 4-point run-colour edge closes it.
 */
export function RunHeader({
  when,
  title,
  distanceKm,
  movingSeconds,
  details,
  factsLoading,
  onTitleLayout,
  children,
}: {
  when: string;
  title: string;
  distanceKm: number;
  movingSeconds: number;
  details?: RunDetails;
  /** Holds the other figures' line while the details load, so the actions below stay put. */
  factsLoading?: boolean;
  /** Where the title ends, so the bar can show it once it scrolls away. */
  onTitleLayout?: (bottom: number) => void;
  /** Below the figures, such as the run's actions. */
  children?: ReactNode;
}) {
  const distance = (Math.round(distanceKm * 100) / 100).toFixed(2);
  const average = distanceKm > 0 ? pace(movingSeconds / distanceKm) : undefined;
  const facts = details ? runFacts(details) : [];
  // At accessibility sizes the figures stack, so each keeps its whole line.
  const stacked = useLargeText();
  return (
    <View className="border-b-4 border-session-run px-4 pt-5 pb-4" testID="run-results-hero">
      <AppText weight="semibold" tone="muted" numeric className="font-mono text-[13px] leading-4">
        {when}
      </AppText>
      <View
        className="mt-1.5 flex-row items-center gap-3"
        onLayout={({ nativeEvent: { layout } }) => onTitleLayout?.(layout.y + layout.height)}
      >
        <AppText
          weight="heavy"
          accessibilityRole="header"
          className="flex-1 text-[30px] leading-[32px] tracking-heading"
          numberOfLines={2}
        >
          {title}
        </AppText>
        <StatusCircle state="done" size={24} surface="screen" label={`${when}, ${title}, done`} />
      </View>
      <View className={stacked ? "mt-4 gap-3" : "mt-4 flex-row gap-3"} testID="run-results-stats">
        <BigFact
          value={distance}
          unit="km"
          icon="point.topleft.down.to.point.bottomright.curvepath"
          label={`${runResultsCopy.distance} ${distance} kilometres`}
          stacked={stacked}
        />
        <BigFact
          value={formatRunClock(movingSeconds)}
          unit="moving"
          icon="timer"
          label={`${runResultsCopy.movingTime} ${formatRunClock(movingSeconds)}`}
          stacked={stacked}
        />
        <BigFact
          value={average ?? "–"}
          unit="/km"
          icon="gauge.with.needle"
          label={`${runResultsCopy.averagePace} ${average ? `${average} a kilometre` : "none"}`}
          stacked={stacked}
        />
      </View>
      {facts.length ? (
        <View className={factsRowClass} testID="run-results-facts">
          {facts.map((fact) => (
            <View key={fact.key} accessible accessibilityLabel={fact.label} className={factClass}>
              <Symbol name={fact.icon} size={15} tintColorClassName="accent-foreground-muted" />
              <FactText slot={fact.key} text={fact.text} />
            </View>
          ))}
        </View>
      ) : factsLoading ? (
        <FactsSkeleton />
      ) : null}
      {children}
    </View>
  );
}

/** The map's key: the pace range on the ramp. */
export function RouteLegend({ range }: { range: { fast: number; slow: number } }) {
  const ramp = usePaceRamp();
  return (
    <View
      className="flex-row items-center gap-2 self-start rounded-full border border-border bg-card px-3 py-1.5 shadow-sm"
      {...hidden}
      testID="run-results-route-legend"
    >
      <AppText weight="semibold" tone="muted" className="text-[11px] leading-[14px]">
        {runResultsCopy.pace}
      </AppText>
      <AppText weight="semibold" numeric className="font-mono text-[11px] leading-[14px]">
        {pace(range.slow)}
      </AppText>
      <View className="h-1.5 w-16 flex-row overflow-hidden rounded-full">
        {Array.from({ length: 16 }, (_, index) => (
          <View
            key={index}
            className="flex-1"
            // eslint-disable-next-line no-restricted-syntax -- the ramp's colours come from the theme at runtime.
            style={{
              backgroundColor: paceRampColour(range.slow - ((range.slow - range.fast) * index) / 15, range, ramp),
            }}
          />
        ))}
      </View>
      <AppText weight="semibold" numeric className="font-mono text-[11px] leading-[14px]">
        {pace(range.fast)}
      </AppText>
    </View>
  );
}

/** Stripes in a hatched bar, 6 points apart: enough for any bar width. */
const stripeGap = 6;

/** A hatched bar for the part kilometre the run ended with, striped across its measured width. */
function Hatched({ color }: { color: string }) {
  const [width, setWidth] = useState(0);
  const stripes = Math.ceil(width / stripeGap) + 2;
  return (
    <View
      className="absolute inset-0 overflow-hidden"
      onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}
    >
      {Array.from({ length: stripes }, (_, index) => (
        <View
          key={index}
          className="absolute -top-1 h-5 w-[3px] rotate-45"
          // eslint-disable-next-line no-restricted-syntax -- each stripe's place and the split's pace colour are runtime values.
          style={{ left: index * stripeGap - 4, backgroundColor: color }}
        />
      ))}
    </View>
  );
}

/**
 * Each kilometre's pace as a bar on one speed scale, coloured on the map's
 * ramp, with the elevation change and heart rate. The fastest whole
 * kilometre has a bolt; the part kilometre at the end is hatched.
 */
export const SplitsSection = memo(function SplitsSection({
  details,
  range,
  zoneStarts,
}: {
  details: RunDetails;
  range: { fast: number; slow: number } | null;
  zoneStarts: number[];
}) {
  const ramp = usePaceRamp();
  // At accessibility sizes the columns can't fit side by side: each split
  // puts its pace on one line and its climb and heart rate, with units, on
  // the next.
  const large = useLargeText();
  const rows = splitRows(details);
  if (!rows.length) return null;
  const shares = splitBarShares(rows.map((row) => row.pace));
  const colourRange = range ?? {
    fast: Math.min(...rows.map((row) => row.pace)),
    slow: Math.max(...rows.map((row) => row.pace)),
  };
  const showElevation = rows.some((row) => row.elevationChange !== undefined);
  const showHeartRate = rows.some((row) => row.heartRate !== undefined);
  return (
    <ResultSection label={runResultsCopy.splits} testID="run-results-splits">
      {large ? null : (
        <View className="flex-row items-center pb-1.5" {...hidden}>
          <Head className="w-10">Km</Head>
          <Head className="flex-1">Pace /km</Head>
          {showElevation ? <Head className="w-14 text-right">Elev</Head> : null}
          {showHeartRate ? <Head className="w-14 text-right">BPM</Head> : null}
        </View>
      )}
      {rows.map((row, index) => {
        const color = paceRampColour(row.pace, colourRange, ramp);
        const change = row.elevationChange;
        const climb = change === undefined ? "–" : `${change >= 0 ? "+" : "−"}${Math.abs(Math.round(change))} m`;
        // At accessibility sizes the distance and pace share a line that can wrap, and the bar takes the next.
        const label = (
          <AppText weight="semibold" numeric className={cn("font-mono text-[13px] leading-4", !large && "w-10")}>
            {large ? `${row.label} km` : row.label}
          </AppText>
        );
        const bar = (
          <View
            className="h-3 overflow-hidden rounded-[4px] rounded-l-sm"
            // eslint-disable-next-line no-restricted-syntax -- the bar's length is the split's speed and its colour the pace's place on the ramp.
            style={{ width: `${shares[index]! * 62}%`, backgroundColor: row.partial ? undefined : color }}
          >
            {row.partial ? <Hatched color={color} /> : null}
          </View>
        );
        const paceText = (
          <AppText
            weight="semibold"
            numeric
            tone={row.partial ? "muted" : "default"}
            className="font-mono text-[13px] leading-4"
          >
            {pace(row.pace)}
            {large ? (
              <AppText weight="medium" tone="muted" className="text-[11px]">
                {" /km"}
              </AppText>
            ) : null}
          </AppText>
        );
        const bolt =
          row.fastest && !row.partial ? (
            <Symbol name="bolt.fill" size={11} tintColorClassName="accent-foreground" />
          ) : null;
        return (
          <View
            key={index}
            accessible
            accessibilityLabel={row.spoken}
            className={cn("border-t border-border py-2", large ? "gap-1" : "flex-row items-center")}
            testID={`run-split-${index}`}
          >
            {large ? (
              <>
                <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                  {label}
                  {paceText}
                  {bolt}
                </View>
                {bar}
              </>
            ) : (
              <View className="flex-1 flex-row items-center">
                {label}
                <View className="flex-1 flex-row items-center gap-2 pr-3">
                  {bar}
                  {paceText}
                  {bolt}
                </View>
              </View>
            )}
            <View className={cn("flex-row items-center", large ? "flex-wrap gap-x-4 gap-y-1" : undefined)}>
              {showElevation ? (
                <AppText
                  tone="muted"
                  numeric
                  className={cn("font-mono text-xs leading-4", !large && "w-14 text-right")}
                >
                  {climb}
                </AppText>
              ) : null}
              {showHeartRate ? (
                <View className={cn("flex-row items-center gap-1.5", !large && "w-14 justify-end")}>
                  {row.heartRate !== undefined && zoneStarts.length ? (
                    <View
                      className={cn("size-2 rounded-full", zoneClass[heartRateZoneOf(row.heartRate, zoneStarts) - 1])}
                    />
                  ) : null}
                  <AppText numeric className="font-mono text-xs leading-4">
                    {row.heartRate === undefined ? "–" : large ? `${row.heartRate} bpm` : row.heartRate}
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>
        );
      })}
    </ResultSection>
  );
});

/**
 * The planned steps: whether each reached its target, the plan and its
 * range, and the pace on one shared track with the target band, its dot in
 * the done colour inside the band and the missed colour outside it.
 */
export const StepsSection = memo(function StepsSection({ details }: { details: RunDetails }) {
  // At accessibility sizes the track's labels can't fit, and each step puts
  // its pace under its name so the name keeps whole lines.
  const large = useLargeText();
  // The track's width and the "faster" label's, so ticks that would touch the label give way.
  const [header, setHeader] = useState({ track: 0, faster: 0 });
  const rows = stepRows(details);
  const steps = details.steps ?? [];
  if (!rows.length) return null;
  const recorded = rows.flatMap((row) => (row.pace === undefined ? [] : [row.pace]));
  const targets = steps.flatMap((step) => (step.pace ? [step.pace.fast, step.pace.slow] : []));
  const scale = recorded.length || targets.length ? stepTrackScale(recorded, targets) : null;
  const percent = (value: number) => `${value * 100}%` as const;
  return (
    <ResultSection label={runResultsCopy.steps} flush testID="run-results-steps">
      {scale && !large ? (
        <View className="px-3 pt-2.5 pb-1" {...hidden}>
          <View
            className="ml-[30px] h-4"
            onLayout={({ nativeEvent: { layout } }) => setHeader((last) => ({ ...last, track: layout.width }))}
          >
            {scale.ticks
              .filter(
                (tick) =>
                  header.track > 0 &&
                  header.faster > 0 &&
                  scale.at(tick) * header.track + tickHalfWidth + 4 <= header.track - header.faster,
              )
              .map((tick) => (
                <AppText
                  key={tick}
                  tone="muted"
                  numeric
                  className="absolute w-10 -translate-x-5 text-center font-mono text-[10px] leading-3"
                  // eslint-disable-next-line no-restricted-syntax -- each label sits at its pace on the track.
                  style={{ left: percent(scale.at(tick)) }}
                >
                  {pace(tick)}
                </AppText>
              ))}
            <AppText
              tone="muted"
              className="absolute right-0 font-mono text-[10px] leading-3"
              onLayout={({ nativeEvent: { layout } }) => setHeader((last) => ({ ...last, faster: layout.width }))}
            >
              {`${runResultsCopy.faster} →`}
            </AppText>
          </View>
        </View>
      ) : null}
      {rows.map((row) => {
        const range = steps.find((step) => step.index === row.index)?.pace;
        const state = row.reached ? "done" : "skipped";
        const verdict =
          row.paceTarget === undefined
            ? undefined
            : row.paceTarget === "onTarget"
              ? "within the target"
              : `${row.offSeconds} s ${row.paceTarget} than the target`;
        const spoken = [
          `${row.name}, ${row.target}, ${row.reached ? "done" : "skipped"}.`,
          row.actual,
          row.pace === undefined ? undefined : `${pace(row.pace)} a kilometre`,
          verdict,
        ]
          .filter(Boolean)
          .join(", ");
        const dot =
          row.paceTarget === undefined
            ? "bg-foreground-muted"
            : row.paceTarget === "onTarget"
              ? "bg-done"
              : "bg-missed";
        const stepResult = (
          <View className={large ? "items-start" : "items-end"}>
            {row.pace !== undefined ? (
              <AppText weight="semibold" numeric className="font-mono text-[15px] leading-[18px]">
                {pace(row.pace)}
                <AppText weight="medium" tone="muted" className="text-[11px]">
                  {" /km"}
                </AppText>
              </AppText>
            ) : null}
            <AppText tone="muted" numeric className="font-mono text-[11px] leading-[14px]">
              {row.offSeconds ? `${row.actual} · +${row.offSeconds} s` : row.actual}
            </AppText>
          </View>
        );
        return (
          <View
            key={row.index}
            accessible
            accessibilityLabel={`${spoken}.`}
            className="border-t border-border px-3 py-2.5"
            testID={`run-step-${row.index}`}
          >
            <View className={cn("flex-row gap-2.5", large ? "items-start" : "items-center")}>
              <StatusCircle state={state} hidden />
              <View className={cn("min-w-0 flex-1", large && "gap-1")}>
                <AppText weight="semibold" numberOfLines={large ? undefined : 1} className="text-[15px] leading-[18px]">
                  {row.name}
                </AppText>
                <AppText tone="muted" numeric className="font-mono text-[11px] leading-[14px]">
                  {row.paceRange ? `${row.target} · ${row.paceRange}` : row.target}
                </AppText>
                {large ? stepResult : null}
              </View>
              {large ? null : stepResult}
            </View>
            {scale && row.pace !== undefined ? (
              <View className="mt-1.5 ml-[30px] h-5 justify-center" {...hidden}>
                <View className="h-px bg-border-strong" />
                {range ? (
                  <View
                    className="absolute top-0.5 bottom-0.5 rounded-[4px] border border-session-run/40 bg-session-run/20"
                    // eslint-disable-next-line no-restricted-syntax -- the band spans the step's planned range on the track.
                    style={{
                      left: percent(scale.at(range.slow)),
                      width: percent(scale.at(range.fast) - scale.at(range.slow)),
                    }}
                  />
                ) : null}
                <View
                  className={cn("absolute size-3 -translate-x-1.5 rounded-full border-2 border-card", dot)}
                  // eslint-disable-next-line no-restricted-syntax -- the dot sits at the step's pace on the track.
                  style={{ left: percent(scale.at(row.pace)) }}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </ResultSection>
  );
});

/** Half a step-track tick label's width: the labels are 40 points wide, centred on their pace. */
const tickHalfWidth = 20;

/** Zone 5 down to zone 1, each with its range, time and share. */
function ZoneRow({ zone }: { zone: HeartRateZone }) {
  const large = useLargeText();
  const range = zone.to === undefined ? `${zone.from}+` : `${zone.from}–${zone.to}`;
  const share = Math.round(zone.share * 100);
  return (
    <View
      accessible
      accessibilityLabel={`Zone ${zone.zone}, ${zone.name}, ${range} bpm: ${formatRunClock(zone.seconds)}, ${share}%`}
      // At accessibility text sizes the name and range take their own line.
      className={cn("flex-row items-center gap-2 py-1.5", large && "flex-wrap")}
      testID={`run-zone-${zone.zone}`}
    >
      <View className={cn("size-2.5 rounded-full", zoneClass[zone.zone - 1])} />
      <AppText weight="semibold" numeric className="w-7 font-mono text-xs leading-4">
        Z{zone.zone}
      </AppText>
      <AppText
        numberOfLines={large ? undefined : 1}
        className={cn("flex-1 text-[13px] leading-4", large && "basis-3/4")}
      >
        {zone.name}{" "}
        <AppText tone="muted" numeric className="font-mono text-[11px]">
          {range}
        </AppText>
      </AppText>
      <AppText weight="semibold" numeric className="font-mono text-[13px] leading-4">
        {formatRunClock(zone.seconds)}
      </AppText>
      <AppText tone="muted" numeric className="w-11 text-right font-mono text-xs leading-4">
        {share}%
      </AppText>
    </View>
  );
}

/** Time in each heart-rate zone, from a maximum estimated from age. */
export const ZonesSection = memo(function ZonesSection({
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
  // With an age set, no zones means no heart-rate samples to place in them: nothing to add.
  if (!zones && age) return null;
  return (
    <ResultSection label={runResultsCopy.zones} testID="run-results-zones">
      {zones ? (
        <>
          <View
            className="h-3 flex-row gap-0.5"
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Time in heart-rate zones: ${zones.zones.map((zone) => `zone ${zone.zone} ${Math.round(zone.share * 100)}%`).join(", ")}`}
          >
            {zones.zones
              .filter((zone) => zone.share > 0)
              .map((zone) => (
                <View
                  key={zone.zone}
                  className={cn("rounded-[4px]", zoneClass[zone.zone - 1])}
                  // eslint-disable-next-line no-restricted-syntax -- each zone's width is its share of the run.
                  style={{ flexGrow: zone.seconds, flexBasis: 0 }}
                />
              ))}
          </View>
          <View className="mt-2">
            {[...zones.zones].reverse().map((zone, index) => (
              <View key={zone.zone} className={cn(index > 0 && "border-t border-border")}>
                <ZoneRow zone={zone} />
              </View>
            ))}
          </View>
          <AppText tone="muted" className="mt-2 text-xs leading-4" testID="run-zones-basis">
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
    </ResultSection>
  );
});
