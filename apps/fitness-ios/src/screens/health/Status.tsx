import { useState, useSyncExternalStore } from "react";
import { Alert, View } from "react-native";
import { walkContract } from "@bent/fitness-contracts/domain";
import type { HealthDirection, SyncStatus } from "../../../modules/fitness-health";
import { FitnessHealth } from "../../../modules/fitness-health";
import { copy, countLines, guidance } from "../../logic/copy";
import { backfillChoices, cutoffFor } from "../../logic/cutoff";
import { formatDay, formatTime } from "../../logic/format";
import { Button } from "../../ui/Button";
import { Notice, Screen } from "../../ui/Layout";
import { ListRow, ListSection, ListToggleRow } from "../../ui/List";
import { AppText } from "../../ui/Text";
import { ManualRevocations } from "./ManualRevocations";
import { useSession, useStoredContract } from "../../account/AccountProvider";
import { healthCursors } from "../../data/storage";
import { healthReport, syncHealthAccount } from "../../data/health-exchange";
import { ValueRow } from "./parts";

export function Status({ status, onChange }: { status: SyncStatus; onChange: () => void }) {
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [waitingChanged, setWaitingChanged] = useState(false);
  const [accessFailed, setAccessFailed] = useState<string | null>(null);
  // The runs the button names; the choice covers exactly these.
  const waitingRuns = status.distanceWaitingRuns ?? [];

  async function syncNow() {
    setSyncing(true);
    try {
      await FitnessHealth.syncNow();
      await syncHealthAccount();
    } finally {
      setSyncing(false);
      onChange();
    }
  }

  // Health asks for the run detail types, then a sync sends each run
  // again with its details, using this connection and its history.
  async function allowRunDetails() {
    setSyncing(true);
    setAccessFailed(null);
    try {
      await FitnessHealth.requestHealthAccess();
      await FitnessHealth.syncNow();
    } catch (error) {
      setAccessFailed(error instanceof Error ? error.message : "Health access could not be requested.");
    } finally {
      setSyncing(false);
      onChange();
    }
  }

  async function sendWithoutDistance() {
    setSyncing(true);
    try {
      const next = await FitnessHealth.sendRunsWithoutDistance(waitingRuns, status.enrollmentId ?? "");
      setWaitingChanged(next.approval === "changed");
    } finally {
      setSyncing(false);
      onChange();
    }
  }

  async function changeHistory(cutoff: number) {
    await FitnessHealth.setCutoff(cutoff);
    onChange();
    await syncNow();
  }

  async function resync() {
    if (status.owner) healthCursors.clear(status.owner);
    await FitnessHealth.resyncFromEarliest();
    onChange();
    await syncNow();
  }

  function disconnect() {
    Alert.alert("Disconnect Apple Health?", copy.consent.disconnect, [
      { text: "Cancel", style: "cancel" },
      {
        text: copy.settings.disconnect,
        style: "destructive",
        onPress: async () => {
          setDisconnecting(true);
          try {
            await FitnessHealth.disconnect();
            if (status.owner) healthCursors.clear(status.owner);
          } finally {
            setDisconnecting(false);
            onChange();
          }
        },
      },
    ]);
  }

  const error = guidance(status.lastError);
  const paused = Object.values(status.paused ?? {});
  return (
    <Screen testID="screen-status">
      <ListSection>
        <ValueRow label="Account" value={status.email ?? ""} />
        <ValueRow
          label={copy.status.lastSync}
          value={formatTime(status.lastSyncAt) ?? copy.status.never}
          exact={status.lastSyncAt ? String(status.lastSyncAt) : "never"}
          testID="status-last-sync"
        />
      </ListSection>
      {status.backfilling ? (
        <Notice testID="status-backfill">{copy.status.backfill(status.backfillThrough)}</Notice>
      ) : null}
      {error ? (
        <Notice tone="warning" testID="status-error">
          {error}
        </Notice>
      ) : null}
      {paused.map((message) => (
        <Notice key={message} tone="warning">
          {message}
        </Notice>
      ))}
      <Button
        label={copy.status.syncNow}
        icon="arrow.triangle.2.circlepath"
        onPress={syncNow}
        busy={syncing}
        fullWidth
        testID="sync-now"
      />

      <Directions status={status} onChange={onChange} disabled={syncing || disconnecting} />
      {status.runDetailAccessNeeded ? (
        <View className="gap-3" testID="status-run-details">
          <AppText textRole="footnote" tone="muted" className="px-1">
            {copy.status.runDetails}
          </AppText>
          {accessFailed ? (
            <Notice tone="danger" testID="run-details-failed">
              {accessFailed}
            </Notice>
          ) : null}
          <Button
            label={copy.status.allowRunDetails}
            icon="heart.fill"
            tone="secondary"
            onPress={allowRunDetails}
            disabled={syncing}
            fullWidth
            testID="allow-run-details"
          />
        </View>
      ) : null}

      {countedTypes(status).map((type) => (
        <TypeCounts key={type} type={type} lines={countLines(status.counts, type)} />
      ))}
      {status.runsWithoutDistance ? (
        <AppText textRole="footnote" tone="muted" className="px-1">
          {copy.status.withoutDistance(status.runsWithoutDistance)}
        </AppText>
      ) : null}
      {status.deferred ? (
        <AppText textRole="footnote" tone="muted" className="px-1" testID="status-deferred">
          {copy.status.waiting(status.deferred)}
        </AppText>
      ) : null}
      {waitingRuns.length ? (
        <View className="gap-3">
          <Notice tone="warning" testID="status-distance-access">
            {copy.status.distanceAccess(waitingRuns.length)}
          </Notice>
          {waitingChanged ? (
            <Notice tone="warning" testID="status-waiting-changed">
              {copy.status.waitingChanged}
            </Notice>
          ) : null}
          <Button
            label={copy.status.sendWithoutDistance(waitingRuns.length)}
            tone="secondary"
            onPress={sendWithoutDistance}
            disabled={syncing}
            testID="send-without-distance"
          />
        </View>
      ) : null}
      <ManualRevocations status={status} onChange={onChange} />
      {status.unreadableRetired ? (
        <AppText textRole="footnote" tone="muted" className="px-1">
          {copy.status.unreadable(status.unreadableRetired)} {copy.settings.resyncHint}
        </AppText>
      ) : null}

      <ListSection title={copy.settings.history} footer={copy.settings.resyncHint}>
        <ValueRow label="Sending from" value={formatDay(status.cutoff) ?? ""} testID="settings-cutoff" />
        {backfillChoices.map((option) => {
          const cutoff = cutoffFor(option.value, Date.now());
          return (
            <ListRow
              key={option.value}
              label={option.label}
              onPress={() => void changeHistory(cutoff)}
              testID={`settings-backfill-${option.value}`}
            />
          );
        })}
        <ListRow
          label={copy.settings.resync}
          tone="primary"
          onPress={() => void resync()}
          disabled={syncing}
          testID="resync"
        />
      </ListSection>
      {status.pendingRevocations > 0 ? (
        <AppText textRole="footnote" tone="muted" className="px-1" testID="pending-revocations">
          {status.pendingRevocations} earlier {status.pendingRevocations === 1 ? "key is" : "keys are"} waiting to be
          revoked. The app retries when it opens.
        </AppText>
      ) : null}
      <ListSection>
        <ListRow
          label={copy.settings.disconnect}
          tone="danger"
          onPress={disconnect}
          disabled={disconnecting}
          testID="disconnect"
        />
      </ListSection>
    </Screen>
  );
}

