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
 * A calendar day (YYYY-MM-DD) as a local date at the given time, for the
 * iOS date picker. Sets the year with `setFullYear`, since the `Date`
 * constructor reads years 0 to 99 as 1900 to 1999.
 */
export function pickerDate(day: string, hours: number, minutes = 0) {
  const [year, month, date] = day.split("-").map(Number);
  const result = new Date(2000, 0, 1, hours, minutes);
  result.setFullYear(year ?? 2000, (month ?? 1) - 1, date ?? 1);
  return result;
}

const msPerDay = 86_400_000;
/** 15 October 1582, the first day of the Gregorian calendar, in days since 1970. */
const gregorianStart = -141_427;

/**
 * The calendar day (YYYY-MM-DD) the iOS date picker shows for a date it
 * returns, with the year padded to four digits. The picker receives a date
 * as ISO text and returns it as milliseconds. iOS reads days before 15
 * October 1582 in the Julian calendar, which JavaScript's `Date` doesn't use,
 * so those days are converted from the Julian calendar.
 */
export function pickedDay(date: Date) {
  const pad = (value: number, length: number) => String(value).padStart(length, "0");
  const day = Math.floor((date.getTime() - date.getTimezoneOffset() * 60_000) / msPerDay);
  if (day >= gregorianStart)
    return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
  // The Julian calendar date of a Julian day number (Richards, 2013).
  const c = day + 2_440_588 + 32_082;
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const year = d - 4800 + Math.floor(m / 10);
  return `${pad(year, 4)}-${pad(m + 3 - 12 * Math.floor(m / 10), 2)}-${pad(e - Math.floor((153 * m + 2) / 5) + 1, 2)}`;
}
