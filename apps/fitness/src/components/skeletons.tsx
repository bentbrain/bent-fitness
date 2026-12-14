import { useMatches, useRouter } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Page, PageActions, PageHeader, PageTitle } from "./ui/page";
import { dashboardGrid, dashboardHeading } from "./dashboard";
import { Skeleton } from "./ui/skeleton";
import {
  backButtonClass,
  elapsedClass,
  finishButtonClass,
} from "./workout-bar-classes";
import { buttonVariants } from "@bent/ui/sdk/button";
import { TakeoverBar } from "./takeover";

/** Says what is loading to assistive technology; takes no space. */
function Opening() {
  return <span className="sr-only">Opening your plan</span>;
}

/** A skeleton page: the page's own root, marked as loading. */
function SkeletonPage({ className, ...props }: ComponentProps<"section">) {
  return (
    <Page data-skeleton aria-busy="true" className={className} {...props} />
  );
}

function Cards({ count, className }: { count: number; className: string }) {
  return (
    <div className="grid gap-3">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={className} />
      ))}
    </div>
  );
}

function EyebrowSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("mb-2 h-3.5 w-24", className)} />;
}

/** The page's title, with Bounce, and anything beside it. */
function Header({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <PageHeader className={className}>
      <PageTitle ket="default">{title}</PageTitle>
      {children && <PageActions>{children}</PageActions>}
    </PageHeader>
  );
}

function DashboardSkeleton({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <SkeletonPage className="gap-0">
      <Opening />
      <header className={dashboardHeading} data-slot="page-header">
        <PageTitle>{title}</PageTitle>
        <Skeleton className="h-9 w-24" />
      </header>
      <div className={dashboardGrid}>
        <div
          data-slot="week-list-pane"
          className={cn(
            "grid lg:col-start-2 lg:row-start-1 lg:rounded-2xl lg:border lg:border-border lg:bg-card lg:p-5",
            (title === "Progress" || title === "Exercises") && "max-lg:hidden",
          )}
        >
          <Skeleton
            data-slot="date-nav"
            data-part="date-nav"
            className="h-16 rounded-xl"
          />
          <div
            data-slot="week-totals"
            className="flex h-20 items-center justify-around sm:h-15"
          >
            {[1, 2, 3].map((key) => (
              <Skeleton key={key} className="size-8 rounded-full" />
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 lg:grid-cols-1">
            {Array.from({ length: 7 }, (_, index) => (
              <Skeleton key={index} className="h-20 rounded-xl lg:h-14" />
            ))}
          </div>
        </div>
        <div
          data-slot={title === "Week" ? "week-main" : "dashboard-main"}
          className="grid min-w-0 gap-4 lg:col-start-1 lg:row-start-1 lg:gap-6"
        >
          {children}
        </div>
      </div>
    </SkeletonPage>
  );
}
export function WeekSkeleton() {
  return (
    <DashboardSkeleton title="Week">
      <Skeleton className="h-55 rounded-2xl lg:h-64" />
      <Skeleton className="h-96 rounded-2xl" />
    </DashboardSkeleton>
  );
}
/**
 * The workout's bar: back, title, set circles, elapsed time and Finish.
 * Back, the time and Finish hold their words, hidden, in the bar's own
 * classes, so they take the same room as on the workout's bar at any text
 * size, and the save state beside Finish breaks onto its own line at the
 * same widths.
 */
function WorkoutBarSkeleton() {
  // Forced colours would draw the borders, so there they keep only their
  // room, as the other placeholders do once their fill is gone.
  const placeholder = "border-transparent bg-secondary forced-colors:invisible";
  return (
    <>
      <Skeleton className={cn(backButtonClass, "order-1", placeholder)}>
        <span className="size-4 flex-none" />
        <span className="invisible">Week</span>
      </Skeleton>
      <Skeleton className="order-2 h-5 flex-[1_1_5rem] lg:max-w-[40%] lg:flex-initial lg:basis-48" />
      <span aria-hidden="true" className="order-5 h-0 basis-full lg:hidden" />
      <Skeleton className="order-6 h-3.5 min-w-0 flex-1 lg:order-3" />
      <Skeleton className={cn(elapsedClass, "rounded-md", placeholder)}>
        <span className="size-4 flex-none" />
        <strong className="invisible font-medium">0:00</strong>
      </Skeleton>
      <Skeleton
        className={cn(
          buttonVariants({ appearance: "outline" }),
          finishButtonClass,
          "rounded-md",
          placeholder,
        )}
      >
        <span className="invisible">
          Finish<span className="hidden sm:inline"> workout</span>
        </span>
      </Skeleton>
    </>
  );
}

/**
 * The bar a page opens with in the header's takeover slot: the workout's
 * skeleton bar on /workout, and nothing elsewhere.
 */
export function openingBar(pathname: string) {
  // The router opens the page under any spelling of its path.
  return pathname.replace(/\/$/, "").toLowerCase() === "/workout" ? (
    <WorkoutBarSkeleton />
  ) : null;
}

/**
 * The workout's sets beside its rest timer, as the workout lays them out,
 * with its bar in the top bar.
 */
export function WorkoutSkeleton() {
  return (
    <SkeletonPage className="gap-5 pt-1 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-x-8">
      <Opening />
      <TakeoverBar>
        <WorkoutBarSkeleton />
      </TakeoverBar>
      <div className="grid gap-4 lg:col-start-1 lg:row-start-1">
        <Skeleton className="h-5 w-3/4" />
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-48 rounded-lg" />
        ))}
      </div>
      <div className="grid gap-4 lg:col-start-2 lg:row-start-1">
        {/* On phones the timer, Done and Skip are pinned to the bottom of
            the screen, out of the page's flow, so the skeleton leaves them
            out. */}
        <Skeleton className="h-56 rounded-xl max-lg:hidden" />
        <Skeleton className="h-14 rounded-lg max-lg:hidden" />
        <Skeleton className="h-12" />
      </div>
    </SkeletonPage>
  );
}

