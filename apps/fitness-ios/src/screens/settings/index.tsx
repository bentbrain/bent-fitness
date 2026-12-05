import { pageRoute, settingsRoute } from "../../navigation/options";
import { HealthSync } from "../health/HealthSync";
import { AboutScreen } from "./AboutScreen";
import { EquipmentScreen } from "./EquipmentScreen";
import { PlanSettingsScreen } from "./PlanSettingsScreen";
import { ProfileScreen } from "./ProfileScreen";
import { RemindersScreen } from "./RemindersScreen";
import { SettingsScreen } from "./SettingsScreen";

/**
 * Settings and the screens it opens: profile, plan, equipment, reminders,
 * Apple Health and About. Each tab's stack holds them, so the account
 * button opens Settings over the tab it was tapped in.
 */
export const settingsScreens = {
  Settings: { screen: SettingsScreen, options: settingsRoute("Settings") },
  Profile: { screen: ProfileScreen, options: pageRoute("Profile and targets") },
  PlanSettings: { screen: PlanSettingsScreen, options: pageRoute("Repeating week") },
  Equipment: { screen: EquipmentScreen, options: pageRoute("Equipment and photos") },
  Reminders: { screen: RemindersScreen, options: pageRoute("Reminders") },
  HealthSync: { screen: HealthSync, options: pageRoute("Apple Health") },
  About: { screen: AboutScreen, options: pageRoute("About") },
};
