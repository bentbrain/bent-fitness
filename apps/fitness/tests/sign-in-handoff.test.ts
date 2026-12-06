import { Window } from "happy-dom";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { ClerkAPIResponseError } from "@clerk/shared/error";
import {
  signInHandoffCopy,
  signInTicketParam,
} from "@bent/fitness-contracts/sign-in-handoff";

// The gate runs in a browser; happy-dom supplies the document and history.
const browser = new Window({ url: "https://fitness.bent.build/" });
const names = ["window", "document", "navigator", "HTMLElement"] as const;
const previous = Object.fromEntries(
  names.map((name) => [name, Reflect.get(globalThis, name)]),
);
for (const name of names)
  Reflect.set(globalThis, name, Reflect.get(browser, name));
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
afterAll(async () => {
  for (const name of names) Reflect.set(globalThis, name, previous[name]);
  Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
  await browser.happyDOM.close();
});

const ticket = "synthetic-ticket-0123456789abcdef";
const owner = "user_a";

/**
 * A synthetic Clerk sign-in that answers a ticket with `answer`. A completed
 * sign-in adds its session to the browser's, as Clerk does. The ticket's
 * answer waits for `held`.
 */
function fakeSignIn(
  answer: "complete" | "needs_second_factor" | { error: unknown } | "throws",
  { held = Promise.resolve() }: { held?: Promise<void> } = {},
) {
  const calls = { ticket: [] as string[], finalize: 0, reset: 0 };
  const signIn = {
    status: null as string | null,
    async ticket({ ticket: value }: { ticket: string }) {
      calls.ticket.push(value);
      await held;
      if (answer === "throws") throw new TypeError("Failed to fetch");
      if (typeof answer === "object") return { error: answer.error };
      signIn.status = answer;
      if (answer === "complete")
        clerk.client.signedInSessions.push({ id: "sess_ticket" });
      return { error: null };
    },
    async finalize() {
      calls.finalize++;
      clerk.user = { id: owner };
      return { error: null };
    },
    async reset() {
      calls.reset++;
      signIn.status = null;
      return { error: null };
    },
  };
  return { signIn, calls };
}
const refusal = (status: number) =>
  new ClerkAPIResponseError("Clerk refused the ticket", {
    data: [{ code: "sign_in_token_invalid", message: "x", long_message: "x" }],
    status,
  });

// Clerk and the router, as the gate reads them.
const clerk = {
  loaded: false,
  status: "loading",
  user: null as { id: string } | null,
  client: { signedInSessions: [] as { id: string }[] },
  listeners: new Set<() => void>(),
  addListener(listener: () => void) {
    clerk.listeners.add(listener);
    return () => clerk.listeners.delete(listener);
  },
  on() {},
  off() {},
};
/** This browser's sessions, as the gate reads them from Clerk. */
const sessions = {
  active: () => clerk.user?.id ?? null,
  signedIn: () => clerk.client.signedInSessions,
};
/** Clears this browser's sessions. */
function signOut() {
  clerk.user = null;
  clerk.client.signedInSessions = [];
}
/** Another account signing in, in another tab. */
function otherTabSignsIn() {
  clerk.client.signedInSessions.push({ id: "sess_other" });
}
/** A wait that hasn't run out. */
const waiting = () => () => false;
/** Waits `ms` milliseconds. */
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let current = fakeSignIn("complete");
let location = { pathname: "/proposal", searchStr: `?owner=${owner}` };
mock.module("@clerk/tanstack-react-start", () => ({
  useClerk: () => clerk,
  useSignIn: () => ({ signIn: current.signIn }),
}));

const {
  captureSignInTicket,
  forgetSignInTicketForTests,
  handoffPage,
  redeemSignInTicket,
  setRedeemWaitForTests,
  SignInHandoff,
  stashKey,
  stripSignInTicketScript,
} = await import("../src/sign-in-handoff");
const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");

/** A fresh page at `url`. */
function page(url: string) {
  return new Window({ url });
}

