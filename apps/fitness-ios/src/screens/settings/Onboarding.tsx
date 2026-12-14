import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { localDate, planlessContract, settingsId } from "@bent/fitness-contracts/domain";
import type { Settings } from "@bent/fitness-contracts/domain";
import {
  displayUnits,
  experienceChoices,
  noTemplatesText,
  parseAge,
  planSummary,
  profileError,
  savedProfile,
  setupCopy,
  startingProfile,
} from "@bent/fitness-contracts/onboarding";
import {
  atGym,
  setupEquipment,
  profileOnly,
  rankTemplates,
  setupDays,
  templatePlan,
  withEquipment,
  withGym,
} from "@bent/fitness-contracts/templates";
import { equipmentNames } from "@bent/fitness-contracts/catalogue";
import type { SetupProfile } from "@bent/fitness-contracts/templates";
import { useAccount } from "../../account/AccountProvider";
import { openAccountDeletion, signOutAndClearAccount } from "../../account/website";
import { signOutMessage } from "./rules";
import { useSetupAvailability } from "../../account/setup";
import { Button } from "../../ui/Button";
import { Field, Segmented, TextField } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Ket } from "../../ui/Ket";
import { Badge, Card, Notice, Screen } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { BuildWeek } from "./OnboardingBuild";
import { RepeatingWeek } from "./RepeatingWeek";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";

type Step = "profile" | "choose" | "templates" | "build";

/**
 * Sets up the account's plan in the website's steps and words: the
 * person's details, then a template, an assistant's proposal or a week
 * they build. Nothing goes on the week until they choose a plan. `saved`
 * is a profile saved earlier without a plan, which an assistant reads.
 */
