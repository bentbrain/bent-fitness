import { expect, test } from "bun:test";
import {
  RaiseRefused,
  checkTestFlight,
  githubApi,
  baselineTestFlight,
  loggedBuild,
  raiseArguments,
} from "../scripts/contract-raise";
import { github, releaseLog, run, sha } from "./raise-fakes";

// A baseline release that declares no contract a test raises to.
const noBaseline = {
  sha: sha("0"),
  buildNumber: 1,
  recordsContract: 1,
  url: "https://github.com/bentbrain/bent-mono/actions/runs/1",
};

test("a raise names its contract and the TestFlight build testers can install", () => {
  const parsed = { target: 5, testflightBuild: 15 };
  expect(raiseArguments(["5", "--testflight-build", "15"])).toEqual(parsed);
  expect(raiseArguments(["--testflight-build", "15", "5"])).toEqual(parsed);
  expect(() => raiseArguments(["5"])).toThrow("--testflight-build");
  expect(() => raiseArguments(["5", "--testflight-build"])).toThrow(
    "--testflight-build",
  );
  expect(() => raiseArguments(["5", "--testflight-build", "x"])).toThrow(
    "--testflight-build",
  );
  for (const args of [
    [],
    ["five"],
    ["1"],
    ["5", "6"],
    ["5.5"],
    ["5", "--vercel-config", "file"],
    ["5", "--production-frozen"],
  ])
    expect(() => raiseArguments([...args, "--testflight-build", "15"])).toThrow(
      "Usage: bun run contract:raise",
    );
});

test("the build number is the one the archive check logged", () => {
  expect(loggedBuild(releaseLog("15"))).toBe("15");
  // Earlier releases built on EAS and logged the build's ID too.
  expect(
    loggedBuild(
      '2026-11-29T06:31:04.3525900Z {"status":"built","buildId":"84e456e8","version":"1.0.0","buildNumber":"14"}',
    ),
  ).toBe("14");
  // Two different build numbers in one log read as none.
  expect(
    loggedBuild(
      releaseLog("15") +
        '\n2026-11-29T08:48:34.6Z {"status":"built","version":"1.0.0","buildNumber":"16"}',
    ),
  ).toBeUndefined();
  expect(loggedBuild(releaseLog("15").replace('"built"', '"failed"'))).toBe(
    undefined,
  );
  expect(loggedBuild("")).toBeUndefined();
});

test("TestFlight needs the build a successful iOS release of a main commit that declares the contract submitted", async () => {
  const { gh, calls } = github([run(sha("b"), 2), run(sha("a"), 1)], {
    [sha("b")]: { contract: 5, build: "15" },
    [sha("a")]: { contract: 4, build: "14" },
  });
  expect(await checkTestFlight(5, 15, gh, noBaseline)).toEqual({
    sha: sha("b"),
    url: "https://github.com/bentbrain/bent-fitness/actions/runs/2",
  });
  expect(calls[0]).toBe(
    "repos/bentbrain/bent-fitness/actions/workflows/deploy-fitness-ios.yml/runs?branch=main&event=workflow_dispatch&status=success&per_page=100",
  );
  expect(calls).toContain("repos/bentbrain/bent-fitness/actions/runs/2/jobs");
  expect(calls).toContain("repos/bentbrain/bent-fitness/actions/jobs/20/logs");

  // A build number that run didn't submit is refused, with the ones it did.
  await expect(checkTestFlight(5, 14, gh, noBaseline)).rejects.toThrow(
    "TestFlight build 14 isn't one a successful Deploy Fitness iOS run submitted for records contract 5. Those runs submitted 15.",
  );
  // Builds that declare an older contract don't count.
  await expect(
    checkTestFlight(
      5,
      14,
      github([run(sha("a"), 1)], { [sha("a")]: { contract: 4, build: "14" } })
        .gh,
      noBaseline,
    ),
  ).rejects.toThrow(
    "GitHub has no successful Deploy Fitness iOS run of a main commit that declares records contract 5.",
  );
  // Neither do failed runs, runs from other branches, commits not on main,
  // or runs whose submission didn't succeed.
  for (const [changes, options] of [
    [{ conclusion: "failure" }, {}],
    [{ head_branch: "t3/fitness" }, {}],
    [{ event: "push" }, {}],
    [{}, { compare: "diverged" }],
    [{}, { submitted: false }],
  ] as const)
    await expect(
      checkTestFlight(
        5,
        15,
        github([{ ...run(sha("c"), 3), ...changes }], {
          [sha("c")]: { contract: 5, build: "15", ...options },
        }).gh,
        noBaseline,
      ),
    ).rejects.toThrow(RaiseRefused);
  expect(
    (
      await checkTestFlight(
        5,
        16,
        github([run(sha("e"), 4)], {
          [sha("e")]: { contract: 6, build: "16", compare: "identical" },
        }).gh,
        noBaseline,
      )
    ).sha,
  ).toBe(sha("e"));
  // Runs that build and submit in separate jobs count through their submit job.
  const split = github([run(sha("f"), 5)], {
    [sha("f")]: { contract: 5, build: "17", job: "submit" },
  });
  expect(await checkTestFlight(5, 17, split.gh, noBaseline)).toEqual({
    sha: sha("f"),
    url: "https://github.com/bentbrain/bent-fitness/actions/runs/5",
  });
  expect(split.calls).toContain(
    "repos/bentbrain/bent-fitness/actions/jobs/50/logs",
  );
  expect(split.calls).not.toContain(
    "repos/bentbrain/bent-fitness/actions/jobs/51/logs",
  );
  // A job by any other name doesn't count, even with a submit step.
  await expect(
    checkTestFlight(
      5,
      17,
      github([run(sha("f"), 5)], {
        [sha("f")]: { contract: 5, build: "17", job: "deploy" },
      }).gh,
      noBaseline,
    ),
  ).rejects.toThrow(RaiseRefused);
});

