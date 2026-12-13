import { Link, useLoaderData } from "@tanstack/react-router";
import { SignInButton, SignUpButton } from "@clerk/tanstack-react-start";
import { landingCopy } from "@bent/fitness-contracts/landing";
import { Button } from "@bent/ui/sdk/button";
import { Menu, MenuTrigger } from "@ui-sdk/react/menu";
import { MenuContent, MenuItem } from "./ui/menu";
import { Icon } from "./icons";
import { Ket } from "./ket";
import { Alert, AlertDescription } from "./ui/alert";
import { sessionCheckFailed, useSessionCheck } from "./session-check";
import { ActionRow, Wordmark } from "./ui/public-page";
import {
  AssistantStickers,
  useShuffledAssistants,
} from "./landing/assistant-stickers";
import { IPhoneSection } from "./landing/iphone-section";
import { RunResultsSection, RunSummary } from "./landing/run-results-preview";
import { FeatureGrid } from "./landing/feature-grid";
import { HowItWorks, SectionHeading } from "./landing/sections";
import { StoryGallery } from "./landing/story-gallery";
import { WatchSection } from "./landing/watch-section";
import runner from "./landing/runner.webp";

const outlineClass =
  "border-ink-foreground/35 bg-graphite/40 text-ink-foreground hover:border-ink-foreground hover:bg-ink-foreground/10";
const actionClass = "min-h-13 px-6 text-base max-sm:w-full";

function Brand({ motion = false }: { motion?: boolean }) {
  return (
    <Wordmark
      before={<Ket motion={motion} size={40} className="mr-2" />}
      className="text-lg text-ink-foreground sm:text-xl [&>span]:text-volt"
    />
  );
}

/** The iPhone entry point stays available while Clerk loads. */
function IPhoneLink({ primary = false }: { primary?: boolean }) {
  return (
    <Button
      appearance={primary ? "primary" : "outline"}
      className={primary ? actionClass : `${actionClass} ${outlineClass}`}
      render={<Link to="/beta" />}
    >
      <Icon name="phone" />
      Join the iPhone beta
    </Button>
  );
}

function Assistants() {
  const order = useShuffledAssistants();
  return (
    <section
      id="assistants"
      aria-labelledby="assistants-heading"
      className="bg-graphite text-ink-foreground"
    >
      <div className="mx-auto grid max-w-landing gap-8 px-gutter py-14 md:py-20">
        <SectionHeading
          id="assistants-heading"
          eyebrow="AI assistants"
          tone="ink"
        >
          Log a meal with a message.
        </SectionHeading>
        <div className="grid gap-2">
          <p className="m-0 max-w-2xl text-lg leading-[2] text-ink-foreground/85">
            Ask <AssistantStickers order={order} /> or another supported
            assistant to log breakfast, record a run or draft a training plan.
          </p>
          <p className="m-0 text-meta text-ink-muted">
            {landingCopy.aiOptional}
          </p>
        </div>
        <StoryGallery order={order} />
        <HowItWorks />
      </div>
    </section>
  );
}

