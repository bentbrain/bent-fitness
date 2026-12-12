import { Link, useLocation } from "@tanstack/react-router";
import { openingBar } from "./skeletons";
import type { ReactNode } from "react";
import { Button } from "@bent/ui/sdk/button";
import { Icon } from "./icons";
import { PageRegion } from "./page-region";
import { TakeoverContext, useTakeoverSlot } from "./takeover";
import type { IconName } from "./icons";
import { cn } from "@bent/ui/utils";
const navigationItems = [
  {
    to: "/",
    name: "Week",
    icon: "week",
    paths: ["/", "/plan", "/workout", "/run"],
  },
  { to: "/guides", name: "Exercises", icon: "exercises", paths: ["/guides"] },
  { to: "/food", name: "Food", icon: "food", paths: ["/food"] },
  {
    to: "/progress",
    name: "Progress",
    icon: "progress",
    paths: ["/progress", "/history", "/body"],
  },
] satisfies {
  to: "/" | "/guides" | "/food" | "/progress";
  name: string;
  icon: IconName;
  paths: string[];
}[];
/** What the frame shows: the header's save state and the navigation. */
type Frame = {
  status: { state: string; text: string };
  navigation: boolean;
  /** Header tools that need the account, such as the command bar. */
  tools?: ReactNode;
  profile?: ReactNode;
};
/**
 * The header, navigation and page frame, which render before the account
 * loads. Navigation shows while the account loads, and once it has, if the
 * account has set up its plan. A workout in progress takes over the header
 * with its own bar.
 */
