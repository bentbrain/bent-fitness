import { Link, useLoaderData } from "@tanstack/react-router";
import { SignInButton, SignUpButton } from "@clerk/tanstack-react-start";
import { landingCopy } from "@bent/fitness-contracts/landing";
import { Button } from "@bent/ui/sdk/button";
import { Alert, AlertDescription } from "./ui/alert";
import { sessionCheckFailed, useSessionCheck } from "./session-check";
import { ActionRow, Wordmark } from "./ui/public-page";
import {
  AssistantStickers,
  useShuffledAssistants,
} from "./landing/assistant-stickers";
import { IPhoneSection } from "./landing/iphone-section";
import { RunResultsSection } from "./landing/run-results-preview";
import { FeatureGrid, HowItWorks } from "./landing/sections";
import { StoryGallery } from "./landing/story-gallery";
import { WatchSection } from "./landing/watch-section";

/** An outline button on the ink background. */
const inkOutline =
  "border-ink-foreground/30 bg-transparent text-ink-foreground hover:bg-ink-foreground/10";

/**
 * The signed-out landing page: example conversations with an assistant,
 * then what Fitness does on Apple Watch, iPhone and the web, and how to
 * get in.
 */
export function Welcome({ afterSignIn }: { afterSignIn: string }) {
  const { assistantEndpoint, betaOpen, publicSignup } = useLoaderData({
    from: "__root__",
  });
  // The assistant stories and setup steps show only when assistants can
  // connect with plan access.
  const assistant = assistantEndpoint !== null;
  // Sign-in opens once Clerk has loaded in the browser. The iPhone beta
  // needs no sign-in, so its links work throughout.
  const check = useSessionCheck();
  const signIn = check !== "confirmed";
  const order = useShuffledAssistants();

  const signInButton = (
    <SignInButton mode="modal" forceRedirectUrl={afterSignIn}>
      <Button
        appearance="ghost"
        size="sm"
        inert={signIn}
        className="text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground"
      >
        Sign in
      </Button>
    </SignInButton>
  );
  const createAccount = publicSignup && (
    <SignUpButton mode="modal" forceRedirectUrl={afterSignIn}>
      <Button appearance="primary" inert={signIn}>
        Create account
      </Button>
    </SignUpButton>
  );
  const beta = (label: string) =>
    betaOpen && (
      <Button
        appearance="outline"
        className={inkOutline}
        render={<Link to="/beta" />}
      >
        {label}
      </Button>
    );

  return (
    <div data-slot="landing" className="min-h-dvh bg-background">
      <div className="bg-ink text-ink-foreground">
        <header className="mx-auto flex h-16 max-w-page items-center justify-between gap-4 px-gutter">
          <Wordmark className="text-ink-foreground [&>span]:text-volt" />
          <ActionRow>{signInButton}</ActionRow>
        </header>
      </div>
      <main>
        <section
          aria-labelledby="landing-title"
          className="bg-ink pb-14 text-ink-foreground md:pb-20"
        >
          <div className="mx-auto grid max-w-page gap-10 px-gutter pt-6 md:pt-10">
            <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
              <div className="grid justify-items-start gap-4">
                <span
                  aria-hidden="true"
                  className="inline-flex items-center gap-2 rounded-full border border-ink-foreground/15 bg-ink-foreground/8 py-1 pr-3 pl-1 text-[0.75rem] text-ink-muted"
                >
                  <span className="rounded-[5px] bg-volt px-1.5 py-px text-[0.6875rem] font-extrabold text-volt-foreground">
                    Fitness
                  </span>
                  joined · now
                </span>
                <h1
                  id="landing-title"
                  className="m-0 max-w-[11ch] text-[length:clamp(2.75rem,1.9rem+4vw,4.75rem)] leading-[0.98] font-extrabold tracking-[-0.04em]"
                >
                  {landingCopy.headline}
                </h1>
                {assistant ? (
                  <>
                    <p className="m-0 max-w-[36rem] text-[1.125rem] leading-[2] text-ink-foreground/80">
                      Message <AssistantStickers order={order} /> or another
                      supported assistant to log meals, runs and weigh-ins, or
                      draft your next training plan.
                    </p>
                    <p className="m-0 text-meta text-ink-muted">
                      {landingCopy.aiOptional}
                    </p>
                  </>
                ) : (
                  <p className="m-0 max-w-[36rem] text-[1.125rem] leading-relaxed text-ink-foreground/80">
                    Log strength sessions, runs, food and bodyweight on the web
                    and iPhone, and record strength workouts and planned runs
                    with steps on Apple Watch.
                  </p>
                )}
                {!publicSignup && (
                  <p className="m-0 text-ink-muted">Access is by invitation.</p>
                )}
              </div>
              <ActionRow>
                {createAccount}
                {beta("iPhone beta")}
              </ActionRow>
            </div>
            {check === "failed" && (
              <Alert variant="missed" role="alert">
                <AlertDescription>
                  <p>{sessionCheckFailed}</p>
                </AlertDescription>
              </Alert>
            )}
            {assistant && <StoryGallery order={order} />}
          </div>
        </section>
        {assistant && <HowItWorks />}
        <WatchSection />
        <RunResultsSection />
        <IPhoneSection
          action={
            betaOpen && (
              <Button appearance="primary" render={<Link to="/beta" />}>
                Join the iPhone beta
              </Button>
            )
          }
        />
        <FeatureGrid />
        <section
          aria-labelledby="closing-heading"
          className="bg-ink text-ink-foreground"
        >
          <div className="mx-auto grid max-w-page justify-items-start gap-6 px-gutter py-16 md:py-24">
            <h2
              id="closing-heading"
              className="m-0 max-w-[14ch] text-[length:clamp(2.25rem,1.6rem+3vw,3.75rem)] leading-none font-extrabold tracking-[-0.04em]"
            >
              Show up. Let Fitness keep track.
            </h2>
            <p className="m-0 max-w-[36rem] text-[1.125rem] leading-relaxed text-ink-foreground/80">
              {assistant
                ? "Log workouts, runs, food and bodyweight on the web and iPhone, record strength workouts and planned runs with steps on Apple Watch, and connect a supported assistant whenever you want a hand."
                : "Log workouts, runs, food and bodyweight on the web and iPhone, and record strength workouts and planned runs with steps on Apple Watch."}
            </p>
            {(publicSignup || betaOpen) && (
              <div className="flex flex-wrap items-center gap-[0.65rem]">
                {createAccount}
                {beta("Join the iPhone beta")}
              </div>
            )}
            {!publicSignup && (
              <p className="m-0 text-meta text-ink-muted">
                Access is by invitation.
              </p>
            )}
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-page px-gutter py-8">
        <Wordmark />
      </footer>
    </div>
  );
}
