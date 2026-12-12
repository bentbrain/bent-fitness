import { useMatches, useRouter } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@bent/ui/utils";
import { Page, PageActions, PageHeader, PageTitle } from "./ui/page";
import { ScreenHead } from "./ui/screen-parts";
import { Skeleton } from "./ui/skeleton";
import {
  backButtonClass,
  elapsedClass,
  finishButtonClass,
} from "./workout-bar-classes";
import { buttonVariants } from "@bent/ui/sdk/button";
import { TakeoverBar } from "./takeover";
import { weekCopy, weekDays } from "@bent/fitness-contracts/week";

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

/** A page with the Food, Body and Progress screens' heading. */
function ScreenSkeleton({
  title,
  ket = false,
  children,
}: {
  title: string;
  ket?: boolean;
  children: ReactNode;
}) {
  return (
    <SkeletonPage className="block gap-0 wrap-normal">
      <Opening />
      <ScreenHead ket={ket}>{title}</ScreenHead>
      <div className="grid gap-3">{children}</div>
    </SkeletonPage>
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

/**
 * Text that stands in for words that will show, in their place and size:
 * each line is a skeleton bar.
 */
function TextSkeleton({ children }: { children: string }) {
  return (
    <span
      aria-hidden="true"
      className="animate-pulse rounded-md bg-secondary box-decoration-clone text-transparent select-none"
    >
      {children}
    </span>
  );
}

/** A section's eyebrow, at its size. */
function EyebrowSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("mb-2 h-3.5 w-24", className)} />;
}

/** The page's title, with Ket, and anything beside it. */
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

/**
 * The date card in its own boxes, as it shows today: the steps, the date
 * in the middle and Back to today's reserved row.
 */
function DateNavSkeleton({
  part = false,
  week = false,
  className,
}: {
  /** Marks the card with data-part rather than data-slot, inside a page header. */
  part?: boolean;
  /** Reserves Week's line for the chosen day. */
  week?: boolean;
  className?: string;
}) {
  return (
    <div
      {...(part ? { "data-part": "date-nav" } : { "data-slot": "date-nav" })}
      className={cn(
        week
          ? "flex min-h-18 items-center rounded-xl bg-muted px-1"
          : "grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-card p-1.5 shadow-card",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-w-0 items-center gap-1",
          week ? "flex-1" : "translate-y-[1.5625rem]",
        )}
      >
        <Skeleton className="size-11 rounded-full" />
        <p className="m-0 grid min-h-11 min-w-0 flex-1 justify-items-center px-2 py-1">
          <strong className="text-card-title leading-6 font-bold">
            <TextSkeleton>Today</TextSkeleton>
          </strong>
          <span className="inline-flex items-center gap-1 text-meta">
            <TextSkeleton>Monday 1 January</TextSkeleton>
            <span className="size-3.5" />
          </span>
        </p>
        <Skeleton className="size-11 rounded-full" />
      </div>
      {!week && <span className="min-h-11" />}
    </div>
  );
}

const ringItemClass = "flex flex-col items-center gap-1 sm:flex-row sm:gap-2.5";
const ringNameClass =
  "text-xs font-medium text-secondary-foreground max-sm:mt-0.5";

/**
 * The week in the week page's own boxes: the title row, the totals, the day
 * list and, beside it from 1024px, the day. Each opens
 * where the skeleton showed it.
 */
