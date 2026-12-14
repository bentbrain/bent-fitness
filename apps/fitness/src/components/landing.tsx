import type { ReactNode } from "react";
import { Link, useLoaderData } from "@tanstack/react-router";
import { SignInButton, SignUpButton } from "@clerk/tanstack-react-start";
import { landingCopy, landingHeadline } from "@bent/fitness-contracts/landing";
import { Button } from "@bent/ui/sdk/button";
import { cn } from "@bent/ui/utils";
import { Menu, MenuTrigger } from "@ui-sdk/react/menu";
import { MenuContent, MenuItem } from "./ui/menu";
import { Icon } from "./icons";
import { useMotionAllowed } from "./ui/motion";
import { Alert, AlertDescription } from "./ui/alert";
import { sessionCheckFailed, useSessionCheck } from "./session-check";
import { ActionRow, Wordmark } from "./ui/public-page";
import {
  AssistantStickers,
  useShuffledAssistants,
} from "./landing/assistant-stickers";
import { Bounce } from "./landing/bounce";
import { HeroTelemetry } from "./landing/hero-telemetry";
import { IPhoneSection } from "./landing/iphone-section";
import { RunResultsSection, RunSummary } from "./landing/run-results-preview";
import { FeatureGrid } from "./landing/feature-grid";
import { Eyebrow, HowItWorks, SectionHeading } from "./landing/sections";
import { StoryGallery } from "./landing/story-gallery";
import { WatchSection } from "./landing/watch-section";

const actionClass = "min-h-13 px-6 text-base max-sm:w-full";
/** Where the actions sit: on graphite, or on the closing cyan panel. */
type Surface = "graphite" | "cyan";
const outlineClass: Record<Surface, string> = {
  graphite:
    "border-ink-foreground/35 bg-graphite/40 text-ink-foreground hover:border-ink-foreground hover:bg-ink-foreground/10",
  cyan: "border-graphite/45 bg-transparent text-graphite hover:border-graphite hover:bg-graphite/10",
};

function Brand() {
  return (
    <Wordmark
      before={
        <img
          src="/icon.svg"
          alt=""
          width={36}
          height={36}
          className="mr-2.5 size-9 rounded-[10px]"
        />
      }
      className="text-xl text-ink-foreground sm:text-[1.375rem] [&_[data-slot=brand-dot]]:fill-volt"
    />
  );
}

/** The iPhone entry point stays available while Clerk loads. */
function IPhoneLink({
  primary = false,
  surface = "graphite",
}: {
  primary?: boolean;
  surface?: Surface;
}) {
  const strong = surface === "cyan" ? "ink" : "primary";
  return (
    <Button
      appearance={primary ? strong : "outline"}
      className={cn(actionClass, !primary && outlineClass[surface])}
      render={<Link to="/beta" />}
    >
      <Icon name="phone" />
      Join the iPhone beta
    </Button>
  );
}

function Actions({
  publicSignup,
  betaOpen,
  waiting,
  afterSignIn,
  surface = "graphite",
}: {
  publicSignup: boolean;
  betaOpen: boolean;
  waiting: boolean;
  afterSignIn: string;
  surface?: Surface;
}) {
  return (
    <div className="grid gap-3">
      {(publicSignup || betaOpen) && (
        <ActionRow>
          {publicSignup && (
            <SignUpButton mode="modal" forceRedirectUrl={afterSignIn}>
              <Button
                appearance={surface === "cyan" ? "ink" : "primary"}
                inert={waiting}
                className={actionClass}
              >
                Create account
                <Icon name="arrowRight" />
              </Button>
            </SignUpButton>
          )}
          {betaOpen && <IPhoneLink primary={!publicSignup} surface={surface} />}
        </ActionRow>
      )}
      {!publicSignup && (
        <p
          className={cn(
            "m-0",
            surface === "cyan" ? "text-graphite/75" : "text-ink-muted",
          )}
        >
          Access is by invitation.
        </p>
      )}
    </div>
  );
}

