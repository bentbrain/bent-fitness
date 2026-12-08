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
 * A calendar day (YYYY-MM-DD) as a local date at the given time. Sets the
 * year with `setFullYear`, since the `Date` constructor reads years 0 to 99
 * as 1900 to 1999.
 */
export function dateOfDay(day: string, hours: number, minutes = 0) {
  const [year, month, date] = day.split("-").map(Number);
  const result = new Date(2000, 0, 1, hours, minutes);
  result.setFullYear(year ?? 2000, (month ?? 1) - 1, date ?? 1);
  return result;
}

/** A local date's calendar day (YYYY-MM-DD), with the year padded to four digits. */
export function dayOfDate(date: Date) {
  const pad = (value: number, length: number) => String(value).padStart(length, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}
