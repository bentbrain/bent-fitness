import type { StaticScreenProps } from "@react-navigation/native";
import { paceColourRange, runTrack } from "@bent/fitness-contracts/run-results";
import {
  defaultRunShareFields,
  defaultWorkoutShareFields,
  runShareContent,
  runTemplatesFor,
  shareCopy,
  shareFieldLabels,
  shareFieldAvailable,
  shareFieldOn,
  shareFieldsFor,
  shareFileName,
  shareTemplateInfo,
  toggleShareField,
  workoutShareContent,
  workoutShareTemplates,
} from "@bent/fitness-contracts/share";
import type { ShareContent, ShareField, ShareFields, ShareTemplate } from "@bent/fitness-contracts/share";
import { routeSlot, shareCardSvg, shareColours } from "@bent/fitness-contracts/share-card";
import { runSessions } from "@bent/fitness-contracts/week";
import { setImageAsync } from "expo-clipboard";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Defs, LinearGradient, Pattern, Rect, Stop, SvgXml } from "react-native-svg";
import { FitnessHealth, FitnessShare } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { ActionButton, Button } from "../../ui/Button";
import { EmptyState, Notice } from "../../ui/Layout";
import { Segmented } from "../../ui/Form";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { haptic } from "../../ui/haptics";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";
import { historySessions, sessionName } from "./history";
import type { RunEntry, WorkoutEntry } from "./history";
import { routeQuery, useRunDetails } from "./runDetails";
import { cardExportSize, cardPng, nativeRouteSlot, routeDataUrl, writeCardFile } from "./shareCard";

/** The preview's size in points: a 9:16 card that leaves room for the choices below. */
const preview = { width: 234, height: 416 };
const thumb = { width: 63, height: 112 };

type Status = { tone: "success" | "warning" | "danger"; text: string } | null;

