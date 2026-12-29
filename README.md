# byo.fitness

Plan your week, record workouts and track meals in byo.fitness. Connect your own AI assistant to log food or propose a training plan. The website runs at [fitness.bent.build](https://fitness.bent.build) and the iPhone app, byo.fitness, ships through TestFlight.

[byo.fitness guides](https://fitness.bent.build/docs) · [Connect an assistant and browse MCP tools](https://fitness.bent.build/docs/mcp)

| Workspace                                        | Contents                                                                                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| [`apps/fitness`](apps/fitness/README.md)         | The website and its API, built with TanStack Start and deployed on Vercel                                                          |
| [`apps/fitness-ios`](apps/fitness-ios/README.md) | The native Expo iPhone app, with its Apple Watch app, widgets, Live Activity and Apple Health sync                                 |
| `packages/fitness-contracts`                     | The schemas, domain rules, week rules, progress summaries, exercise catalogue and guides that the website and the iPhone app share |
| `packages/design-tokens`                         | Telemetry colours, typography, borders and corner radii                                                                            |
| `packages/ui`                                    | Shared React controls                                                                                                              |
| `assets/fitness`                                 | Bounce artwork, motion and app icon exports                                                                                        |

The website and the iPhone app share their wording, layout, interactions and rules. `.agents/skills/fitness-platform-parity` describes how a user-visible change reaches both.

## Development

Use Node.js 24 and Bun 1.4.5.

```sh
bun install --frozen-lockfile
bun run dev
bun run check:source
bun run test:workspace
bun run format
bun run format:check
bun run knip
```

`bun run dev` starts the website. The [website README](apps/fitness/README.md#development) covers its configuration and database, and the [iPhone app README](apps/fitness-ios/README.md#development) covers the Simulator workflow. The root `bun.lock` manages every workspace's dependencies.

Prettier formats the whole repository from the root. `bun run format` rewrites files and `bun run format:check` reports unformatted ones; the `lint` check in CI runs it on every pull request. The commands format the files Git manages: tracked files and new files Git doesn't ignore. `.prettierignore` adds generated output, lockfiles and files whose exact bytes tools check.

`bun run knip` finds unused files, exports and dependencies in every workspace, including shared package exports that neither app uses. The root `knip.json` configures it, and the `knip` check in CI runs it on every pull request. Delete what it reports, or drop the `export` from code only its own file uses.

The website uses `packages/design-tokens` and `packages/ui`. Import `@bent/design-tokens/tokens.css` and map the tokens to the app's own styles. Validate every consumer when changing a shared package.

## Checks

Quality (`.github/workflows/quality.yml`) checks the affected workspaces and their consumers, including dependency changes in the root lockfile. Root automation changes and incomplete comparison history validate every workspace. Weekly and manually dispatched runs execute the full regression suite. The checks cover lint, types, unit and integration tests against Postgres, builds, the website's browser suite, the public-source audit, Gitleaks, `bun audit` and CodeQL.

CodeQL analyses the JavaScript and TypeScript with both security suites, requires zero raw findings through `scripts/check-sarif.mjs` and keeps the original SARIF report as a workflow artifact. On pull requests, the merge queue, scheduled runs and dispatch, Quality runs the native iPhone build and tests when a change reaches the iPhone app, its contracts or the Fitness handlers it calls, or changes a native root input. `iosNativeInputs` in `scripts/ci-scope.mjs` lists those inputs. On main pushes, Quality leaves that suite to Fitness iOS Verification. The required `fitness-ios-native` check passes when that suite passes or when the run leaves it out.

Every Quality job stops within 20 minutes except the native iPhone suite, which stops at 30 minutes to cover a cold native build. The longest chain of dependent jobs, from CI scope through the native iPhone suite to `Release qualification`, stays under 40 minutes. Browser shards stop at 15 minutes.

Fitness iOS Verification (`.github/workflows/fitness-ios-verify.yml`) runs on main pushes that touch a path in `iosNativeInputs`, daily at 17:00 UTC, and on dispatch. It reports on main, and releases do not wait for it. It runs Swift CodeQL over the app, its widget extension, its native modules and the Health Seed tool, a production build with the rest of the native suite (the artifact check, SwiftLint, the XCTest suite and the contract round trip), and the Simulator flows. Each CodeQL job requires zero raw findings and keeps its original SARIF report as a workflow artifact for 90 days.

Pull requests that change application, server, shared package or release code require an independent review of the exact head against the current base, recorded as the `Independent review` commit status. CI-only and documentation-only pull requests merge once their checks pass.

## Public source and import history

This repository is public. Credentials, production content and operational exports stay in protected environments and storage, and tests use synthetic fixtures. Before publishing, run `bun run check:source` and Gitleaks, then review content and binary assets for private information.

The history of these workspaces was imported from [bentbrain/bent-mono](https://github.com/bentbrain/bent-mono). Pull request numbers in imported commit messages refer to that repository. `SOURCE_PROVENANCE.json` records the import: the bent-mono revision, the matching commit here (`importedAs`) and the imported paths.

`release-baseline.json` records where releases from this repository start: the imported commit and the last releases made in bent-mono, namely the website deployment production serves and its commit, TestFlight build 41 and the run that submitted it, and records contract 9 with the last migration and contract raise commits. `scripts/release-baseline.mjs` reads it. Release gates take those releases from this file alone.

## Releases

Every release requires verified source, protected configuration and its own qualification. Production builds come from the release workflows below, and website builds also from the guarded manual release described under [Website](#website).

- **Website**: `Deploy Vercel` (`.github/workflows/deploy-vercel.yml`)
- **Database migrations and records contract raises**: `Deploy Fitness Database` (`.github/workflows/deploy-fitness-database.yml`)
- **iPhone app**: `Deploy Fitness iOS` (`.github/workflows/deploy-fitness-ios.yml`)

The database and iPhone workflows run in the `fitness-database-production` and `fitness-ios-production` environments, which require approval and accept only `main`. [Checks and release](apps/fitness/README.md#checks-and-release) and [Raising the records contract](apps/fitness/README.md#raising-the-records-contract) in the website README describe the database steps and their order, and the [iPhone app README](apps/fitness-ios/README.md#release) describes the TestFlight release.

Each release checks the commit it ships and every pull request merged since the previous release. The release commit must be current `main` with a complete, successful Quality run and a merged pull request whose exact head passed the native CodeQL check. Each pull request in the range that changed the released application's inputs, root build inputs or release code needs its own exact-head native CodeQL check and `Independent review` status. When a release refuses an earlier pull request, review that pull request's head and record its status; the next run proceeds. To check a website or database range by hand, run `node scripts/require-release-checks.mjs --sha <release> --previous <previous release> --app fitness`. For the iPhone app, leave out `--app`: its build is not described in `deployments.json`, so its range counts every reviewed path.

The database and iPhone workflows find the previous release in their own workflow history through `scripts/release-scope.mjs`, counting any attempt whose deploy step succeeded. A run's release commit comes from its title, or for a manual dispatch from the commit the run started from. The database workflow tracks migrations and contract raises separately, in `Previous migrate release (<sha>)` and `Previous raise release (<sha>)` steps. A missing, cancelled or failed run is no release, and the search moves on to older runs. When it reaches the end of the history, or its lookup limits, without a release, the range starts from the baseline's imported commit, the oldest start this repository has, so every pull request merged here is checked. A reply GitHub can't vouch for refuses the run; run it again. To name the previous release of an iPhone run, dispatch it with `previous_release` set to the commit of the newest TestFlight release; the run confirms that one of that commit's runs submitted a build.

### Website

The Vercel project uses `apps/fitness` as its root, with access to the workspace. Its `vercel.json` pins Bun 1.4.5 for installation and builds through `scripts/vercel-bun.mjs`, and turns off Git deployments of `main`. Staging and promotion refuse to run without that setting. The production Deployment Check requires GitHub's `Release qualification`, which passes after every Quality job succeeds.

`Deploy Vercel` runs after a passing Quality run on `main` when `VERCEL_DEPLOYMENT_ENABLED` is `true`, using the credentials and project bindings in the `vercel-production` environment. It checks earlier workflow attempts for unresolved stage or promotion mutations, compares the live production deployment's commit with `main`, and skips the release when the website's inputs are unchanged. Otherwise it checks the pull requests the release adds, stages the deployment, smoke-tests it (including `/api/contract`, single-issuer OAuth metadata and readiness of the listed and unlisted iPhone clients) and promotes it through `scripts/release-vercel.mjs`. `oauthClientId` and `oauthIssuer` in `VERCEL_PROJECTS_JSON` must match `FITNESS_OAUTH_CLIENT_ID` and `FITNESS_OAUTH_ISSUER` in the production EAS environment.

The range starts from the commit the live production deployment was built from and from each commit any production domain of the project still serves from another deployment, since promotion moves every one of them. The baseline's website deployment starts the range at the imported commit, and so does a project with no production deployment and no domain serving one. Any other deployment must be a production Git deployment of this repository. To release over an Instant Rollback to an older bent-mono deployment, first promote the baseline deployment again in Vercel. That promotion turns automatic assignment of custom production domains back on, and staging refuses while it's on, so turn it off in the project's settings before dispatching `Deploy Vercel`. The release refuses when a domain `deployments.json` lists is missing from the project, when the project's domains or a domain's deployment cannot be read, or when a deployment's Git source and metadata disagree. It checks the range again before promotion and stops if the production domains or their deployments changed in between. Right before each stage or promotion request, it confirms that the release commit is still current `main`, then that no rollback or promotion has started and the domains serve the same deployments.

A deploy job that leaves the queue after a newer commit reached `main` finishes without changing production; repeat a forced or reconciling dispatch against current `main`. The mutation check reads the workflow's `main` runs back to the newest release, plus the 66 days in which GitHub can still re-run or finish an older run. If a stage or promotion step fails without a confirmed outcome, or the lookup limits leave part of that history unread, later runs stop until an operator inspects Vercel and dispatches `Deploy Vercel` with `reconciled_run` set to the reported `<run_id>-<attempt>` or `history-limit`.

To take a bad release out of production, use Vercel's Instant Rollback on the project. `Deploy Vercel` then refuses to release with `PRODUCTION_ROLLED_BACK`, because `main` still holds the change that was rolled back. Once `main` holds the fix, dispatch `Deploy Vercel` with `supersede_rollback`. It releases current `main` over the rollback even when the inputs match, and its promotion ends the pause. Every promotion waits up to a minute for its own alias request to finish, then turns automatic production domain assignment off and fails if it stays on. Promoting an older deployment from the Vercel dashboard is recorded as a promotion, not a rollback, so use Instant Rollback when releases must pause.

Vercel promotes without a condition on the project's state, so a change made in the Vercel dashboard between a release's final checks and its promotion request can go live with the promotion. Avoid editing the project's settings, domains or rollbacks while `Deploy Vercel` is promoting it.

Use `bun run release:vercel inspect|stage|promote --app fitness --config <protected-file>` for a manual release. Inspection and promotion also require `--deployment <id>`. Staging and promotion require a new `--journal <private-file>`, and promotion also requires `--qualification <private-file>`. The protected configuration supplies `teamId`, `projectId`, `expectedProductionId` and `requiredCheckId`. Staging and promotion check the same release range from production and its domains as `Deploy Vercel`, at the start and again before the request, and stop if it changed. They refuse when production isn't the configured `expectedProductionId`. They refuse while production is rolled back; release over a rollback by dispatching `Deploy Vercel` with `supersede_rollback`. Set scoped `VERCEL_TOKEN` and `VERCEL_ORG_ID` credentials in the protected operator environment, and keep these files, credentials and journals outside the repository.

A runtime qualification receipt records the app, deployment ID, source revision, timestamp, inspected configuration hash, `runtimeQualified: true` and passing `checks`: `applicationSmoke`; `guidePictures`, which passes when `node apps/fitness/scripts/check-guide-assets.ts https://<staged host> --bypass-env <NAME>` succeeds against the staged deployment; and `recordsContract`, the staged deployment's `/api/contract` reply as `{"status": 200, "body": {"highest", "minimum", "deployment"}}`, where `deployment` is the staged deployment's ID, `highest` is the `appContract` its source declares and `minimum` is from 1 to `highest`. A deployment answers it only once `schema.sql` is applied. The operator records these results after testing the exact deployment.

Manual promotion checks GitHub's results directly and rejects unsuccessful, ambiguous or unknown blocking results. After an accepted request, verify the deployment, the domain, protections and the automatic-assignment setting. An uncertain request keeps its one-use journal for inspection before any further action.

Release from a clean, committed tree after its checks pass. Review evidence belongs to its exact revision. Run production migrations through their reviewed release procedure.
