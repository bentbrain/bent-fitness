import { openBrowserAsync } from "expo-web-browser";
import { appFeatures, landingCopy } from "@bent/fitness-contracts/landing";
import type { AppFeature } from "@bent/fitness-contracts/landing";
import { clearSignedOutCopy, openAccountDeletion, signIn as signInToFitness } from "../account/website";
import type { DeletionHandoff } from "../account/deletion-handoff";
import { deletionHandoffs } from "../data/storage";
import { useSetupAvailability } from "../account/setup";
import { Ket } from "../ui/Ket";
import { useEffect, useState } from "react";
import { Alert, AppState, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { fitnessOrigin, signInConfigured } from "../account/AccountProvider";
import { SignInCancelled } from "../logic/connect";
import { Button } from "../ui/Button";
import { HealthOutsideAccount } from "./health/HealthOutsideAccount";
import { Notice } from "../ui/Layout";
import { Symbol } from "../ui/Symbol";
import type { SFSymbol } from "../ui/Symbol";
import { AppText } from "../ui/Text";
import { TextLink } from "../ui/TextLink";
import { useLargeText } from "../ui/textSize";
import { cn } from "../ui/utils";

const featureIcons: Record<AppFeature, SFSymbol> = {
  week: "calendar",
  workouts: "timer",
  food: "fork.knife",
  progress: "chart.line.uptrend.xyaxis",
};

/** The landing page's parts of the app, then Apple Health, which syncs on the iPhone. */
const jobs: { icon: SFSymbol; title: string; body: string }[] = [
  ...appFeatures.map((feature) => ({ icon: featureIcons[feature.id], title: feature.name, body: feature.text })),
  { icon: "heart.text.square", title: "Apple Health", body: "Weigh-ins and runs sync from Health in the background." },
];

/** The first screen: what the app does, and sign-in. */
export function SignInScreen({ message }: { message?: string }) {
  const { publicSignup, assistantEndpoint } = useSetupAvailability();
  const large = useLargeText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      await signInToFitness();
    } catch (e) {
      if (!(e instanceof SignInCancelled)) setError(e instanceof Error ? e.message : "Sign-in failed. Try again.");
    } finally {
      setBusy(false);
    }
  }
  function openPage(path: string) {
    setError(null);
    void openBrowserAsync(`${fitnessOrigin}${path}`).catch(() =>
      setError("Fitness could not open the website. Try again."),
    );
  }
  return (
    <SafeAreaView className="flex-1 bg-screen" testID="screen-sign-in">
      <ScrollView contentContainerClassName="grow gap-8 px-5 pt-10 pb-6">
        <View className="gap-4">
          <AppText textRole="headline" weight="heavy">
            bent
            <AppText textRole="headline" weight="heavy" tone="muted">
              /
            </AppText>
            fitness
          </AppText>
          {/* At accessibility text sizes Ket sits above the title, so its words keep whole lines. */}
          <View className={cn("flex-row items-center gap-3", large && "flex-col items-start")}>
            <Ket motion size={68} />
            <AppText
              textRole="display"
              weight="heavy"
              accessibilityRole="header"
              className="flex-1"
              maxFontSizeMultiplier={1.6}
            >
              {landingCopy.headline} {landingCopy.secondLine}
            </AppText>
          </View>
          {/* As on the landing page, where an assistant can connect. */}
          {assistantEndpoint ? (
            <AppText textRole="footnote" tone="muted">
              {landingCopy.aiOptional}
            </AppText>
          ) : null}
        </View>
        <View className="overflow-hidden rounded-group border border-border bg-grouped-card border-continuous">
          {jobs.map((job, index) => (
            <View key={job.title}>
              {index > 0 ? <View className="ml-13 h-px bg-separator" /> : null}
              <View className="flex-row gap-3 px-4 py-3" accessible accessibilityLabel={`${job.title}. ${job.body}`}>
                <View className="size-6 items-center pt-0.5">
                  <Symbol name={job.icon} size={18} tintColorClassName="accent-foreground" />
                </View>
                <View className="flex-1 gap-0.5">
                  <AppText weight="semibold">{job.title}</AppText>
                  <AppText textRole="footnote" tone="muted">
                    {job.body}
                  </AppText>
                </View>
              </View>
            </View>
          ))}
        </View>
        <View className="flex-1" />
        <HealthOutsideAccount />
        <View className="gap-3">
          {message ? <Notice tone="warning">{message}</Notice> : null}
          {error ? (
            <Notice tone="danger" testID="sign-in-message">
              {error}
            </Notice>
          ) : null}
          {signInConfigured ? null : (
            <Notice tone="warning" testID="sign-in-unconfigured">
              Sign-in is not set up in this build.
            </Notice>
          )}
          <PendingDeletions busy={busy} onBusy={setBusy} onError={setError} />
          <Button
            label="Sign in"
            onPress={() => void signIn()}
            busy={busy}
            disabled={!signInConfigured}
            fullWidth
            testID="sign-in"
          />
          {publicSignup ? (
            <Button
              label="Create account"
              tone="secondary"
              disabled={busy}
              fullWidth
              onPress={() => openPage("/sign-up")}
            />
          ) : null}
          <AppText textRole="footnote" tone="muted" className="text-center">
            Your training and nutrition stay private.
          </AppText>
          <View className="flex-row flex-wrap justify-center gap-x-6">
            <TextLink label="Privacy policy" onPress={() => openPage("/privacy")} testID="sign-in-privacy" />
            <TextLink label="Support" onPress={() => openPage("/support")} testID="sign-in-support" />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Account deletions opened on this iPhone that haven't finished, with ways
 * to resume each one or clear its offline copy. Shown while signed out.
 */
export function PendingDeletions({
  busy,
  onBusy,
  onError,
}: {
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const [deletions, setDeletions] = useState<DeletionHandoff[]>([]);
  useEffect(() => {
    const refresh = () => {
      try {
        setDeletions(deletionHandoffs.list());
      } catch {
        // Device storage is unavailable; there is nothing to resume.
        setDeletions([]);
      }
    };
    const unsubscribe = deletionHandoffs.subscribe(refresh);
    // A list that couldn't be read is read again when the app returns.
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    refresh();
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, []);

  async function recoverDeletion(deletion: DeletionHandoff, clearOnly: boolean) {
    if (busy) return;
    onBusy(true);
    onError(null);
    try {
      if (clearOnly) await clearSignedOutCopy(deletion);
      else await openAccountDeletion(deletion.owner);
    } catch {
      onError("Fitness could not finish. Try again.");
    } finally {
      onBusy(false);
    }
  }

  if (deletions.length === 0) return null;
  return (
    <View className="gap-3">
      <AppText tone="secondary">You opened account deletion on this iPhone.</AppText>
      {deletions.map((deletion) => {
        const account = `Account ID ending in ${deletion.owner.slice(-8)}`;
        return (
          <View key={deletion.owner} className="gap-2">
            {deletions.length > 1 ? <AppText tone="secondary">{account}</AppText> : null}
            <Button
              label="Resume account deletion"
              accessibilityLabel={`Resume account deletion for ${account}`}
              tone="secondary"
              disabled={busy}
              onPress={() => void recoverDeletion(deletion, false)}
            />
            <Button
              label="Clear the offline copy"
              accessibilityLabel={`Clear the offline copy for ${account}`}
              tone="plain"
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  "Clear the offline copy?",
                  `${account}. This removes its saved data and unsynced changes from this iPhone. You can manage the online account on the Fitness website.`,
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Clear offline copy",
                      style: "destructive",
                      onPress: () => void recoverDeletion(deletion, true),
                    },
                  ],
                )
              }
            />
          </View>
        );
      })}
    </View>
  );
}
