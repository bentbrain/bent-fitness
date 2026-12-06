import type { SessionKind } from "@bent/fitness-contracts/logbook";

/**
 * Tailwind classes for a session's colour on marks that aren't a swatch:
 * bars, chart lines and the 4px edge under a detail header. Spelled out so
 * Tailwind finds every class.
 */
export const sessionFill: Record<SessionKind, string> = {
  a: "bg-session-a",
  b: "bg-session-b",
  c: "bg-session-c",
  run: "bg-session-run",
  other: "bg-session-other",
};

export const sessionText: Record<SessionKind, string> = {
  a: "text-session-a",
  b: "text-session-b",
  c: "text-session-c",
  run: "text-session-run",
  other: "text-session-other",
};

/** Text in the session's colour that reads on the page and on cards. */
export const sessionSoftText: Record<SessionKind, string> = {
  a: "text-session-a-soft-foreground",
  b: "text-session-b-soft-foreground",
  c: "text-session-c-soft-foreground",
  run: "text-session-run-soft-foreground",
  other: "text-session-other-soft-foreground",
};

export const sessionEdge: Record<SessionKind, string> = {
  a: "border-session-a",
  b: "border-session-b",
  c: "border-session-c",
  run: "border-session-run",
  other: "border-session-other",
};

/** A dashed outline in the session's colour, for a block still planned. */
export const sessionDashed: Record<SessionKind, string> = {
  a: "border-session-a/60",
  b: "border-session-b/60",
  c: "border-session-c/60",
  run: "border-session-run/60",
  other: "border-session-other/60",
};

/** "41:05" from seconds; hours lead when there are any, as "1:02:09". */
export function clockText(totalSeconds: number) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}

/** "41 minutes 5 seconds", for labels. */
export function clockWords(totalSeconds: number) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const parts = [];
  if (minutes) parts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
  if (rest || !minutes)
    parts.push(`${rest} ${rest === 1 ? "second" : "seconds"}`);
  return parts.join(" ");
}
