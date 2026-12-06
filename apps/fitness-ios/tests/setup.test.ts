import { expect, test } from "bun:test";
import { setupAvailability } from "../src/account/setup-availability";

const endpoint = "https://fitness.example.org/api/mcp";

test("offers assistant setup with the connector URL the website sends", () => {
  expect(setupAvailability({ publicSignup: true, assistantSetup: true, assistantEndpoint: endpoint })).toEqual({
    publicSignup: true,
    assistantEndpoint: endpoint,
  });
});

test("offers no assistant setup without a usable connector URL", () => {
  for (const data of [
    { publicSignup: false, assistantSetup: false, assistantEndpoint: endpoint },
    { publicSignup: false, assistantSetup: true },
    { publicSignup: false, assistantSetup: true, assistantEndpoint: null },
    { publicSignup: false, assistantSetup: true, assistantEndpoint: "http://fitness.example.org/api/mcp" },
  ])
    expect(setupAvailability(data)?.assistantEndpoint).toBeNull();
});

test("ignores an answer it can't read", () => {
  expect(setupAvailability(null)).toBeNull();
  expect(setupAvailability({ publicSignup: "yes", assistantSetup: true })).toBeNull();
});
