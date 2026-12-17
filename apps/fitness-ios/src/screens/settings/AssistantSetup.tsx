import type { StaticScreenProps } from "@react-navigation/native";
import { setStringAsync } from "expo-clipboard";
import { openBrowserAsync } from "expo-web-browser";
import { useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Alert, Linking, Pressable, View } from "react-native";
import { useCSSVariable } from "uniwind";
import {
  assistantClients,
  assistantConnector,
  assistantSetupCopy,
  setupCopy,
} from "@bent/fitness-contracts/onboarding";
import type { AssistantClient } from "@bent/fitness-contracts/onboarding";
import { planChosen } from "@bent/fitness-contracts/domain";
import { useAccount } from "../../account/AccountProvider";
import { useSetupAvailability } from "../../account/setup";
import { shownConnector } from "../../account/setup-availability";
import { openPlanProposal } from "../../account/website";
import { Button } from "../../ui/Button";
import { Field, Segmented } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Card, Notice, Screen } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";

const { connect, conversation, review } = assistantSetupCopy;
const websiteError = "byo.fitness could not open the website. Try again.";

/** Settings → Planning profile → Set up with an assistant. */
export function AssistantSetupScreen({ route }: StaticScreenProps<{ endpoint: string | null }>) {
  return <AssistantSetup endpoint={assistantConnector(route.params.endpoint)} />;
}

/**
 * Assistant setup in the same steps, order and words as the website's
 * page. The plan proposal opens on the website. Onboarding shows it with
 * its title and a way back to the week, since it has no navigation bar.
 * The screen checks the website again as it opens; until it answers, or
 * when it can't be reached, it shows the connector URL it was opened with.
 */
