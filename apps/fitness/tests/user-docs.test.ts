import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { appContract } from "@bent/fitness-contracts";
import { weighInCopy } from "@bent/fitness-contracts/bodyweight";
import { defaultSettings } from "@bent/fitness-contracts/domain";
import { setupCopy } from "@bent/fitness-contracts/onboarding";
import {
  copyMealsLabel,
  repeatCopy,
} from "@bent/fitness-contracts/repeat-meals";
import { runCopy } from "@bent/fitness-contracts/running";
import { searchGroups } from "@bent/fitness-contracts/search";
import { editCopy, sessionCopy, weekCopy } from "@bent/fitness-contracts/week";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestParamsSchema } from "@modelcontextprotocol/sdk/types.js";
import { AjvJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/ajv";
import { docTopics } from "../src/doc-topics";
import { isPublicPage } from "../src/public-pages";
import { agentAccess, agentScopes } from "../src/server/auth";
import { createFitnessMcpServer } from "../src/server/mcp";

const guide = readFileSync(
  new URL("../docs/user-guide.md", import.meta.url),
  "utf8",
);
const mcp = readFileSync(new URL("../docs/mcp.md", import.meta.url), "utf8");

test("every guide has a unique public page and an entry in the topic directory", () => {
  const titles = Array.from(guide.matchAll(/^## (.+)$/gm), (match) => match[1]);
  expect(docTopics.map((topic) => topic.title)).toEqual([
    ...titles,
    mcp.split("\n")[0].slice(2),
  ]);
  expect(new Set(docTopics.map((topic) => topic.slug)).size).toBe(
    docTopics.length,
  );
  for (const topic of docTopics)
    expect(isPublicPage("/docs/" + topic.slug)).toBe(true);
  expect(isPublicPage("/docs/unknown")).toBe(false);
});

test("Get support matches the support page and the Settings links", () => {
  const section = guide.split("### Get support\n")[1]?.split("\n## ")[0];
  if (!section) throw new Error("Expected a Get support section");
  const page = readFileSync(
    new URL("../src/routes/support.tsx", import.meta.url),
    "utf8",
  );
  const email = /const supportEmail = "([^"]+)"/.exec(page)?.[1];
  if (!email) throw new Error("Expected the support page's email address");
  expect(section).toContain(`[${email}](mailto:${email})`);
  expect(section).toContain("(https://fitness.bent.build/support)");
  expect(section).toContain("(https://fitness.bent.build/privacy)");
  expect(isPublicPage("/support")).toBe(true);
  expect(isPublicPage("/privacy")).toBe(true);
  const web = readFileSync(
    new URL("../src/components/settings.tsx", import.meta.url),
    "utf8",
  );
  const iphone = readFileSync(
    new URL(
      "../../fitness-ios/src/screens/settings/SettingsScreen.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  const signIn = readFileSync(
    new URL("../../fitness-ios/src/screens/SignInScreen.tsx", import.meta.url),
    "utf8",
  );
  for (const label of ["Privacy policy", "Support"]) {
    expect(section).toContain(`**${label}**`);
    expect(web).toContain(`>${label}</span>`);
    expect(iphone).toContain(`label="${label}"`);
    expect(signIn).toContain(`label="${label}"`);
  }
});

test("the user guide covers shared pages, setup choices and recording controls", () => {
  const today = "2026-01-05";
  const pages = searchGroups({
    settings: defaultSettings(today, "UTC"),
    records: [],
    today,
    query: "",
    storedContract: appContract,
  }).find((group) => group.title === "Go to");
  if (!pages) throw new Error("Expected Go to results in byo.fitness search");
  for (const label of [
    ...pages.results.map((result) => result.title),
    setupCopy.choose.template.title,
    setupCopy.choose.manual.title,
    setupCopy.choose.assistant.title,
    runCopy.edit,
    runCopy.schedule,
    runCopy.save,
    weighInCopy.save,
  ])
    expect(guide).toContain(`**${label}**`);
});

test("Change your week names the controls for moving and saving sessions", () => {
  const section = guide.split("## Change your week\n")[1]?.split("\n## ")[0];
  for (const label of [
    editCopy.edit,
    editCopy.moveHere,
    weekCopy.rest,
    editCopy.duplicate,
    editCopy.delete,
    sessionCopy.add,
    sessionCopy.addRun,
    sessionCopy.addStructuredRun,
    editCopy.undo,
    editCopy.redo,
    editCopy.save,
    editCopy.cancel,
    editCopy.continue,
    weekCopy.reset,
    weekCopy.schedule,
  ])
    expect(section).toContain(`**${label}**`);
});

test("Train with Apple Watch names the switch that mutes its announcements", () => {
  const section = guide
    .split("### Train with Apple Watch\n")[1]
    ?.split("\n### ")[0];
  expect(section).toContain(`**Settings → ${runCopy.audio}**`);
  expect(section).toContain(`**${runCopy.muteWatch}**`);
});

test("Save and copy meals names the Copy meals controls", () => {
  const section = guide
    .split("### Save and copy meals\n")[1]
    ?.split("\n## ")[0];
  for (const label of [
    repeatCopy.open,
    repeatCopy.copyTo,
    repeatCopy.recent,
    repeatCopy.byDate,
    repeatCopy.loggedOn,
    copyMealsLabel(2, "2026-01-05", "2026-01-05"),
  ])
    expect(section).toContain(`**${label}**`);
});

// The first columns identify each row. The last column is free-form guidance.
function table(heading: string) {
  const lines = mcp.split("\n");
  const header = lines.findIndex((line) => line.startsWith(`| ${heading} `));
  if (header < 0) throw new Error(`Missing ${heading} table in docs/mcp.md`);
  const rows: string[][] = [];
  for (const line of lines.slice(header + 2)) {
    if (!line.startsWith("|")) break;
    rows.push(
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim().replaceAll("`", "")),
    );
  }
  expect(rows.length).toBeGreaterThan(0);
  return rows;
}

test("the guide lists the MCP, discovery and assistant guide routes", () => {
  const routes = new URL("../src/routes/", import.meta.url);
  const endpoints: string[] = [];
  for (const file of readdirSync(routes)) {
    if (!file.endsWith(".ts")) continue;
    const source = readFileSync(new URL(file, routes), "utf8");
    if (
      !source.includes("../server/mcp-http") &&
      !source.includes("../server/guide")
    )
      continue;
    const path = /createFileRoute\(\s*"([^"]+)"/.exec(source)?.[1];
    if (!path) throw new Error(`Missing route for ${file}`);
    // The stateless MCP handler answers GET and DELETE with 405.
    for (const [, method] of source.matchAll(
      /\b(GET|POST|OPTIONS|DELETE|PUT|PATCH):/g,
    )) {
      if (path === "/api/mcp" && (method === "GET" || method === "DELETE"))
        continue;
      endpoints.push(`${method} ${path}`);
    }
  }
  expect(
    table("Method and path")
      .map(([endpoint]) => endpoint)
      .sort(),
  ).toEqual(endpoints.sort());
  expect(mcp).toContain("https://fitness.bent.build/api/mcp");
});

