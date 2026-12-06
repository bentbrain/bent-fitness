import { describe, expect, test } from "bun:test";
import { takeSignInTicket } from "@bent/fitness-contracts/sign-in-handoff";
import type { SignInHandoffPath } from "@bent/fitness-contracts/sign-in-handoff";
import { signedInPage } from "../src/account/signed-in-page";
import { createApi } from "../src/data/api";

const origin = "https://fitness.example";
const page = (path: string) => {
  const url = new URL(path, origin);
  url.searchParams.set("owner", "user_a");
  return url;
};

/** A signed-in session whose tickets the test hands out. */
function account(owner: string | null = "user_a") {
  const state = { owner, generation: 1, requests: [] as SignInHandoffPath[], issued: 0 };
  return {
    state,
    deps: {
      signedIn: () => (state.owner ? { owner: state.owner, generation: state.generation } : null),
      current: (generation: number) => generation === state.generation,
      requestTicket: async (target: SignInHandoffPath) => {
        state.requests.push(target);
        return { ticket: `ticket-for-${target.slice(1)}-${++state.issued}` };
      },
    },
  };
}

describe("opening website pages signed in", () => {
  test("asks for a new ticket for each page and puts it in the fragment", async () => {
    const { deps, state } = account();
    const first = new URL(await signedInPage(page("/proposal"), "user_a", deps));
    const second = new URL(await signedInPage(page("/proposal"), "user_a", deps));
    expect(first.pathname).toBe("/proposal");
    expect(first.searchParams.get("owner")).toBe("user_a");
    expect(takeSignInTicket(first.hash).ticket).toBe("ticket-for-proposal-1");
    // Tickets are never reused.
    expect(takeSignInTicket(second.hash).ticket).toBe("ticket-for-proposal-2");
    expect(state.requests).toEqual(["/proposal", "/proposal"]);
  });

  test("keeps the deletion page's state and return details", async () => {
    const { deps } = account();
    const url = new URL("/delete-account", origin);
    url.search = new URLSearchParams({
      owner: "user_a",
      scheme: "build.bent.fitness",
      state: "a".repeat(48),
    }).toString();
    const opened = new URL(await signedInPage(url, "user_a", deps));
    expect(opened.search).toBe(url.search);
    expect(takeSignInTicket(opened.hash).ticket).toBe("ticket-for-delete-account-1");
  });

  test("opens the page as it is while signed out or signed in to another account", async () => {
    for (const owner of [null, "user_b"]) {
      const { deps, state } = account(owner);
      const url = page("/account");
      expect(await signedInPage(url, "user_a", deps)).toBe(url.href);
      expect(state.requests).toEqual([]);
    }
  });

  test("never asks for a ticket for another page", async () => {
    const { deps, state } = account();
    for (const path of ["/", "/settings", "/account/security"]) {
      const url = page(path);
      expect(await signedInPage(url, "user_a", deps)).toBe(url.href);
    }
    expect(state.requests).toEqual([]);
  });

  test("opens the page as it is when no ticket comes", async () => {
    const { deps } = account();
    const url = page("/account");
    const failing = { ...deps, requestTicket: async () => Promise.reject(new Error("offline")) };
    expect(await signedInPage(url, "user_a", failing)).toBe(url.href);
    const slow = { ...deps, waitMs: 10, requestTicket: () => new Promise<never>(() => undefined) };
    expect(await signedInPage(url, "user_a", slow)).toBe(url.href);
  });

  test("drops a ticket that arrives after the wait, before its timer fires", async () => {
    const { deps } = account();
    const url = page("/proposal");
    // The clock passes the wait while the reply is on its way.
    let clock = 0;
    const late = {
      ...deps,
      waitMs: 4000,
      now: () => clock,
      requestTicket: async (target: SignInHandoffPath) => {
        clock = 4000;
        return deps.requestTicket(target);
      },
    };
    expect(await signedInPage(url, "user_a", late)).toBe(url.href);
  });

  test("drops a ticket that arrives after the sign-in changed", async () => {
    const { deps, state } = account();
    const url = page("/account");
    const changing = {
      ...deps,
      requestTicket: async (target: SignInHandoffPath) => {
        const reply = await deps.requestTicket(target);
        state.generation = 2;
        return reply;
      },
    };
    expect(await signedInPage(url, "user_a", changing)).toBe(url.href);
  });
});

describe("the ticket request", () => {
  test("posts the page and reads the reply under the sign-in it started in", async () => {
    const state = { generation: 1 };
    const source = {
      token: async () => "token-1",
      invalidate: () => undefined,
      generation: () => state.generation,
    };
    const sent: { url: string; body: unknown; auth: string | null }[] = [];
    const api = createApi(origin, source, async (url, init) => {
      sent.push({
        url,
        body: JSON.parse(String(init?.body)),
        auth: new Headers(init?.headers).get("authorization"),
      });
      return Response.json({ ticket: "synthetic-ticket-0123456789abcdef", expiresAt: Date.now() + 60_000 });
    });
    const reply = await api.signInTicket("/account", 1);
    expect(reply.ticket).toBe("synthetic-ticket-0123456789abcdef");
    expect(sent).toEqual([
      { url: `${origin}/api/app/sign-in-ticket`, body: { target: "/account" }, auth: "Bearer token-1" },
    ]);
    state.generation = 2;
    await expect(api.signInTicket("/account", 1)).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });
});
