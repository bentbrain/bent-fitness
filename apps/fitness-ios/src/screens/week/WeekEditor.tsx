import { useState } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Alert, Pressable, View, useWindowDimensions } from "react-native";
import {
  Button as SwiftButton,
  HStack,
  Image,
  List,
  Menu,
  Section,
  Spacer,
  Text as SwiftText,
} from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  buttonStyle,
  disabled,
  environment,
  font,
  foregroundStyle,
  frame,
  listRowBackground,
  listStyle,
  menuIndicator,
  menuStyle,
  moveDisabled,
  scrollContentBackground,
  tag,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useCSSVariable } from "uniwind";
import { requiredContract } from "@bent/fitness-contracts";
import { formatDate, formatShortDate, multipleSessionsContract, settingsId } from "@bent/fitness-contracts/domain";
import type { Routine, Settings } from "@bent/fitness-contracts/domain";
import type { SessionKind } from "@bent/fitness-contracts/logbook";
import {
  canResetWeek,
  daySessionKey,
  daySessionLimitReached,
  deleteDaySessions,
  duplicateDaySessions,
  editCopy,
  editorAddDays,
  emptyWeekEditHistory,
  moveDaySession,
  recordWeekEdit,
  redoWeekEdit,
  resetWeek,
  saveExtraSession,
  sessionCopy,
  stillSelected,
  undoWeekEdit,
  weekCopy,
  weekDays,
} from "@bent/fitness-contracts/week";
import type { DaySessionRef, WeekEditHistory } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { IconButton } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { StyledHost } from "../../ui/host";
import { Card } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { TextLink } from "../../ui/TextLink";
import { editorMove, weekEditorRows } from "./logic";
import type { EditorRow } from "./logic";
import { useWeekNavigation } from "./navigation";

/** A message from editing the week, for the screen to show. */
export type WeekMessage = { tone: "success" | "danger"; text: string; date: string };

type Change = { settings: Settings } | { error: string };

/** A colour token for SwiftUI, which takes plain colour values. */
function useColour(name: string) {
  const value = useCSSVariable(name);
  return typeof value === "string" ? value : undefined;
}

/** A foreground colour modifier, left out until the token resolves. */
function tinted(colour: string | undefined) {
  return colour ? [foregroundStyle(colour)] : [];
}

/**
 * Applies one change to the latest plan and saves it at once, then passes
 * the plan before and after to `onSaved`. A failure becomes a danger
 * message for the date shown.
 */
function useApply(
  onMessage: (message: WeekMessage | null) => void,
  onSaved: (before: Settings, after: Settings) => void,
) {
  const { sync, date } = useConfiguredAccount();
  return (change: (settings: Settings) => Change) => {
    const fail = (text: string) => {
      haptic("error");
      onMessage({ tone: "danger", text, date });
      return false;
    };
    const latest = sync.latest(settingsId);
    if (latest?.data?.kind !== "settings") return fail(sessionCopy.failed);
    const result = change(latest.data);
    if ("error" in result) return fail(result.error);
    // Fitness only stores what every device reading it understands.
    if (requiredContract(result.settings) > sync.storedContract) return fail(editCopy.newer);
    if (!sync.put(result.settings, settingsId, latest.revision)) return fail(sessionCopy.failed);
    haptic("success");
    onSaved(latest.data, result.settings);
    onMessage(null);
    return true;
  };
}

/** SwiftUI menu items for adding a routine, an easy run or a structured run to `day`. */
function AddDayItems({
  settings,
  day,
  onAdd,
  onStructuredRun,
}: {
  settings: Settings;
  day: string;
  onAdd: (day: string, routine?: Routine) => void;
  onStructuredRun: (day: string) => void;
}) {
  if (daySessionLimitReached(settings, day))
    return <SwiftButton label={sessionCopy.limit} modifiers={[disabled(true)]} />;
  return (
    <>
      {settings.routines.map((routine) => (
        <SwiftButton key={routine.id} label={routine.name} onPress={() => onAdd(day, routine)} />
      ))}
      <SwiftButton label={sessionCopy.addRun} onPress={() => onAdd(day)} />
      <SwiftButton label={sessionCopy.addStructuredRun} onPress={() => onStructuredRun(day)} />
    </>
  );
}

/** Points per editor row at the standard text size, before Dynamic Type. */
const rowHeight = 46;
/** Points for the help footer and the list's own padding at the standard text size. */
const footerHeight = 110;

