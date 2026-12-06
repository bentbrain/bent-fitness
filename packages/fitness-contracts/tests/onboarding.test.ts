import { expect, test } from "bun:test";
import { settingsSchema } from "../src/domain";
import {
  assistantClients,
  assistantConnector,
  assistantSetupCopy,
  firstPlan,
} from "../src/onboarding";

test("sets up a valid starter plan with the chosen goal and units", () => {
  const plan = firstPlan("Australia/Brisbane", "  Get stronger  ", "lb");
  expect(settingsSchema.parse(plan)).toMatchObject({
    goal: "Get stronger",
    units: "lb",
    timezone: "Australia/Brisbane",
  });
  expect(firstPlan("Australia/Brisbane", "  ", "kg")).toBeNull();
  expect(firstPlan("Australia/Brisbane", "a".repeat(161), "kg")).toBeNull();
});

test("offers each assistant with its connector help page, ending with any MCP client", () => {
  expect(assistantClients.map((client) => client.label)).toEqual([
    "Claude",
    "ChatGPT",
    "Other MCP client",
  ]);
  for (const client of assistantClients.slice(0, 2))
    expect(new URL(client.instructions ?? "").protocol).toBe("https:");
  expect(assistantClients.at(-1)?.instructions).toBeNull();
  expect(assistantSetupCopy.connect.instructions("ChatGPT")).toBe(
    "Connector instructions for ChatGPT",
  );
});

test("the setup prompt asks the assistant to read the profile and send a proposal to review", () => {
  const { prompt } = assistantSetupCopy.conversation;
  expect(prompt).toStartWith("Help me set up my training in Fitness.");
  expect(prompt).toContain("Read my profile first.");
  expect(prompt).toContain("give me the link to review the plan in Fitness.");
});

test("accepts only an HTTPS Fitness MCP endpoint as the connector URL", () => {
  expect(assistantConnector("https://fitness.example.org/api/mcp")).toBe(
    "https://fitness.example.org/api/mcp",
  );
  for (const value of [
    null,
    undefined,
    42,
    "",
    "not a url",
    "http://fitness.example.org/api/mcp",
    "https://fitness.example.org/api/mcp/",
    "https://fitness.example.org/mcp",
    "https://fitness.example.org/api/mcp?next=1",
    "https://fitness.example.org/api/mcp#top",
    "https://user:secret@fitness.example.org/api/mcp",
    "HTTPS://Fitness.example.org/api/mcp",
  ])
    expect(assistantConnector(value)).toBeNull();
});
