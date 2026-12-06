import { defaultSettings, localDate, settingsSchema } from "./domain";
import type { Settings } from "./domain";

export const setupCopy = {
  title: "Set up your training week",
  profile: "Your profile",
  goal: "Goal",
  units: "Display units",
  starter: "Starter plan",
  starterDescription:
    "Start with a beginner dumbbell plan. You can change your training days, routines and food targets any time.",
  save: "Set up my plan",
  assistant: "Set up with an assistant",
  assistantDescription:
    "Use an assistant you choose to plan around your goal, experience, schedule and equipment. Review its proposal in Fitness before it changes your plan.",
  sync: "Your profile needs to sync before your assistant can read it.",
  goalError: "Enter a goal of up to 160 characters.",
};

export const displayUnits: { value: Settings["units"]; label: string }[] = [
  { value: "kg", label: "Kilograms" },
  { value: "lb", label: "Pounds" },
];

/** Build a first plan from the person's profile and their device timezone. */
export function firstPlan(
  timezone: string,
  goal: string,
  units: Settings["units"],
) {
  const parsed = settingsSchema.shape.goal.safeParse(goal.trim());
  if (!parsed.success) return null;
  return {
    ...defaultSettings(localDate(timezone), timezone),
    goal: parsed.data,
    units,
  };
}

/** The starting plan in the words onboarding uses. */
export function planSummary(plan: Settings) {
  const strength = plan.schedule.filter((day) => day === "strength").length;
  const runs = plan.schedule.filter((day) => day === "run").length;
  return {
    strength: `${strength} days · ${plan.routines.map((routine) => routine.name).join(" and ")} take turns`,
    runs: `${runs} easy runs`,
    food: `${plan.calories} kcal · ${plan.protein} g protein`,
    introduction: `The first ${plan.introductionWeeks} weeks use up to two sets per exercise. Start light and learn the movements before increasing the load.`,
  };
}

/** Help pages for adding a remote MCP connector in each chat app. */
export const claudeSetup =
  "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp";
export const chatGptSetup =
  "https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt";

export type AssistantClient = "claude" | "chatgpt" | "other";

/** The assistants assistant setup offers, in the order both apps show them. */
export const assistantClients: {
  value: AssistantClient;
  label: string;
  instructions: string | null;
}[] = [
  { value: "claude", label: "Claude", instructions: claudeSetup },
  { value: "chatgpt", label: "ChatGPT", instructions: chatGptSetup },
  { value: "other", label: "Other MCP client", instructions: null },
];

/** The wording of assistant setup's steps, shared by the website and the iPhone app. */
export const assistantSetupCopy = {
  client: "AI assistant",
  connect: {
    title: "Connect Fitness",
    body: "Add the Fitness URL as a remote MCP connector. Sign in with your Fitness account and review the access requested before you approve it.",
    instructions: (client: string) => `Connector instructions for ${client}`,
    copy: "Copy connector URL",
    access:
      "Plan access lets the assistant read your planning profile, including any limitation notes you have shared with Fitness, and propose a plan.",
  },
  conversation: {
    title: "Start the conversation",
    body: "Paste this prompt in your assistant after connecting. Share only the details you want your assistant to use.",
    prompt:
      "Help me set up my training in Fitness. Read my profile first. Ask me about my goal, experience, available days, session length, equipment and any movements I choose to avoid. Propose a repeating week and routines, and give me the link to review the plan in Fitness.",
    copy: "Copy setup prompt",
  },
  review: {
    title: "Review your plan",
    body: "Open the proposal after your assistant sends it. Your current plan stays in place until you accept a proposal.",
    action: "Review plan proposal",
    /** The iPhone app opens the proposal on the website. */
    website:
      "The proposal opens on the Fitness website. Sign in with the same Fitness account if asked.",
  },
  copied: "Copied.",
  copyFailed: "Select the text and copy it.",
  unavailable:
    "Assistant setup is currently unavailable. You can edit your profile and training week in Settings.",
  back: "Back to week",
};

/**
 * The connector URL assistants add: an HTTPS address of the Fitness MCP
 * endpoint with nothing else in it. Anything else means assistant setup is
 * unavailable.
 */
export function assistantConnector(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.pathname === "/api/mcp" &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      url.href === value
      ? value
      : null;
  } catch {
    return null;
  }
}
