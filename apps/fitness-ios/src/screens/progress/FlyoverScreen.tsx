import { useNavigation } from "@react-navigation/native";
import type { StaticScreenProps } from "@react-navigation/native";
import type { RunDetails } from "@bent/fitness-contracts/run-details";
import { formatRunClock, runPace } from "@bent/fitness-contracts/running";
import {
  defaultRunShareFields,
  hasOrbit,
  runShareContent,
  shareCopy,
  shareFieldLabels,
} from "@bent/fitness-contracts/share";
import { shareCardSvg, shareColours } from "@bent/fitness-contracts/share-card";
import { runSessions } from "@bent/fitness-contracts/week";
import { File } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import type Svg from "react-native-svg";
import { SvgXml } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";
import { FitnessShare, RunFlyover } from "../../../modules/fitness-health";
import type { RunFlyoverHandle } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { ActionButton, Button, IconButton } from "../../ui/Button";
import { Segmented } from "../../ui/Form";
import { Notice } from "../../ui/Layout";
import { AppText, Eyebrow } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { historySessions, sessionName } from "./history";
import { routeQuery, useRunDetails } from "./runDetails";
import { cardExportSize, cardPng, writeCardFile } from "./shareCard";

const Flyover = withUniwind(RunFlyover);

/** How long a recorded flyover lasts, in seconds. */
const videoSeconds = 15;
const speeds = [1, 2, 4] as const;

/**
 * Distance, moving time and pace at `fraction` of the way along the run. The
 * time comes from Apple Health's distance series, which can differ from a
 * distance edited in Fitness, so it's found at the same fraction of the
 * series' own distance.
 */
function statsAt(details: RunDetails | undefined, distanceKm: number, fraction: number) {
  const km = distanceKm * fraction;
  const series = details?.series.filter((point) => point.m !== undefined) ?? [];
  const totalSeconds = details?.movingSeconds ?? 0;
  let seconds = totalSeconds * fraction;
  const measured = series.reduce((most, point) => Math.max(most, point.m ?? 0), 0);
  const metres = (measured > 0 ? measured : distanceKm * 1000) * fraction;
  const after = series.findIndex((point) => (point.m ?? 0) >= metres);
  if (after > 0) {
    const a = series[after - 1]!;
    const b = series[after]!;
    const span = (b.m ?? 0) - (a.m ?? 0);
    seconds = a.t + (span > 0 ? ((metres - (a.m ?? 0)) / span) * (b.t - a.t) : 0);
  } else if (after === 0) seconds = series[0]!.t * (metres / Math.max(series[0]!.m ?? 1, 1));
  return {
    distance: (Math.round(km * 100) / 100).toFixed(2),
    time: formatRunClock(Math.round(seconds)),
    pace: km > 0.05 ? runPace(Math.round(seconds / km)) : "–",
  };
}

function deleteVideo(uri: string) {
  const file = new File(uri);
  if (file.exists) file.delete();
}

/** A slim track that seeks the flyover when dragged or tapped. */
function Scrubber({
  fraction,
  onSeek,
  disabled,
}: {
  fraction: number;
  onSeek: (fraction: number) => void;
  disabled: boolean;
}) {
  const width = useRef(1);
  const seek = useRef(onSeek);
  seek.current = disabled ? () => {} : onSeek;
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => seek.current(event.nativeEvent.locationX / width.current),
        onPanResponderMove: (event) => seek.current(event.nativeEvent.locationX / width.current),
      }),
    [],
  );
  const percent = `${Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 10}%` as const;
  return (
    <View
      className="h-8 justify-center"
      onLayout={({ nativeEvent }) => {
        width.current = Math.max(nativeEvent.layout.width, 1);
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={shareCopy.flyoverPosition}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) =>
        seek.current(Math.max(0, Math.min(1, fraction + (nativeEvent.actionName === "increment" ? 0.1 : -0.1))))
      }
      {...responder.panHandlers}
    >
      <View className="h-1 overflow-hidden rounded-full bg-ink-muted/30" pointerEvents="none">
        {/* eslint-disable-next-line no-restricted-syntax -- the width follows playback. */}
        <View className="h-1 bg-volt" style={{ width: percent }} />
      </View>
    </View>
  );
}

/**
 * The run's route in 3D: the camera follows the run over Apple Maps'
 * terrain and buildings, on the map or satellite imagery, with the distance,
 * time and pace so far. Runs that climb `orbitReliefMetres` or more can also
 * show Orbit: the route in 3D over a grid, turning slowly. Record makes a
 * Story-sized video with the run's card over it.
 */