function Assistants() {
  const order = useShuffledAssistants();
  return (
    <section
      id="assistants"
      aria-labelledby="assistants-heading"
      className="relative border-t border-ink-foreground/10 bg-graphite text-ink-foreground"
    >
      <div className="mx-auto grid max-w-landing gap-10 px-gutter py-16 md:py-24">
        <div className="flex items-end justify-between gap-6">
          <div className="grid gap-5">
            <SectionHeading
              id="assistants-heading"
              eyebrow="Bring your own AI"
              tone="ink"
            >
              Log a meal with a message.
            </SectionHeading>
            <div className="grid gap-2">
              <p className="m-0 max-w-2xl text-lg leading-[2] text-ink-foreground/85">
                Ask <AssistantStickers order={order} /> or another supported
                assistant to log breakfast, record a run or draft a training
                plan.
              </p>
              <p className="m-0 text-meta text-ink-muted">
                {landingCopy.aiOptional}
              </p>
            </div>
          </div>
          <div className="hidden flex-none place-items-center rounded-[28px] bg-volt p-5 md:grid">
            <Bounce pose="wave" className="w-28 lg:w-32" />
          </div>
        </div>
        <StoryGallery order={order} />
        <HowItWorks />
      </div>
    </section>
  );
}

/** The closing call to action on a cyan panel, with Bounce jumping. */
function Closing({ actions }: { actions: ReactNode }) {
  const motion = useMotionAllowed();
  return (
    <section
      aria-labelledby="closing-heading"
      className="mx-auto max-w-landing px-gutter py-16 md:py-24"
    >
      <div className="relative isolate grid gap-8 overflow-hidden rounded-[32px] bg-volt px-6 py-10 text-graphite sm:px-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:py-14 lg:px-14">
        <svg
          aria-hidden="true"
          className="absolute inset-0 -z-10 size-full text-graphite/10"
        >
          <defs>
            <pattern
              id="closing-grid"
              width="40"
              height="40"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M40 0H0V40"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#closing-grid)" />
        </svg>
        <div className="grid gap-6">
          <div className="grid gap-4">
            <Eyebrow tone="cyan">Start today</Eyebrow>
            <h2
              id="closing-heading"
              className="m-0 font-display text-[length:clamp(2.5rem,1.6rem+4vw,4.5rem)] leading-[0.95] font-bold tracking-[-0.045em]"
            >
              Plan your first week.
            </h2>
            <p className="m-0 max-w-md text-lg text-graphite/80">
              Start with a template or build your own plan.
            </p>
          </div>
          {actions}
        </div>
        <Bounce
          pose="celebrate"
          hop={motion}
          className="w-40 justify-self-center sm:w-48 md:w-56 md:justify-self-end lg:w-64"
        />
      </div>
    </section>
  );
}

