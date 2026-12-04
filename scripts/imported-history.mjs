import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// This repository's history up to `importedAs` was filtered from
// bentbrain/bent-mono, where Fitness was released before it moved here.
// SOURCE_PROVENANCE.json records the import and the commits of the last
// releases made there. Each release check in this repository starts from the
// imported commit until this repository has a release of its own. Before the
// import was recorded, bent-mono's own release checks confirmed that every
// pull request merged there after those releases carries its review evidence.

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHA = /^[a-f0-9]{40}$/;
export const ORIGIN_REPOSITORY = "bentbrain/bent-mono";
const ORIGIN_URL = `https://github.com/${ORIGIN_REPOSITORY}`;
const RELEASES = ["website", "ios", "databaseMigrate", "databaseRaise"];

const invalid = () => {
  throw new Error(
    "SOURCE_PROVENANCE.json has no valid record of the bent-mono import.",
  );
};

/**
 * The bent-mono import: `revision` (the bent-mono commit it was filtered
 * from), `importedAs` (that commit in this repository), `repositoryId`
 * (bent-mono's GitHub repository ID) and `releases`, the bent-mono commits of
 * the last website, TestFlight, migration and contract raise releases.
 */
export function loadImport(root = DEFAULT_ROOT) {
  let provenance;
  try {
    provenance = JSON.parse(
      readFileSync(join(root, "SOURCE_PROVENANCE.json"), "utf8"),
    );
  } catch {
    invalid();
  }
  const matches = Array.isArray(provenance?.imports)
    ? provenance.imports.filter((item) => item?.repository === ORIGIN_URL)
    : [];
  if (matches.length !== 1) invalid();
  const [record] = matches;
  if (
    !SHA.test(record.revision ?? "") ||
    !SHA.test(record.importedAs ?? "") ||
    !Number.isSafeInteger(record.repositoryId) ||
    record.repositoryId <= 0 ||
    !record.releases ||
    typeof record.releases !== "object" ||
    Object.keys(record.releases).sort().join() !==
      [...RELEASES].sort().join() ||
    RELEASES.some((name) => !SHA.test(record.releases[name] ?? ""))
  )
    invalid();
  return {
    revision: record.revision,
    importedAs: record.importedAs,
    repositoryId: record.repositoryId,
    releases: { ...record.releases },
  };
}

/**
 * The imported commit, as this checkout resolves it, so that only a commit in
 * this repository's history starts a release range.
 */
export function importedReleaseStart(root = DEFAULT_ROOT) {
  const { importedAs } = loadImport(root);
  let resolved = "";
  try {
    resolved = execFileSync(
      "git",
      ["rev-parse", "--verify", `${importedAs}^{commit}`],
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim();
  } catch {
    resolved = "";
  }
  if (resolved !== importedAs)
    throw new Error("The imported commit is missing from the checkout.");
  return importedAs;
}

/**
 * Whether `deployment` is one of the project's bent-mono production
 * deployments: a production Git deployment of this Vercel project, built from
 * bent-mono's main before the import. Each of them shipped through bent-mono's
 * release checks, and the pull requests merged there up to the import carry
 * their review evidence, so a release over any of them, such as after an
 * Instant Rollback to an older one, starts at the imported commit.
 */
export function isImportedProductionDeployment(
  deployment,
  deploymentId,
  project,
  imported,
) {
  const source = deployment?.gitSource;
  return (
    Boolean(imported) &&
    deployment?.id === deploymentId &&
    deployment.project?.id === project?.id &&
    deployment.team?.id === project.accountId &&
    deployment.name === project.name &&
    deployment.target === "production" &&
    source?.type === "github" &&
    source.ref === "main" &&
    SHA.test(source.sha ?? "") &&
    source.repoId === imported.repositoryId &&
    deployment.meta?.githubCommitOrg === "bentbrain" &&
    deployment.meta.githubCommitRepo === "bent-mono" &&
    deployment.meta.githubCommitSha === source.sha
  );
}
