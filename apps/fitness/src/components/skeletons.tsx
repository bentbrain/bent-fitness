import { useMatches, useRouter } from "@tanstack/react-router";
import type { ComponentProps, ReactNode } from "react";
import { Card } from "./ui/card";
import { Page, PageHeader, PageTitle } from "./ui/page";
import { ScreenHead } from "./ui/screen-parts";
import { Skeleton } from "./ui/skeleton";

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

/**
 * The week in the week page's own layout, so the date bar, the board and the
 * day below it open where the skeleton showed them.
 */
export function WeekSkeleton() {
  return (
    <SkeletonPage
      className="lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-x-8"
      data-feedback-private
      data-feedback-redact
    >
      <Opening />
      <PageHeader className="lg:col-span-full">
        <PageTitle
          ket="default"
          description={
            <span className="block h-6 w-64 max-w-full animate-pulse rounded-md bg-secondary" />
          }
        >
          Your week
        </PageTitle>
      </PageHeader>
      <div className="grid gap-4 lg:col-span-full">
        <Skeleton className="h-11 w-full" />
        <Card className="gap-3 p-3 sm:p-4">
          <div className="grid gap-3">
            <Skeleton className="h-9 w-full" />
            <ol className="m-0 grid list-none grid-cols-7 gap-0.5 p-0 min-[360px]:gap-1 sm:gap-1.5">
              {Array.from({ length: 7 }, (_, index) => (
                <li key={index} className="flex min-w-0">
                  <Skeleton className="h-[131px] w-full min-[30rem]:h-[128.4px] sm:h-[133.5px] lg:h-32" />
                </li>
              ))}
            </ol>
          </div>
          <div className="border-t border-border pt-3">
            <Skeleton className="h-25 w-full min-[30rem]:h-15 md:h-9" />
          </div>
        </Card>
      </div>
      <div data-slot="week-main" className="grid min-w-0 content-start gap-4">
        <Skeleton className="h-48 w-full" />
      </div>
      <div className="grid min-w-0 content-start gap-4">
        <Skeleton className="h-48 w-full" />
      </div>
    </SkeletonPage>
  );
}

/**
 * The Food page's layout. From 900px the saved meals, form and log sit
 * beside the last 7 days.
 */
export const foodPageClass =
  "block gap-0 wrap-normal min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_320px] min-[900px]:items-start min-[900px]:gap-x-6 min-[900px]:gap-y-0 min-[900px]:*:col-start-1 min-[900px]:[&>[data-slot=food-side]]:col-start-2 min-[900px]:[&>[data-slot=food-side]]:row-[3/span_8]";

/** A day's total in the Food page's tile, with its lines in their sizes. */
function FoodTotalSkeleton() {
  return (
    <div className="grid rounded-lg border border-border bg-card p-4 shadow-card">
      <strong className="text-[1.875rem] leading-[1.1] font-[750] tracking-[-0.02em]">
        <TextSkeleton>0000</TextSkeleton>
      </strong>
      <span className="text-[0.875rem]">
        <TextSkeleton>of 0000 kcal</TextSkeleton>
      </span>
      <Skeleton className="mt-3 mb-2 h-2 w-full rounded-full" />
      <small className="text-[0.8125rem] font-semibold">
        <TextSkeleton>0000 kcal left</TextSkeleton>
      </small>
    </div>
  );
}

/**
 * The Food page in its own layout: the date bar with its day steps, which
 * takes two rows on narrow screens, and the day's totals.
 */
export function FoodSkeleton() {
  return (
    <SkeletonPage className={foodPageClass}>
      <Opening />
      <ScreenHead ket>Food</ScreenHead>
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="size-10 rounded-full" />
        <p className="m-0 mr-auto grid min-w-0 grid-cols-1 leading-tight">
          <strong className="text-card-title font-bold">
            <TextSkeleton>Today</TextSkeleton>
          </strong>
          <span className="text-meta">
            <TextSkeleton>Mon 1 Jan</TextSkeleton>
          </span>
        </p>
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-auto justify-end max-[419px]:basis-full sm:flex-none">
          <Skeleton className="h-11 w-36 flex-auto rounded-full sm:flex-none" />
        </div>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2.5">
        <FoodTotalSkeleton />
        <FoodTotalSkeleton />
      </div>
      <Cards count={2} className="h-28 w-full" />
      <div data-slot="food-side" className="mt-2 min-[900px]:mt-0">
        <Skeleton className="h-48 w-full" />
      </div>
    </SkeletonPage>
  );
}

export function ProgressSkeleton() {
  return (
    <ScreenSkeleton title="Progress" ket>
      <Skeleton className="h-11 w-full" />
      <Cards count={3} className="h-56 w-full" />
    </ScreenSkeleton>
  );
}

export function HistorySkeleton() {
  return (
    <ScreenSkeleton title="History">
      <Cards count={5} className="h-20 w-full" />
    </ScreenSkeleton>
  );
}

export function BodySkeleton() {
  return (
    <ScreenSkeleton title="Bodyweight">
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-56 w-full" />
    </ScreenSkeleton>
  );
}

export function ExercisesSkeleton() {
  return (
    <SkeletonPage>
      <Opening />
      <PageHeader>
        <PageTitle ket="default">Exercises</PageTitle>
      </PageHeader>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3 lg:grid-cols-[repeat(auto-fill,minmax(13.75rem,1fr))] lg:gap-4">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-48 w-full" />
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
