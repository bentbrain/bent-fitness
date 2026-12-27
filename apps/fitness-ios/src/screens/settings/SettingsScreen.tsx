import { nativeApplicationVersion, nativeBuildVersion } from "expo-application";
import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { cva } from "class-variance-authority";
import { formatDate, nutrientInfo, nutrients, settingsId } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { setupCopy } from "@bent/fitness-contracts/onboarding";
import { appearanceCopy, themeChoices } from "@bent/fitness-contracts/appearance";
import type { ThemePreference } from "@bent/fitness-contracts/appearance";
import { nextRoutineKind } from "@bent/fitness-contracts/repeating-week";
import { runCopy, speaksOnWatch, watchSpeechContract } from "@bent/fitness-contracts/running";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { fitnessOrigin, sameSignIn, useConfiguredAccount } from "../../account/AccountProvider";
import { openAccountDeletion, signOutAndClearAccount } from "../../account/website";
import { useSetupAvailability } from "../../account/setup";
import { appearance, useAppearance } from "../../data/appearance";
import { useReminderSettings } from "../../data/reminders";
import { clockText } from "../../logic/reminders";
import { useTabNavigation } from "../../navigation/hooks";
import { Button } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { Notice } from "../../ui/Layout";
import { ListRow, ListSection, ListToggleRow } from "../../ui/List";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { Symbol } from "../../ui/Symbol";
import type { SFSymbol } from "../../ui/Symbol";
import { TabScreen } from "../../ui/TabScreen";
import { useLargeText } from "../../ui/textSize";
import { AppText, Eyebrow } from "../../ui/Text";
import { AppearanceTiles } from "./AppearanceTiles";
import { RepeatingWeek } from "./RepeatingWeek";
import { dumbbellRange, routineRest, settingsRevision, signOutMessage } from "./rules";
import { shareJson, sharePending } from "./share";

/** The most routines a plan keeps. */
const maximumRoutines = 8;

/** A fact beside a routine's name: an icon with a number. */
function Fact({ icon, text }: { icon: SFSymbol; text: string }) {
  return (
    <View className="flex-row items-center gap-1">
      <Symbol name={icon} size={13} tintColorClassName="accent-foreground-muted" />
      <AppText tone="muted" numeric className="font-mono text-[13px] leading-4">
        {text}
      </AppText>
    </View>
  );
}

const nextMark = cva("size-5 rounded-md border-[1.5px] border-dashed border-continuous", {
  variants: {
    kind: {
      a: "border-session-a",
      b: "border-session-b",
      c: "border-session-c",
      run: "border-session-run",
      other: "border-session-other",
    },
  },
});

