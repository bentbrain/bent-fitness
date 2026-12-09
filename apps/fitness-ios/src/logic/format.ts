/** A date for status lines, such as "20 Nov 2026, 6:10 am". */
export function formatTime(ms: number | null | undefined, locale?: string): string | null {
  if (!ms) return null;
  return new Date(ms).toLocaleString(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDay(ms: number | null | undefined, locale?: string): string | null {
  if (!ms) return null;
  return new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

/** A run's duration and distance, such as "28 min · 4.6 km", rounded for reading. */
export function runText(run: { minutes: number; distanceKm: number }) {
  const round = (value: number) => String(Math.round(value * 100) / 100);
  return `${round(run.minutes)} min · ${round(run.distanceKm)} km`;
}

/**
 * The picker's local time on an ISO day. `setFullYear` keeps years 0 to 99
 * as they are, where `new Date(year, …)` would read them as 1900 to 1999.
 */
export function pickerDate(day: string, hours: number, minutes = 0) {
  const [year = 2000, month = 1, date = 1] = day.split("-").map(Number);
  const at = new Date(2000, 0, 1, hours, minutes);
  at.setFullYear(year, month - 1, date);
  return at;
}

/** The ISO day of a date the picker returns, with a four-digit year. */
export function pickedDay(date: Date) {
  return `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
