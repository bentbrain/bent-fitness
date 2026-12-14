import { useEffect, useLayoutEffect } from "react";
import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import {
  SignInButton,
  UserProfile,
  useAuth,
} from "@clerk/tanstack-react-start";
import { Button } from "@bent/ui/sdk/button";
import { watchAccount } from "../account-guard";
import { confirmOwner } from "../server/account-check";
import { plainLinkClass } from "../components/ui/public-page";

export const Route = createFileRoute("/account/$")({
  component: Account,
});

/** Manage account, with a URL for each page, such as /account/api-keys. */
function Account() {
  const { userId, isLoaded } = useAuth();
  if (!isLoaded)
    return <p className="mb-4 px-gutter py-10">Loading account…</p>;
  return (
    // Clerk's account panel keeps to the page's width.
    <main className="grid justify-items-start gap-4 px-gutter py-10 [&>.cl-rootBox]:max-w-full">
      <Button className={plainLinkClass} render={<Link to="/" search={{}} />}>
        Back to byo.fitness
      </Button>
      {userId ? (
        <Profile owner={userId} />
      ) : (
        <SignInButton mode="modal">
          <Button appearance="primary">Sign in</Button>
        </SignInButton>
      )}
    </main>
  );
}

/**
 * `owner`'s profile and account controls. The page names `owner`, so the
 * first answer for another account, such as when another tab signed in
 * another one, locks it in place of the profile: see account-guard. The
 * server confirms `owner` when the profile opens, when the tab comes back
 * into view, and with each move between the profile's pages.
 */
function Profile({ owner }: { owner: string }) {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  useLayoutEffect(() => watchAccount(owner, confirmOwner, document), [owner]);
  // The profile's pages share this view, so a move between them, such as
  // to /account/security, asks the server here.
  useEffect(() => {
    void confirmOwner(owner).catch(() => undefined);
  }, [owner, pathname]);
  return (
    <>
      {pathname.startsWith("/account/api-keys") && <ApiKeyAccess />}
      <UserProfile routing="path" path="/account" />
      <Button className={plainLinkClass} render={<Link to="/delete-account" />}>
        Delete account
      </Button>
    </>
  );
}

/**
 * What a key made on the API keys page can do, shown before the owner
 * creates one. A key without scopes allows every assistant permission.
 */
function ApiKeyAccess() {
  return (
    <section
      aria-labelledby="api-key-access"
      className="grid max-w-[65ch] gap-2 text-secondary-foreground"
    >
      <h2
        id="api-key-access"
        className="m-0 text-section-title text-foreground"
      >
        What an API key can do
      </h2>
      <p className="m-0">
        A key without scopes grants all four byo.fitness assistant permissions.
        Anyone with the key can read and change entries, change food targets,
        read and propose plans, and turn Apple Watch run cues on or off.
      </p>
      <p className="m-0">
        Read access includes weigh-ins and runs imported from Apple Health. It
        covers dates, weights, distances, durations and notes. The connector
        excludes heart rate, routes and other run details from Apple Health.
      </p>
      <p className="m-0">
        Share keys only with apps you trust. Keep them out of chats and revoke
        them here when you finish. The iPhone app creates a separate key to
        import Apple Health data only.
      </p>
    </section>
  );
}