test("a newer run whose TestFlight log can't be read is ruled out, and older runs still count", async () => {
  const { gh, calls } = github([run(sha("c"), 3), run(sha("b"), 2)], {
    [sha("c")]: { contract: 5, build: "16", unreadableLog: true },
    [sha("b")]: { contract: 5, build: "15" },
  });
  expect(await checkTestFlight(5, 15, gh, noBaseline)).toEqual({
    sha: sha("b"),
    url: "https://github.com/bentbrain/bent-fitness/actions/runs/2",
  });
  expect(calls).toContain("repos/bentbrain/bent-fitness/actions/jobs/30/logs");
  expect(calls).toContain("repos/bentbrain/bent-fitness/actions/jobs/20/logs");

  // When no readable run submitted the build, the refusal names the run
  // whose log GitHub didn't serve.
  await expect(checkTestFlight(5, 14, gh, noBaseline)).rejects.toThrow(
    "The readable Deploy Fitness iOS logs don't confirm TestFlight build 14 for records contract 5. They show builds 15. GitHub didn't serve the TestFlight job log of run 3. Run the raise again once GitHub serves it.",
  );
  await expect(
    checkTestFlight(
      5,
      16,
      github([run(sha("c"), 3)], {
        [sha("c")]: { contract: 5, build: "16", unreadableLog: true },
      }).gh,
      noBaseline,
    ),
  ).rejects.toThrow(
    "The readable Deploy Fitness iOS logs don't confirm TestFlight build 16 for records contract 5. GitHub didn't serve the TestFlight job log of run 3. Run the raise again once GitHub serves it.",
  );
  // A baseline build comes from the repository's record, so the refusal
  // names it apart from the builds the readable logs show.
  const baseline = {
    sha: sha("8"),
    buildNumber: 41,
    recordsContract: 9,
    url: "https://github.com/bentbrain/bent-mono/actions/runs/7",
  };
  await expect(
    checkTestFlight(
      5,
      16,
      github([run(sha("c"), 3)], {
        [sha("c")]: { contract: 5, build: "16", unreadableLog: true },
      }).gh,
      baseline,
    ),
  ).rejects.toThrow(
    "The readable Deploy Fitness iOS logs don't confirm TestFlight build 16 for records contract 5. The release baseline records build 41. GitHub didn't serve the TestFlight job log of run 3. Run the raise again once GitHub serves it.",
  );
  await expect(checkTestFlight(5, 14, gh, baseline)).rejects.toThrow(
    "The readable Deploy Fitness iOS logs don't confirm TestFlight build 14 for records contract 5. They show builds 15. The release baseline records build 41. GitHub didn't serve the TestFlight job log of run 3. Run the raise again once GitHub serves it.",
  );
});

