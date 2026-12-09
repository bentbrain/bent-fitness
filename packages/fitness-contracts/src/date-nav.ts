/**
 * How Week, Food and Bodyweight name and change the day they show. Both
 * apps draw the same date card and calendar sheet from these rules: the
 * card names the day in words, steps a day (a week on Week), opens the
 * calendar and, on any other day, offers Back to today.
 *
 * Dates are ISO days ("2026-12-06"). "Today" on its own only ever names the
 * day shown; the way back always says "Back to today".
 */
import { addDays, mondayOf } from "./domain";

/** The screens that choose the shared day. */
export type DateScreen = "week" | "food" | "body";

export const dateNavCopy = {
  backToToday: "Back to today",
  chooseDate: "Choose date",
  previousDay: "Previous day",
  nextDay: "Next day",
  previousWeek: "Previous week",
  nextWeek: "Next week",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  previousYear: "Previous year",
  nextYear: "Next year",
  chooseMonth: "Choose month and year",
  typeDate: "Type a date",
  done: "Done",
  today: "Today",
  yesterday: "Yesterday",
  tomorrow: "Tomorrow",
  startOfWeek: "Start of this week",
  thisWeek: "This week",
  lastWeek: "Last week",
  entriesHint: "New entries here use this date.",
} as const;

