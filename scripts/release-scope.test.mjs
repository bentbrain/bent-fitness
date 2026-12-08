import assert from "node:assert/strict";
import test from "node:test";
import {
  appInputDirectories,
  isAppAffected,
  loadApplications,
  previousWorkflowSha,
} from "./release-scope.mjs";

const base = "a".repeat(40);
const head = "b".repeat(40);

function runTimes(id, updated = id) {
  const start = Date.parse("2026-06-01T00:00:00Z");
  return {
    created_at: new Date(start + id * 60_000).toISOString(),
    updated_at: new Date(start + updated * 60_000).toISOString(),
  };
}

function fakeGit(
  files,
  { headSha = head, isAncestor = true, unavailable = false } = {},
) {
  return (command, args) => {
    assert.equal(command, "git");
    if (unavailable) throw new Error("git unavailable");
    if (args.includes("--show-toplevel")) return "/repo\n";
    if (args.includes("rev-parse")) return `${headSha}\n`;
    if (args.includes("merge-base")) {
      if (!isAncestor) throw new Error("not ancestor");
      return "";
    }
    assert.deepEqual(args, [
      "-C",
      "/repo",
      "diff",
      "--name-only",
      "-z",
      "--no-renames",
      base,
      head,
    ]);
    return files.length ? files.join("\0") + "\0" : "";
  };
}

test("resolves the website's exact workspace dependency directories", () => {
  const apps = Object.fromEntries(
    loadApplications().map((app) => [app.name, app]),
  );
  assert.deepEqual(Object.keys(apps), ["fitness"]);
  assert.deepEqual(appInputDirectories(apps.fitness), [
    "apps/fitness",
    "packages/design-tokens",
    "packages/fitness-contracts",
    "packages/ui",
  ]);
});

test("isolates website, iPhone and package changes accurately", () => {
  const affected = (files) =>
    isAppAffected("fitness", base, head, { execute: fakeGit(files) }).affected;
  // Website, shared contract and shared control changes affect the website.
  for (const file of [
    "apps/fitness/src/components/plan-proposal.tsx",
    "packages/fitness-contracts/src/proposal.ts",
    "packages/ui/src/button.tsx",
    "packages/design-tokens/src/tokens.css",
  ])
    assert.equal(affected([file]), true, file);
  // The iPhone app is not a website input.
  assert.equal(
    affected(["apps/fitness-ios/src/screens/week/RunTimeline.tsx"]),
    false,
  );
  // scripts/vercel-bun.mjs installs and builds the website.
  assert.equal(affected(["scripts/vercel-bun.mjs"]), true);
  // The shared setup action does not build the Vercel website.
  assert.equal(affected([".github/actions/setup/action.yml"]), false);
  // CI, release and documentation changes do not redeploy the website.
  assert.equal(
    affected([
      ".github/workflows/deploy-vercel.yml",
      ".github/workflows/deploy-fitness-ios.yml",
      "scripts/release-scope.mjs",
      "scripts/release-vercel.mjs",
      "scripts/release-vercel-ci.mjs",
      "scripts/release-scope.test.mjs",
      "README.md",
      "AGENTS.md",
      "SOURCE_PROVENANCE.json",
      "release-baseline.json",
      "deployments.json",
    ]),
    false,
  );
  // Root dependency changes affect the website.
  assert.equal(affected(["bun.lock"]), true);
  assert.equal(affected(["package.json"]), true);
});

test("skips when base equals head and fails safe when history is invalid or unavailable", () => {
  assert.deepEqual(
    isAppAffected("fitness", head, head, {
      execute: () => {
        throw new Error("should not invoke git when base === head");
      },
    }),
    {
      app: "fitness",
      base: head,
      head,
      affected: false,
      reason: "already deployed at head",
      matchedFiles: [],
    },
  );
  for (const badBase of [null, undefined, "", "0".repeat(40), "main"]) {
    assert.equal(
      isAppAffected("fitness", badBase, head, { execute: fakeGit([]) })
        .affected,
      true,
    );
  }
  assert.equal(
    isAppAffected("fitness", base, head, {
      execute: fakeGit([], { isAncestor: false }),
    }).affected,
    true,
  );
  assert.equal(
    isAppAffected("fitness", base, head, {
      execute: fakeGit([], { headSha: base }),
    }).affected,
    true,
  );
  assert.equal(
    isAppAffected("fitness", base, head, {
      execute: fakeGit([], { unavailable: true }),
    }).affected,
    true,
  );
  assert.equal(
    isAppAffected("unknown-app", base, head, { execute: fakeGit([]) }).affected,
    true,
  );
});