export function Welcome({ afterSignIn }: { afterSignIn: string }) {
  const { assistantEndpoint, betaOpen, publicSignup } = useLoaderData({
    from: "__root__",
  });
  const assistant = assistantEndpoint !== null;
  const links = [
    { href: "#features", name: "Features" },
    { href: "#iphone", name: "iPhone" },
    { href: "#watch", name: "Apple Watch" },
    { href: "#run", name: "Run results" },
    { href: "/docs", name: "Guides" },
    ...(assistant ? [{ href: "#assistants", name: "AI assistants" }] : []),
  ];
  const check = useSessionCheck();
  const waiting = check !== "confirmed";

  const actions = (
    <div className="grid gap-3">
      {(publicSignup || betaOpen) && (
        <ActionRow>
          {publicSignup && (
            <SignUpButton mode="modal" forceRedirectUrl={afterSignIn}>
              <Button
                appearance="primary"
                inert={waiting}
                className={actionClass}
              >
                Create account
                <Icon name="arrowRight" />
              </Button>
            </SignUpButton>
          )}
          {betaOpen && <IPhoneLink primary={!publicSignup} />}
        </ActionRow>
      )}
      {!publicSignup && (
        <p className="m-0 text-ink-muted">Access is by invitation.</p>
      )}
    </div>
  );

  return (
    <div
      data-slot="landing"
      className="min-h-dvh bg-graphite text-ink-foreground"
    >
      <header className="border-b border-ink-foreground/10">
        <div className="mx-auto flex h-17 max-w-landing items-center justify-between gap-2 px-gutter md:h-20">
          <Brand motion />
          <nav
            aria-label="Explore Fitness"
            className="hidden items-center gap-5 text-[0.9375rem] font-medium text-ink-foreground/80 lg:flex xl:gap-8"
          >
            {links.map(({ href, name }) => (
              <a key={href} className="hover:text-volt" href={href}>
                {name}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <SignInButton mode="modal" forceRedirectUrl={afterSignIn}>
              <Button
                appearance="outline"
                inert={waiting}
                className={outlineClass}
              >
                Sign in
              </Button>
            </SignInButton>
            <Menu>
              <MenuTrigger
                aria-label="Explore Fitness"
                className="grid size-11 place-items-center rounded-full hover:bg-ink-foreground/10 lg:hidden"
              >
                <Icon name="menu" size={24} />
              </MenuTrigger>
              <MenuContent align="end">
                {links.map(({ href, name }) => (
                  <MenuItem key={href} render={<a href={href} />}>
                    {name}
                  </MenuItem>
                ))}
              </MenuContent>
            </Menu>
          </div>
        </div>
      </header>
      <main>
        <section aria-labelledby="landing-title" className="relative isolate">
          <div className="absolute inset-x-0 top-0 -z-10 h-80 sm:h-96 md:inset-0 md:h-full">
            <img
              src={runner}
              alt=""
              fetchPriority="high"
              className="size-full object-cover object-[90%_top] md:object-right-top"
            />
            <div className="absolute inset-0 bg-linear-to-t from-graphite via-transparent to-transparent md:via-20%" />
            <div className="absolute inset-0 hidden bg-linear-to-r from-graphite via-graphite/75 via-40% to-transparent to-75% md:block xl:via-graphite/30" />
          </div>
          <div className="mx-auto grid max-w-landing gap-9 px-gutter pt-60 pb-10 sm:pt-72 md:min-h-[clamp(34rem,44vw,43rem)] md:grid-cols-[auto_1fr] md:items-center md:gap-4 md:py-16">
            <div className="grid justify-items-start gap-6 max-sm:justify-items-stretch md:gap-8">
              <div className="grid gap-5">
                <div className="flex items-center gap-3 font-mono text-xs font-semibold tracking-widest uppercase">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 32 16"
                    className="h-4 fill-volt"
                  >
                    <path d="M0 16 7 0h6L6 16zm9.5 0 7-16h6l-7 16zm9.5 0 7-16h6l-7 16z" />
                  </svg>
                  Web · iPhone · Apple Watch
                </div>
                <h1
                  id="landing-title"
                  className="m-0 text-[length:clamp(3rem,14vw,5rem)] leading-[0.98] font-extrabold tracking-[-0.04em] md:text-[length:clamp(4rem,7vw,6.5rem)]"
                >
                  {landingCopy.headline}{" "}
                  <span className="block text-volt">
                    {landingCopy.secondLine}
                  </span>
                </h1>
              </div>
              <p className="m-0 max-w-[26rem] text-lg leading-relaxed text-pretty text-ink-foreground/80 md:max-w-[min(43vw,29rem)] lg:text-xl">
                Plan strength workouts and runs, log meals and track your
                progress week by week.
              </p>
              {actions}
              {check === "failed" && (
                <Alert variant="missed" role="alert">
                  <AlertDescription>
                    <p>{sessionCheckFailed}</p>
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <RunSummary />
          </div>
        </section>
        <FeatureGrid />
        <div className="bg-background text-foreground">
          <IPhoneSection
            action={
              betaOpen && (
                <div className="grid gap-2 sm:justify-items-start">
                  <IPhoneLink primary />
                  <p className="m-0 text-meta text-muted-foreground">
                    Use your Fitness account to join the public beta in Apple
                    TestFlight.
                  </p>
                </div>
              )
            }
          />
          <WatchSection />
          <RunResultsSection />
        </div>
        {assistant && <Assistants />}
        <section
          aria-labelledby="closing-heading"
          className="border-y border-ink-foreground/15"
        >
          <div className="mx-auto flex max-w-landing flex-col justify-between gap-8 px-gutter py-14 sm:flex-row sm:flex-wrap sm:items-center md:py-20">
            <div className="grid gap-3">
              <h2
                id="closing-heading"
                className="m-0 text-4xl font-extrabold tracking-tight md:text-5xl"
              >
                Plan your first week.
              </h2>
              <p className="m-0 text-lg text-ink-foreground/80">
                Start with a template or build your own plan.
              </p>
            </div>
            {actions}
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-landing flex-wrap items-center justify-between gap-4 px-gutter py-8">
        <Brand />
        <nav
          aria-label="Help"
          className="flex flex-wrap gap-x-5 gap-y-2 text-meta text-ink-muted"
        >
          <a href="/docs" className="hover:text-volt">
            Fitness guides
          </a>
          <Link
            to="/privacy"
            className="text-meta text-ink-muted hover:text-volt"
          >
            Privacy policy
          </Link>
          <Link
            to="/support"
            className="text-meta text-ink-muted hover:text-volt"
          >
            Support
          </Link>
        </nav>
      </footer>
    </div>
  );
}
