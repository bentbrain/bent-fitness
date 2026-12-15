import type { IconName } from "./components/icons";

export type DocTopic = {
  slug: string;
  title: string;
  summary: string;
  icon: IconName;
};

// Only the directory is needed to identify public routes. The guides load on /docs.
export const docTopics: DocTopic[] = [
  {
    slug: "getting-started",
    title: "Choose your first plan",
    summary: "Set up your account, pick a template or build your own routine.",
    icon: "flag",
  },
  {
    slug: "week",
    title: "Change your week",
    summary: "Move a session, add a rest day or edit your repeating schedule.",
    icon: "week",
  },
  {
    slug: "exercises",
    title: "Find an exercise",
    summary: "Browse the exercise library and check how to do each movement.",
    icon: "search",
  },
  {
    slug: "workouts",
    title: "Record a strength workout",
    summary: "Log sets, use the rest timer and pick up where you left off.",
    icon: "exercises",
  },
  {
    slug: "runs",
    title: "Plan and record a run",
    summary:
      "Build intervals, set a pace range and log your time and distance.",
    icon: "run",
  },
  {
    slug: "food",
    title: "Log food",
    summary:
      "Track calories and protein, set targets and copy meals to another day.",
    icon: "food",
  },
  {
    slug: "progress",
    title: "Check progress and correct a result",
    summary: "Record weigh-ins, review trends and edit or share a workout.",
    icon: "progress",
  },
  {
    slug: "apple",
    title: "Use iPhone and Apple Watch",
    summary:
      "Sync nutrition, weigh-ins and workouts with Apple Health, set reminders and train with your Watch.",
    icon: "phone",
  },
  {
    slug: "account",
    title: "Manage your data",
    summary:
      "Sync between devices, export your records or delete your account.",
    icon: "lock",
  },
  {
    slug: "mcp",
    title: "Use byo.fitness with an assistant",
    summary:
      "Connect an assistant, choose permissions and explore MCP endpoints, tools and examples.",
    icon: "layers",
  },
];