test("previousWorkflowSha ignores skipped runs, treats failed/uncertain runs as affected, and bounds job lookups", async () => {
  const deployStep = "Deploy without replacing provisioned runtime secrets";
  const skippedSha = "c".repeat(40);
  const sha = await previousWorkflowSha("deploy-fitness-database.yml", {
    deployStep,
    currentRunId: "200",
    api: async (path) => {
      if (path.includes("/runs?")) {
        return {
          workflow_runs: [
            {
              id: 200,
              ...runTimes(200),
              run_attempt: 1,
              display_title: `Deploy JP (${head})`,
              status: "completed",
              conclusion: "success",
              head_branch: "main",
              path: ".github/workflows/deploy-fitness-database.yml",
              head_sha: head,
              repository: { full_name: "bentbrain/bent-fitness" },
              head_repository: { full_name: "bentbrain/bent-fitness" },
            },
            {
              // Skipped no-op run whose outer head_sha already moved to `head`.
              id: 199,
              ...runTimes(199),
              run_attempt: 1,
              display_title: `Deploy JP (${skippedSha})`,
              status: "completed",
              conclusion: "success",
              head_branch: "main",
              path: ".github/workflows/deploy-fitness-database.yml",
              head_sha: head,
              repository: { full_name: "bentbrain/bent-fitness" },
              head_repository: { full_name: "bentbrain/bent-fitness" },
            },
            {
              // Actual deployed run whose deploy step succeeded for `base`.
              id: 197,
              ...runTimes(197),
              run_attempt: 1,
              display_title: `Deploy JP (${base})`,
              status: "completed",
              conclusion: "success",
              head_branch: "main",
              path: ".github/workflows/deploy-fitness-database.yml",
              head_sha: skippedSha,
              repository: { full_name: "bentbrain/bent-fitness" },
              head_repository: { full_name: "bentbrain/bent-fitness" },
            },
          ],
        };
      }
      if (path.includes("/runs/199/attempts/1/jobs")) {
        return {
          total_count: 1,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: deployStep,
                  status: "completed",
                  conclusion: "skipped",
                },
              ],
            },
          ],
        };
      }
      if (path.includes("/runs/197/attempts/1/jobs")) {
        return {
          total_count: 1,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: deployStep,
                  status: "completed",
                  conclusion: "success",
                },
              ],
            },
          ],
        };
      }
      throw new Error(`Unexpected API path ${path}`);
    },
  });
  assert.equal(sha, base);

  // A newer failed run leaves production state uncertain and returns null so reverts deploy.
  const afterFailure = await previousWorkflowSha(
    "deploy-fitness-database.yml",
    {
      deployStep,
      api: async () => ({
        workflow_runs: [
          {
            id: 301,
            ...runTimes(301),
            run_attempt: 1,
            display_title: `Deploy JP (${skippedSha})`,
            status: "completed",
            conclusion: "failure",
            head_branch: "main",
            path: ".github/workflows/deploy-fitness-database.yml",
            head_sha: skippedSha,
            repository: { full_name: "bentbrain/bent-fitness" },
            head_repository: { full_name: "bentbrain/bent-fitness" },
          },
          {
            id: 300,
            ...runTimes(300),
            run_attempt: 1,
            display_title: `Deploy JP (${base})`,
            status: "completed",
            conclusion: "success",
            head_branch: "main",
            path: ".github/workflows/deploy-fitness-database.yml",
            head_sha: base,
            repository: { full_name: "bentbrain/bent-fitness" },
            head_repository: { full_name: "bentbrain/bent-fitness" },
          },
        ],
      }),
    },
  );
  assert.equal(afterFailure, null);

  // A no-op rerun (run_attempt > 1) whose latest attempt skipped may hide an earlier deployed attempt.
  const afterRerunSkip = await previousWorkflowSha(
    "deploy-fitness-database.yml",
    {
      deployStep,
      api: async (path) => {
        if (path.includes("/runs?")) {
          return {
            workflow_runs: [
              {
                id: 401,
                ...runTimes(401),
                run_attempt: 2,
                display_title: `Deploy JP (${skippedSha})`,
                status: "completed",
                conclusion: "success",
                head_branch: "main",
                path: ".github/workflows/deploy-fitness-database.yml",
                head_sha: head,
                repository: { full_name: "bentbrain/bent-fitness" },
                head_repository: { full_name: "bentbrain/bent-fitness" },
              },
              {
                id: 400,
                ...runTimes(400),
                run_attempt: 1,
                display_title: `Deploy JP (${base})`,
                status: "completed",
                conclusion: "success",
                head_branch: "main",
                path: ".github/workflows/deploy-fitness-database.yml",
                head_sha: base,
                repository: { full_name: "bentbrain/bent-fitness" },
                head_repository: { full_name: "bentbrain/bent-fitness" },
              },
            ],
          };
        }
        return {
          total_count: 1,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: deployStep,
                  status: "completed",
                  conclusion: "skipped",
                },
              ],
            },
          ],
        };
      },
    },
  );
  assert.equal(afterRerunSkip, null);

  // Incomplete job evidence (empty jobs array or non-completed job) returns null.
  const incompleteJobs = await previousWorkflowSha(
    "deploy-fitness-database.yml",
    {
      deployStep,
      api: async (path) => {
        if (path.includes("/runs?")) {
          return {
            workflow_runs: [
              {
                id: 501,
                ...runTimes(501),
                run_attempt: 1,
                display_title: `Deploy JP (${skippedSha})`,
                status: "completed",
                conclusion: "success",
                head_branch: "main",
                path: ".github/workflows/deploy-fitness-database.yml",
                head_sha: head,
                repository: { full_name: "bentbrain/bent-fitness" },
                head_repository: { full_name: "bentbrain/bent-fitness" },
              },
            ],
          };
        }
        assert.equal(path.includes("/runs/501/attempts/1/jobs"), true);
        return { jobs: [] };
      },
    },
  );
  assert.equal(incompleteJobs, null);

  // Long skip streaks stop at maxJobLookups without exhausting the API budget.
  let jobCalls = 0;
  const skippedStreak = Array.from({ length: 30 }, (_, i) => ({
    id: 1000 - i,
    ...runTimes(1000 - i),
    run_attempt: 1,
    display_title: `Deploy JP (${skippedSha})`,
    status: "completed",
    conclusion: "success",
    head_branch: "main",
    path: ".github/workflows/deploy-fitness-database.yml",
    head_sha: head,
    repository: { full_name: "bentbrain/bent-fitness" },
    head_repository: { full_name: "bentbrain/bent-fitness" },
  }));
  const bounded = await previousWorkflowSha("deploy-fitness-database.yml", {
    deployStep,
    maxJobLookups: 5,
    api: async (path) => {
      if (path.includes("/runs?")) return { workflow_runs: skippedStreak };
      jobCalls++;
      return {
        total_count: 1,
        jobs: [
          {
            status: "completed",
            conclusion: "success",
            steps: [
              { name: deployStep, status: "completed", conclusion: "skipped" },
            ],
          },
        ],
      };
    },
  });
  assert.equal(bounded, null);
  assert.equal(jobCalls, 5);

  for (const app of ["fitness"]) {
    const workflow = `deploy-${app}.yml`;
    const carried = await previousWorkflowSha(workflow, {
      deployStep,
      maxJobLookups: 1,
      api: async (path) => {
        if (path.includes("/runs?")) {
          return {
            workflow_runs: skippedStreak.map((item) => ({
              ...item,
              path: `.github/workflows/${workflow}`,
            })),
          };
        }
        assert.match(path, /\/runs\/1000\/attempts\/1\/jobs/);
        return {
          total_count: 2,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: `Confirm unchanged deployment (${base})`,
                  status: "completed",
                  conclusion: "success",
                },
              ],
            },
            { status: "completed", conclusion: "skipped" },
          ],
        };
      },
    });
    assert.equal(carried, base);
    assert.equal(
      isAppAffected(app, carried, head, { execute: fakeGit(["README.md"]) })
        .affected,
      false,
    );
  }

  // A jobs reply whose count doesn't match its jobs is not evidence.
  for (const total_count of [undefined, null, "1", 0, 2]) {
    const result = await previousWorkflowSha("deploy-fitness-database.yml", {
      deployStep,
      api: async (path) => {
        if (path.includes("/runs?"))
          return {
            workflow_runs: [
              {
                id: 600,
                ...runTimes(600),
                run_attempt: 1,
                display_title: `Deploy JP (${base})`,
                status: "completed",
                conclusion: "success",
                head_branch: "main",
                path: ".github/workflows/deploy-fitness-database.yml",
                head_sha: base,
                repository: { full_name: "bentbrain/bent-fitness" },
                head_repository: { full_name: "bentbrain/bent-fitness" },
              },
            ],
          };
        const reply = {
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: deployStep,
                  status: "completed",
                  conclusion: "success",
                },
              ],
            },
          ],
        };
        if (total_count !== undefined) reply.total_count = total_count;
        return reply;
      },
    });
    assert.equal(result, null, String(total_count));
  }

  await assert.rejects(
    previousWorkflowSha("../bad.yml", { deployStep, api: async () => ({}) }),
    /Invalid workflow filename/,
  );
  await assert.rejects(
    previousWorkflowSha("deploy-fitness-database.yml", {
      api: async () => ({}),
    }),
    /deploy step name is required/,
  );
});

