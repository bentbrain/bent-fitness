import { useState } from "react";
import { View } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { completedActivity, mondayOf, multipleSessionsContract } from "@bent/fitness-contracts/domain";
import { dayKet } from "@bent/fitness-contracts/ket";
import { dayInfo, editCopy, weekCopy } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { IconButton } from "../../ui/Button";
import { Card, Notice, Stack } from "../../ui/Layout";
import { TabScreen } from "../../ui/TabScreen";
import { DaySheet } from "./DaySheet";
import { chooseWeekDay, saveStatus } from "./logic";
import { useOpenDaySheet } from "./navigation";
import { WeekEditor } from "./WeekEditor";
import type { WeekMessage } from "./WeekEditor";
import { DateNav } from "../shared/DateNav";
import { WeekList } from "./WeekList";
import { WeekRings } from "./WeekRings";
import { useStartWorkout } from "./useStartWorkout";

/**
 * The week: its dates, the totals rings and one row per day, with the
 * selected day in a row above the tab bar. Choosing a day opens its plan
 * in a sheet. Closing the row hides it until a day is chosen or the date
 * changes. Edit turns the days into the week's editor and hides the sheet
 * until editing is done.
 */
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
  const [editing, setEditing] = useState(false);
  // A closed sheet opens again for another date.
  if (closedOn !== null && closedOn !== date) setClosedOn(null);
  // Choosing a day opens its plan, and its row is there when the plan closes.
  const chooseDay = (day: string) => chooseWeekDay(day, { date, setDate, showRow: () => setClosedOn(null), openSheet });
  return (
    <SafeAreaListener onChange={({ insets }) => setBottom(insets.bottom)}>
      <View className="flex-1 bg-screen">
        <TabScreen
          title={weekCopy.title}
          expression={dayKet(workout.active ? "inProgress" : info.state)}
          testID="screen-week"
          accessory={
            editing ? undefined : (
              <IconButton
                icon="pencil"
                label={editCopy.edit}
                // Older stored records contracts can't hold a day's added or removed sessions.
                disabled={sync.storedContract < multipleSessionsContract}
                onPress={() => {
                  setMessage(null);
                  setEditing(true);
                }}
                testID="week-edit"
              />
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
              <WeekEditor key={monday} monday={monday} onDone={() => setEditing(false)} onMessage={setMessage} />
            ) : (
              <Card className="gap-0 overflow-hidden p-0">
                <WeekList monday={monday} onChoose={chooseDay} />
              </Card>
            )}
          </Stack>
          {/* Room for the compact sheet, so the last day scrolls clear of it. */}
          <View
            // eslint-disable-next-line no-restricted-syntax -- the sheet's height is measured at runtime.
            style={{ height: editing ? 0 : sheetHeight }}
          />
        </TabScreen>
        <DaySheet
          day={date}
          workout={workout}
          bottom={bottom}
          open={!editing && closedOn !== date}
          onClose={() => setClosedOn(date)}
          onCompactHeight={setSheetHeight}
        />
      </View>
    </SafeAreaListener>
  );
}