test("the baseline's TestFlight release counts as evidence", async () => {
  const baseline = {
    sha: sha("8"),
    buildNumber: 41,
    recordsContract: 9,
    url: "https://github.com/bentbrain/bent-mono/actions/runs/7",
  };
  const { gh, calls } = github([run(sha("a"), 1)], {
    [sha("a")]: { contract: 4, build: "14" },
  });
  expect(await checkTestFlight(9, 41, gh, baseline)).toEqual({
    sha: sha("8"),
    url: "https://github.com/bentbrain/bent-mono/actions/runs/7",
  });
  expect(await checkTestFlight(8, 41, gh, baseline)).toEqual({
    sha: sha("8"),
    url: "https://github.com/bentbrain/bent-mono/actions/runs/7",
  });
  // The baseline needs no GitHub read, so a failing lookup of a newer run
  // doesn't stand in the way.
  expect(calls).toEqual([]);
  // Another build number, or a contract the build doesn't declare, doesn't
  // count.
  await expect(checkTestFlight(9, 40, gh, baseline)).rejects.toThrow(
    "TestFlight build 40 isn't one a successful Deploy Fitness iOS run submitted for records contract 9. Those runs submitted 41.",
  );
  await expect(checkTestFlight(10, 41, gh, baseline)).rejects.toThrow(
    "GitHub has no successful Deploy Fitness iOS run of a main commit that declares records contract 10.",
  );
  // The repository records the release.
  expect(baselineTestFlight()).toEqual({
    sha: expect.stringMatching(/^[0-9a-f]{40}$/),
    buildNumber: 41,
    recordsContract: 9,
    url: expect.stringMatching(
      /^https:\/\/github\.com\/bentbrain\/bent-mono\/actions\/runs\/\d+$/,
    ),
  });
});

