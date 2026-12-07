/**
 * The landing page's example conversations: what a person tells their
 * assistant, what changes in Fitness and what the assistant replies. The
 * figures are synthetic and add up across each story.
 */
export type StoryKey = "food" | "plan" | "bodyweight" | "run" | "pace";

export type Story = {
  key: StoryKey;
  label: string;
  prompt: string;
  status: string;
  reply: string;
  /** What the illustration shows, for screen readers. */
  scene: string;
  /** The app screen stays as it is, so there's no change to replay. */
  unchanged?: true;
};

export const stories: Story[] = [
  {
    key: "food",
    label: "Breakfast",
    prompt:
      "Forgot breakfast. Had last week's overnight oats with whey and a medium banana.",
    status: "Food · added 2 meals",
    reply:
      "Logged both, an estimated 535 kcal and 35 g protein. You're at 1,010 kcal today, with 89 g of protein left.",
    scene:
      "Food screen after adding breakfast: 1,010 of 2,400 kcal and 71 of 160 g protein.",
  },
  {
    key: "plan",
    label: "Marathon plan",
    prompt: "I'm running the Tokyo Marathon in March. Can you build me a plan?",
    status: "Plan · proposal ready",
    reply:
      "I've drafted a 13-week plan with three runs and two strength sessions a week. Your long run peaks at 32 km before a two-week taper. Open Fitness on the web to review and accept it.",
    scene:
      "A proposed 13-week Tokyo Marathon plan, ready to review, with the long run building to 32 km.",
  },
  {
    key: "bodyweight",
    label: "Weigh-in",
    prompt: "78.4 this morning",
    status: "Bodyweight · weigh-in saved",
    reply:
      "Logged 78.4 kg. Your latest 7 weigh-ins average 78.8 kg, down 0.6 kg on the 7 before.",
    scene:
      "Bodyweight screen showing 78.4 kg today, with the latest 7 weigh-ins averaging 78.8 kg.",
  },
  {
    key: "run",
    label: "Lunch run",
    prompt: "Ran 8 km in 44 minutes at lunch.",
    status: "Week · run logged",
    reply:
      "Logged 8.0 km in 44:00 at 5:30 /km and marked Tuesday's easy run done. That's 2 of 4 sessions this week.",
    scene:
      "Week screen showing Tuesday's 8 km easy run done, 2 of 4 sessions complete.",
  },
  {
    key: "pace",
    label: "Pace check",
    prompt: "Am I running my easy runs too fast?",
    status: "Progress · 3 runs reviewed",
    reply:
      "Two of three were faster than your 6:10–6:40 /km target. Tuesday averaged 5:48 /km and Saturday 5:54 /km. Thursday was 6:24 /km, right in range.",
    scene:
      "Progress, Runs view: easy run pace at 5:54 per kilometre, 24 seconds faster since 26 November, above this week's runs on Tuesday, Thursday and Saturday.",
    unchanged: true,
  },
];

/**
 * The assistants the page names. Names only: their logos and brand colours
 * need each company's permission.
 */
export const assistants = ["Claude", "ChatGPT", "Grok"] as const;
export type Assistant = (typeof assistants)[number];
