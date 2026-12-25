import { useRef, useState } from "react";
import { View } from "react-native";
import { useRoute } from "@react-navigation/native";
import type { StaticScreenProps } from "@react-navigation/native";
import { WorkoutWatch } from "../../../modules/workout-activity";
import {
  completedActivity,
  formatDate,
  multipleSessionsContract,
  plannedSessionFromStart,
  regularSessionId,
  scheduledFromStart,
  scheduledSessionsFromStart,
  sessionResults,
  settingsId,
  walkContract,
} from "@bent/fitness-contracts/domain";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button } from "../../ui/Button";
import { DateField, NumberField, Segmented, TextField } from "../../ui/Form";
import { haptic } from "../../ui/haptics";
import { Card, Notice, Screen } from "../../ui/Layout";
import type { ScrollHandle } from "../../ui/Layout";
import { AppText, Eyebrow } from "../../ui/Text";
import { activeWorkout, editStatus, isDay, parseRun, plannedRunStatus, runForm, runSummary } from "./logic";
import type { Opened, Run } from "./logic";
import { useWeekNavigation } from "./navigation";
import { Unavailable } from "./parts";
import { runCopy, runningContract } from "@bent/fitness-contracts/running";
import {
  activityChoices,
  activityWords,
  editedRunLink,
  extraSessionLocked,
  lockedDay,
  runSessionLink,
  sessionCopy,
  withPlannedRun,
} from "@bent/fitness-contracts/week";
import type { ActivityChoice } from "@bent/fitness-contracts/week";
import { RunPlanEditor } from "./RunPlanEditor";
import { RunStepsTimeline } from "./RunTimeline";
import { useTabNavigation } from "../../navigation/hooks";
import { openInProgress } from "../../navigation/progress";

/**
 * Records a completed run, or edits one. Saving checks the run still
 * matches the version the form opened with, so a change made on another
 * device is never overwritten without a choice.
 */
const removedNotice = "This run isn't in today's plan any more.";