/** The colour the next routine takes, as an empty dashed cell. */
function NextRoutineMark({ kind }: { kind: SessionKind }) {
  return (
    <View
      data-slot="next-routine-mark"
      className={nextMark({ kind })}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

/**
 * The Settings tab: appearance, the repeating week, routines, audio, nutrients,
 * the planning profile, equipment, reminders, Apple Health, data and the
 * account, and About.
 */
export function SettingsScreen() {
  // Every tab's stack holds the Settings screens, so Week's stack types them.
  const navigation = useTabNavigation<"WeekTab">();
  const { owner, sync, settings, api } = useConfiguredAccount();
  const reminder = useReminderSettings();
  const large = useLargeText();
  const { theme, unsaved: themeUnsaved } = useAppearance();
  function chooseTheme(next: ThemePreference) {
    if (!appearance.set(next)) haptic("error");
  }
  const { assistantEndpoint } = useSetupAvailability();
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [audioError, setAudioError] = useState("");
  const [pageError, setPageError] = useState("");
  /** Saves whether Apple Watch stays silent during runs, as soon as the switch moves. */
  function muteWatch(muted: boolean) {
    const saved = sync.put({ ...settings, watchSpeech: !muted }, settingsId, settingsRevision(sync.records));
    if (!saved) haptic("error");
    setAudioError(saved ? "" : "byo.fitness could not save this change. Check your sync status, then try again.");
  }

  /** Opens a page of the Fitness website in the in-app browser. */
  function openPage(path: string) {
    setPageError("");
    void openBrowserAsync(`${fitnessOrigin}${path}`).catch(() =>
      setPageError("byo.fitness could not open the website. Try again."),
    );
  }

  async function exportAccount() {
    setExporting(true);
    setError("");
    // The export belongs to the sign-in it started under.
    const signedIn = sameSignIn(owner);
    try {
      const text = await api.exportAccount();
      JSON.parse(text);
      await shareJson("fitness-export.json", text, "Export account data and photos", signedIn);
      haptic("success");
    } catch {
      haptic("error");
      setError("Export did not finish. No file was saved. Check your connection and try again.");
    } finally {
      setExporting(false);
    }
  }

  async function exportPending(signedIn: () => boolean) {
    setError("");
    try {
      await sharePending(() => sync.draftExport(), signedIn);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Pending changes could not be exported. Try again.");
    }
  }

  function signOut() {
    haptic("warning");
    // Queued changes and typed workout values both stay only on this iPhone.
    const unsaved = sync.unsaved();
    // The alert stays open on its own if Fitness ends the sign-in, so its
    // export belongs to the sign-in it opened under.
    const signedIn = sameSignIn(owner);
    Alert.alert("Sign out of byo.fitness?", signOutMessage(unsaved), [
      { text: "Cancel", style: "cancel" },
      ...(unsaved > 0 ? [{ text: "Export pending changes", onPress: () => void exportPending(signedIn) }] : []),
      {
        text: "Sign out",
        style: "destructive" as const,
        onPress: () => void signOutAndClearAccount(owner, sync),
      },
    ]);
  }

  const version = [nativeApplicationVersion, nativeBuildVersion ? `(${nativeBuildVersion})` : null]
    .filter(Boolean)
    .join(" ");

  const routineRows = settings.routines.map((routine) => {
    const kind = sessionKindOf(settings, { type: "strength", routine });
    const rest = routineRest(routine);
    const count = routine.exercises.length;
    return (
      <ListRow
        key={routine.id}
        label={routine.name}
        leading={<SessionSwatch kind={kind} />}
        // At accessibility text sizes the facts take their own line in words.
        description={large ? `${count} ${count === 1 ? "exercise" : "exercises"} · ${rest} rest` : undefined}
        trailing={
          large ? undefined : (
            <View
              className="flex-row items-center gap-3"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Fact icon="dumbbell" text={String(count)} />
              <Fact icon="timer" text={rest} />
            </View>
          )
        }
        navigates
        accessibilityLabel={`${routine.name}, ${count} ${count === 1 ? "exercise" : "exercises"}, up to ${rest} rest`}
        onPress={() => navigation.navigate("PlanSettings", { routine: routine.id })}
        testID={`open-routine-${routine.id}`}
      />
    );
  });
  const nextKind = nextRoutineKind(settings);
  const tracked = nutrients.filter((nutrient) => settings.nutrients?.[nutrient]);
  const equipmentShown = settings.equipment.slice(0, 3);
  const equipmentMore = settings.equipment.length - equipmentShown.length;
  const dumbbells = dumbbellRange(settings.dumbbellsKg, settings.units);
  const openProfile = () => navigation.navigate("Profile");
  const openEquipment = () => navigation.navigate("Equipment");

  return (
    <TabScreen title="Settings" testID="screen-settings">
      <ListSection title={appearanceCopy.title} testID="appearance">
        <AppearanceTiles value={theme} onChange={chooseTheme} testID="appearance-theme" />
      </ListSection>
      {themeUnsaved ? (
        <Notice
          tone="danger"
          testID="appearance-error"
          action={<Button label="Try again" tone="plain" size="compact" onPress={() => chooseTheme(theme)} />}
        >
          {`${themeChoices.find((choice) => choice.value === theme)?.label ?? "This"} applies until the app closes, because this iPhone couldn't save it. Try again to keep it.`}
        </Notice>
      ) : null}

      <View className="gap-2" testID="days">
        <Eyebrow accessibilityRole="header" className="px-4">
          Days
        </Eyebrow>
        <RepeatingWeek
          settings={settings}
          onPress={() => navigation.navigate("PlanSettings")}
          caption="Strength days take turns through your routines."
          testID="open-plan-settings"
        />
      </View>

      <ListSection title="Routines" testID="routines">
        {routineRows}
        {settings.routines.length < maximumRoutines ? (
          <ListRow
            label="New routine"
            leading={<NextRoutineMark kind={nextKind} />}
            trailing={<Symbol name="plus" size={15} weight="semibold" tintColorClassName="accent-chevron" />}
            onPress={() => navigation.navigate("PlanSettings", { add: true })}
            testID="new-routine"
          />
        ) : null}
      </ListSection>

      {sync.storedContract >= watchSpeechContract ? (
        <ListSection title={runCopy.audio} footer={runCopy.muteWatchHelp} testID="audio">
          <ListToggleRow
            label={runCopy.muteWatch}
            value={!speaksOnWatch(settings)}
            onValueChange={muteWatch}
            testID="mute-watch"
          />
        </ListSection>
      ) : null}
      {audioError ? (
        <Notice tone="danger" testID="audio-error">
          {audioError}
        </Notice>
      ) : null}

      <ListSection title="Nutrients" testID="nutrients">
        <ListRow
          label="Daily calorie trial · kcal"
          detail={String(settings.calories)}
          navigates
          onPress={openProfile}
          testID="open-profile"
        />
        <ListRow label="Daily protein target · g" detail={String(settings.protein)} navigates onPress={openProfile} />
        {tracked.map((nutrient) => {
          const target = settings.nutrients?.[nutrient]?.target;
          return (
            <ListRow
              key={nutrient}
              label={`Daily ${nutrientInfo[nutrient].label.toLowerCase()} target · g`}
              detail={target == null ? "Tracked" : String(target)}
              navigates
              onPress={openProfile}
            />
          );
        })}
      </ListSection>

      <ListSection title="Planning profile" testID="planning-profile">
        <ListRow label="Goal" detail={settings.goal} navigates onPress={openProfile} />
        <ListRow
          label="Display units"
          detail={settings.units === "kg" ? "Kilograms" : "Pounds"}
          navigates
          onPress={openProfile}
        />
        <ListRow
          label="Plan start date"
          detail={formatDate(settings.startDate)}
          navigates
          onPress={() => navigation.navigate("PlanSettings")}
        />
        {assistantEndpoint ? (
          <ListRow
            label={setupCopy.assistant}
            description={sync.profilePending ? setupCopy.sync : undefined}
            navigates
            onPress={() => navigation.navigate("AssistantSetup", { endpoint: assistantEndpoint })}
            testID="open-assistant-setup"
          />
        ) : null}
      </ListSection>

      <ListSection title="Your equipment" testID="your-equipment">
        {dumbbells ? (
          <ListRow label="Dumbbells" detail={dumbbells} navigates onPress={openEquipment} testID="open-equipment" />
        ) : null}
        {equipmentShown.map((item, index) => (
          <ListRow
            key={item.id}
            label={item.name}
            detail={item.notes.split("\n")[0] || undefined}
            navigates
            onPress={openEquipment}
            testID={!dumbbells && index === 0 ? "open-equipment" : undefined}
          />
        ))}
        {equipmentMore > 0 ? <ListRow label={`${equipmentMore} more`} navigates onPress={openEquipment} /> : null}
        {!dumbbells && !equipmentShown.length ? (
          <ListRow label="Equipment and photos" navigates onPress={openEquipment} testID="open-equipment" />
        ) : null}
      </ListSection>

      <ListSection>
        <ListRow
          label="Reminders"
          description={
            reminder.enabled
              ? `${reminder.restDays ? "Every day" : "Training days"} at ${clockText(reminder.minutes)}`
              : reminder.finish
                ? "Finish reminders only"
                : "Off"
          }
          icon="bell"
          navigates
          onPress={() => navigation.navigate("Reminders")}
          testID="open-reminders"
        />
        <ListRow
          label="Apple Health"
          icon="heart"
          navigates
          onPress={() => navigation.navigate("HealthSync")}
          testID="open-health"
        />
      </ListSection>

      <ListSection
        title="Data"
        footer="Finish syncing before exporting, and store your export privately. Signing out keeps Apple Health sync connected until you disconnect it under Apple Health."
      >
        {sync.pending > 0 ? (
          <ListRow label="Finish syncing to export your account." icon="clock" testID="export-waiting" />
        ) : (
          <ListRow
            label={exporting ? "Preparing complete export…" : "Export account data and photos"}
            icon="square.and.arrow.up"
            disabled={exporting}
            trailing={exporting ? <ActivityIndicator /> : undefined}
            onPress={() => void exportAccount()}
            testID="export-account"
          />
        )}
        {sync.unsaved() > 0 || sync.conflict || sync.error ? (
          <ListRow
            label="Export pending changes"
            description="The changes on this iPhone that byo.fitness has not saved"
            icon="tray.and.arrow.up"
            onPress={() => void exportPending(sameSignIn(owner))}
            testID="export-pending"
          />
        ) : null}
        <ListRow
          label="Manage account"
          icon="person.crop.circle"
          onPress={() => void openBrowserAsync(`${fitnessOrigin}/account`)}
          testID="manage-account"
        />
        <ListRow label="Sign out" icon="rectangle.portrait.and.arrow.right" onPress={signOut} testID="sign-out" />
        <ListRow
          label="Delete account"
          icon="xmark"
          tone="danger"
          accessibilityHint="Permanently removes your byo.fitness account and stored data"
          onPress={() => {
            setError("");
            void openAccountDeletion(owner, sync).catch(() =>
              setError("byo.fitness could not open the website. Try again."),
            );
          }}
          testID="delete-account"
        />
      </ListSection>
      {error ? (
        <Notice tone="danger" testID="data-error">
          {error}
        </Notice>
      ) : null}

      <ListSection>
        <ListRow
          label="About"
          icon="info.circle"
          detail={version || undefined}
          navigates
          onPress={() => navigation.navigate("About")}
          testID="open-about"
        />
        <ListRow label="byo.fitness guides" icon="book" onPress={() => openPage("/docs")} testID="open-guides" />
        <ListRow label="Privacy policy" icon="lock" onPress={() => openPage("/privacy")} testID="open-privacy" />
        <ListRow
          label="Support"
          icon="questionmark.circle"
          onPress={() => openPage("/support")}
          testID="open-support"
        />
      </ListSection>
      {pageError ? (
        <Notice tone="danger" testID="page-error">
          {pageError}
        </Notice>
      ) : null}
    </TabScreen>
  );
}