/**
 * The shown week as a native list in edit mode, with links to reset the
 * week and to edit the repeating schedule under it, and an ink bar holding
 * the edit actions (add, duplicate, delete, clear selection, undo, redo and
 * done) for the screen to pin above the tab bar. Native edit mode puts
 * selection circles on the left and drag handles on the right of each
 * editable session; day headers have neither. Past days and days with a
 * started or recorded session show a lock and stay as they are. Every
 * change saves at once, and Undo and Redo step through the changes made to
 * the shown week since editing began.
 */
export function useWeekEditor({
  monday,
  onDone,
  onMessage,
}: {
  monday: string;
  onDone: () => void;
  onMessage: (message: WeekMessage | null) => void;
}): { list: ReactNode; bar: ReactNode } {
  const { sync, settings, date, today } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const { fontScale } = useWindowDimensions();
  // The sessions chosen in the shown week, as they were when chosen.
  const [selection, setSelection] = useState<{ monday: string; refs: DaySessionRef[] }>({ monday, refs: [] });
  // The changes made to the shown week since editing began, for Undo and Redo.
  const [edits, setEdits] = useState<{ monday: string; history: WeekEditHistory }>({
    monday,
    history: emptyWeekEditHistory,
  });
  // Another week starts with no history, as the website's editor does.
  if (edits.monday !== monday) setEdits({ monday, history: emptyWeekEditHistory });
  const history = edits.monday === monday ? edits.history : emptyWeekEditHistory;
  const record = (before: Settings, after: Settings) =>
    setEdits((current) => ({
      monday,
      history: recordWeekEdit(current.monday === monday ? current.history : emptyWeekEditHistory, before, after),
    }));
  const apply = useApply(onMessage, record);
  // A refused drag remounts the list, so the row goes back where it was.
  const [version, setVersion] = useState(0);
  const days = weekDays(monday);
  // Added sessions need records contract 7.
  const { defaultDay, otherDays } =
    sync.storedContract >= multipleSessionsContract
      ? editorAddDays(days, date, today)
      : { defaultDay: undefined, otherDays: [] };
  const rows = weekEditorRows(settings, days, today, sync.records);
  const editable = new Map(rows.flatMap((row) => (row.kind === "session" && row.ref ? [[row.key, row.ref]] : [])));
  // A session replaced since it was chosen drops out of the selection.
  const stored = selection.monday === monday ? selection.refs : [];
  const selected = stillSelected(stored, [...editable.values()]);
  if (selected.length !== stored.length) setSelection({ monday, refs: selected });
  const select = (refs: DaySessionRef[]) => setSelection({ monday, refs });
  const row = useColour("--color-grouped-card");
  const text = useColour("--color-foreground");
  const muted = useColour("--color-foreground-muted");
  const icon = useColour("--color-icon");
  const primary = useColour("--color-primary");
  const volt = useColour("--color-volt");
  const inkMuted = useColour("--color-ink-muted");
  const swatches: Record<SessionKind, string | undefined> = {
    a: useColour("--color-session-a"),
    b: useColour("--color-session-b"),
    c: useColour("--color-session-c"),
    run: useColour("--color-session-run"),
    other: useColour("--color-session-other"),
  };

  // A drag moves one row; the list never lifts several at once in edit mode.
  function move([source = -1]: number[], destination: number) {
    const target = editorMove(rows, source, destination);
    const moved =
      target &&
      apply((latest) => moveDaySession(latest, target.ref, target.day, today, sync.getRecords(), crypto.randomUUID()));
    if (!moved) setVersion(version + 1);
  }

  function add(day: string, routine?: Routine) {
    apply((latest) => {
      const current = routine && latest.routines.find(({ id }) => id === routine.id);
      if (routine && !current) return { error: sessionCopy.unavailable };
      const id = crypto.randomUUID();
      return saveExtraSession(latest, day, today, sync.getRecords(), {
        add: current ? { id, type: "strength", routine: current } : { id, type: "run" },
      });
    });
  }

  function duplicate() {
    if (apply((latest) => duplicateDaySessions(latest, selected, today, sync.getRecords(), () => crypto.randomUUID())))
      select([]);
  }

  function remove() {
    if (apply((latest) => deleteDaySessions(latest, selected, today, sync.getRecords()))) select([]);
  }

  function reset() {
    Alert.alert(
      "Reset this week?",
      "Reset this week to the repeating schedule? Days with a started or recorded session stay as they are.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Reset week",
          style: "destructive",
          onPress: () => {
            const latest = sync.latest(settingsId);
            if (latest.data?.kind !== "settings") return;
            const after = resetWeek(latest.data, days, sync.getRecords());
            if (sync.put(after, settingsId, latest.revision)) {
              haptic("success");
              record(latest.data, after);
              select([]);
              onMessage({ tone: "success", text: "Week reset.", date });
            } else {
              haptic("error");
              onMessage(null);
              Alert.alert("The week wasn't reset", sync.error || "Resolve the sync message and try again.");
            }
          },
        },
      ],
    );
  }

  /** Takes back the latest change, or makes the latest undone one again. */
  function travel(direction: "undo" | "redo") {
    const fail = (text: string) => {
      haptic("error");
      onMessage({ tone: "danger", text, date });
    };
    const latest = sync.latest(settingsId);
    if (latest.data?.kind !== "settings") return fail(sessionCopy.failed);
    const result = (direction === "undo" ? undoWeekEdit : redoWeekEdit)(
      history,
      latest.data,
      days,
      today,
      sync.getRecords(),
    );
    if ("error" in result) return fail(result.error);
    if (!sync.put(result.settings, settingsId, latest.revision)) return fail(sessionCopy.failed);
    haptic("success");
    setEdits({ monday, history: result.history });
    select([]);
    onMessage(null);
    AccessibilityInfo.announceForAccessibility(direction === "undo" ? editCopy.undone : editCopy.redone);
  }

  function renderRow(item: EditorRow) {
    const background = row ? [listRowBackground(row)] : [];
    if (item.kind === "day") {
      const past = item.day < today;
      return (
        <HStack key={item.key} spacing={12} modifiers={[moveDisabled(true), ...background]}>
          <SwiftText modifiers={[font({ textStyle: "subheadline", weight: "bold" }), ...tinted(past ? muted : text)]}>
            {formatShortDate(item.day).split(" ").slice(0, 2).join(" ")}
          </SwiftText>
          {item.rest ? (
            <SwiftText modifiers={[font({ textStyle: "subheadline" }), ...tinted(muted)]}>{weekCopy.rest}</SwiftText>
          ) : null}
          <Spacer />
          {past ? <Image systemName="lock.fill" size={13} color={icon} /> : null}
        </HStack>
      );
    }
    const locked = !item.ref;
    return (
      <HStack
        key={item.key}
        spacing={10}
        modifiers={[
          moveDisabled(locked),
          // Only a tagged row can be chosen, so only editable sessions show a selection circle.
          ...(locked ? [] : [tag(item.key)]),
          ...background,
          accessibilityLabel(`${item.name}, ${formatDate(item.day)}${locked ? ", fixed" : ""}`),
        ]}
      >
        <Image systemName="square.fill" size={10} color={swatches[item.session]} />
        <SwiftText modifiers={[font({ textStyle: "body" }), ...tinted(locked ? muted : text)]}>{item.name}</SwiftText>
        <Spacer />
        {locked ? <Image systemName="lock.fill" size={13} color={icon} /> : null}
      </HStack>
    );
  }

  // The run form saves on its own, as it does when the website leaves the
  // editor for it, so Undo and Redo start again from the plan it saves.
  const openStructuredRun = (day: string) => {
    setEdits({ monday, history: emptyWeekEditHistory });
    navigation.navigate("Run", { date: day, addSession: true });
  };

  const bar = (
    <View className="flex-row items-center gap-1 px-3 py-2" testID="week-editor-header">
      <View
        className="flex-row items-center gap-1"
        testID="week-selection"
        accessibilityLiveRegion="polite"
        accessibilityLabel={selected.length ? editCopy.selected(selected.length) : editCopy.edit}
      >
        <StyledHost className="size-9 items-center justify-center">
          <Menu
            label={<Image systemName="plus.circle.fill" size={24} color={defaultDay ? volt : inkMuted} />}
            modifiers={[
              menuStyle("button"),
              buttonStyle("plain"),
              menuIndicator("hidden"),
              frame({ width: 36, height: 36 }),
              disabled(!defaultDay),
              accessibilityLabel(sessionCopy.add),
            ]}
          >
            {defaultDay ? (
              <Section title={formatShortDate(defaultDay)}>
                <AddDayItems settings={settings} day={defaultDay} onAdd={add} onStructuredRun={openStructuredRun} />
              </Section>
            ) : null}
            {otherDays.length ? (
              <Section title={editCopy.otherDays}>
                {otherDays.map((day) => (
                  <Menu
                    key={day}
                    label={formatShortDate(day)}
                    modifiers={[accessibilityLabel(editCopy.add(formatDate(day)))]}
                  >
                    <AddDayItems settings={settings} day={day} onAdd={add} onStructuredRun={openStructuredRun} />
                  </Menu>
                ))}
              </Section>
            ) : null}
          </Menu>
        </StyledHost>
        <IconButton
          icon="plus.square.on.square"
          label={editCopy.duplicate}
          tone="onInk"
          size="md"
          className="border-transparent"
          disabled={selected.length === 0}
          onPress={duplicate}
          testID="week-duplicate"
        />
        <IconButton
          icon="trash"
          label={editCopy.delete}
          tone={selected.length ? "danger" : "onInk"}
          size="md"
          className={selected.length ? undefined : "border-transparent"}
          disabled={selected.length === 0}
          onPress={remove}
          testID="week-delete"
        />
        {selected.length ? (
          <Pressable
            testID="week-clear-selection"
            accessibilityRole="button"
            accessibilityLabel={editCopy.clear}
            onPress={() => {
              haptic("selection");
              select([]);
            }}
            className="ml-0.5 h-8 flex-row items-center gap-1 rounded-full bg-volt px-2.5 active:opacity-70"
          >
            <AppText textRole="label" weight="bold" tone="onVolt" numeric>
              {selected.length}
            </AppText>
            <Symbol name="xmark" size={12} weight="bold" tintColorClassName="accent-volt-foreground" />
          </Pressable>
        ) : null}
      </View>
      <View className="flex-1" />
      <View className="mx-0.5 h-5 w-px bg-ink-muted/30" />
      <View className="flex-row items-center gap-1" testID="week-edit-actions">
        <IconButton
          icon="arrow.uturn.backward"
          label={editCopy.undo}
          tone="onInk"
          size="md"
          className="border-transparent"
          disabled={history.done.length === 0}
          onPress={() => travel("undo")}
          testID="week-undo"
        />
        <IconButton
          icon="arrow.uturn.forward"
          label={editCopy.redo}
          tone="onInk"
          size="md"
          className="border-transparent"
          disabled={history.undone.length === 0}
          onPress={() => travel("redo")}
          testID="week-redo"
        />
        <IconButton
          icon="checkmark"
          label={editCopy.done}
          tone="primary"
          size="md"
          onPress={() => {
            select([]);
            setEdits({ monday, history: emptyWeekEditHistory });
            onDone();
          }}
          testID="week-edit-done"
        />
      </View>
    </View>
  );

  const list = (
    <Card className="gap-0 overflow-hidden p-0">
      <StyledHost
        key={`${monday}-${version}`}
        testID="week-editor"
        // eslint-disable-next-line no-restricted-syntax -- the list's height follows its rows and the text size at runtime.
        style={{ height: (rows.length * rowHeight + footerHeight) * Math.min(fontScale, 2.5) }}
      >
        <List
          selection={selected.map(daySessionKey)}
          onSelectionChange={(next) => {
            haptic("selection");
            const refs = next.flatMap((key) => editable.get(String(key)) ?? []);
            // A session replaced since the list drew it can't be chosen;
            // remounting clears the mark the list gave it.
            if (refs.length !== next.length) setVersion(version + 1);
            select(refs);
          }}
          modifiers={[
            listStyle("plain"),
            scrollContentBackground("hidden"),
            environment("editMode", "active"),
            ...(primary ? [tint(primary)] : []),
          ]}
        >
          <Section
            footer={
              <SwiftText modifiers={[font({ textStyle: "footnote" }), ...tinted(muted)]}>{editCopy.help}</SwiftText>
            }
          >
            {/* Rows passed as elements carry only their own tags, so day headers can't be chosen. */}
            <List.ForEach onMove={move}>{rows.map(renderRow)}</List.ForEach>
          </Section>
        </List>
      </StyledHost>
      <View className="flex-row flex-wrap gap-x-5 px-4 pb-1" testID="week-edit-links">
        <TextLink
          label={weekCopy.reset}
          disabled={!canResetWeek(settings, days, sync.records)}
          onPress={reset}
          testID="week-reset"
        />
        <TextLink label={weekCopy.schedule} onPress={() => navigation.navigate("Schedule")} testID="week-schedule" />
      </View>
    </Card>
  );

  return { list, bar };
}