export const progressColumnsClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-6";
/** History's list, with the selected session beside it from 1024px. */
export const historyColumnsClass =
  "grid items-start gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]";

/**
 * History's second column from 1024px, matching `historyColumnsClass`: the
 * first column is 28rem, or the width less the 1.5rem gap when narrower.
 * The selected session's detail follows its row in the page, so Tab moves
 * from the row into the detail, and this places it in the column beside the
 * list, so the detail can stay in view while the list scrolls. The column
 * and the detail's bottom margin reach 4rem past the list, into the page's
 * bottom padding, so a detail taller than the list keeps that space below it.
 */
export const historyDetailColumnClass =
  "lg:absolute lg:top-0 lg:right-0 lg:left-[calc(min(28rem,100%-1.5rem)+1.5rem)] lg:min-h-[calc(100%+4rem)] lg:*:mb-16";

/** The exercise catalogue's cards: one column on phones, two from 640px. */
export const exerciseGridClass = "m-0 grid list-none gap-3 p-0 sm:grid-cols-2";

export function FoodSkeleton() {
  return (
    <DashboardSkeleton title="Food">
      <div className="grid min-w-0 gap-6">
        <div
          data-part="food-totals"
          className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-2xl border border-border bg-card p-5"
        >
          <Skeleton className="size-28 rounded-full lg:size-32" />
          <div className="grid gap-3">
            <Skeleton className="h-16 w-28" />
            <Skeleton className="h-16 w-28" />
          </div>
        </div>
        <Skeleton className="h-44 w-full rounded-xl sm:h-36" />
        <div>
          <EyebrowSkeleton className="w-14" />
          <Skeleton className="h-28 w-full rounded-xl" />
        </div>
      </div>
      <div data-part="food-side" className="flex min-w-0 flex-col gap-6">
        <div>
          <EyebrowSkeleton />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
        <div>
          <EyebrowSkeleton />
          <Skeleton className="h-36 w-full rounded-xl lg:h-48" />
        </div>
      </div>
    </DashboardSkeleton>
  );
}

export function ProgressSkeleton() {
  return (
    <DashboardSkeleton title="Progress">
      <Skeleton className="h-11 w-full" />
      <div className={progressColumnsClass}>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <div>
            <EyebrowSkeleton className="w-32" />
            <Skeleton className="h-52 w-full rounded-xl sm:h-64" />
          </div>
          <div>
            <EyebrowSkeleton className="w-40" />
            <Skeleton className="h-56 w-full rounded-xl" />
          </div>
          <div>
            <EyebrowSkeleton />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
          <div>
            <EyebrowSkeleton className="w-32" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </DashboardSkeleton>
  );
}

/** History: a month of rows, with the detail pane beside them from 1024px. */
export function HistorySkeleton() {
  return (
    <SkeletonPage className="gap-6">
      <Opening />
      <Header title="History" />
      <div className={historyColumnsClass}>
        <div className="grid gap-px overflow-hidden rounded-xl border border-border bg-card">
          <Skeleton className="h-7 w-full rounded-none" />
          {Array.from({ length: 6 }, (_, index) => (
            <Skeleton key={index} className="h-13 w-full rounded-none" />
          ))}
        </div>
        <Skeleton className="hidden h-96 w-full rounded-xl lg:block" />
      </div>
    </SkeletonPage>
  );
}

