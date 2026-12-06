import { describe, expect, test } from "bun:test";
import {
  SignInTicketReply,
  SignInTicketRequest,
  isSignInHandoffPath,
  signInHandoffCopy,
  signInHandoffPaths,
  takeSignInTicket,
  withSignInTicket,
} from "../src/sign-in-handoff";

const ticket = "synthetic-ticket-0123456789abcdef";

describe("sign-in handoff", () => {
  test("allows only the pages the app opens", () => {
    expect([...signInHandoffPaths]).toEqual([
      "/proposal",
      "/account",
      "/delete-account",
      "/setup-assistant",
    ]);
    for (const path of signInHandoffPaths)
      expect(isSignInHandoffPath(path)).toBe(true);
    for (const path of [
      "/",
      "/proposal/",
      "/account/api-keys",
      "//evil.example/proposal",
      "https://evil.example/proposal",
      "/sign-in",
      "",
    ])
      expect(isSignInHandoffPath(path)).toBe(false);
  });

  test("ticket requests name an allowed page and nothing else", () => {
    expect(SignInTicketRequest.safeParse({ target: "/account" }).success).toBe(
      true,
    );
    for (const body of [
      { target: "/settings" },
      { target: "https://evil.example/account" },
      { target: "/account", redirect: "https://evil.example" },
      {},
    ])
      expect(SignInTicketRequest.safeParse(body).success).toBe(false);
  });

  test("replies carry a URL-safe ticket", () => {
    expect(
      SignInTicketReply.safeParse({ ticket, expiresAt: 1_700_000_000_000 })
        .success,
    ).toBe(true);
    for (const bad of ["short", `${ticket}#x`, `${ticket} x`, "a".repeat(5000)])
      expect(
        SignInTicketReply.safeParse({ ticket: bad, expiresAt: 1 }).success,
      ).toBe(false);
  });

  test("puts the ticket in the fragment, which reads back unchanged", () => {
    const url = new URL("https://fitness.bent.build/proposal?owner=user_1");
    const handed = withSignInTicket(url, ticket);
    expect(handed.search).toBe("?owner=user_1");
    expect(handed.pathname).toBe("/proposal");
    expect(handed.hash).not.toBe("");
    expect(url.hash).toBe("");
    expect(takeSignInTicket(handed.hash)).toEqual({ ticket, hash: "" });
  });

  test("never puts an unusable ticket in a URL", () => {
    const url = new URL("https://fitness.bent.build/account?owner=user_1");
    expect(withSignInTicket(url, "bad ticket&owner=user_2").href).toBe(
      url.href,
    );
  });

  test("removes the ticket and keeps the rest of the fragment", () => {
    expect(takeSignInTicket(`#fitness_ticket=${ticket}&tab=1`)).toEqual({
      ticket,
      hash: "#tab=1",
    });
    expect(takeSignInTicket("#tab=1")).toEqual({
      ticket: null,
      hash: "#tab=1",
    });
    expect(takeSignInTicket("")).toEqual({ ticket: null, hash: "" });
  });

  test("removes an unusable or repeated ticket without using it", () => {
    expect(takeSignInTicket("#fitness_ticket=a%20b")).toEqual({
      ticket: null,
      hash: "",
    });
    expect(
      takeSignInTicket(`#fitness_ticket=${ticket}&fitness_ticket=${ticket}`),
    ).toEqual({ ticket: null, hash: "" });
  });

  test("words each outcome", () => {
    expect(signInHandoffCopy).toEqual({
      checking: "Loading account…",
      signingIn: "Signing you in…",
      expired: "Your sign-in from the app has expired. Sign in to continue.",
      unavailable:
        "Fitness couldn't sign you in from the app. Check your connection, or sign in to continue.",
      verify: "Sign in to continue. Your account asks for its second factor.",
    });
  });
});