describe("taking the ticket out of the address", () => {
  test("the head script names the ticket and where it sets it aside", () => {
    expect(stripSignInTicketScript).toContain(`[#&]${signInTicketParam}=/`);
    expect(stripSignInTicketScript).toContain(`(window,"${stashKey}"`);
  });

  test("the head script moves it out before any other script runs", () => {
    const win = page(
      `https://fitness.bent.build/proposal?owner=${owner}#fitness_ticket=${ticket}&tab=1`,
    );
    win.eval(stripSignInTicketScript);
    expect(win.location.href).toBe(
      `https://fitness.bent.build/proposal?owner=${owner}`,
    );
    captureSignInTicket(win);
    // The rest of the fragment comes back; the ticket doesn't.
    expect(win.location.hash).toBe("#tab=1");
    expect(Reflect.get(win, stashKey)).toBeUndefined();
  });

  test("the head script leaves other fragments alone", () => {
    const win = page("https://fitness.bent.build/history#entry-1");
    win.eval(stripSignInTicketScript);
    expect(win.location.hash).toBe("#entry-1");
    captureSignInTicket(win);
    expect(win.location.hash).toBe("#entry-1");
  });

  test("the head script notes when the page received the ticket", () => {
    const win = page(
      `https://fitness.bent.build/proposal?owner=${owner}#fitness_ticket=${ticket}`,
    );
    const before = performance.now();
    win.eval(stripSignInTicketScript);
    const set: unknown = Reflect.get(win, stashKey);
    expect(set).toEqual({
      hash: `#fitness_ticket=${ticket}`,
      at: expect.any(Number),
    });
    expect(Reflect.get(Object(set), "at")).toBeGreaterThanOrEqual(before);
    captureSignInTicket(win);
    forgetSignInTicketForTests();
  });

  test("a ticket still in the address is taken out too", () => {
    const win = page(
      `https://fitness.bent.build/account?owner=${owner}#fitness_ticket=${ticket}`,
    );
    captureSignInTicket(win);
    expect(win.location.href).toBe(
      `https://fitness.bent.build/account?owner=${owner}`,
    );
    forgetSignInTicketForTests();
  });
});

describe("pages the app opens signed in", () => {
  test("are the allowed pages that name their account", () => {
    expect(handoffPage("/proposal", `?owner=${owner}`)).toBe(true);
    expect(handoffPage("/account/", `?owner=${owner}`)).toBe(true);
    expect(
      handoffPage("/delete-account", `?owner=${owner}&scheme=x&state=y`),
    ).toBe(true);
    expect(handoffPage("/setup-assistant", `?owner=${owner}`)).toBe(true);
  });
  test("exclude other pages and pages that name no account", () => {
    expect(handoffPage("/", `?owner=${owner}`)).toBe(false);
    expect(handoffPage("/settings", `?owner=${owner}`)).toBe(false);
    expect(handoffPage("/account/security", `?owner=${owner}`)).toBe(false);
    expect(handoffPage("/proposal", "")).toBe(false);
    expect(handoffPage("/proposal", "?owner=someone")).toBe(false);
  });
});

describe("redeeming a ticket", () => {
  beforeEach(signOut);
  const redeem = (
    signIn: ReturnType<typeof fakeSignIn>["signIn"],
    deadline = waiting(),
  ) => redeemSignInTicket(ticket, sessions, signIn, deadline);

  test("signs in while nobody is signed in", async () => {
    const { signIn, calls } = fakeSignIn("complete");
    expect(await redeem(signIn)).toBe("signedIn");
    expect(calls).toEqual({ ticket: [ticket], finalize: 1, reset: 0 });
  });

  test("never signs in over an account already signed in", async () => {
    for (const signedIn of [owner, "user_b"]) {
      signOut();
      clerk.user = { id: signedIn };
      const { signIn, calls } = fakeSignIn("complete");
      expect(await redeem(signIn)).toBe("skipped");
      expect(calls.ticket).toEqual([]);
    }
  });

  test("never adds a session beside one signed in but not active", async () => {
    otherTabSignsIn();
    const { signIn, calls } = fakeSignIn("complete");
    expect(await redeem(signIn)).toBe("skipped");
    expect(calls.ticket).toEqual([]);
  });

  test("ignores Clerk's answer after the wait, even before the page's timer fires", async () => {
    for (const answer of ["complete", "needs_second_factor"] as const) {
      signOut();
      let release = () => {};
      const { signIn, calls } = fakeSignIn(answer, {
        held: new Promise<void>((resolve) => (release = resolve)),
      });
      // No timer stops the redemption: it reads the time itself.
      const until = performance.now() + 10;
      const outcome = redeem(signIn, () => performance.now() >= until);
      await sleep(30);
      release();
      expect(await outcome).toBe("unavailable");
      // The ticket's session isn't made active, and the page's own sign-in
      // isn't reset.
      expect(calls).toEqual({ ticket: [ticket], finalize: 0, reset: 0 });
      expect(clerk.user).toBeNull();
    }
  });

  test("reads Clerk refusing an expired or used ticket as expired", async () => {
    for (const status of [400, 404, 422]) {
      const { signIn, calls } = fakeSignIn({ error: refusal(status) });
      expect(await redeem(signIn)).toBe("expired");
      expect(calls.finalize).toBe(0);
    }
  });

  test("reads a network or rate limit failure as unavailable", async () => {
    expect(await redeem(fakeSignIn("throws").signIn)).toBe("unavailable");
    expect(await redeem(fakeSignIn({ error: refusal(429) }).signIn)).toBe(
      "unavailable",
    );
  });

  test("leaves a second factor to the page's own sign-in", async () => {
    const { signIn, calls } = fakeSignIn("needs_second_factor");
    expect(await redeem(signIn)).toBe("verify");
    expect(calls).toEqual({ ticket: [ticket], finalize: 0, reset: 1 });
  });
});