export function Welcome({ afterSignIn }: { afterSignIn: string }) {
  const { assistantEndpoint, betaOpen, publicSignup } = useLoaderData({
    from: "__root__",
  });
  const assistant = assistantEndpoint !== null;
  const [headline, secondLine] = landingHeadline(assistant);
  const links = [
    { href: "#features", name: "Features" },
    ...(assistant ? [{ href: "#assistants", name: "AI assistants" }] : []),
    { href: "#iphone", name: "iPhone" },
    { href: "#watch", name: "Apple Watch" },
    { href: "#run", name: "Run results" },
    { href: "/docs", name: "Guides" },
  ];
  const check = useSessionCheck();
  const waiting = check !== "confirmed";
  const access = { publicSignup, betaOpen, waiting, afterSignIn };

  return (
    <div
      data-slot="landing"
      className="min-h-dvh bg-graphite text-ink-foreground"
    >
      <header className="border-b border-ink-foreground/10">
        <div className="mx-auto flex h-17 max-w-landing items-center justify-between gap-2 px-gutter md:h-20">
          <Brand />
          <nav
            aria-label="Explore byo.fitness"
            className="hidden items-center gap-6 font-mono text-[0.75rem] font-medium tracking-[0.12em] text-ink-foreground/75 uppercase lg:flex xl:gap-8"
          >
            {links.map(({ href, name }) => (
              <a
                key={href}
                className="transition-colors hover:text-volt"
                href={href}
              >
                {name}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <SignInButton mode="modal" forceRedirectUrl={afterSignIn}>
              <Button
                appearance="outline"
                inert={waiting}
                className={outlineClass.graphite}
              >
                Sign in
              </Button>
            </SignInButton>
            <Menu>
              <MenuTrigger
                aria-label="Explore byo.fitness"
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
        <section
          aria-labelledby="landing-title"
          className="relative isolate overflow-hidden"
        >
          {/* A faint cyan glow behind the panel. */}
          <div
            aria-hidden="true"
            className="absolute -top-40 right-[-20%] -z-10 size-[44rem] rounded-full bg-radial from-volt/14 to-transparent to-70%"
          />
          <div className="mx-auto grid max-w-landing gap-12 px-gutter pt-10 pb-16 md:pt-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-14 lg:pb-24">
            <div className="grid justify-items-start gap-7 max-sm:justify-items-stretch md:gap-8">
              <div className="grid gap-6">
                <Eyebrow tone="ink">Web · iPhone · Apple Watch</Eyebrow>
                <h1
                  id="landing-title"
                  className="m-0 font-display text-[length:clamp(2.75rem,11.5vw,5.25rem)] leading-[0.94] font-bold tracking-[-0.05em] text-balance lg:text-[length:clamp(3.75rem,6.4vw,6rem)]"
                >
                  {headline}{" "}
                  <span className="block text-volt">{secondLine}</span>
                </h1>
              </div>
              <div className="grid gap-3">
                <p className="m-0 max-w-[30rem] text-lg leading-relaxed text-pretty text-ink-foreground/80 lg:text-xl">
                  Plan strength workouts and runs, log meals and track your
                  progress week by week.
                </p>
                {assistant && (
                  <p className="m-0 max-w-[30rem] text-meta text-ink-muted">
                    {landingCopy.aiOptional}
                  </p>
                )}
              </div>
              <Actions {...access} />
              {check === "failed" && (
                <Alert variant="missed" role="alert">
                  <AlertDescription>
                    <p>{sessionCheckFailed}</p>
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <div className="relative grid w-full sm:max-w-[34rem] lg:max-w-none lg:pb-36">
              <HeroTelemetry />
              <RunSummary className="relative z-10 mx-3 -mt-14 sm:mx-6 sm:max-w-84 lg:absolute lg:bottom-0 lg:-left-8 lg:mx-0 lg:mt-0 lg:w-84" />
            </div>
          </div>
        </section>
        <div className="border-t border-ink-foreground/10">
          <FeatureGrid />
        </div>
        {assistant && <Assistants />}
        <div className="bg-background text-foreground">
          <IPhoneSection
            action={
              betaOpen && (
                <div className="grid gap-2 sm:justify-items-start">
                  <IPhoneLink primary />
                  <p className="m-0 text-meta text-muted-foreground">
                    Use your byo.fitness account to join the public beta in
                    Apple TestFlight.
                  </p>
                </div>
              )
            }
          />
        </div>
        <WatchSection />
        <div className="bg-background text-foreground">
          <RunResultsSection />
        </div>
        <Closing actions={<Actions {...access} surface="cyan" />} />
      </main>
      <footer className="border-t border-ink-foreground/10">
        <div className="mx-auto flex max-w-landing flex-wrap items-center justify-between gap-4 px-gutter py-8">
          <Brand />
          <nav
            aria-label="Help"
            className="flex flex-wrap gap-x-5 gap-y-2 text-meta text-ink-muted"
          >
            <a href="/docs" className="hover:text-volt">
              byo.fitness guides
            </a>
            <Link to="/privacy" className="hover:text-volt">
              Privacy policy
            </Link>
            <Link to="/support" className="hover:text-volt">
              Support
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