export function RunScreen({
  route,
}: StaticScreenProps<{ date: string; runId?: string; editPlan?: boolean; sessionId?: string; addSession?: boolean }>) {
  const { sync, settings, date: selectedDate, today, setDate } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const progress = useTabNavigation<"ProgressTab">();
  // Opened from a run in Progress, the edit stays in that tab's stack.
  const fromProgress = useRoute().name === "RunEdit";
  const { runId, editPlan, sessionId, addSession } = route.params;
  const live = sync.records.find((record) => record.id === runId);
  // The run version the form opened with. Saving checks it is still current.
  const [editing, setEditing] = useState<Opened<Run> | undefined>(() =>
    live?.data.kind === "run" ? { id: live.id, revision: live.revision, data: live.data } : undefined,
  );
  const [checked, setChecked] = useState<"changed" | "removed">();
  // The run plan editor holds the screen still while a block is dragged.
  const [dragging, setDragging] = useState(false);
  const scroll = useRef<ScrollHandle>(null);
  const scrollY = useRef(0);
  const run = editing?.data;
  const saved = live?.data.kind === "run" ? live.data : undefined;
  const derived = editStatus(editing, live);
  const status = derived === "current" ? checked : derived;
  const day = run?.date || route.params.date || selectedDate;
  const [values, setValues] = useState(() => runForm(run, day, today));
  const [activity, setActivity] = useState<ActivityChoice>(run?.activity ?? "run");
  // The recorded activity's own words. A new entry is always a run.
  const words = activityWords(run);
  const [error, setError] = useState("");
  const [editingPlan, setEditingPlan] = useState(
    !runId &&
      Boolean(
        (addSession && sync.storedContract >= multipleSessionsContract) ||
        (editPlan && sync.storedContract >= runningContract),
      ),
  );
  const [openingWatch, setOpeningWatch] = useState(false);
  const [watchStatus, setWatchStatus] = useState<"delivered" | "failed" | "removed" | "changed">();

  async function startRun() {
    if (openingWatch || !WorkoutWatch) return;
    setOpeningWatch(true);
    setWatchStatus(undefined);
    try {
      // Compare with changes already on iPhone before sending the selected run.
      const latest = sync.getRecords().find((record) => record.id === settingsId)?.data;
      const cloud = sync.getCloudSettings();
      const plans = [
        latest?.kind === "settings" ? latest : undefined,
        ...(cloud !== undefined ? [cloud ?? undefined] : []),
      ];
      const now = Date.now();
      const change = plans
        .map((plan) => plannedRunStatus(settings, plan, day, sessionId, now))
        .find((result) => result !== "current");
      if (change) {
        setWatchStatus(change);
        return;
      }
      const delivered = await WorkoutWatch.startRun(day, runLink.planSessionId);
      setWatchStatus(delivered ? "delivered" : "failed");
    } catch {
      setWatchStatus("failed");
    } finally {
      setOpeningWatch(false);
    }
  }

  if (!isDay(day) || (runId && !editing)) return <Unavailable title="Run unavailable" />;

  const selected = sessionId ? plannedSessionFromStart(settings, day, sessionId) : undefined;
  if (sessionId && selected?.type !== "run")
    return <Unavailable title={watchStatus === "removed" ? removedNotice : sessionCopy.unavailable} />;
  const plan = selected ?? scheduledFromStart(settings, day);
  const datedSessionId = sessionId === regularSessionId ? undefined : sessionId;
  const sessionDone = sessionResults(
    scheduledSessionsFromStart(settings, day),
    completedActivity(sync.records).get(day),
  ).has(datedSessionId);
  const runLink = runSessionLink(settings, day, sessionId, sync.records, sync.storedContract);
  const canStart = !sessionDone && !activeWorkout(sync.records);
  const canEdit =
    !run &&
    (datedSessionId
      ? day >= today && !extraSessionLocked(settings, day, sync.records, datedSessionId)
      : !lockedDay(day, today, sync.records) && plan.type !== "strength" && sync.storedContract >= runningContract);
  function closePlan() {
    if (editPlan || addSession) navigation.goBack();
    else setEditingPlan(false);
  }
  const update = (field: keyof typeof values) => (text: string) => {
    setValues((current) => ({ ...current, [field]: text }));
    setError("");
  };

  function savedVersion(): Opened<Run> | undefined {
    const current = editing ? sync.latest(editing.id) : undefined;
    return editing && current?.data?.kind === "run"
      ? { id: editing.id, revision: current.revision, data: current.data }
      : undefined;
  }

  function save(target: Opened<Run> | undefined) {
    const result = parseRun(values, today);
    if ("error" in result) {
      haptic("error");
      setError(result.error);
      return;
    }
    if (target) {
      const state = editStatus(target, sync.latest(target.id));
      if (state !== "current") {
        haptic("warning");
        setChecked(state);
        setError("");
        return;
      }
    }
    const link = target
      ? editedRunLink(settings, sync.records, sync.storedContract, target.data, { date: result.run.date, activity })
      : activity === "walk"
        ? { activity }
        : result.run.date === day
          ? runLink
          : {};
    // The run keeps the planned run it completes, so History keeps its name.
    const id = target?.id ?? crypto.randomUUID();
    const run = withPlannedRun(
      settings,
      sync.records,
      id,
      { ...result.run, ...link },
      sync.storedContract,
      target?.data,
    );
    if (sync.put(run, id, target?.revision ?? 0)) {
      haptic("success");
      setDate(result.run.date);
      if (fromProgress && target) {
        // Back to the run this edit opened from.
        progress.goBack();
      } else if (fromProgress) {
        // Saved as a new run: show it in History.
        progress.reset({ index: 1, routes: [{ name: "Progress" }, { name: "History" }] });
      } else {
        // Show the saved run in History, and close this form under it.
        openInProgress(navigation, "History");
        navigation.goBack();
      }
    } else {
      haptic("error");
      setError(`The run could not be queued. ${sync.error || "Resolve the sync message and try again."}`);
    }
  }

  return (
    <Screen
      testID="screen-run"
      scrollRef={scroll}
      scrollEnabled={!dragging}
      scrollEventThrottle={16}
      onScroll={(event) => {
        scrollY.current = event.nativeEvent.contentOffset.y;
      }}
    >
      <View className="gap-1.5">
        <Eyebrow tone="primary">
          {run ? words.recorded : "Run plan"} · {formatDate(day)}
        </Eyebrow>
        <AppText textRole="largeTitle" weight="heavy" accessibilityRole="header">
          {run
            ? words.title
            : ((addSession ? undefined : plan.run?.name) ?? (editPlan || addSession ? "Run" : "Easy run"))}
        </AppText>
        {!run && plan.type === "run" && !plan.run && !editingPlan ? (
          <AppText textRole="footnote" tone="secondary">
            {runCopy.easy}
          </AppText>
        ) : null}
      </View>
      {!run && plan.run && !editingPlan ? (
        <Card>
          <AppText textRole="headline" weight="bold" accessibilityRole="header">
            {runCopy.steps}
          </AppText>
          <RunStepsTimeline run={plan.run} />
        </Card>
      ) : null}
      {!run && plan.run && day === today && canStart && WorkoutWatch && !editingPlan ? (
        <Card>
          <Button
            label={openingWatch ? "Sending to Apple Watch…" : "Start on Apple Watch"}
            busy={openingWatch}
            onPress={() => void startRun()}
          />
          {watchStatus === "failed" ? (
            <Notice tone="danger">Open byo.fitness on Apple Watch and try again.</Notice>
          ) : watchStatus === "removed" ? (
            <Notice tone="danger">{removedNotice}</Notice>
          ) : watchStatus === "changed" ? (
            <Notice tone="danger">Today's run changed. Check it, then start again.</Notice>
          ) : watchStatus === "delivered" ? (
            <Notice>Open byo.fitness on Apple Watch within 45 seconds to begin recording.</Notice>
          ) : null}
        </Card>
      ) : watchStatus === "removed" ? (
        <Notice tone="danger">{removedNotice}</Notice>
      ) : null}
      {editingPlan ? (
        <RunPlanEditor
          day={day}
          run={addSession ? undefined : plan.run}
          sessionId={datedSessionId}
          addSession={addSession}
          onClose={closePlan}
          onDragChange={setDragging}
          onReveal={(windowY) =>
            scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + windowY - 200), animated: true })
          }
        />
      ) : canEdit ? (
        <Button
          label={plan.run ? runCopy.edit : runCopy.schedule}
          tone="secondary"
          onPress={() => setEditingPlan(true)}
        />
      ) : null}

      {!editingPlan ? (
        <Card testID="run-form">
          <AppText textRole="headline" weight="bold" accessibilityRole="header">
            {run ? words.editHeading : "Record your completed run"}
          </AppText>
          {run && sync.storedContract >= walkContract ? (
            <Segmented
              label="Activity"
              options={[...activityChoices]}
              value={activity}
              onChange={(next) => {
                setActivity(next);
                setError("");
              }}
              testID="run-activity"
            />
          ) : null}
          <DateField label="Date" value={values.date} maximum={today} onChange={update("date")} testID="run-date" />
          <NumberField
            label="Duration"
            unit="min"
            value={values.minutes}
            onChangeText={update("minutes")}
            hint="Up to 1,440 minutes."
            testID="run-minutes"
          />
          <NumberField
            label="Distance"
            unit="km"
            value={values.distance}
            onChangeText={update("distance")}
            hint="Up to 500 km."
            testID="run-distance"
          />
          <TextField
            label="Notes"
            value={values.notes}
            onChangeText={update("notes")}
            maxLength={2000}
            multiline
            className="min-h-24"
            textAlignVertical="top"
            testID="run-notes"
          />
          {status ? (
            <Notice
              tone="warning"
              testID="run-conflict"
              action={
                status === "changed" ? (
                  <View className="gap-2">
                    <Button
                      label="Save my changes instead"
                      onPress={() => {
                        const next = savedVersion();
                        if (!next) return;
                        setEditing(next);
                        setChecked(undefined);
                        save(next);
                      }}
                      testID="run-keep-mine"
                    />
                    <Button
                      label="Load saved version"
                      tone="secondary"
                      onPress={() => {
                        const next = savedVersion();
                        setEditing(next);
                        setChecked(undefined);
                        setValues(runForm(next?.data, next?.data.date ?? day, today));
                        setActivity(next?.data.activity ?? "run");
                        setError("");
                      }}
                      testID="run-use-saved"
                    />
                  </View>
                ) : (
                  <Button
                    label={`Save my changes as a new ${words.noun}`}
                    onPress={() => save(undefined)}
                    testID="run-save-new"
                  />
                )
              }
            >
              {status === "changed"
                ? `This ${words.noun} changed on another device after you opened it. Saved version: ${saved ? runSummary(saved) : "unknown"}. Your changes are still in the form.`
                : `This ${words.noun} was removed on another device. Your changes are still in the form.`}
            </Notice>
          ) : null}
          <Button
            label={run ? words.save : "Save run"}
            disabled={Boolean(status)}
            onPress={() => save(editing)}
            testID="save-run"
          />
          {error ? (
            <Notice tone="danger" testID="run-error">
              {error}
            </Notice>
          ) : null}
        </Card>
      ) : null}
    </Screen>
  );
}
