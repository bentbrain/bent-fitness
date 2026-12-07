import { useHeaderHeight } from "@react-navigation/elements";
import { SafeAreaListener } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import type { ParamListBase, StaticScreenProps } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { formatShortDate } from "@bent/fitness-contracts/domain";
import type { StoredRunDetails } from "@bent/fitness-contracts/run-details";
import {
  estimatedMaxHeartRate,
  paceColourRange,
  runResultsCopy,
  runStepBands,
  runTrack,
} from "@bent/fitness-contracts/run-results";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import { runSessions } from "@bent/fitness-contracts/week";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Share, useColorScheme, View } from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { withUniwind } from "uniwind";
import { FitnessHealth, RunRouteMap } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { copy } from "../../logic/copy";
import { useTabNavigation } from "../../navigation/hooks";
import { Button, IconButton } from "../../ui/Button";
import { Notice, Screen } from "../../ui/Layout";
import { Skeleton, SkeletonGroup } from "../../ui/Skeleton";
import { StatusCircle } from "../../ui/StatusCircle";
import { AppText } from "../../ui/Text";
import { useColor } from "../../ui/charts";
import { cn } from "../../ui/utils";
import { RunActions } from "./RunActions";
import { RunChartsSection, zoneStartsFor } from "./RunResultsCharts";
import {
  ResultSection,
  RouteLegend,
  RunHeader,
  SplitsSection,
  StepsSection,
  usePaceRamp,
  ZonesSection,
} from "./RunResultsParts";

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

/** The existing Health access request, for the run detail types and the route. */
function RouteAccess({ onAllowed }: { onAllowed: () => void }) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  async function allow() {
    setAsking(true);
    setFailed(null);
    try {
      await FitnessHealth.requestHealthAccess();
      await FitnessHealth.syncNow();
      onAllowed();
    } catch (error) {
      setFailed(error instanceof Error ? error.message : "Health access could not be requested.");
    } finally {
      setAsking(false);
    }
  }

  return (
    <ResultSection testID="run-results-route-access">
      <View className="gap-3">
        <AppText textRole="footnote" tone="secondary">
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
    </ResultSection>
  );
}

/**
 * The run's route from Apple Health on this iPhone, edge to edge under the
 * status bar and coloured by pace. It's drawn natively, so the coordinates
 * stay on the device; JavaScript sends only how far along the run the
 * charts' scrubber is. The map takes its place once a route is drawn.
 */
