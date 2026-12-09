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
import type { RouteSlot } from "@bent/fitness-contracts/share-card";
import { runSessions } from "@bent/fitness-contracts/week";
import { setImageAsync } from "expo-clipboard";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import Svg, { Defs, LinearGradient, Pattern, Rect, Stop, SvgXml } from "react-native-svg";
import { FitnessHealth, FitnessShare } from "../../../modules/fitness-health";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { ActionButton, Button } from "../../ui/Button";
import { Image } from "../../ui/Image";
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
import { CardImages, cardContentRevision, cardImageKey, nextCard, pngDataUrl } from "./cardImages";
import type { CardImageSize } from "./cardImages";
import { useSvgSnapshots } from "./CardSnapshot";
import { cardExportSize, nativeRouteSlot, routeDataUrl, writeCardFile } from "./shareCard";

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
  const routeSource = useMemo(() => (query && hasRoute ? { query, pace } : null), [query, hasRoute, pace]);
  return (
    <ShareBody
      content={content}
      templates={runTemplatesFor(hasRoute)}
      defaults={defaultRunShareFields}
      date={run.data.date}
      route={routeSource}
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

type RouteSource = { query: ReturnType<typeof routeQuery>; pace: { fast: number; slow: number } | null };

/**
 * Route images for the cards that draw the route, drawn natively one at a
 * time, the chosen card's first, and held as data URLs while the screen is
 * open. `failed` is set when the iPhone couldn't draw the chosen card's
 * route; `retry`, or choosing the card again, draws it again.
 */
function useRouteImages(route: RouteSource | null, slots: Map<ShareTemplate, RouteSlot | null>, chosen: ShareTemplate) {
  const cache = useRef(new Map<string, { id: number; url: string }>());
  const failures = useRef(new Set<string>());
  const loading = useRef(false);
  const ids = useRef(0);
  const mounted = useRef(true);
  const [loaded, setLoaded] = useState(0);
  const keyOf = (template: ShareTemplate) => {
    const slot = slots.get(template);
    return route && slot ? JSON.stringify([route.query, slot]) : "";
  };
  const order = [chosen, ...[...slots.keys()].filter((template) => template !== chosen)];
  const keys = order.map(keyOf);
  const chosenKey = keys[0]!;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A card chosen again starts without its route's failure.
  useEffect(() => {
    if (failures.current.delete(chosenKey)) setLoaded((count) => count + 1);
  }, [chosenKey]);

  useEffect(() => {
    if (!route || loading.current) return;
    const at = keys.findIndex((key) => key !== "" && !cache.current.has(key) && !failures.current.has(key));
    if (at < 0) return;
    const key = keys[at]!;
    loading.current = true;
    FitnessShare.renderRoute(route.query, nativeRouteSlot(slots.get(order[at]!)!, route.pace))
      .then((file) => (file ? routeDataUrl(file) : null))
      .then((url) => {
        if (!url) throw new Error(shareCopy.routeFailed);
        ids.current += 1;
        cache.current.set(key, { id: ids.current, url });
      })
      .catch(() => failures.current.add(key))
      .finally(() => {
        loading.current = false;
        if (mounted.current) setLoaded((count) => count + 1);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys stand for the route and slots.
  }, [keys.join("\n"), loaded]);

  return {
    /** The route image drawn for `template`, or undefined while it's drawn, when it failed or when the card draws none. */
    image: (template: ShareTemplate) => cache.current.get(keyOf(template)),
    /** Whether `template` waits for its route image. */
    waiting: (template: ShareTemplate) => {
      const key = keyOf(template);
      return key !== "" && !cache.current.has(key) && !failures.current.has(key);
    },
    failed: chosenKey !== "" && failures.current.has(chosenKey),
    /** Counts route images drawn or failed, so pictures that wait for them are drawn next. */
    version: loaded,
    retry: () => {
      failures.current.delete(chosenKey);
      setLoaded((count) => count + 1);
    },
  };
}

/** Card pictures kept at once: two sets of every card at both sizes, so switching a figure back shows at once too. */
const keptImages = 24;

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
  route: RouteSource | null;
}) {
  const [picked, setPicked] = useState<ShareTemplate | null>(null);
  const template = picked && templates.includes(picked) ? picked : templates[0]!;
  const [fields, setFields] = useState<ShareFields>(defaults);
  const [backdrop, setBackdrop] = useState<"photo" | "clear">("photo");
  const [busy, setBusy] = useState<"stories" | "copy" | "save" | "share" | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const info = shareTemplateInfo[template];
  const slots = useMemo(
    () =>
      new Map(
        templates.map((option) => [
          option,
          fields.map === false && shareTemplateInfo[option].route === "optional"
            ? null
            : routeSlot(option, content, fields),
        ]),
      ),
    [templates, content, fields],
  );
  const routes = useRouteImages(route, slots, template);
  const routeImage = routes.image(template)?.url;
  const waitingForRoute = routes.waiting(template);
  const choices = shareFieldsFor(content, template);
  const { snapshot, element: drawing } = useSvgSnapshots();
  const [images] = useState(() => new CardImages(keptImages));
  const [drawn, setDrawn] = useState(0);
  const busyDrawing = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Names pictures by the figures they show, so ones drawn before the run's details arrived are drawn again.
  const revision = useMemo(() => cardContentRevision(content), [content]);

  // Every card's picture, in the order they're drawn: the chosen card, the thumbnails, then the other cards.
  const wanted = useMemo(() => {
    const card = (option: ShareTemplate, size: CardImageSize) => {
      const routeId = size === "preview" ? (routes.image(option)?.id ?? null) : null;
      return { key: cardImageKey(option, size, revision, fields, routeId), template: option, size };
    };
    return [
      ...(routes.waiting(template) ? [] : [card(template, "preview")]),
      ...templates.map((option) => card(option, "thumb")),
      ...templates
        .filter((option) => option !== template && !routes.waiting(option))
        .map((option) => card(option, "preview")),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `routes.version` stands for the route images.
  }, [templates, template, revision, fields, routes.version]);
  const chosenKey = wanted[0]?.template === template && wanted[0].size === "preview" ? wanted[0].key : "";

  // Draws the next card waiting: the chosen card at once, the others when the screen is idle.
  useEffect(() => {
    if (busyDrawing.current || busy) return;
    const card = nextCard(wanted, images);
    if (!card) return;
    const start = () => {
      busyDrawing.current = true;
      const size = card.size === "preview" ? preview : thumb;
      const xml = shareCardSvg({
        template: card.template,
        content,
        fields,
        routeImage: card.size === "preview" ? routes.image(card.template)?.url : undefined,
        ...size,
      });
      snapshot(xml, size, card.key === chosenKey)
        .then((base64) => images.add(card.key, card.template, card.size, pngDataUrl(base64)))
        .catch(() => images.fail(card.key))
        .finally(() => {
          busyDrawing.current = false;
          if (mounted.current) setDrawn((count) => count + 1);
        });
    };
    if (card.key === chosenKey) {
      start();
      return;
    }
    const idle = requestIdleCallback(start, { timeout: 400 });
    return () => cancelIdleCallback(idle);
    // A picture is stored under the key it was scheduled with, which names the content it was drawn from.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `wanted` stands for the content, fields and route images; `drawn` counts finished pictures.
  }, [wanted, busy, drawn]);

  const shownImage = (option: ShareTemplate, size: CardImageSize) => {
    const exact = wanted.find((card) => card.template === option && card.size === size);
    return (exact && images.get(exact.key)) ?? images.latest(option, size);
  };
  // A card that couldn't be drawn as a picture shows its SVG instead.
  const live = chosenKey !== "" && images.hasFailed(chosenKey);
  const liveXml = useMemo(
    () => (live ? shareCardSvg({ template, content, fields, routeImage, ...preview }) : ""),
    [live, template, content, fields, routeImage],
  );

  const toggle = useCallback(
    (field: ShareField) => {
      haptic("selection");
      setFields((current) => toggleShareField(content, template, current, field));
    },
    [content, template],
  );
  const pick = useCallback((option: ShareTemplate) => {
    haptic("selection");
    setPicked(option);
  }, []);

  /** Runs one action on a fresh PNG of the card at export size, then deletes the file. */
  async function run(action: NonNullable<typeof busy>, act: (file: { uri: string }, base64: string) => Promise<void>) {
    setBusy(action);
    setStatus(null);
    let written: ReturnType<typeof writeCardFile> | null = null;
    try {
      const base64 = await snapshot(shareCardSvg({ template, content, fields, routeImage }), cardExportSize(), true);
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
  // A card that draws the route exports only once its route is drawn.
  const disabled = busy !== null || waitingForRoute || routes.failed;

  return (
    <ScrollView
      className="flex-1 bg-screen"
      contentContainerClassName="gap-6 px-4 pt-2 pb-10"
      contentInsetAdjustmentBehavior="automatic"
      testID="screen-share"
    >
      <View className="items-center gap-3">
        <View
          className="h-[416px] w-[234px] overflow-hidden rounded-2xl bg-ink border-continuous"
          accessible
          accessibilityRole="image"
          accessibilityLabel={label}
          testID="share-preview"
        >
          {info.transparent ? <Backdrop kind={backdrop} /> : null}
          {/* Every card drawn so far stays in place, so choosing one shows it at once. */}
          {templates.map((option) => {
            // The chosen card's SVG shows instead of its picture when the picture couldn't be drawn.
            const uri = live && option === template ? undefined : shownImage(option, "preview");
            return uri ? (
              <Image
                key={option}
                source={{ uri }}
                className={cn("absolute inset-0", option === template ? "opacity-100" : "opacity-0")}
                cachePolicy="none"
                transition={null}
              />
            ) : null;
          })}
          {live ? <SvgXml xml={liveXml} width={preview.width} height={preview.height} /> : null}
        </View>
        {/* The card being drawn, at a thumbnail, preview or export size, out of sight. */}
        {drawing}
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
              uri={shownImage(option, "thumb")}
              selected={option === template}
              onPick={pick}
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
              field={field}
              on={shareFieldOn(content, template, fields, field)}
              disabled={!shareFieldAvailable(fields, field)}
              onToggle={toggle}
            />
          ))}
        </View>
      </View>

      <View className="gap-4 border-t border-border pt-5">
        {routes.failed ? (
          <Notice
            tone="danger"
            testID="share-route-failed"
            action={
              <Button
                label={shareCopy.tryAgain}
                tone="plain"
                size="compact"
                onPress={routes.retry}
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

/** A card to choose, shown as its finished picture. */
const TemplateThumb = memo(function TemplateThumb({
  template,
  uri,
  selected,
  onPick,
}: {
  template: ShareTemplate;
  uri: string | undefined;
  selected: boolean;
  onPick: (template: ShareTemplate) => void;
}) {
  const info = shareTemplateInfo[template];
  const onPress = useCallback(() => onPick(template), [onPick, template]);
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
          "h-[116px] w-[67px] overflow-hidden rounded-lg border-2 bg-ink border-continuous",
          selected ? "border-volt" : "border-transparent",
        )}
      >
        {info.transparent ? <Backdrop kind="photo" size={thumb} /> : null}
        {uri ? <Image source={{ uri }} className="h-[112px] w-[63px]" cachePolicy="none" transition={null} /> : null}
      </View>
      <AppText textRole="caption" weight={selected ? "semibold" : "regular"} tone={selected ? "default" : "muted"}>
        {info.title}
      </AppText>
    </Pressable>
  );
});

const FieldChip = memo(function FieldChip({
  field,
  on,
  disabled,
  onToggle,
}: {
  field: ShareField;
  on: boolean;
  disabled: boolean;
  onToggle: (field: ShareField) => void;
}) {
  const onPress = useCallback(() => onToggle(field), [onToggle, field]);
  const label = shareFieldLabels[field];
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
});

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
