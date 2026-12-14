import { appContract } from "./app";
import type { Settings } from "./domain";
import { rankTemplates, setupDays } from "./templates";
import type { Experience, SetupProfile } from "./templates";

export const setupCopy = {
  title: "Set up your training",
  profile: "About you",
  goal: "Goal",
  goalPlaceholder: "Build strength consistently",
  units: "Display units",
  age: "Age · optional",
  experience: "Experience",
  days: "Days a week",
  equipment: "Equipment",
  gym: "I train at a gym",
  gymDescription: "Adds barbells, racks, cables and machines.",
  continue: "Continue",
  choose: {
    title: "How do you want to build your plan?",
    template: {
      title: "Start from a template",
      body: "Pick a plan for your experience, days and equipment.",
    },
    assistant: {
      title: "Plan with an assistant",
      body: "Claude, ChatGPT or another MCP client asks about your training and proposes a plan for you to review.",
    },
    manual: {
      title: "Build it myself",
      body: "Choose your training days and the exercises in each routine.",
    },
    note: "Your week stays empty until you choose a plan. You can change your days, routines and food targets any time.",
    back: "Edit your details",
  },
  templates: {
    title: "Choose a template",
    best: "Best match",
    use: "Use this plan",
    more: "Show all templates",
    none: "No template fits this equipment. Choose another way to build your plan.",
    /** When templates fit the equipment but Fitness can't save them yet. */
    later:
      "Templates for this equipment aren't available yet. Choose another way to build your plan.",
    back: "Choose another way",
  },
  build: {
    title: "Build your week",
    days: "Training days",
    routines: "Routines",
    rotation: "Strength days take turns through your routines.",
    addRoutine: "Add routine",
    removeRoutine: "Remove routine",
    addExercise: "Add exercise",
    removeExercise: (name: string) => `Remove ${name}`,
    full: (name: string, count: number) =>
      `${name} has ${count} exercises, the most a routine keeps.`,
    save: "Save my plan",
    back: "Choose another way",
  },
  assistant: "Set up with an assistant",
  assistantDescription:
    "Use an assistant you choose to plan around your goal, experience, schedule and equipment. Review its proposal in byo.fitness before it changes your plan.",
  sync: "Your profile needs to sync before your assistant can read it.",
  goalError: "Enter a goal of up to 160 characters.",
  ageError: "Enter an age from 16 to 120, or leave it blank.",
};

export const displayUnits: { value: Settings["units"]; label: string }[] = [
  { value: "kg", label: "Kilograms" },
  { value: "lb", label: "Pounds" },
];

export const experienceChoices: { value: Experience; label: string }[] = [
  { value: "new", label: "New" },
  { value: "returning", label: "Returning" },
  { value: "experienced", label: "Experienced" },
];

/** The day types the week builder cycles through, with their names. */
export const dayChoices: {
  value: Settings["schedule"][number];
  label: string;
}[] = [
  { value: "rest", label: "Rest" },
  { value: "strength", label: "Strength" },
  { value: "run", label: "Run" },
];

/**
 * What the template list says when it offers `profile` no template: that
 * templates for the equipment aren't available yet when they fit but need a
 * newer records contract than Fitness stores, or that none fit.
 */
export function noTemplatesText(profile: SetupProfile) {
  return rankTemplates(profile, appContract).length > 0
    ? setupCopy.templates.later
    : setupCopy.templates.none;
}

/** The details onboarding starts with. */
export function startingProfile(): SetupProfile {
  return {
    goal: "",
    units: "kg",
    age: null,
    experience: "new",
    days: 3,
    equipment: ["dumbbells", "adjustable-bench"],
  };
}

/**
 * The details a saved profile gives onboarding when its owner comes back to
 * choose another way to set up their plan. Days a week outside the choices
 * onboarding offers become the nearest one.
 */
