import { useState } from "react";
import { View } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { completedActivity, mondayOf } from "@bent/fitness-contracts/domain";
import { dayKet } from "@bent/fitness-contracts/ket";
import { dayInfo, weekCopy } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Card, Stack } from "../../ui/Layout";
import { TabScreen } from "../../ui/TabScreen";
import { AppText } from "../../ui/Text";
import { DaySheet } from "./DaySheet";
import { chooseWeekDay, rotationNote } from "./logic";
import { useOpenDaySheet, useWeekNavigation } from "./navigation";
import { ReorganiseWeek } from "./ReorganiseWeek";
import { DateNav } from "../shared/DateNav";
import { WeekList } from "./WeekList";
import { WeekRings } from "./WeekRings";
import { useStartWorkout } from "./useStartWorkout";

/**
 * The week: its dates, the totals rings and one row per day, with the
 * selected day in a row above the tab bar. Choosing a day opens its plan
 * in a sheet. Closing the row hides it until a day is chosen or the date
 * changes.
 */
export function WeekScreen() {
  const { sync, date, setDate, settings, today } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const openSheet = useOpenDaySheet();
  const monday = mondayOf(date);
  const workout = useStartWorkout();
  const info = dayInfo(settings, completedActivity(sync.records), date, today);
  const [refreshing, setRefreshing] = useState(false);
  const [bottom, setBottom] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(96);
  const [closedOn, setClosedOn] = useState<string | null>(null);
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
            <Card className="gap-0 overflow-hidden p-0">
              <WeekList monday={monday} onChoose={chooseDay} />
              <View className="border-t border-border px-4 py-1">
                <ReorganiseWeek key={monday} monday={monday} />
              </View>
            </Card>
            <AppText textRole="footnote" tone="muted" className="px-1" testID="week-rotation">
              {rotationNote(settings)}{" "}
              <AppText
                textRole="footnote"
                weight="semibold"
                tone="default"
                accessibilityRole="link"
                accessibilityLabel="Edit repeating week"
                onPress={() => navigation.navigate("Schedule")}
                testID="week-schedule"
              >
                {weekCopy.edit}
              </AppText>
            </AppText>
          </Stack>
          {/* Room for the compact sheet, so the last day scrolls clear of it. */}
          <View
            // eslint-disable-next-line no-restricted-syntax -- the sheet's height is measured at runtime.
            style={{ height: sheetHeight }}
          />
        </TabScreen>
        <DaySheet
          day={date}
          workout={workout}
          bottom={bottom}
          open={closedOn !== date}
          onClose={() => setClosedOn(date)}
          onCompactHeight={setSheetHeight}
        />
      </View>
    </SafeAreaListener>
  );
}