export function AssistantSetup({ endpoint: opened, onDone }: { endpoint: string | null; onDone?: () => void }) {
  const { owner, sync, settings } = useAccount();
  // An account without a plan yet goes back to choosing how to set one up.
  const planned = settings ? planChosen(settings) : true;
  const endpoint = shownConnector(opened, useSetupAvailability());
  const [client, setClient] = useState<AssistantClient>("claude");
  // Which copy button last ran, and what happened.
  const [status, setStatus] = useState<{ target: "connector" | "prompt"; text: string } | null>(null);
  const [error, setError] = useState("");
  const selected = assistantClients.find((item) => item.value === client);

  async function copy(target: "connector" | "prompt", value: string) {
    let copied: boolean;
    try {
      copied = await setStringAsync(value);
    } catch {
      copied = false;
    }
    haptic(copied ? "success" : "error");
    const text = copied ? assistantSetupCopy.copied : assistantSetupCopy.copyFailed;
    setStatus({ target, text });
    AccessibilityInfo.announceForAccessibility(text);
  }

  const copyStatus = (target: "connector" | "prompt") =>
    status?.target === target ? (
      <AppText textRole="footnote" tone="secondary" accessibilityLiveRegion="polite" testID={`copy-status-${target}`}>
        {status.text}
      </AppText>
    ) : null;

  return (
    <Screen testID="screen-assistant-setup" className={onDone ? "pt-8" : undefined}>
      <View className="gap-2">
        {onDone ? (
          <AppText textRole="display" weight="bold" accessibilityRole="header">
            {setupCopy.assistant}
          </AppText>
        ) : null}
        <AppText>{endpoint ? setupCopy.assistantDescription : assistantSetupCopy.unavailable}</AppText>
      </View>

      {endpoint ? (
        <>
          <Field label={assistantSetupCopy.client}>
            <Segmented
              label={assistantSetupCopy.client}
              options={assistantClients}
              value={client}
              onChange={setClient}
              testID="assistant-client"
            />
          </Field>

          <Step number={1} title={connect.title}>
            <AppText>{connect.body}</AppText>
            {selected?.instructions ? (
              <ExternalLink url={selected.instructions} label={connect.instructions(selected.label)} />
            ) : null}
            <AppText textRole="footnote" tone="muted" testID="assistant-access">
              {connect.access}
            </AppText>
            <AppText selectable className="font-mono text-[15px] leading-5" testID="connector-url">
              {endpoint}
            </AppText>
            <Button
              label={connect.copy}
              icon="doc.on.doc"
              tone="secondary"
              fullWidth
              onPress={() => void copy("connector", endpoint)}
              testID="copy-connector"
            />
            {copyStatus("connector")}
          </Step>

          <Step number={2} title={conversation.title}>
            {sync.profilePending ? (
              <Notice
                tone="warning"
                action={
                  !sync.saving && !sync.conflict && !sync.rejected ? (
                    <Button label="Retry sync" tone="secondary" size="compact" onPress={() => void sync.retry()} />
                  ) : undefined
                }
              >
                {setupCopy.sync}
              </Notice>
            ) : (
              <>
                <AppText>{conversation.body}</AppText>
                <View className="border-l-2 border-foreground pl-3">
                  <AppText selectable testID="setup-prompt">
                    {conversation.prompt}
                  </AppText>
                </View>
                <Button
                  label={conversation.copy}
                  icon="doc.on.doc"
                  tone="secondary"
                  fullWidth
                  onPress={() => void copy("prompt", conversation.prompt)}
                  testID="copy-prompt"
                />
                {copyStatus("prompt")}
              </>
            )}
          </Step>

          <Step number={3} title={review.title}>
            <AppText>{planned ? review.body : review.empty}</AppText>
            <AppText textRole="footnote" tone="muted">
              {review.website}
            </AppText>
            <Button
              label={review.action}
              icon="safari"
              fullWidth
              accessibilityHint="Opens the byo.fitness website"
              onPress={() => {
                setError("");
                // The review page opens in a browser over the app, so load
                // the account again when it closes: an accepted proposal
                // replaces the plan.
                void openPlanProposal(owner).then(
                  () => void sync.refresh(),
                  () => {
                    haptic("error");
                    setError(websiteError);
                  },
                );
              }}
              testID="review-proposal"
            />
          </Step>
        </>
      ) : null}

      {sync.error || error ? (
        <View className="gap-3">
          {sync.error ? <Notice tone="danger">{sync.error}</Notice> : null}
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </View>
      ) : null}
      {onDone ? (
        <Button
          label={planned ? assistantSetupCopy.back : assistantSetupCopy.choose}
          tone="plain"
          onPress={onDone}
          testID="assistant-setup-done"
        />
      ) : null}
    </Screen>
  );
}

/** One numbered step, read by VoiceOver as "Step 1, Connect Fitness". */
function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <Card>
      <View
        className="flex-row items-center gap-2.5"
        accessible
        accessibilityRole="header"
        accessibilityLabel={`Step ${number}, ${title}`}
      >
        <View className="size-7 items-center justify-center rounded-full bg-primary-soft">
          <AppText textRole="footnote" weight="bold" tone="primary" numeric>
            {String(number)}
          </AppText>
        </View>
        <AppText textRole="headline" weight="bold" className="shrink">
          {title}
        </AppText>
      </View>
      {children}
    </Card>
  );
}

/** A link to a help page, opened in the in-app browser. */
function ExternalLink({ url, label }: { url: string; label: string }) {
  const tint = useCSSVariable("--color-primary");
  async function open() {
    try {
      await openBrowserAsync(url, {
        controlsColor: typeof tint === "string" ? tint : undefined,
        dismissButtonStyle: "done",
      });
    } catch {
      try {
        await Linking.openURL(url);
      } catch {
        haptic("error");
        Alert.alert("The instructions didn't open", "Check your connection, then try again.");
      }
    }
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => {
        haptic("light");
        void open();
      }}
      className="min-h-11 justify-center self-start active:opacity-60"
      testID="connector-instructions"
    >
      <View className="flex-row items-center gap-1.5">
        <AppText weight="semibold" tone="primary" className="underline">
          {label}
        </AppText>
        <Symbol name="arrow.up.right.square" size={14} weight="semibold" tintColorClassName="accent-primary" />
      </View>
    </Pressable>
  );
}