test("JP and Toolbar refresh when an older run failed after a newer no-op", async () => {
  for (const [app, deployStep] of [
    ["jp", "Deploy without replacing provisioned runtime secrets"],
    ["toolbar", "Release retained frontend and API Worker"],
  ]) {
    const workflow = `deploy-${app}.yml`;
    const common = {
      status: "completed",
      head_branch: "main",
      path: `.github/workflows/${workflow}`,
      display_title: `Deploy (${base})`,
      repository: { full_name: "bentbrain/bent-fitness" },
      head_repository: { full_name: "bentbrain/bent-fitness" },
    };
    const skip = {
      ...common,
      id: 102,
      ...runTimes(102, 105),
      run_attempt: 1,
      conclusion: "success",
    };
    const failed = {
      ...common,
      id: 101,
      ...runTimes(101, 106),
      run_attempt: 2,
      conclusion: "failure",
    };
    for (const updated of [failed.updated_at, skip.updated_at, undefined]) {
      const result = await previousWorkflowSha(workflow, {
        deployStep,
        api: async (path) => {
          assert.match(path, /\/runs\?/);
          return {
            total_count: 2,
            workflow_runs: [skip, { ...failed, updated_at: updated }],
          };
        },
      });
      assert.equal(result, null);
    }

    const olderFailure = { ...failed, ...runTimes(101, 104) };
    const carried = await previousWorkflowSha(workflow, {
      deployStep,
      maxJobLookups: 1,
      api: async (path) => {
        if (path.includes("/runs?")) {
          return { total_count: 2, workflow_runs: [skip, olderFailure] };
        }
        assert.match(path, /\/runs\/102\/attempts\/1\/jobs/);
        return {
          total_count: 1,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: `Confirm unchanged deployment (${base})`,
                  status: "completed",
                  conclusion: "success",
                },
              ],
            },
          ],
        };
      },
    });
    assert.equal(carried, base);
    assert.equal(
      await previousWorkflowSha(workflow, {
        deployStep,
        currentRunAttempt: "2",
        api: () => assert.fail("A rerun cannot trust a carried SHA"),
      }),
      null,
    );

    // GitHub's creation ordering can put the last active attempt on page two.
    const pageOne = Array.from({ length: 100 }, (_, i) => ({
      ...skip,
      id: 201 - i,
      ...runTimes(201 - i),
    }));
    const pages = [];
    const result = await previousWorkflowSha(workflow, {
      deployStep,
      api: async (path) => {
        if (path.includes("/jobs?"))
          // Page one alone would carry this baseline forward.
          return {
            total_count: 1,
            jobs: [
              {
                status: "completed",
                conclusion: "success",
                steps: [
                  {
                    name: `Confirm unchanged deployment (${base})`,
                    status: "completed",
                    conclusion: "success",
                  },
                ],
              },
            ],
          };
        const page = Number(
          new URLSearchParams(path.split("?")[1]).get("page"),
        );
        pages.push(page);
        return {
          total_count: 101,
          workflow_runs:
            page === 1 ? pageOne : [{ ...failed, ...runTimes(101, 202) }],
        };
      },
    });
    assert.deepEqual(pages, [1, 2]);
    assert.equal(result, null);

    const changingHistory = await previousWorkflowSha(workflow, {
      deployStep,
      api: async (path) => {
        if (path.endsWith("&page=1"))
          return { total_count: 101, workflow_runs: pageOne };
        if (path.endsWith("&page=2"))
          return { total_count: 100, workflow_runs: [] };
        if (path.includes("/jobs?")) return { jobs: [] };
        assert.fail("A shifting history cannot provide a safe baseline");
      },
    });
    assert.equal(changingHistory, null);

    const count = 1_000;
    const newerSkip = { ...skip, updated_at: "2026-07-10T00:00:00Z" };
    const cappedHistory = Array.from({ length: count }, (_, i) => ({
      ...newerSkip,
      ...runTimes(count - i),
      id: count - i,
      ...(i === 0 ? { updated_at: newerSkip.updated_at } : {}),
    }));
    for (const reportedTotal of [count, count + 1]) {
      let jobsLookups = 0;
      const refreshed = await previousWorkflowSha(workflow, {
        deployStep,
        api: async (path) => {
          if (path.includes("/runs?")) {
            const page = Number(
              new URLSearchParams(path.split("?")[1]).get("page"),
            );
            return {
              total_count: reportedTotal,
              workflow_runs: cappedHistory.slice((page - 1) * 100, page * 100),
            };
          }
          jobsLookups++;
          return {
            total_count: 1,
            jobs: [
              {
                status: "completed",
                conclusion: "success",
                steps: [
                  {
                    name: `Confirm unchanged deployment (${base})`,
                    status: "completed",
                    conclusion: "success",
                  },
                ],
              },
            ],
          };
        },
      });
      // A complete listing past 1,000 runs is usable; a short one is not.
      assert.equal(refreshed, reportedTotal === count ? base : null);
      assert.equal(jobsLookups, 1);
    }

    // A long history is read only until the unread runs are too old to have
    // been active after the newest baseline.
    const dayMs = 24 * 60 * 60 * 1000;
    const newest = Date.parse("2026-07-10T00:00:00Z");
    const longHistory = Array.from({ length: 5_000 }, (_, i) => ({
      ...newerSkip,
      id: 10_000 - i,
      created_at: new Date(newest - (i * dayMs) / 10).toISOString(),
      updated_at: new Date(newest - (i * dayMs) / 10).toISOString(),
    }));
    const pagesRead = [];
    const bounded = await previousWorkflowSha(workflow, {
      deployStep,
      api: async (path) => {
        if (path.includes("/runs?")) {
          assert.ok(!path.includes("branch="), "the listing is not capped");
          const page = Number(
            new URLSearchParams(path.split("?")[1]).get("page"),
          );
          pagesRead.push(page);
          return {
            total_count: longHistory.length,
            workflow_runs: longHistory.slice((page - 1) * 100, page * 100),
          };
        }
        return {
          total_count: 1,
          jobs: [
            {
              status: "completed",
              conclusion: "success",
              steps: [
                {
                  name: `Confirm unchanged deployment (${base})`,
                  status: "completed",
                  conclusion: "success",
                },
              ],
            },
          ],
        };
      },
    });
    assert.equal(bounded, base);
    // Ten runs a day: 66 days of runs fill seven pages.
    assert.deepEqual(pagesRead, [1, 2, 3, 4, 5, 6, 7]);
  }
});