test("a DATABASE_URL the command can't use never shows in its output", async () => {
  const secret = crypto.randomUUID();
  for (const url of [
    `postgres://raiser:${secret}@[::1`,
    `not a url raiser ${secret}`,
    // Well formed, at a port nothing answers.
    `postgres://raiser:${secret}@127.0.0.1:1/fitness`,
  ]) {
    const child = Bun.spawn(
      [
        process.execPath,
        new URL("../scripts/contract-raise.ts", import.meta.url).pathname,
        "5",
        "--testflight-build",
        "15",
      ],
      {
        env: { ...process.env, DATABASE_URL: url },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(code).toBe(1);
    const output = out + err;
    for (const part of [secret, "raiser", "127.0.0.1:1", "::1"])
      expect(output).not.toContain(part);
    expect(output).toContain(
      "See apps/fitness/README.md, Raising the records contract, for what to do next.",
    );
  }
});

test("gh runs without debug settings, and a failure never shows what it printed", async () => {
  const { mkdtemp, writeFile, chmod, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const directory = await mkdtemp(join(tmpdir(), "fitness-gh-"));
  const leak =
    "https://pipelines.actions.githubusercontent.com/logs?sig=synthetic-token-9z";
  const path = process.env.PATH;
  const debug = process.env.GH_DEBUG;
  try {
    const fake = join(directory, "gh");
    process.env.PATH = `${directory}:${path ?? ""}`;
    process.env.GH_DEBUG = "api";
    // A gh that prints a signed URL and fails.
    await writeFile(
      fake,
      `#!/bin/sh\necho "${leak}" >&2\necho "${leak}"\nexit 1\n`,
    );
    await chmod(fake, 0o755);
    const failed = await githubApi(
      "repos/bentbrain/bent-fitness/actions/runs",
    ).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RaiseRefused);
    expect(failed instanceof Error ? failed.message : "").toBe(
      "GitHub didn't answer a TestFlight run check (gh exited 1).",
    );
    expect(String(failed)).not.toContain("synthetic-token-9z");
    // GH_DEBUG doesn't reach gh.
    await writeFile(fake, `#!/bin/sh\necho "\${GH_DEBUG:-unset}"\n`);
    expect(await githubApi("repos/bentbrain/bent-fitness")).toBe("unset\n");
  } finally {
    process.env.PATH = path;
    if (debug === undefined) delete process.env.GH_DEBUG;
    else process.env.GH_DEBUG = debug;
    await rm(directory, { recursive: true, force: true });
  }
});

test("the workflow token stays on GitHub when the TestFlight log redirects to storage", async () => {
  const path = "repos/bentbrain/bent-fitness/actions/jobs/20/logs";
  const download =
    "https://productionresultssa13.blob.core.windows.net/actions/log?sig=synthetic";
  const requests: { url: string; init: RequestInit }[] = [];
  const originalToken = process.env.GH_TOKEN;
  process.env.GH_TOKEN = "synthetic-github-token";
  try {
    const log = await githubApi(path, true, undefined, async (url, init) => {
      requests.push({ url, init });
      return url === `https://api.github.com/${path}`
        ? new Response(null, { status: 302, headers: { Location: download } })
        : new Response(releaseLog("15"));
    });
    expect(loggedBuild(log)).toBe("15");
    expect(requests.map(({ url, init }) => [url, init.redirect])).toEqual([
      [`https://api.github.com/${path}`, "manual"],
      [download, "error"],
    ]);
    expect(new Headers(requests[0]?.init.headers).get("Authorization")).toBe(
      "Bearer synthetic-github-token",
    );
    expect(new Headers(requests[1]?.init.headers).has("Authorization")).toBe(
      false,
    );

    const signedUrl = "https://unrelated.example/log?sig=synthetic";
    const failed = await githubApi(path, true, undefined, async (url) => {
      expect(url).toBe(`https://api.github.com/${path}`);
      return new Response(null, {
        status: 302,
        headers: { Location: signedUrl },
      });
    }).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RaiseRefused);
    expect(String(failed)).toContain("invalid TestFlight job log link");
    expect(String(failed)).not.toContain(signedUrl);
  } finally {
    if (originalToken === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = originalToken;
  }
});

test("Bun fetch tracing omits the workflow token and signed TestFlight log URL", async () => {
  const token = "synthetic-trace-token";
  const signature = "synthetic-trace-signature";
  const fixture = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      if (request.headers.get("Authorization") === `Bearer ${token}`)
        return new Response(null, {
          status: 302,
          headers: {
            Location: `https://productionresultssa13.blob.core.windows.net/log?sig=${signature}`,
          },
        });
      return new Response(releaseLog("15"));
    },
  });
  const script = new URL("../scripts/contract-raise.ts", import.meta.url)
    .pathname;
  try {
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `import { githubApi, loggedBuild } from ${JSON.stringify(script)};
         const log = await githubApi("repos/bentbrain/bent-fitness/actions/jobs/20/logs", true, undefined, (url, init) => {
           const { pathname, search } = new URL(url);
           return fetch(new URL(pathname + search, process.env.FIXTURE_ORIGIN), init);
         });
         console.log(loggedBuild(log));`,
      ],
      {
        env: {
          ...process.env,
          GH_TOKEN: token,
          BUN_CONFIG_VERBOSE_FETCH: "curl",
          FIXTURE_ORIGIN: fixture.url.href,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(code).toBe(0);
    expect(out.trim()).toBe("15");
    expect((out + err).includes(token)).toBe(false);
    expect((out + err).includes(signature)).toBe(false);
  } finally {
    await fixture.stop(true);
  }
});

test("GitHub's replies reach the output only as a checked build number and a link built from the run's number", async () => {
  const signed =
    "https://pipelines.actions.githubusercontent.com/x?sig=synthetic-sig-3q";
  // A run whose reply carries a signed URL in place of its link.
  const { gh } = github([{ ...run(sha("b"), 2), html_url: signed }], {
    [sha("b")]: { contract: 5, build: "15" },
  });
  const found = await checkTestFlight(5, 15, gh, noBaseline);
  expect(found).toEqual({
    sha: sha("b"),
    url: "https://github.com/bentbrain/bent-fitness/actions/runs/2",
  });
  // A log whose build number is a signed URL reads as no build.
  expect(loggedBuild(releaseLog(`15?sig=${signed}`))).toBeUndefined();
  const refused = await checkTestFlight(
    5,
    15,
    github([run(sha("c"), 3)], {
      [sha("c")]: { contract: 5, build: `16 ${signed}` },
    }).gh,
    noBaseline,
  ).catch((error: unknown) => (error instanceof Error ? error.message : ""));
  expect(refused).toBe(
    "GitHub has no successful Deploy Fitness iOS run of a main commit that declares records contract 5.",
  );
  expect(refused).not.toContain("synthetic-sig-3q");
});