export function BodySkeleton() {
  return (
    <DashboardSkeleton title="Bodyweight">
      <Skeleton className="h-11 w-full" />

      <Skeleton className="h-56 w-full" />
    </DashboardSkeleton>
  );
}

/** Exercises: the filters and the catalogue's cards. */
export function ExercisesSkeleton() {
  return (
    <DashboardSkeleton title="Exercises">
      <Skeleton className="h-10 w-full" />
      <div className="flex flex-wrap gap-1.5">
        {["w-10", "w-24", "w-24", "w-36"].map((width, index) => (
          <Skeleton key={index} className={cn("h-9 rounded-lg", width)} />
        ))}
      </div>
      <div className={exerciseGridClass}>
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </DashboardSkeleton>
  );
}

/** A Settings group: its small label, then a card of rows. */
function GroupSkeleton({ rows }: { rows: number }) {
  return (
    <div className="grid gap-2">
      <Skeleton className="h-3.5 w-24" />
      <div className="grid divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-card">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex min-h-13 items-center gap-3 px-4">
            <Skeleton className="h-4 w-36 max-w-[60%]" />
            <Skeleton className="ms-auto h-4 w-14" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The repeating week's seven day cells. */
function WeekCellsSkeleton() {
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: 7 }, (_, index) => (
        <Skeleton key={index} className="h-14 rounded-lg" />
      ))}
    </div>
  );
}

/**
 * Settings in its own layout: the section menu beside the groups from
 * 1024px, and the groups in two columns from 1280px.
 */
export function SettingsSkeleton() {
  return (
    <SkeletonPage className="gap-6">
      <Opening />
      <PageHeader>
        <PageTitle ket="default">Settings</PageTitle>
      </PageHeader>
      <div className="grid min-w-0 gap-8 lg:grid-cols-[12.5rem_minmax(0,1fr)] lg:items-start">
        <div className="hidden gap-2 lg:grid">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-full rounded-lg" />
          ))}
        </div>
        <div className="grid min-w-0 gap-6 xl:grid-cols-2 xl:items-start">
          <div className="grid min-w-0 gap-6">
            <div className="grid gap-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-28 w-full rounded-xl" />
            </div>
            <div className="grid gap-2">
              <Skeleton className="h-3.5 w-16" />
              <div className="grid gap-3 rounded-xl border border-border bg-card p-3.5 shadow-card">
                <WeekCellsSkeleton />
              </div>
            </div>
            <GroupSkeleton rows={3} />
          </div>
          <div className="grid min-w-0 gap-6">
            <GroupSkeleton rows={5} />
            <GroupSkeleton rows={5} />
          </div>
        </div>
      </div>
    </SkeletonPage>
  );
}

/** Repeating week in its own layout: the plan, the days and the routines. */
export function ScheduleSkeleton() {
  return (
    <SkeletonPage className="gap-6">
      <Opening />
      <PageHeader>
        <div className="grid gap-2">
          <Skeleton className="h-5 w-24" />
          <PageTitle>Repeating week</PageTitle>
        </div>
      </PageHeader>
      <GroupSkeleton rows={2} />
      <div className="grid gap-2">
        <Skeleton className="h-3.5 w-16" />
        <div className="grid gap-4 rounded-xl border border-border bg-card p-3.5 shadow-card">
          <WeekCellsSkeleton />
          <Cards count={3} className="h-9 w-full rounded-xl" />
        </div>
      </div>
      <GroupSkeleton rows={3} />
    </SkeletonPage>
  );
}

/** A page whose heading names the session, plan or proposal it shows. */
export function DetailSkeleton() {
  return (
    <SkeletonPage className="gap-4">
      <Opening />
      <Skeleton className="h-10 w-36" />
      <PageHeader>
        <div className="grid min-w-0 gap-1">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-9 w-56 max-w-full" />
        </div>
      </PageHeader>
      <Cards count={4} className="h-24 w-full" />
    </SkeletonPage>
  );
}

/** The skeleton of the page the location shows. */
export function RouteSkeleton() {
  const router = useRouter();
  const matches = useMatches();
  const routeId = matches[matches.length - 1]?.routeId;
  const Pending = routeId
    ? router.routesById[routeId].options.pendingComponent
    : undefined;
  return Pending ? <Pending /> : <DetailSkeleton />;
}
