import { createFileRoute, Link } from "@tanstack/react-router";
import {
  SignInButton,
  UserProfile,
  useAuth,
} from "@clerk/tanstack-react-start";
import { Button } from "@bent/ui/sdk/button";
import { z } from "zod";
import { AccountHandoffMismatch } from "../components/account-handoff";
import {
  sessionCheckFailed,
  useSessionCheck,
} from "../components/session-check";
import { plainLinkClass } from "../components/ui/public-page";

export const Route = createFileRoute("/account/$")({
  // The iPhone app names its account, so another account signed in here is
  // asked to switch.
  validateSearch: z.object({
    owner: z.string().startsWith("user_").max(255).optional().catch(undefined),
  }),
  component: Account,
});

/** Manage account, with a URL for each page, such as /account/api-keys. */
function Account() {
  const { userId, isLoaded } = useAuth();
  const { owner } = Route.useSearch();
  const check = useSessionCheck();
  // A page the app opened waits until Clerk confirms who is signed in here.
  if (owner && check === "failed")
    return (
      <p role="alert" className="mb-4 px-gutter py-10">
        {sessionCheckFailed}
      </p>
    );
  if (!isLoaded || (owner && check !== "confirmed"))
    return <p className="mb-4 px-gutter py-10">Loading account…</p>;
  if (owner && userId && userId !== owner)
    return (
      <AccountHandoffMismatch
        returnPath={"/account?" + new URLSearchParams({ owner })}
      />
    );
  return (
    // Clerk's account panel keeps to the page's width.
    <main className="grid justify-items-start gap-4 px-gutter py-10 [&>.cl-rootBox]:max-w-full">
      <Button className={plainLinkClass} render={<Link to="/" search={{}} />}>
        Back to Fitness
      </Button>
      {userId ? (
        <>
          <UserProfile routing="path" path="/account" />
          <Button
            className={plainLinkClass}
            render={<Link to="/delete-account" />}
          >
            Delete account
          </Button>
        </>
      ) : (
        <SignInButton mode="modal">
          <Button appearance="primary">Sign in</Button>
        </SignInButton>
      )}
    </main>
  );
}