export function WeekSkeleton() {
  return (
    <SkeletonPage
      className="gap-0 lg:min-h-[calc(100dvh-var(--header)-env(safe-area-inset-top))] lg:grid-cols-[minmax(0,29rem)_minmax(0,1fr)]"
      data-feedback-private
      data-feedback-redact
    >
      <Opening />
      <div className="grid content-start border-border bg-card lg:border-r">
        <div
          data-slot="page-title"
          className="flex h-18 items-center gap-3 px-gutter lg:h-20"
        >
          <Skeleton className="size-10 rounded-full" />
          <h1 className="m-0 text-[1.625rem] leading-none font-extrabold tracking-[-0.03em]">
            {weekCopy.title}
          </h1>
        </div>
        <div className="px-gutter pb-3">
          <DateNavSkeleton week />
        </div>
        <div
          data-slot="week-totals"
          className="flex items-center justify-around gap-x-6 gap-y-3 px-gutter pb-4 sm:justify-start"
        >
          {[weekCopy.strength, weekCopy.runs, weekCopy.kcal].map((name) => (
            <span key={name} className={ringItemClass}>
              <Skeleton className="size-11 rounded-full" />
              <span className={ringNameClass}>{name}</span>
            </span>
          ))}
        </div>
        <ol className="m-0 list-none border-b border-border p-0 max-lg:grid max-lg:grid-cols-7 max-lg:px-gutter max-lg:pb-3 lg:divide-y lg:divide-border lg:border-t">
          {weekDays("2026-01-05").map((day) => (
            <li key={day}>
              <div className="flex flex-col items-center gap-1 py-2 lg:hidden">
                <div className="grid justify-items-center gap-0.5">
                  <span className="text-[0.6875rem]">
                    <TextSkeleton>MON</TextSkeleton>
                  </span>
                  <Skeleton className="size-7 rounded-full" />
                </div>
                <Skeleton className="size-4 rounded-full" />
              </div>
              <div className="hidden min-h-14 items-center gap-3 px-gutter lg:flex">
                <Skeleton className="h-4 w-15" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="size-4 rounded-full" />
              </div>
            </li>
          ))}
        </ol>
      </div>
      <div
        data-slot="week-main"
        className="grid min-w-0 content-start gap-5 pb-8"
      >
        <div className="grid gap-5 px-gutter">
          <Skeleton className="h-14 w-3/4 lg:h-16" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-12 w-72 max-w-full" />
        </div>
        <Skeleton className="h-1 w-full rounded-none" />
        <div className="px-gutter">
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    </SkeletonPage>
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

/** The Food page: the day, with saved meals and the last 7 days beside it from 1024px. */
export const foodPageClass =
  "gap-6 wrap-normal lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-x-8";

/** Progress's overview: sessions, last week and bodyweight, with key lifts beside them from 1024px. */
export const progressColumnsClass =
  "grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]";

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

/** Food in its own layout: rings and totals, the form and the day's meals, then saved meals and the week, beside them from 1024px. */
export function FoodSkeleton() {
  return (
    <SkeletonPage className={foodPageClass}>
      <Opening />
      <PageHeader className="lg:col-span-full">
        <PageTitle ket="default">Food</PageTitle>
        <PageActions className="sm:justify-end">
          <DateNavSkeleton part className="w-full sm:w-88" />
        </PageActions>
      </PageHeader>
      <div className="grid min-w-0 gap-6">
        <div
          data-part="food-totals"
          className="flex flex-wrap items-center gap-x-6 gap-y-4"
        >
          <Skeleton className="size-40 rounded-full lg:size-[11.25rem]" />
          <div className="grid gap-3">
            <Skeleton className="h-11 w-28" />
            <Skeleton className="h-11 w-28" />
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
    </SkeletonPage>
  );
}

/** Progress's overview: sessions per week, last week and bodyweight, with key lifts and History beside them. */
export function ProgressSkeleton() {
  return (
    <SkeletonPage className="gap-6">
      <Opening />
      <Header title="Progress" className="sm:items-center">
        <Skeleton className="h-11 w-72 max-sm:w-full" />
      </Header>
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
    </SkeletonPage>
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
    <ScreenSkeleton title="Bodyweight">
      <Skeleton className="h-11 w-full" />
      <DateNavSkeleton />
      <Skeleton className="h-56 w-full" />
    </ScreenSkeleton>
  );
}

/** Exercises: the filters and the catalogue's cards. */
export function ExercisesSkeleton() {
  return (
    <SkeletonPage className="gap-6">
      <Opening />
      <Header title="Exercises" />
      <div className="flex flex-wrap gap-1.5">
        {["w-10", "w-24", "w-24", "w-36"].map((width, index) => (
          <Skeleton key={index} className={cn("h-9 rounded-lg", width)} />
        ))}
      </div>
      <div className={cn(exerciseGridClass, "xl:grid-cols-3")}>
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </SkeletonPage>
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
