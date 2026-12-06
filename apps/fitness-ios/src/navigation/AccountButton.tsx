import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { HeaderIconButton } from "../ui/Button";

/**
 * The account button at the right of each tab's header. It opens Settings
 * in the tab's own stack, so Back returns to the tab and the tab bar stays.
 */
export function AccountButton() {
  const navigation = useNavigation<NativeStackNavigationProp<{ Settings: undefined }>>();
  return (
    <HeaderIconButton
      icon="person.crop.circle"
      label="Settings"
      onPress={() => navigation.navigate("Settings")}
      testID="open-settings"
    />
  );
}
