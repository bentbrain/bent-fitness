import { pageRoute, settingsRoute } from "../../navigation/options";
import { HealthSync } from "../health/HealthSync";
import { setupCopy } from "@bent/fitness-contracts/onboarding";
import { AboutScreen } from "./AboutScreen";
import { AssistantSetupScreen } from "./AssistantSetup";
import { EquipmentScreen } from "./EquipmentScreen";
import { PlanSettingsScreen } from "./PlanSettingsScreen";
import { ProfileScreen } from "./ProfileScreen";
import { RemindersScreen } from "./RemindersScreen";
import { SettingsScreen } from "./SettingsScreen";

/**
 * Settings and the screens it opens: profile, plan, assistant setup,
 * equipment, reminders, Apple Health and About. Each tab's stack holds them, so the account
 * button opens Settings over the tab it was tapped in.
 */
export const settingsScreens = {
  Settings: { screen: SettingsScreen, options: settingsRoute("Settings") },
  Profile: { screen: ProfileScreen, options: pageRoute("Profile and targets") },
  PlanSettings: { screen: PlanSettingsScreen, options: pageRoute("Repeating week") },
  AssistantSetup: { screen: AssistantSetupScreen, options: pageRoute(setupCopy.assistant) },
  Equipment: { screen: EquipmentScreen, options: pageRoute("Equipment and photos") },
  Reminders: { screen: RemindersScreen, options: pageRoute("Reminders") },
  HealthSync: { screen: HealthSync, options: pageRoute("Apple Health") },
  About: { screen: AboutScreen, options: pageRoute("About") },
};
