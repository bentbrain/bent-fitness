import { useState } from "react";
import { View } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { completedActivity, mondayOf } from "@bent/fitness-contracts/domain";
import { dayKet } from "@bent/fitness-contracts/ket";
import { dayInfo, editCopy, weekCopy } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Card, Notice, Stack } from "../../ui/Layout";
import { haptic } from "../../ui/haptics";
import { TabScreen } from "../../ui/TabScreen";
import { useLargeText } from "../../ui/textSize";
import { TextLink } from "../../ui/TextLink";
import { DayContents, DaySheet } from "./DaySheet";
import { chooseWeekDay, saveStatus } from "./logic";
import { useOpenDaySheet } from "./navigation";
import { useWeekEditor } from "./WeekEditor";
import type { WeekMessage } from "./WeekEditor";
import { DateNav } from "../shared/DateNav";
import { WeekList } from "./WeekList";
import { WeekRings } from "./WeekRings";
import { useStartWorkout } from "./useStartWorkout";

/** A strip above the plan, or the full list with its day sheet. */
export function WeekScreen() {
  const { sync, date, setDate, settings, today } = useConfiguredAccount();
  const openSheet = useOpenDaySheet();
  const monday = mondayOf(date);
  const workout = useStartWorkout();
  const info = dayInfo(settings, completedActivity(sync.records), date, today);
  const [refreshing, setRefreshing] = useState(false);
  const [bottom, setBottom] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(96);
  const [closedOn, setClosedOn] = useState<string | null>(null);
  const [message, setMessage] = useState<WeekMessage | null>(null);
  const large = useLargeText();
  const [full, setFull] = useState(false);
  const expanded = large || full;
  const [editing, setEditing] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const editor = useWeekEditor({ monday, onDone: () => setEditing(false), onMessage: setMessage });
  // A closed sheet opens again for another date.
  if (closedOn !== null && closedOn !== date) setClosedOn(null);
  // The strip updates the visible plan in place. Tap the selected date to expand it.
  function chooseDay(day: string) {
    if (!expanded && day !== date) {
      haptic("selection");
      setDate(day);
      return;
    }
    chooseWeekDay(day, { date, setDate, showRow: () => setClosedOn(null), openSheet });
  }
  return (
    <SafeAreaListener onChange={({ insets }) => setBottom(insets.bottom)}>
      <View className="flex-1 bg-screen">
        <TabScreen
          title={weekCopy.title}
          expression={dayKet(workout.active ? "inProgress" : info.state)}
          testID="screen-week"
          accessory={
            !editing && (
              <View className="flex-row items-center gap-4">
                {!large ? (
                  <TextLink
                    testID="week-toggle"
                    label={full ? weekCopy.compact : weekCopy.full}
                    onPress={() => {
                      setClosedOn(null);
                      setFull(!full);
                    }}
                  />
                ) : null}
                <TextLink
                  label={editCopy.edit}
                  onPress={() => {
                    setMessage(null);
                    setEditing(true);
                  }}
                  testID="week-edit"
                />
              </View>
            )
          }
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void sync.refresh().finally(() => setRefreshing(false));
          }}
        >
          <Stack>
            {/* A day chosen in the calendar, the shown day included, shows its closed sheet. */}
            <DateNav screen="week" onChoose={() => setClosedOn(null)} />
            <WeekRings monday={monday} />
            {/* A message belongs to its week, and a failure to the date shown when it happened. */}
            {message && mondayOf(message.date) === monday && (message.tone === "success" || message.date === date) ? (
              <Notice tone={message.tone} testID="week-message">
                {message.tone === "success" ? `${message.text} Save status: ${saveStatus(sync)}.` : message.text}
              </Notice>
            ) : null}
            {editing ? (
              editor.list
            ) : (
              <>
                <Card className="gap-0 overflow-hidden p-0">
                  <WeekList monday={monday} onChoose={chooseDay} compact={!expanded} />
                </Card>
                {!expanded ? (
                  <View testID="day-panel" className="pt-2">
                    <DayContents workout={workout} />
                  </View>
                ) : null}
              </>
            )}
          </Stack>
          {/* Room for the compact sheet or the editor's bar, so the last day scrolls clear of it. */}
          <View
            // eslint-disable-next-line no-restricted-syntax -- the sheet's height is measured at runtime.
            style={{ height: editing ? barHeight : expanded ? sheetHeight : 0 }}
          />
        </TabScreen>
        {editing ? (
          <View
            className="absolute inset-x-0 rounded-t-[24px] bg-ink shadow-lg border-continuous"
            // eslint-disable-next-line no-restricted-syntax -- the bar runs behind the tab bar, whose height iOS reports at runtime.
            style={{ bottom: 0, paddingBottom: bottom }}
            onLayout={({ nativeEvent: { layout } }) => setBarHeight(Math.max(0, Math.round(layout.height) - bottom))}
            testID="week-editor-bar"
          >
            {editor.bar}
          </View>
        ) : null}
        {expanded ? (
          <DaySheet
            day={date}
            workout={workout}
            bottom={bottom}
            open={!editing && closedOn !== date}
            onClose={() => setClosedOn(date)}
            onCompactHeight={setSheetHeight}
          />
        ) : null}
      </View>
    </SafeAreaListener>
  );
}
