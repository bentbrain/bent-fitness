import { Alert } from "react-native";
import { haptic } from "../../ui/haptics";

/** Asks before a change, with a destructive action button unless `destructive` is false. */
export function confirm(title: string, message: string, action: string, onConfirm: () => void, destructive = true) {
  haptic("warning");
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: destructive ? "destructive" : "default", onPress: onConfirm },
  ]);
}