/** Whether the route is in Apple Health on this iPhone, for the run's details. */
function useHasRoute(query: ReturnType<typeof routeQuery> | null) {
  const [found, setFound] = useState<{ key: string; has: boolean } | null>(null);
  const key = query ? `${query.startedAt}:${query.seconds}:${query.metres}` : "";
  useEffect(() => {
    if (!query || !FitnessHealth.healthDataAvailable()) return;
    let live = true;
    FitnessShare.hasRoute(query).then(
      (has) => {
        if (live) setFound({ key, has });
      },
      () => {
        if (live) setFound({ key, has: false });
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the inputs.
  }, [key]);
  return found?.key === key && found.has;
}

/**
 * Share a run or workout from History as an image for Instagram Stories,
 * Photos or any app. Each card lists the figures the person switches on;
 * route cards draw the run's route from Apple Health on this iPhone.
 */
export function ShareScreen({ route }: StaticScreenProps<{ recordId: string }>) {
  const { sync } = useConfiguredAccount();
  const session = historySessions(sync.records).find(({ id }) => id === route.params.recordId);
  if (!session)
    return (
      <View className="flex-1 bg-screen p-4" testID="screen-share">
        <EmptyState
          icon="list.bullet.rectangle"
          title="Not in History"
          body="This session was removed or changed on another device."
        />
      </View>
    );
  return session.data.kind === "run" ? (
    <RunShare run={{ ...session, data: session.data }} />
  ) : (
    <WorkoutShare workout={{ ...session, data: session.data }} />
  );
}

function RunShare({ run }: { run: RunEntry }) {
  const { sync, settings } = useConfiguredAccount();
  const { load } = useRunDetails(run.id, run.data.details?.version);
  const stored = load.state === "ready" ? load.details : undefined;
  const query = useMemo(() => (stored ? routeQuery(stored, run.data.distanceKm) : null), [stored, run.data.distanceKm]);
  const hasRoute = useHasRoute(query);
  const pace = useMemo(() => {
    const track = stored ? runTrack(stored.details) : null;
    return track ? paceColourRange(track) : null;
  }, [stored]);
  const name = sessionName(run, runSessions(settings, sync.records));
  const content = useMemo(
    () => runShareContent({ name, run: run.data, details: stored?.details, hasRoute }),
    [name, run.data, stored, hasRoute],
  );
  return (
    <ShareBody
      content={content}
      templates={runTemplatesFor(hasRoute)}
      defaults={defaultRunShareFields}
      date={run.data.date}
      route={query && hasRoute ? { query, pace } : null}
    />
  );
}

function WorkoutShare({ workout }: { workout: WorkoutEntry }) {
  const { settings } = useConfiguredAccount();
  const units = settings?.units ?? "kg";
  const content = useMemo(() => workoutShareContent(workout.data, units), [workout.data, units]);
  return (
    <ShareBody
      content={content}
      templates={[...workoutShareTemplates]}
      defaults={defaultWorkoutShareFields}
      date={workout.data.date}
      route={null}
    />
  );
}

/**
 * The route image for the chosen card, drawn natively and held as a data URL.
 * `failed` is set when the iPhone couldn't draw it; `retry` draws it again.
 */
function useRouteImage(
  route: { query: ReturnType<typeof routeQuery>; pace: { fast: number; slow: number } | null } | null,
  slot: ReturnType<typeof routeSlot>,
) {
  const cache = useRef(new Map<string, string>());
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = route && slot ? JSON.stringify([route.query, slot]) : "";
  useEffect(() => {
    if (!route || !slot) return;
    // A card drawn again, by Try again or by coming back to it, starts without the failure.
    setFailed((current) => (current === key ? null : current));
    const cached = cache.current.get(key);
    if (cached) {
      setImage({ key, url: cached });
      return;
    }
    let live = true;
    FitnessShare.renderRoute(route.query, nativeRouteSlot(slot, route.pace))
      .then((file) => (file ? routeDataUrl(file) : null))
      .then((url) => {
        if (!url) throw new Error(shareCopy.routeFailed);
        cache.current.set(key, url);
        if (live) setImage({ key, url });
      })
      .catch(() => {
        if (live) setFailed(key);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the inputs.
  }, [key, attempt]);
  return {
    url: image?.key === key ? image.url : undefined,
    failed: key !== "" && failed === key,
    retry: () => setAttempt((count) => count + 1),
  };
}

function ShareBody({
  content,
  templates,
  defaults,
  date,
  route,
}: {
  content: ShareContent;
  templates: ShareTemplate[];
  defaults: ShareFields;
  date: string;
  route: { query: ReturnType<typeof routeQuery>; pace: { fast: number; slow: number } | null } | null;
}) {
  const [picked, setPicked] = useState<ShareTemplate | null>(null);
  const template = picked && templates.includes(picked) ? picked : templates[0]!;
  const [fields, setFields] = useState<ShareFields>(defaults);
  const [backdrop, setBackdrop] = useState<"photo" | "clear">("photo");
  const [busy, setBusy] = useState<"stories" | "copy" | "save" | "share" | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const svg = useRef<Svg>(null);
  const info = shareTemplateInfo[template];
  const slot = fields.map === false && info.route === "optional" ? null : routeSlot(template, content, fields);
  const { url: routeImage, failed: routeFailed, retry: retryRoute } = useRouteImage(route, slot);
  const waitingForRoute = Boolean(slot && route && !routeImage);
  const xml = useMemo(
    () => shareCardSvg({ template, content, fields, routeImage, ...preview }),
    [template, content, fields, routeImage],
  );
  const choices = shareFieldsFor(content, template);

  function toggle(field: ShareField) {
    haptic("selection");
    setFields((current) => toggleShareField(content, template, current, field));
  }

  /** Runs one action on a fresh PNG of the card, then deletes the file. */
  async function run(action: NonNullable<typeof busy>, act: (file: { uri: string }, base64: string) => Promise<void>) {
    setBusy(action);
    setStatus(null);
    let written: ReturnType<typeof writeCardFile> | null = null;
    try {
      const base64 = await cardPng(svg.current);
      written = writeCardFile(shareFileName(content.kind, date), base64);
      await act(written.file, base64);
    } catch (error) {
      haptic("error");
      setStatus({ tone: "danger", text: error instanceof Error && error.message ? error.message : shareCopy.failed });
    } finally {
      written?.remove();
      setBusy(null);
    }
  }

  const share = (file: { uri: string }) =>
    isAvailableAsync().then((available) => {
      if (!available) throw new Error("Sharing is not available on this iPhone.");
      return shareAsync(file.uri, { mimeType: "image/png", UTI: "public.png", dialogTitle: shareCopy.share });
    });

  const stories = () =>
    run("stories", async (file) => {
      const opened = await FitnessShare.shareToInstagramStories(
        info.transparent
          ? { sticker: file.uri, topColor: shareColours.ink, bottomColor: "#2a2e24" }
          : { background: file.uri },
      );
      if (opened === "notInstalled") {
        setStatus({ tone: "warning", text: shareCopy.instagramMissing });
        return;
      }
      // Without a Meta App ID Instagram can't take the card directly, so the share sheet offers it.
      if (opened === "notConfigured") await share(file);
    });
  const copy = () =>
    run("copy", async (_file, base64) => {
      await setImageAsync(base64);
      haptic("success");
      setStatus({ tone: "success", text: shareCopy.copied });
    });
  const save = () =>
    run("save", async (file) => {
      await FitnessShare.saveToPhotos(file.uri, false);
      haptic("success");
      setStatus({ tone: "success", text: shareCopy.saved });
    });

  const large = useLargeText();
  const label = shareCopy.cardLabel(info.title, content.kind);
  const disabled = busy !== null || waitingForRoute;

  return (
    <ScrollView
      className="flex-1 bg-screen"
      contentContainerClassName="gap-6 px-4 pt-2 pb-10"
      contentInsetAdjustmentBehavior="automatic"
      testID="screen-share"
    >
      <View className="items-center gap-3">
        <View
          className="overflow-hidden rounded-2xl bg-ink border-continuous"
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          testID="share-preview"
        >
          {info.transparent ? <Backdrop kind={backdrop} /> : null}
          <SvgXml xml={xml} width={preview.width} height={preview.height} />
          {/* The card at its export size, which Copy, Save, Share and Instagram Stories send. */}
          <View className="absolute top-0 left-0 opacity-0" pointerEvents="none" accessibilityElementsHidden>
            <SvgXml xml={xml} override={{ ref: svg, ...cardExportSize() }} />
          </View>
        </View>
        {info.transparent ? (
          <View className="w-56">
            <Segmented
              label={shareCopy.previewBackground}
              options={[
                { value: "photo", label: shareCopy.previewOnPhoto },
                { value: "clear", label: shareCopy.previewClear },
              ]}
              value={backdrop}
              onChange={setBackdrop}
              testID="share-backdrop"
            />
          </View>
        ) : null}
      </View>

      <View className="gap-2">
        <Eyebrow>{shareCopy.templates}</Eyebrow>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 py-1">
          {templates.map((option) => (
            <TemplateThumb
              key={option}
              template={option}
              content={content}
              fields={fields}
              selected={option === template}
              onPress={() => {
                haptic("selection");
                setPicked(option);
              }}
            />
          ))}
        </ScrollView>
      </View>

      <View className="gap-2">
        <Eyebrow>{shareCopy.show}</Eyebrow>
        <View className="flex-row flex-wrap gap-2">
          {choices.map((field) => (
            <FieldChip
              key={field}
              label={shareFieldLabels[field]}
              on={shareFieldOn(content, template, fields, field)}
              disabled={!shareFieldAvailable(fields, field)}
              onPress={() => toggle(field)}
            />
          ))}
        </View>
      </View>

      <View className="gap-4 border-t border-border pt-5">
        {routeFailed ? (
          <Notice
            tone="danger"
            testID="share-route-failed"
            action={
              <Button
                label={shareCopy.tryAgain}
                tone="plain"
                size="compact"
                onPress={retryRoute}
                testID="share-route-retry"
              />
            }
          >
            {shareCopy.routeFailed}
          </Notice>
        ) : null}
        {status ? (
          <Notice tone={status.tone} testID="share-status">
            {status.text}
          </Notice>
        ) : null}
        <View className={large ? "gap-2.5" : "flex-row items-start gap-2"}>
          <ActionButton
            icon="camera.fill"
            label={shareCopy.stories}
            accessibilityLabel={shareCopy.instagramStories}
            tone="primary"
            stacked={large}
            onPress={() => void stories()}
            busy={busy === "stories"}
            disabled={disabled}
            testID="share-stories"
          />
          <ActionButton
            icon="doc.on.doc"
            label={shareCopy.copy}
            accessibilityLabel={info.transparent ? shareCopy.copySticker : shareCopy.copyImage}
            stacked={large}
            onPress={() => void copy()}
            busy={busy === "copy"}
            disabled={disabled}
            testID="share-copy"
          />
          <ActionButton
            icon="square.and.arrow.down"
            label={shareCopy.save}
            accessibilityLabel={shareCopy.saveImage}
            stacked={large}
            onPress={() => void save()}
            busy={busy === "save"}
            disabled={disabled}
            testID="share-save"
          />
          <ActionButton
            icon="square.and.arrow.up"
            label={shareCopy.share}
            stacked={large}
            onPress={() => void run("share", share)}
            busy={busy === "share"}
            disabled={disabled}
            testID="share-share"
          />
        </View>
      </View>
    </ScrollView>
  );
}

function TemplateThumb({
  template,
  content,
  fields,
  selected,
  onPress,
}: {
  template: ShareTemplate;
  content: ShareContent;
  fields: ShareFields;
  selected: boolean;
  onPress: () => void;
}) {
  const info = shareTemplateInfo[template];
  const xml = useMemo(() => shareCardSvg({ template, content, fields, ...thumb }), [template, content, fields]);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={info.title}
      accessibilityState={{ selected }}
      className="items-center gap-1.5 active:opacity-70"
      testID={`share-template-${template}`}
    >
      <View
        className={cn(
          "overflow-hidden rounded-lg border-2 bg-ink border-continuous",
          selected ? "border-volt" : "border-transparent",
        )}
      >
        {info.transparent ? <Backdrop kind="photo" size={thumb} /> : null}
        <SvgXml xml={xml} width={thumb.width} height={thumb.height} />
      </View>
      <AppText textRole="caption" weight={selected ? "semibold" : "regular"} tone={selected ? "default" : "muted"}>
        {info.title}
      </AppText>
    </Pressable>
  );
}

function FieldChip({
  label,
  on,
  disabled,
  onPress,
}: {
  label: string;
  on: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      className={cn(
        "min-h-9 flex-row items-center gap-1.5 rounded-full border px-3.5 border-continuous active:opacity-70",
        on ? "border-ink bg-ink" : "border-border-strong bg-card",
        disabled && "opacity-40",
      )}
    >
      {on ? <Symbol name="checkmark" size={12} tintColorClassName="accent-volt" /> : null}
      <AppText textRole="footnote" weight="medium" tone={on ? "ink" : "secondary"}>
        {label}
      </AppText>
    </Pressable>
  );
}

/**
 * Behind a transparent card's preview: a dusk gradient standing in for a
 * photo, or a checkerboard for a clear background. The exported image stays clear.
 */
function Backdrop({ kind, size = preview }: { kind: "photo" | "clear"; size?: { width: number; height: number } }) {
  return (
    <View className="absolute inset-0" pointerEvents="none">
      <Svg width={size.width} height={size.height}>
        <Defs>
          <LinearGradient id="dusk" x1="0" y1="0" x2="0.4" y2="1">
            <Stop offset="0" stopColor="#3d4f6b" />
            <Stop offset="0.55" stopColor="#8a6f74" />
            <Stop offset="1" stopColor="#d9a06b" />
          </LinearGradient>
          <Pattern id="checks" width="16" height="16" patternUnits="userSpaceOnUse">
            <Rect width="16" height="16" fill="#e7e8e2" />
            <Rect width="8" height="8" fill="#cfd1c8" />
            <Rect x="8" y="8" width="8" height="8" fill="#cfd1c8" />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill={kind === "photo" ? "url(#dusk)" : "url(#checks)"} />
      </Svg>
    </View>
  );
}
