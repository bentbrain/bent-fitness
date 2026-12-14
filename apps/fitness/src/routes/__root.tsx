import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  createRootRoute,
  HeadContent,
  Scripts,
  Outlet,
  useRouterState,
} from "@tanstack/react-router";
import { ClerkProvider } from "@clerk/tanstack-react-start";
import { Button } from "@bent/ui/sdk/button";
import { readiness } from "../server/functions";
import {
  accountLocked,
  SignedOut,
  subscribeAccountLock,
} from "../account-guard";
import { AccountLocked } from "../components/account-locked";
import { FeedbackToolbar } from "../components/feedback-toolbar";
import { isPublicPage } from "../public-pages";
import {
  PublicPage,
  PublicText,
  PublicTitle,
} from "../components/ui/public-page";
import css from "../styles.css?url";
import {
  readThemePreference,
  saveThemePreference,
  themeClass,
  type Appearance,
  type ThemePreference,
  themeColors,
  ThemePreferenceContext,
} from "../theme";
/** The appearances that get their own browser bar colour. */
const schemes: Appearance[] = ["light", "dark"];
/**
 * The page's last answer about the app's setup, which names no account. The
 * first one arrives with the server's render.
 */
let lastReadiness: Awaited<ReturnType<typeof readiness>> | undefined;

export const Route = createRootRoute({
  staleTime: Infinity,
  shouldReload: false,
  beforeLoad: () => ({ theme: readThemePreference() }),
  // While nobody is signed in, an open account's page stays as it was: see
  // account-guard.
  loader: async () => {
    try {
      lastReadiness = await readiness();
      return lastReadiness;
    } catch (error) {
      if (error instanceof SignedOut && lastReadiness) return lastReadiness;
      throw error;
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { title: "byo.fitness" },
      {
        name: "description",
        content:
          "Plan workouts, record runs and log meals on the web and iPhone. Connect your own AI assistant to log food or propose a training plan.",
      },
      { name: "application-name", content: "byo.fitness" },
      { name: "apple-mobile-web-app-title", content: "byo.fitness" },
      { property: "og:site_name", content: "byo.fitness" },
      { property: "og:title", content: "byo.fitness" },
      {
        property: "og:description",
        content:
          "Plan workouts, track runs and log meals. Bring your own AI assistant.",
      },
      {
        property: "og:image",
        content: "https://fitness.bent.build/byo-fitness.png",
      },
      {
        property: "og:image:alt",
        content: "Bounce running beside the byo.fitness wordmark",
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
    ],
    links: [
      { rel: "stylesheet", href: css },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/icon.svg", type: "image/svg+xml" },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: "/favicon-32x32.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "192x192",
        href: "/icon-192.png",
      },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "alternate",
        type: "text/plain",
        href: "/llms.txt",
        title: "byo.fitness for AI assistants",
      },
    ],
  }),
  component: Root,
  // A request refused because another tab signed in another account locks
  // the page, wherever it was made: see account-guard.
  errorComponent: ({ reset }) =>
    accountLocked() ? (
      <AccountLocked />
    ) : (
      <PublicPage>
        <PublicTitle ket="default">We could not open your plan.</PublicTitle>
        <PublicText>
          Check your connection, then try again. Pending changes remain on this
          device.
        </PublicText>
        <Button onClick={() => reset()}>Try again</Button>
      </PublicPage>
    ),
});
function Root() {
  const loaded = Route.useLoaderData();
  const { ready, accountServices } = loaded;
  useEffect(() => {
    lastReadiness = loaded;
  }, [loaded]);
  const rendered = Route.useRouteContext().theme;
  // The server's cookie sets the first render; a change applies at once,
  // even offline, without reloading the page's data.
  const [theme, setTheme] = useState(rendered);
  const themeSetting = useMemo(
    () => ({
      theme,
      change: (next: ThemePreference) => {
        saveThemePreference(next);
        setTheme(next);
      },
    }),
    [theme],
  );
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  // A locked page shows no private screen again, even one browser history
  // returns to: see account-guard.
  const locked = useSyncExternalStore(
    subscribeAccountLock,
    accountLocked,
    () => false,
  );
  return (
    <html lang="en" className={themeClass(theme)}>
      <head>
        <HeadContent />
        {/* The browser bar matches the header in each appearance. */}
        {schemes.map((scheme) => (
          <meta
            key={scheme}
            name="theme-color"
            media={`(prefers-color-scheme: ${scheme})`}
            data-scheme={scheme}
            content={themeColors[theme === "system" ? scheme : theme]}
          />
        ))}
      </head>
      <body>
        <ThemePreferenceContext.Provider value={themeSetting}>
          {isPublicPage(pathname) ? (
            <Outlet />
          ) : ready ||
            (accountServices &&
              pathname.replace(/\/$/, "") === "/delete-account") ? (
            <ClerkProvider
              appearance={{
                // Clerk's sign-in and account screens read the page's tokens,
                // so they follow the light or dark appearance.
                variables: {
                  colorPrimary: "var(--emphasis)",
                  colorPrimaryForeground: "var(--emphasis-foreground)",
                  colorBackground: "var(--card)",
                  colorForeground: "var(--card-foreground)",
                  colorMuted: "var(--muted)",
                  colorMutedForeground: "var(--muted-foreground)",
                  colorNeutral: "var(--foreground)",
                  colorInput: "var(--card)",
                  colorInputForeground: "var(--foreground)",
                  colorBorder: "var(--border-strong)",
                  colorRing: "var(--ring)",
                  colorDanger: "var(--destructive)",
                  colorSuccess: "var(--done)",
                  colorModalBackdrop: "var(--backdrop)",
                },
              }}
            >
              {locked ? <AccountLocked /> : <Outlet />}
            </ClerkProvider>
          ) : (
            <PublicPage>
              <PublicTitle ket="default">
                Account services need setup.
              </PublicTitle>
              <PublicText>
                The app owner needs to configure authentication, the fitness
                database and account access.
              </PublicText>
            </PublicPage>
          )}
          <FeedbackToolbar />
        </ThemePreferenceContext.Provider>
        <Scripts />
      </body>
    </html>
  );
}
