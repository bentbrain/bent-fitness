import { Button } from "@bent/ui/sdk/button";
import {
  SignInButton,
  useAuth,
  useReverification,
  useUser,
} from "@clerk/tanstack-react-start";
import { isReverificationCancelledError } from "@clerk/shared/error";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { useEffect, useLayoutEffect, useState } from "react";
import { showAccount } from "../account-guard";
import { AccountHandoffMismatch } from "../components/account-handoff";
import {
  sessionCheckFailed,
  useSessionCheck,
} from "../components/session-check";
import { TextField } from "../components/fields";
import {
  pendingDeletionOwner,
  deleteAccount,
  deletionReceipt,
} from "../server/account-functions";
import { clearAccountDrafts } from "../storage-keys";
import {
  ActionRow,
  deleteAccountClass,
  plainLinkClass,
  PublicPage,
  PublicText,
  PublicTitle,
} from "../components/ui/public-page";

const handoff = z.object({
  owner: z.string().startsWith("user_").max(255).optional().catch(undefined),
  scheme: z
    .enum(["build.bent.fitness", "build.bent.fitness.dev"])
    .optional()
    .catch(undefined),
  state: z
    .string()
    .regex(/^[a-f0-9]{48}$/)
    .optional()
    .catch(undefined),
});

// The page reads every account detail in the browser: the server renders
// it without knowing whose deletion it shows.
export const Route = createFileRoute("/delete-account")({
  head: () => ({ meta: [{ title: "Delete account · byo.fitness" }] }),
  validateSearch: handoff,
  component: DeleteAccount,
});

type Outcome = { owner: string; complete: boolean };

/** How long a read waits before the page offers another try. */
const readWaitMs = 15_000;

/**
 * A read the page makes in the browser for `key`, or none for `null`.
 * `state` is `reading` until it answers, `failed` when it fails or takes
 * longer than `readWaitMs`, and `read` with its `value` once it answers.
 * `retry` reads again.
 */
