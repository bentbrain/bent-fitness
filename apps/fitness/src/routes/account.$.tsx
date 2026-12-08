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
        Back to Fitness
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
      <UserProfile routing="path" path="/account" />
      <Button className={plainLinkClass} render={<Link to="/delete-account" />}>
        Delete account
      </Button>
    </>
  );
}
