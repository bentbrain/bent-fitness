# Use byo.fitness with an assistant

You can ask an assistant to look up a workout, log a meal or propose a training plan. byo.fitness uses the Model Context Protocol (MCP) to give your assistant the tools you approve.

[Connect](#connect-an-assistant) · [Permissions](#choose-what-to-share) · [Endpoints](#endpoints) · [Tools and prompt](#tools-and-prompt) · [Examples](#example-calls) · [Troubleshooting](#troubleshooting) · [byo.fitness user guide](user-guide.md)

## Connect an assistant

1. [Sign in to byo.fitness](https://fitness.bent.build) and finish [setting up your profile](user-guide.md#choose-your-first-plan). For help building your first plan, choose **Plan with an assistant**. If you already have a plan, open **Settings → Planning profile → Set up with an assistant**.
2. Choose your assistant and select **Copy connector URL**, or copy `https://fitness.bent.build/api/mcp`. Add it as a remote MCP connector in ChatGPT, Claude or another client that supports Streamable HTTP. Your workspace may require an administrator to add the connector.
3. Sign in with the same byo.fitness account. Review the requested permissions before approving. Ask "What can this byo.fitness connection do?" The assistant can check with `fitness_help`.
4. Try "Show me my next planned run this week" or "Find my last bench press session and show the sets." With permission to log food, try "Log one serving of my saved porridge for today and tell me how much protein I have left." Check the result in **Food**. If your assistant estimated the nutrition, you can edit the entry there.

For a training plan, choose **Copy setup prompt** in byo.fitness and paste it into the connected chat. Clients that support MCP prompts can use `set_up_training`. Share only the details you want the assistant to use. Ask for a preview of any sessions it would replace. Open the [proposal](https://fitness.bent.build/proposal), check the dates, changes and warnings, then choose **Accept plan** or **Dismiss**. A new proposal replaces the pending one.

**Only a training proposal waits for acceptance in byo.fitness.** Tools that log or remove entries, set targets or change run cues apply those changes when called.

## Choose what to share

| Scope             | What the assistant can do                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `fitness:read`    | Read food and targets, saved meals, weigh-ins, runs, scheduled training and completed workouts, including sets and notes.                |
| `fitness:write`   | Log food, save meals, record weight and runs, edit meals and remove entries. Use byo.fitness to record or correct strength workouts.     |
| `fitness:targets` | Change daily calorie and protein targets, choose whether to track carbs, fat and fibre, and set their targets.                           |
| `fitness:plan`    | Read your plan and planning profile, including injury and limitation notes, propose changes and set whether Apple Watch speaks run cues. |

With read access, an assistant can see imported food names, nutrients and strength summaries in your account. The iPhone handles Health access. An assistant can log a meal with calories and protein alone. Ask it to mark estimates and leave unknown carbs, fat or fibre out. If you enable **Save to Apple Health → Nutrition**, open or refresh the connected iPhone account to sync those meals.

Read access includes weigh-ins, runs and walks imported from Apple Health: each weigh-in's date and weight, each run's or walk's date, duration, distance and notes, and totals worked out from them. Walks are listed apart from runs and stay out of run totals. Assistants receive no heart rate, route or other workout details from Apple Health. The [privacy policy](https://fitness.bent.build/privacy) lists what a connection can read.

With write access alone, a connection can change only entries it created that nobody else has changed. If another source recorded your weight that day, byo.fitness keeps that value. To confirm a submission, open **Progress → Bodyweight** on the website or **Progress → Bodyweight → Weigh-ins** on iPhone and check the date. Use read and write access to change earlier entries, log saved meals by ID or link a run to a planned session.

Remove the byo.fitness connection in your assistant to disconnect. To change permissions, connect again and review the new request.

## Endpoints

Use `https://fitness.bent.build` as the base URL. All remote tools and prompts share one endpoint.

| Method and path                                     | Purpose                                                                                      |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `POST /api/mcp`                                     | Send MCP requests over stateless Streamable HTTP. Each request carries its own bearer token. |
| `OPTIONS /api/mcp`                                  | Check browser access before a request.                                                       |
| `GET /.well-known/oauth-protected-resource/api/mcp` | Discover the MCP resource, authorization server and advertised scopes.                       |
| `GET /.well-known/oauth-protected-resource`         | Read the same resource metadata at the site root.                                            |
| `GET /.well-known/oauth-authorization-server`       | Find the OAuth authorization, registration and token endpoints.                              |
| `GET /llms.txt`                                     | Read the [connection guide for assistants](https://fitness.bent.build/llms.txt).             |

Use OAuth with the full MCP URL as the resource. For scripts that need an API key, create one under [Manage account → API keys](https://fitness.bent.build/account/api-keys). **An account key created without scopes grants all four permissions.** Store it in your client's secret store, send it as `Authorization: Bearer <key>` and revoke it on the API keys page when finished. Keep keys out of chats and URLs. Browser sign-in cookies and Apple Health device keys don't grant MCP access.

A [browser agent](assistants.md#browser-agents) can also use the signed-in website's controls through WebMCP. Its `snapshot`, `query` and `act` tools belong to the open page.

## Tools and prompt

The access column uses the part after `fitness:` in each scope. "Any" means any one of the four permissions. The inputs column lists required top-level fields in the tool schema. A dash means the client can call the tool with `{}`. For full field types and optional filters, ask the connected client for `tools/list`. Use `prompts/list` for prompts when the server advertises them.

| Tool                          | Access      | Required inputs                      | What it does                                                                                                |
| ----------------------------- | ----------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `fitness_help`                | Any         | -                                    | Check permissions, schema version, guide URL and support for meal details and run links.                    |
| `fitness_get_day`             | read        | -                                    | Read a day or selected sections such as food, including totals and remaining targets.                       |
| `fitness_get_history`         | read        | `from`                               | Summarise food, weight and training by day for up to 62 days.                                               |
| `fitness_list_saved_meals`    | read        | -                                    | List saved meals with their nutrition, IDs and revisions.                                                   |
| `fitness_search_meals`        | read        | `query`                              | Find logged meals by name or search saved meals with `source: "saved"`.                                     |
| `fitness_search_workouts`     | read        | -                                    | Find completed strength workouts and optionally include matching sets.                                      |
| `fitness_list_schedule`       | read        | -                                    | Find sessions by date, type or status. Add plan access for routines and run steps.                          |
| `fitness_get_protein_summary` | read        | `from`                               | Count days at the current protein target and days without meals over up to 62 days.                         |
| `fitness_get_trends`          | read        | -                                    | Compare weight, intake and completed training over two to four weeks.                                       |
| `fitness_get_weekly_training` | read        | -                                    | Count planned, completed and matched sessions for up to four weeks.                                         |
| `fitness_review_runs`         | read + plan | -                                    | Compare matched runs with their target pace and flag fast easy runs.                                        |
| `fitness_add_meals`           | write       | `requestId`, `meals`                 | Log up to 30 items together. Read access adds totals and supports copying saved or logged meals.            |
| `fitness_update_meal`         | write       | `requestId`, `id`, `revision`        | Change a logged meal's name, nutrition or date.                                                             |
| `fitness_add_saved_meals`     | write       | `requestId`, `savedMeals`            | Save meals for reuse without logging them.                                                                  |
| `fitness_update_saved_meal`   | write       | `requestId`, `id`, `revision`        | Edit a saved meal for future use.                                                                           |
| `fitness_log_weight`          | write       | `requestId`, `weight`                | Submit a weigh-in in kg or lb. With read access this replaces the day's value.                              |
| `fitness_log_run`             | write       | `requestId`, `minutes`, `distanceKm` | Record a completed run today or earlier.                                                                    |
| `fitness_delete_entries`      | write       | `requestId`, `entries`               | Remove meals, saved meals, runs or weigh-ins by ID and revision.                                            |
| `fitness_undo_last_addition`  | write       | `requestId`                          | Remove this connection's last unchanged batch of meals, saved meals or a run.                               |
| `fitness_update_food_targets` | targets     | `requestId`                          | Set the daily targets or tracking options you supply.                                                       |
| `fitness_list_exercises`      | plan        | -                                    | Find catalogue exercises by name, muscle or available equipment.                                            |
| `fitness_get_training_plan`   | plan        | -                                    | Read the week, routines, dated sessions, equipment, profile, custom exercises and pending proposal.         |
| `fitness_propose_plan`        | plan        | `summary`                            | Supply the proposed changes. Use `dryRun: true` to preview or include a new `requestId` to save for review. |
| `fitness_get_plan_proposal`   | plan        | `id`                                 | Check proposal status and preview a pending plan.                                                           |
| `fitness_update_run_cues`     | plan        | `requestId`, `speakOnWatch`          | Switch spoken Apple Watch run cues on or off.                                                               |

| Prompt            | Access | What it does                                                                        |
| ----------------- | ------ | ----------------------------------------------------------------------------------- |
| `set_up_training` | plan   | Ask about goals, schedule, equipment and limitations, then draft a plan for review. |

## Example calls

These examples show the parameters for MCP `tools/call`. Dates use `YYYY-MM-DD` in your account timezone. Single-day tools default to today.

Check today's food without changing it.

```json
{ "name": "fitness_get_day", "arguments": { "view": "food-summary" } }
```

Find the latest bench press sets.

```json
{
  "name": "fitness_search_workouts",
  "arguments": { "exercise": "bench press", "includeSets": true, "limit": 1 }
}
```

This example **adds a meal**. Use your own values and a fresh unique `requestId` for each new change. Reuse that ID only to retry the same request on the same connection.

```json
{
  "name": "fitness_add_meals",
  "arguments": {
    "requestId": "example-breakfast-001",
    "meals": [{ "name": "Porridge", "calories": 280, "protein": 12 }]
  }
}
```

To correct an entry, use its current ID and revision. If it changed, read it again before deciding what to edit. See [targeted searches](assistants.md#targeted-reads), [serving sizes and undo](assistants.md#logging-a-saved-meal) and [plan proposals](assistants.md#plans-from-an-assistant) for more examples.

## Troubleshooting

| What you see                                   | What to check                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A tool is missing                              | Check `fitness_help` and refresh the tool list. Reconnect if the grant lacks the required permission. Some servers offer only a subset of scopes. |
| The assistant sees no plan                     | Finish setup in byo.fitness, wait for your profile to sync and confirm the assistant signed into the same account.                                |
| `401 invalid_token`                            | Sign in again or check the bearer key, verified email and OAuth resource URL.                                                                     |
| `403 insufficient_scope`                       | Approve a byo.fitness permission for this connection. Use a separate credential for [Apple Health imports](apple-health.md).                      |
| `405` or a browser error opening the connector | Add the URL in the MCP client. Tools use POST. Open [the connection guide](https://fitness.bent.build/llms.txt) to read it in a browser.          |
