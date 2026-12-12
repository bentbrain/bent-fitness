import { createContext, useContext } from "react";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import {
  themePreference,
  type ThemePreference,
} from "@bent/fitness-contracts/appearance";

export type { ThemePreference };
export type Appearance = "light" | "dark";

/** The cookie that keeps the Appearance setting for the server's render. */
const themeCookie = "fitness-theme";

/** The browser bar colour behind the header in each appearance. */
export const themeColors: Record<Appearance, string> = {
  light: "#141612",
  dark: "#1c2016",
};

/** Reads the Appearance setting from the request's cookie, or the page's. */
export const readThemePreference = createIsomorphicFn()
  .server(() => themePreference(getCookie(themeCookie)))
  .client(() =>
    themePreference(
      document.cookie
        .split("; ")
        .find((entry) => entry.startsWith(`${themeCookie}=`))
        ?.slice(themeCookie.length + 1),
    ),
  );

/** The class <html> carries for a setting: none follows the device. */
export function themeClass(theme: ThemePreference) {
  return theme === "system" ? undefined : theme;
}

/** The Appearance setting and how to change it. The root route provides it. */
export const ThemePreferenceContext = createContext<{
  theme: ThemePreference;
  change: (theme: ThemePreference) => void;
}>({ theme: "system", change: saveThemePreference });

/** The Appearance setting the page shows now. */
export function useThemePreference() {
  return useContext(ThemePreferenceContext).theme;
}

/** Changes the Appearance setting without reloading the page's data. */
export function useChangeThemePreference() {
  return useContext(ThemePreferenceContext).change;
}

/**
 * Saves the Appearance setting for a year and applies it to the page at
 * once, so the next server render matches what the person sees now.
 */
export function saveThemePreference(theme: ThemePreference) {
  document.cookie =
    theme === "system"
      ? `${themeCookie}=; Path=/; Max-Age=0; SameSite=Lax`
      : `${themeCookie}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  const name = themeClass(theme);
  if (name) root.classList.add(name);
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    const scheme = meta.dataset.scheme === "dark" ? "dark" : "light";
    meta.content = themeColors[theme === "system" ? scheme : theme];
  }
}
