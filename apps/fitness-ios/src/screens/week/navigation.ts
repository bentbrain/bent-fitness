import { useCallback } from "react";
import { useTabNavigation } from "../../navigation/hooks";
import { haptic } from "../../ui/haptics";

/** Navigation from a Week tab screen: this stack, the other tabs and the root sheets. */
export const useWeekNavigation = () => useTabNavigation<"WeekTab">();

/**
 * Opens the selected day's plan in its sheet with the selection haptic.
 * While the sheet is open it stays the one sheet, showing the selected day.
 */
export function useOpenDaySheet() {
  const navigation = useWeekNavigation();
  return useCallback(() => {
    haptic("selection");
    navigation.navigate("WeekDay");
  }, [navigation]);
}
