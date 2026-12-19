import { useState } from "react";
import { SafeAreaView } from "react-native-safe-area-context";
import { dateNav, weekRange } from "@bent/fitness-contracts/date-nav";
import { AccessibilityInfo, Alert, Modal, Pressable, View } from "react-native";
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
  contentShape,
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
  shapes,
  tag,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { useCSSVariable, withUniwind } from "uniwind";
import { requiredContract } from "@bent/fitness-contracts";
import { formatDate, formatShortDate, multipleSessionsContract, mondayOf } from "@bent/fitness-contracts/domain";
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
  editorSelection,
  lockedDay,
  moveSelectedSessions,
  openWeekDraft,
  saveWeekDraft,
  undoWeekEdit,
  weekCopy,
  weekDays,
} from "@bent/fitness-contracts/week";
import type { DaySessionRef } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Button, IconButton } from "../../ui/Button";
import { haptic } from "../../ui/haptics";
import { StyledHost } from "../../ui/host";
import { Card, Notice } from "../../ui/Layout";
import { Symbol } from "../../ui/Symbol";
import { AppText } from "../../ui/Text";
import { TextLink } from "../../ui/TextLink";
import { editorMove, weekEditorRows } from "./logic";
import type { EditorRow } from "./logic";
import { useWeekNavigation } from "./navigation";

type Change = { settings: Settings } | { error: string };

// The safe-area library needs Uniwind to pass flex-1 through to the native view.
const StyledSafeAreaView = withUniwind(SafeAreaView);

/** A colour token for SwiftUI, which takes plain colour values. */
function useColour(name: string) {
  const value = useCSSVariable(name);
  return typeof value === "string" ? value : undefined;
}

