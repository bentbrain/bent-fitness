# Fitness

Plan strength sessions and runs, log workouts with a rest timer, and track food and bodyweight. Sign in at [fitness.bent.build](https://fitness.bent.build). The same account works in [bent Fitness](../fitness-ios/README.md), the iPhone app.

<img src="../www/assets/screenshots/fitness-desktop.webp" width="720" alt="Fitness week view on desktop with two completed sessions, today's Strength B workout, weekly totals and the exercise list.">

## What it does

Ket, the blue kettlebell, changes expression as you work out.

- **Week.** A repeating week of strength sessions, runs and rest days. Your week stays empty until you choose a plan: start from a template that fits your experience, days and equipment, including bodyweight templates that need no equipment, build your own week, or accept a plan an assistant proposes. Drag sessions to other days, or reset the week to the repeating plan. Days with a started or recorded session stay as they are.
- **Workouts.** Log each set with weight, reps or seconds and reps in reserve. Rest and session timers keep running across reloads. Once every set reaches the top of its range on each side, at the same load, with control and two or more reps in reserve, Fitness suggests the next step: the next dumbbell or kettlebell size you have, a set increment on a barbell, machine or cable, a stronger band, or a harder variation for timed exercises. Suggestions and Last time prefer the latest session that recorded the exercise the same way: reps or seconds, each side or not, and the same load type.
- **Exercises.** The catalogue has 48 exercises for dumbbells, barbells, machines, cables and bodyweight. 16 of them need only the floor, and the wall sit, incline push-up and single-leg calf raise need a wall, chair or counter to lean on or hold. Each has setup steps, form cues and a YouTube tutorial, and 18 have a six-panel AI-generated illustration based on the video, so watch the video before trying a new movement. If a picture looks wrong, Report a problem with this illustration, under it, sends the app owner a reason and an optional note, and the owner checks reported pictures against their videos. When the catalogue has nothing that fits, an assistant can propose an exercise written for your account, using equipment such as a kettlebell or band. It shows as "Written by your assistant", with written steps and a link to find a demonstration on YouTube. When the catalogue adds the same exercise, recorded the same way, its page can offer to switch your routines and planned sessions to the catalogue entry, and earlier results recorded the same way count toward it. The 15 floor exercises added in records contract 15 make no such offer, because their names also describe variations that move differently. [docs/assistants.md](docs/assistants.md#custom-exercises) lists the conditions.
- **Food.** Calories and protein against your targets, plus carbs, fat and fibre if you track them. Saved meals log in one tap.
- **Progress.** Sessions per week as a Monday-to-Sunday grid that shows each session as done, planned or not recorded, key lifts, runs and a bodyweight trend. History lists every session, where you correct, remove or restore past workouts. Share a run or workout from History as an image card with the details you choose, then copy, download or share it. The iPhone app adds route maps and Flyover, since the run's GPS route stays on the iPhone.
- **Assistants.** ChatGPT, Claude and other MCP clients can log food, weigh-ins and runs, change targets, and propose a training plan for you to accept.
- **Apple Health.** The iPhone app imports weigh-ins and runs. An Apple Shortcut can send weigh-ins.

Settings → Export downloads your settings, entries, workout history, corrections, plan proposals, illustration reports and equipment photos as one JSON file. Let changes finish saving first, and store the file privately. When Fitness has been updated since the page loaded, the export asks you to reload the page first. If a save conflicts with another device, export the pending changes before choosing the cloud version, which replaces them.

## Development

Use Node 24 and Bun 1.4.4. You need a Clerk development application and a Neon development database. Link the `fitness` Vercel project and pull its development environment into `apps/fitness/.env.local`, then:

```sh
bun install --frozen-lockfile
cd apps/fitness
bun run db:migrate
bun run dev
```

[`.env.example`](.env.example) lists every setting. Invitation-only access uses `FITNESS_ALLOWED_EMAILS` to match each account's verified primary email. With `FITNESS_PUBLIC_SIGNUP=enabled`, any Clerk account with a verified primary email can use Fitness. Keep development and production databases and Clerk applications separate.

Shared schemas, domain rules and exercise guides live in `@bent/fitness-contracts`, which the iPhone app also uses. Every control is a [UI SDK](https://ui-sdk.dev) part, from the `@bent/ui/sdk/*` entries or `@ui-sdk/react`, so browser agents can see and use it. `bun run lint` refuses raw `button`, `input`, `select`, `textarea`, `details`, `summary`, `dialog`, `progress` and `meter` elements and Base UI or Radix imports under `src`, and names the part to use instead. `e2e/agent.spec.ts` checks that every control on each screen is named and that an agent's step reaches it by its name, or by its region and name, such as `Main navigation > Week`. Give a new control a name whose words don't appear in another control's name on the same screen, or put it in a named `PageRegion`. Any user-visible change needs the matching change in the iPhone app; see `.agents/skills/fitness-platform-parity`.

## iPhone beta

Open [the iPhone beta page](https://fitness.bent.build/beta) when enrollment is open. Create a Fitness account or sign in, then open the TestFlight invitation on your iPhone. Install bent Fitness and sign in with the same account.

For a self-service beta, set the Clerk application to [Open access](https://clerk.com/docs/guides/secure/restricting-access) and require email verification. In the Fitness environment, set `FITNESS_PUBLIC_SIGNUP=enabled` and set `FITNESS_TESTFLIGHT_URL` to the [public link for an external TestFlight group](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/) with an approved build. Qualify a fresh signup, email verification, Apple enrollment and same-account iPhone sign-in before sharing the beta page.

## Delete your account

In Settings, choose **Delete account**, then confirm on the Fitness website. Fitness deletes your sign-in and the account's stored data. When Fitness has been updated since the page loaded, it asks you to reload the page and deletes nothing until you confirm again. Export anything you want to keep first, and sign out of the iPhone app and clear Fitness site data in other browsers to remove their offline copies.

Apply `schema.sql` and set the production Vercel `CRON_SECRET` before releasing account deletion. If Clerk or the photo bucket is temporarily unavailable, Fitness keeps the deletion request and retries it daily. In Clerk's **User & authentication → User model**, turn off Clerk's built-in **Allow users to delete their accounts** option so deletion goes through Fitness. Qualify the flow with a fresh disposable account, including reverification for each enabled sign-in method. Check that the saved records and Clerk sign-in were removed.

## Equipment photos

Fitness keeps each photo's name, type and account in Postgres and its bytes in a private Cloudflare R2 bucket, reached through R2's S3-compatible API. Object keys are SHA-256 digests of the account, the photo ID and a random value, so they name neither. Set these in the Vercel `fitness` project and in `.env.local`:

- `FITNESS_R2_ACCOUNT_ID`: the Cloudflare account ID, 32 hexadecimal characters.
- `FITNESS_R2_ACCESS_KEY_ID` and `FITNESS_R2_SECRET_ACCESS_KEY`: an R2 API token with Object Read & Write on that bucket only.
- `FITNESS_PHOTOS_BUCKET`: the bucket's name. Keep public access and custom domains off.

While any of them is unset or malformed, uploads and reads of photos stored in the bucket answer `503` with "Equipment photos are unavailable right now. Try again later.", and so does an export of an account with photos there. Listing and removing photos, records, sync, exports of other accounts, account deletion and `/api/contract` work as usual. Photos saved before the bucket keep their bytes in `fitness_photos.bytes`, and Fitness reads them from there until they move.

An upload reserves a new object in `fitness_pending_photo_deletions` for one hour, writes it, then names it in the photo's row and ends the reservation in one transaction. Only that upload can name the object, and only while its reservation stands. The write is presigned as of the reservation and valid for 10 minutes, so R2 refuses one that starts later. When any statement removes a row that names an object, or changes its key, a trigger queues the object in the same transaction. Each queued object names the bucket that holds it, and Fitness removes it only from that bucket, once the change commits; the daily account deletion job removes those left behind, waiting until a reservation's hour ends. An object queued in a bucket other than the configured one stays queued, and the job logs `fitness.photos.queued_elsewhere` with their count, until Fitness runs with that bucket's settings again. Cleanup never removes an entry in `fitness_pending_photo_deletions` whose `location` is empty; set it to the bucket that holds the object, in the form `fitness_photo_bucket` records. Account deletion revokes the account's reservations, removes its objects and reports the deletion pending until none remain, retrying daily as it does for the Clerk sign-in. Erasure from a release before the photo bucket can't finish while the account has objects queued, so it asks the person to try again, and the deletion request stays pending until the objects are gone. An export reads the account's photos from the bucket before it starts, so it answers `503` rather than stopping part way. If the bucket refuses or times out an upload, the upload answers `503` too.

`fitness_photo_bucket` records the bucket that holds the first photo an upload or move stores, in the transaction that saves the photo's row. Uploads and moves with any other bucket are refused, so a photo row never names an object where reads can't find it, and reads and exports of photos in the bucket answer `503`. Photos saved in Postgres stay readable. Keep that bucket for as long as the database holds photos. The provider checks upload a photo, so give them a development bucket and a development database; their cleanup removes the photos' objects and stops when it can't.

### Moving photos to the bucket

Release in this order:

1. Create the bucket and its API token, and set the four variables for the `fitness` project's production environment.
2. Run **Deploy Fitness Database** with `operation` set to `migrate`. `schema.sql` adds `object_key`, lets `bytes` be null, checks that each row has one of the two, and adds the removal queue and its trigger. The live website keeps saving and reading photos with their bytes.
3. If the runtime role doesn't own the tables, grant it `SELECT`, `INSERT` and `DELETE` on `fitness_photos`, `SELECT`, `INSERT`, `UPDATE` and `DELETE` on `fitness_pending_photo_deletions`, and `SELECT` and `INSERT` on `fitness_photo_bucket`, as [the runtime grants](#checks-and-release) list. `/api/contract` answers `503` until it has them, so the next step's qualification waits for them.
4. Run or resume **Deploy Vercel** for Fitness. New uploads go to the bucket.
5. From `apps/fitness`, with `DATABASE_URL` set to the production database owner connection, `FITNESS_DATABASE_SCHEMA` if production uses one, and the four variables, run `bun run photos:move`. It prints how many photos are in Postgres and in the bucket and changes nothing; it doesn't check the bucket settings. Then run `bun run photos:move --apply`. Each photo is copied, read back and checked before its row names the object and clears `bytes`, one photo at a time. It prints counts only and exits 1 when a photo failed; run it again to carry on, until it reports no photos left in Postgres.

Deployments from before step 4 read only `bytes`, so once photos are in the bucket, release forward rather than rolling back to one.

## Connect an assistant

On your first visit, enter your goal, age, experience, days a week, equipment and units, then choose how to build your plan:

- **Start from a template** lists plans for your details, best match first. Templates built around equipment you have come before the bodyweight templates, which need no equipment. Within each group, experience counts most, then the number of training days. From age 50, **Gentle start** or **Bodyweight start** ranks first in its group and every template starts with at least three lighter weeks.
- **Plan with an assistant** saves your details with an empty week and opens assistant setup. Pick an MCP client, connect Fitness, and paste the setup prompt. The assistant interviews you about your training and proposes a plan. Open the proposal in Fitness to review and accept it. **Choose another way** returns to the three choices.
- **Build it myself** sets each day to rest, strength or a run and adds catalogue exercises for your equipment to up to three routines.

Your week stays empty until you choose a plan. **Set up with an assistant** is also in Settings.

Add `https://fitness.bent.build/api/mcp` as a custom connector in ChatGPT or Claude, then sign in and approve access. Scripts can use an API key from Manage account → API keys, sent as `Authorization: Bearer <key>`.

Or send the assistant to `https://fitness.bent.build/llms.txt`, which explains how to connect and set up training.

## Reference

- [docs/design.md](docs/design.md): the Chalk & Volt palette, light and dark mode, type and spacing scales, and which components to use. The iPhone app shares it.
- [docs/assistants.md](docs/assistants.md): the MCP server, scopes, Clerk setup, plan proposals and browser agents.
- [docs/app-api.md](docs/app-api.md): `/api/app`, which the iPhone app uses.
- [docs/apple-health.md](docs/apple-health.md): Health import, device keys, enrolling iPhones and the Apple Shortcut.
- [guide-sources/README.md](guide-sources/README.md): adding a catalogue exercise's guide, illustration and source record. Give its entry in `packages/fitness-contracts/src/catalogue.ts` the `aliases` it goes by, so an assistant-written exercise under one of those names can match it.
- `/privacy` is the iPhone app's privacy policy and works without signing in.

## Checks and release

```sh
bun run lint
bun run typecheck
bun run test
bun run build
bun run knip
bun run test:browser
```

Run tests from `apps/fitness` with Bun 1.4.4 first on `PATH`; an older Bun stops the run. `test`, `test:integration` and `fixtures:wire` stop after 15 minutes; `FITNESS_TEST_DEADLINE_MS` changes the limit in milliseconds. `bun run test:integration` runs the Postgres tests against `FITNESS_TEST_DATABASE_URL`, a disposable database whose user can create schemas and roles. `bun run fixtures:wire` rewrites the iPhone sync reply fixtures after an intended change, and needs the same database variable. `bun run test:browser` starts the website on port 3025, or on `FITNESS_TEST_PORT` when it's set (any port but 3026, which the configured server uses), and reuses a server already running there outside CI.

When Fitness inputs change on `main`, the enabled **Deploy Vercel** workflow stages the website after **Quality** passes and promotes it after runtime checks pass. Those checks cover the home page, `/api/contract`, the OAuth issuer, the production iPhone OAuth client and an unlisted client, and access controls on `/api/export` and `/api/app/illustration-reports`. The production issuer and client must match `FITNESS_OAUTH_ISSUER` and `FITNESS_OAUTH_CLIENT_ID` in EAS. See the [repository release instructions](../../README.md#releases).

Exercise guide pictures are served from the asset bucket at `https://assets.bent.build/fitness/exercise-guides/`. When a change adds pictures to `public/exercise-guides/manifest.json`, upload them with `bun scripts/guide-pictures.ts upload` before merging. Deploy Vercel promotes Fitness only once the staged deployment and the bucket serve every picture the manifest lists. Release the iPhone app after the website. [guide-sources/README.md](guide-sources/README.md#guide-pictures) has the steps.

For a schema change, run **Deploy Fitness Database** on `main` with `operation` set to `migrate` and the full qualified commit SHA. The workflow proves the live site reads the database and schema it will migrate, then applies `schema.sql` in one transaction. Run or resume **Deploy Vercel** for Fitness after the migration so it can qualify the staged website.

Fitness keeps a receipt for each save, so a repeated request never applies twice. A record save's receipt holds its status, the revision it saved and whether it removed the record, and a repeat answers with the record as Fitness has it now. An assistant request's receipt answers a repeat with its result for 30 days, and a plan proposal's at any time. A later repeat fails without changing anything. Each record save from the website or iPhone app, and each new assistant request, compacts up to 20 of the account's eligible receipts: record save receipts from earlier releases, which hold a copy of the record, at any age, and assistant results past 30 days. A compacted assistant receipt keeps its request ID and fingerprint, with the connection's newest addition batch for undo. Apply `schema.sql` before releasing, since `/api/contract` answers `503` until the receipt indexes exist. To compact every account's receipts, run `bun run receipts:compact` with the production `DATABASE_URL` to print counts, then run it again with `--apply`. It compacts in batches of 200, each under the account's lock, so you can stop it and run it again.

Configure `fitness-database-production` with `main` as the allowed deployment branch and a required reviewer. Store the production database owner connection as the environment secret `FITNESS_DATABASE_OWNER_URL`. Set the environment variable `FITNESS_DATABASE_SCHEMA` to the schema production uses if it differs from `public`. The owner role needs ownership of Fitness's tables and contract objects, with `USAGE` and `CREATE` on the schema and the read, write, trigger and function execution privileges needed by the migration and raise.

A runtime role that doesn't own the tables needs `USAGE` on the Fitness schema and these grants for website qualification. Run them as the table owner with the Fitness schema on the search path. Replace `fitness_runtime` with the role in the runtime `DATABASE_URL`.

```sql
GRANT SELECT, UPDATE (singleton) ON fitness_records_contract TO fitness_runtime;
GRANT SELECT, INSERT, UPDATE ON fitness_accounts, fitness_health_samples,
  fitness_illustration_reports TO fitness_runtime;
GRANT SELECT ON fitness_account_deletions, fitness_pending_clerk_deletions TO fitness_runtime;
GRANT SELECT, INSERT, DELETE ON fitness_photos TO fitness_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON fitness_records, fitness_operations,
  fitness_plan_proposals, fitness_run_details,
  fitness_pending_photo_deletions TO fitness_runtime;
GRANT SELECT, INSERT ON fitness_photo_bucket TO fitness_runtime;
```

Reads lock the stored contract `FOR SHARE`, which needs `UPDATE` on its `singleton` column. Leave out other `UPDATE` grants on `fitness_records_contract` so the website can't change the stored contract. Uploads add photo rows and reserve their objects in `fitness_pending_photo_deletions`, removing a photo deletes its row, and uploads record the bucket in `fitness_photo_bucket`. `bun run photos:move` changes photo rows, so it runs with the table owner connection.

`/api/contract` answers `503` until the runtime grants and schema are ready. During manual qualification, send an illustration report and download an export from the staged website. Release the website before a TestFlight build that uses its APIs.

### Account deletion database grants

A runtime role that does not own the tables needs the record sync privileges above and the following grants for account deletion. Run these as the table owner with the Fitness schema on the search path. Replace `fitness_runtime` with the role in the runtime `DATABASE_URL`.

```sql
GRANT INSERT ON fitness_account_deletions TO fitness_runtime;
GRANT SELECT, INSERT, DELETE ON fitness_account_deletion_receipts TO fitness_runtime;
GRANT INSERT, UPDATE, DELETE ON fitness_pending_clerk_deletions TO fitness_runtime;
GRANT DELETE ON fitness_accounts TO fitness_runtime;
GRANT SELECT, DELETE ON fitness_photos, fitness_health_samples,
  fitness_device_enrollments, fitness_device_sequences,
  fitness_device_issuance_leases, fitness_illustration_reports TO fitness_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON fitness_pending_photo_deletions TO fitness_runtime;
GRANT SELECT, INSERT ON fitness_photo_bucket TO fitness_runtime;
```

Both record sync and deletion need `USAGE` on the Fitness schema. `/api/contract` checks record sync privileges. During account deletion qualification, verify erasure, receipt recovery and scheduled retry with a disposable account using the runtime role.

### Records contract

The database holds the records contract Fitness stores, in `fitness_records_contract`, and every deployment serves it as the oldest contract pages and iPhone builds must read. A deployment serves at least contract 4. It refuses record loads and saves while the stored contract is newer than `appContract` in `packages/fitness-contracts/src/app.ts`, asking pages to reload, iPhone builds to update and assistants to try again, and while the database holds no stored contract. `GET /api/contract` reports the highest contract the deployment understands, the minimum it serves now, the Vercel deployment that answered, the identity of the database it reads and the other fields [the app API reference](docs/app-api.md#contract-version) lists. It answers `503` while the role it connects as lacks a privilege loads and saves need, and until `schema.sql` adds every column it reads, `database_id` and `raise_nonce` included, and the indexes it uses to find receipts. A staged deployment uses the production database, so it serves the same records as production. While the stored contract is 4, a deployment that understands 5 serves contract 4 pages and builds, refuses saves that use the exercises contract 5 added, and leaves them out of the routine editor, the switch from a written exercise and the assistant tools, as the iPhone app does. A page answered by a deployment from before contract 5, whose loads leave out the contract and which refuses the page's saves, asks to be reloaded and keeps its changes in the browser.

Structured runs use records contract 6. Release the website and the TestFlight build that declare 6, then raise the active contract to 6 in Deploy Fitness Database. Once Fitness stores 6, the run editor and assistant proposals can save named run steps.

Additional sessions on a date use records contract 7. Release the website and confirm testers can install the TestFlight build that declares 7, then raise the active contract to 7 in Deploy Fitness Database. Once Fitness stores 7, choose **Edit week** in Week, then **Add session** to plan another strength workout, easy run or structured run on a date.

Nutrition sources, confidence and saved serving weights use records contract 8. Release the website and confirm testers can install the TestFlight build that declares 8 before raising the active contract to 8 in Deploy Fitness Database. Fitness shows these details with the meal's nutrition on the website and iPhone.

The **Speak cues on Apple Watch** choice uses records contract 9. Release the website and confirm testers can install the TestFlight build that declares 9 before raising the active contract to 9 in Deploy Fitness Database. Once Fitness stores 9, **Run cues** appears on the **Repeating week** settings page on the website and iPhone, and connected assistants can change it with `fitness_update_run_cues`.

Photo requests that name their account use records contract 10. Release a website that includes these photo checks, and confirm testers can install a TestFlight build that declares 10 or later, before raising the active contract to 10 in Deploy Fitness Database. A build that declares 10 sends `owner` with each photo read and `X-Fitness-Made-In` with each photo upload and removal, and Fitness answers `400` to a photo read, upload or removal from such a build that names no account. Once Fitness stores 10, builds that declare 9 or earlier are asked to update.

Run details from Apple Health use records contract 11, and Fitness keeps them in the `fitness_run_details` table. To release them:

1. Run **Deploy Fitness Database** on the full qualified `main` SHA with `operation` set to `migrate`, and approve the `fitness-database-production` environment. It applies `schema.sql`, which adds `fitness_run_details` and its write guard. A runtime role that doesn't own the tables also needs the `fitness_run_details` grant listed under [Checks and release](#checks-and-release).
2. Run or resume **Deploy Vercel** for Fitness. `/api/contract` answers `503` until the table and grants exist, so the website qualifies only after the migration.
3. Send the iPhone build that declares 11 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
4. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes: to 10 if Fitness stores 9, then to 11. The build that declares 11 counts for both raises, and the website you released must include the contract 10 photo checks.

Once Fitness stores 11, sync replies include `"runDetails": true`, and `GET /api/app/run-details/<id>` serves the details Fitness holds. An iPhone with a build that declares 11 learns that Fitness stores run details from the first sync reply that includes `"runDetails": true`. An automatic sync with nothing new to send doesn't ask, so an iPhone that's already connected may need **Sync now** to find out. From then on it sends each new run with whatever details Health lets the app read for it, and a run can still go without them. The Sync screen offers **Allow run details** only when the iPhone has learned that Fitness stores run details, its first sync's Health step is done, and the app hasn't yet asked Health for those types, as on an iPhone connected before run details. In every other case the button stays hidden, so its absence doesn't mean the raise failed.

Repeats in the run planner use records contract 12. A run saved from the run planner lists every rep in `steps`, as before, and from contract 12 also keeps `repeats`: where each repeat starts in `steps`, how many steps each rep has, how many times it plays and whether the last rep leaves out its final step. A repeat leaves out that step only when it plays at least twice, so a repeat that plays once plays every step. Apple Watch, run cues, Apple Health and run results read `steps` only. Contract 12 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 12 and keeps its current `minimum`.
2. Send the iPhone build that declares 12 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes: to 11 first if Fitness stores less, then to 12. The build that declares 12 counts for each of those raises.

Until Fitness stores 12, the run planner on the website and iPhone saves each run's steps without its repeats, and Fitness refuses any save that includes them, so a saved run reopens with each step on its own. Once Fitness stores 12, a run saved from the run planner reopens with its repeats as they were saved. An assistant's proposal that copies a run's steps unchanged keeps its repeats. A run saved earlier, or whose repeats no longer match its steps, reopens with each step on its own. Builds that declare 11 or earlier are then asked to update, and earlier website deployments can't load or save records.

Profiles without a plan use records contract 13: settings with no routines and rest on every day, which **Plan with an assistant** saves during onboarding. Contract 13 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 13 and keeps its current `minimum`.
2. Send the iPhone build that declares 13 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 13. The build that declares 13 counts for each of those raises.

Until Fitness stores 13, onboarding on the website and iPhone offers **Start from a template** and **Build it myself**. Once Fitness stores 13, onboarding also offers **Plan with an assistant**. A week built in onboarding needs a strength day with a routine.

Runs that keep their planned run use records contract 14. A run linked to a planned session keeps `planned`: the name of the planned run it completes and whether that run had set steps. The website and iPhone run forms link a new run to the session it records, a Watch run started from Fitness arrives from Apple Health with its session, and an assistant links a run with `planSessionId` in `fitness_log_run`. Progress and History show that name, and easy run pace leaves out runs with set steps, even after the plan changes. Editing a run keeps what it completed unless its date or plan link changes. A run without a link, such as an Apple Health run without a Watch session or an assistant's run logged without `planSessionId`, is named by matching it to the plan as it is now. Contract 14 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 14 and keeps its current `minimum`.
2. Send the iPhone build that declares 14 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 14. The build that declares 14 counts for each of those raises.

Until Fitness stores 14, runs save without `planned`. Progress and History name a run without it, including every run saved before the raise, by matching it to the plan as it is now.

Bodyweight exercises use records contract 15: fifteen catalogue exercises that need only the floor, such as the push-up, reverse lunge, glute bridge and side plank. Their guides show written steps and a tutorial video. Onboarding offers three templates built on them: **Bodyweight start**, **Bodyweight full body** and **Bodyweight and easy runs**. They follow every template whose equipment the person has, so dumbbell and gym templates still come first for people with that equipment. Contract 15 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 15 and keeps its current `minimum`.
2. Send the iPhone build that declares 15 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 15. The build that declares 15 counts for each of those raises.

Until Fitness stores 15, Fitness refuses saves that use these exercises and leaves them out of the week builder, the routine editor, the switch from a written exercise and the assistant tools, and onboarding doesn't offer the bodyweight templates. When the equipment someone chooses fits only templates that need a newer contract, such as no equipment at all, the template list says "Templates for this equipment aren't available yet. Choose another way to build your plan."

Plan history and recorded runs use records contract 16. When the repeating week changes, settings keep the week it replaces in `planHistory`, with the last date it applied, so Week and Progress show earlier dates with the sessions that week planned. A change applies from the day it's made, or from the plan's start date when it's made before the plan starts, and `planChangedOn` names that day; later changes that day replace only the current week. The website and iPhone app set `planChangedOn` when they change the week, so a change an iPhone queued offline keeps its date when it syncs later. Fitness accepts that date from a device's queue when it's no later than today and no earlier than the day the current week took effect, and otherwise uses today; saves from assistants and accepted plans take effect today. Strength days take turns through the routines with each date counted by the week in force on it. Settings keep up to 100 earlier weeks, and drop the oldest first when there are more or when settings would grow too large to sync. `droppedStrengthDays` keeps the strength days the dropped weeks set, so the routines on the weeks that stay don't change. A plan without added sessions that's too large to sync after dropping every earlier week keeps neither field, so a save never makes it larger. Each run keeps `recordedAt`, when it was first recorded, or when it started for an Apple Health run, and runs on the same date follow that order in Progress, History and the Runs tab. Edits keep it. Fitness applies both rules on every save, whatever the website, iPhone app or assistant sends. Contract 16 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 16 and keeps its current `minimum`.
2. Send the iPhone build that declares 16 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 16. The build that declares 16 counts for each of those raises.

Until Fitness stores 16, saves keep neither field, and Week and Progress show every date with the current repeating week, as before. Once it stores 16, the repeating week in force at that point counts as the week that has always applied, so earlier dates change only when someone changes the plan after the raise. A run saved before the raise has no `recordedAt` and keeps its place among the runs on its date by when it was last saved; its first edit after the raise records that time, so later edits don't move it.

Days a week, the Wall, chair or counter equipment and the exercises that need it use records contract 17. Settings keep `daysPerWeek`, the days a week the owner wants to train, runs included, and `availableEquipment` and custom exercises can list `wall-chair-counter`, something sturdy to lean on or hold. Onboarding lists **Wall, chair or counter** with the home equipment, and three catalogue exercises need it: the wall sit, incline push-up and single-leg calf raise. Their guides show written steps and a tutorial video. `fitness_list_exercises` leaves them out of a search by `availableEquipment` that doesn't list it, and an empty list still returns floor exercises only. Onboarding saves the days a week with the profile, so **Choose another way** after **Plan with an assistant** starts from that answer, and the template ranking and the week builder use it. The planning profile in Settings shows it as **Days a week**, and assistants read it from `fitness_get_training_plan` and can change it in a proposal. Contract 17 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 17 and keeps its current `minimum`.
2. Send the iPhone build that declares 17 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 17. The build that declares 17 counts for each of those raises.

Until Fitness stores 17, saves from the website and iPhone keep no `daysPerWeek` and leave `wall-chair-counter` out of `availableEquipment`, Fitness refuses saves that include either or use the three exercises, and assistants can't propose them. Onboarding doesn't offer **Wall, chair or counter**, the week builder, the routine editor, the switch from a written exercise and the assistant tools leave the three exercises out, and **Choose another way** starts from three days, as before.

The run route on the iPhone matches its Apple Health workout on the workout's own distance from records contract 18. Run details keep `distanceMetres`, the workout's total distance in Health, which the iPhone reads with the rest of the details. The route view finds the workout that started within a second of the run and is closest in moving time and distance, comparing that total when the details carry it, otherwise the distance the splits or series reach, then the run's distance in Fitness. Two workouts that start together and last as long are then told apart even when the run in Fitness was logged with another distance. Contract 18 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 18 and keeps its current `minimum`.
2. Send the iPhone build that declares 18 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 18. The build that declares 18 counts for each of those raises.

Until Fitness stores 18, it stores run details without `distanceMetres`, and the route matches as before. Details stored before the raise gain it when the iPhone sends that run again, as **Sync now** does for the last three days' runs. A deployment from before contract 18 leaves out details that carry the field, so release the website before the iPhone build. The field is in run details only, not in records, so builds that declare 17 and 18 keep the same tables and downgrade copies.

Earlier strength days keep their routine from records contract 19. When the routines change, because one is edited, added, removed or reordered, settings keep the repeating week in force until then in `planHistory` with its `routines`, so Week and Progress show each earlier strength day with the routine it had. A change to the routines applies from the day it's made, as a change to the repeating week does, and later changes that day replace only the current routines. A week kept before the raise has no `routines` and takes those of the next later week in `planHistory` that lists them, or the current routines. A change to the routines on the day the current week took effect gives the latest week kept before the raise the routines it replaces. Fitness keeps them on every save, whatever the website, iPhone app or assistant sends. Contract 19 adds no tables or columns, so it needs no migration. To release it:

1. Run or resume **Deploy Vercel** for Fitness. Production's `/api/contract` then reports `highest` 19 and keeps its current `minimum`.
2. Send the iPhone build that declares 19 to TestFlight with **Deploy Fitness iOS**, and confirm testers can install it.
3. Raise the active contract one step at a time in **Deploy Fitness Database**, as [Raising the records contract](#raising-the-records-contract) describes, up to 19. The build that declares 19 counts for each of those raises.

Until Fitness stores 19, saves keep no `routines` in `planHistory`, a change to the routines alone keeps no earlier week, and Week and Progress show earlier strength days with the current routines, as before. Once it stores 19, the routines in force at that point count as the ones every earlier date had, so earlier strength days keep the routine they show at the raise.

iPhone downgrades ([#104](https://github.com/bentbrain/bent-fitness/issues/104)): earlier iPhone builds, which declare 9 to 16, keep each account's records and unsent changes in `snapshots_v6` and `pending_v6`, later builds that declare 16 keep theirs in `snapshots_v7` and `pending_v7`, and builds that declare 17 or 18 keep theirs in `snapshots_v8` and `pending_v8`. Current builds, which declare 19, keep theirs in `snapshots_v9` and `pending_v9`, and write three copies of the account's records. The copy in `snapshots_v8` leaves out the record field contract 19 added: the `routines` of the earlier weeks in `planHistory`, so those builds show earlier strength days with the current routines. The copy in `snapshots_v7` also leaves out the record fields contract 17 added: `daysPerWeek`, and `wall-chair-counter` in the equipment lists. The copies in `snapshots_v7` and `snapshots_v6` name the load type of each exercise contract 17 added, since those builds don't know them, unless the load types would take a copy past the size limit for plans with added sessions. The copy in `snapshots_v6`, which every build that declares 9 to 16 can read, also leaves out the record fields contracts 11 to 16 added: run details, `repeats`, a run's planned run, plan history and `recordedAt`. The copies for builds that declare 6 to 8 leave them out too. A build that declares 6 to 18 installed over a current build opens the account from its copy:

- It shows the cached records and, when Fitness turns it away, asks to update. Builds that declare 16 load from Fitness as usual until Fitness stores 17, builds that declare 17 until it stores 18, and builds that declare 18 until it stores 19.
- It counts the queue of unsent changes each newer build keeps as one item, even when the queue is empty, and exports them with **Export pending changes** in Settings. A build that declares 17 or 18 counts the current build's queue; an earlier one also counts the queues of the newer earlier builds, which are empty once a current build has opened. On an account whose saved profile has no plan yet, it opens onboarding instead, where **Sign out** warns about the queue and doesn't offer the export. Signing out in it deletes that queue after a warning, along with the current build's records.
- An edit it makes to a record the copy changed, before it loads from Fitness, comes back as a conflict, so it can't remove the fields the copy leaves out.
- Changes it queues move to the current build's queue the next time a current build opens.

A build that declares 12 or earlier can't read the cached settings of a profile without a plan, which contract 13 added. On such an account it shows "Saved data on this iPhone could not be read" and stays on **Opening your plan** with **Try again** and **Sign out and clear this iPhone**, so it can't export the current build's unsent changes. Signing out in it deletes them after a warning that names how many there are. Installing a current build again before signing out keeps them.

Earlier builds share their tables, and one that loads from Fitness saves its records there as they are. A build that declares 9 to 15 installed directly over a newer earlier build reads those records until a current build opens and makes the copy again. When they hold a field it can't read, such as run details from contract 11, `repeats` from 12, a profile without a plan from 13, a run's planned run from 14, or plan history or `recordedAt` from 16, it shows "Saved data on this iPhone could not be read". At launch it reads the unsent changes before the cached records, so the result depends on which one it can't read:

- **Cached records only:** it still counts the unsent changes. Fitness turns that build away, so it stays on **Opening your plan** with **Try again** and **Sign out and clear this iPhone**, and can't export them. Signing out in it deletes them after a warning that names how many there are. Installing the newer build again before signing out keeps them.
- **An unsent change:** it counts none of the unsent changes, and signing out in it deletes them.

Fitness's tables live in one schema, `FITNESS_DATABASE_SCHEMA`, a lowercase identifier, or `public` when it's unset. Fitness works on the basis that only Fitness deployments and Fitness's own scripts connect to its database, each using that schema. Every database transaction the website, the iPhone API, assistants, Apple Health imports, scheduled jobs, account deletion, exports and the scripts in `scripts/` run starts by setting its search_path to that schema, then `pg_catalog`, then `pg_temp`, and by declaring the records contract its code understands in `fitness.contract`. Both settings last only until the transaction ends, and both are sent with its first query in one round trip. Every query names Fitness's tables qualified with the schema, so a missing table or an unusable schema makes the query fail rather than reach a temporary table or another schema. Every function `schema.sql` defines, apart from the constant `fitness_contract_floor()`, sets its own search_path to `pg_catalog`, then `pg_temp`, and names Fitness's objects qualified with the schema. `bun run db:migrate` creates the tables in that schema and refuses when the database has no schema by that name.

The write guard in `schema.sql` refuses changes from code that declares an older contract than the stored one. Code that declares none counts as contract 4. A trigger before every insert, update, delete and truncate on these tables, even one that changes no rows, fails with SQLSTATE `FC001` and a message such as "Fitness stores records contract 5, and this code declares 4, so it can't change Fitness's records. Release the current version of Fitness.":

- `fitness_records`: the synced records every reader loads.
- `fitness_operations`: a receipt for each save, which keeps a repeated save from applying twice.
- `fitness_plan_proposals`: the plans assistants propose, which name exercises from the catalogue the contract covers.
- `fitness_health_samples`: which record and revision each Apple Health sample became, written with those records.
- `fitness_run_details`: what Apple Health recorded during each run, by Apple Health sample. The run the sample is linked to carries its summary.

While the stored contract is 4 the guard refuses nothing, so applying `schema.sql` leaves a deployed contract 4 website saving as before. A deployment that receives `FC001` treats it as a stored contract newer than it understands: the iPhone records API and device imports answer `426` asking to update the app, pages ask to reload, account deletion asks to reload and deletes nothing, and assistants and other Apple Health importers are asked to try again.

The guard refuses writes with SQLSTATE `FC002` when the stored contract row is missing or its value is below the last raise. The website also refuses to load records in those cases. `bun run db:migrate` initializes contract 4 only when the contract table and the guarded tables are absent. Restore the contract table and its row together with the records and schema objects.

Releases from main before this one name the records, receipts and plan proposals `<name>_c<contract>` once the stored contract reaches 5, and their `schema.sql` creates tables under those names. `schema.sql` keeps a view under each of those names, for every contract from 5 to the stored one, whose reads and writes fail with `FC001`, and a raise adds them for its target. Each view declares the columns those tables had rather than taking the current tables' columns, so a migration can drop, rename or retype columns of `fitness_records`, `fitness_operations` and `fitness_plan_proposals`. Placeholders from earlier releases keep their views and refusing functions, with their owners, privileges, view options and triggers. Applying this `schema.sql` sets each refuser's search path and changes each view to scan its refuser beside an empty record that declares the view's columns, with the same types and collations. Reading the view needs the same privileges and still fails with `FC001`. `schema.sql` from earlier commits either points the views back, which pins the columns until the next migration from current main, or stops at its last statement and changes nothing. Migrate from current main before a migration that changes those columns. After a raise, that code can't load or save records, and its `schema.sql` stops at its first index on one of those views and changes nothing. Release forward rather than rolling back to it.

`bun run db:migrate` applies `schema.sql` in one transaction. It first locks every Fitness table that exists, all at once and without waiting, so it never holds one while waiting for another that a load or save holds. While any is in use it rolls back and tries again after a growing pause, up to 20 times, and each statement after that waits at most two seconds for a lock.

#### Raising the records contract

A contract that adds record fields also moves the iPhone app to a new generation of tables, so builds that declare earlier contracts keep a copy they can read. `mirrors` in `apps/fitness-ios/src/data/tables.ts` describes the change. The iPhone storage tests fail until `fieldsCheckedThrough` there matches `appContract`.

To raise the active records contract:

1. Apply any schema change using **Deploy Fitness Database** and release the website. Its runtime qualification records `/api/contract` from the staged deployment. The production reply then reports a `highest` that covers the target contract and retains the current `minimum`.
2. Send the iPhone build that declares the target contract to TestFlight with **Deploy Fitness iOS**.
3. Confirm testers can install that TestFlight build.
4. Dispatch **Deploy Fitness Database** on the full qualified `main` SHA with `operation` set to `raise`, the target `contract`, the `testflight_build` number and `testflight_available` checked. Approve the `fitness-database-production` environment when the workflow requests review. The workflow verifies the successful iPhone submission and the production database before raising. A submission counts from this repository's Deploy Fitness iOS runs, or when it is the TestFlight build `release-baseline.json` records, for a contract up to the one that build declares.
5. Decide from its exit code and the facts it printed last: the stored contract, production's last sample, and the stored contract after that sample:
   - Exit 0: Fitness stores the target before and after the sample, and production reads the same database in the same schema, reports this run's check value and the target as its minimum. The raise is done.
   - "Another raise holds the stored records contract.": wait until that run finishes, then run the command again. With the stored contract as the target it changes nothing and takes a fresh sample.
   - The raise was refused, Fitness stores the contract below the target before and after the sample, and production's last sample reports that contract as its minimum with no fact after its range: the stored contract is unchanged, though the run stored its check value. The facts before them say why, such as a failed sample, a missing TestFlight run, busy tables or a missing write guard. Deal with that cause and run the command again.
   - The raise was refused, Fitness stores the contract below the target, and a fact follows the last sample's range, such as "Production uses a different database.", "Production reads its records contract from another schema of that database." or "Production didn't report this run's check value; another raise may have replaced it, or production runs older code.": find which database, schema and deployment production uses before running the command again.
   - Fitness stores the target, and production's last sample is a valid range from the same database whose `highest` is below the target, or that reports no schema or check value: production runs code from before this release. Its writes to the guarded tables are refused, so records stay as readers of the target contract expect, and its pages and builds can't save. Promote a deployment built from current main through the guarded release route, then run the command again to confirm.
   - Fitness stores the target and production's last sample "answered 503.": read production's `/api/contract` yourself. When its body is `{"error": "This deployment doesn't understand the records contract Fitness stores."}`, promote a deployment built from current main through the guarded release route and run the command again; otherwise check the database role and schema production uses.
   - Only an argument refusal printed: nothing ran. Correct the arguments and run the command again.
   - Anything else: investigate by hand. That includes "Production uses a different database." after a committed raise, a `minimum` other than the stored contract while `highest` supports it, a failed sample, and a stored contract that couldn't be read or that changed during the final sample. Check `fitness_records_contract` in the production database, production's `/api/contract` and which database and schema production uses.

The command prints only the facts it observed, in order, then a line pointing to this section. It never lowers the stored contract, and a raise moves one contract at a time, so the target is the stored contract plus one. `fitness_records_contract` holds the database's identity, `database_id`, which `schema.sql` generates once, and `raise_nonce`. A trigger on that table refuses any update that lowers the stored contract or changes `database_id` with SQLSTATE `FC003`, whatever privileges the role holds. Before its first sample, each run stores a fresh `raise_nonce` as its check value, in a transaction of its own; that is the only write a refused run makes. `/api/contract` reports them as `database` and `nonce`. A copy of the database, such as a Neon branch of it, keeps the identity but not a check value stored after it was copied. The command samples production's `/api/contract` before it changes the stored contract, again after the GitHub check, and with every lock held as the last step before it commits. Each sample refuses redirects, gives up after five seconds and counts only a `200` reply with whole numbers `1 <= minimum <= highest`, a `deployment` and a `database`; the iPhone release reads `/api/contract` the same way. Each sample's facts are the range it reported, with the deployment that answered, then each check it failed. A sample counts for the raise only when its `database` is the command's own, otherwise it says "Production uses a different database."; when it reports a `schema`, otherwise it says "Production didn't report which schema it reads."; when that `schema` is the command's own, otherwise it says "Production reads its records contract from another schema of that database."; and when its `nonce` is this run's, otherwise it says "Production didn't report this run's check value; another raise may have replaced it, or production runs older code.". Until the commit, a failed sample, one whose `highest` is below the target, or one whose `minimum` isn't the stored contract, read under the lock for the last one, stops the raise, leaving the stored contract unchanged. Before raising, GitHub must show a successful Deploy Fitness iOS run of a main commit whose `appContract` is the target or newer, whose archive check logged the build number `--testflight-build` names.

The raise is one transaction. It takes the stored contract with `FOR UPDATE NOWAIT`, so loads and saves that read it first finish and new ones wait, and decides from the value it reads under that lock, so two runs at once raise it once. It refuses unless every guarded table has the write guard installed and enabled for inserts, updates, deletes and truncates: "The write guard isn't installed and enabled on <tables>. Apply schema.sql with bun run db:migrate. The stored contract is unchanged." It locks the guarded tables against writes without waiting, so a write from earlier code either commits before the raise or starts after it and meets the guard; reads carry on. It stores the new contract, the TestFlight build and the time, then proves the guard: with the contract below the target declared, an insert, an update and a delete that change no rows must each fail with `FC001` on every guarded table, each in a savepoint that rolls back. While loads, saves or earlier code's writes hold the stored contract or the tables, each statement gives up after two seconds and the whole raise tries again after a growing pause, up to 40 times, then stops with the stored contract unchanged. Its last step before it commits samples production once more. `/api/contract` reads the stored contract without a lock, so it answers while the raise holds it.

After all database work, the command reads the stored contract, checks that no other raise holds it, takes a fresh sample and reads the stored contract again. It exits 0 only when both reads are the target, no other raise held it, and the sample reads the same database in the same schema, reports this run's check value and reports the target as its minimum.

After a raise, code that declares an older contract, in any deployment, preview or build, can do less:

- A deployment that checks the stored contract before loading records, and whose `highest` is below it, refuses record loads and saves. Its pages say "Fitness has been updated. Reload this page to keep syncing.", the iPhone records API answers `426` asking to update the app, assistants get "Fitness is being updated. Try again shortly." and its `/api/contract` answers `503`.
- An iPhone build that declares a contract below the stored minimum gets `426` from the app API for every signed-in request that passes the account checks, with "Update bent Fitness to the latest version to keep syncing. Changes on this iPhone stay queued until then."
- A deployment that doesn't check the stored contract still reads records but can't change them. Its pages show the guard's message where they show sync errors, iPhone builds it serves get "Fitness had a problem. Try again shortly." and keep their changes queued, and assistants get "Fitness could not complete this request. Try again shortly." Its logs record `fitness.app.failed` and `fitness.mcp.tool_failed` with the error name `PostgresError`, and the database's log records the guard's message.

Roll back only to a deployment whose `/api/contract` reports a `schema` and a `highest` of at least the stored contract, as deployments from this release on do, and release forward rather than rolling back to any other.

### Provider checks

`bunx playwright test -c playwright.provider.config.ts` runs the sign-in, navigation and assistant checks with a Clerk development application and a synthetic account. They delete that account's rows and raise the stored records contract as the raise command does, in the database `DATABASE_URL` names and the schema `FITNESS_DATABASE_SCHEMA` names. So they refuse to run unless that database is kept for them alone and marked once with `COMMENT ON DATABASE <name> IS 'fitness:test-database'`. Never mark the production database, or one that earlier releases also use.

Before the checks start, they create their synthetic accounts in the Clerk development application when they're missing: `fitness-a+clerk_test@example.com` and `fitness-b+clerk_test@example.com`, which `FITNESS_ALLOWED_EMAILS` should list, and `fitness-denied+clerk_test@example.com`, which it shouldn't. The accounts have no password; the checks sign in with Clerk testing tokens and sign-in tokens. The checks that upload equipment photos need the `FITNESS_R2_` variables and `FITNESS_PHOTOS_BUCKET` for a development bucket.

The **Fitness Provider Checks** workflow runs them on pull requests and on `main` when the website or a shared package changes. It splits them across eight jobs, each with a new Postgres database that it migrates and marks. At most four jobs run at once, because they share the Clerk development application's limit of 100 Backend API requests every 10 seconds. The workflow reads these repository secrets:

- `FITNESS_PROVIDER_CLERK_PUBLISHABLE_KEY` and `FITNESS_PROVIDER_CLERK_SECRET_KEY`: the Clerk development application's `pk_test_` and `sk_test_` keys.
- `FITNESS_PROVIDER_R2_ACCOUNT_ID`, `FITNESS_PROVIDER_R2_ACCESS_KEY_ID`, `FITNESS_PROVIDER_R2_SECRET_ACCESS_KEY` and `FITNESS_PROVIDER_PHOTOS_BUCKET`: an R2 bucket kept for these checks and an API token limited to it.

After the checks, each job removes the photo objects its database names, even when the checks fail, time out or are cancelled. A job whose runner stops before that step leaves its objects behind, so give the bucket a lifecycle rule that deletes objects a day after they're uploaded.

Pull requests from forks and from Dependabot skip the checks and say so: forks don't receive the secrets, and Dependabot branches run third-party code, including after someone else pushes to them.
