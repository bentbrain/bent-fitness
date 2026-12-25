# iPhone app API

The byo.fitness iPhone app reads and changes the account through `/api/app`.

## Authentication

Send an OAuth access token as `Authorization: Bearer <token>`. The token must name the MCP endpoint as its audience, come from an OAuth application listed in `FITNESS_DEVICE_CLIENT_IDS` and belong to an invited account. Reads need `fitness:read`. Saving a record needs `fitness:read` and `fitness:write`, and photo changes and illustration reports need `fitness:write`. API keys, device keys, other OAuth applications and browser cookies are refused.

## Contract version

Each request sends `X-Fitness-Contract` with the highest records version the build can read. The current app sends 21. byo.fitness serves the records version its database stores and up, and answers `426` to a build that declares an older one. A contract raise in the [release steps](../README.md#records-contract) stores a newer version. `GET /api/contract`, which needs no token, reports the minimum in force and answers `{"highest", "minimum", "deployment", "database", "nonce", "schema"}`:

- `highest`: the highest version the deployment understands.
- `minimum`: the minimum it serves now, the version the database stores and at least 4.
- `deployment`: the Vercel deployment that answered, `dpl_…`, or `null` outside Vercel.
- `database`: the identity of the database it reads, a UUID `schema.sql` generates once.
- `nonce`: the UUID the last contract raise run stored in that database, or `null`.
- `schema`: the schema that holds byo.fitness's tables, which the deployment is configured to read with `FITNESS_DATABASE_SCHEMA` (`public` when unset).

It answers `503` with `{"error"}` when the database holds no stored contract, holds one newer than the deployment understands, or the role it connects as lacks a privilege loads and saves need, and until `schema.sql` adds every column it reads, `database_id` and `raise_nonce` included, and the indexes it uses to find receipts.

| Version | Adds                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2       | Carbs, fat and fibre on meals and saved meals, and the tracked nutrients                                                                                                                                      |
| 3       | Load types on custom exercises, and the planning profile in settings                                                                                                                                          |
| 4       | Exercises an assistant wrote for the account (`customExercises`) and those switched to the catalogue (`exerciseLinks`) in settings                                                                            |
| 5       | Routines, dated plans, links and workouts that use the 20 barbell, machine, cable and bodyweight exercises in the catalogue                                                                                   |
| 6       | Named runs with ordered time or distance steps and optional pace ranges, either recurring or dated                                                                                                            |
| 7       | Additional planned sessions on a date and their linked results                                                                                                                                                |
| 8       | Nutrition sources and confidence on meals, and serving weights on saved meals                                                                                                                                 |
| 9       | Whether Apple Watch speaks run cues (`watchSpeech` in settings)                                                                                                                                               |
| 10      | Photo requests that name their account                                                                                                                                                                        |
| 11      | Run details from Apple Health (`details` on a run) and `GET /api/app/run-details/<id>`                                                                                                                        |
| 12      | Repeats the run planner made (`repeats` on a structured run), over steps that still list every rep                                                                                                            |
| 13      | Settings with no routines and rest on every day: a profile saved before its owner chooses a plan                                                                                                              |
| 14      | The planned run a run completed (`planned` on a run: its name and whether it had set steps), kept when the plan changes                                                                                       |
| 15      | Routines, dated plans, added sessions, links and workouts that use the 15 bodyweight exercises in the catalogue that need only the floor                                                                      |
| 16      | The repeating weeks a plan replaced and when the current one took effect (`planHistory`, `planChangedOn` and `droppedStrengthDays` in settings), and when each run was first recorded (`recordedAt` on a run) |
| 17      | Days a week (`daysPerWeek` in settings), the `wall-chair-counter` equipment, and routines, dated plans, added sessions, links and workouts that use the 3 exercises that need it                              |
| 18      | The Apple Health workout's total distance in run details (`distanceMetres`), which the iPhone app matches a run's route on                                                                                    |
| 19      | The routines each repeating week a plan replaced took turns through (`routines` in `planHistory`), so earlier strength days keep their routine                                                                |
| 20      | Apple Health nutrition quantities (`healthFood`) and completed strength summaries (`healthDuration` in seconds on a workout with no exercise list entries)                                                    |
| 21      | Walks from Apple Health (`activity` of `walk` on a run), which stay out of the plan and run totals until the owner changes them to runs                                                                       |

A request without the header counts as version 1. An older build gets `426` asking to update the app, and keeps its queued changes. byo.fitness refuses any save, from any client, that would need a version newer than the minimum it serves, so every stored record stays readable. Each load and save reads the minimum in the same transaction as the records, so a raise applies between requests, never part way through one.

## Routes

- `GET /api/app/records` returns `{"owner", "records", "contract"}`: every record in the account, and in `contract` the minimum records version byo.fitness serves, which the app compares with its own before offering newer fields.
- `POST /api/app/records` saves one change: `{"id", "revision", "operationId", "data"}`, with `data: null` to remove the record. It returns `{"status": "saved", "record"}`, or `{"status": "conflict", "current"}` when the revision is out of date. Every reply to a save also has `contract`, the records contract byo.fitness stores, read in that save's own transaction, so the app keeps snapshots that earlier builds can read. A first save's reply also has `"first": true`. Once a save succeeds, repeating it with the same `operationId` returns `"status": "saved"` and `"record": null` with `"replayed": {"current"}`, the record as byo.fitness has it now, or `null` once it's removed. Earlier releases put the first reply's `record` there; the app keeps `replayed.current` either way. A reply with neither, from a release before these fields, may be either: the app keeps the change queued, unsent and out of view, until a load that starts after the reply shows how byo.fitness has it. It runs that load with its next retry, every 30 seconds while anything is queued. Reusing that ID for a different mutation gets `422`. A conflict records nothing, so retry it with a new ID after loading the current record.
- `GET /api/app/photos` lists equipment photos as `{"photos": [{"id", "name", "type"}]}`. `POST /api/app/photos` saves one as `{"id", "name", "type", "base64"}`, once per `id`. Photos are JPEG, PNG or WebP up to 2 MB, and an account keeps up to 20. `GET` and `DELETE /api/app/photos/<id>` read and remove one. Reading a photo answers `503` with plain text while photo storage is unavailable. Uploads and removals send `X-Fitness-Made-In` with the account the change was made in, and byo.fitness refuses the change when the token belongs to another account. Reads send `?owner=<account>` so each account's photo has its own URL, and byo.fitness refuses a read naming another account. Builds that declare contract 10 or later must send them, and byo.fitness answers `400` when one is missing or empty. Requests from earlier builds that send neither are checked against the token's account only.
- `POST /api/app/illustration-reports` reports that an exercise illustration looks wrong: `{"exercise", "revision", "reason", "note"}`, where `revision` is the guide's illustration revision the app shows, `reason` is `video`, `body`, `equipment`, `labels` or `other`, and `note` is optional text up to 280 characters, required for `other`. It returns `{"status": "sent"}`, or `{"status": "updated"}` when the account already had an open report of that sheet, which now has the new reason and note. An exercise without an illustration, or a revision byo.fitness doesn't serve, gets `422`.
- `GET /api/app/run-details/<id>` returns what Apple Health recorded during one of the account's runs, as `{"runId", "version", "start", "details"}`. `start` is when the Apple Health workout started, so the iPhone app can find the workout in Health and draw its route there; the route stays on the iPhone. From records contract 18, `details` can carry `distanceMetres`, the workout's total distance in Health. The app tells apart workouts that started at the same time by their moving time and that distance, or, for details without it, the distance the splits or series reach, then the run's distance in byo.fitness. byo.fitness stores run details from records contract 11. A run with stored details carries `details` in its record: a summary with the same `version`, which differs whenever the details do, so the app can tell whether details it holds are current. The summary can change without a new record revision. A run without stored details, or one that was removed, answers `404`.
- `GET /api/app/export` returns the same `bent-fitness-v1` file as Settings → Export.

## Errors

| Reply                    | Cause                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400 invalid_request`    | The body isn't JSON or fails validation, or a photo read, upload or removal from contract 10 or later doesn't name its account; `error` names the problem |
| `401 unauthorized`       | The token is missing, unknown, expired or for another audience. Sign in again                                                                             |
| `403 client_not_allowed` | The token's OAuth application isn't in `FITNESS_DEVICE_CLIENT_IDS`                                                                                        |
| `403 insufficient_scope` | The token lacks a scope the route needs                                                                                                                   |
| `403 not_invited`        | The account's verified primary email isn't on the invitation list                                                                                         |
| `409 other_account`      | A photo upload or removal names another account in `X-Fitness-Made-In`, or a photo read names another account in `owner`; nothing changes                 |
| `413 payload_too_large`  | A record change over 4.5 MB, a photo request body over 3 MB or a report over 8 KB                                                                         |
| `422 invalid_request`    | A record, photo or report rule refused the change; `error` is safe to show                                                                                |
| `426`                    | The app is older than byo.fitness serves. Update it; queued changes stay on the phone                                                                     |
| `503 server_error`       | Photo storage isn't available for an upload or export; `error` is safe to show                                                                            |
| `503 auth_unavailable`   | Clerk didn't answer within 10 seconds, or account services aren't configured. Try again shortly                                                           |

## Apple Health on the signed-in iPhone

`GET /api/app/records?health` returns the account snapshot and `healthLinkedIds` for matching weigh-ins and runs. The iPhone skips these entries when saving to Health. A missing list stops export.

From records contract 20, `POST /api/app/records?health` accepts a `HealthPage` with the owner, account timezone, up to 200 added nutrient quantities or unplanned strength summaries and up to 200 removed nutrition or strength IDs. It needs the app's OAuth token with read and write access. The iPhone derives IDs from the account and Health sample. Repeated additions preserve earlier records and removals. The reply reports `changed`. Advance the Health query position only after success.
