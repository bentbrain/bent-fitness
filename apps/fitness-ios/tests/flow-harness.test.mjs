import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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

  test("runs inside each flow's attempt, so a failed reset fails that attempt and the retry rules apply", () => {
    const flows = readFileSync(new URL("../scripts/flows.mjs", import.meta.url), "utf8");
    const attempt = flows.slice(flows.indexOf("const attempt = async"), flows.indexOf("for (const step of steps)"));
    const tried = attempt.indexOf("    try {\n");
    const reset = attempt.indexOf("await resetHarness(origin, end);");
    expect(tried).toBeGreaterThan(attempt.indexOf("not enough of the time budget is left"));
    expect(reset).toBeGreaterThan(tried);
    // The reset comes before Fitness is installed again for the flow.
    expect(reset).toBeLessThan(attempt.indexOf('run("xcrun", ["simctl", "install", udid, appPath]'));
    expect(attempt.indexOf("    } catch (error) {\n")).toBeGreaterThan(reset);
    expect(flows.match(/resetHarness\(/g)).toHaveLength(1);
    expect(flows).not.toContain("/__reset");
  });
});
