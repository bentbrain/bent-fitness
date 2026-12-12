import { useTabNavigation } from "../../navigation/hooks";
import { useEffect, useState } from "react";
import type { StaticScreenProps } from "@react-navigation/native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { formatShortDate } from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import { dailyWeights, strengthSeries, weekPlanCopy, weeklyPlan, weightTrend } from "@bent/fitness-contracts/progress";
import type { StrengthSeries } from "@bent/fitness-contracts/progress";
import { runPace } from "@bent/fitness-contracts/running";
import { placesAmong } from "@bent/fitness-contracts/places";
import { runSessions } from "@bent/fitness-contracts/week";
import { weeklyReview, weeklyReviewCopy } from "@bent/fitness-contracts/weekly-review";
import type { WeeklyReview } from "@bent/fitness-contracts/weekly-review";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Badge, Card, EmptyState } from "../../ui/Layout";
import { ListRow, ListSection } from "../../ui/List";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { StatusCircle } from "../../ui/StatusCircle";
import { Symbol } from "../../ui/Symbol";
import { TabScreen } from "../../ui/TabScreen";
import { AppText, Eyebrow } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { TrendChart } from "./charts";
import { historySessions, sessionLabel, sessionName } from "./history";
import { keyLifts, progressWeeks, runPaceLift, runPaces } from "@bent/fitness-contracts/key-lifts";
import type { KeyLift } from "@bent/fitness-contracts/key-lifts";
import { runRecords, runRecordsCopy, strengthRecord } from "@bent/fitness-contracts/personal-records";
import type { RunRecord } from "@bent/fitness-contracts/personal-records";
import { SessionsChart } from "./SessionsChart";
import { Sparkline } from "./Sparkline";
import {
  pointText,
  roundedWeight,
  shownWeight,
  strengthLabels,
  strengthSummary,
  trendText,
  weightChange,
  weighInLabels,
} from "./summary";

const tabs = [
  { value: "overview", label: "Overview" },
  { value: "strength", label: "Strength" },
  { value: "runs", label: "Runs" },
  { value: "bodyweight", label: "Bodyweight" },
] as const;
export type ProgressTab = (typeof tabs)[number]["value"];

/** Overview, Strength, Runs and Bodyweight; the chosen one is volt. */
function ProgressTabs({ value, onChange }: { value: ProgressTab; onChange: (value: ProgressTab) => void }) {
  const large = useLargeText();
  return (
    <View
      accessibilityRole="tablist"
      className={cn("rounded-[10px] bg-card-alt p-1 border-continuous", large ? "gap-1" : "flex-row")}
      testID="progress-tabs"
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              haptic("selection");
              onChange(tab.value);
            }}
            className={cn(
              "min-h-9 items-center justify-center rounded-[7px] px-2 py-1.5 active:opacity-70",
              !large && "flex-1",
              selected && "bg-volt",
            )}
            testID={`progress-tab-${tab.value}`}
          >
            <AppText
              weight="semibold"
              tone={selected ? "onVolt" : "muted"}
              numberOfLines={large ? undefined : 1}
              adjustsFontSizeToFit={!large}
              className="text-[13px] leading-4"
            >
              {tab.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A short uppercase section name above a card. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Eyebrow accessibilityRole="header">{title}</Eyebrow>
      {children}
    </View>
  );
}

