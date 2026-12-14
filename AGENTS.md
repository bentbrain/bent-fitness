# bent Fitness

Use Bun for dependency management and scripts. Keep one root bun.lock.

This repository is public. Never commit credentials, private content, personal health or account data, source photos, operational exports, local state, or private deployment records. Use synthetic fixtures and protected configuration.

Write public documentation, interface text, metadata and PR copy around current features, behavior and required actions. Keep internal scope decisions in private task notes. Use plain, affirmative descriptions while preserving precise error guidance, legal meaning and authorization requirements. Apply the unslop writing guidance before publishing.

Design tokens live in packages/design-tokens and shared React controls in packages/ui. Validate every consumer when changing a shared package.

Run affected application checks and the public-source audit before publishing. Preserve every existing quality, independent review, security and release gate. Production deployment requires the established guarded release route and qualification.

Use pull requests and conventional commits. Changes to `AGENTS.md` or to application, server, shared package or release code (including any change under `apps/`, `packages/` or `products/`, regardless of size) need an independent Sol review of the final head against the current base, recorded as the `Independent review` status; CI-only and other documentation-only pull requests merge once their checks pass. Never bypass protections or fabricate review statuses.

## User documentation

Every pull request that adds, changes or removes a user-facing feature must update the affected instructions in [the user guide](apps/fitness/docs/user-guide.md) or [the MCP guide](apps/fitness/docs/mcp.md) in the same pull request. This includes the website, iPhone, Apple Watch, shared rules, server behaviour, permission changes and releases that enable features. Cover changed labels, steps, defaults, limits, platform availability and what happens to existing data. Remove obsolete guidance. Verify the steps against each affected app and use synthetic examples.

The website publishes these Markdown files at `/docs`. Keep each topic reachable from the guide index, search and related instructions. When changing headings, check links and update the topic list in `apps/fitness/src/doc-topics.ts`. Verify the published pages at phone and desktop widths without signing in.

For assistant changes, check the MCP guide against the routes, scopes, tool schemas and prompts. Keep [the assistant reference](apps/fitness/docs/assistants.md) and `/llms.txt` in sync where they describe the change. Keep the tool inventory in the MCP guide and link to it elsewhere. Run `bun test tests/user-docs.test.ts` from `apps/fitness`. Extend the checks when a new feature has labels or contracts that can be verified automatically.

Identify the updated sections in the PR description, or explain why the user instructions still apply. Reviewers should check the instructions against the final behaviour and flag missing or inaccurate guidance before merge.

## Review bar and non-goals

Review and implement for people using Fitness normally on supported paths. Drop style nits, speculative edge cases and optional expansions rather than filing GitHub issues for them. File an issue only for a confirmed, realistic, user-impacting defect outside the current PR's scope, and label agent-filed issues `needs-triage`. Autonomous triage threads implement only issues the owner created or explicitly labelled `ready`.

Explicit non-goals for this repository:

- Release iPhone builds forward only: keep one-way SQLite upgrades without downgrade-compatibility mirrors for older builds.
- Keep date controls simple without pre-1900 or Julian-calendar workarounds.
- Rely on browser storage and account sync without leave-page blockers for broken `localStorage`.
- Keep auth and first-load handling straightforward without production retry loops meant to mask CI development-app rate limits.
- Handle normal offline sync conflicts without extra state machines for simultaneous same-second multi-device edits or midnight mid-keystroke draft retention.
- Use standard Unicode normalisation and single-pass duplicate naming without mirroring private dependency internals (such as `@ui-sdk/core` `foldText`) or multi-pass fixed-point loops.
- Keep phone layouts clean for real devices without 320px/Display-Zoom micro-layout workarounds unless a real phone breaks.

SOURCE_PROVENANCE.json records the import from bentbrain/bent-mono, and release-baseline.json records the last releases made there; release ranges start from its imported commit until each release workflow has a release in this repository. Keep both accurate, and keep pull request references in imported history pointing to bent-mono.

Require zero raw CodeQL findings across the repository. Keep every query and the original SARIF report. Swift analysis of the iPhone app runs in the Fitness iOS Verification workflow after merge and nightly, and TestFlight builds don't wait for it.

The Fitness website and iPhone app share their wording, layout, interactions and rules. Use `.agents/skills/fitness-platform-parity` for any user-visible change to `apps/fitness` or `apps/fitness-ios`.

Animate Bounce only with the character rig in `assets/fitness/ket/Source` or its exported frames. Keep still illustrations still. Never animate the whole drawing or its wrapper with CSS, SVG transforms or platform effects to simulate character movement. Respect Reduce Motion. For new motions, test that the relevant joints move relative to each other and use `expectRigMotion` on the affected web page.

The signed-out landing page (`apps/fitness/src/components/landing.tsx`) shows what Fitness does on the website, iPhone and Apple Watch. Keep it accurate. When a change alters a feature the page shows or names, including its wording, look, behaviour, availability or limits, update the landing page in the same pull request so its copy and illustrations match the shipped app. Remove claims about features that change or go away. Build its illustrations from the apps' own components and wording where you can, so they follow later changes.