function useBrowserRead<T>(key: string | null, read: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<{
    key: string;
    attempt: number;
    answer: { value: T } | null;
  } | null>(null);
  // Each time the key changes, even back to an earlier one, the read starts
  // again: an answer from before doesn't show.
  const [readFor, setReadFor] = useState(key);
  if (readFor !== key) {
    setReadFor(key);
    setFound(null);
  }
  useEffect(() => {
    if (key === null) return;
    let active = true;
    const settle = (answer: { value: T } | null) => {
      if (!active) return;
      active = false;
      clearTimeout(timer);
      setFound({ key, attempt, answer });
    };
    const timer = setTimeout(() => settle(null), readWaitMs);
    read().then(
      (value) => settle({ value }),
      () => settle(null),
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // `key` names everything `read` asks for.
  }, [key, attempt]);
  const current =
    key !== null && found?.key === key && found.attempt === attempt
      ? found
      : null;
  return {
    state:
      key === null
        ? ("none" as const)
        : !current
          ? ("reading" as const)
          : current.answer
            ? ("read" as const)
            : ("failed" as const),
    value: current?.answer?.value,
    retry: () => setAttempt((count) => count + 1),
  };
}

/**
 * The deletion the iPhone handed off, by its account and the state only
 * that request knows, so it shows without a sign-in.
 */
function useReceipt(
  owner: string | undefined,
  state: string | undefined,
  viewer: string | null | undefined,
) {
  // It's read once Clerk confirms who is here: nobody, or the account the
  // link names. Another account signed in reads nothing.
  const read = useBrowserRead(
    owner && state && (viewer === null || viewer === owner)
      ? `${owner}:${state}`
      : null,
    async (): Promise<Outcome | null> => {
      if (!owner || !state) return null;
      const receipt = await deletionReceipt({ data: { owner, state } });
      return receipt ? { owner, complete: receipt.complete } : null;
    },
  );
  return { ...read, outcome: read.value ?? null };
}

/** Whether `owner`'s deletion is under way, once Clerk has confirmed `owner`. */
function usePendingDeletion(owner: string | null) {
  const read = useBrowserRead(owner, async () =>
    owner ? (await pendingDeletionOwner({ data: { owner } })) === owner : false,
  );
  return { ...read, pending: read.value === true };
}

function DeleteAccount() {
  const { userId: sessionUser, isLoaded, signOut } = useAuth();
  const check = useSessionCheck();
  // Who Clerk has confirmed is signed in in this browser: an account, null
  // when signed out, or undefined until Clerk confirms. Until then the page
  // acts for no account.
  const viewer = check === "confirmed" ? (sessionUser ?? null) : undefined;
  const userId = viewer ?? null;
  const { user } = useUser();
  const expected = Route.useSearch();
  // The state of the deletion this page sends, which the address names from
  // then on. The deletion's own answer shows its outcome, so its receipt
  // isn't read as well: that read would replace the form while the
  // deletion runs, and its answer could stop the deletion's request.
  const [sentState, setSentState] = useState<string | null>(null);
  const receipt = useReceipt(
    expected.owner,
    expected.state === sentState ? undefined : expected.state,
    viewer,
  );
  const recovered = receipt.outcome;
  const deletion = usePendingDeletion(userId);
  const search = new URLSearchParams();
  if (expected.owner) search.set("owner", expected.owner);
  if (expected.scheme) search.set("scheme", expected.scheme);
  if (expected.state) search.set("state", expected.state);
  const returnPath = search.size
    ? `/delete-account?${search}`
    : "/delete-account";
  const nativeReturn =
    expected.owner && expected.scheme && expected.state
      ? `${expected.scheme}://account-deleted?state=${expected.state}`
      : null;
  const remove = useReverification(deleteAccount);
  const [confirmation, setConfirmation] = useState<{
    owner: string;
    text: string;
  } | null>(null);
  const input =
    confirmation && confirmation.owner === userId ? confirmation.text : "";
  const [busy, setBusy] = useState(false);
  const [submittedOutcome, setOutcome] = useState<Outcome | null>(null);
  // A deletion's result shows once Clerk confirms this browser is signed
  // out or signed in to the deleted account, never to another account.
  const outcome =
    [submittedOutcome, recovered].find(
      (result) =>
        result &&
        viewer !== undefined &&
        (viewer === null || viewer === result.owner),
    ) ?? null;
  const pending = deletion.pending;
  const accepted = Boolean(outcome || pending);
  const showNativeReturn =
    nativeReturn &&
    (outcome
      ? outcome.owner === expected.owner
      : pending && userId === expected.owner);
  const [error, setError] = useState("");

  // Requests from this page name the account it shows, so an answer for
  // another account locks it: see account-guard.
  useLayoutEffect(() => (userId ? showAccount(userId) : undefined), [userId]);

  const recoveredOwner = recovered?.owner;
  useEffect(() => {
    if (!recoveredOwner) return;
    try {
      clearAccountDrafts(localStorage, recoveredOwner);
    } catch {
      setError(
        "Clear this website's data in your browser to remove local drafts.",
      );
    }
  }, [recoveredOwner]);

  async function confirm(owner: string) {
    if (
      input !== "DELETE" ||
      busy ||
      user?.id !== owner ||
      (expected.owner && expected.owner !== owner)
    )
      return;
    setBusy(true);
    setError("");
    try {
      const existingState =
        expected.owner === owner ? expected.state : undefined;
      const state =
        existingState ??
        Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
      if (!existingState) {
        setSentState(state);
        const query = new URLSearchParams({ owner, state });
        window.history.replaceState(
          window.history.state,
          "",
          `/delete-account?${query}`,
        );
      }
      const result = await remove({
        data: { owner, state, confirmation: "DELETE" },
      });
      if (
        ("deleted" in result && result.deleted) ||
        ("pending" in result && result.pending)
      ) {
        setOutcome({ owner, complete: Boolean(result.deleted) });
        try {
          clearAccountDrafts(localStorage, owner);
        } catch {
          setError(
            "byo.fitness couldn't clear local drafts. Clear this website's data in your browser to remove them.",
          );
        }
      } else {
        setError(
          "error" in result && result.error
            ? result.error
            : "Verify your sign-in and try again.",
        );
      }
    } catch (cause) {
      if (!isReverificationCancelledError(cause))
        setError(
          "byo.fitness could not confirm deletion. Check your connection and try again.",
        );
    } finally {
      setBusy(false);
    }
  }

  if (
    !outcome &&
    receipt.state !== "reading" &&
    userId &&
    expected.owner &&
    userId !== expected.owner
  )
    return <AccountHandoffMismatch returnPath={returnPath} />;

  return (
    <PublicPage data-feedback-private>
      <PublicTitle ket="default">Delete account</PublicTitle>
      {accepted ? (
        <>
          <PublicText role="status">
            {outcome?.complete
              ? "Your byo.fitness account and stored data were deleted."
              : "Your byo.fitness records were deleted. byo.fitness will retry deleting the rest of your account each day."}
          </PublicText>
          {showNativeReturn && nativeReturn && (
            <Button
              className="justify-self-start"
              appearance="primary"
              render={<a href={nativeReturn} />}
            >
              Return to byo.fitness and clear this iPhone
            </Button>
          )}
        </>
      ) : check === "failed" ? (
        <PublicText role="alert" className="text-missed-soft-foreground">
          {sessionCheckFailed}
        </PublicText>
      ) : receipt.state === "failed" ? (
        <ReadFailed
          message="byo.fitness couldn't check this deletion. Check your connection and try again."
          retry={receipt.retry}
        />
      ) : !isLoaded || check !== "confirmed" || receipt.state === "reading" ? (
        <PublicText role="status">Loading account…</PublicText>
      ) : userId && (user?.id !== userId || deletion.state === "reading") ? (
        <PublicText role="status">Checking your account…</PublicText>
      ) : userId && deletion.state === "failed" ? (
        <ReadFailed
          message="byo.fitness couldn't check your account. Check your connection and try again."
          retry={deletion.retry}
        />
      ) : userId ? (
        <>
          <PublicText>
            Signed in as{" "}
            <strong>{user?.primaryEmailAddress?.emailAddress ?? userId}</strong>
            .
          </PublicText>
          <PublicText>
            This permanently deletes your sign-in, training, food, photos and
            other data stored in byo.fitness. byo.fitness stops accepting sync
            from this account. Health records in Apple Health stay in Apple
            Health.
          </PublicText>
          <PublicText>
            Export anything you want to keep. To remove offline copies, sign out
            of the iPhone app and clear byo.fitness site data in other browsers.
          </PublicText>
          <form
            className="max-w-[420px]"
            onSubmit={(event) => {
              event.preventDefault();
              void confirm(userId);
            }}
          >
            <TextField
              label="Type DELETE to confirm"
              value={input}
              onValueChange={(text) => setConfirmation({ owner: userId, text })}
              autoComplete="off"
              spellCheck={false}
              maxLength={6}
              disabled={busy}
            />
            <ActionRow className="my-4">
              <Button
                className={deleteAccountClass}
                appearance="outline"
                type="submit"
                disabled={busy || input !== "DELETE"}
              >
                {busy ? "Deleting account…" : "Permanently delete account"}
              </Button>
            </ActionRow>
          </form>
        </>
      ) : (
        <>
          <PublicText>
            Sign in with the byo.fitness account you want to delete.
          </PublicText>
          <SignInButton mode="modal" forceRedirectUrl={returnPath}>
            <Button className="justify-self-start" appearance="primary">
              Sign in
            </Button>
          </SignInButton>
        </>
      )}
      {error && (
        <PublicText role="alert" className="text-missed-soft-foreground">
          {error}
        </PublicText>
      )}
      {outcome?.complete && userId === outcome.owner ? (
        <Button
          className="justify-self-start"
          appearance="outline"
          onClick={() =>
            void signOut({ redirectUrl: "/" }).catch(() =>
              window.location.assign("/"),
            )
          }
        >
          Back to byo.fitness
        </Button>
      ) : (
        <Button className={plainLinkClass} render={<Link to="/" search={{}} />}>
          Back to byo.fitness
        </Button>
      )}
    </PublicPage>
  );
}

/** A read that failed, with a button that reads again. */
function ReadFailed({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <>
      <PublicText role="alert" className="text-missed-soft-foreground">
        {message}
      </PublicText>
      <Button
        className="justify-self-start"
        appearance="outline"
        onClick={retry}
      >
        Try again
      </Button>
    </>
  );
}
