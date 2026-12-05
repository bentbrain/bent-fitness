import { createFileRoute } from "@tanstack/react-router";
import { SettingsSkeleton } from "../components/skeletons";
import { SettingsScreen } from "../components/app";
export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [{ title: "Settings · Fitness · bent.build" }] }),
  pendingComponent: SettingsSkeleton,
  component: SettingsScreen,
});
