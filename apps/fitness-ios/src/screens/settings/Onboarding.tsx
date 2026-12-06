import { useState } from "react";
import { Alert, View } from "react-native";
import { defaultSettings, localDate, settingsId } from "@bent/fitness-contracts/domain";
import { displayUnits, firstPlan, planSummary, setupCopy } from "@bent/fitness-contracts/onboarding";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import { sessionKindOf } from "@bent/fitness-contracts/week";
import { useAccount } from "../../account/AccountProvider";
import { openAccountDeletion, signOutAndClearAccount } from "../../account/website";
import { signOutMessage } from "./rules";
import { useSetupAvailability } from "../../account/setup";
import { Button } from "../../ui/Button";
import { Field, Segmented, TextField } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Ket } from "../../ui/Ket";
import { Card, Notice, Screen } from "../../ui/Layout";
import { SessionSwatch } from "../../ui/SessionSwatch";
import { Symbol } from "../../ui/Symbol";
import { AppText, Eyebrow } from "../../ui/Text";
import { RepeatingWeek } from "./RepeatingWeek";
import { useLargeText } from "../../ui/textSize";
import { cn } from "../../ui/utils";

/** Creates the account's first settings after the user chooses how to start. */
export function Onboarding({ onContinueWithAssistant }: { onContinueWithAssistant: (endpoint: string) => void }) {
  const { owner, sync } = useAccount();
  const { assistantEndpoint } = useSetupAvailability();
  const [timezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [starter] = useState(() => defaultSettings(localDate(timezone), timezone));
  const [goal, setGoal] = useState(starter.goal);
  const [units, setUnits] = useState(starter.units);
  const summary = planSummary(starter);
  const large = useLargeText();
  const starterSessions: { kind: SessionKind; name: string }[] = [
    ...starter.routines.map((routine) => ({
      kind: sessionKindOf(starter, { type: "strength", routine }),
      name: routine.name,
    })),
    ...(starter.schedule.includes("run") ? [{ kind: "run" as const, name: "Run" }] : []),
  ];
  const [error, setError] = useState("");

  const [openError, setOpenError] = useState("");

  function save(assistant: string | null) {
    const plan = firstPlan(timezone, goal, units);
    if (!plan) {
      setError(setupCopy.goalError);
      return;
    }
    if (!sync.put(plan, settingsId, 0)) {
      haptic("error");
      return;
    }
    haptic("success");
    if (assistant) onContinueWithAssistant(assistant);
  }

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
          {setupCopy.title}
        </AppText>
      </View>

      <View className="gap-2">
        <Eyebrow accessibilityRole="header" className="px-4">
          {setupCopy.profile}
        </Eyebrow>
        <Card className="gap-4">
          <TextField
            label={setupCopy.goal}
            value={goal}
            onChangeText={(value) => {
              setGoal(value);
              setError("");
            }}
            maxLength={160}
            error={error || undefined}
          />
          <Field label={setupCopy.units}>
            <Segmented label={setupCopy.units} options={displayUnits} value={units} onChange={setUnits} />
          </Field>
          <View className="flex-row items-center gap-2" accessible accessibilityLabel={`Timezone, ${timezone}`}>
            <Symbol name="globe" size={14} tintColorClassName="accent-foreground-muted" />
            <AppText textRole="footnote" tone="muted">
              {timezone}
            </AppText>
          </View>
        </Card>
      </View>

      <View className="gap-2">
        <Eyebrow accessibilityRole="header" className="px-4">
          {setupCopy.starter}
        </Eyebrow>
        <RepeatingWeek settings={starter} testID="starter-week" />
        <View className="flex-row flex-wrap gap-x-4 gap-y-2 px-1">
          {/* The repeating week's label already names each day's sessions. */}
          {starterSessions.map(({ kind, name }) => (
            <View
              key={kind}
              className="flex-row items-center gap-1.5"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <SessionSwatch kind={kind} />
              <AppText textRole="footnote">{name}</AppText>
            </View>
          ))}
          <View
            className="flex-row items-center gap-1.5"
            accessible
            accessibilityLabel={`Daily food targets: ${summary.food.replace(" · ", ", ")}`}
            testID="starter-food"
          >
            <Symbol name="fork.knife" size={12} tintColorClassName="accent-foreground-muted" />
            <AppText textRole="footnote" tone="muted" numeric className="shrink">
              {summary.food}
            </AppText>
          </View>
        </View>
        <AppText textRole="footnote" tone="secondary" className="px-1">
          {`${setupCopy.starterDescription} ${summary.introduction}`}
        </AppText>
      </View>

      <View className="gap-3">
        {sync.error ? <Notice tone="danger">{sync.error}</Notice> : null}
        <Button label={setupCopy.save} fullWidth onPress={() => save(null)} testID="set-up-plan" />
        {assistantEndpoint ? (
          <>
            <Button
              label={setupCopy.assistant}
              tone="secondary"
              fullWidth
              onPress={() => save(assistantEndpoint)}
              testID="set-up-with-assistant"
            />
            <AppText textRole="footnote" tone="muted" className="px-1">
              {setupCopy.assistantDescription}
            </AppText>
          </>
        ) : null}
      </View>

      <View className="gap-2">
        {openError ? <Notice tone="danger">{openError}</Notice> : null}
        <Button
          label="Sign out"
          tone="plain"
          onPress={() =>
            Alert.alert("Sign out of bent Fitness?", signOutMessage(sync.unsaved()), [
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
              setOpenError("Fitness could not open the website. Try again."),
            );
          }}
        />
      </View>
    </Screen>
  );
}
