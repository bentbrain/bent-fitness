import { useHeaderHeight } from "@react-navigation/elements";
import { useRef, useState } from "react";
import { AccessibilityInfo, Alert, View } from "react-native";
import { weighInCopy, weighInRefusal, weighInValue } from "@bent/fitness-contracts/bodyweight";
import { displayLoad, formatDate, formatShortDate } from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import { dailyWeights, defaultWeightChartRange, weightChartRanges } from "@bent/fitness-contracts/progress";
import type { WeightChartRange } from "@bent/fitness-contracts/progress";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { DateField, NumberField, Segmented } from "../../ui/Form";
import { Card, Notice, Screen } from "../../ui/Layout";
import type { ScrollHandle } from "../../ui/Layout";
import { ListRow, ListSection } from "../../ui/List";
import { AppText } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { DateNav } from "../shared/DateNav";
import { TrendChart } from "./charts";
import {
  bodyChart,
  daysBetween,
  parseWeighIn,
  removeWeighIn,
  restoreWeighIn,
  roundedWeight,
  saveWeighIn,
  seenWeighIn,
  shownWeight,
  weighInLabels,
  weighInEdit,
  weighInMovedOn,
  weighInOn,
} from "./summary";
import type { SeenWeighIn, Weigh, WeighInEdit } from "./summary";

/**
 * The last removal on this screen, shown where Remove was pressed: the
 * day's weigh-in or All weigh-ins. Undo brings back `undo` once.
 */
type Removal = { from: "day" | "all"; message: string; problem: boolean; undo?: SeenWeighIn };

