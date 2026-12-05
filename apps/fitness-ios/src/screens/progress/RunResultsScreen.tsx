import type { StaticScreenProps } from "@react-navigation/native";
import { formatDate } from "@bent/fitness-contracts/domain";
import type { StoredRunDetails } from "@bent/fitness-contracts/run-details";
import { runResultsCopy } from "@bent/fitness-contracts/run-results";
import { useEffect, useState } from "react";
import { useColorScheme, View } from "react-native";
import { withUniwind } from "uniwind";
import { FitnessHealth, RunRouteMap } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { copy } from "../../logic/copy";
import { useTabNavigation } from "../../navigation/hooks";
import { Button } from "../../ui/Button";
import { Card, EmptyState, Notice, Screen } from "../../ui/Layout";
import { SessionMark } from "../../ui/SessionMark";
import { Skeleton, SkeletonGroup } from "../../ui/Skeleton";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useColor } from "../../ui/charts";
import { cn } from "../../ui/utils";
import { RunFacts, RunStats, SeriesSection, SplitsSection, StepsSection, ZonesSection } from "./RunResultsParts";

const RouteMap = withUniwind(RunRouteMap);

type Load =
  | { key: string; state: "loading" }
  | { key: string; state: "ready"; details: StoredRunDetails }
  | { key: string; state: "none" }
  | { key: string; state: "failed" };

