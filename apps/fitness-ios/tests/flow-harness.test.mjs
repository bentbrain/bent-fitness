import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { post, resetHarness } from "../scripts/flow-harness.mjs";

const servers = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

/** Listens on a free local port and returns the server's origin. */
async function listen(server) {
  servers.push(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

/** A harness that accepts each connection and never answers. */
async function silentHarness() {
  const sockets = [];
  const server = createTcpServer((socket) => sockets.push(socket));
  const close = server.close.bind(server);
  server.close = (callback) => {
    for (const socket of sockets) socket.destroy();
    return close(callback);
  };
  return { origin: await listen(server), sockets };
}

/** A harness that closes each connection as soon as it accepts it. */
async function closingHarness() {
  let count = 0;
  const server = createTcpServer((socket) => {
    count++;
    socket.destroy();
  });
  return { origin: await listen(server), connections: () => count };
}

async function elapsed(promise) {
  const start = Date.now();
  const error = await promise.then(
    () => null,
    (error) => error,
  );
  return { error, ms: Date.now() - start };
}

describe("the Simulator flows' harness reset", () => {
  test("fails when a harness accepts the connection and never answers, by the attempt's deadline", async () => {
    const { origin, sockets } = await silentHarness();
    const { error, ms } = await elapsed(resetHarness(origin, Date.now() + 400));
    expect(sockets.length).toBe(1);
    expect(error?.message).toBe(`The harness reset failed: ${origin}/__reset did not answer in time.`);
    expect(ms).toBeGreaterThanOrEqual(350);
    expect(ms).toBeLessThan(1500);
  });

  test("fails at once when the attempt's deadline has passed", async () => {
    const { origin, sockets } = await silentHarness();
    const { error, ms } = await elapsed(resetHarness(origin, Date.now() - 1));
    expect(error?.message).toBe(`The harness reset failed: ${origin}/__reset did not answer in time.`);
    expect(sockets.length).toBe(0);
    expect(ms).toBeLessThan(200);
  });

  test("tries a closed connection again only while time is left before the attempt's deadline", async () => {
    const { origin, connections } = await closingHarness();
    // A try, a half-second pause and a second try leave under half a second, too little for another pause.
    const { error, ms } = await elapsed(resetHarness(origin, Date.now() + 800));
    expect(error?.message).toStartWith("The harness reset failed: ");
    expect(error?.message).not.toContain("did not answer in time");
    expect(connections()).toBe(2);
    expect(ms).toBeLessThan(800);
  });

  test("tries a closed connection three times in all", async () => {
    const { origin, connections } = await closingHarness();
    const { error, ms } = await elapsed(post(`${origin}/__reset`));
    expect(error).not.toBeNull();
    expect(connections()).toBe(3);
    expect(ms).toBeGreaterThanOrEqual(950);
  });

  test("sends the reset again on a new connection after the harness closes one", async () => {
    let requests = 0;
    const origin = await listen(
      createHttpServer((request, response) => {
        requests++;
        if (requests === 1) return request.socket.destroy();
        response.end("reset");
      }),
    );
    await resetHarness(origin, Date.now() + 5_000);
    expect(requests).toBe(2);
  });

  test("fails when the harness answers the reset with an error", async () => {
    const origin = await listen(
      createHttpServer((request, response) => {
        response.statusCode = 500;
        response.end();
      }),
    );
    const { error } = await elapsed(resetHarness(origin, Date.now() + 5_000));
    expect(error?.message).toBe("The harness reset answered 500.");
  });

  test("asks for the account a flow starts with", async () => {
    const urls = [];
    const origin = await listen(
      createHttpServer((request, response) => {
        urls.push(`${request.method} ${request.url}`);
        response.statusCode = 204;
        response.end();
      }),
    );
    await resetHarness(origin, Date.now() + 5_000, "today=run");
    await resetHarness(origin, Date.now() + 5_000);
    expect(urls).toEqual(["POST /__reset?today=run", "POST /__reset"]);
  });

  test("runs inside each flow's attempt, so a failed reset fails that attempt and the retry rules apply", () => {
    const flows = readFileSync(new URL("../scripts/flows.mjs", import.meta.url), "utf8");
    const attempt = flows.slice(flows.indexOf("const attempt = async"), flows.indexOf("for (const step of steps)"));
    const tried = attempt.indexOf("    try {\n");
    const reset = attempt.indexOf("if (step !== fresh) await resetHarness(origin, end, step.account);");
    expect(tried).toBeGreaterThan(attempt.indexOf("not enough of the time budget is left"));
    expect(reset).toBeGreaterThan(tried);
    // The reset comes before Fitness is installed again for the flow.
    expect(reset).toBeLessThan(attempt.indexOf('run("xcrun", ["simctl", "install", udid, appPath]'));
    expect(attempt.indexOf("    } catch (error) {\n")).toBeGreaterThan(reset);
    expect(flows.match(/resetHarness\(/g)).toHaveLength(1);
    expect(flows).not.toContain("/__reset");
  });

  test("is left out only of the first flow's first attempt, whose account the harness starts with before the Simulator boots", () => {
    const flows = readFileSync(new URL("../scripts/flows.mjs", import.meta.url), "utf8");
    const fresh = flows.indexOf("let fresh = steps.find((step) => step.app);");
    const started = flows.indexOf('spawn("bun", ["test", "tests/ios-simulator.harness.test.ts"');
    expect(fresh).toBeGreaterThan(flows.indexOf("const steps = ["));
    expect(started).toBeGreaterThan(fresh);
    expect(flows.indexOf('FITNESS_IOS_SIM_ACCOUNT: fresh?.account ?? "",')).toBeGreaterThan(started);
    // The harness answers before the Simulator boots.
    expect(flows.indexOf("await waitForHarness();")).toBeLessThan(flows.indexOf('run("xcrun", ["simctl", "boot"'));
    // The first app attempt clears `fresh`, so a retry and every later flow reset.
    const attempt = flows.slice(flows.indexOf("const attempt = async"), flows.indexOf("for (const step of steps)"));
    const reset = attempt.indexOf("if (step !== fresh) await resetHarness(origin, end, step.account);");
    expect(attempt.indexOf("fresh = undefined;")).toBeGreaterThan(reset);
    expect(attempt.indexOf("fresh = undefined;")).toBeLessThan(attempt.indexOf('run("xcrun", ["simctl", "install"'));
    expect(flows.match(/^ *fresh = /gm)).toEqual(["        fresh = "]);
  });

  test("tells Search the account it starts with, so the flow doesn't reset the harness again", () => {
    const flows = readFileSync(new URL("../scripts/flows.mjs", import.meta.url), "utf8");
    expect(flows).toContain('const accounts = { testSearchRunActionsKeepTheOpenRunForm: "today=run" };');
    expect(flows).toContain('TEST_RUNNER_FITNESS_SIM_ACCOUNT: step.account ?? ""');
    const search = readFileSync(
      new URL("../tools/health-seed/SimulatorFlows/SearchRunFormFlow.swift", import.meta.url),
      "utf8",
    );
    // Run on its own, without that variable, the flow resets the harness to the same account.
    expect(search).toContain('if ProcessInfo.processInfo.environment["FITNESS_SIM_ACCOUNT"] == "today=run" { return }');
    expect(search).toContain('appending(queryItems: [URLQueryItem(name: "today", value: "run")])');
  });
});

describe("the Simulator flows' Health Seed", () => {
  const flows = new URL("../tools/health-seed/SimulatorFlows/", import.meta.url);
  const sources = readdirSync(flows)
    .filter((name) => name.endsWith(".swift"))
    .map((name) => ({ name, text: readFileSync(new URL(name, flows), "utf8") }));
  /** A source's code, without its comments. */
  const code = (text) => text.replace(/\/\/.*$/gm, "");

  test("is launched by its bundle identifier, never through xcodebuild as the test target's app", () => {
    for (const { name, text } of sources)
      expect({ name, launches: code(text).includes("XCUIApplication()") }).toEqual({ name, launches: false });
    const sheet = sources.find(({ name }) => name === "HealthSheet.swift").text;
    expect(sheet).toContain('XCUIApplication(bundleIdentifier: "build.bent.fitness.healthseed")');
    const seeders = sources.filter(({ text }) => text.includes("HealthSheet.seed(")).map(({ name }) => name);
    expect(seeders.sort()).toEqual(["SeedTests.swift", "SyncFlowTests.swift"]);
    for (const name of seeders)
      expect(sources.find((source) => source.name === name).text).toContain("HealthSheet.seeder()");
  });

  test("enters Search's run duration on a ready number pad and checks it exactly", () => {
    const search = code(sources.find(({ name }) => name === "SearchRunFormFlow.swift").text);
    const enter = search.slice(search.indexOf("private func enter("), search.indexOf("private func openFromSearch("));
    const order = [
      "field.tap()",
      'NSPredicate(format: "hasKeyboardFocus == true"), field',
      "app.keyboards.keys[",
      'app.buttons["Close keyboard"]',
      "for key in keys { key.tap() }",
      'NSPredicate(format: "value == %@", digits), field',
    ].map((step) => enter.indexOf(step));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // Key events sent with typeText can be undone by the keyboard's state sync on the iOS 27.2 Simulator.
    expect(search).not.toContain("typeText(");
    // The duration stays exact through Done and both Search actions.
    expect(search).toContain('let duration = "47"');
    expect(search).toContain('NSPredicate(format: "exists == false"), app.keyboards.firstMatch');
    expect(search).toContain("minutes.value as? String == duration");
    expect(search.match(/checkNewForm\(app, from: "[^"]+", keeping: duration\)/g)).toHaveLength(2);
    expect(search).not.toContain(".contains(");
  });

  test("asks again only after waiting well past the minute the access sheet can take", () => {
    const sheet = sources.find(({ name }) => name === "HealthSheet.swift").text;
    const stall = Number(sheet.match(/static func seed\([^)]*stall: TimeInterval = (\d+)\)/)?.[1]);
    expect(stall).toBeGreaterThanOrEqual(120);
    // Every caller keeps the default, and the seeding step still has time for more than one request.
    expect(sources.some(({ text }) => /HealthSheet\.seed\([^)]*stall:/.test(text))).toBe(false);
    const seedTimeout = Number(
      sources
        .find(({ name }) => name === "SeedTests.swift")
        .text.match(/HealthSheet\.seed\(app, timeout: (\d+)\)/)?.[1],
    );
    expect(seedTimeout).toBeGreaterThan(2 * stall);
  });
});