describe("the page while it signs in", () => {
  let container: HTMLElement;
  let mounted: { unmount(): void } | null = null;
  afterEach(async () => {
    const root = mounted;
    mounted = null;
    if (root) await act(async () => root.unmount());
  });
  beforeEach(() => {
    forgetSignInTicketForTests();
    clerk.loaded = false;
    clerk.status = "loading";
    signOut();
    location = { pathname: "/proposal", searchStr: `?owner=${owner}` };
    document.body.innerHTML = "";
    container = document.createElement("div");
    document.body.append(container);
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  async function render(url: string) {
    window.history.replaceState(null, "", url);
    captureSignInTicket(window);
    const root = createRoot(container);
    mounted = root;
    await act(async () => {
      root.render(
        createElement(SignInHandoff, {
          path: location.pathname,
          search: location.searchStr,
          children: createElement("p", null, "Page"),
        }),
      );
    });
    return root;
  }
  async function loadClerk() {
    await act(async () => {
      clerk.loaded = true;
      clerk.status = "ready";
      for (const listener of clerk.listeners) listener();
      await settle();
    });
  }

  test("shows a status, signs in, then shows the page", async () => {
    current = fakeSignIn("complete");
    await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
    expect(window.location.hash).toBe("");
    expect(container.querySelector("[role=status]")?.textContent).toBe(
      signInHandoffCopy.signingIn,
    );
    expect(container.textContent).not.toContain("Page");
    await loadClerk();
    expect(current.calls.ticket).toEqual([ticket]);
    expect(container.textContent).toBe("Page");
  });

  test("uses a ticket once", async () => {
    current = fakeSignIn({ error: refusal(422) });
    await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
    await loadClerk();
    await loadClerk();
    expect(current.calls.ticket).toEqual([ticket]);
    expect(container.textContent).toBe(`${signInHandoffCopy.expired}Page`);
    expect(container.querySelector("[role=alert]")).not.toBeNull();
  });

  test("sets the ticket aside while another account is signed in", async () => {
    current = fakeSignIn("complete");
    clerk.user = { id: "user_b" };
    await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
    await loadClerk();
    expect(current.calls.ticket).toEqual([]);
    // The page's own account check shows the switch screen.
    expect(container.textContent).toBe("Page");
  });

  test("never uses a ticket on another page", async () => {
    current = fakeSignIn("complete");
    location = { pathname: "/settings", searchStr: `?owner=${owner}` };
    await render(`/settings?owner=${owner}#fitness_ticket=${ticket}`);
    expect(window.location.hash).toBe("");
    expect(container.textContent).toBe("Page");
    await loadClerk();
    expect(current.calls.ticket).toEqual([]);
  });

  test("discards a ticket received on a page that doesn't allow it", async () => {
    current = fakeSignIn("complete");
    // Public pages such as /privacy render without this gate, so only the
    // capture can set their ticket aside. The gate then shows an allowed
    // page, as after moving there within the wait.
    location = { pathname: "/proposal", searchStr: `?owner=${owner}` };
    await render(`/privacy#fitness_ticket=${ticket}&section=data`);
    // The fragment loses the ticket on every page.
    expect(window.location.hash).toBe("#section=data");
    await loadClerk();
    expect(current.calls.ticket).toEqual([]);
    expect(container.textContent).toBe("Page");
  });

  test("starts the wait when the page received the ticket, not when its scripts loaded", async () => {
    setRedeemWaitForTests(30);
    try {
      current = fakeSignIn("complete");
      window.history.replaceState(
        null,
        "",
        `/proposal?owner=${owner}#fitness_ticket=${ticket}`,
      );
      browser.eval(stripSignInTicketScript);
      // The page's scripts take longer to load than the wait.
      await sleep(60);
      await render(`/proposal?owner=${owner}`);
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
      await loadClerk();
      expect(current.calls.ticket).toEqual([]);
    } finally {
      setRedeemWaitForTests();
    }
  });

  test("shows the page, which says Clerk couldn't load, without using the ticket", async () => {
    current = fakeSignIn("complete");
    await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
    await act(async () => {
      clerk.status = "error";
      for (const listener of clerk.listeners) listener();
      await settle();
    });
    expect(current.calls.ticket).toEqual([]);
    expect(container.textContent).toBe("Page");
  });

  test("shows the sign-in with the reason when the network fails", async () => {
    current = fakeSignIn("throws");
    location = { pathname: "/account", searchStr: `?owner=${owner}` };
    await render(`/account?owner=${owner}#fitness_ticket=${ticket}`);
    await loadClerk();
    expect(current.calls.ticket).toEqual([ticket]);
    expect(container.textContent).toBe(`${signInHandoffCopy.unavailable}Page`);
  });

  test("shows the sign-in with the reason when Clerk doesn't answer", async () => {
    setRedeemWaitForTests(100);
    try {
      let answer = () => {};
      current = fakeSignIn("complete", {
        held: new Promise<void>((resolve) => (answer = resolve)),
      });
      await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
      await loadClerk();
      expect(container.querySelector("[role=status]")).not.toBeNull();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 150));
      });
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
      // Clerk answers late, and the answer is ignored.
      await act(async () => {
        answer();
        await settle();
      });
      expect(current.calls).toEqual({
        ticket: [ticket],
        finalize: 0,
        reset: 0,
      });
      expect(clerk.user).toBeNull();
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
    } finally {
      setRedeemWaitForTests();
    }
  });

  test("keeps ignoring Clerk's late answer once the sign-in shows, even if the clock goes back", async () => {
    setRedeemWaitForTests(100);
    try {
      let answer = () => {};
      current = fakeSignIn("complete", {
        held: new Promise<void>((resolve) => (answer = resolve)),
      });
      await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
      await loadClerk();
      await act(async () => {
        await sleep(150);
      });
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
      // The clock reads earlier than the deadline when Clerk answers.
      const clock = spyOn(performance, "now").mockReturnValue(0);
      try {
        await act(async () => {
          answer();
          await settle();
        });
      } finally {
        clock.mockRestore();
      }
      expect(current.calls).toEqual({
        ticket: [ticket],
        finalize: 0,
        reset: 0,
      });
      expect(clerk.user).toBeNull();
    } finally {
      setRedeemWaitForTests();
    }
  });

  test("sets the ticket aside when Clerk is still loading once the wait runs out", async () => {
    setRedeemWaitForTests(30);
    try {
      current = fakeSignIn("complete");
      await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
      expect(container.querySelector("[role=status]")).not.toBeNull();
      // The wait starts when the page receives the ticket, not when Clerk
      // has loaded.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
      // Clerk loads late; the ticket is never used.
      await loadClerk();
      expect(current.calls.ticket).toEqual([]);
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
    } finally {
      setRedeemWaitForTests();
    }
  });

  test("leaves a second factor to the page's sign-in, with the reason", async () => {
    current = fakeSignIn("needs_second_factor");
    await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
    await loadClerk();
    expect(current.calls.reset).toBe(1);
    expect(container.textContent).toBe(`${signInHandoffCopy.verify}Page`);
  });
});