export function Onboarding({
  saved,
  onContinueWithAssistant,
}: {
  saved?: { settings: Settings; revision: number };
  onContinueWithAssistant: (endpoint: string) => void;
}) {
  const { owner, sync } = useAccount();
  const { assistantEndpoint } = useSetupAvailability();
  const [timezone] = useState(() => saved?.settings.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  const today = localDate(timezone);
  const [profile, setProfile] = useState<SetupProfile>(() =>
    saved ? savedProfile(saved.settings) : startingProfile(),
  );
  const [ageText, setAgeText] = useState(() => (profile.age === null ? "" : String(profile.age)));
  const [step, setStep] = useState<Step>(saved ? "choose" : "profile");
  const [error, setError] = useState("");
  const [openError, setOpenError] = useState("");
  const large = useLargeText();
  // The assistant saves a profile with an empty week, from records contract 13.
  const assistant = assistantEndpoint && sync.storedContract >= planlessContract ? assistantEndpoint : null;
  // Onboarding opens again when the saved profile changes, so the draft
  // always starts from the profile and revision it saves over.
  const revision = saved?.revision ?? 0;

  function change(next: Partial<SetupProfile>) {
    setProfile((current) => ({ ...current, ...next }));
    setError("");
  }
  function go(next: Step) {
    setError("");
    setStep(next);
  }

  function save(plan: Settings | null) {
    if (!plan) {
      setError(profileError(profile) || setupCopy.goalError);
      haptic("error");
      return;
    }
    if (!sync.put(plan, settingsId, revision)) {
      haptic("error");
      return;
    }
    haptic("success");
  }

  function planWithAssistant(endpoint: string) {
    const settings = profileOnly(profile, timezone, today, saved?.settings);
    if (!settings) {
      setError(profileError(profile) || setupCopy.goalError);
      haptic("error");
      return;
    }
    if (!sync.put(settings, settingsId, revision)) {
      haptic("error");
      return;
    }
    haptic("success");
    onContinueWithAssistant(endpoint);
  }

  const title =
    step === "profile"
      ? setupCopy.title
      : step === "choose"
        ? setupCopy.choose.title
        : step === "templates"
          ? setupCopy.templates.title
          : setupCopy.build.title;

  return (
    <Screen testID="screen-onboarding" className="pt-8">
      <View className={cn("flex-row items-center gap-3", large && "flex-col items-start")}>
        <Ket expression="nudge" motion size={68} />
        <AppText
          textRole="display"
          weight="heavy"
          accessibilityRole="header"
          className="flex-1"
          maxFontSizeMultiplier={1.6}
        >
          {title}
        </AppText>
      </View>

      {step === "profile" ? (
        <ProfileStep
          profile={profile}
          contract={sync.storedContract}
          ageText={ageText}
          timezone={timezone}
          error={error}
          onChange={change}
          onAgeText={(text) => {
            setAgeText(text);
            change({ age: parseAge(text) });
          }}
          onContinue={() => {
            const problem = profileError(profile);
            if (problem) {
              setError(problem);
              haptic("error");
            } else go("choose");
          }}
        />
      ) : null}

      {step === "choose" ? (
        <View className="gap-3">
          <PathCard
            primary
            title={setupCopy.choose.template.title}
            body={setupCopy.choose.template.body}
            onPress={() => go("templates")}
            testID="setup-path-template"
          />
          {assistant ? (
            <PathCard
              title={setupCopy.choose.assistant.title}
              body={setupCopy.choose.assistant.body}
              onPress={() => planWithAssistant(assistant)}
              testID="setup-path-assistant"
            />
          ) : null}
          <PathCard
            title={setupCopy.choose.manual.title}
            body={setupCopy.choose.manual.body}
            onPress={() => go("build")}
            testID="setup-path-manual"
          />
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <AppText textRole="footnote" tone="muted" className="px-1">
            {setupCopy.choose.note}
          </AppText>
          <Button label={setupCopy.choose.back} tone="plain" onPress={() => go("profile")} />
        </View>
      ) : null}

      {step === "templates" ? (
        <TemplatesStep
          profile={profile}
          contract={sync.storedContract}
          timezone={timezone}
          today={today}
          saved={saved?.settings}
          error={error}
          onUse={save}
          onBack={() => go("choose")}
        />
      ) : null}

      {step === "build" ? (
        <BuildWeek
          profile={profile}
          contract={sync.storedContract}
          timezone={timezone}
          today={today}
          saved={saved?.settings}
          onSave={save}
          onBack={() => go("choose")}
        />
      ) : null}

      {sync.error ? <Notice tone="danger">{sync.error}</Notice> : null}

      <View className="gap-2">
        {openError ? <Notice tone="danger">{openError}</Notice> : null}
        <Button
          label="Sign out"
          tone="plain"
          onPress={() =>
            Alert.alert("Sign out of byo.fitness?", signOutMessage(sync.unsaved()), [
              { text: "Cancel", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOutAndClearAccount(owner, sync) },
            ])
          }
        />
        <Button
          label="Delete account"
          tone="danger"
          onPress={() => {
            setOpenError("");
            void openAccountDeletion(owner, sync).catch(() =>
              setOpenError("byo.fitness could not open the website. Try again."),
            );
          }}
        />
      </View>
    </Screen>
  );
}

function ProfileStep({
  profile,
  contract,
  ageText,
  timezone,
  error,
  onChange,
  onAgeText,
  onContinue,
}: {
  profile: SetupProfile;
  contract: number;
  ageText: string;
  timezone: string;
  error: string;
  onChange: (next: Partial<SetupProfile>) => void;
  onAgeText: (text: string) => void;
  onContinue: () => void;
}) {
  return (
    <View className="gap-3">
      <View className="gap-2">
        <Eyebrow accessibilityRole="header" className="px-4">
          {setupCopy.profile}
        </Eyebrow>
        <Card className="gap-4">
          <TextField
            label={setupCopy.goal}
            placeholder={setupCopy.goalPlaceholder}
            value={profile.goal}
            onChangeText={(goal) => onChange({ goal })}
            maxLength={160}
            testID="setup-goal"
          />
          <TextField
            label={setupCopy.age}
            value={ageText}
            onChangeText={onAgeText}
            keyboardType="number-pad"
            inputMode="numeric"
            maxLength={3}
            testID="setup-age"
          />
          <Field label={setupCopy.experience}>
            <Segmented
              label={setupCopy.experience}
              options={experienceChoices}
              value={profile.experience}
              onChange={(experience) => onChange({ experience })}
              testID="setup-experience"
            />
          </Field>
          <Field label={setupCopy.days}>
            <Segmented
              label={setupCopy.days}
              options={setupDays.map((days) => ({ value: String(days), label: String(days) }))}
              value={String(profile.days)}
              onChange={(value) => onChange({ days: Number(value) })}
              testID="setup-days"
            />
          </Field>
          <Field label={setupCopy.equipment}>
            <View className="gap-1">
              {setupEquipment(contract).map((item) => (
                <CheckRow
                  key={item}
                  label={equipmentNames[item]}
                  checked={profile.equipment.includes(item)}
                  onChange={(on) => onChange({ equipment: withEquipment(profile.equipment, item, on) })}
                  testID={`setup-equipment-${item}`}
                />
              ))}
              <CheckRow
                label={setupCopy.gym}
                description={setupCopy.gymDescription}
                checked={atGym(profile.equipment)}
                onChange={(on) => onChange({ equipment: withGym(profile.equipment, on) })}
                testID="setup-gym"
              />
            </View>
          </Field>
          <Field label={setupCopy.units}>
            <Segmented
              label={setupCopy.units}
              options={displayUnits}
              value={profile.units}
              onChange={(units) => onChange({ units })}
            />
          </Field>
          <View className="flex-row items-center gap-2" accessible accessibilityLabel={`Timezone, ${timezone}`}>
            <Symbol name="globe" size={14} tintColorClassName="accent-foreground-muted" />
            <AppText textRole="footnote" tone="muted">
              {timezone}
            </AppText>
          </View>
        </Card>
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Button label={setupCopy.continue} fullWidth onPress={onContinue} testID="setup-continue" />
    </View>
  );
}

/** A checkbox row for one piece of equipment. */
function CheckRow({
  label,
  description,
  checked,
  onChange,
  testID,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked }}
      onPress={() => {
        haptic("selection");
        onChange(!checked);
      }}
      className="min-h-11 flex-row items-center gap-3 active:opacity-70"
      testID={testID}
    >
      <Symbol
        name={checked ? "checkmark.square.fill" : "square"}
        size={20}
        tintColorClassName={checked ? "accent-primary" : "accent-icon"}
      />
      <View className="flex-1">
        <AppText>{label}</AppText>
        {description ? (
          <AppText textRole="footnote" tone="muted">
            {description}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

/** One way to set up a plan, as a large card. */
function PathCard({
  title,
  body,
  primary = false,
  onPress,
  testID,
}: {
  title: string;
  body: string;
  primary?: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={body}
      onPress={() => {
        haptic("selection");
        onPress();
      }}
      testID={testID}
      className={cn(
        "gap-1 rounded-card border-[1.5px] p-5 border-continuous active:opacity-80",
        primary ? "border-ink-border bg-ink" : "border-foreground bg-grouped-card",
      )}
    >
      <AppText textRole="headline" weight="bold" tone={primary ? "ink" : "default"}>
        {title}
      </AppText>
      <AppText textRole="footnote" tone={primary ? "inkMuted" : "muted"}>
        {body}
      </AppText>
    </Pressable>
  );
}

/** How many ranked templates show before Show all templates. */
const shownTemplates = 3;

function TemplatesStep({
  profile,
  contract,
  timezone,
  today,
  saved,
  error,
  onUse,
  onBack,
}: {
  profile: SetupProfile;
  contract: number;
  timezone: string;
  today: string;
  saved: Settings | undefined;
  error: string;
  onUse: (plan: Settings | null) => void;
  onBack: () => void;
}) {
  const [all, setAll] = useState(false);
  const ranked = rankTemplates(profile, contract);
  const shown = all ? ranked : ranked.slice(0, shownTemplates);
  return (
    <View className="gap-3">
      {ranked.length === 0 ? (
        <AppText tone="muted" className="px-4">
          {noTemplatesText(profile)}
        </AppText>
      ) : null}
      {shown.map((template, index) => {
        const plan = templatePlan(template, profile, timezone, today, saved);
        if (!plan) return null;
        const summary = planSummary(plan);
        const facts = [
          { term: "Strength", value: summary.strength },
          { term: "Runs", value: summary.runs },
          { term: "Session", value: summary.session },
          { term: "Food", value: summary.food },
        ];
        return (
          <Card
            key={template.id}
            tone={index === 0 ? "accent" : undefined}
            className="gap-3"
            testID={`template-${template.id}`}
          >
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <AppText textRole="headline" weight="bold" accessibilityRole="header" className="shrink">
                {template.name}
              </AppText>
              {index === 0 ? <Badge label={setupCopy.templates.best} tone="volt" /> : null}
            </View>
            <RepeatingWeek settings={plan} />
            <AppText textRole="footnote" tone="secondary">
              {template.description}
            </AppText>
            <View className="gap-1">
              {facts.map(({ term, value }) =>
                value ? (
                  <View key={term} className="flex-row gap-3" accessible accessibilityLabel={`${term}: ${value}`}>
                    <AppText textRole="footnote" tone="muted" className="w-20">
                      {term}
                    </AppText>
                    <AppText textRole="footnote" className="flex-1">
                      {value}
                    </AppText>
                  </View>
                ) : null,
              )}
            </View>
            {summary.introduction ? (
              <AppText textRole="footnote" tone="muted">
                {summary.introduction}
              </AppText>
            ) : null}
            <Button
              label={setupCopy.templates.use}
              accessibilityLabel={`${setupCopy.templates.use}: ${template.name}`}
              tone={index === 0 ? "primary" : "secondary"}
              fullWidth
              onPress={() => onUse(plan)}
              testID={`use-template-${template.id}`}
            />
          </Card>
        );
      })}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {!all && ranked.length > shownTemplates ? (
        <Button label={setupCopy.templates.more} tone="secondary" fullWidth onPress={() => setAll(true)} />
      ) : null}
      <Button label={setupCopy.templates.back} tone="plain" onPress={onBack} />
    </View>
  );
}
