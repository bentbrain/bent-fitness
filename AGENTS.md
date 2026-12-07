# bent Fitness

Use Bun for dependency management and scripts. Keep one root bun.lock.

This repository is public. Never commit credentials, private content, personal health or account data, source photos, operational exports, local state, or private deployment records. Use synthetic fixtures and protected configuration.

Write public documentation, interface text, metadata and PR copy around current features, behavior and required actions. Keep internal scope decisions in private task notes. Use plain, affirmative descriptions while preserving precise error guidance, legal meaning and authorization requirements. Apply the unslop writing guidance before publishing.

Design tokens live in packages/design-tokens and shared React controls in packages/ui. Validate every consumer when changing a shared package.

Run affected application checks and the public-source audit before publishing. Preserve every existing quality, independent review, security and release gate. Production deployment requires the established guarded release route and qualification.

Use pull requests and conventional commits. Changes to application, server, shared package or release code need an independent Sol review of the final head against the current base, recorded as the `Independent review` status; CI-only and documentation-only changes merge once their checks pass. Never bypass protections or fabricate review statuses.

SOURCE_PROVENANCE.json records the import from bentbrain/bent-mono, and release-baseline.json records the last releases made there; release ranges start from its imported commit until each release workflow has a release in this repository. Keep both accurate, and keep pull request references in imported history pointing to bent-mono.

Require zero raw CodeQL findings across the repository. Keep every query and the original SARIF report. Swift analysis of the iPhone app runs in the Fitness iOS Verification workflow after merge and nightly, and TestFlight builds don't wait for it.

The Fitness website and iPhone app share their wording, layout, interactions and rules. Use `.agents/skills/fitness-platform-parity` for any user-visible change to `apps/fitness` or `apps/fitness-ios`.

The signed-out landing page (`apps/fitness/src/components/landing.tsx`) shows what Fitness does on the website, iPhone and Apple Watch. Keep it accurate. When a change alters a feature the page shows or names, including its wording, look, behaviour, availability or limits, update the landing page in the same pull request so its copy and illustrations match the shipped app. Remove claims about features that change or go away. Build its illustrations from the apps' own components and wording where you can, so they follow later changes.
