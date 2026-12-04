import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// release-baseline.json records where releases from this repository start.
// Fitness was released from bentbrain/bent-mono until its history up to
// `importedAs` was filtered into this repository. The file holds the commit
// that import made here and the last releases made in bent-mono: the website
// deployment production serves, the TestFlight build and the records
// contract. Release range checks start at the imported commit until a
// workflow has a release of its own, so every pull request merged here needs
// its own review evidence.

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHA = /^[a-f0-9]{40}$/;
const DEPLOYMENT = /^dpl_[A-Za-z0-9]+$/;
const RUN = /^https:\/\/github\.com\/bentbrain\/bent-mono\/actions\/runs\/\d+$/;
const positive = (value) => Number.isSafeInteger(value) && value > 0;

const invalid = () => {
  throw new Error("release-baseline.json is missing or invalid.");
};

/** The release baseline, checked field by field. */
export function loadBaseline(root = DEFAULT_ROOT) {
  let baseline;
  try {
    baseline = JSON.parse(
      readFileSync(join(root, "release-baseline.json"), "utf8"),
    );
  } catch {
    invalid();
  }
  if (
    !SHA.test(baseline?.importedAs ?? "") ||
    baseline.source?.repository !== "https://github.com/bentbrain/bent-mono" ||
    !SHA.test(baseline.source.revision ?? "") ||
    !DEPLOYMENT.test(baseline.website?.deployment ?? "") ||
    !SHA.test(baseline.website.commit ?? "") ||
    !positive(baseline.ios?.testFlightBuild) ||
    !positive(baseline.ios.recordsContract) ||
    !SHA.test(baseline.ios.commit ?? "") ||
    !RUN.test(baseline.ios.run ?? "") ||
    !positive(baseline.database?.recordsContract) ||
    !SHA.test(baseline.database.migrate ?? "") ||
    !SHA.test(baseline.database.raise ?? "")
  )
    invalid();
  return baseline;
}

/**
 * The imported commit, as this checkout resolves it, so that only a commit in
 * this repository's history starts a release range.
 */
export function baselineReleaseStart(root = DEFAULT_ROOT) {
  const { importedAs } = loadBaseline(root);
  let resolved = "";
  try {
    resolved = execFileSync(
      "git",
      ["rev-parse", "--verify", `${importedAs}^{commit}`],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    resolved = "";
  }
  if (resolved !== importedAs)
    throw new Error("The imported commit is missing from the checkout.");
  return importedAs;
}

/**
 * Whether `deployment` is the baseline's website deployment: the production
 * deployment of this Vercel project that bent-mono's last website release
 * made, with Git source and metadata naming the recorded commit.
 */
export function isBaselineDeployment(
  deployment,
  deploymentId,
  project,
  baseline,
) {
  const source = deployment?.gitSource;
  return (
    Boolean(baseline) &&
    deploymentId === baseline.website.deployment &&
    deployment?.id === deploymentId &&
    deployment.project?.id === project?.id &&
    deployment.team?.id === project.accountId &&
    deployment.name === project.name &&
    deployment.target === "production" &&
    source?.type === "github" &&
    source.ref === "main" &&
    source.sha === baseline.website.commit &&
    deployment.meta?.githubCommitOrg === "bentbrain" &&
    deployment.meta.githubCommitRepo === "bent-mono" &&
    deployment.meta.githubCommitSha === source.sha
  );
}
