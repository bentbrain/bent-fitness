import {
  assistantEndpoint,
  publicEndpoint,
  planScopeEnabled,
  publicSignupEnabled,
  targetsScopeEnabled,
} from "./config";

import { chatGptSetup, claudeSetup } from "@bent/fitness-contracts/onboarding";

/**
 * `/llms.txt`: how an AI assistant connects to Fitness and, when sign-in
 * grants plan access, sets up the person's training. For an assistant
 * someone sent the website to. Permissions appear as sign-in can grant
 * them, following FITNESS_PLAN_SCOPE and FITNESS_TARGETS_SCOPE.
 */
/** How a browser agent uses the app's own controls, which needs no connection. */
const inTheBrowser = `
## In the browser

While the person is signed in, byo.fitness registers \`snapshot\`, \`query\` and \`act\` tools through WebMCP for an agent built into their browser. A step names a control by its label. When a label's words also appear in another label, put the control's region first: \`Main navigation > Week\`, \`Page sections > Strength\` or \`App header > Settings\`. Controls the app marks for approval, such as removing an entry, resetting a week or exporting the account's data, wait for the person to choose Allow in the app. The person chooses equipment photos to upload.
`;

export function assistantGuide({
  resource = assistantEndpoint(),
  planning = planScopeEnabled(),
  targets = targetsScopeEnabled(),
}: {
  resource?: string | null;
  planning?: boolean;
  targets?: boolean;
} = {}) {
  const title = `# byo.fitness

> byo.fitness is a private tracker for strength training, runs, food and bodyweight.`;
  if (!resource)
    return `${title}

## Connecting

This byo.fitness server's assistant connection isn't configured, so assistants can't connect to it. Ask the person to contact the app owner.
${inTheBrowser}`;
  const intro = `${title} ${
    planning
      ? "A person can set it up with their own AI assistant: the assistant connects to byo.fitness, asks about their goals, time, equipment and injuries, and proposes a training plan. The plan changes only when the person accepts it in byo.fitness."
      : "A person can connect their own AI assistant to log food, bodyweight and runs and to read their training."
  }
`;
  const origin = new URL(resource).origin;
  const chatApps = !publicEndpoint(resource)
    ? "This server isn't on a public domain name, so hosted chat apps such as ChatGPT and Claude may not reach it directly. Connect an assistant running on the same computer or network."
    : `In a chat app, the person adds it as a custom connector, then signs in to byo.fitness and approves access. Custom connectors depend on the app, plan and workspace: see the instructions for ChatGPT (${chatGptSetup}) and Claude (${claudeSetup}). In a team or enterprise workspace, an admin may need to add the connector first. Walk the person through it and wait until they've connected. If their chat app can't add a custom connector, a desktop or command-line assistant that supports remote MCP servers can.`;
  const setup = planning
    ? `
## Setting up training

1. Check the connection lists the \`fitness_propose_plan\` tool. If it doesn't, the person didn't approve plan access: they remove the byo.fitness connection, connect again, approve plan access (\`fitness:plan\`), and you check the tool list again.
2. Start the \`set_up_training\` prompt, or follow the same steps:
   - Call \`fitness_get_training_plan\`. If \`plan\` is \`null\`, the person hasn't set up byo.fitness yet: ask them to open ${origin}, enter their details, choose **Plan with an assistant**, **Start from a template** or **Build it myself**, and tell you once it has saved. Then call it again. A plan with no routines and rest on every day hasn't been chosen yet, so propose the whole repeating week and its routines.
   - Ask, one or two questions at a time, about their goal, training experience, the days a week and minutes a session they have, the equipment they can use, including dumbbell weights, and any injuries or movements to avoid. The plan's \`profile\` holds the details they already gave byo.fitness, such as \`daysPerWeek\` from onboarding: confirm those rather than asking again.
   - Call \`fitness_list_exercises\` with their \`availableEquipment\` and build a plan from exercises that suit their answers. Search it by name before writing any exercise, and use the catalogue id when the catalogue has the exercise they want. Catalogue exercises come with written steps and a tutorial video, and some with pictures.
   - When no catalogue exercise fits, or they want their own version of one, and \`fitness_get_training_plan\` returns \`customExercisesSaved: true\`, write a custom exercise in the proposal's \`customExercises\`, with its equipment, load type, movement pattern, muscles, starting prescription, setup, steps and what to watch for. Set its \`movement\` to a code from \`customMovements\` in \`fitness_list_exercises\` when one fits. byo.fitness shows it as written by their assistant, with a link to search for a demonstration. Tell them which exercises you wrote.
   - To add runs or strength sessions alongside the current plan on specific dates, check that the training plan returns \`additionalSessionsSaved: true\`. Use \`additionalSessions\` and omit \`schedule\` and \`routines\`. Each strength session includes its own routine and exercises.
   - To change one day's run, check \`additionalSessions\` in \`fitness_get_training_plan\`. \`datedRuns\` changes the date's regular session only. When the run was added to the date, take it off with \`sessionChanges\`, its \`id\` and \`remove: true\`, and add the new run to the same date with \`additionalSessions\`, so the date keeps one run. When the steps stay the same, copy the removed run's \`repeats\` into the new run.
   - When they want Apple Watch to stay silent during runs, or to speak again, and the training plan returns \`runCuesSaved: true\`, call \`fitness_update_run_cues\` with \`speakOnWatch\`. With it off, Apple Watch only taps, and iPhone speaks each cue through its current audio output while it is in reach.
   - Check the sessions, replacements and warnings with \`fitness_propose_plan\` and \`dryRun: true\`. Show them the plan, what each dated run replaces, the sessions that stay beside it and every warning. When they're happy with it, call \`fitness_propose_plan\` and give them the review link it returns, ${origin}/proposal, where they accept or dismiss it.
`
    : "";
  const permissions = [
    "- `fitness:read`: read a day or up to 62 days of history, with meals, saved meals, bodyweight, runs, planned training and workouts. Weigh-ins, runs and walks include those imported from Apple Health, with their dates, weights, durations, distances and notes. Read access also includes imported nutrition and strength summaries.",
    "- `fitness:write`: log, change and remove meals and saved meals, record, replace and remove weigh-ins, log and remove runs, and remove walks. With write access alone, a connection changes only the entries it created and nobody has changed since, and submits weigh-ins without replacing other sources' values, so check byo.fitness after changing a weigh-in. If byo.fitness still shows the earlier weight, the person changes it in byo.fitness or reconnects with read and write access. Its weigh-in receipts carry no ID, so the person removes those weigh-ins in byo.fitness.",
    ...(targets
      ? [
          "- `fitness:targets`: change daily calorie and protein targets and the nutrients they track.",
        ]
      : []),
    ...(planning
      ? [
          "- `fitness:plan`: read the training plan, with the run steps and routines of planned sessions, propose new plans for the person to accept, and choose whether Apple Watch speaks run cues.",
        ]
      : []),
  ];
  return `${intro}
## Connecting

1. The person needs a byo.fitness account. ${publicSignupEnabled() ? "Create an account or sign in" : "Sign in with an invited account"} at ${origin}.
2. Connect to the byo.fitness MCP server at \`${resource}\`. It uses Streamable HTTP and OAuth sign-in.
   - ${chatApps}
   - In Claude Code, run \`claude mcp add --transport http fitness ${resource}\`, then sign in through \`/mcp\`.
   - Other MCP clients add a remote Streamable HTTP server with that URL and open the byo.fitness sign-in when asked.
   - Clients that can't sign in send a byo.fitness API key as \`Authorization: Bearer <key>\`. The person creates one under Manage account → API keys, at ${origin}/account/api-keys. A key created there has full access: it reads, logs and changes entries, changes food targets and proposes training plans.
${setup}
## What a connection can do

The person approves what a connection can do, and the tools it lists follow that:

${permissions.join("\n")}

## Common assistant tasks

- \`fitness_get_day\` can return meal names and nutrition with the food-summary view. Its totals include imported Apple Health quantities in food.appleHealth. Keep unknown nutrients absent. Estimate tracked nutrients from portions and ingredients and label estimates.
- Use a saved or logged meal ID to copy its nutrition into a new entry. Similar search returns candidates for saved meals.
- Use weekly training for planned and completed sessions, trends for recorded weight and intake, and, with read and plan access, weekly run review for pace comparisons.
- Undo can remove the latest unchanged addition batch from the same connection.
- With read access, a logged run can link to its planned run when \`fitness_help\` reports \`runLinksSaved: true\`.

Strength workouts are recorded in the byo.fitness app.
${inTheBrowser}`;
}