function RouteMapBlock({
  stored,
  distanceKm,
  range,
  scrubFraction,
  reload,
  shown,
  onShown,
  top,
}: {
  stored: StoredRunDetails;
  distanceKm: number;
  range: { fast: number; slow: number } | null;
  scrubFraction: number;
  reload: number;
  shown: boolean;
  onShown: (shown: boolean) => void;
  /** Where the header's controls end, from the top of the map. */
  top: number;
}) {
  const dark = useColorScheme() === "dark";
  const ramp = usePaceRamp();
  const casing = useColor("--color-card") ?? "#ffffff";
  const marker = useColor("--color-foreground") ?? "#141612";
  const markerInk = useColor("--color-screen") ?? "#ffffff";
  const scrub = useColor("--color-volt") ?? "#c8f53b";
  const scrubRing = useColor("--color-ink") ?? "#141612";
  const paceRange = range ?? { fast: 240, slow: 420 };
  const routeColors = useMemo(
    () => ({ slow: ramp[0], mid: ramp[1], fast: ramp[2], casing, marker, markerInk, scrub, scrubRing }),
    [ramp, casing, marker, markerInk, scrub, scrubRing],
  );
  // Clear of the back and share buttons, the legend and the sheet's rounded top.
  const routeInsets = useMemo(() => ({ top: top + 16, left: 28, bottom: 84, right: 28 }), [top]);
  return (
    // Until a route is drawn, the map sits out of the layout, invisible, so
    // no space is left for it.
    <View
      className={cn("h-[440px]", !shown && "absolute inset-x-0 top-0 opacity-0")}
      pointerEvents={shown ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      testID="run-results-route"
    >
      <View
        className="flex-1 bg-card-alt"
        accessible={shown}
        accessibilityRole="image"
        accessibilityLabel={runResultsCopy.routeLabel(
          Math.round(distanceKm * 100) / 100,
          runPace(paceRange.slow),
          runPace(paceRange.fast),
        )}
      >
        <RouteMap
          key={reload}
          className="flex-1"
          startedAt={Date.parse(stored.start)}
          seconds={stored.details.movingSeconds}
          metres={healthMetres(stored.details) ?? (distanceKm > 0 ? distanceKm * 1000 : undefined)}
          dark={dark}
          routeColors={routeColors}
          paceRange={paceRange}
          routeInsets={routeInsets}
          scrubFraction={scrubFraction}
          onRoute={(event) => onShown(event.nativeEvent.shown)}
        />
      </View>
      {shown && range ? (
        <View className="absolute bottom-9 left-4">
          <RouteLegend range={range} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The distance Apple Health measured, from the splits or the series, so the
 * route matches the workout these details came from even when the run in
 * Fitness was logged with another distance. Without either, the route
 * matches on the run's own distance.
 */
function healthMetres(details: StoredRunDetails["details"]) {
  const splits = details.splits.reduce((total, split) => total + split.metres, 0);
  const series = details.series.reduce((most, point) => Math.max(most, point.m ?? 0), 0);
  const metres = Math.max(splits, series);
  return metres > 0 ? metres : undefined;
}

function LoadingResults() {
  return (
    <SkeletonGroup label="Loading run details" className="gap-6 px-4 pt-6" testID="run-results-loading">
      <View className="gap-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-80 rounded-2xl" />
      </View>
      <View className="gap-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-48 rounded-2xl" />
      </View>
    </SkeletonGroup>
  );
}

/** The content rises 10 points with a spring as the screen opens, or fades in quickly with Reduce Motion. */
function useOpenMotion() {
  const rise = useRef(new Animated.Value(10)).current;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (!live) return;
        if (reduced) {
          rise.setValue(0);
          Animated.timing(fade, { toValue: 1, duration: 120, easing: Easing.linear, useNativeDriver: true }).start();
          return;
        }
        Animated.parallel([
          Animated.spring(rise, { toValue: 0, damping: 14, stiffness: 180, mass: 1, useNativeDriver: true }),
          Animated.timing(fade, { toValue: 1, duration: 200, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        ]).start();
      },
      () => {
        rise.setValue(0);
        fade.setValue(1);
      },
    );
    return () => {
      live = false;
    };
  }, [rise, fade]);
  return { opacity: fade, transform: [{ translateY: rise }] };
}

/** The bar's title once the page's title scrolls under it: the session's name and its Done circle. */
function CompactTitle({ title }: { title: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <AppText
        weight="semibold"
        numberOfLines={1}
        maxFontSizeMultiplier={1.3}
        className="shrink text-[17px] leading-[22px]"
      >
        {title}
      </AppText>
      <StatusCircle state="done" size={16} surface="screen" hidden />
    </View>
  );
}

/**
 * A run's results: the route coloured by pace, the header with the
 * distance, moving time, pace and the run's actions, the run's notes, the
 * layered charts with one scrubber that moves the map's point, the splits, the planned steps and the
 * heart-rate zones.
 */
export function RunResultsScreen({ route }: StaticScreenProps<{ runId: string }>) {
  const { runId } = route.params;
  const { sync, settings } = useConfiguredAccount();
  const tabs = useTabNavigation<"ProgressTab">();
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const headerHeight = useHeaderHeight();
  const record = sync.records.find((entry) => entry.id === runId);
  const run = record?.data.kind === "run" ? record.data : undefined;
  const { load, retry } = useRunDetails(runId, run?.details?.version);
  const access = useRunDetailAccessNeeded();
  const [refreshing, setRefreshing] = useState(false);
  const [mapShown, setMapShown] = useState(false);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [compact, setCompact] = useState(false);
  const [safeTop, setSafeTop] = useState(0);
  const sheetTop = useRef(Infinity);
  const titleBottom = useRef(Infinity);
  const motion = useOpenMotion();
  const barFill = useRef(new Animated.Value(0)).current;

  const stored = load.state === "ready" ? load.details : undefined;
  const details = stored?.details;
  const track = useMemo(() => (details ? runTrack(details) : null), [details]);
  const bands = useMemo(() => (details && track ? runStepBands(details, track.axis) : []), [details, track]);
  const range = useMemo(() => (track ? paceColourRange(track) : null), [track]);
  const maxHeartRate = estimatedMaxHeartRate(settings?.age);
  const zoneStarts = useMemo(() => zoneStartsFor(maxHeartRate), [maxHeartRate]);
  const onScrub = useCallback((index: number | null) => setSelected(index), []);
  const addAge = useCallback(() => tabs.navigate("Profile"), [tabs]);

  // The run's name in History: the planned run it completed.
  const title = (settings && runSessions(settings, sync.records).get(runId)?.name) ?? runResultsCopy.run;
  const startedAt = stored ? new Date(stored.start) : undefined;
  const clock = startedAt
    ? `${String(startedAt.getHours()).padStart(2, "0")}:${String(startedAt.getMinutes()).padStart(2, "0")}`
    : undefined;
  const when = run ? [formatShortDate(run.date), clock].filter(Boolean).join(" · ") : "";
  const movingSeconds = details?.movingSeconds ?? run?.details?.movingSeconds ?? (run ? run.minutes * 60 : 0);
  const distanceKm = run?.distanceKm ?? 0;

  const share = useCallback(() => {
    const pace = distanceKm > 0 ? ` (${runPace(Math.round(movingSeconds / distanceKm))} /km)` : "";
    void Share.share({
      message: `${title} · ${when}\n${(Math.round(distanceKm * 100) / 100).toFixed(2)} km in ${formatRunClock(movingSeconds)}${pace}`,
    }).catch(() => {});
  }, [title, when, distanceKm, movingSeconds]);

  // The bar takes the page colour with a hairline once the title collapses into it.
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (!live) return;
        Animated.timing(barFill, {
          toValue: compact ? 1 : 0,
          duration: reduced ? 0 : 180,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }).start();
      },
      () => barFill.setValue(compact ? 1 : 0),
    );
    return () => {
      live = false;
    };
  }, [compact, barFill]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerBackground: () => (
        <Animated.View
          className="flex-1 border-b-[0.5px] border-border bg-screen"
          // eslint-disable-next-line no-restricted-syntax -- the fill fades in as the title collapses.
          style={{ opacity: barFill }}
          testID="run-results-bar-fill"
        />
      ),
    });
  }, [navigation, barFill]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: compact ? () => <CompactTitle title={title} /> : "",
      headerRight: run
        ? () => (
            <IconButton
              tone="plain"
              icon="square.and.arrow.up"
              label={runResultsCopy.share}
              onPress={share}
              testID="run-results-share"
            />
          )
        : undefined,
    });
  }, [navigation, compact, title, run, share]);

  function onScroll({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    setCompact(nativeEvent.contentOffset.y + headerHeight >= sheetTop.current + titleBottom.current);
  }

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
      <Screen testID="screen-run-results" className="items-center pt-24">
        <AppText textRole="headline" weight="semibold" tone="secondary">
          {runResultsCopy.removed}
        </AppText>
      </Screen>
    );

  const scrubFraction =
    selected === null || !track
      ? -1
      : track.axis === "distance"
        ? (track.points[selected]?.x ?? 0) / Math.max(track.end, 0.001)
        : -1;

  return (
    <SafeAreaListener onChange={({ insets }) => setSafeTop(insets.top)}>
      <Screen
        testID="screen-run-results"
        onRefresh={() => void refresh()}
        refreshing={refreshing}
        // The tab screen keeps the scroll view's automatic insets, which start
        // the content under the bar. With a map, the inset is taken back so
        // the map runs up under the status bar.
        contentInset={{ top: mapShown ? -safeTop : 0 }}
        className="gap-0 px-0 pt-0 pb-12"
        scrollEventThrottle={32}
        onScroll={onScroll}
      >
        {stored && !access.needed ? (
          <RouteMapBlock
            stored={stored}
            distanceKm={distanceKm}
            range={range}
            scrubFraction={scrubFraction}
            reload={reload}
            shown={mapShown}
            onShown={setMapShown}
            top={headerHeight}
          />
        ) : null}
        <Animated.View
          className={cn("bg-screen", mapShown && "-mt-6 rounded-t-[24px]")}
          // eslint-disable-next-line no-restricted-syntax -- the opening rise and fade are animated values.
          style={motion}
          onLayout={({ nativeEvent: { layout } }) => {
            sheetTop.current = layout.y;
          }}
        >
          <RunHeader
            when={when}
            title={title}
            distanceKm={distanceKm}
            movingSeconds={movingSeconds}
            details={details}
            onTitleLayout={(bottom) => {
              titleBottom.current = bottom;
            }}
          >
            {record ? <RunActions run={{ ...record, data: run }} className="mt-4" /> : null}
          </RunHeader>
          {run.notes ? (
            <AppText textRole="footnote" className="px-4 pt-4" testID="run-results-notes">
              {run.notes}
            </AppText>
          ) : null}
          {access.available && access.needed ? <RouteAccess onAllowed={() => setReload((value) => value + 1)} /> : null}
          {load.state === "loading" ? <LoadingResults /> : null}
          {load.state === "failed" ? (
            <View className="px-4 pt-6">
              <Notice
                tone="warning"
                testID="run-results-failed"
                action={<Button label="Try again" tone="secondary" size="compact" onPress={retry} />}
              >
                {runResultsCopy.loadFailed}
              </Notice>
            </View>
          ) : null}
          {load.state === "none" ? (
            <ResultSection testID="run-results-none">
              <AppText textRole="footnote" tone="secondary">
                {runResultsCopy.none}
              </AppText>
            </ResultSection>
          ) : null}
          {details ? (
            <>
              {track ? (
                <RunChartsSection
                  details={details}
                  track={track}
                  bands={bands}
                  distanceKm={distanceKm}
                  zoneStarts={zoneStarts}
                  maxHeartRate={maxHeartRate}
                  onScrub={onScrub}
                />
              ) : null}
              <SplitsSection details={details} range={range} zoneStarts={zoneStarts} />
              <StepsSection details={details} />
              <ZonesSection details={details} age={settings?.age} onAddAge={addAge} />
              {mapShown ? (
                <AppText textRole="label" tone="muted" className="px-5 pt-4">
                  {runResultsCopy.routeOnIphone}
                </AppText>
              ) : null}
            </>
          ) : null}
        </Animated.View>
      </Screen>
    </SafeAreaListener>
  );
}
