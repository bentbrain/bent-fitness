import { useState } from "react";
import { View } from "react-native";
import { SafeAreaListener } from "react-native-safe-area-context";
import { completedActivity, mondayOf } from "@bent/fitness-contracts/domain";
import { dayKet } from "@bent/fitness-contracts/ket";
import { dayInfo, weekCopy } from "@bent/fitness-contracts/week";
import { useConfiguredAccount } from "../../account/AccountProvider";
import { Card, Stack } from "../../ui/Layout";
import { haptic } from "../../ui/haptics";
import { TabScreen } from "../../ui/TabScreen";
import { AppText } from "../../ui/Text";
import { DaySheet } from "./DaySheet";
import { rotationNote } from "./logic";
import { useWeekNavigation } from "./navigation";
import { ReorganiseWeek } from "./ReorganiseWeek";
import { DateNav } from "../shared/DateNav";
import { WeekList } from "./WeekList";
import { WeekRings } from "./WeekRings";
import { useStartWorkout } from "./useStartWorkout";

/**
 * The week: its dates, the totals rings and one row per day, with the
 * selected day in a sheet above the tab bar. Closing the sheet hides it
 * until a day is chosen or the date changes.
 */
export function WeekScreen() {
  const { sync, date, settings, today } = useConfiguredAccount();
  const navigation = useWeekNavigation();
  const monday = mondayOf(date);
  const workout = useStartWorkout();
  const info = dayInfo(settings, completedActivity(sync.records), date, today);
  const [refreshing, setRefreshing] = useState(false);
  const [bottom, setBottom] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(96);
  const [closedOn, setClosedOn] = useState<string | null>(null);
  // A closed sheet opens again for another date.
  if (closedOn !== null && closedOn !== date) setClosedOn(null);
  // Choosing the selected day again shows its closed sheet.
  const showDay = () => {
    if (closedOn === null) return;
    haptic("selection");
    setClosedOn(null);
  };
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
              <WeekList monday={monday} onChooseSelected={showDay} />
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