/** Lifts with their session colour, a sparkline, the latest value and the change. */
function LiftRows({ lifts, testID }: { lifts: KeyLift[]; testID?: string }) {
  const large = useLargeText();
  return (
    <View className="overflow-hidden rounded-card border border-border bg-card border-continuous" testID={testID}>
      {lifts.map((lift, index) => (
        <View
          key={lift.key}
          accessible
          accessibilityLabel={lift.spoken}
          className={cn(
            "min-h-14 flex-row items-center gap-3 px-3.5 py-3",
            index > 0 && "border-t border-border",
            large && "flex-wrap",
          )}
          testID={`progress-lift-${lift.key}`}
        >
          <SessionSwatch kind={lift.kind} />
          <AppText
            weight="semibold"
            numberOfLines={large ? undefined : 1}
            className={cn("text-[15px] leading-5", large ? "w-full" : "flex-1")}
          >
            {lift.name}
          </AppText>
          {lift.values.length > 1 ? <Sparkline values={lift.values} kind={lift.kind} width={64} height={22} /> : null}
          <View className={cn("items-end", large ? "ml-auto" : "w-20")}>
            <AppText weight="semibold" numeric className="font-mono text-[15px] leading-5">
              {lift.value}
            </AppText>
            {lift.change ? (
              <AppText numeric tone={lift.change.better ? "done" : "muted"} className="font-mono text-[11px] leading-4">
                {lift.change.text}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** The bodyweight average with its change and a sparkline; opens Bodyweight. */
function BodyweightSummary() {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings } = useConfiguredAccount();
  const daily = dailyWeights(sync.records);
  const trend = weightTrend(daily);
  const recent = daily.slice(-30);
  const units = settings.units;
  const change = trend.change === null ? undefined : weightChange(trend.change, units);
  const [width, setWidth] = useState(0);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        trend.average === null
          ? "Bodyweight, no weigh-ins yet"
          : `Bodyweight, ${shownWeight(trend.average, units)}, average of the latest ${trend.count} weigh-ins${
              change && change !== "No change" ? `, ${change}` : ""
            }`
      }
      onPress={() => navigation.navigate("Body")}
      className="gap-2 rounded-card border border-border bg-card p-3.5 border-continuous active:opacity-70"
      testID="progress-bodyweight"
    >
      {trend.average === null ? (
        <AppText tone="muted">No weigh-ins yet. Record one to start your trend.</AppText>
      ) : (
        <>
          <View className="flex-row flex-wrap items-baseline gap-x-2">
            <AppText weight="semibold" numeric className="font-mono text-2xl" testID="progress-weight-average">
              {roundedWeight(trend.average, units)}
            </AppText>
            <AppText tone="muted" className="text-xs">
              {units} · {trend.count}-weigh-in average
            </AppText>
            {change && change !== "No change" ? (
              <AppText numeric tone="muted" className="ml-auto font-mono text-xs">
                {change.startsWith("−") ? `↓${change.slice(1)}` : `↑${change.slice(1)}`}
              </AppText>
            ) : null}
          </View>
          <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
            {recent.length > 1 && width ? (
              <Sparkline values={recent.map((point) => point.kg)} width={width} height={56} />
            ) : null}
          </View>
        </>
      )}
    </Pressable>
  );
}

/**
 * Last week in four rows: training, food, bodyweight and the personal
 * records set, each read as one sentence.
 */
function WeeklyReviewCard({ review }: { review: WeeklyReview }) {
  const large = useLargeText();
  if (review.empty)
    return (
      <Card testID="progress-weekly-review">
        <AppText tone="muted">{weeklyReviewCopy.empty}</AppText>
      </Card>
    );
  return (
    <>
      <View
        className="overflow-hidden rounded-card border border-border bg-card border-continuous"
        testID="progress-weekly-review"
      >
        {review.rows.map((row, index) => {
          const records = row.key === "records" ? review.records : [];
          return (
            <View
              key={row.key}
              accessible
              accessibilityLabel={[row.spoken, ...records.map((record) => record.spoken)].join(". ")}
              className={cn(
                "gap-x-3 gap-y-0.5 px-3.5 py-3",
                !large && "flex-row",
                index > 0 && "border-t border-border",
              )}
              testID={`progress-weekly-review-${row.key}`}
            >
              <AppText weight="semibold" tone="muted" className={cn("text-xs leading-5", !large && "w-24")}>
                {row.label}
              </AppText>
              <View className="flex-1 gap-0.5">
                <AppText weight="semibold" className="text-[15px] leading-5">
                  {row.value}
                </AppText>
                {row.notes.length ? (
                  <View className="flex-row flex-wrap gap-x-2.5 gap-y-0.5">
                    {row.notes.map((note) => (
                      <View key={note.text} className="flex-row items-center gap-1">
                        {note.tone === "done" ? <StatusCircle state="done" size={16} hidden /> : null}
                        <AppText weight="semibold" tone={note.tone} className="text-xs leading-4">
                          {note.text}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
                {records.map((record) => (
                  <View
                    key={record.key}
                    className={cn("mt-1 gap-x-2", !large && "flex-row items-baseline")}
                    testID={`progress-weekly-review-record-${record.key}`}
                  >
                    <AppText
                      weight="semibold"
                      numberOfLines={large ? undefined : 1}
                      className={cn("text-xs leading-4", !large && "flex-1")}
                    >
                      {record.name}
                    </AppText>
                    <AppText weight="semibold" numeric className="font-mono text-xs leading-4">
                      {record.value}
                    </AppText>
                    <AppText numeric tone="muted" className="text-xs leading-4">
                      {record.day}
                    </AppText>
                  </View>
                ))}
              </View>
            </View>
          );
        })}
      </View>
      <AppText textRole="footnote" tone="muted">
        {weeklyReviewCopy.note}
      </AppText>
    </>
  );
}

/** One row away from History, with how many sessions it holds. */
function HistoryLink() {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync } = useConfiguredAccount();
  const count = historySessions(sync.records).length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`History, ${count} ${count === 1 ? "session" : "sessions"} done`}
      onPress={() => navigation.navigate("History")}
      className="min-h-12 flex-row items-center gap-3 rounded-card border border-border bg-card px-3.5 py-3 border-continuous active:opacity-70"
      testID="progress-open-history"
    >
      <Symbol name="clock.arrow.circlepath" size={18} tintColorClassName="accent-foreground-muted" />
      <AppText weight="semibold" className="flex-1 text-[15px] leading-5">
        History
      </AppText>
      <StatusCircle state="done" size={16} hidden />
      <AppText numeric tone="muted" className="font-mono text-xs">
        {count}
      </AppText>
      <Symbol name="chevron.right" size={13} weight="semibold" tintColorClassName="accent-chevron" />
    </Pressable>
  );
}

function Overview() {
  const { sync, settings, today } = useConfiguredAccount();
  const weeks = weeklyPlan(settings, sync.records, today, progressWeeks);
  const lifts = keyLifts(settings, sync.records, today);
  const review = weeklyReview(settings, sync.records, today);
  return (
    <>
      <Section title={weekPlanCopy.title}>
        <Card className="p-3">
          {weeks.length ? <SessionsChart weeks={weeks} /> : <AppText tone="muted">{weekPlanCopy.empty}</AppText>}
        </Card>
      </Section>
      <Section title={review.heading}>
        <WeeklyReviewCard review={review} />
      </Section>
      <Section title="Key lifts">
        {lifts.length ? (
          <LiftRows lifts={lifts} testID="progress-key-lifts" />
        ) : (
          <Card>
            <AppText tone="muted">Finish a workout or a run to see your lifts and pace here.</AppText>
          </Card>
        )}
      </Section>
      <Section title="Bodyweight">
        <BodyweightSummary />
      </Section>
      <HistoryLink />
    </>
  );
}

function StrengthCard({ series, units }: { series: StrengthSeries; units: Settings["units"] }) {
  const summary = strengthSummary(series, units);
  if (!summary) return null;
  const { first, latest } = summary;
  const record = strengthRecord(series, units);
  const spread = Math.max(...summary.values) - Math.min(...summary.values);
  return (
    <Card testID={`progress-strength-${series.key}`}>
      <View className="flex-row items-start justify-between gap-3">
        <AppText textRole="headline" weight="semibold" accessibilityRole="header" className="flex-1">
          {series.name}
        </AppText>
        <Badge label={summary.chip} />
      </View>
      {series.points.length > 1 ? (
        <>
          <AppText tone="secondary">
            <AppText weight="bold">{summary.change}</AppText> since {formatShortDate(first.date)}
          </AppText>
          <TrendChart
            height={72}
            pad={spread * 0.2 || 1}
            label={summary.spoken}
            points={summary.values.map((y, x) => ({ x, y }))}
            labels={strengthLabels(series, units)}
            testID={`progress-strength-chart-${series.key}`}
          />
          <View className="flex-row gap-4">
            <View className="flex-1 gap-0.5">
              <AppText textRole="caption" weight="medium" tone="muted">
                First · {formatShortDate(first.date)}
              </AppText>
              <AppText weight="semibold">{pointText(first, series, units)}</AppText>
            </View>
            <View className="flex-1 gap-0.5">
              <AppText textRole="caption" weight="medium" tone="muted">
                Latest · {formatShortDate(latest.date)}
              </AppText>
              <AppText weight="semibold">{pointText(latest, series, units)}</AppText>
            </View>
          </View>
          {record ? (
            <View className="flex-row gap-4">
              <View
                className="flex-1 gap-0.5"
                accessible
                accessibilityLabel={record.spoken}
                testID={`progress-strength-record-${series.key}`}
              >
                <AppText textRole="caption" weight="medium" tone="muted">
                  Record · {record.day}
                </AppText>
                <AppText weight="semibold">{record.text}</AppText>
              </View>
              <View className="flex-1" />
            </View>
          ) : null}
          <AppText textRole="footnote" tone="muted">
            {summary.measure}
          </AppText>
        </>
      ) : (
        <AppText textRole="footnote" tone="muted">
          One session so far: {pointText(latest, series, units)} on {formatShortDate(latest.date)}. The trend starts
          after your next session.
        </AppText>
      )}
    </Card>
  );
}

function Strength() {
  const { sync, settings } = useConfiguredAccount();
  const series = strengthSeries(sync.records, settings.exerciseLinks);
  return series.length ? (
    <View className="gap-3">
      {series.map((item) => (
        <StrengthCard key={item.key} series={item} units={settings.units} />
      ))}
    </View>
  ) : (
    <Card>
      <EmptyState
        icon="dumbbell"
        title="No completed workouts yet"
        body="Finish a workout to start tracking each exercise. Each card compares your first and latest completed sets."
      />
    </Card>
  );
}

/** The fastest easy run in each distance range. */
function RunRecords({ records }: { records: RunRecord[] }) {
  const large = useLargeText();
  return (
    <Section title={runRecordsCopy.title}>
      <View
        className="overflow-hidden rounded-card border border-border bg-card border-continuous"
        testID="progress-run-records"
      >
        {records.map((record, index) => (
          <View
            key={record.key}
            accessible
            accessibilityLabel={record.spoken}
            className={cn(
              "min-h-14 flex-row items-center gap-3 px-3.5 py-3",
              index > 0 && "border-t border-border",
              large && "flex-wrap",
            )}
            testID={`progress-run-record-${record.key}`}
          >
            <View className={cn("gap-0.5", large ? "w-full" : "flex-1")}>
              <AppText weight="semibold" className="text-[15px] leading-5">
                {record.range}
              </AppText>
              <AppText numeric textRole="footnote" tone="muted">
                {record.detail}
              </AppText>
            </View>
            <AppText weight="semibold" numeric className="font-mono text-[15px] leading-5">
              {record.pace}
            </AppText>
          </View>
        ))}
      </View>
      <AppText textRole="footnote" tone="muted">
        {runRecordsCopy.note}
      </AppText>
    </Section>
  );
}

function Runs() {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings, today } = useConfiguredAccount();
  const pace = runPaceLift(settings, sync.records, today);
  const paces = runPaces(settings, sync.records, today);
  const records = runRecords(settings, sync.records);
  const names = runSessions(settings, sync.records);
  const allRuns = historySessions(sync.records).filter((session) => session.data.kind === "run");
  // Runs with the same name on one day show their place among them.
  const places = placesAmong(allRuns.map((run) => sessionLabel(run, names)));
  const runs = allRuns.slice(0, 8);
  if (!runs.length)
    return (
      <Card>
        <EmptyState icon="figure.run" title="No runs yet" body="Record a run to see your pace here." />
      </Card>
    );
  return (
    <>
      {pace ? (
        <Section title={`Easy run pace · ${progressWeeks} weeks`}>
          <Card testID="progress-run-pace">
            <View className="flex-row items-baseline gap-2" accessible accessibilityLabel={pace.spoken}>
              <AppText weight="semibold" numeric className="font-mono text-2xl">
                {pace.value}
              </AppText>
              {pace.change ? (
                <AppText numeric tone={pace.change.better ? "done" : "muted"} className="ml-auto font-mono text-xs">
                  {pace.change.text}
                </AppText>
              ) : null}
            </View>
            {paces.length > 1 ? (
              <TrendChart
                height={72}
                pad={10}
                label={`Easy run pace across ${paces.length} runs. Higher is faster.`}
                points={paces.map((item, x) => ({ x, y: -item.seconds }))}
                labels={paces.map((item) => ({
                  title: formatShortDate(item.date),
                  detail: `${runPace(item.seconds)} /km`,
                }))}
                testID="progress-run-pace-chart"
              />
            ) : null}
          </Card>
        </Section>
      ) : null}
      {records.length ? <RunRecords records={records} /> : null}
      <ListSection title="Recent runs" testID="progress-runs">
        {runs.map((run, index) => {
          if (run.data.kind !== "run") return null;
          const place = places[index];
          const name = sessionName(run, names);
          const date = formatShortDate(run.data.date);
          const km = Math.round(run.data.distanceKm * 100) / 100;
          const minutes = Math.round(run.data.minutes);
          return (
            <ListRow
              key={run.id}
              label={name}
              description={`${date} · ${km} km · ${minutes} min`}
              detail={place}
              accessibilityLabel={`${name}, ${date}${place ? `, ${place}` : ""}, ${km} kilometres, ${minutes} minutes`}
              icon="figure.run"
              navigates
              // A run with details opens on its results.
              onPress={() =>
                run.data.kind === "run" && run.data.details
                  ? navigation.navigate("RunResults", { runId: run.id })
                  : navigation.navigate("HistoryDetail", { recordId: run.id })
              }
            />
          );
        })}
      </ListSection>
      <HistoryLink />
    </>
  );
}

function Bodyweight() {
  const navigation = useTabNavigation<"ProgressTab">();
  const { sync, settings } = useConfiguredAccount();
  const units = settings.units;
  const daily = dailyWeights(sync.records);
  const trend = weightTrend(daily);
  const recent = daily.slice(-30);
  const spread = recent.length ? Math.max(...recent.map((w) => w.kg)) - Math.min(...recent.map((w) => w.kg)) : 0;
  return (
    <>
      <Card testID="progress-bodyweight-detail">
        {trend.average !== null ? (
          <>
            <View className="gap-0.5">
              <AppText textRole="display" weight="bold" numeric>
                {shownWeight(trend.average, units)}
              </AppText>
              <AppText textRole="footnote" tone="muted">
                average of the latest {trend.count} weigh-in{trend.count === 1 ? "" : "s"}
              </AppText>
            </View>
            <AppText tone="secondary">{trendText(trend, units)}</AppText>
            {daily.length > 1 ? (
              <TrendChart
                height={96}
                pad={spread * 0.2 || 0.5}
                label={`Bodyweight across ${recent.length} recorded dates, from ${shownWeight(recent[0]?.kg ?? 0, units)} to ${shownWeight(recent.at(-1)?.kg ?? 0, units)}.`}
                points={recent.map((point, x) => ({ x, y: point.kg }))}
                labels={weighInLabels(recent, units)}
                testID="progress-weight-chart"
              />
            ) : null}
          </>
        ) : (
          <AppText tone="muted">No weigh-ins yet. Record one to start your trend.</AppText>
        )}
      </Card>
      <ListSection>
        <ListRow
          label="Weigh-ins"
          icon="scalemass"
          tone="primary"
          navigates
          onPress={() => navigation.navigate("Body")}
          testID="progress-body-details"
        />
      </ListSection>
    </>
  );
}

/**
 * Progress in four tabs. Overview stacks sessions per week in their session
 * colours, reviews last week, shows key lifts with sparklines and the
 * bodyweight average, and links to History. Strength, Runs and Bodyweight hold the full charts.
 */
export function ProgressScreen({ route }: StaticScreenProps<{ tab?: ProgressTab; tabRequest?: string } | undefined>) {
  const { tab: requestedTab, tabRequest } = route.params ?? {};
  const { sync } = useConfiguredAccount();
  const [tab, setTab] = useState<ProgressTab>(requestedTab ?? "overview");
  // A fresh request opens its tab when this screen is already showing another.
  useEffect(() => {
    if (requestedTab && tabRequest) setTab(requestedTab);
  }, [requestedTab, tabRequest]);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    try {
      await sync.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <TabScreen
      title="Progress"
      testID="screen-progress"
      className="gap-5"
      onRefresh={() => void refresh()}
      refreshing={refreshing}
    >
      <ProgressTabs value={tab} onChange={setTab} />
      {tab === "overview" ? <Overview /> : null}
      {tab === "strength" ? <Strength /> : null}
      {tab === "runs" ? <Runs /> : null}
      {tab === "bodyweight" ? <Bodyweight /> : null}
    </TabScreen>
  );
}
