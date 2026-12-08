/**
 * The words the website's signed-out landing page and the iPhone app's
 * sign-in screen share: the headline, the line about assistants and what
 * each part of the app does.
 */

export const landingCopy = {
  headline: "Fitness has entered the chat",
  /** Shown where an assistant can connect. */
  aiOptional: "AI is optional. You can do all of it by hand in the app.",
} as const;

/** The parts of the app both screens describe. */
export type AppFeature = "week" | "workouts" | "food" | "progress";

/** What each part of the app does on the web and iPhone, in order. */
export const appFeatures: { id: AppFeature; name: string; text: string }[] = [
  {
    id: "week",
    name: "Week",
    text: "Your planned strength sessions, runs and rest days, with the next session ready to start.",
  },
  {
    id: "workouts",
    name: "Workouts",
    text: "Sets logged by reps, weight or time, a rest timer, form cues for each exercise and tutorial videos for catalogue exercises.",
  },
  {
    id: "food",
    name: "Food",
    text: "Daily calories and protein against your targets, optional carbs, fat and fibre, and one-tap saved meals.",
  },
  {
    id: "progress",
    name: "Progress",
    text: "Sessions by week, strength by exercise, completed runs and your bodyweight trend.",
  },
];