/** A foreground colour modifier, left out until the token resolves. */
function tinted(colour: string | undefined) {
  return colour ? [foregroundStyle(colour)] : [];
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

/** A full-screen draft. The tab bar and the saved week stay behind it. */
export function WeekEditor({ onClose }: { onClose: () => void }) {
  const { sync, settings: saved, date: initialDate, today } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const [date, setDate] = useState(initialDate);
  const monday = mondayOf(date);
  const nav = dateNav("week", date, today);
  const [opened] = useState(() => openWeekDraft(saved, today));
  const [history, setHistory] = useState(emptyWeekEditHistory);
  const settings = history.done.at(-1)?.after ?? opened.settings;
  const [message, setMessage] = useState("");
  const [selection, select] = useState<DaySessionRef[]>([]);

  function fail(text: string) {
    haptic("error");
    setMessage(text);
    return false;
  }
  function apply(change: (current: Settings) => Change) {
    const result = change(settings);
    if ("error" in result) return fail(result.error);
    if (requiredContract(result.settings) > sync.storedContract) return fail(editCopy.newer);
    setHistory(recordWeekEdit(history, settings, result.settings, date, sync.getRecords()));
    setMessage("");
    haptic("selection");
    return true;
  }
  function save(next?: () => void) {
    const error = saveWeekDraft(opened, history, today, sync.getRecords(), sync);
    if (error) return fail(error);
    haptic("success");
    onClose();
    next?.();
  }
  function leave(next: () => void) {
    if (!history.done.length) {
      onClose();
      next();
      return;
    }
    Alert.alert(editCopy.saveFirst, undefined, [
      { text: editCopy.cancel, style: "cancel" },
      { text: editCopy.continue, onPress: () => save(next) },
    ]);
  }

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
  const selected = editorSelection(settings, selection, today, sync.records);
  if (selected.length !== selection.length) select(selected);
  const elsewhere = selected.filter(({ day }) => !days.includes(day));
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
            if (apply((current) => ({ settings: resetWeek(current, days, sync.getRecords()) }))) select([]);
          },
        },
      ],
    );
  }

  /** Takes back the latest change, or makes the latest undone one again. */
  function travel(direction: "undo" | "redo") {
    const result =
      direction === "undo"
        ? undoWeekEdit(history, settings)
        : redoWeekEdit(history, settings, today, sync.getRecords(), opened);
    if ("error" in result) return fail(result.error);
    haptic("selection");
    setDate(result.date);
    setHistory(result.history);
    select([]);
    setMessage("");
    AccessibilityInfo.announceForAccessibility(direction === "undo" ? editCopy.undone : editCopy.redone);
  }

  function moveHere(day: string) {
    if (
      apply((current) =>
        moveSelectedSessions(current, selected, day, today, sync.getRecords(), () => crypto.randomUUID()),
      )
    )
      select([]);
  }

  function renderRow(item: EditorRow) {
    const background = row ? [listRowBackground(row)] : [];
    if (item.kind === "rest") {
      if (selected.length && !item.locked)
        return (
          <SwiftButton
            key={item.key}
            modifiers={[
              ...background,
              buttonStyle("borderless"),
              accessibilityLabel(editCopy.moveTo(formatDate(item.day), true)),
            ]}
            onPress={() => moveHere(item.day)}
          >
            <HStack modifiers={[contentShape(shapes.rectangle())]}>
              <SwiftText modifiers={[font({ textStyle: "body" }), ...tinted(muted)]}>{weekCopy.rest}</SwiftText>
              <Spacer />
              <SwiftText>{editCopy.moveHere}</SwiftText>
            </HStack>
          </SwiftButton>
        );
      return (
        <HStack
          key={item.key}
          modifiers={[
            moveDisabled(item.locked),
            ...background,
            accessibilityLabel(`${weekCopy.rest}, ${formatDate(item.day)}`),
          ]}
        >
          <SwiftText modifiers={[font({ textStyle: "body" }), ...tinted(muted)]}>{weekCopy.rest}</SwiftText>
          <Spacer />
        </HStack>
      );
    }
    if (item.kind === "day") {
      const locked = lockedDay(item.day, today, sync.records);
      return (
        <HStack key={item.key} spacing={12} modifiers={[moveDisabled(true), ...background]}>
          <SwiftText modifiers={[font({ textStyle: "subheadline", weight: "bold" }), ...tinted(locked ? muted : text)]}>
            {formatShortDate(item.day).split(" ").slice(0, 2).join(" ")}
          </SwiftText>
          <Spacer />
          {locked ? (
            <Image systemName="lock.fill" size={13} color={icon} />
          ) : !item.rest && selected.some((ref) => ref.day !== item.day) ? (
            <SwiftButton
              label={editCopy.moveHere}
              modifiers={[buttonStyle("borderless"), accessibilityLabel(editCopy.moveTo(formatDate(item.day)))]}
              onPress={() => moveHere(item.day)}
            />
          ) : null}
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

  const openStructuredRun = (day: string) => leave(() => navigation.navigate("Run", { date: day, addSession: true }));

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
      </View>
    </View>
  );

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StyledSafeAreaView className="flex-1 bg-screen" onAccessibilityEscape={onClose} testID="week-edit-modal">
        <View className="flex-row items-center justify-between px-3 py-2">
          <Button label={editCopy.cancel} size="compact" tone="bare" onPress={onClose} testID="week-edit-cancel" />
          <AppText accessibilityRole="header" textRole="headline" weight="bold" className="shrink">
            {editCopy.edit}
          </AppText>
          <Button label={editCopy.save} size="compact" onPress={() => save()} testID="week-edit-done" />
        </View>
        <View className="flex-row items-center justify-between px-4 pb-2">
          <IconButton
            icon="chevron.left"
            tone="bare"
            label={nav.previous.label}
            disabled={!nav.previous.date}
            onPress={() => nav.previous.date && setDate(nav.previous.date)}
            testID="week-edit-previous"
          />
          <AppText textRole="headline" weight="semibold" className="shrink">
            {weekRange(monday, today)}
          </AppText>
          <IconButton
            icon="chevron.right"
            tone="bare"
            label={nav.next.label}
            disabled={!nav.next.date}
            onPress={() => nav.next.date && setDate(nav.next.date)}
            testID="week-edit-next"
          />
        </View>
        {message ? (
          <Notice tone="danger" testID="week-message">
            {message}
          </Notice>
        ) : null}
        <Card className="mx-3 flex-1 gap-0 overflow-hidden p-0">
          <StyledHost key={`${monday}-${version}`} className="flex-1" testID="week-editor">
            <List
              selection={selected.map(daySessionKey).filter((key) => editable.has(key))}
              onSelectionChange={(next) => {
                haptic("selection");
                const refs = next.flatMap((key) => editable.get(String(key)) ?? []);
                // A session replaced since the list drew it can't be chosen;
                // remounting clears the mark the list gave it.
                if (refs.length !== next.length) setVersion(version + 1);
                select([...elsewhere, ...refs]);
              }}
              modifiers={[
                listStyle("plain"),
                scrollContentBackground("hidden"),
                environment("editMode", "active"),
                ...(primary ? [tint(primary)] : []),
              ]}
            >
              {/* Rows passed as elements carry only their own tags, so day headers can't be chosen. */}
              <List.ForEach onMove={move}>{rows.map(renderRow)}</List.ForEach>
            </List>
          </StyledHost>
          <View className="flex-row flex-wrap justify-center gap-x-5 px-4 pb-1" testID="week-edit-links">
            <TextLink
              label={weekCopy.reset}
              disabled={!canResetWeek(settings, days, sync.records)}
              onPress={reset}
              testID="week-reset"
            />
            <TextLink
              label={weekCopy.schedule}
              onPress={() => leave(() => navigation.navigate("Schedule"))}
              testID="week-schedule"
            />
          </View>
        </Card>
        <View className="mt-2 rounded-t-[24px] bg-ink border-continuous" testID="week-editor-bar">
          {bar}
        </View>
      </StyledSafeAreaView>
    </Modal>
  );
}