const typeTitles = { weight: "Weigh-ins", run: "Runs", walk: "Walks" } as const;
type CountedType = keyof typeof typeTitles;

/** The types whose counts show: walks only once their import is on. */
function countedTypes({ directions }: SyncStatus): CountedType[] {
  return directions?.includes("readWalk") ? ["weight", "run", "walk"] : ["weight", "run"];
}

function TypeCounts({ type, lines }: { type: CountedType; lines: { label: string; value: number }[] }) {
  return (
    <ListSection title={typeTitles[type]}>
      {lines.length ? (
        lines.map((line) => (
          <ValueRow
            key={line.label}
            label={line.label}
            value={String(line.value)}
            testID={`count-${type}-${line.label}`}
          />
        ))
      ) : (
        <ValueRow label="None yet" value="" />
      )}
    </ListSection>
  );
}

const imports = [
  ["readFood", "Nutrition"],
  ["readWeight", "Weigh-ins"],
  ["readRun", "Runs"],
  ["readWalk", "Walks"],
  ["readStrength", "Strength workouts"],
] as const;
const exports = [
  ["writeFood", "Nutrition"],
  ["writeWeight", "Weigh-ins"],
  ["writeRun", "Runs"],
  ["writeStrength", "Strength workouts"],
] as const;

function Directions({ status, onChange, disabled }: { status: SyncStatus; onChange: () => void; disabled: boolean }) {
  const session = useSession();
  // Walks need a newer account data version than the other types.
  const walks = useStoredContract() >= walkContract;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const report = useSyncExternalStore(healthReport.subscribe, healthReport.read);
  const { directions, enrollmentId } = status;
  if (!directions || !enrollmentId) return null;
  if (session.status !== "signedIn" || session.owner !== status.owner)
    return (
      <Notice>Sign in to the connected account to manage nutrition, strength workouts and saving to Health.</Notice>
    );
  const result = report?.enrollmentId === enrollmentId ? report : null;
  async function change(key: HealthDirection, enabled: boolean) {
    if (!directions || !enrollmentId) return;
    setBusy(true);
    setFailed(false);
    try {
      await FitnessHealth.configureHealth(
        enrollmentId,
        enabled ? [...directions, key] : directions.filter((item) => item !== key),
      );
      onChange();
      await syncHealthAccount();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
      onChange();
    }
  }
  return (
    <>
      <AppText textRole="footnote" tone="muted" className="px-1">
        Your history choice applies both ways from {formatDay(status.cutoff)}. Nutrition, strength imports and saving to
        Health sync when you open or refresh this account. Turning a switch off keeps existing entries.
      </AppText>
      {(["read", "write"] as const).map((direction) => (
        <ListSection
          key={direction}
          title={direction === "read" ? "Import from Apple Health" : "Save to Apple Health"}
          footer={
            direction === "read"
              ? `Nutrition includes names and nutrients shared by other apps. Strength includes session times and duration. These go to your account and assistants you allow to read it.${walks ? " Walks are the ones recorded as workouts. To change one to a run, open it in History and choose Edit walk." : ""}`
              : "Includes entries logged on the web or by assistants. Choose each nutrient in Health. Give workout read access to help avoid duplicates. Date-only entries use the log time or midday for past days."
          }
        >
          {(direction === "read" ? imports : exports)
            .filter(([key]) => key !== "readWalk" || walks)
            .map(([key, label]) => (
              <ListToggleRow
                key={key}
                label={label}
                value={directions.includes(key)}
                onValueChange={(enabled) => void change(key, enabled)}
                disabled={disabled || busy}
                testID={`health-${key}`}
              />
            ))}
        </ListSection>
      ))}
      {failed ? (
        <Notice tone="warning">Couldn’t change Health access. Check permissions in Health and try again.</Notice>
      ) : null}
      {result?.message ? <Notice tone="warning">{result.message}</Notice> : null}
      {result?.busy || result?.at ? (
        <AppText textRole="footnote" tone="muted">
          {result.busy ? "Syncing account with Health…" : `Account checked ${formatTime(result.at)}`}
        </AppText>
      ) : null}
    </>
  );
}
