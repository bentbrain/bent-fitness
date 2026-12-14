/**
 * The words the website's signed-out landing page and the iPhone app's
 * sign-in screen share: the headline, the line about assistants and what
 * each part of the app does.
 */

export const landingCopy = {
  headline: "Your fitness,",
  secondLine: "in one place.",
  /**
   * The headline where an assistant can connect, in place of `headline`
   * and `secondLine`. Show `aiOptional` with it.
   */
  assistantHeadline: "Your fitness.",
  assistantSecondLine: "Bring your own AI.",
  /** Shown where an assistant can connect. */
  aiOptional: "Log directly in byo.fitness or connect an AI assistant to help.",
} as const;

/** The landing headline's two lines, by whether an assistant can connect. */
export function landingHeadline(assistant: boolean) {
  return assistant
    ? ([
        landingCopy.assistantHeadline,
        landingCopy.assistantSecondLine,
      ] as const)
    : ([landingCopy.headline, landingCopy.secondLine] as const);
}

/** The parts of the app both screens describe. */
export type AppFeature = "week" | "workouts" | "food" | "progress";

/** What each part of the app does on the web and iPhone, in order. */
export const appFeatures: { id: AppFeature; name: string; text: string }[] = [
  {
    id: "week",
    name: "Week",
    text: "Plan strength sessions, runs and rest days. Move sessions between weeks and save your changes together.",
  },
  {
    id: "workouts",
    name: "Workouts",
    text: "Log reps, weight or time. Follow form cues and time your rests between sets.",
  },
  {
    id: "food",
    name: "Food",
    text: "Log saved meals in one tap. See how close you are to your calorie and protein targets.",
  },
  {
    id: "progress",
    name: "Progress",
    text: "Review last week, compare lifts and runs over time and follow your bodyweight trend.",
  },
];