const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function parts(date: string) {
  const at = new Date(date + "T12:00:00Z");
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth(),
    day: at.getUTCDate(),
    weekday: at.getUTCDay(),
  };
}
const shortName = (name: string) => name.slice(0, 3);
const daysBetween = (a: string, b: string) =>
  Math.round(
    (Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000,
  );
/** " 2025" when the date isn't in today's year, else "". */
function yearOf(date: string, today: string) {
  const { year } = parts(date);
  return year === parts(today).year ? "" : ` ${year}`;
}

/** "Fri 4 Dec", with the year when it isn't this year: "Fri 4 Dec 2025". */
export function shortDay(date: string, today: string) {
  const { weekday, day, month } = parts(date);
  return `${shortName(weekdays[weekday] ?? "")} ${day} ${shortName(months[month] ?? "")}${yearOf(date, today)}`;
}

/** "Friday 4 December", with the year when it isn't this year. */
export function longDay(date: string, today: string) {
  const { weekday, day, month } = parts(date);
  return `${weekdays[weekday] ?? ""} ${day} ${months[month] ?? ""}${yearOf(date, today)}`;
}

/** Today, Yesterday, Tomorrow, "2 days ago" or "In 3 days". */
export function relativeDay(date: string, today: string) {
  const n = daysBetween(date, today);
  if (n === 0) return dateNavCopy.today;
  if (n === -1) return dateNavCopy.yesterday;
  if (n === 1) return dateNavCopy.tomorrow;
  return n < 0 ? `${-n} days ago` : `In ${n} days`;
}

/**
 * The day in words: "Today" over "Sunday 6 December", or "Fri 4 Dec" over
 * "2 days ago".
 */
export function dayLabel(date: string, today: string) {
  return date === today
    ? { title: dateNavCopy.today, detail: longDay(today, today) }
    : { title: shortDay(date, today), detail: relativeDay(date, today) };
}

/**
 * The week's dates, "30 Nov – 6 Dec" or "16 – 22 Nov", with the year on
 * either end that isn't this year. The last week of the calendar ends on
 * 31 December 9999.
 */
export function weekRange(monday: string, today: string) {
  const sunday = weekDates(monday).at(-1) ?? monday;
  const a = parts(monday);
  const b = parts(sunday);
  const end = `${b.day} ${shortName(months[b.month] ?? "")}${yearOf(sunday, today)}`;
  return a.month === b.month && a.year === b.year
    ? `${a.day} – ${end}`
    : `${a.day} ${shortName(months[a.month] ?? "")}${yearOf(monday, today)} – ${end}`;
}

/**
 * The week in words: "This week", "Last week" or "Next week" over its
 * range, or the range over "3 weeks ago" or "In 3 weeks".
 */
export function weekLabel(monday: string, today: string) {
  const n = Math.round(daysBetween(monday, mondayOf(today)) / 7);
  const range = weekRange(monday, today);
  if (n === 0) return { title: dateNavCopy.thisWeek, detail: range };
  if (n === -1) return { title: dateNavCopy.lastWeek, detail: range };
  if (n === 1) return { title: dateNavCopy.nextWeek, detail: range };
  return {
    title: range,
    detail: n < 0 ? `${-n} weeks ago` : `In ${n} weeks`,
  };
}

/** How many days ‹ and › move: a week on Week, a day elsewhere. */
export function dateStep(screen: DateScreen) {
  return screen === "week" ? 7 : 1;
}

/**
 * Everything the date card shows and says for the chosen `date`. On Week,
 * a chosen day other than today is named on a line of its own under its
 * week, as `chosen`; elsewhere and on today `chosen` is null. `back` is
 * null on today, when there's nowhere to go back to.
 */
export function dateNav(screen: DateScreen, date: string, today: string) {
  const away = date !== today;
  const step = dateStep(screen);
  // Null past either end of the calendar, where a step has nowhere to go.
  const previous = stepDay(date, -step);
  const next = stepDay(date, step);
  if (screen === "week") {
    const monday = mondayOf(date);
    const week = weekLabel(monday, today);
    const range = weekRange(monday, today);
    const spoken = [
      week.title === range ? range : `${week.title.toLowerCase()}, ${range}`,
      away ? `${longDay(date, today)} chosen` : "",
    ]
      .filter(Boolean)
      .join(", ");
    return {
      away,
      title: week.title,
      detail: week.detail,
      chosen: away ? `${shortDay(date, today)} chosen` : null,
      chooseLabel: `${dateNavCopy.chooseDate}. Showing ${spoken}.`,
      announcement: spoken.charAt(0).toUpperCase() + spoken.slice(1),
      previous: {
        date: previous,
        label: previous
          ? `${dateNavCopy.previousWeek}, ${weekRange(mondayOf(previous), today)}`
          : dateNavCopy.previousWeek,
      },
      next: {
        date: next,
        label: next
          ? `${dateNavCopy.nextWeek}, ${weekRange(mondayOf(next), today)}`
          : dateNavCopy.nextWeek,
      },
      back: away ? backToToday(today) : null,
    };
  }
  const day = dayLabel(date, today);
  const spoken = away
    ? `${longDay(date, today)}, ${relativeDay(date, today).toLowerCase()}`
    : `today, ${longDay(today, today)}`;
  return {
    away,
    title: day.title,
    detail: day.detail,
    chosen: null,
    chooseLabel: `${dateNavCopy.chooseDate}. Showing ${spoken}.`,
    announcement: spoken.charAt(0).toUpperCase() + spoken.slice(1),
    previous: {
      date: previous,
      label: previous
        ? `${dateNavCopy.previousDay}, ${longDay(previous, today)}`
        : dateNavCopy.previousDay,
    },
    next: {
      date: next,
      label: next
        ? `${dateNavCopy.nextDay}, ${longDay(next, today)}`
        : dateNavCopy.nextDay,
    },
    back: away ? backToToday(today) : null,
  };
}

/** The Back to today button, which names where it goes. */
function backToToday(today: string) {
  return {
    date: today,
    text: `${dateNavCopy.backToToday} · ${shortDay(today, today)}`,
    label: `${dateNavCopy.backToToday}, ${longDay(today, today)}`,
  };
}

/**
 * The calendar sheet's quick choices: Today, Yesterday and Start of this
 * week on day screens; This week, Last week and Next week on Week. A
 * shortcut is `chosen` when it matches the day (or week) shown.
 */
export function dateShortcuts(screen: DateScreen, date: string, today: string) {
  const items: [string, string][] =
    screen === "week"
      ? [
          [dateNavCopy.thisWeek, today],
          [dateNavCopy.lastWeek, addDays(today, -7)],
          [dateNavCopy.nextWeek, addDays(today, 7)],
        ]
      : [
          [dateNavCopy.today, today],
          [dateNavCopy.yesterday, addDays(today, -1)],
          [dateNavCopy.startOfWeek, mondayOf(today)],
        ];
  return items.map(([label, day]) => ({
    label,
    date: day,
    chosen: screen === "week" ? mondayOf(day) === mondayOf(date) : day === date,
  }));
}

/**
 * The first day a person can choose, on every date card, calendar and date
 * field: 1 January 1900, a Monday. The iPhone's date picker reads days
 * before 15 October 1582 in another calendar, so the controls start well
 * after that.
 */
export const firstDay = "1900-01-01";
/** The last day a person can choose: 31 December 9999. */
export const lastDay = "9999-12-31";
const firstYear = Number(firstDay.slice(0, 4));
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether `value` is a real ISO day from `firstDay` to `lastDay`. A date
 * from a link or an agent that isn't one opens today instead.
 */
export function isChoosableDay(value: unknown): value is string {
  if (typeof value !== "string" || !isoDay.test(value)) return false;
  if (value < firstDay || value > lastDay) return false;
  // A day that doesn't exist, such as 31 April, rolls over or is invalid.
  const at = Date.parse(value + "T12:00:00Z");
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/**
 * The earliest day a date field takes: `firstDay`, or an earlier date the
 * record already has, so it can be saved unchanged.
 */
export function earliestDay(saved?: string) {
  return saved && saved < firstDay ? saved : firstDay;
}

/**
 * Whether a form can save `date`: from `firstDay` on, or the date the record
 * already has.
 */
export function keepsToCalendar(date: string, saved?: string) {
  return date === saved || date >= firstDay;
}

/** What a form says when a chosen date is before `firstDay`. */
export const earliestDayText = "Choose 1 January 1900 or later.";
/**
 * The days of the week starting on `monday`: seven, except in the last week
 * of the calendar, which stops at 31 December 9999.
 */
export function weekDates(monday: string) {
  const days: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    const day = addDays(monday, index);
    days.push(day);
    if (day === lastDay) break;
  }
  return days;
}
/** The ISO day at a UTC time, or null outside the calendar. */
function dayAt(time: number) {
  const at = new Date(time);
  const year = at.getUTCFullYear();
  if (year < firstYear || year > 9999) return null;
  return `${String(year).padStart(4, "0")}-${String(at.getUTCMonth() + 1).padStart(2, "0")}-${String(at.getUTCDate()).padStart(2, "0")}`;
}
/** The day `count` days from `date`, or null outside the calendar. */
export function stepDay(date: string, count: number) {
  return dayAt(Date.parse(date + "T12:00:00Z") + count * 86400000);
}

/** The first day of the month containing `date`. */
export function monthOf(date: string) {
  return date.slice(0, 8) + "01";
}
/**
 * The first day of the month `count` months from the one containing `date`,
 * or null past either end of the calendar.
 */
export function addMonths(date: string, count: number) {
  const { year, month } = parts(date);
  const index = year * 12 + month + count;
  if (index < firstYear * 12 || index > 9999 * 12 + 11) return null;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`;
}

/**
 * The calendar sheet's month: its title, the weekday initials and its
 * weeks from Monday, each day marked as in the month, chosen or today. On
 * Week the chosen day's week is marked too. Rows after the month's last
 * day are left out. At the ends of the calendar, `previous` or `next` is
 * null and the cells past the end have no date.
 */
export function calendarMonth(
  screen: DateScreen,
  month: string,
  date: string,
  today: string,
) {
  const first = monthOf(month);
  const { year, month: index, weekday } = parts(first);
  // Count from the Monday on or before the 1st in days, so the first month's
  // grid can start before the calendar does.
  const start =
    Date.parse(first + "T12:00:00Z") - ((weekday + 6) % 7) * 86400000;
  const chosenMonday = mondayOf(date);
  const weeks = [];
  for (let row = 0; row < 6; row++) {
    const at = start + row * 7 * 86400000;
    if (row > 3 && new Date(at).getUTCMonth() !== index) break;
    const monday = dayAt(at);
    weeks.push({
      key: monday ?? `${first}-${row}`,
      monday,
      chosenWeek: screen === "week" && monday === chosenMonday,
      days: Array.from({ length: 7 }, (_, i) => {
        const day = dayAt(at + i * 86400000);
        // Past either end of the calendar, a cell stays empty.
        if (!day)
          return {
            date: null,
            key: `${first}-${row}-${i}`,
            day: null,
            inMonth: false,
            chosen: false,
            today: false,
            label: "",
          };
        const isToday = day === today;
        return {
          date: day,
          key: day,
          day: parts(day).day,
          inMonth: parts(day).month === index,
          chosen: day === date,
          today: isToday,
          label: `${longDay(day, today)}${isToday ? ", today" : ""}`,
        };
      }),
    });
  }
  return {
    title: `${months[index] ?? ""} ${year}`,
    previous: addMonths(first, -1),
    next: addMonths(first, 1),
    weekdays: ["M", "T", "W", "T", "F", "S", "S"],
    weeks,
  };
}

/**
 * The month and year jump: a year's twelve months, marking the chosen
 * day's month and this month, so a far date takes a few taps.
 */
export function calendarYear(year: number, date: string, today: string) {
  const chosen = monthOf(date);
  const current = monthOf(today);
  return {
    year,
    title: String(year),
    months: months.map((name, index) => {
      const month = `${String(year).padStart(4, "0")}-${String(index + 1).padStart(2, "0")}-01`;
      return {
        month,
        short: shortName(name),
        label: `${name} ${year}`,
        chosen: month === chosen,
        current: month === current,
      };
    }),
  };
}