export function AccountFrame({
  profile,
  navigation,
  status,
  tools,
  children,
}: Frame & { children: ReactNode }) {
  const location = useLocation();
  // The server draws a workout's bar too, so the header keeps its height
  // when the page opens in the browser.
  const slot = useTakeoverSlot(navigation && openingBar(location.pathname));
  const takeover = navigation && slot.active;
  const path = location.pathname.toLowerCase().replace(/\/$/, "") || "/";
  const dashboard = ["/", "/food", "/progress", "/body", "/guides"].includes(
    path,
  );
  return (
    <TakeoverContext.Provider value={slot.context}>
      <div
        data-slot="app-shell"
        data-takeover={takeover || undefined}
        className="min-h-dvh"
      >
        <PageRegion
          kind="banner"
          render={<header />}
          className={cn(
            "sticky top-0 z-30 flex h-[calc(var(--header)+env(safe-area-inset-top))] items-center gap-2 border-b border-border bg-card pt-[env(safe-area-inset-top)] pr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] text-foreground sm:gap-3",
            !takeover &&
              "bg-background lg:px-[max(var(--gutter),calc((100%-70rem)/2))]",
            // The workout's bar wraps to two lines on phones, with the save
            // state on the first beside Finish and the set circles below
            // across the whole width.
            takeover &&
              "h-auto min-h-[calc(var(--header)+env(safe-area-inset-top))] gap-y-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 max-lg:flex-wrap sm:gap-y-2 lg:h-[calc(var(--header)+env(safe-area-inset-top))] lg:pt-[env(safe-area-inset-top)] lg:pb-0",
          )}
          aria-label="App header"
        >
          <div
            ref={slot.ref}
            data-slot="takeover-bar"
            className={cn(
              "flex h-full min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3 lg:flex-nowrap",
              // On phones the bar's parts join the header's own rows.
              takeover ? "max-lg:contents" : "hidden",
            )}
          >
            {slot.placeholder}
          </div>
          {!takeover && (
            <>
              <Button
                className="-mx-2 inline-flex min-h-11 flex-none items-center gap-2 rounded-md px-2 text-xl font-extrabold tracking-[-0.055em] text-foreground no-underline lg:text-[1.375rem]"
                render={
                  <Link
                    to="/"
                    search={{}}
                    activeOptions={{ exact: true, includeSearch: false }}
                  />
                }
              >
                <span data-slot="app-brand">
                  bent<span className="text-emphasis">/</span>fitness
                </span>
              </Button>
              {navigation && (
                <PageRegion
                  className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(var(--tabbar)+env(safe-area-inset-bottom))] grid-cols-4 border-t border-border bg-card px-[max(0.5rem,env(safe-area-inset-left))] pt-1.5 pb-[env(safe-area-inset-bottom)] lg:static lg:ml-auto lg:flex lg:h-auto lg:items-center lg:gap-1 lg:border-t-0 lg:bg-transparent lg:p-0"
                  aria-label="Main navigation"
                >
                  {navigationItems.map((item) => (
                    <Button
                      key={item.to}
                      className="group flex flex-col items-center justify-center gap-1 rounded-md text-[0.6875rem] font-semibold text-muted-foreground no-underline transition-colors aria-[current=page]:text-foreground lg:min-h-10 lg:flex-row lg:gap-2 lg:rounded-xl lg:px-3 lg:text-sm lg:hover:bg-muted lg:hover:text-foreground lg:aria-[current=page]:bg-volt lg:aria-[current=page]:text-volt-foreground xl:px-4"
                      aria-current={
                        item.paths.includes(path) ? "page" : undefined
                      }
                      render={
                        <Link
                          to={item.to}
                          search={{ date: location.search.date }}
                          activeOptions={{ exact: true, includeSearch: false }}
                        />
                      }
                    >
                      <span className="grid h-7 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-volt group-aria-[current=page]:text-volt-foreground lg:size-auto lg:bg-transparent lg:group-aria-[current=page]:bg-transparent">
                        <Icon name={item.icon} size={18} />
                      </span>
                      {item.name}
                    </Button>
                  ))}
                </PageRegion>
              )}
              <span className="flex-1 lg:ml-auto lg:flex-none" />
              {tools}
            </>
          )}
          <div
            data-slot="account-tools"
            className={cn(
              "flex min-w-0 flex-initial items-center justify-end gap-1 sm:gap-2",
              // On phones the save state follows Finish in the bar's first
              // row, and a long one truncates. Its width stays the same
              // whatever it says, so the bar keeps its height and the workout
              // below stays in place as it saves.
              takeover && "max-lg:order-4 max-lg:w-22 max-lg:flex-none",
            )}
            data-feedback-private
            data-feedback-redact
          >
            <span
              data-slot="sync-state"
              className="min-w-0 truncate rounded-full px-2 py-1 text-xs leading-tight font-medium text-muted-foreground before:mr-1.5 before:inline-block before:size-1.5 before:rounded-full before:bg-done before:align-middle before:content-[''] data-[state=busy]:before:bg-pending data-[state=error]:bg-missed-soft data-[state=error]:text-missed-soft-foreground data-[state=error]:before:bg-missed data-[state=offline]:before:bg-pending"
              data-state={status.state}
              role="status"
            >
              {status.text}
            </span>
            {navigation && !takeover && (
              <Button
                className="grid size-10 flex-none place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-[current=page]:bg-volt aria-[current=page]:text-volt-foreground"
                aria-label="Settings"
                aria-current={
                  // The repeating week opens from Settings.
                  ["/settings", "/schedule"].includes(location.pathname)
                    ? "page"
                    : undefined
                }
                render={<Link to="/settings" search={{}} />}
              >
                <Icon name="settings" />
              </Button>
            )}
            {profile && (
              <span className={cn(takeover && "hidden")}>{profile}</span>
            )}
          </div>
        </PageRegion>
        <main
          data-slot="content"
          className={cn(
            "mx-auto w-full min-w-0",
            takeover
              ? // Room for the rest timer pinned to the bottom on phones,
                // at its current height.
                "pb-[calc(var(--rest-dock,8rem)+max(0.75rem,env(safe-area-inset-bottom))+1rem)]"
              : "pb-[calc(var(--tabbar)+env(safe-area-inset-bottom)+2.5rem)]",
            "pr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] lg:pb-16",
            navigation && dashboard
              ? "max-w-[74rem]"
              : navigation
                ? "max-w-page pt-6 lg:pt-8"
                : "max-w-3xl pt-6 lg:pt-8",
            takeover && "max-w-[80rem]",
          )}
        >
          {children}
        </main>
      </div>
    </TakeoverContext.Provider>
  );
}