export function FlyoverScreen({ route }: StaticScreenProps<{ runId: string }>) {
  const navigation = useNavigation();
  const { sync, settings } = useConfiguredAccount();
  const session = historySessions(sync.records).find(({ id }) => id === route.params.runId);
  const run = session?.data.kind === "run" ? session.data : undefined;
  const { load } = useRunDetails(route.params.runId, run?.details?.version);
  const stored = load.state === "ready" ? load.details : undefined;
  const flyover = useRef<RunFlyoverHandle>(null);
  const overlay = useRef<Svg>(null);
  const [view, setView] = useState<"map" | "satellite" | "orbit">("map");
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  const [fraction, setFraction] = useState(0);
  const [shown, setShown] = useState<boolean | null>(null);
  const [recording, setRecording] = useState(false);
  const [video, setVideo] = useState<string | null>(null);
  /** Counts Record, Stop and Close, so a recording they end is set aside at any step. */
  const attempt = useRef(0);
  /** The video kept, as soon as it's accepted, so Close deletes it even before it shows. */
  const kept = useRef<string | null>(null);
  const [status, setStatus] = useState<{ tone: "success" | "warning" | "danger"; text: string } | null>(null);
  const distanceKm = run?.distanceKm ?? 0;
  const large = useLargeText();
  const orbitShown = hasOrbit(stored?.details);
  const shownView = view === "orbit" && !orbitShown ? "map" : view;

  const name = session ? sessionName(session, runSessions(settings, sync.records)) : "";
  const content = useMemo(
    () => (run ? runShareContent({ name, run, details: stored?.details }) : null),
    [name, run, stored],
  );
  const overlayXml = useMemo(
    () =>
      content
        ? shareCardSvg({
            template: "nightMap",
            content,
            fields: { ...defaultRunShareFields, splits: false },
            overlay: true,
          })
        : null,
    [content],
  );
  const stats = statsAt(stored?.details, distanceKm, fraction);

  // Closing the flyover ends a recording in progress and deletes the recorded video.
  useEffect(
    () => () => {
      attempt.current += 1;
      if (kept.current) deleteVideo(kept.current);
      kept.current = null;
    },
    [],
  );

  /** Shows a new video in place of the last one, which is deleted. */
  function keep(file: string) {
    if (kept.current) deleteVideo(kept.current);
    kept.current = file;
    setVideo(file);
  }

  function seek(next: number) {
    const clamped = Math.max(0, Math.min(1, next));
    setFraction(clamped);
    void flyover.current?.seek(clamped);
  }

  async function record() {
    const current = ++attempt.current;
    setStatus(null);
    setRecording(true);
    setPlaying(false);
    let card: ReturnType<typeof writeCardFile> | null = null;
    try {
      card = writeCardFile("flyover-overlay.png", await cardPng(overlay.current));
      // Stop or Close came while the overlay was drawn.
      if (attempt.current !== current) return;
      const file = await flyover.current?.record(card.file.uri, videoSeconds);
      if (!file) return;
      if (attempt.current !== current) {
        deleteVideo(file);
        return;
      }
      haptic("success");
      keep(file);
    } catch (error) {
      if (attempt.current !== current || (error instanceof Error && /cancel/i.test(error.message))) return;
      haptic("error");
      setStatus({ tone: "danger", text: error instanceof Error && error.message ? error.message : shareCopy.failed });
    } finally {
      card?.remove();
      if (attempt.current === current) setRecording(false);
    }
  }

  function stop() {
    attempt.current += 1;
    setRecording(false);
    void flyover.current?.cancelRecording();
  }

  function close() {
    attempt.current += 1;
    void flyover.current?.cancelRecording();
    navigation.goBack();
  }

  async function stories(file: string) {
    const opened = await FitnessShare.shareToInstagramStories({ video: file });
    if (opened === "notInstalled") setStatus({ tone: "warning", text: shareCopy.instagramMissing });
    else if (opened === "notConfigured") await shareVideo(file);
  }
  async function saveVideo(file: string) {
    await FitnessShare.saveToPhotos(file, true);
    haptic("success");
    setStatus({ tone: "success", text: shareCopy.flyoverSaved });
  }
  async function shareVideo(file: string) {
    if (!(await isAvailableAsync())) throw new Error("Sharing is not available on this iPhone.");
    await shareAsync(file, { mimeType: "video/mp4", UTI: "public.mpeg-4", dialogTitle: shareCopy.share });
  }
  function act(action: (file: string) => Promise<void>) {
    if (!video) return;
    action(video).catch((error: unknown) => {
      haptic("error");
      setStatus({ tone: "danger", text: error instanceof Error && error.message ? error.message : shareCopy.failed });
    });
  }

  return (
    <View className="flex-1 bg-ink" testID="screen-flyover">
      {stored ? (
        <Flyover
          ref={flyover}
          className="absolute inset-0"
          {...routeQuery(stored, distanceKm)}
          satellite={shownView === "satellite"}
          orbit={shownView === "orbit"}
          playing={playing && !recording}
          speed={speed}
          colors={{ volt: shareColours.volt, ink: shareColours.ink }}
          onRoute={(event) => setShown(event.nativeEvent.shown)}
          onProgress={(event) => setFraction(event.nativeEvent.fraction)}
          onEnd={() => setPlaying(false)}
        />
      ) : null}
      {/* The card drawn over a recording, kept out of sight. */}
      {overlayXml ? (
        <View className="absolute top-0 left-0 opacity-0" pointerEvents="none" accessibilityElementsHidden>
          <SvgXml xml={overlayXml} override={{ ref: overlay, ...cardExportSize() }} />
        </View>
      ) : null}
      <SafeAreaView className="flex-1 justify-between" edges={["top", "bottom"]} pointerEvents="box-none">
        <View className="gap-3 px-4 pt-2">
          <View className="flex-row items-center gap-3">
            <IconButton icon="xmark" label={shareCopy.close} tone="onInk" onPress={close} testID="flyover-close" />
            <AppText weight="semibold" tone="ink" numberOfLines={1} className="flex-1 text-[17px]">
              {name || shareCopy.flyover}
            </AppText>
          </View>
          <View className={orbitShown ? "self-stretch" : "w-56 self-center"}>
            <Segmented
              label={shareCopy.flyoverView}
              options={[
                { value: "map", label: shareCopy.flyoverMap },
                { value: "satellite", label: shareCopy.flyoverSatellite },
                ...(orbitShown ? [{ value: "orbit" as const, label: shareCopy.flyoverOrbit }] : []),
              ]}
              value={shownView}
              onChange={setView}
              disabled={recording}
              testID="flyover-style"
            />
          </View>
        </View>

        {shown === false || load.state === "none" || load.state === "failed" ? (
          <View className="px-4">
            <Notice tone="warning" testID="flyover-no-route">
              {shareCopy.flyoverNoRoute}
            </Notice>
          </View>
        ) : null}

        <View className="mx-3 mb-2 gap-3 rounded-[28px] bg-ink/90 p-4 border-continuous">
          <View className="flex-row">
            {[
              { label: shareFieldLabels.distance, value: stats.distance, unit: "km" },
              { label: shareFieldLabels.pace, value: stats.pace, unit: "/km" },
              { label: shareFieldLabels.time, value: stats.time, unit: "" },
            ].map((stat) => (
              <View key={stat.label} className="flex-1 gap-0.5">
                <Eyebrow tone="inkMuted">{stat.label}</Eyebrow>
                <AppText tone="ink" weight="bold" numeric className="text-2xl tracking-tight">
                  {stat.value}
                  {stat.unit ? (
                    <AppText tone="inkMuted" weight="medium" className="text-sm">
                      {` ${stat.unit}`}
                    </AppText>
                  ) : null}
                </AppText>
              </View>
            ))}
          </View>
          <Scrubber fraction={fraction} onSeek={seek} disabled={recording} />
          {status ? (
            <Notice tone={status.tone} testID="flyover-status">
              {status.text}
            </Notice>
          ) : null}
          {video ? (
            <View
              className={cn("border-y border-ink-foreground/10 py-3", large ? "gap-2.5" : "flex-row items-start gap-2")}
            >
              <ActionButton
                icon="camera.fill"
                label={shareCopy.stories}
                accessibilityLabel={shareCopy.instagramStories}
                tone="primary"
                surface="ink"
                stacked={large}
                onPress={() => act(stories)}
                testID="flyover-stories"
              />
              <ActionButton
                icon="square.and.arrow.down"
                label={shareCopy.save}
                accessibilityLabel={shareCopy.saveVideo}
                tone="onInk"
                surface="ink"
                stacked={large}
                onPress={() => act(saveVideo)}
                testID="flyover-save"
              />
              <ActionButton
                icon="square.and.arrow.up"
                label={shareCopy.share}
                tone="onInk"
                surface="ink"
                stacked={large}
                onPress={() => act(shareVideo)}
                testID="flyover-share"
              />
            </View>
          ) : null}
          <View className="flex-row items-center gap-2">
            <IconButton
              icon={playing ? "pause.fill" : "play.fill"}
              label={playing ? shareCopy.pause : shareCopy.play}
              tone="primary"
              disabled={recording || !shown}
              onPress={() => {
                if (!playing && fraction >= 0.999) seek(0);
                setPlaying(!playing);
              }}
              testID="flyover-play"
            />
            <Button
              label={`${speed}×`}
              tone="onInk"
              size="compact"
              accessibilityLabel={`${shareCopy.speed} ${speed}×`}
              disabled={recording}
              onPress={() => {
                haptic("selection");
                setSpeed(speeds[(speeds.indexOf(speed) + 1) % speeds.length]!);
              }}
              testID="flyover-speed"
            />
            <View className="flex-1" />
            {recording ? (
              <Button
                label={shareCopy.flyoverRecording}
                icon="stop.fill"
                tone="danger"
                size="compact"
                accessibilityHint={shareCopy.flyoverStop}
                onPress={stop}
                testID="flyover-cancel"
              />
            ) : (
              <Button
                label={shareCopy.flyoverRecord}
                icon="record.circle"
                tone="ink"
                size="compact"
                disabled={!shown}
                onPress={() => void record()}
                testID="flyover-record"
              />
            )}
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}