export function BodyScreen() {
  const { sync, settings, date, setDate } = useConfiguredAccount();
  const units = settings.units;
  const [formDate, setFormDate] = useState(date);
  const [weight, setWeight] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [range, setRange] = useState<WeightChartRange>(defaultWeightChartRange);
  const [refreshing, setRefreshing] = useState(false);
  const scroll = useRef<ScrollHandle>(null);
  const headerHeight = useHeaderHeight();
  // The version of the weigh-in Edit opened; saving checks it's still current.
  const [editing, setEditing] = useState<WeighInEdit>();
  const [lastRemoval, setRemoval] = useState<Removal & { editorReset: number }>();
  // Choosing the cloud version discards queued changes, but leaves form input intact.
  const removal = lastRemoval?.editorReset === sync.editorReset ? lastRemoval : undefined;
  // A new day starts a fresh form and chart range, as the web page does for each date. The
  // screen itself stays, so the date card keeps VoiceOver on the step.
  const [formDay, setFormDay] = useState(date);
  if (formDay !== date) {
    setFormDay(date);
    setFormDate(date);
    setWeight("");
    setError("");
    setSaved("");
    setShowAll(false);
    setRange(defaultWeightChartRange);
    setEditing(undefined);
    setRemoval(undefined);
  }

  const daily = dailyWeights(sync.records);
  const chart = bodyChart(daily, range);
  const onDay = weighInOn(sync.records, date);

  function save() {
    const result = parseWeighIn(formDate, weight, units);
    if ("error" in result) {
      setError(result.error);
      setSaved("");
      haptic("error");
      return;
    }
    const outcome = saveWeighIn(sync, sync.getRecords(), result.data, editing);
    if (outcome.result === "saved") {
      setEditing(undefined);
      setRemoval(undefined);
      haptic("success");
      setSaved(weighInCopy.saved(result.data.kg, units, result.data.date));
      setFormDate(date);
      setWeight("");
      setError("");
    } else if ("edit" in outcome) {
      // A second Save replaces only the version now shown for the form's date.
      setEditing(outcome.edit);
      haptic("error");
      setSaved("");
      setError(weighInRefusal(outcome.result, result.data.date));
    } else {
      haptic("error");
      setError(weighInCopy.saveFailed);
    }
  }
  /** Shows what a removal or its Undo did, where Remove was pressed, and reads it out with VoiceOver. */
  function showRemoval(next: Removal) {
    setRemoval({ ...next, editorReset: sync.editorReset });
    AccessibilityInfo.announceForAccessibility(next.message);
  }
  function remove(weigh: Weigh, from: Removal["from"]) {
    const seen = seenWeighIn(sync.records, weigh.id);
    haptic("warning");
    Alert.alert(weighInCopy.removeTitle, weighInCopy.removeQuestion(weigh.date), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          const outcome = removeWeighIn(sync, seen);
          if (outcome === "saved") {
            haptic("success");
            setSaved("");
            setError("");
            showRemoval({ from, message: weighInCopy.removed(weigh.date), problem: false, undo: seen });
          } else {
            setRemoval(undefined);
            if (outcome === "failed") return;
            haptic("error");
            setSaved("");
            setError(outcome === "changed" ? weighInMovedOn.removeChanged : weighInMovedOn.removeRemoved);
          }
        },
      },
    ]);
  }
  /**
   * Brings back the removed weigh-in once. When a weigh-in for its date
   * arrived since, that one stays; when saving fails, Undo stays to try
   * again.
   */
  function undo(from: Removal["from"], removed: SeenWeighIn) {
    const outcome = restoreWeighIn(sync, sync.getRecords(), removed);
    const { date: day, kg } = removed.data;
    haptic(outcome === "saved" ? "success" : "error");
    showRemoval({
      from,
      problem: outcome !== "saved",
      message:
        outcome === "saved"
          ? weighInCopy.restored(kg, units, day)
          : outcome === "exists"
            ? weighInCopy.restoreExists(day)
            : weighInCopy.restoreFailed,
      undo: outcome === "failed" ? removed : undefined,
    });
  }
  /** What the last removal from `from` did, as a row of its list, with Undo while it can be undone. */
  function removalNotice(from: Removal["from"]) {
    if (removal?.from !== from) return null;
    const removed = removal.undo;
    return (
      <Notice
        tone={removal.problem ? "warning" : "success"}
        className="rounded-none border-0"
        testID={`body-removal-${from}`}
        action={
          removed ? (
            <Button
              label={weighInCopy.undo}
              icon="arrow.uturn.backward"
              tone="tinted"
              size="compact"
              accessibilityLabel={weighInCopy.undoLabel(removed.data.date)}
              onPress={() => undo(from, removed)}
              testID={`body-undo-${from}`}
            />
          ) : undefined
        }
      >
        {removal.message}
        {removal.problem && removed && sync.error ? ` ${sync.error}` : null}
      </Notice>
    );
  }
  function edit(weigh: Weigh) {
    setEditing(weighInEdit(sync.records, weigh.date));
    setRemoval(undefined);
    setFormDate(weigh.date);
    setWeight(weighInValue(weigh.kg, units));
    setSaved("");
    setError("");
  }
  /** Shows a day chosen from All weigh-ins, from the date card at the top. */
  function showDay(day: string) {
    setDate(day);
    // The list closes as the day changes. UIKit rests the top of the
    // content below the transparent header, at -headerHeight.
    scroll.current?.scrollTo({ y: -headerHeight, animated: true });
  }
  async function refresh() {
    setRefreshing(true);
    try {
      await sync.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Screen
      testID="screen-body"
      scrollRef={scroll}
      // Lets a scroll reach the top above the content, under the transparent header.
      scrollToOverflowEnabled
      onRefresh={() => void refresh()}
      refreshing={refreshing}
    >
      <DateNav screen="body" />

      <Card testID="body-chart">
        <AppText textRole="caption" weight="medium" tone="muted" className="uppercase">
          Latest 7 weigh-ins · average
        </AppText>
        <View className="flex-row items-baseline gap-1.5">
          <AppText textRole="display" weight="bold" numeric testID="body-average">
            {chart.average !== null ? roundedWeight(chart.average, units) : "—"}
          </AppText>
          <AppText tone="muted">{units}</AppText>
        </View>
        {chart.points.length > 0 ? (
          <Segmented
            label="Chart range"
            options={[...weightChartRanges]}
            value={range}
            onChange={setRange}
            testID="body-range"
          />
        ) : null}
        {chart.points.length > 0 && chart.lowest !== null && chart.highest !== null ? (
          <BodyChart
            points={chart.points}
            trend={chart.trend}
            lowest={chart.lowest}
            highest={chart.highest}
            units={units}
          />
        ) : (
          <AppText tone="muted">Add your first weigh-in to start the chart.</AppText>
        )}
      </Card>
      {chart.points.length > 0 ? (
        <AppText textRole="footnote" tone="muted" className="px-1">
          Solid line: each weigh-in. Dashed line: average of up to 7 weigh-ins ending on that date. Dotted lines mark
          your highest and lowest weigh-ins in this view.
        </AppText>
      ) : null}

      <ListSection title={weighInCopy.day(date)}>
        {onDay ? (
          <ListRow
            label={shownWeight(onDay.kg, units)}
            description={formatDate(onDay.date)}
            icon="scalemass"
            trailing={
              <View className="flex-row gap-1">
                <Button
                  label="Edit"
                  tone="tinted"
                  size="compact"
                  accessibilityLabel={weighInCopy.edit(onDay.date)}
                  onPress={() => edit(onDay)}
                />
                <Button
                  label="Remove"
                  tone="plain"
                  size="compact"
                  accessibilityLabel={weighInCopy.remove(onDay.date)}
                  onPress={() => remove(onDay, "day")}
                />
              </View>
            }
            testID="body-day-entry"
          />
        ) : (
          <ListRow label={weighInCopy.none} testID="body-day-empty" />
        )}
        {removalNotice("day")}
      </ListSection>

      <Card testID="body-form">
        <AppText textRole="headline" weight="semibold" accessibilityRole="header">
          {weighInCopy.form}
        </AppText>
        <DateField label="Date" value={formDate} onChange={setFormDate} testID="body-form-date" />
        <NumberField
          label={`Weight · ${units}`}
          unit={units}
          value={weight}
          onChangeText={(text) => {
            setWeight(text);
            setError("");
          }}
          hint={weighInCopy.hint(units)}
          error={error || null}
          testID="body-weight"
        />
        <Button label={weighInCopy.save} icon="checkmark" onPress={save} fullWidth testID="body-save" />
        {saved ? (
          <Notice tone="success" testID="body-saved">
            {saved}
          </Notice>
        ) : null}
      </Card>

      <ListSection
        title="All weigh-ins"
        trailing={
          daily.length ? (
            <AppText
              textRole="footnote"
              weight="semibold"
              tone="primary"
              accessibilityRole="button"
              accessibilityState={{ expanded: showAll }}
              onPress={() => {
                haptic("selection");
                setShowAll((value) => !value);
              }}
              testID="body-toggle-all"
            >
              {showAll ? "Hide" : `Show ${daily.length}`}
            </AppText>
          ) : undefined
        }
      >
        {removalNotice("all")}
        {!daily.length ? <ListRow label="Your weigh-ins will appear here." /> : null}
        {showAll
          ? [...daily].reverse().map((weigh) => (
              <ListRow
                key={weigh.id}
                label={formatDate(weigh.date)}
                selected={weigh.date === date}
                onPress={() => showDay(weigh.date)}
                accessibilityHint="Shows this day"
                trailing={
                  <View className="flex-row items-center gap-1">
                    <AppText weight="semibold" numeric>
                      {displayLoad(weigh.kg, units)} {units}
                    </AppText>
                    <Button
                      label="Remove"
                      tone="plain"
                      size="compact"
                      accessibilityLabel={weighInCopy.remove(weigh.date)}
                      onPress={() => remove(weigh, "all")}
                    />
                  </View>
                }
              />
            ))
          : null}
      </ListSection>

      <AppText textRole="footnote" tone="muted" className="px-1">
        Compare trends over 2–3 weeks under similar weighing conditions. Carbohydrate changes and starting creatine
        shift water weight; let them settle before adjusting calories.
      </AppText>
    </Screen>
  );
}