export function savedProfile(settings: Settings): SetupProfile {
  const days = settings.daysPerWeek ?? 3;
  return {
    goal: settings.goal,
    units: settings.units,
    age: settings.age,
    experience: settings.experience ?? "new",
    days: Math.min(Math.max(days, setupDays[0]), setupDays.at(-1) ?? days),
    equipment: settings.availableEquipment ?? [],
  };
}

/** The age field's text as a profile age: null when blank, NaN when not a whole number. */
export function parseAge(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** The first problem with the details, or an empty string. */
export function profileError(profile: SetupProfile) {
  const goal = profile.goal.trim();
  if (!goal || goal.length > 160) return setupCopy.goalError;
  if (
    profile.age !== null &&
    !(Number.isInteger(profile.age) && profile.age >= 16 && profile.age <= 120)
  )
    return setupCopy.ageError;
  return "";
}

/** A plan in the words onboarding uses. */
export function planSummary(plan: Settings) {
  const strength = plan.schedule.filter((day) => day === "strength").length;
  const runs = plan.schedule.filter((day) => day === "run").length;
  const names = plan.routines.map((routine) => routine.name);
  return {
    strength:
      strength === 0
        ? "None"
        : `${strength} ${strength === 1 ? "day" : "days"} · ${
            names.length > 1
              ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} take turns`
              : (names[0] ?? "")
          }`,
    runs: runs === 0 ? "None" : `${runs} easy ${runs === 1 ? "run" : "runs"}`,
    session: plan.sessionMinutes ? `About ${plan.sessionMinutes} min` : null,
    food: `${plan.calories} kcal · ${plan.protein} g protein`,
    introduction:
      plan.introductionWeeks > 0
        ? `The first ${plan.introductionWeeks === 1 ? "week uses" : `${plan.introductionWeeks} weeks use`} up to two sets per exercise. Start light and learn the movements before increasing the load.`
        : "",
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

/** Shown before connecting an assistant or confirming Apple Health sync. */
export const assistantHealthAccess =
  "An AI assistant you connect with read access can see your entries, including Apple Health imports. It can read imported food names, nutrients and strength summaries. It can read each weigh-in's date and weight and each run's date, distance, duration and notes. If an import matches a run you already logged, the assistant can read your original note. The connector excludes heart rate, routes and other run details from Apple Health.";

/** The wording of assistant setup's steps, shared by the website and the iPhone app. */
export const assistantSetupCopy = {
  client: "AI assistant",
  connect: {
    title: "Connect byo.fitness",
    body: "Add the byo.fitness URL as a remote MCP connector. Sign in with your byo.fitness account and review the access requested before you approve it.",
    instructions: (client: string) => `Connector instructions for ${client}`,
    copy: "Copy connector URL",
    access: `Plan access lets the assistant read your planning profile, including any limitation notes you have shared with byo.fitness, and propose a plan. ${assistantHealthAccess} The company that runs the assistant handles what it reads under its own privacy policy.`,
  },
  conversation: {
    title: "Start the conversation",
    body: "Paste this prompt in your assistant after connecting. Share only the details you want your assistant to use.",
    prompt:
      "Help me set up my training in byo.fitness. Read my profile first. Ask me about my goal, experience, available days, session length, equipment and any movements I choose to avoid. Propose a repeating week and routines, and give me the link to review the plan in byo.fitness.",
    copy: "Copy setup prompt",
  },
  review: {
    title: "Review your plan",
    body: "Open the proposal after your assistant sends it. Your current plan stays in place until you accept a proposal.",
    /** For an account that has no plan yet. */
    empty:
      "Open the proposal after your assistant sends it. Your week stays empty until you accept a proposal.",
    action: "Review plan proposal",
    /** The iPhone app opens the proposal on the website. */
    website:
      "The proposal opens on the byo.fitness website. Sign in with the same byo.fitness account if asked.",
  },
  copied: "Copied.",
  copyFailed: "Select the text and copy it.",
  unavailable:
    "Assistant setup is currently unavailable. You can edit your profile and training week in Settings.",
  back: "Back to week",
  /** For an account that has no plan yet: back to choosing how to set one up. */
  choose: "Choose another way",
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