const scopes = Object.values(agentScopes);
test("the MCP guide lists every connection scope", () => {
  expect(
    table("Scope")
      .map(([name]) => name)
      .sort(),
  ).toEqual([...scopes].sort());
});

async function discover(grant: string[]) {
  const permissions = {
    read: grant.includes(agentScopes.read),
    write: grant.includes(agentScopes.write),
    targets: grant.includes(agentScopes.targets),
    plan: grant.includes(agentScopes.plan),
  };
  expect(agentAccess("oauth_token", grant)).toEqual(permissions);
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "docs", version: "1" });
  const server = createFitnessMcpServer("test", {
    connectionId: "test",
    ...permissions,
  });
  try {
    await Promise.all([server.connect(remote), client.connect(local)]);
    const { tools } = await client.listTools();
    const prompts = client.getServerCapabilities()?.prompts
      ? (await client.listPrompts()).prompts
      : [];
    return { tools, prompts };
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}

for (let mask = 1; mask < 2 ** scopes.length; mask++) {
  const grant = scopes.filter((_, index) => mask & (1 << index));
  test(`MCP guide matches discovery with ${grant.join(" + ")}`, async () => {
    const allowed = ([, access]: string[]) =>
      grant.length === scopes.length ||
      access === "Any" ||
      access
        .split(" + ")
        .every((name) => grant.some((scope) => scope === `fitness:${name}`));
    const { tools, prompts } = await discover(grant);
    expect(
      table("Prompt")
        .filter(allowed)
        .map(([name]) => name)
        .sort(),
    ).toEqual(prompts.map((prompt) => prompt.name).sort());
    const documented = table("Tool")
      .filter(allowed)
      .map(([name, , inputs]) => ({
        name,
        required: inputs === "-" ? [] : inputs.split(", ").sort(),
      }));
    const offered = tools.map(({ name, inputSchema }) => ({
      name,
      required: [...(inputSchema.required ?? [])].sort(),
    }));
    const byName = (a: { name: string }, b: { name: string }) =>
      a.name.localeCompare(b.name);
    expect(documented.sort(byName)).toEqual(offered.sort(byName));
  });
}

test("the MCP examples fit the advertised schemas without running the tools", async () => {
  const { tools } = await discover(scopes);
  const validator = new AjvJsonSchemaValidator();
  const examples = [...mcp.matchAll(/```json\n([\s\S]+?)\n```/g)];
  expect(examples.length).toBeGreaterThan(0);
  for (const [, json] of examples) {
    const call = CallToolRequestParamsSchema.parse(JSON.parse(json));
    const tool = tools.find((item) => item.name === call.name);
    if (!tool) throw new Error(`Unknown example tool ${call.name}`);
    const result = validator.getValidator(tool.inputSchema)(call.arguments);
    if (!result.valid) throw new Error(`${call.name}: ${result.errorMessage}`);
  }
});

test("the Apple Health guide covers opt-in directions and partial meals", () => {
  for (const label of [
    "Import from Apple Health",
    "Save to Apple Health",
    "Nutrition",
    "Strength workouts",
    "From today",
    "Sync now",
  ])
    expect(guide).toContain("**" + label + "**");
  expect(guide).toContain("Calories and protein are enough");
  expect(guide).toContain("Even with run imports off");
  expect(guide).toContain("To stop sync remotely");
  expect(mcp).toContain(
    "imported food names, nutrients and strength summaries",
  );
});

test("the widget steps name every setting in Edit Widget", () => {
  const swift = readFileSync(
    new URL(
      "../../fitness-ios/modules/workout-activity/ios/Extension/WidgetChoices.swift",
      import.meta.url,
    ),
    "utf8",
  );
  const section = guide.split("### Add widgets")[1]?.split("\n### ")[0] ?? "";
  const labels = [
    ...swift.matchAll(/@Parameter\(title: "([^"]+)"/g),
    ...swift.matchAll(/^ {4}\.\w+: "([^"]+)",$/gm),
  ].map((match) => match[1]);
  expect(labels).toHaveLength(11);
  for (const label of labels) expect(section).toContain(`**${label}**`);
});