function BodyChart({
  points,
  trend,
  lowest,
  highest,
  units,
}: {
  points: Weigh[];
  trend: { date: string; kg: number; count: number }[];
  lowest: number;
  highest: number;
  units: Settings["units"];
}) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  const x = (day: string) => daysBetween(first.date, day);
  return (
    <View className="gap-2">
      <TrendChart
        height={200}
        pad={0.5}
        testID="body-trend"
        label={`Bodyweight across ${points.length} recorded dates, from ${shownWeight(lowest, units)} to ${shownWeight(highest, units)}. All weigh-ins are listed below.`}
        points={points.map((point) => ({ x: x(point.date), y: point.kg }))}
        average={trend.map((point) => ({ x: x(point.date), y: point.kg }))}
        labels={weighInLabels(points, units, trend)}
        guides={lowest === highest ? [highest] : [highest, lowest]}
      />
      <View
        className="flex-row justify-between"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <AppText textRole="caption" tone="muted">
          {formatShortDate(first.date)}
        </AppText>
        <AppText textRole="caption" tone="muted">
          High {shownWeight(highest, units)}
          {lowest === highest ? "" : ` · Low ${shownWeight(lowest, units)}`}
        </AppText>
        <AppText textRole="caption" tone="muted">
          {last.date !== first.date ? formatShortDate(last.date) : ""}
        </AppText>
      </View>
    </View>
  );
}
