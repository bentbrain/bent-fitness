import { Link, useLoaderData } from "@tanstack/react-router";
import { SignInButton, SignUpButton } from "@clerk/tanstack-react-start";
import { Button } from "@bent/ui/sdk/button";
import type { PlanState, SessionKind } from "@bent/fitness-contracts/logbook";
import { cn } from "@bent/ui/utils";
import { Alert, AlertDescription } from "./ui/alert";
import { Icon } from "./icons";
import { sessionCheckFailed, useSessionCheck } from "./session-check";
import type { IconName } from "./icons";
import {
  ActionRow,
  PublicPage,
  PublicText,
  PublicTitle,
} from "./ui/public-page";
import { SessionSwatch } from "./ui/session-swatch";
import { StatusCircle } from "./ui/status-circle";

/** What each part of the app does, as the landing page lists it. */
const jobs: { icon: IconName; name: string; text: string }[] = [
  {
    icon: "week",
    name: "Week",
    text: "See what is planned each day and start the next session.",
  },
  {
    icon: "exercises",
    name: "Exercises",
    text: "Setup, form cues, illustrations and a YouTube tutorial for each included dumbbell exercise.",
  },
  {
    icon: "food",
    name: "Food",
    text: "Daily calories and protein, optional carbs, fat and fibre, and saved meals you add in one tap.",
  },
  {
    icon: "progress",
    name: "Progress",
    text: "Sessions by week, strength by exercise and your bodyweight trend.",
  },
];

/** A synthetic week, drawn the way Week shows one. */
const sampleWeek: {
  day: string;
  date: number;
  kind?: SessionKind;
  name: string;
  state: PlanState;
}[] = [
  { day: "Mon", date: 30, kind: "a", name: "Strength A", state: "done" },
  { day: "Tue", date: 1, kind: "run", name: "Easy run", state: "done" },
  { day: "Wed", date: 2, kind: "b", name: "Strength B", state: "done" },
  { day: "Thu", date: 3, name: "Rest", state: "rest" },
  { day: "Fri", date: 4, kind: "a", name: "Strength A", state: "inProgress" },
  { day: "Sat", date: 5, kind: "run", name: "Easy run", state: "planned" },
  { day: "Sun", date: 6, name: "Rest", state: "rest" },
];

/** The sample week as a dense list: date, session colour, name and status. */
function SampleWeek() {
  return (
    <ol
      aria-hidden="true"
      className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-xl border border-border bg-card p-0 shadow-card"
    >
      {sampleWeek.map((row) => {
        const today = row.state === "inProgress";
        return (
          <li
            key={row.day}
            className={cn(
              "flex items-center gap-3 px-4 py-2.5 text-[0.9375rem]",
              today && "bg-volt text-volt-foreground",
            )}
          >
            <span className="w-9 text-meta font-semibold uppercase opacity-70">
              {row.day}
            </span>
            <span className="w-6 font-mono text-meta tabular-nums">
              {row.date}
            </span>
            {row.kind ? (
              <SessionSwatch kind={row.kind} size="sm" />
            ) : (
              <span className="size-2.5" />
            )}
            <span
              className={cn(
                "min-w-0 flex-1 font-semibold",
                !row.kind && "font-normal opacity-70",
              )}
            >
              {row.name}
            </span>
            <StatusCircle
              state={row.state}
              size={16}
              surface={today ? "volt" : "card"}
              hidden
            />
          </li>
        );
      })}
    </ol>
  );
}

/** The signed-out landing page: what Fitness does and how to get in. */
export function Welcome({ afterSignIn }: { afterSignIn: string }) {
  const { assistantEndpoint, betaOpen, publicSignup } = useLoaderData({
    from: "__root__",
  });
  // Sign-in opens once Clerk has loaded in the browser. The iPhone beta
  // needs no sign-in, so its link works throughout.
  const check = useSessionCheck();
  const signIn = check !== "confirmed";
  return (
    <PublicPage className="max-w-page gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-center lg:gap-x-12">
      <div className="grid min-w-0 content-center gap-[18px]">
        <PublicTitle ket="default">
          Track strength sessions, runs, food and bodyweight.
        </PublicTitle>
        <PublicText>
          {publicSignup
            ? "Your training and nutrition stay private."
            : "Access is by invitation."}
        </PublicText>
        {check === "failed" && (
          <Alert variant="missed" role="alert">
            <AlertDescription>
              <p>{sessionCheckFailed}</p>
            </AlertDescription>
          </Alert>
        )}
        <ActionRow>
          {publicSignup && (
            <SignUpButton mode="modal" forceRedirectUrl={afterSignIn}>
              <Button appearance="primary" inert={signIn}>
                Create account
              </Button>
            </SignUpButton>
          )}
          <SignInButton mode="modal" forceRedirectUrl={afterSignIn}>
            <Button
              appearance={publicSignup ? "outline" : "primary"}
              inert={signIn}
            >
              Sign in
            </Button>
          </SignInButton>
          {betaOpen && (
            <Button appearance="outline" render={<Link to="/beta" />}>
              Join the iPhone beta
            </Button>
          )}
        </ActionRow>
      </div>
      <SampleWeek />
      <ul className="m-0 grid list-none divide-y divide-border overflow-hidden rounded-xl border border-border bg-card p-0 shadow-card lg:col-span-full lg:grid-cols-2 lg:divide-y-0">
        {jobs.map((job) => (
          <li
            key={job.name}
            className="flex gap-3 border-border px-4 py-3.5 lg:border-b lg:odd:border-r"
          >
            <Icon name={job.icon} size={20} className="mt-0.5" />
            <span className="grid content-start gap-0.5">
              <strong className="text-[0.9375rem]">{job.name}</strong>
              <span className="text-meta text-muted-foreground">
                {job.text}
              </span>
            </span>
          </li>
        ))}
        {assistantEndpoint && (
          <li className="flex gap-3 px-4 py-3.5 lg:col-span-full">
            <Icon name="info" size={20} className="mt-0.5" />
            <span className="grid content-start gap-0.5">
              <strong className="text-[0.9375rem]">Your AI assistant</strong>
              <span className="text-meta text-muted-foreground">
                Set up a training plan with Claude, ChatGPT or another assistant
                that supports MCP connectors.
              </span>
            </span>
          </li>
        )}
      </ul>
      <PublicText className="text-meta text-muted-foreground lg:col-span-full">
        Add this website to your home screen from your browser's share menu.
      </PublicText>
    </PublicPage>
  );
}
