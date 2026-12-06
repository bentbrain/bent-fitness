import { Window } from "happy-dom";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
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
 * sign-in adds its session to the browser's, as Clerk does. `whileChecking`
 * runs while Clerk checks the ticket and `whileActivating` while its session
 * becomes active; they stand for whatever else happens in the browser, such
 * as another tab signing in. The ticket's answer waits for `held`.
 */
function fakeSignIn(
  answer: "complete" | "needs_second_factor" | { error: unknown } | "throws",
  {
    whileChecking = () => {},
    whileActivating = () => {},
    held = Promise.resolve(),
  }: {
    whileChecking?: () => void;
    whileActivating?: () => void;
    held?: Promise<void>;
  } = {},
) {
  const calls = { ticket: [] as string[], finalize: 0, reset: 0 };
  const signIn = {
    status: null as string | null,
    createdSessionId: null as string | null,
    async ticket({ ticket: value }: { ticket: string }) {
      calls.ticket.push(value);
      await held;
      if (answer === "throws") throw new TypeError("Failed to fetch");
      if (typeof answer === "object") return { error: answer.error };
      signIn.status = answer;
      if (answer === "complete") {
        signIn.createdSessionId = "sess_ticket";
        clerk.client.signedInSessions.push({ id: "sess_ticket" });
      }
      whileChecking();
      return { error: null };
    },
    async finalize() {
      calls.finalize++;
      whileActivating();
      clerk.user = { id: owner, session: "sess_ticket" };
      return { error: null };
    },
    async reset() {
      calls.reset++;
      signIn.status = null;
      signIn.createdSessionId = null;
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
  user: null as { id: string; session: string } | null,
  client: { signedInSessions: [] as { id: string }[] },
  /** Sessions signed out one at a time. */
  ended: [] as string[],
  /** Makes signing out one session fail. */
  endFails: false,
  async signOut({ sessionId }: { sessionId: string; redirectUrl?: string }) {
    if (clerk.endFails) throw new TypeError("Failed to fetch");
    clerk.ended.push(sessionId);
    clerk.client.signedInSessions = clerk.client.signedInSessions.filter(
      (session) => session.id !== sessionId,
    );
    if (clerk.user?.session === sessionId) clerk.user = null;
  },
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
  end: (sessionId: string) => clerk.signOut({ sessionId }),
};
/** Clears this browser's sessions. */
function signOut() {
  clerk.user = null;
  clerk.client.signedInSessions = [];
  clerk.ended = [];
  clerk.endFails = false;
}
/** Another account signing in, in another tab. */
function otherTabSignsIn() {
  clerk.client.signedInSessions.push({ id: "sess_other" });
}
/** A page still waiting for Clerk. */
const waiting = () => new AbortController().signal;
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
    stopped = waiting(),
  ) => redeemSignInTicket(ticket, sessions, signIn, stopped);

  test("signs in while nobody is signed in", async () => {
    const { signIn, calls } = fakeSignIn("complete");
    expect(await redeem(signIn)).toBe("signedIn");
    expect(calls).toEqual({ ticket: [ticket], finalize: 1, reset: 0 });
    expect(clerk.ended).toEqual([]);
  });

  test("never signs in over an account already signed in", async () => {
    for (const signedIn of [owner, "user_b"]) {
      signOut();
      clerk.user = { id: signedIn, session: "sess_other" };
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

  test("keeps an account that signs in while the ticket is checked", async () => {
    for (const whileChecking of [
      otherTabSignsIn,
      () => {
        clerk.user = { id: "user_b", session: "sess_other" };
      },
    ]) {
      signOut();
      const { signIn, calls } = fakeSignIn("complete", { whileChecking });
      expect(await redeem(signIn)).toBe("skipped");
      // The ticket's session ends and never becomes active.
      expect(calls.finalize).toBe(0);
      expect(clerk.ended).toEqual(["sess_ticket"]);
      expect(calls.reset).toBe(1);
    }
  });

  test("keeps an account that signs in while the ticket's session becomes active", async () => {
    const { signIn, calls } = fakeSignIn("complete", {
      whileActivating: otherTabSignsIn,
    });
    expect(await redeem(signIn)).toBe("skipped");
    expect(calls.finalize).toBe(1);
    expect(clerk.ended).toEqual(["sess_ticket"]);
    expect(clerk.user).toBeNull();
    expect(clerk.client.signedInSessions).toEqual([{ id: "sess_other" }]);
  });

  test("reports a ticket session it couldn't end as unavailable", async () => {
    clerk.endFails = true;
    const { signIn } = fakeSignIn("complete", {
      whileActivating: otherTabSignsIn,
    });
    expect(await redeem(signIn)).toBe("unavailable");
  });

  test("ends the ticket's session when Clerk answers after the page stopped waiting", async () => {
    for (const late of ["checked", "activated"] as const) {
      signOut();
      const stop = new AbortController();
      let answer = () => {};
      const { signIn, calls } = fakeSignIn("complete", {
        held:
          late === "checked"
            ? new Promise<void>((resolve) => (answer = resolve))
            : undefined,
        whileActivating: () => late === "activated" && stop.abort(),
      });
      const outcome = redeem(signIn, stop.signal);
      if (late === "checked") {
        stop.abort();
        answer();
      }
      expect(await outcome).toBe("unavailable");
      expect(calls.finalize).toBe(late === "checked" ? 0 : 1);
      expect(clerk.ended).toEqual(["sess_ticket"]);
      expect(clerk.client.signedInSessions).toEqual([]);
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
    clerk.user = { id: "user_b", session: "sess_other" };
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
    setRedeemWaitForTests(30);
    try {
      let answer = () => {};
      current = fakeSignIn("complete", {
        held: new Promise<void>((resolve) => (answer = resolve)),
      });
      await render(`/proposal?owner=${owner}#fitness_ticket=${ticket}`);
      await loadClerk();
      expect(container.querySelector("[role=status]")).not.toBeNull();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      expect(container.textContent).toBe(
        `${signInHandoffCopy.unavailable}Page`,
      );
      // Clerk answers late; the ticket's session ends.
      await act(async () => {
        answer();
        await settle();
      });
      expect(current.calls.finalize).toBe(0);
      expect(clerk.ended).toEqual(["sess_ticket"]);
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