/** The run's details from Fitness, loaded again when they change. */
function useRunDetails(runId: string, version: number | undefined) {
  const { api } = useConfiguredAccount();
  const [attempt, setAttempt] = useState(0);
  const key = `${runId}:${version ?? "none"}:${attempt}`;
  const [load, setLoad] = useState<Load>({ key, state: "loading" });
  useEffect(() => {
    if (version === undefined) {
      setLoad({ key, state: "none" });
      return;
    }
    let live = true;
    setLoad({ key, state: "loading" });
    api.loadRunDetails(runId).then(
      (details) => {
        if (live) setLoad(details ? { key, state: "ready", details } : { key, state: "none" });
      },
      () => {
        if (live) setLoad({ key, state: "failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [api, runId, version, key]);
  return {
    load: load.key === key ? load : ({ key, state: "loading" } as const),
    retry: () => setAttempt((value) => value + 1),
  };
}

/** Whether Health hasn't been asked for the run detail types yet, route included. */
function useRunDetailAccessNeeded() {
  const [needed, setNeeded] = useState(false);
  const available = FitnessHealth.healthDataAvailable();
  useEffect(() => {
    if (!available) return;
    let live = true;
    FitnessHealth.getStatus().then(
      (status) => {
        if (live) setNeeded(Boolean(status.runDetailAccessNeeded));
      },
      () => {},
    );
    const subscription = FitnessHealth.addListener("onStatus", (status) =>
      setNeeded(Boolean(status.runDetailAccessNeeded)),
    );
    return () => {
      live = false;
      subscription.remove();
    };
  }, [available]);
  return { available, needed };
}

/**
 * The run's route from Apple Health on this iPhone, drawn natively so the
 * coordinates stay on the device. The card appears only once a route is
 * drawn. Without the run detail types, it offers the existing Health access
 * request instead.
 */
function RouteSection({ stored, distanceKm }: { stored: StoredRunDetails; distanceKm: number }) {
  const dark = useColorScheme() === "dark";
  const line = useColor("--color-session-run");
  const marker = useColor("--color-foreground");
  const access = useRunDetailAccessNeeded();
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  if (!access.available) return null;

  async function allow() {
    setAsking(true);
    setFailed(null);
    try {
      await FitnessHealth.requestHealthAccess();
      await FitnessHealth.syncNow();
      setReload((value) => value + 1);
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "Health access could not be requested.");
    } finally {
      setAsking(false);
    }
  }

  if (access.needed)
    return (
      <View className="gap-3" testID="run-results-route-access">
        <AppText textRole="footnote" tone="muted" className="px-1">
          {copy.status.runDetails}
        </AppText>
        {failed ? (
          <Notice tone="danger" testID="run-results-access-failed">
            {failed}
          </Notice>
        ) : null}
        <Button
          label={copy.status.allowRunDetails}
          icon="heart.fill"
          tone="secondary"
          onPress={() => void allow()}
          busy={asking}
          fullWidth
          testID="run-results-allow-run-details"
        />
      </View>
    );

  return (
    // Until a route is drawn, the card sits out of the layout, invisible, so
    // no space or gap is left for it.
    <View
      className={cn("gap-2", !shown && "absolute inset-x-0 top-0 opacity-0")}
      pointerEvents={shown ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      testID="run-results-route"
    >
      <View
        className="h-56 overflow-hidden rounded-card border border-border bg-card-alt border-continuous"
        accessible={shown}
        accessibilityRole="image"
        accessibilityLabel={`${runResultsCopy.route}, ${Math.round(distanceKm * 100) / 100} km`}
      >
        <RouteMap
          key={reload}
          className="flex-1"
          startedAt={Date.parse(stored.start)}
          seconds={stored.details.movingSeconds}
          metres={distanceKm > 0 ? distanceKm * 1000 : undefined}
          dark={dark}
          lineColor={line}
          markerColor={marker}
          onRoute={(event) => setShown(event.nativeEvent.shown)}
        />
      </View>
      {shown ? (
        <AppText textRole="label" tone="muted" className="px-1">
          {runResultsCopy.routeOnIphone}
        </AppText>
      ) : null}
    </View>
  );
}

function LoadingResults() {
  return (
    <SkeletonGroup label="Loading run details" className="gap-8" testID="run-results-loading">
      <View className="flex-row gap-2">
        <Skeleton className="h-16 flex-1 rounded-card" />
        <Skeleton className="h-16 flex-1 rounded-card" />
        <Skeleton className="h-16 flex-1 rounded-card" />
      </View>
      <Skeleton className="h-56 rounded-card" />
      <View className="gap-3">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-48 rounded-card" />
      </View>
    </SkeletonGroup>
  );
}

/**
 * A run's results: distance, time and pace, the route on this iPhone,
 * kilometre splits, planned steps, the pace, heart-rate, elevation and
 * cadence series, and heart-rate zones.
 */
export function RunResultsScreen({ route }: StaticScreenProps<{ runId: string }>) {
  const { runId } = route.params;
  const { sync, settings } = useConfiguredAccount();
  const navigation = useTabNavigation<"ProgressTab">();
  const record = sync.records.find((entry) => entry.id === runId);
  const run = record?.data.kind === "run" ? record.data : undefined;
  const { load, retry } = useRunDetails(runId, run?.details?.version);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    try {
      retry();
      await sync.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  if (!run)
    return (
      <Screen testID="screen-run-results">
        <EmptyState icon="figure.run" title={runResultsCopy.removed} />
      </Screen>
    );

  const details = load.state === "ready" ? load.details.details : undefined;
  const movingSeconds = details?.movingSeconds ?? run.details?.movingSeconds ?? run.minutes * 60;

  return (
    <Screen testID="screen-run-results" onRefresh={() => void refresh()} refreshing={refreshing}>
      <View className="gap-4" testID="run-results-hero">
        <View className="flex-row items-center gap-3">
          <SessionMark kind="run" size="xl" />
          <View className="flex-1">
            <AppText textRole="footnote" weight="semibold" tone="muted">
              {formatDate(run.date)}
            </AppText>
            <AppText textRole="largeTitle" weight="bold" accessibilityRole="header">
              Run
            </AppText>
          </View>
          <StatusCircle state="done" size={24} surface="screen" />
        </View>
        <RunStats distanceKm={run.distanceKm} movingSeconds={movingSeconds} />
        {details ? <RunFacts details={details} /> : null}
      </View>

      {load.state === "loading" ? <LoadingResults /> : null}
      {load.state === "failed" ? (
        <Notice
          tone="warning"
          testID="run-results-failed"
          action={<Button label="Try again" tone="secondary" size="compact" onPress={retry} />}
        >
          {runResultsCopy.loadFailed}
        </Notice>
      ) : null}
      {load.state === "none" ? (
        <Card tone="muted" testID="run-results-none">
          <AppText textRole="footnote" tone="secondary">
            {runResultsCopy.none}
          </AppText>
        </Card>
      ) : null}
      {load.state === "ready" && details ? (
        <>
          <RouteSection stored={load.details} distanceKm={run.distanceKm} />
          <SplitsSection details={details} />
          <StepsSection details={details} />
          <SeriesSection details={details} distanceKm={run.distanceKm} />
          <ZonesSection
            details={details}
            age={settings?.age}
            onAddAge={() => navigation.navigate("SettingsTab", { screen: "Profile", initial: false })}
          />
        </>
      ) : null}
    </Screen>
  );
}
